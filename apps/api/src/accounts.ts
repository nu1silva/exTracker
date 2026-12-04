import { and, eq, sql } from 'drizzle-orm';
import type { Account, AccountTotal, AccountType, CreateAccountInput, UpdateAccountInput } from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { accounts } from './db/schema.ts';
import { httpError } from './http-error.ts';

// Every query that touches `accounts` is here. Each one puts `user_id = $user` in the same
// statement as the rest, so no code path loads a row first and checks its owner afterwards.
// If accounts are ever shared (D8), this is the one file that changes.

// The balance is the opening balance until records exist to add to it (D4). The Records phase
// changes this one expression. mapWith: node-postgres returns bigint as a string.
const balanceMinor = sql<number>`${accounts.openingBalanceMinor}`.mapWith(Number);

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
};

// The CHECK on the table keeps `type` to the shared list.
function toAccount(row: Omit<Account, 'type'> & { type: string }): Account {
  return { ...row, type: row.type as AccountType };
}

// Drizzle wraps the Postgres error in `cause`. Read the code and the index name from it, never
// with instanceof: the class differs between node-postgres and PGlite. Relying on the unique
// index and not on a lookup first stays correct when two requests arrive together.
function isNameTaken(error: unknown) {
  const cause = (error as { cause?: { code?: string; constraint?: string } }).cause;
  return cause?.code === '23505' && cause.constraint === 'accounts_user_name_key';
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

  try {
    // Drizzle skips undefined values, but refuses an update with nothing to set.
    const [row] = Object.values(changes).every((value) => value === undefined)
      ? await db.select(columns).from(accounts).where(owned)
      : await db.update(accounts).set(changes).where(owned).returning(columns);
    return row && toAccount(row);
  } catch (error) {
    throw isNameTaken(error) ? nameTaken() : error;
  }
}

/** Whether an account was deleted. */
export async function deleteAccount(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.userId, userId)))
    .returning({ id: accounts.id });
  return deleted.length > 0;
}
