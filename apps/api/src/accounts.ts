import { and, eq, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Account, AccountTotal, AccountType, BalanceAt, CreateAccountInput, UpdateAccountInput } from '@extracker/shared';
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
// With `upTo`, the balance at the end of that date: each sum also stops at it (D6 of phase 1.8). The
// balance of the Accounts tab has none, so it counts every record, future-dated ones too.
//
// Each sum is its own `sql` and not written inside the selected one. In a select from one table,
// Drizzle drops the table name from the columns it finds directly in a selected `sql`, and
// `"account_id" = "id"` in a subquery on `records` would then compare two columns of `records`.
function balanceThrough(upTo?: SQL) {
  const until = upTo ? sql` and ${records.date} <= ${upTo}` : sql``;
  const sentSum = sql`(
    select sum(case when ${records.kind} in ('income', 'refund') then ${records.amountMinor} else -${records.amountMinor} end)
    from ${records}
    where ${records.accountId} = ${accounts.id} and ${records.date} > ${accounts.openingDate}${until}
  )`;
  const receivedSum = sql`(
    select sum(${records.toAmountMinor})
    from ${records}
    where ${records.toAccountId} = ${accounts.id} and ${records.date} > ${accounts.openingDate}${until}
  )`;
  return sql<number>`${accounts.openingBalanceMinor} + coalesce(${sentSum}, 0) + coalesce(${receivedSum}, 0)`.mapWith(Number);
}

const balanceMinor = balanceThrough();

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
  // An archived account keeps its name (D3), and the person may not see it in the main list.
  return httpError(
    409,
    'ACCOUNT_NAME_TAKEN',
    'You already have an account with that name. An archived account may have it: rename that one, or restore it.',
  );
}

function archived() {
  return httpError(409, 'ACCOUNT_ARCHIVED', 'This account is archived. Restore it to change its opening balance or date.');
}

function owned(userId: string, id: string) {
  return and(eq(accounts.id, id), eq(accounts.userId, userId));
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

/**
 * What each account held at the end of each date (D6 of phase 1.8): the opening balance plus its
 * records up to and including the date. A date before an account's opening date has no row for it,
 * and the opening date itself gives the opening balance. Archived accounts are included, as they
 * keep their records. The dates are joined in as a `values` list, so one statement answers every
 * date, and each is a bound parameter.
 *
 * Sorted here, not with ORDER BY, as the lists are: text sorts differently on Postgres and PGlite.
 */
export async function balancesAt(db: DrizzleDb, userId: string, dates: string[]): Promise<BalanceAt[]> {
  const onDate = sql`d.on_date`;
  const asked = sql`(values ${sql.join(
    dates.map((date) => sql`(${date}::date)`),
    sql`, `,
  )}) as d(on_date)`;
  const rows = await db
    .select({ date: sql<string>`${onDate}`, accountId: accounts.id, balanceMinor: balanceThrough(onDate) })
    .from(accounts)
    .crossJoin(asked)
    .where(and(eq(accounts.userId, userId), lte(accounts.openingDate, onDate)));
  return rows.sort((a, b) => compare(a.date, b.date) || compare(a.accountId, b.accountId));
}

/** By code point, the same on every database. */
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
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
  const ownedRow = owned(userId, id);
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
  // An archived account keeps its opening balance and date, which would move its balance off zero
  // (D8). The edit form sends every field, so the values are compared, not their presence.
  const openingSent = [
    input.openingBalanceMinor === undefined ? undefined : eq(accounts.openingBalanceMinor, input.openingBalanceMinor),
    input.openingDate === undefined ? undefined : eq(accounts.openingDate, input.openingDate),
  ].filter((condition) => condition !== undefined);
  const activeOrOpeningKept = openingSent.length === 0 ? undefined : or(isNull(accounts.archivedAt), and(...openingSent));

  try {
    // Drizzle skips undefined values, but refuses an update with nothing to set.
    const [row] = Object.values(changes).every((value) => value === undefined)
      ? await db.select(columns).from(accounts).where(ownedRow)
      : await db
          .update(accounts)
          .set(changes)
          .where(and(ownedRow, activeOrOpeningKept, noRecordOnOrBefore))
          .returning(columns);
    if (!row && activeOrOpeningKept) {
      // No row means no such account of this user, an archived one, or an earlier record, in that
      // order. Nothing was changed.
      const [existing] = await db.select({ archivedAt: accounts.archivedAt }).from(accounts).where(ownedRow);
      if (existing?.archivedAt) throw archived();
      if (existing && noRecordOnOrBefore) {
        throw httpError(409, 'RECORDS_BEFORE_OPENING_DATE', 'This account has records on or before that date. Choose an earlier date.');
      }
    }
    return row && toAccount(row);
  } catch (error) {
    throw isNameTaken(error) ? nameTaken() : error;
  }
}

/**
 * Puts an account away (D2). Only at a zero balance, checked in the same statement, so no record can
 * arrive in between; an account that is already archived stays as it is. Undefined when the account
 * is not this user's or does not exist.
 */
export async function archiveAccount(db: DrizzleDb, userId: string, id: string): Promise<Account | undefined> {
  const [row] = await db
    .update(accounts)
    .set({ archivedAt: sql`coalesce(${accounts.archivedAt}, now())` })
    .where(and(owned(userId, id), or(isNotNull(accounts.archivedAt), sql`${balanceMinor} = 0`)))
    .returning(columns);
  if (row) return toAccount(row);

  const [existing] = await db.select({ id: accounts.id }).from(accounts).where(owned(userId, id));
  if (!existing) return undefined;
  throw httpError(
    409,
    'ACCOUNT_NOT_EMPTY',
    "This account's balance is not zero. Transfer what is left to another account, or record how it was spent, then archive it.",
  );
}

/** Brings an archived account back. Undefined when the account is not this user's or does not exist. */
export async function restoreAccount(db: DrizzleDb, userId: string, id: string): Promise<Account | undefined> {
  const [row] = await db.update(accounts).set({ archivedAt: null }).where(owned(userId, id)).returning(columns);
  return row && toAccount(row);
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
      throw httpError(409, 'ACCOUNT_HAS_RECORDS', 'This account has records, so it cannot be deleted. Archive it instead.');
    }
    throw error;
  }
}

/** What a record write needs to know about an account (D2, D5, D7). */
export interface RecordAccount {
  id: string;
  currency: string;
  openingDate: string;
  archived: boolean;
}

/**
 * The given accounts of this user: currency for the transfer rule, opening date for the date rule,
 * and whether it is archived, which freezes its records (D5). An id that is missing, or another
 * user's, is simply absent from the answer, and the two look the same.
 */
export async function accountsForRecord(db: DrizzleDb, userId: string, ids: string[]): Promise<RecordAccount[]> {
  const rows = await db
    .select({ id: accounts.id, currency: accounts.currency, openingDate: accounts.openingDate, archivedAt: accounts.archivedAt })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)));
  return rows.map(({ archivedAt, ...row }) => ({ ...row, archived: archivedAt !== null }));
}
