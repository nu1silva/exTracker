import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { CATEGORY_COLORS, CATEGORY_KINDS } from '@extracker/shared';
import { categories, users } from '../src/db/schema.ts';
import { buildTestApp } from './support.ts';

// The rules the `categories` table itself keeps, whatever the routes do: the API refuses bad input
// first, and these constraints are what holds when it has a bug or two requests race.

type Db = Awaited<ReturnType<typeof buildTestApp>>['db'];

async function addUser(db: Db, email = 'sam@example.com') {
  const [user] = await db.insert(users).values({ name: 'Sam', email }).returning({ id: users.id });
  if (!user) throw new Error('no user');
  return user.id;
}

function category(userId: string, overrides: Partial<typeof categories.$inferInsert> = {}) {
  return { userId, kind: 'expense', name: 'Food', color: 'orange', ...overrides };
}

function sub(userId: string, parentId: string, name: string, overrides: Partial<typeof categories.$inferInsert> = {}) {
  return { userId, parentId, kind: 'expense', name, ...overrides };
}

async function insertOne(db: Db, values: typeof categories.$inferInsert) {
  const [row] = await db.insert(categories).values(values).returning();
  if (!row) throw new Error('no row');
  return row;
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

describe('the categories table', () => {
  it('fills in the id and the dates, and leaves the parent empty', async () => {
    const { db } = await buildTestApp();
    const row = await insertOne(db, category(await addUser(db)));

    expect(row.parentId).toBeNull();
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    expect(row.updatedAt).toBeInstanceOf(Date);
  });

  it('starts active, and archived_at takes a time and null again', async () => {
    const { db } = await buildTestApp();
    const created = await insertOne(db, category(await addUser(db)));
    const when = new Date('2026-12-15T10:00:00Z');

    expect(created.archivedAt).toBeNull();
    const [archived] = await db.update(categories).set({ archivedAt: when }).where(eq(categories.id, created.id)).returning();
    expect(archived?.archivedAt).toEqual(when);
    const [restored] = await db.update(categories).set({ archivedAt: null }).where(eq(categories.id, created.id)).returning();
    expect(restored?.archivedAt).toBeNull();
  });

  it('sets updated_at on an update through Drizzle', async () => {
    const { db } = await buildTestApp();
    const old = new Date('2020-01-01T00:00:00Z');
    const created = await insertOne(db, { ...category(await addUser(db)), createdAt: old, updatedAt: old });

    const [updated] = await db.update(categories).set({ name: 'Meals' }).where(eq(categories.id, created.id)).returning();

    expect(updated?.createdAt).toEqual(old);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(old.getTime());
  });

  describe('kind and color', () => {
    it.each(CATEGORY_KINDS)('accepts the kind %s, so the CHECK matches the shared list', async (kind) => {
      const { db } = await buildTestApp();
      const color = kind === 'expense' ? 'orange' : null;
      expect((await insertOne(db, category(await addUser(db), { kind, color }))).kind).toBe(kind);
    });

    it.each(CATEGORY_COLORS)('accepts the color %s, so the CHECK matches the shared list', async (color) => {
      const { db } = await buildTestApp();
      expect((await insertOne(db, category(await addUser(db), { color }))).color).toBe(color);
    });

    it.each([['kind', { kind: 'transfer', color: null }, 'categories_kind_check'], ['color', { color: 'red' }, 'categories_color_check'], ['color', { color: 'Orange' }, 'categories_color_check']] as const)(
      'refuses a %s outside the list',
      async (_field, overrides, constraint) => {
        const { db } = await buildTestApp();
        expect(await failure(db.insert(categories).values(category(await addUser(db), overrides)))).toEqual({
          code: '23514',
          constraint,
        });
      },
    );

    it('keeps the color rule: only a top-level expense category has one', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const parent = await insertOne(db, category(userId));
      const income = await insertOne(db, category(userId, { kind: 'income', name: 'Pay', color: null }));
      const rule = { code: '23514', constraint: 'categories_color_rule_check' };

      expect(await failure(db.insert(categories).values(category(userId, { name: 'Bare', color: null })))).toEqual(rule);
      expect(await failure(db.insert(categories).values(category(userId, { kind: 'income', name: 'Bonus' })))).toEqual(rule);
      expect(await failure(db.insert(categories).values(sub(userId, parent.id, 'Groceries', { color: 'pink' })))).toEqual(rule);
      expect(await failure(db.update(categories).set({ color: 'pink' }).where(eq(categories.id, income.id)))).toEqual(rule);
    });
  });

  describe('the parent key', () => {
    it("refuses a subcategory under another user's category, and one of the other kind", async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');
      const parent = await insertOne(db, category(sam));
      const key = { code: '23503', constraint: 'categories_parent_fk' };

      expect(await failure(db.insert(categories).values(sub(alex, parent.id, 'Groceries')))).toEqual(key);
      expect(await failure(db.insert(categories).values(sub(sam, parent.id, 'Salary', { kind: 'income' })))).toEqual(key);
    });

    it('accepts all rows of one insert even when subcategories come before their parents', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const parentId = randomUUID();

      await db.insert(categories).values([
        sub(userId, parentId, 'Groceries'),
        category(userId, { id: parentId }),
        sub(userId, parentId, 'Restaurants'),
      ]);

      expect(await db.select().from(categories)).toHaveLength(3);
    });

    it('deletes the subcategories with their parent, and only those', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const food = await insertOne(db, category(userId));
      const home = await insertOne(db, category(userId, { name: 'Home', color: 'purple' }));
      await db.insert(categories).values([sub(userId, food.id, 'Groceries'), sub(userId, home.id, 'Rent')]);

      await db.delete(categories).where(eq(categories.id, food.id));

      expect((await db.select({ name: categories.name }).from(categories)).map((row) => row.name).sort()).toEqual(['Home', 'Rent']);
    });

    it('accepts a third level, so the one-level rule is the API’s alone', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const parent = await insertOne(db, category(userId));
      const child = await insertOne(db, sub(userId, parent.id, 'Groceries'));

      expect((await insertOne(db, sub(userId, child.id, 'Organic'))).parentId).toBe(child.id);
    });
  });

  describe('names', () => {
    it('are unique among top-level categories, whatever the case and the kind', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      await insertOne(db, category(userId, { name: 'Food' }));
      const top = { code: '23505', constraint: 'categories_top_name_key' };

      expect(await failure(db.insert(categories).values(category(userId, { name: 'food' })))).toEqual(top);
      expect(await failure(db.insert(categories).values(category(userId, { kind: 'income', name: 'FOOD', color: null })))).toEqual(top);
    });

    it('are unique among the subcategories of one parent, on insert and on update', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const parent = await insertOne(db, category(userId));
      await insertOne(db, sub(userId, parent.id, 'Other'));
      const second = await insertOne(db, sub(userId, parent.id, 'Misc'));
      const siblings = { code: '23505', constraint: 'categories_sub_name_key' };

      expect(await failure(db.insert(categories).values(sub(userId, parent.id, 'OTHER')))).toEqual(siblings);
      expect(await failure(db.update(categories).set({ name: 'other' }).where(eq(categories.id, second.id)))).toEqual(siblings);
    });

    it('may repeat across parents, between a category and a subcategory, and for another user', async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');
      const food = await insertOne(db, category(sam, { name: 'Food' }));
      const shopping = await insertOne(db, category(sam, { name: 'Shopping', color: 'green' }));

      await db.insert(categories).values([
        sub(sam, food.id, 'Other'),
        sub(sam, shopping.id, 'Other'),
        category(sam, { name: 'Other', color: 'pink' }),
        sub(sam, food.id, 'Food'),
        category(alex, { name: 'Food' }),
      ]);

      expect(await db.select().from(categories)).toHaveLength(7);
    });

    it('can change only their case, and can be taken again once the row is gone', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      const row = await insertOne(db, category(userId, { name: 'food' }));

      await db.update(categories).set({ name: 'Food' }).where(eq(categories.id, row.id));
      await db.delete(categories).where(eq(categories.id, row.id));
      await insertOne(db, category(userId, { name: 'FOOD' }));

      expect(await db.select().from(categories)).toHaveLength(1);
    });
  });

  describe('owner', () => {
    it('must be a user', async () => {
      const { db } = await buildTestApp();

      expect(await failure(db.insert(categories).values(category('00000000-0000-4000-8000-000000000000')))).toEqual({
        code: '23503',
        constraint: 'categories_user_id_users_id_fk',
      });
    });

    it('is deleted with the user, and only that user’s categories go', async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');
      const food = await insertOne(db, category(sam));
      await db.insert(categories).values([sub(sam, food.id, 'Groceries'), category(alex)]);

      await db.delete(users).where(eq(users.id, sam));

      expect(await db.select({ userId: categories.userId }).from(categories)).toEqual([{ userId: alex }]);
    });
  });
});
