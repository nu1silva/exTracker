import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Account, AccountTotal, AccountType, CreateAccountInput, UpdateAccountInput } from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { accounts, records } from './db/schema.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';

// Every query that touches `accounts` is here. Each one puts `user_id = $user` in the same
// statement as the rest, so no code path loads a row first and checks its owner afterwards.
// If accounts are ever shared (D8), this is the one file that changes.

// The opening balance, plus each record dated after the opening date (D13): an income, a refund and
// a transfer in raise it, an expense and a transfer out lower it. Two sums, one for each account
// column of a record, so each uses its own index. Every record is after the opening date by D2, so
// the date condition changes nothing in normal use; it stops a record that slipped past D2 in a race
// from counting twice. sum() over bigint is numeric, which both drivers return as text, and
// node-postgres returns bigint as text too, so mapWith(Number) is what adds numbers and not strings.
//
// Each sum is its own `sql` and not written inside the selected one. In a select from one table,
// Drizzle drops the table name from the columns it finds directly in a selected `sql`, and
// `"account_id" = "id"` in a subquery on `records` would then compare two columns of `records`.
const sentSum = sql`(
  select sum(case when ${records.kind} in ('income', 'refund') then ${records.amountMinor} else -${records.amountMinor} end)
  from ${records}
  where ${records.accountId} = ${accounts.id} and ${records.date} > ${accounts.openingDate}
)`;
const receivedSum = sql`(
  select sum(${records.toAmountMinor})
  from ${records}
  where ${records.toAccountId} = ${accounts.id} and ${records.date} > ${accounts.openingDate}
)`;
const balanceMinor = sql<number>`${accounts.openingBalanceMinor} + coalesce(${sentSum}, 0) + coalesce(${receivedSum}, 0)`.mapWith(Number);

// Exactly the fields of the response, so `user_id` never reaches a client.
const columns = {
  id: accounts.id,
  name: accounts.name,
  institution: accounts.institution,
  type: accounts.type,
  currency: accounts.currency,
  openingBalanceMinor: accounts.openingBalanceMinor,
  openingDate: accounts.openingDate,
  balanceMinor,
  archivedAt: accounts.archivedAt,
};

// The CHECK on the table keeps `type` to the shared list. The response says whether the account is
// archived, not when (D6).
function toAccount({ archivedAt, ...row }: Omit<Account, 'type' | 'archived'> & { type: string; archivedAt: Date | null }): Account {
  return { ...row, type: row.type as AccountType, archived: archivedAt !== null };
}

function isNameTaken(error: unknown) {
  const { code, constraint } = constraintOf(error);
  return code === '23505' && constraint === 'accounts_user_name_key';
}

function nameTaken() {
  return httpError(409, 'ACCOUNT_NAME_TAKEN', 'You already have an account with that name.');
}

// Sorted here, not with ORDER BY: Postgres sorts text by the database's collation and PGlite by
// code point, so the order would differ between installations and from the tests. The id settles
// names that the collator treats as equal.
const collator = new Intl.Collator('und');

function byName(a: Account, b: Account) {
  return collator.compare(a.name, b.name) || (a.id < b.id ? -1 : 1);
}

export async function listAccounts(db: DrizzleDb, userId: string): Promise<Account[]> {
  const rows = await db.select(columns).from(accounts).where(eq(accounts.userId, userId));
  return rows.map(toAccount).sort(byName);
}

/**
 * The sum of the balances in each currency: the base currency first, then by code. There are no
 * exchange rates yet (D2), so currencies stay apart.
 */
export function totalsByCurrency(list: Account[], baseCurrency: string): AccountTotal[] {
  const sums = new Map<string, number>();
  for (const { currency, balanceMinor } of list) sums.set(currency, (sums.get(currency) ?? 0) + balanceMinor);
  const rank = (currency: string) => (currency === baseCurrency ? 0 : 1);
  return [...sums]
    .map(([currency, balanceMinor]) => ({ currency, balanceMinor }))
    .sort((a, b) => rank(a.currency) - rank(b.currency) || (a.currency < b.currency ? -1 : 1));
}

export async function createAccount(db: DrizzleDb, userId: string, input: CreateAccountInput): Promise<Account> {
  try {
    const [row] = await db
      .insert(accounts)
      .values({
        userId,
        name: input.name,
        institution: input.institution ?? null,
        type: input.type,
        currency: input.currency,
        openingBalanceMinor: input.openingBalanceMinor,
        openingDate: input.openingDate,
      })
      .returning(columns);
    if (!row) throw new Error('The insert returned no row');
    return toAccount(row);
  } catch (error) {
    throw isNameTaken(error) ? nameTaken() : error;
  }
}

/**
 * Changes the fields it is given and leaves the rest. Undefined when the account is not this
 * user's or does not exist; the two look the same on purpose (D13).
 */
export async function updateAccount(
  db: DrizzleDb,
  userId: string,
  id: string,
  input: UpdateAccountInput,
): Promise<Account | undefined> {
  const changes = {
    name: input.name,
    institution: input.institution,
    type: input.type,
    openingBalanceMinor: input.openingBalanceMinor,
    openingDate: input.openingDate,
  };
  const owned = and(eq(accounts.id, id), eq(accounts.userId, userId));
  // The opening date cannot move to or past the date of one of the account's records (D2): every
  // record is after it. In the same statement as the update, so no record can arrive in between.
  const noRecordOnOrBefore =
    input.openingDate === undefined
      ? undefined
      : sql`not exists (
          select 1 from ${records}
          where (${records.accountId} = ${accounts.id} or ${records.toAccountId} = ${accounts.id})
            and ${records.date} <= ${input.openingDate}
        )`;

  try {
    // Drizzle skips undefined values, but refuses an update with nothing to set.
    const [row] = Object.values(changes).every((value) => value === undefined)
      ? await db.select(columns).from(accounts).where(owned)
      : await db.update(accounts).set(changes).where(and(owned, noRecordOnOrBefore)).returning(columns);
    if (!row && noRecordOnOrBefore) {
      // No row means no such account of this user, or an earlier record. Nothing was changed.
      const [existing] = await db.select({ id: accounts.id }).from(accounts).where(owned);
      if (existing) {
        throw httpError(409, 'RECORDS_BEFORE_OPENING_DATE', 'This account has records on or before that date. Choose an earlier date.');
      }
    }
    return row && toAccount(row);
  } catch (error) {
    throw isNameTaken(error) ? nameTaken() : error;
  }
}

/** Whether an account was deleted. An account with records, on either side of a transfer, cannot be: 409. */
export async function deleteAccount(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
      .returning({ id: accounts.id });
    return deleted.length > 0;
  } catch (error) {
    const { code, constraint } = constraintOf(error);
    if (code === '23503' && (constraint === 'records_account_fk' || constraint === 'records_to_account_fk')) {
      throw httpError(409, 'ACCOUNT_HAS_RECORDS', 'This account has records. Delete them first.');
    }
    throw error;
  }
}

/** What a record write needs to know about an account (D2, D7). */
export interface RecordAccount {
  id: string;
  currency: string;
  openingDate: string;
}

/**
 * The given accounts of this user: currency for the transfer rule, opening date for the date rule.
 * An id that is missing, or another user's, is simply absent from the answer, and the two look the same.
 */
export async function accountsForRecord(db: DrizzleDb, userId: string, ids: string[]): Promise<RecordAccount[]> {
  return db
    .select({ id: accounts.id, currency: accounts.currency, openingDate: accounts.openingDate })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)));
}
