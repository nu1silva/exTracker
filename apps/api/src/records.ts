import { and, desc, eq, gte, lte } from 'drizzle-orm';
import { latestRecordDate, type MoneyRecord, type RecordInput, type RecordKind, type RecordsQuery } from '@extracker/shared';
import { accountsForRecord, type RecordAccount } from './accounts.ts';
import type { DrizzleDb } from './db/client.ts';
import { records } from './db/schema.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';

// Every statement on `records` is here. Each one puts `user_id = $user` in the same statement as
// the rest, so no code path loads a row first and checks its owner afterwards. The balance sums
// and the opening-date guard read `records` inside statements on `accounts`, so they are in
// accounts.ts.

// Exactly the fields of the response, so `user_id` never reaches a client.
const columns = {
  id: records.id,
  kind: records.kind,
  date: records.date,
  description: records.description,
  accountId: records.accountId,
  amountMinor: records.amountMinor,
  categoryId: records.categoryId,
  toAccountId: records.toAccountId,
  toAmountMinor: records.toAmountMinor,
};

// The CHECK on the table keeps `kind` to the shared list.
function toMoneyRecord(row: Omit<MoneyRecord, 'kind'> & { kind: string }): MoneyRecord {
  return { ...row, kind: row.kind as RecordKind };
}

/** A period's records, both ends included, newest first. No text is sorted, so the order is the same on every database. */
export async function listRecords(db: DrizzleDb, userId: string, { from, to }: RecordsQuery): Promise<MoneyRecord[]> {
  const rows = await db
    .select(columns)
    .from(records)
    .where(and(eq(records.userId, userId), gte(records.date, from), lte(records.date, to)))
    .orderBy(desc(records.date), desc(records.createdAt), desc(records.id));
  return rows.map(toMoneyRecord);
}

export async function getRecord(db: DrizzleDb, userId: string, id: string): Promise<MoneyRecord | undefined> {
  const [row] = await db
    .select(columns)
    .from(records)
    .where(and(eq(records.id, id), eq(records.userId, userId)));
  return row && toMoneyRecord(row);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The last date a record may have (D21). Tomorrow's date in UTC is the base, so a person whose day
 * has already begun in a time zone ahead of UTC is not refused a day early.
 */
function latestAllowedDate(now: Date): string {
  return latestRecordDate(new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10));
}

/** The record's columns, with the ones its kind does not use set to null, so a replace clears the old ones. */
function fieldsFromInput(input: RecordInput, toAmountMinor: number | null) {
  const shared = {
    kind: input.kind,
    date: input.date,
    description: input.description ?? null,
    accountId: input.accountId,
    amountMinor: input.amountMinor,
  };
  if (input.kind === 'transfer') {
    return { ...shared, categoryId: null, categoryKind: null, toAccountId: input.toAccountId, toAmountMinor };
  }
  return {
    ...shared,
    categoryId: input.categoryId,
    // The key checks it against the category's own kind, so an income category cannot be used on an expense.
    categoryKind: input.kind === 'income' ? 'income' : 'expense',
    toAccountId: null,
    toAmountMinor: null,
  };
}

/**
 * The rules that need the record's accounts (D2, D7), after the one that needs nothing (D21). Returns
 * what the transfer's amount received is: the one sent, when both accounts have one currency.
 */
async function checkInput(db: DrizzleDb, userId: string, input: RecordInput, now: Date): Promise<number | null> {
  if (input.date > latestAllowedDate(now)) {
    throw httpError(400, 'INVALID_INPUT', 'date: Choose a date within a year from today');
  }

  const ids = input.kind === 'transfer' ? [input.accountId, input.toAccountId] : [input.accountId];
  const found = new Map((await accountsForRecord(db, userId, ids)).map((account) => [account.id, account]));
  const accounts: RecordAccount[] = [];
  for (const id of ids) {
    const account = found.get(id);
    if (!account) throw httpError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
    accounts.push(account);
  }

  // Each opening balance is the balance at the end of its day, so a record on that day would count twice.
  if (accounts.some((account) => input.date <= account.openingDate)) {
    throw httpError(
      409,
      'BEFORE_OPENING_DATE',
      "date: This date is on or before the account's opening date. Choose a later date, or move the account's opening date and opening balance back to an earlier day.",
    );
  }

  if (input.kind !== 'transfer') return null;
  const [from, to] = accounts;
  if (from?.currency !== to?.currency) {
    if (input.toAmountMinor === undefined) throw httpError(400, 'INVALID_INPUT', 'toAmountMinor: Enter the amount received');
    return input.toAmountMinor;
  }
  // One currency: what arrives is what was sent. Fees are an expense of their own.
  if (input.toAmountMinor !== undefined && input.toAmountMinor !== input.amountMinor) {
    throw httpError(400, 'INVALID_INPUT', 'toAmountMinor: A transfer in one currency arrives as sent');
  }
  return input.amountMinor;
}

/**
 * The write's own keys check the owner again, so an account or a category that is deleted, or was
 * never this user's, between the read and the write fails here and answers 404. Anything else stays
 * a 500: `records_shape_check` and `records_amount_check` can only fail if the schema and the table
 * disagree, which is a bug.
 */
function writeError(error: unknown): unknown {
  const { code, constraint } = constraintOf(error);
  if (code !== '23503') return error;
  if (constraint === 'records_account_fk' || constraint === 'records_to_account_fk') {
    return httpError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
  }
  if (constraint === 'records_category_fk') {
    return httpError(404, 'CATEGORY_NOT_FOUND', 'Category not found, or not for this kind of record');
  }
  return error;
}

export async function createRecord(
  db: DrizzleDb,
  userId: string,
  input: RecordInput,
  now: Date = new Date(),
): Promise<MoneyRecord> {
  const toAmountMinor = await checkInput(db, userId, input, now);
  try {
    const [row] = await db
      .insert(records)
      .values({ userId, ...fieldsFromInput(input, toAmountMinor) })
      .returning(columns);
    if (!row) throw new Error('The insert returned no row');
    return toMoneyRecord(row);
  } catch (error) {
    throw writeError(error);
  }
}

/** Replaces every field. Undefined when the record is not this user's or does not exist; the two look the same. */
export async function replaceRecord(
  db: DrizzleDb,
  userId: string,
  id: string,
  input: RecordInput,
  now: Date = new Date(),
): Promise<MoneyRecord | undefined> {
  const toAmountMinor = await checkInput(db, userId, input, now);
  try {
    const [row] = await db
      .update(records)
      .set(fieldsFromInput(input, toAmountMinor))
      .where(and(eq(records.id, id), eq(records.userId, userId)))
      .returning(columns);
    return row && toMoneyRecord(row);
  } catch (error) {
    throw writeError(error);
  }
}

/** Whether a record was deleted. */
export async function deleteRecord(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  const deleted = await db
    .delete(records)
    .where(and(eq(records.id, id), eq(records.userId, userId)))
    .returning({ id: records.id });
  return deleted.length > 0;
}
