import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { BUDGET_TYPES, MAX_AMOUNT_MINOR } from '@extracker/shared';
import { budgetCategories, budgets, categories, users } from '../src/db/schema.ts';
import { buildTestApp } from './support.ts';

// The rules the `budgets` and `budget_categories` tables keep, whatever the routes do: the API
// refuses bad input first, and these constraints are what holds when it has a bug or two requests
// race.

type Db = Awaited<ReturnType<typeof buildTestApp>>['db'];
type NewBudget = typeof budgets.$inferInsert;

async function addUser(db: Db, email = 'sam@example.com') {
  const [user] = await db.insert(users).values({ name: 'Sam', email }).returning({ id: users.id });
  if (!user) throw new Error('no user');
  return user.id;
}

async function addCategory(db: Db, userId: string, name: string, kind = 'expense', parentId: string | null = null) {
  const color = kind === 'expense' && parentId === null ? 'orange' : null;
  const [row] = await db.insert(categories).values({ userId, parentId, kind, name, color }).returning({ id: categories.id });
  if (!row) throw new Error('no category');
  return row.id;
}

function budget(userId: string, overrides: Partial<NewBudget> = {}): NewBudget {
  return { userId, name: 'Fun money', limitMinor: 30000, currency: 'EUR', ...overrides };
}

async function addBudget(db: Db, values: NewBudget) {
  const [row] = await db.insert(budgets).values(values).returning();
  if (!row) throw new Error('no budget');
  return row;
}

/** Two users: Sam has an expense category, a subcategory, an income category and a budget; Alex has a category. */
async function world(db: Db) {
  const sam = await addUser(db, 'sam@example.com');
  const alex = await addUser(db, 'alex@example.com');
  const food = await addCategory(db, sam, 'Food');
  const leisure = await addCategory(db, sam, 'Leisure');
  return {
    sam,
    alex,
    food,
    leisure,
    income: await addCategory(db, sam, 'Income', 'income'),
    alexFood: await addCategory(db, alex, 'Food'),
    funMoney: (await addBudget(db, budget(sam))).id,
    alexBudget: (await addBudget(db, budget(alex, { name: 'Alex budget' }))).id,
  };
}

type World = Awaited<ReturnType<typeof world>>;

function link(userId: string, budgetId: string, categoryId: string, overrides: Partial<typeof budgetCategories.$inferInsert> = {}) {
  return { userId, budgetId, categoryId, ...overrides };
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

describe('the budgets table', () => {
  it('fills in the id, the dates and the type', async () => {
    const { db } = await buildTestApp();
    const row = await addBudget(db, budget(await addUser(db)));

    expect(row.type).toBe('day_to_day');
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('sets updated_at on an update through Drizzle', async () => {
    const { db } = await buildTestApp();
    const old = new Date('2020-01-01T00:00:00Z');
    const created = await addBudget(db, { ...budget(await addUser(db)), createdAt: old, updatedAt: old });

    const [updated] = await db.update(budgets).set({ name: 'Treats' }).where(eq(budgets.id, created.id)).returning();

    expect(updated?.createdAt).toEqual(old);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(old.getTime());
  });

  describe('the limit', () => {
    it('accepts 1 and the largest amount, which is what the CHECK writes out', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);

      const least = await addBudget(db, budget(userId, { name: 'Least', limitMinor: 1 }));
      const most = await addBudget(db, budget(userId, { name: 'Most', limitMinor: MAX_AMOUNT_MINOR }));

      expect([least.limitMinor, most.limitMinor]).toEqual([1, MAX_AMOUNT_MINOR]);
    });

    it.each([0, -1, MAX_AMOUNT_MINOR + 1])('refuses %i', async (limitMinor) => {
      const { db } = await buildTestApp();

      expect(await failure(db.insert(budgets).values(budget(await addUser(db), { limitMinor })))).toEqual({
        code: '23514',
        constraint: 'budgets_limit_check',
      });
    });
  });

  describe('currency', () => {
    it.each(['eur', 'EURO', 'EU', 'E1R', ' EUR', 'EUR\n'])('refuses %j', async (currency) => {
      const { db } = await buildTestApp();

      expect(await failure(db.insert(budgets).values(budget(await addUser(db), { currency })))).toEqual({
        code: '23514',
        constraint: 'budgets_currency_check',
      });
    });
  });

  describe('type', () => {
    it.each(BUDGET_TYPES)('accepts %s, so the CHECK matches the shared list', async (type) => {
      const { db } = await buildTestApp();

      expect((await addBudget(db, budget(await addUser(db), { type }))).type).toBe(type);
    });

    it.each(['paced', 'Fixed', ''])('refuses %j', async (type) => {
      const { db } = await buildTestApp();

      expect(await failure(db.insert(budgets).values(budget(await addUser(db), { type })))).toEqual({
        code: '23514',
        constraint: 'budgets_type_check',
      });
    });
  });

  describe('names', () => {
    it('are unique for a user, whatever the case, on insert and on update', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      await addBudget(db, budget(userId, { name: 'Fun money' }));
      const second = await addBudget(db, budget(userId, { name: 'Food' }));
      const taken = { code: '23505', constraint: 'budgets_user_name_key' };

      expect(await failure(db.insert(budgets).values(budget(userId, { name: 'FUN MONEY' })))).toEqual(taken);
      expect(await failure(db.update(budgets).set({ name: 'fun money' }).where(eq(budgets.id, second.id)))).toEqual(taken);
    });

    it('may repeat for another user', async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');

      await db.insert(budgets).values([budget(sam), budget(alex)]);

      expect(await db.select().from(budgets)).toHaveLength(2);
    });
  });
});

describe('the budget_categories table', () => {
  it('takes a link to the same user’s budget and expense category, with the kind filled in', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);

    const [row] = await db.insert(budgetCategories).values(link(w.sam, w.funMoney, w.food)).returning();

    expect(row).toEqual({ userId: w.sam, budgetId: w.funMoney, categoryId: w.food, categoryKind: 'expense' });
  });

  it('holds several categories in one budget', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);

    await db.insert(budgetCategories).values([link(w.sam, w.funMoney, w.food), link(w.sam, w.funMoney, w.leisure)]);

    expect(await db.select().from(budgetCategories).where(eq(budgetCategories.budgetId, w.funMoney))).toHaveLength(2);
  });

  it('refuses a kind other than expense, with the key to an income category', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);

    // The CHECK says expense, and the key then finds no expense category with that id.
    expect(await failure(db.insert(budgetCategories).values(link(w.sam, w.funMoney, w.income)))).toEqual({
      code: '23503',
      constraint: 'budget_categories_category_fk',
    });
    expect(await failure(db.insert(budgetCategories).values(link(w.sam, w.funMoney, w.income, { categoryKind: 'income' })))).toEqual({
      code: '23514',
      constraint: 'budget_categories_category_kind_check',
    });
  });

  it('refuses another user’s category, another user’s budget and a missing category', async () => {
    const { db } = await buildTestApp();
    const w: World = await world(db);

    expect(await failure(db.insert(budgetCategories).values(link(w.sam, w.funMoney, w.alexFood)))).toEqual({
      code: '23503',
      constraint: 'budget_categories_category_fk',
    });
    expect(await failure(db.insert(budgetCategories).values(link(w.sam, w.alexBudget, w.food)))).toEqual({
      code: '23503',
      constraint: 'budget_categories_budget_fk',
    });
    expect(await failure(db.insert(budgetCategories).values(link(w.sam, w.funMoney, '00000000-0000-4000-8000-000000000000')))).toEqual({
      code: '23503',
      constraint: 'budget_categories_category_fk',
    });
  });

  it('puts a category in one budget at most, by the primary key’s name', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);
    const other = await addBudget(db, budget(w.sam, { name: 'Other budget' }));
    await db.insert(budgetCategories).values(link(w.sam, w.funMoney, w.food));

    expect(await failure(db.insert(budgetCategories).values(link(w.sam, other.id, w.food)))).toEqual({
      code: '23505',
      constraint: 'budget_categories_pkey',
    });
  });

  it('is taken out of a budget when its category is deleted, and the budget stays', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);
    await db.insert(budgetCategories).values([link(w.sam, w.funMoney, w.food), link(w.sam, w.funMoney, w.leisure)]);

    await db.delete(categories).where(eq(categories.id, w.food));

    expect((await db.select().from(budgetCategories)).map((row) => row.categoryId)).toEqual([w.leisure]);
    expect(await db.select().from(budgets).where(eq(budgets.id, w.funMoney))).toHaveLength(1);
  });

  it('goes with its budget, and a budget goes with its user', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);
    await db.insert(budgetCategories).values([link(w.sam, w.funMoney, w.food), link(w.alex, w.alexBudget, w.alexFood)]);

    await db.delete(budgets).where(eq(budgets.id, w.funMoney));
    expect((await db.select().from(budgetCategories)).map((row) => row.userId)).toEqual([w.alex]);

    await db.delete(users).where(eq(users.id, w.alex));
    expect(await db.select().from(budgetCategories)).toEqual([]);
    expect((await db.select({ userId: budgets.userId }).from(budgets)).map((row) => row.userId)).toEqual([]);
  });

  it('does not check that a category is top-level, so that is the API’s alone', async () => {
    const { db } = await buildTestApp();
    const w = await world(db);
    const groceries = await addCategory(db, w.sam, 'Groceries', 'expense', w.food);

    const [row] = await db.insert(budgetCategories).values(link(w.sam, w.funMoney, groceries)).returning();

    expect(row?.categoryId).toBe(groceries);
  });

  it('has the constraints and indexes that the API and the migration notes name', async () => {
    const { db } = await buildTestApp();

    // Not the NOT NULL ones (contype 'n'): Postgres 18, which PGlite is, lists them, and 17 does not.
    const constraints = await db.execute<{ conname: string }>(
      sql`select conname from pg_constraint
        where conrelid in ('budgets'::regclass, 'budget_categories'::regclass) and contype <> 'n' order by conname`,
    );
    const indexes = await db.execute<{ indexname: string }>(
      sql`select indexname from pg_indexes where tablename in ('budgets', 'budget_categories') order by indexname`,
    );

    expect(constraints.rows.map((r) => r.conname)).toEqual([
      'budget_categories_budget_fk',
      'budget_categories_category_fk',
      'budget_categories_category_kind_check',
      'budget_categories_pkey',
      'budget_categories_user_id_users_id_fk',
      'budgets_currency_check',
      'budgets_limit_check',
      'budgets_pkey',
      'budgets_type_check',
      'budgets_user_id_key',
      'budgets_user_id_users_id_fk',
    ]);
    expect(indexes.rows.map((r) => r.indexname)).toEqual([
      'budget_categories_budget_idx',
      'budget_categories_pkey',
      'budgets_pkey',
      'budgets_user_id_key',
      'budgets_user_name_key',
    ]);
  });
});
