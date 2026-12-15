import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_TYPES, MAX_AMOUNT_MINOR } from '@extracker/shared';
import { accounts, users } from '../src/db/schema.ts';
import { buildTestApp } from './support.ts';

// The rules the `accounts` table itself keeps, whatever the routes do: the API refuses bad input
// first, and these constraints are what holds when it has a bug or two requests race.

type Db = Awaited<ReturnType<typeof buildTestApp>>['db'];

async function addUser(db: Db, email = 'sam@example.com') {
  const [user] = await db.insert(users).values({ name: 'Sam', email }).returning({ id: users.id });
  if (!user) throw new Error('no user');
  return user.id;
}

function account(userId: string, overrides: Partial<typeof accounts.$inferInsert> = {}) {
  return {
    userId,
    name: 'ING checking',
    type: 'checking',
    currency: 'EUR',
    openingDate: '2026-11-01',
    ...overrides,
  };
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

describe('the accounts table', () => {
  it('fills in the id, the dates and a zero balance', async () => {
    const { db } = await buildTestApp();
    const userId = await addUser(db);

    const [row] = await db.insert(accounts).values(account(userId)).returning();

    expect(row).toMatchObject({ userId, institution: null, openingBalanceMinor: 0, openingDate: '2026-11-01' });
    expect(row?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(row?.createdAt).toBeInstanceOf(Date);
    expect(row?.updatedAt).toBeInstanceOf(Date);
  });

  it('keeps the exact amounts, the negative ones, and the date as written', async () => {
    const { db } = await buildTestApp();
    const userId = await addUser(db);

    await db.insert(accounts).values([
      account(userId, { name: 'Most', openingBalanceMinor: MAX_AMOUNT_MINOR }),
      account(userId, { name: 'Least', openingBalanceMinor: -MAX_AMOUNT_MINOR, openingDate: '2024-02-29' }),
    ]);

    const rows = await db.select().from(accounts).where(eq(accounts.userId, userId));
    const byName = Object.fromEntries(rows.map((row) => [row.name, row]));
    expect(byName.Most?.openingBalanceMinor).toBe(MAX_AMOUNT_MINOR);
    expect(byName.Least?.openingBalanceMinor).toBe(-MAX_AMOUNT_MINOR);
    expect(byName.Least?.openingDate).toBe('2024-02-29');
  });

  describe('type', () => {
    it.each(ACCOUNT_TYPES)('accepts %s, so the CHECK matches the shared list', async (type) => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);

      const [row] = await db.insert(accounts).values(account(userId, { type })).returning({ type: accounts.type });

      expect(row?.type).toBe(type);
    });

    it('refuses a type that is not in the list', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);

      expect(await failure(db.insert(accounts).values(account(userId, { type: 'credit' })))).toEqual({
        code: '23514',
        constraint: 'accounts_type_check',
      });
    });
  });

  describe('currency', () => {
    it.each(['eur', 'EURO', 'EU', 'E1R', ' EUR', 'EUR\n'])('refuses %j', async (currency) => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);

      expect(await failure(db.insert(accounts).values(account(userId, { currency })))).toEqual({
        code: '23514',
        constraint: 'accounts_currency_check',
      });
    });
  });

  describe('names', () => {
    it('are unique for a user, whatever the case', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      await db.insert(accounts).values(account(userId, { name: 'ING checking' }));

      expect(await failure(db.insert(accounts).values(account(userId, { name: 'ing CHECKING' })))).toEqual({
        code: '23505',
        constraint: 'accounts_user_name_key',
      });
    });

    it('may repeat for another user, and for the same user in another name', async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');

      await db.insert(accounts).values([
        account(sam, { name: 'ING checking' }),
        account(alex, { name: 'ING checking' }),
        account(sam, { name: 'ING savings' }),
      ]);

      expect(await db.select().from(accounts)).toHaveLength(3);
    });

    it('can be taken again once the account is gone', async () => {
      const { db } = await buildTestApp();
      const userId = await addUser(db);
      await db.insert(accounts).values(account(userId));
      await db.delete(accounts).where(eq(accounts.userId, userId));

      await db.insert(accounts).values(account(userId));

      expect(await db.select().from(accounts)).toHaveLength(1);
    });
  });

  describe('owner', () => {
    it('must be a user', async () => {
      const { db } = await buildTestApp();

      expect(
        await failure(db.insert(accounts).values(account('00000000-0000-4000-8000-000000000000'))),
      ).toEqual({ code: '23503', constraint: 'accounts_user_id_users_id_fk' });
    });

    it('is deleted with the user, and only that user’s accounts go', async () => {
      const { db } = await buildTestApp();
      const sam = await addUser(db, 'sam@example.com');
      const alex = await addUser(db, 'alex@example.com');
      await db.insert(accounts).values([account(sam, { name: 'One' }), account(sam, { name: 'Two' }), account(alex)]);

      await db.delete(users).where(eq(users.id, sam));

      const left = await db.select({ userId: accounts.userId }).from(accounts);
      expect(left).toEqual([{ userId: alex }]);
    });
  });

  it('starts active, and archived_at takes a time and null again', async () => {
    const { db } = await buildTestApp();
    const userId = await addUser(db);
    const [created] = await db.insert(accounts).values(account(userId)).returning();
    const id = created?.id ?? '';
    const when = new Date('2026-12-15T10:00:00Z');

    expect(created?.archivedAt).toBeNull();
    const [archived] = await db.update(accounts).set({ archivedAt: when }).where(eq(accounts.id, id)).returning();
    expect(archived?.archivedAt).toEqual(when);
    const [restored] = await db.update(accounts).set({ archivedAt: null }).where(eq(accounts.id, id)).returning();
    expect(restored?.archivedAt).toBeNull();
  });

  it('sets updated_at on an update through Drizzle', async () => {
    const { db } = await buildTestApp();
    const userId = await addUser(db);
    const old = new Date('2020-01-01T00:00:00Z');
    const [created] = await db
      .insert(accounts)
      .values({ ...account(userId), createdAt: old, updatedAt: old })
      .returning({ id: accounts.id });

    const [updated] = await db
      .update(accounts)
      .set({ name: 'Renamed' })
      .where(eq(accounts.id, created?.id ?? ''))
      .returning({ createdAt: accounts.createdAt, updatedAt: accounts.updatedAt });

    expect(updated?.createdAt).toEqual(old);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(old.getTime());
  });
});
