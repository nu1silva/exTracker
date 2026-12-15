import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  MAX_AMOUNT_MINOR,
  accountSchema,
  accountsResponseSchema,
  apiErrorSchema,
  categoriesResponseSchema,
  moneyRecordSchema,
  type Account,
  type CreateAccountInput,
} from '@extracker/shared';
import { createAccount, listAccounts, totalsByCurrency } from '../src/accounts.ts';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { APP_URL, buildTestApp, captureOutput, createTestDatabase, signUp } from './support.ts';

type Built = Awaited<ReturnType<typeof buildTestApp>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const ING: CreateAccountInput = {
  name: 'ING checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  openingBalanceMinor: 214000,
  openingDate: '2026-11-01',
};
const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';

/** A request the way the web app sends it: with the cookie and the app's Origin. */
function call(app: Built['app'], method: Method, url: string, cookie: string, body?: unknown) {
  return app.inject({
    method,
    url,
    headers: { cookie, origin: APP_URL, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function addAccount(app: Built['app'], cookie: string, overrides: Record<string, unknown> = {}) {
  const response = await call(app, 'POST', '/api/accounts', cookie, { ...ING, ...overrides });
  if (response.statusCode !== 201) throw new Error(`create failed: ${response.statusCode} ${response.body}`);
  return accountSchema.parse(response.json());
}

async function list(app: Built['app'], cookie: string) {
  const response = await call(app, 'GET', '/api/accounts', cookie);
  expect(response.statusCode).toBe(200);
  return accountsResponseSchema.parse(response.json());
}

function errorOf(response: { json: () => unknown }) {
  return apiErrorSchema.parse(response.json());
}

async function archive(app: Built['app'], cookie: string, id: string) {
  return call(app, 'POST', `/api/accounts/${id}/archive`, cookie);
}

async function restore(app: Built['app'], cookie: string, id: string) {
  return call(app, 'POST', `/api/accounts/${id}/restore`, cookie);
}

/** A record of the given kind on an account, with a category from the suggested set every user starts with. */
async function addRecord(app: Built['app'], cookie: string, accountId: string, kind: 'expense' | 'income', amountMinor: number) {
  const list = categoriesResponseSchema.parse((await call(app, 'GET', '/api/categories', cookie)).json()).categories;
  const category = list.find((c) => c.name === (kind === 'income' ? 'Salary' : 'Groceries'));
  const response = await call(app, 'POST', '/api/records', cookie, {
    kind,
    date: '2026-11-24',
    accountId,
    amountMinor,
    categoryId: category?.id,
  });
  if (response.statusCode !== 201) throw new Error(`record failed: ${response.statusCode} ${response.body}`);
  return moneyRecordSchema.parse(response.json());
}

describe('signed out and from another site', () => {
  const routes: [string, Method, string, unknown][] = [
    ['GET /api/accounts', 'GET', '/api/accounts', undefined],
    ['POST /api/accounts', 'POST', '/api/accounts', ING],
    ['PATCH /api/accounts/:id', 'PATCH', `/api/accounts/${NO_SUCH_ID}`, { name: 'New' }],
    ['DELETE /api/accounts/:id', 'DELETE', `/api/accounts/${NO_SUCH_ID}`, undefined],
    ['POST /api/accounts/:id/archive', 'POST', `/api/accounts/${NO_SUCH_ID}/archive`, undefined],
    ['POST /api/accounts/:id/restore', 'POST', `/api/accounts/${NO_SUCH_ID}/restore`, undefined],
  ];

  it.each(routes)('%s answers 401 without a session', async (_label, method, url, body) => {
    const { app } = await buildTestApp();

    const response = await call(app, method, url, '', body);

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  const writes = routes.filter(([, method]) => method !== 'GET');
  const origins: [string, Record<string, string>][] = [
    ['no Origin header', {}],
    ['another origin', { origin: 'https://evil.example' }],
  ];

  for (const [label, method, url, body] of writes) {
    it.each(origins)(`${label} answers 403 INVALID_ORIGIN with %s, and changes nothing`, async (_origin, headers) => {
      const { app, db } = await buildTestApp();
      const cookie = await signUp(app);

      const response = await app.inject({
        method,
        url,
        // No Content-Type without a body: Fastify answers a bodiless DELETE that has one with 400.
        headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        payload: body === undefined ? undefined : JSON.stringify(body),
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('INVALID_ORIGIN');
      expect(await db.select().from(accounts)).toHaveLength(0);
    });
  }
});

describe('POST /api/accounts', () => {
  it('creates an account and answers 201 with the account, without the owner', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await call(app, 'POST', '/api/accounts', cookie, { ...ING, name: '  ING checking  ' });

    expect(response.statusCode).toBe(201);
    const account = accountSchema.parse(response.json());
    expect(account).toMatchObject({ ...ING, balanceMinor: ING.openingBalanceMinor, archived: false });
    expect(account.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(Object.keys(response.json() as object).sort()).toEqual(Object.keys(account).sort());
    expect((await list(app, cookie)).accounts).toEqual([account]);
  });

  it.each([
    ['an empty institution', { institution: '' }],
    ['a blank institution', { institution: '   ' }],
    ['a null institution', { institution: null }],
    ['no institution', { institution: undefined }],
  ])('stores %s as none', async (_label, overrides) => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const account = await addAccount(app, cookie, overrides);

    expect(account.institution).toBeNull();
  });

  it('keeps the largest amounts, and negative ones, exactly', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const most = await addAccount(app, cookie, { name: 'Most', openingBalanceMinor: MAX_AMOUNT_MINOR });
    const least = await addAccount(app, cookie, { name: 'Least', openingBalanceMinor: -MAX_AMOUNT_MINOR });

    expect(most).toMatchObject({ openingBalanceMinor: MAX_AMOUNT_MINOR, balanceMinor: MAX_AMOUNT_MINOR });
    expect(least).toMatchObject({ openingBalanceMinor: -MAX_AMOUNT_MINOR, balanceMinor: -MAX_AMOUNT_MINOR });
    const stored = (await list(app, cookie)).accounts.map((account) => account.openingBalanceMinor);
    expect(stored.sort((a, b) => a - b)).toEqual([-MAX_AMOUNT_MINOR, MAX_AMOUNT_MINOR]);
  });

  describe('refuses input with 400 INVALID_INPUT, and stores nothing', () => {
    const tooLong = 'x'.repeat(101);
    const cases: [string, Record<string, unknown>, string][] = [
      ['an unknown currency', { currency: 'XAU' }, 'currency'],
      ['a withdrawn currency', { currency: 'BGN' }, 'currency'],
      ['a lower-case currency', { currency: 'eur' }, 'currency'],
      ['a type that is not in the list', { type: 'credit' }, 'type'],
      ['an empty name', { name: '' }, 'name'],
      ['a name of spaces', { name: '   ' }, 'name'],
      ['a name of 101 characters', { name: tooLong }, 'name'],
      ['an institution of 101 characters', { institution: tooLong }, 'institution'],
      // Postgres text cannot hold a NUL character, so it would be a 500.
      ['a name with a null character', { name: 'a\u0000b' }, 'name'],
      ['an institution with a null character', { institution: 'a\u0000b' }, 'institution'],
      ['an amount with decimals', { openingBalanceMinor: 1.5 }, 'openingBalanceMinor'],
      ['an amount above the limit', { openingBalanceMinor: MAX_AMOUNT_MINOR + 1 }, 'openingBalanceMinor'],
      ['an amount below the limit', { openingBalanceMinor: -MAX_AMOUNT_MINOR - 1 }, 'openingBalanceMinor'],
      ['an amount sent as a string', { openingBalanceMinor: '100' }, 'openingBalanceMinor'],
      ['a date that does not exist', { openingDate: '2026-02-30' }, 'openingDate'],
      ['a date in the year 0', { openingDate: '0000-01-01' }, 'openingDate'],
      ['a date with a time', { openingDate: '2026-11-01T00:00:00Z' }, 'openingDate'],
      ['a missing currency', { currency: undefined }, 'currency'],
      ['an owner in the body', { userId: NO_SUCH_ID }, 'userId'],
    ];

    it.each(cases)('%s', async (_label, overrides, field) => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);

      const response = await call(app, 'POST', '/api/accounts', cookie, { ...ING, ...overrides });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response)).toMatchObject({ code: 'INVALID_INPUT' });
      // Names the field, so the form can show what to fix.
      expect(errorOf(response).message).toContain(field);
      expect((await list(app, cookie)).accounts).toEqual([]);
    });

    it('a body that is not JSON', async () => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);

      const response = await app.inject({
        method: 'POST',
        url: '/api/accounts',
        headers: { cookie, origin: APP_URL, 'content-type': 'application/json' },
        payload: '{"name": ',
      });

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBeTruthy();
    });

    it('a request with no body', async () => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);

      const response = await call(app, 'POST', '/api/accounts', cookie);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
    });
  });

  describe('names', () => {
    it('are unique for a user, whatever the case: 409 ACCOUNT_NAME_TAKEN', async () => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);
      await addAccount(app, cookie);

      const response = await call(app, 'POST', '/api/accounts', cookie, { ...ING, name: 'ing CHECKING' });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('ACCOUNT_NAME_TAKEN');
      expect((await list(app, cookie)).accounts).toHaveLength(1);
    });

    it('may be used by another user', async () => {
      const { app } = await buildTestApp();
      const sam = await signUp(app);
      const alex = await signUp(app, 'alex@example.com', 'Alex');

      await addAccount(app, sam);
      await addAccount(app, alex);

      expect((await list(app, alex)).accounts).toHaveLength(1);
    });

    it('let exactly one of two requests at once win', async () => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);

      const [first, second] = await Promise.all([
        call(app, 'POST', '/api/accounts', cookie, ING),
        call(app, 'POST', '/api/accounts', cookie, ING),
      ]);

      expect([first.statusCode, second.statusCode].sort()).toEqual([201, 409]);
      expect((await list(app, cookie)).accounts).toHaveLength(1);
    });
  });
});

describe('GET /api/accounts', () => {
  it('answers with no accounts and no totals for a new user', async () => {
    const { app } = await buildTestApp();

    expect(await list(app, await signUp(app))).toEqual({ accounts: [], totals: [] });
  });

  it('lists only the accounts of the signed-in user', async () => {
    const { app } = await buildTestApp();
    const sam = await signUp(app);
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    const mine = await addAccount(app, sam, { name: 'Mine' });
    await addAccount(app, alex, { name: 'Theirs' });

    expect((await list(app, sam)).accounts).toEqual([mine]);
    expect((await list(app, alex)).accounts.map((account) => account.name)).toEqual(['Theirs']);
  });

  it('orders by name, ignoring case and accents, the same on every database', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    // PGlite sorts by code point, which would put "Émile" last and "Zed" before "bravo".
    for (const name of ['Zed', 'Émile', 'bravo', 'Alpha']) await addAccount(app, cookie, { name });

    expect((await list(app, cookie)).accounts.map((account) => account.name)).toEqual([
      'Alpha',
      'bravo',
      'Émile',
      'Zed',
    ]);
  });

  it('adds up each currency, the base currency first', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);
    await addAccount(app, cookie, { name: 'ING', currency: 'EUR', openingBalanceMinor: 214000 });
    await addAccount(app, cookie, { name: 'Revolut', currency: 'EUR', openingBalanceMinor: 8550 });
    await addAccount(app, cookie, { name: 'Wise USD', currency: 'USD', openingBalanceMinor: 31000 });
    await addAccount(app, cookie, { name: 'Pound', currency: 'GBP', openingBalanceMinor: -500 });

    // The default base currency is EUR.
    expect((await list(app, cookie)).totals).toEqual([
      { currency: 'EUR', balanceMinor: 222550 },
      { currency: 'GBP', balanceMinor: -500 },
      { currency: 'USD', balanceMinor: 31000 },
    ]);

    await db.update(users).set({ baseCurrency: 'USD' });
    expect((await list(app, cookie)).totals.map((total) => total.currency)).toEqual(['USD', 'EUR', 'GBP']);
  });
});

describe('amounts from node-postgres', () => {
  // node-postgres returns bigint as text and PGlite as a number, so the routes' tests alone would
  // not notice a balance that stays text: its sum becomes "0214000-9999…" and GET answers 500.
  // This database gives bigint as text, as production does (the parser for type 20). The sums over
  // records are numeric, which both drivers return as text (checked), so they need mapWith(Number)
  // as well. Fastify's serializer would turn "375570" into 375570, so only a direct test sees it.
  it('are numbers in the list and in the totals, with a record of each kind', async () => {
    const { client, db } = await createTestDatabase(undefined, { parsers: { 20: (value: string) => value } });
    onTestFinished(() => client.close());
    const [user] = await db.insert(users).values({ name: 'Sam', email: 'sam@example.com' }).returning({ id: users.id });
    if (!user) throw new Error('no user');
    await createAccount(db, user.id, { ...ING, name: 'One', openingBalanceMinor: 214000 });
    const two = await createAccount(db, user.id, { ...ING, name: 'Two', openingBalanceMinor: -MAX_AMOUNT_MINOR });
    const one = (await listAccounts(db, user.id)).find((row) => row.name === 'One');
    if (!one) throw new Error('no account');
    const [expenseCategory, incomeCategory] = await db
      .insert(categories)
      .values([
        { userId: user.id, kind: 'expense', name: 'Food', color: 'orange' },
        { userId: user.id, kind: 'income', name: 'Pay' },
      ])
      .returning({ id: categories.id });
    if (!expenseCategory || !incomeCategory) throw new Error('no categories');
    const base = { userId: user.id, date: '2026-11-24', accountId: one.id };
    await db.insert(records).values([
      { ...base, kind: 'expense', amountMinor: 2340, categoryId: expenseCategory.id, categoryKind: 'expense' },
      { ...base, kind: 'income', amountMinor: 100000, categoryId: incomeCategory.id, categoryKind: 'income' },
      { ...base, kind: 'refund', amountMinor: 500, categoryId: expenseCategory.id, categoryKind: 'expense' },
      { ...base, kind: 'transfer', amountMinor: 50000, toAccountId: two.id, toAmountMinor: 53820 },
    ]);

    const rows = await listAccounts(db, user.id);

    expect(rows.map((row) => [typeof row.openingBalanceMinor, typeof row.balanceMinor])).toEqual([
      ['number', 'number'],
      ['number', 'number'],
    ]);
    // One: 214000 - 2340 + 100000 + 500 - 50000. Two: the amount received, in its own currency.
    expect(rows.map((row) => row.balanceMinor)).toEqual([262160, -MAX_AMOUNT_MINOR + 53820]);
    expect(totalsByCurrency(rows, 'EUR')).toEqual([{ currency: 'EUR', balanceMinor: 262160 - MAX_AMOUNT_MINOR + 53820 }]);
  });
});

describe('totalsByCurrency', () => {
  function account(currency: string, balanceMinor: number): Account {
    return {
      id: NO_SUCH_ID,
      name: 'x',
      institution: null,
      type: 'cash',
      currency,
      openingBalanceMinor: balanceMinor,
      openingDate: '2026-11-01',
      balanceMinor,
      archived: false,
    };
  }

  it('is empty without accounts', () => {
    expect(totalsByCurrency([], 'EUR')).toEqual([]);
  });

  it('puts the base currency first even when it has no accounts of its own to sort by', () => {
    const totals = totalsByCurrency([account('AUD', 1), account('USD', 2), account('JPY', 3)], 'USD');

    expect(totals.map((total) => total.currency)).toEqual(['USD', 'AUD', 'JPY']);
  });

  it('sorts by code when no account is in the base currency', () => {
    const totals = totalsByCurrency([account('USD', 1), account('AUD', 2)], 'EUR');

    expect(totals.map((total) => total.currency)).toEqual(['AUD', 'USD']);
  });

  it('adds many large amounts exactly', () => {
    const totals = totalsByCurrency(Array.from({ length: 100 }, () => account('EUR', MAX_AMOUNT_MINOR)), 'EUR');

    expect(totals).toEqual([{ currency: 'EUR', balanceMinor: 100 * MAX_AMOUNT_MINOR }]);
    expect(Number.isSafeInteger(totals[0]?.balanceMinor)).toBe(true);
  });
});

describe('PATCH /api/accounts/:id', () => {
  it('changes the fields it is given and leaves the rest', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await addAccount(app, cookie);

    const response = await call(app, 'PATCH', `/api/accounts/${before.id}`, cookie, {
      name: '  Renamed  ',
      openingBalanceMinor: 5,
      type: 'savings',
      openingDate: '2026-10-31',
    });

    expect(response.statusCode).toBe(200);
    expect(accountSchema.parse(response.json())).toEqual({
      ...before,
      name: 'Renamed',
      openingBalanceMinor: 5,
      balanceMinor: 5,
      type: 'savings',
      openingDate: '2026-10-31',
    });
    expect((await list(app, cookie)).accounts).toHaveLength(1);
  });

  it.each([
    ['null', null],
    ['an empty string', ''],
  ])('clears the institution with %s', async (_label, institution) => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await addAccount(app, cookie);

    const response = await call(app, 'PATCH', `/api/accounts/${before.id}`, cookie, { institution });

    expect(accountSchema.parse(response.json())).toEqual({ ...before, institution: null });
  });

  it('answers 200 and changes nothing for {}', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await addAccount(app, cookie);

    const response = await call(app, 'PATCH', `/api/accounts/${before.id}`, cookie, {});

    expect(response.statusCode).toBe(200);
    expect(accountSchema.parse(response.json())).toEqual(before);
  });

  it.each([
    ['the currency', { currency: 'USD' }, 'currency'],
    ['an owner', { userId: NO_SUCH_ID }, 'userId'],
    ['an empty name', { name: '' }, 'name'],
    ['an amount with decimals', { openingBalanceMinor: 0.5 }, 'openingBalanceMinor'],
  ])('refuses %s with 400, and changes nothing', async (_label, body, field) => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await addAccount(app, cookie);

    const response = await call(app, 'PATCH', `/api/accounts/${before.id}`, cookie, body);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response)).toMatchObject({ code: 'INVALID_INPUT' });
    expect(errorOf(response).message).toContain(field);
    expect((await list(app, cookie)).accounts).toEqual([before]);
  });

  it('refuses a name another account has, whatever the case, and lets an account change its own case', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const first = await addAccount(app, cookie, { name: 'ING checking' });
    const second = await addAccount(app, cookie, { name: 'Savings' });

    const taken = await call(app, 'PATCH', `/api/accounts/${second.id}`, cookie, { name: 'ing CHECKING' });
    expect(taken.statusCode).toBe(409);
    expect(errorOf(taken).code).toBe('ACCOUNT_NAME_TAKEN');
    expect((await list(app, cookie)).accounts.find((account) => account.id === second.id)?.name).toBe('Savings');

    const own = await call(app, 'PATCH', `/api/accounts/${first.id}`, cookie, { name: 'ING Checking' });
    expect(own.statusCode).toBe(200);
    expect(accountSchema.parse(own.json()).name).toBe('ING Checking');
  });
});

describe('DELETE /api/accounts/:id', () => {
  it('answers 204 with no body, and the account is gone', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const { id } = await addAccount(app, cookie);

    const response = await call(app, 'DELETE', `/api/accounts/${id}`, cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect((await list(app, cookie)).accounts).toEqual([]);
  });

  it('answers 404 the second time', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const { id } = await addAccount(app, cookie);
    await call(app, 'DELETE', `/api/accounts/${id}`, cookie);

    const again = await call(app, 'DELETE', `/api/accounts/${id}`, cookie);

    expect(again.statusCode).toBe(404);
    expect(errorOf(again).code).toBe('NOT_FOUND');
  });

  it('frees the name', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const { id } = await addAccount(app, cookie);
    await call(app, 'DELETE', `/api/accounts/${id}`, cookie);

    await addAccount(app, cookie);

    expect((await list(app, cookie)).accounts).toHaveLength(1);
  });
});

describe('POST /api/accounts/:id/archive and /restore', () => {
  it('archive an account at zero and restore it, and a second click changes nothing', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await addAccount(app, cookie, { openingBalanceMinor: 0 });

    const archived = await archive(app, cookie, before.id);
    expect(archived.statusCode).toBe(200);
    expect(accountSchema.parse(archived.json())).toEqual({ ...before, archived: true });
    const [{ archivedAt } = { archivedAt: null }] = await db.select({ archivedAt: accounts.archivedAt }).from(accounts);
    expect(archivedAt).toBeInstanceOf(Date);

    const again = await archive(app, cookie, before.id);
    expect(again.statusCode).toBe(200);
    expect(accountSchema.parse(again.json())).toEqual({ ...before, archived: true });
    // The first archiving time is kept.
    expect((await db.select({ archivedAt: accounts.archivedAt }).from(accounts))[0]?.archivedAt).toEqual(archivedAt);

    const restored = await restore(app, cookie, before.id);
    expect(restored.statusCode).toBe(200);
    expect(accountSchema.parse(restored.json())).toEqual(before);

    const restoredAgain = await restore(app, cookie, before.id);
    expect(restoredAgain.statusCode).toBe(200);
    expect(accountSchema.parse(restoredAgain.json())).toEqual(before);
  });

  // These two fail if the balance in the update read the wrong columns: every balance would then
  // be the opening balance.
  it('refuses an account opened at zero that has a record since, and leaves it active', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const account = await addAccount(app, cookie, { openingBalanceMinor: 0 });
    await addRecord(app, cookie, account.id, 'income', 100);

    const response = await archive(app, cookie, account.id);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('ACCOUNT_NOT_EMPTY');
    expect((await list(app, cookie)).accounts[0]).toMatchObject({ balanceMinor: 100, archived: false });
  });

  it('archives an account whose records bring it to zero', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const account = await addAccount(app, cookie, { openingBalanceMinor: 5000 });
    await addRecord(app, cookie, account.id, 'expense', 5000);

    const response = await archive(app, cookie, account.id);

    expect(response.statusCode).toBe(200);
    expect(accountSchema.parse(response.json())).toMatchObject({ openingBalanceMinor: 5000, balanceMinor: 0, archived: true });
  });

  it('refuses an account whose opening balance is not zero', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const account = await addAccount(app, cookie, { openingBalanceMinor: -1 });

    const response = await archive(app, cookie, account.id);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('ACCOUNT_NOT_EMPTY');
  });

  it('keeps an archived account in the list and in the totals', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    await addAccount(app, cookie, { name: 'ING', openingBalanceMinor: 1000 });
    const dollars = await addAccount(app, cookie, { name: 'Wise USD', currency: 'USD', openingBalanceMinor: 0 });

    await archive(app, cookie, dollars.id);

    const body = await list(app, cookie);
    expect(body.accounts.map((account) => [account.name, account.archived])).toEqual([
      ['ING', false],
      ['Wise USD', true],
    ]);
    expect(body.totals).toEqual([
      { currency: 'EUR', balanceMinor: 1000 },
      { currency: 'USD', balanceMinor: 0 },
    ]);
  });

  it("answers 404 for another user's account, a missing one and a malformed id, and changes nothing", async () => {
    const { app } = await buildTestApp();
    const sam = await signUp(app);
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    const theirs = await addAccount(app, sam, { openingBalanceMinor: 0 });
    const archivedOfTheirs = await addAccount(app, sam, { name: 'Old', openingBalanceMinor: 0 });
    await archive(app, sam, archivedOfTheirs.id);

    for (const id of [theirs.id, NO_SUCH_ID, 'not-a-uuid']) {
      const response = await archive(app, alex, id);
      expect([response.statusCode, errorOf(response).code]).toEqual([404, 'NOT_FOUND']);
    }
    for (const id of [archivedOfTheirs.id, NO_SUCH_ID, 'not-a-uuid']) {
      const response = await restore(app, alex, id);
      expect([response.statusCode, errorOf(response).code]).toEqual([404, 'NOT_FOUND']);
    }
    expect((await list(app, sam)).accounts.map((account) => [account.name, account.archived])).toEqual([
      ['ING checking', false],
      ['Old', true],
    ]);
  });
});

describe('an archived account', () => {
  async function archivedAccount() {
    const built = await buildTestApp();
    const cookie = await signUp(built.app);
    const account = await addAccount(built.app, cookie, { openingBalanceMinor: 0 });
    await archive(built.app, cookie, account.id);
    return { ...built, cookie, account: { ...account, archived: true } };
  }

  it('can be renamed, and change its institution and type', async () => {
    const { app, cookie, account } = await archivedAccount();

    const response = await call(app, 'PATCH', `/api/accounts/${account.id}`, cookie, {
      name: 'ING checking, closed 2026',
      institution: null,
      type: 'savings',
    });

    expect(response.statusCode).toBe(200);
    expect(accountSchema.parse(response.json())).toEqual({
      ...account,
      name: 'ING checking, closed 2026',
      institution: null,
      type: 'savings',
    });
  });

  it.each([
    ['opening balance', { openingBalanceMinor: 1 }],
    ['opening date', { openingDate: '2026-10-01' }],
    ['opening balance with a new name', { name: 'Renamed', openingBalanceMinor: 1 }],
  ])('refuses a new %s with 409 ACCOUNT_ARCHIVED, and changes nothing', async (_label, body) => {
    const { app, cookie, account } = await archivedAccount();

    const response = await call(app, 'PATCH', `/api/accounts/${account.id}`, cookie, body);

    expect(response.statusCode).toBe(409);
    expect(errorOf(response).code).toBe('ACCOUNT_ARCHIVED');
    expect((await list(app, cookie)).accounts).toEqual([account]);
  });

  it("accepts the edit form's whole body when the opening values are unchanged", async () => {
    const { app, cookie, account } = await archivedAccount();

    const response = await call(app, 'PATCH', `/api/accounts/${account.id}`, cookie, {
      name: 'Closed',
      institution: account.institution,
      type: account.type,
      openingBalanceMinor: account.openingBalanceMinor,
      openingDate: account.openingDate,
    });

    expect(response.statusCode).toBe(200);
    expect(accountSchema.parse(response.json())).toEqual({ ...account, name: 'Closed' });
  });

  it('keeps its name, so another account cannot take it until it is renamed (D3)', async () => {
    const { app, cookie, account } = await archivedAccount();

    const taken = await call(app, 'POST', '/api/accounts', cookie, { ...ING, name: account.name });
    expect(taken.statusCode).toBe(409);
    expect(errorOf(taken)).toMatchObject({ code: 'ACCOUNT_NAME_TAKEN' });
    expect(errorOf(taken).message).toContain('archived');

    await call(app, 'PATCH', `/api/accounts/${account.id}`, cookie, { name: 'Closed' });
    expect((await call(app, 'POST', '/api/accounts', cookie, { ...ING, name: account.name })).statusCode).toBe(201);
  });

  it('can be deleted without records, and not with them', async () => {
    const { app, cookie, account } = await archivedAccount();
    const used = await addAccount(app, cookie, { name: 'Used', openingBalanceMinor: 5000 });
    await addRecord(app, cookie, used.id, 'expense', 5000);
    await archive(app, cookie, used.id);

    const empty = await call(app, 'DELETE', `/api/accounts/${account.id}`, cookie);
    const withRecords = await call(app, 'DELETE', `/api/accounts/${used.id}`, cookie);

    expect(empty.statusCode).toBe(204);
    expect(withRecords.statusCode).toBe(409);
    expect(errorOf(withRecords).code).toBe('ACCOUNT_HAS_RECORDS');
    expect((await list(app, cookie)).accounts.map((a) => a.name)).toEqual(['Used']);
  });
});

describe('the accounts of other users', () => {
  it('answer 404 to PATCH and DELETE, and stay as they were', async () => {
    const { app, db } = await buildTestApp();
    const sam = await signUp(app);
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    const theirs = await addAccount(app, sam);

    const patched = await call(app, 'PATCH', `/api/accounts/${theirs.id}`, alex, { name: 'Taken over' });
    const deleted = await call(app, 'DELETE', `/api/accounts/${theirs.id}`, alex);

    for (const response of [patched, deleted]) {
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('NOT_FOUND');
    }
    expect((await list(app, sam)).accounts).toEqual([theirs]);
    expect((await list(app, alex)).accounts).toEqual([]);
    expect(await db.select().from(accounts).where(eq(accounts.id, theirs.id))).toHaveLength(1);
  });

  it('answer exactly as an account that does not exist, so ids cannot be probed', async () => {
    const { app } = await buildTestApp();
    const sam = await signUp(app);
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    const theirs = await addAccount(app, sam);

    for (const method of ['PATCH', 'DELETE'] as const) {
      const body = method === 'PATCH' ? { name: 'Other' } : undefined;
      const stranger = await call(app, method, `/api/accounts/${theirs.id}`, alex, body);
      const missing = await call(app, method, `/api/accounts/${NO_SUCH_ID}`, alex, body);

      expect([stranger.statusCode, stranger.json()]).toEqual([missing.statusCode, missing.json()]);
    }
  });
});

describe('a malformed id', () => {
  it.each(['not-a-uuid', '123', 'DROP%20TABLE', '00000000-0000-4000-8000-00000000000'])(
    'answers 404 for %s, not 500',
    async (id) => {
      const { app } = await buildTestApp();
      const cookie = await signUp(app);

      const patched = await call(app, 'PATCH', `/api/accounts/${id}`, cookie, { name: 'New' });
      const deleted = await call(app, 'DELETE', `/api/accounts/${id}`, cookie);

      for (const response of [patched, deleted]) {
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('NOT_FOUND');
      }
    },
  );
});

describe('logs', () => {
  it('hold no account name or amount when the database refuses the insert, only the error code', async () => {
    const output = captureOutput();
    const { app, db } = await buildTestApp({}, {}, output.fastifyOptions);
    const cookie = await signUp(app);
    await db.execute(sql`alter table accounts add constraint reject_every_row check (false)`);

    const response = await call(app, 'POST', '/api/accounts', cookie, {
      ...ING,
      name: 'secret-name-9f3a',
      institution: 'secret-bank-77e1',
      openingBalanceMinor: 987654321,
    });

    expect(response.statusCode).toBe(500);
    expect(errorOf(response).code).toBe('INTERNAL_SERVER_ERROR');
    // The failure is logged, with what finds it...
    expect(output.pino()).toContain('23514');
    expect(output.pino()).toContain('reject_every_row');
    // ...and without what people typed.
    for (const value of ['secret-name-9f3a', 'secret-bank-77e1', '987654321']) {
      expect(output.pino()).not.toContain(value);
      expect(output.console()).not.toContain(value);
    }
  });
});
