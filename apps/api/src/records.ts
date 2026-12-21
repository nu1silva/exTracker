import { and, desc, eq, gte, inArray, isNotNull, lte, not, or, sql, type SQL } from 'drizzle-orm';
import {
  latestRecordDate,
  type CategoryKind,
  type CategoryTotal,
  type CategoryTotalsQuery,
  type DailyTotal,
  type DailyTotalsQuery,
  type MoneyRecord,
  type RecordInput,
  type RecordKind,
  type RecordsQuery,
} from '@extracker/shared';
import { accountsForRecord, type RecordAccount } from './accounts.ts';
import type { DrizzleDb } from './db/client.ts';
import { categoryForRecord } from './categories.ts';
import { accounts, categories, records } from './db/schema.ts';
import { constraintOf } from './db-error.ts';
import { httpError } from './http-error.ts';

// Every statement on `records` is here. Each one puts `user_id = $user` in the same statement as
// the rest, so no code path loads a row first and checks its owner afterwards. The balance sums
// and the opening-date guard read `records` inside statements on `accounts`, so they are in
// accounts.ts; the archived-account guard reads `accounts` inside statements on `records`, so it
// is here.

function accountArchived() {
  return httpError(409, 'ACCOUNT_ARCHIVED', 'This account is archived. Restore it to add records to it or change them.');
}

function categoryArchived() {
  return httpError(409, 'CATEGORY_ARCHIVED', 'This category is archived. Restore it in Settings to use it for new records.');
}

// Whether the record is on an archived account, on either side of a transfer. Its own `sql`, so it
// keeps its table names wherever it is used (see the balance sums in accounts.ts). A record of an
// archived account can be neither changed nor deleted (D5): either would move its balance off zero.
const touchesArchivedAccount = sql`exists (
  select 1 from ${accounts}
  where ${accounts.userId} = ${records.userId}
    and ${accounts.id} in (${records.accountId}, ${records.toAccountId})
    and ${accounts.archivedAt} is not null
)`;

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

/** What the checks found that the write needs. */
interface CheckedInput {
  /** What a transfer's amount received is: the one sent, when both accounts have one currency. */
  toAmountMinor: number | null;
  /** Whether the category is archived in effect (D9): refused for a new record, kept by an old one. */
  categoryArchived: boolean;
}

/**
 * The rules that need the record's accounts (D2, D5, D7) and its category (D9), after the one that
 * needs nothing (D21).
 */
async function checkInput(db: DrizzleDb, userId: string, input: RecordInput, now: Date): Promise<CheckedInput> {
  if (input.date > latestAllowedDate(now)) {
    throw httpError(400, 'INVALID_INPUT', 'date: Choose a date within a year from today');
  }

  const ids = input.kind === 'transfer' ? [input.accountId, input.toAccountId] : [input.accountId];
  const found = new Map((await accountsForRecord(db, userId, ids)).map((account) => [account.id, account]));
  const chosen: RecordAccount[] = [];
  for (const id of ids) {
    const account = found.get(id);
    if (!account) throw httpError(404, 'ACCOUNT_NOT_FOUND', 'Account not found');
    chosen.push(account);
  }
  if (chosen.some((account) => account.archived)) throw accountArchived();

  // Each opening balance is the balance at the end of its day, so a record on that day would count twice.
  if (chosen.some((account) => input.date <= account.openingDate)) {
    throw httpError(
      409,
      'BEFORE_OPENING_DATE',
      "date: This date is on or before the account's opening date. Choose a later date, or move the account's opening date and opening balance back to an earlier day.",
    );
  }

  if (input.kind !== 'transfer') {
    const category = await categoryForRecord(db, userId, input.categoryId, input.kind === 'income' ? 'income' : 'expense');
    if (!category) throw categoryNotFound();
    return { toAmountMinor: null, categoryArchived: category.archived };
  }

  const [from, to] = chosen;
  if (from?.currency !== to?.currency) {
    if (input.toAmountMinor === undefined) throw httpError(400, 'INVALID_INPUT', 'toAmountMinor: Enter the amount received');
    return { toAmountMinor: input.toAmountMinor, categoryArchived: false };
  }
  // One currency: what arrives is what was sent. Fees are an expense of their own.
  if (input.toAmountMinor !== undefined && input.toAmountMinor !== input.amountMinor) {
    throw httpError(400, 'INVALID_INPUT', 'toAmountMinor: A transfer in one currency arrives as sent');
  }
  return { toAmountMinor: input.amountMinor, categoryArchived: false };
}

function categoryNotFound() {
  return httpError(404, 'CATEGORY_NOT_FOUND', 'Category not found, or not for this kind of record');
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
  if (constraint === 'records_category_fk') return categoryNotFound();
  return error;
}

export async function createRecord(
  db: DrizzleDb,
  userId: string,
  input: RecordInput,
  now: Date = new Date(),
): Promise<MoneyRecord> {
  const { toAmountMinor, categoryArchived: archived } = await checkInput(db, userId, input, now);
  if (archived) throw categoryArchived();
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

/**
 * Replaces every field. Undefined when the record is not this user's or does not exist; the two look
 * the same. A record on an archived account answers 409 (D5). An archived category may stay on the
 * record that has it, but not be chosen for it (D9).
 */
export async function replaceRecord(
  db: DrizzleDb,
  userId: string,
  id: string,
  input: RecordInput,
  now: Date = new Date(),
): Promise<MoneyRecord | undefined> {
  const { toAmountMinor, categoryArchived: archived } = await checkInput(db, userId, input, now);
  const owned = and(eq(records.id, id), eq(records.userId, userId));
  const keepsCategory = archived && input.kind !== 'transfer' ? eq(records.categoryId, input.categoryId) : undefined;
  const [row] = await db
    .update(records)
    .set(fieldsFromInput(input, toAmountMinor))
    .where(and(owned, not(touchesArchivedAccount), keepsCategory))
    .returning(columns)
    .catch((error: unknown) => {
      throw writeError(error);
    });
  if (row) return toMoneyRecord(row);

  // No row: no such record of this user, one on an archived account, or a new archived category.
  const frozen = await recordOnArchivedAccount(db, owned);
  if (frozen === undefined) return undefined;
  throw keepsCategory && !frozen ? categoryArchived() : accountArchived();
}

/**
 * Whether the record is on an archived account, for a write on it that found no row. Undefined when
 * there is no such record of this user. `touchesArchivedAccount` is its own `sql` inside the selected
 * one, so Drizzle keeps its table names.
 */
async function recordOnArchivedAccount(db: DrizzleDb, owned: SQL | undefined): Promise<boolean | undefined> {
  const [row] = await db
    .select({ frozen: sql<boolean>`${touchesArchivedAccount}` })
    .from(records)
    .where(owned);
  return row?.frozen;
}

/** Whether a record was deleted. A record on an archived account cannot be: 409 (D5). */
export async function deleteRecord(db: DrizzleDb, userId: string, id: string): Promise<boolean> {
  const owned = and(eq(records.id, id), eq(records.userId, userId));
  const deleted = await db
    .delete(records)
    .where(and(owned, not(touchesArchivedAccount)))
    .returning({ id: records.id });
  if (deleted.length > 0) return true;
  // The record was there but on an archived account, or it is not this user's.
  if ((await recordOnArchivedAccount(db, owned)) === undefined) return false;
  throw accountArchived();
}

/**
 * Moves every record of a category and of its subcategories to another category (D4, D10), and
 * answers how many moved. `category_kind` stays: the merge checks that the target has the same kind,
 * and `records_category_fk` checks it again. Records of archived accounts move too, because a category
 * never moves a balance (D5). Only for a merge's transaction.
 */
export async function moveCategoryRecords(db: DrizzleDb, userId: string, fromId: string, intoId: string): Promise<number> {
  const fromAndItsSubcategories = db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.userId, userId), or(eq(categories.id, fromId), eq(categories.parentId, fromId))));
  const moved = await db
    .update(records)
    .set({ categoryId: intoId })
    .where(and(eq(records.userId, userId), inArray(records.categoryId, fromAndItsSubcategories)))
    .returning({ id: records.id });
  return moved.length;
}

// The month a record is dated in. Written as a string so the same text is in the select and in
// GROUP BY: a parameter there would be two different ones, and Postgres could not match them.
const recordMonth = sql<string>`to_char(${records.date}, 'YYYY-MM')`;

// An expense and an income add, and a refund subtracts from the expense category it is in. sum()
// over bigint is numeric, which both drivers return as text, so mapWith(Number) is what makes it a
// number.
const totalMinor = sql<number>`sum(case when ${records.kind} = 'refund' then -${records.amountMinor} else ${records.amountMinor} end)`.mapWith(
  Number,
);

/**
 * What each category took or brought in, in each month of the period, on each account (D5 of phase
 * 1.8): an expense category's expenses less its refunds, and an income category's income. Both dates
 * are included. `category_kind is not null` leaves out transfers, which have no category, and
 * nothing else; it is `expense` for an expense and a refund and `income` for an income, so it is the
 * row's kind. The currency is the one of the record's account, read from `accounts` in the same
 * statement. Records on archived accounts and in archived categories count: they are past spending.
 * A month, account and category with none has no row.
 *
 * Sorted here, not with ORDER BY, as the lists are: text sorts differently on Postgres and PGlite.
 */
export async function categoryTotals(db: DrizzleDb, userId: string, { from, to }: CategoryTotalsQuery): Promise<CategoryTotal[]> {
  const rows = await db
    .select({
      month: recordMonth,
      accountId: records.accountId,
      currency: accounts.currency,
      categoryKind: records.categoryKind,
      categoryId: records.categoryId,
      amountMinor: totalMinor,
    })
    .from(records)
    .innerJoin(accounts, and(eq(accounts.userId, records.userId), eq(accounts.id, records.accountId)))
    .where(and(eq(records.userId, userId), isNotNull(records.categoryKind), gte(records.date, from), lte(records.date, to)))
    .groupBy(recordMonth, records.accountId, accounts.currency, records.categoryKind, records.categoryId);
  // The shape check keeps a category on every record that has a category kind, and the kind to the
  // two of CATEGORY_KINDS, so neither is null here.
  return rows
    .map((row) => ({ ...row, categoryKind: row.categoryKind as CategoryKind, categoryId: row.categoryId as string }))
    .sort(
      (a, b) =>
        compare(a.month, b.month) ||
        compare(a.categoryId, b.categoryId) ||
        compare(a.accountId, b.accountId) ||
        compare(a.currency, b.currency),
    );
}

// The day's income, and its expenses less its refunds. Both are sums over bigint, so, as above, they
// need mapWith(Number).
const incomeDayMinor = sql<number>`sum(case when ${records.kind} = 'income' then ${records.amountMinor} else 0 end)`.mapWith(Number);
const expenseDayMinor =
  sql<number>`sum(case when ${records.kind} = 'expense' then ${records.amountMinor} when ${records.kind} = 'refund' then -${records.amountMinor} else 0 end)`.mapWith(
    Number,
  );

/**
 * What came in and what was spent on each day, on each account (D5 of phase 1.9): the income, and the
 * expenses less the refunds. Both dates are included. Transfers are left out, as in the category
 * totals; the currency is the one of the record's account, read from `accounts` in the same
 * statement. Records on archived accounts and in archived categories count. A day and account with
 * none has no row.
 *
 * Sorted here, not with ORDER BY, as the lists are: text sorts differently on Postgres and PGlite.
 */
export async function dailyTotals(db: DrizzleDb, userId: string, { from, to }: DailyTotalsQuery): Promise<DailyTotal[]> {
  const rows = await db
    .select({
      date: records.date,
      accountId: records.accountId,
      currency: accounts.currency,
      incomeMinor: incomeDayMinor,
      expenseMinor: expenseDayMinor,
    })
    .from(records)
    .innerJoin(accounts, and(eq(accounts.userId, records.userId), eq(accounts.id, records.accountId)))
    .where(and(eq(records.userId, userId), isNotNull(records.categoryKind), gte(records.date, from), lte(records.date, to)))
    .groupBy(records.date, records.accountId, accounts.currency);
  return rows.sort((a, b) => compare(a.date, b.date) || compare(a.accountId, b.accountId) || compare(a.currency, b.currency));
}

/** By code point, the same on every database. */
function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0;
}
