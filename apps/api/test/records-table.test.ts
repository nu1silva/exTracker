import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { MAX_AMOUNT_MINOR, RECORD_KINDS } from '@extracker/shared';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { buildTestApp } from './support.ts';

// The rules the `records` table itself keeps, whatever the routes do: the API refuses bad input
// first, and these constraints are what holds when it has a bug or two requests race.

type Db = Awaited<ReturnType<typeof buildTestApp>>['db'];
type NewRecord = typeof records.$inferInsert;

async function addUser(db: Db, email = 'sam@example.com') {
  const [user] = await db.insert(users).values({ name: 'Sam', email }).returning({ id: users.id });
  if (!user) throw new Error('no user');
  return user.id;
}

async function addAccount(db: Db, userId: string, name: string, currency = 'EUR') {
  const [row] = await db
    .insert(accounts)
    .values({ userId, name, type: 'checking', currency, openingDate: '2026-11-01' })
    .returning({ id: accounts.id });
  if (!row) throw new Error('no account');
  return row.id;
}

async function addCategory(db: Db, userId: string, name: string, kind = 'expense', parentId: string | null = null) {
  const color = kind === 'expense' && parentId === null ? 'orange' : null;
  const [row] = await db.insert(categories).values({ userId, parentId, kind, name, color }).returning({ id: categories.id });
  if (!row) throw new Error('no category');
  return row.id;
}

/** Two users with what a record needs: Sam has two accounts and an expense and an income category. */
async function world(db: Db) {
  const sam = await addUser(db, 'sam@example.com');
  const alex = await addUser(db, 'alex@example.com');
  const food = await addCategory(db, sam, 'Food');
  return {
    sam,
    alex,
    ing: await addAccount(db, sam, 'ING', 'EUR'),
    wise: await addAccount(db, sam, 'Wise', 'USD'),
    alexAccount: await addAccount(db, alex, 'Alex bank'),
    food,
    groceries: await addCategory(db, sam, 'Groceries', 'expense', food),
    salary: await addCategory(db, sam, 'Salary', 'income'),
    alexCategory: await addCategory(db, alex, 'Alex food'),
  };
}

type World = Awaited<ReturnType<typeof world>>;

/** A valid record of each kind, in the shape the API writes, with `overrides` on top. */
function row(w: World, kind: (typeof RECORD_KINDS)[number], overrides: Partial<NewRecord> = {}): NewRecord {
  const base = { userId: w.sam, date: '2026-11-24', accountId: w.ing, amountMinor: 2340 };
  switch (kind) {
    case 'transfer':
      return { ...base, kind, toAccountId: w.wise, toAmountMinor: 2520, ...overrides };
    case 'income':
      return { ...base, kind, categoryId: w.salary, categoryKind: 'income', ...overrides };
    default:
      return { ...base, kind, categoryId: w.groceries, categoryKind: 'expense', ...overrides };
  }
}

async function insertOne(db: Db, values: NewRecord) {
  const [inserted] = await db.insert(records).values(values).returning();
  if (!inserted) throw new Error('no row');
  return inserted;
}

/** The Postgres code and constraint of the error a statement fails with. */
async function failure(statement: PromiseLike<unknown>) {
  try {
    await statement;
  } catch (error) {
    // From `cause`, not instanceof: the error class differs between PGlite and node-postgres.
    const { code, constraint } = (error as { cause: { code: string; constraint: string } }).cause;
    return { code, constraint };
  }
  throw new Error('expected the statement to fail');
}

const shape = { code: '23514', constraint: 'records_shape_check' };
const amount = { code: '23514', constraint: 'records_amount_check' };

describe('the records table', () => {
  it('fills in the id and the dates, keeps the date as written, and has no description', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);

    const inserted = await insertOne(db, row(w, 'expense'));

    expect(inserted).toMatchObject({ userId: w.sam, date: '2026-11-24', description: null, toAccountId: null, toAmountMinor: null });
    expect(inserted.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(inserted.createdAt).toBeInstanceOf(Date);
    expect(inserted.updatedAt).toBeInstanceOf(Date);
  });

  it('keeps the smallest and the largest amount exactly, on both sides of a transfer', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);

    const small = await insertOne(db, row(w, 'transfer', { amountMinor: 1, toAmountMinor: 1 }));
    const large = await insertOne(db, row(w, 'transfer', { amountMinor: MAX_AMOUNT_MINOR, toAmountMinor: MAX_AMOUNT_MINOR }));

    expect([small.amountMinor, small.toAmountMinor]).toEqual([1, 1]);
    expect([large.amountMinor, large.toAmountMinor]).toEqual([MAX_AMOUNT_MINOR, MAX_AMOUNT_MINOR]);
  });

  it('sets updated_at on an update through Drizzle', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);
    const old = new Date('2020-01-01T00:00:00Z');
    const created = await insertOne(db, { ...row(w, 'expense'), createdAt: old, updatedAt: old });

    const [updated] = await db.update(records).set({ description: 'Albert Heijn' }).where(eq(records.id, created.id)).returning();

    expect(updated?.createdAt).toEqual(old);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(old.getTime());
  });

  describe('kind', () => {
    it.each(RECORD_KINDS)('accepts %s in its shape, so the CHECK matches the shared list', async (kind) => {
      const { db } = await buildTestApp();
      const w = await world(db);

      expect((await insertOne(db, row(w, kind))).kind).toBe(kind);
    });

    it.each(['adjustment', 'Expense', ''])('refuses the kind "%s"', async (kind) => {
      const { db } = await buildTestApp();
      const w = await world(db);

      expect(await failure(db.insert(records).values(row(w, 'expense', { kind })))).toEqual({
        code: '23514',
        constraint: 'records_kind_check',
      });
    });
  });

  describe('amount', () => {
    it.each([0, -1, MAX_AMOUNT_MINOR + 1])('refuses %i as the amount, which is above zero and at most the limit', async (amountMinor) => {
      const { db } = await buildTestApp();
      const w = await world(db);

      expect(await failure(db.insert(records).values(row(w, 'expense', { amountMinor })))).toEqual(amount);
    });

    it.each([0, -1, MAX_AMOUNT_MINOR + 1])('refuses %i as the amount received', async (toAmountMinor) => {
      const { db } = await buildTestApp();
      const w = await world(db);

      expect(await failure(db.insert(records).values(row(w, 'transfer', { toAmountMinor })))).toEqual(amount);
    });
  });

  describe('shape', () => {
    it('refuses a transfer with a category, without a second account, to its own account, or without an amount received', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);

      for (const overrides of [
        { categoryId: w.groceries },
        { categoryId: w.groceries, categoryKind: 'expense' },
        { toAccountId: null, toAmountMinor: null },
        { toAccountId: null },
        { toAccountId: w.ing },
        { toAmountMinor: null },
      ] satisfies Partial<NewRecord>[]) {
        expect(await failure(db.insert(records).values(row(w, 'transfer', overrides)))).toEqual(shape);
      }
    });

    it.each(['expense', 'income', 'refund'] as const)(
      'refuses %s without a category, with a second account, or with an amount received',
      async (kind) => {
        const { db } = await buildTestApp();
        const w = await world(db);

        for (const overrides of [
          { categoryId: null, categoryKind: null },
          { categoryId: null },
          { toAccountId: w.wise },
          { toAmountMinor: 100 },
          { toAccountId: w.wise, toAmountMinor: 100 },
        ] satisfies Partial<NewRecord>[]) {
          expect(await failure(db.insert(records).values(row(w, kind, overrides)))).toEqual(shape);
        }
      },
    );

    it('refuses a category kind that does not follow the kind of record', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);

      // An expense or a refund takes an expense category, and income an income one.
      expect(await failure(db.insert(records).values(row(w, 'expense', { categoryKind: 'income' })))).toEqual(shape);
      expect(await failure(db.insert(records).values(row(w, 'refund', { categoryKind: 'income' })))).toEqual(shape);
      expect(await failure(db.insert(records).values(row(w, 'income', { categoryKind: 'expense' })))).toEqual(shape);
    });

    it('refuses a category without its kind, which the key would otherwise skip', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);

      // With the kind null, a key is not checked: this row would name another user's category.
      for (const kind of ['expense', 'income', 'refund'] as const) {
        expect(await failure(db.insert(records).values(row(w, kind, { categoryKind: null })))).toEqual(shape);
      }
      expect(await failure(db.insert(records).values(row(w, 'expense', { categoryId: w.alexCategory, categoryKind: null })))).toEqual(shape);
    });

    it('holds on an update too: a record cannot become a transfer by changing its kind alone', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      const created = await insertOne(db, row(w, 'expense'));

      expect(await failure(db.update(records).set({ kind: 'transfer' }).where(eq(records.id, created.id)))).toEqual(shape);
      expect(await failure(db.update(records).set({ categoryId: null }).where(eq(records.id, created.id)))).toEqual(shape);
    });
  });

  describe('the keys', () => {
    it("refuse another user's account, second account and category, and a missing account", async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      const missing = '00000000-0000-4000-8000-000000000000';

      expect(await failure(db.insert(records).values(row(w, 'expense', { accountId: w.alexAccount })))).toEqual({
        code: '23503',
        constraint: 'records_account_fk',
      });
      expect(await failure(db.insert(records).values(row(w, 'expense', { accountId: missing })))).toEqual({
        code: '23503',
        constraint: 'records_account_fk',
      });
      expect(await failure(db.insert(records).values(row(w, 'transfer', { toAccountId: w.alexAccount })))).toEqual({
        code: '23503',
        constraint: 'records_to_account_fk',
      });
      expect(await failure(db.insert(records).values(row(w, 'expense', { categoryId: w.alexCategory })))).toEqual({
        code: '23503',
        constraint: 'records_category_fk',
      });
    });

    it('refuse an income category on an expense and an expense category on an income, whatever the record says', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      const key = { code: '23503', constraint: 'records_category_fk' };

      // The record's category kind is true to its kind of record, so the shape CHECK passes; the
      // key then compares it with the category's own kind.
      expect(await failure(db.insert(records).values(row(w, 'expense', { categoryId: w.salary })))).toEqual(key);
      expect(await failure(db.insert(records).values(row(w, 'refund', { categoryId: w.salary })))).toEqual(key);
      expect(await failure(db.insert(records).values(row(w, 'income', { categoryId: w.groceries })))).toEqual(key);
    });

    it('accept a top-level category and a subcategory', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);

      await insertOne(db, row(w, 'expense', { categoryId: w.food }));
      await insertOne(db, row(w, 'expense', { categoryId: w.groceries }));

      expect(await db.select().from(records)).toHaveLength(2);
    });

    it('hold on an update: a record cannot be moved to another user’s account or category', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      const created = await insertOne(db, row(w, 'expense'));

      expect(await failure(db.update(records).set({ accountId: w.alexAccount }).where(eq(records.id, created.id)))).toEqual({
        code: '23503',
        constraint: 'records_account_fk',
      });
      expect(await failure(db.update(records).set({ categoryId: w.alexCategory }).where(eq(records.id, created.id)))).toEqual({
        code: '23503',
        constraint: 'records_category_fk',
      });
    });

    it('make an account used on either side impossible to delete, whatever the account', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      await insertOne(db, row(w, 'expense'));
      await insertOne(db, row(w, 'transfer'));

      // ING is the first account of both records, Wise the second account of the transfer.
      expect(await failure(db.delete(accounts).where(eq(accounts.id, w.ing)))).toEqual({
        code: '23503',
        constraint: 'records_account_fk',
      });
      expect(await failure(db.delete(accounts).where(eq(accounts.id, w.wise)))).toEqual({
        code: '23503',
        constraint: 'records_to_account_fk',
      });
      expect(await db.select().from(accounts).where(eq(accounts.userId, w.sam))).toHaveLength(2);
    });

    it('make a category used by a record impossible to delete, and so its parent', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      await insertOne(db, row(w, 'expense', { categoryId: w.groceries }));
      const key = { code: '23503', constraint: 'records_category_fk' };

      expect(await failure(db.delete(categories).where(eq(categories.id, w.groceries)))).toEqual(key);
      // The parent's delete cascades to the subcategory, which has a record.
      expect(await failure(db.delete(categories).where(eq(categories.id, w.food)))).toEqual(key);
      expect(await db.select().from(categories).where(eq(categories.userId, w.sam))).toHaveLength(3);
    });

    it('let an account and a category go once nothing uses them', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      const created = await insertOne(db, row(w, 'expense'));

      await db.delete(records).where(eq(records.id, created.id));
      await db.delete(accounts).where(eq(accounts.id, w.ing));
      await db.delete(categories).where(eq(categories.id, w.food));

      expect((await db.select().from(accounts).where(eq(accounts.userId, w.sam))).map((a) => a.id)).toEqual([w.wise]);
    });
  });

  describe('owner', () => {
    it('must be a user', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);

      expect(await failure(db.insert(records).values(row(w, 'expense', { userId: '00000000-0000-4000-8000-000000000000' })))).toEqual({
        code: '23503',
        constraint: 'records_user_id_users_id_fk',
      });
    });

    it('is deleted with the user, with their accounts and categories, and only that user’s records go', async () => {
      const { db } = await buildTestApp();
      const w = await world(db);
      await insertOne(db, row(w, 'expense'));
      await insertOne(db, row(w, 'transfer'));
      await insertOne(db, {
        userId: w.alex,
        kind: 'expense',
        date: '2026-11-24',
        accountId: w.alexAccount,
        amountMinor: 500,
        categoryId: w.alexCategory,
        categoryKind: 'expense',
      });

      await db.delete(users).where(eq(users.id, w.sam));

      expect(await db.select({ userId: records.userId }).from(records)).toEqual([{ userId: w.alex }]);
      expect(await db.select({ userId: accounts.userId }).from(accounts)).toEqual([{ userId: w.alex }]);
      expect(await db.select({ userId: categories.userId }).from(categories)).toEqual([{ userId: w.alex }]);
    });
  });

  it('has the constraints and indexes that the API and the migration notes name', async () => {
    const { db } = await buildTestApp();

    const constraints = await db.execute<{ conname: string }>(
      sql`select conname from pg_constraint where conrelid in ('records'::regclass, 'accounts'::regclass) order by conname`,
    );
    const indexes = await db.execute<{ indexname: string }>(
      sql`select indexname from pg_indexes where tablename = 'records' order by indexname`,
    );

    const names = constraints.rows.map((r) => r.conname);
    for (const name of [
      'accounts_user_id_key',
      'records_account_fk',
      'records_amount_check',
      'records_category_fk',
      'records_kind_check',
      'records_shape_check',
      'records_to_account_fk',
      'records_user_id_users_id_fk',
    ]) {
      expect(names).toContain(name);
    }
    expect(indexes.rows.map((r) => r.indexname)).toEqual([
      'records_account_date_idx',
      'records_category_idx',
      'records_pkey',
      'records_to_account_date_idx',
      'records_user_date_idx',
    ]);
  });
});
