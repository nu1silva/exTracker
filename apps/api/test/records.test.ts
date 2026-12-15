import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT_MINOR,
  accountSchema,
  accountsResponseSchema,
  apiErrorSchema,
  categoriesResponseSchema,
  latestRecordDate,
  moneyRecordSchema,
  recordsResponseSchema,
  type Category,
} from '@extracker/shared';
import { accounts, categories, records } from '../src/db/schema.ts';
import { APP_URL, buildTestApp, captureOutput, signUp } from './support.ts';

type Built = Awaited<ReturnType<typeof buildTestApp>>;
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';
const DAY_MS = 24 * 60 * 60 * 1000;

const ING = { name: 'ING checking', type: 'checking', currency: 'EUR', openingBalanceMinor: 214000, openingDate: '2026-11-01' };
const WISE = { name: 'Wise USD', type: 'checking', currency: 'USD', openingBalanceMinor: 31000, openingDate: '2026-11-01' };
const SAVINGS = { name: 'Savings', type: 'savings', currency: 'EUR', openingBalanceMinor: 100000, openingDate: '2026-11-01' };

/** A request the way the web app sends it: with the cookie and the app's Origin. */
function call(app: Built['app'], method: Method, url: string, cookie: string, body?: unknown) {
  return app.inject({
    method,
    url,
    headers: { cookie, origin: APP_URL, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });
}

function errorOf(response: { json: () => unknown }) {
  return apiErrorSchema.parse(response.json());
}

async function addAccount(app: Built['app'], cookie: string, body: Record<string, unknown>) {
  const response = await call(app, 'POST', '/api/accounts', cookie, body);
  if (response.statusCode !== 201) throw new Error(`account failed: ${response.statusCode} ${response.body}`);
  return accountSchema.parse(response.json());
}

async function categoriesOf(app: Built['app'], cookie: string) {
  const response = await call(app, 'GET', '/api/categories', cookie);
  return categoriesResponseSchema.parse(response.json()).categories;
}

/** A category by name, and by its parent's name for a subcategory. Every new user has the suggested set. */
function find(list: Category[], name: string, parentName?: string) {
  const parentId = parentName === undefined ? null : (list.find((c) => c.name === parentName && c.parentId === null)?.id ?? 'none');
  const found = list.find((c) => c.name === name && c.parentId === parentId);
  if (!found) throw new Error(`no category ${parentName ?? ''} ${name}`);
  return found;
}

/** Sam with three accounts (two in euros) and the suggested categories, and Alex with one of each. */
async function setup() {
  const built = await buildTestApp();
  const { app } = built;
  const cookie = await signUp(app, 'sam@example.com');
  const alexCookie = await signUp(app, 'alex@example.com', 'Alex');
  const list = await categoriesOf(app, cookie);
  const alexList = await categoriesOf(app, alexCookie);
  return {
    ...built,
    cookie,
    alexCookie,
    ing: await addAccount(app, cookie, ING),
    wise: await addAccount(app, cookie, WISE),
    savings: await addAccount(app, cookie, SAVINGS),
    alexAccount: await addAccount(app, alexCookie, { ...ING, name: 'Alex bank' }),
    food: find(list, 'Food'),
    groceries: find(list, 'Groceries', 'Food'),
    creditCard: find(list, 'Credit card bill'),
    salary: find(list, 'Salary', 'Income'),
    alexFood: find(alexList, 'Food'),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Request bodies of each kind, valid unless `overrides` break them. */
function expense(s: Setup, overrides: Record<string, unknown> = {}) {
  return { kind: 'expense', date: '2026-11-24', accountId: s.ing.id, amountMinor: 2340, categoryId: s.groceries.id, ...overrides };
}
function income(s: Setup, overrides: Record<string, unknown> = {}) {
  return expense(s, { kind: 'income', categoryId: s.salary.id, amountMinor: 250000, ...overrides });
}
function refund(s: Setup, overrides: Record<string, unknown> = {}) {
  return expense(s, { kind: 'refund', amountMinor: 500, ...overrides });
}
function transfer(s: Setup, overrides: Record<string, unknown> = {}) {
  return { kind: 'transfer', date: '2026-11-24', accountId: s.ing.id, toAccountId: s.wise.id, amountMinor: 50000, toAmountMinor: 53820, ...overrides };
}

async function post(s: Setup, body: unknown, cookie = s.cookie) {
  return call(s.app, 'POST', '/api/records', cookie, body);
}

async function addRecord(s: Setup, body: unknown, cookie = s.cookie) {
  const response = await post(s, body, cookie);
  if (response.statusCode !== 201) throw new Error(`record failed: ${response.statusCode} ${response.body}`);
  return moneyRecordSchema.parse(response.json());
}

async function balances(s: Setup, cookie = s.cookie) {
  const response = await call(s.app, 'GET', '/api/accounts', cookie);
  expect(response.statusCode).toBe(200);
  const body = accountsResponseSchema.parse(response.json());
  return { byName: Object.fromEntries(body.accounts.map((a) => [a.name, a.balanceMinor])), totals: body.totals };
}

const utcToday = () => new Date().toISOString().slice(0, 10);
const addDays = (isoDate: string, days: number) => new Date(Date.parse(isoDate) + days * DAY_MS).toISOString().slice(0, 10);

describe('signed out and from another site', () => {
  const routes: [string, Method, string, unknown][] = [
    ['GET /api/records', 'GET', '/api/records?from=2026-11-01&to=2026-11-30', undefined],
    ['GET /api/records/:id', 'GET', `/api/records/${NO_SUCH_ID}`, undefined],
    ['POST /api/records', 'POST', '/api/records', { kind: 'expense' }],
    ['PUT /api/records/:id', 'PUT', `/api/records/${NO_SUCH_ID}`, { kind: 'expense' }],
    ['DELETE /api/records/:id', 'DELETE', `/api/records/${NO_SUCH_ID}`, undefined],
  ];

  it.each(routes)('%s answers 401 without a session', async (_label, method, url, body) => {
    const { app } = await buildTestApp();

    const response = await call(app, method, url, '', body);

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  const origins: [string, Record<string, string>][] = [
    ['no Origin header', {}],
    ['another origin', { origin: 'https://evil.example' }],
  ];

  for (const method of ['POST', 'PUT', 'DELETE'] as const) {
    it.each(origins)(`${method} answers 403 INVALID_ORIGIN with %s, and changes nothing`, async (_label, headers) => {
      const s = await setup();
      const existing = await addRecord(s, expense(s));
      const url = method === 'POST' ? '/api/records' : `/api/records/${existing.id}`;

      // No content-type without a body: Fastify refuses an empty body that is labelled JSON.
      const response = await s.app.inject({
        method,
        url,
        headers: { cookie: s.cookie, ...(method === 'DELETE' ? {} : { 'content-type': 'application/json' }), ...headers },
        payload: method === 'DELETE' ? undefined : JSON.stringify(expense(s, { amountMinor: 999 })),
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('INVALID_ORIGIN');
      const rows = await s.db.select().from(records);
      expect(rows.map((row) => [row.id, row.amountMinor])).toEqual([[existing.id, 2340]]);
    });
  }
});

describe('POST /api/records', () => {
  it.each([
    ['expense', expense],
    ['income', income],
    ['refund', refund],
  ] as const)('creates an %s, and answers 201 with the record and no owner', async (kind, make) => {
    const s = await setup();
    const body = make(s, { description: 'Albert Heijn' });

    const response = await post(s, body);

    expect(response.statusCode).toBe(201);
    expect(moneyRecordSchema.parse(response.json())).toMatchObject({
      kind,
      date: '2026-11-24',
      description: 'Albert Heijn',
      accountId: s.ing.id,
      amountMinor: body.amountMinor,
      categoryId: body.categoryId,
      toAccountId: null,
      toAmountMinor: null,
    });
    expect(response.json()).not.toHaveProperty('userId');
    expect(await s.db.select().from(records)).toHaveLength(1);
  });

  it('trims the description, and an empty one becomes null', async () => {
    const s = await setup();

    expect((await addRecord(s, expense(s, { description: '  Albert Heijn ' }))).description).toBe('Albert Heijn');
    expect((await addRecord(s, expense(s, { description: '   ' }))).description).toBeNull();
    expect((await addRecord(s, expense(s))).description).toBeNull();
  });

  it('stores the amount received of a transfer between currencies, and answers with both amounts', async () => {
    const s = await setup();

    const record = await addRecord(s, transfer(s));

    expect(record).toMatchObject({
      kind: 'transfer',
      accountId: s.ing.id,
      toAccountId: s.wise.id,
      amountMinor: 50000,
      toAmountMinor: 53820,
      categoryId: null,
    });
  });

  it('takes the amount sent as the amount received between two accounts in one currency', async () => {
    const s = await setup();
    const { toAmountMinor: _left, ...withoutReceived } = transfer(s, { toAccountId: s.savings.id });

    expect((await addRecord(s, withoutReceived)).toAmountMinor).toBe(50000);
    expect((await addRecord(s, transfer(s, { toAccountId: s.savings.id, toAmountMinor: 50000 }))).toAmountMinor).toBe(50000);
  });

  const refused: [string, (s: Setup) => unknown, RegExp][] = [
    ['an unknown kind', (s) => expense(s, { kind: 'adjustment' }), /^kind: /],
    ['no kind', (s) => expense(s, { kind: undefined }), /^kind: /],
    ['an amount of 0', (s) => expense(s, { amountMinor: 0 }), /^amountMinor: /],
    ['a negative amount', (s) => expense(s, { amountMinor: -1 }), /^amountMinor: /],
    ['a decimal amount', (s) => expense(s, { amountMinor: 1.5 }), /^amountMinor: /],
    ['an amount as a string', (s) => expense(s, { amountMinor: '2340' }), /^amountMinor: /],
    ['an amount above the limit', (s) => expense(s, { amountMinor: MAX_AMOUNT_MINOR + 1 }), /^amountMinor: /],
    ['a date that does not exist', (s) => expense(s, { date: '2026-02-30' }), /^date: /],
    ['the year 0', (s) => expense(s, { date: '0000-01-01' }), /^date: /],
    ['a description of 201 characters', (s) => expense(s, { description: 'x'.repeat(201) }), /^description: /],
    ['a NUL character in the description', (s) => expense(s, { description: 'a\u0000b' }), /^description: /],
    ['a transfer to the same account', (s) => transfer(s, { toAccountId: s.ing.id }), /^toAccountId: /],
    ['a transfer with a category', (s) => transfer(s, { categoryId: s.groceries.id }), /Unrecognized key/],
    ['an expense with a second account', (s) => expense(s, { toAccountId: s.wise.id }), /Unrecognized key/],
    ['a malformed account id', (s) => expense(s, { accountId: 'ing' }), /^accountId: /],
    ['a malformed category id', (s) => expense(s, { categoryId: 'food' }), /^categoryId: /],
    ['a user id', (s) => expense(s, { userId: s.alexAccount.id }), /Unrecognized key/],
    ['a body that is an array', (s) => [expense(s)], /Invalid input/],
    ['no body', () => undefined, /Invalid input/],
    ['a transfer between currencies without the amount received', (s) => transfer(s, { toAmountMinor: undefined }), /^toAmountMinor: Enter the amount received/],
    ['a transfer in one currency with another amount received', (s) => transfer(s, { toAccountId: s.savings.id, toAmountMinor: 49999 }), /^toAmountMinor: A transfer in one currency arrives as sent/],
  ];

  it.each(refused)('refuses %s with 400 INVALID_INPUT, and writes nothing', async (_label, make, message) => {
    const s = await setup();

    const response = await post(s, make(s));

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('INVALID_INPUT');
    expect(errorOf(response).message).toMatch(message);
    expect(await s.db.select().from(records)).toHaveLength(0);
  });

  describe('references', () => {
    it("answers 404 for another user's account, and for a missing one, and writes nothing", async () => {
      const s = await setup();

      for (const accountId of [s.alexAccount.id, NO_SUCH_ID]) {
        const response = await post(s, expense(s, { accountId }));
        expect([response.statusCode, errorOf(response).code]).toEqual([404, 'ACCOUNT_NOT_FOUND']);
      }
      expect(await s.db.select().from(records)).toHaveLength(0);
    });

    it("answers 404 for another user's second account, and a missing one", async () => {
      const s = await setup();

      for (const toAccountId of [s.alexAccount.id, NO_SUCH_ID]) {
        const response = await post(s, transfer(s, { toAccountId }));
        expect([response.statusCode, errorOf(response).code]).toEqual([404, 'ACCOUNT_NOT_FOUND']);
      }
      expect(await s.db.select().from(records)).toHaveLength(0);
    });

    it("answers 404 for another user's category, a missing one, and one of the wrong kind", async () => {
      const s = await setup();
      const attempts = [
        expense(s, { categoryId: s.alexFood.id }),
        expense(s, { categoryId: NO_SUCH_ID }),
        expense(s, { categoryId: s.salary.id }),
        refund(s, { categoryId: s.salary.id }),
        income(s, { categoryId: s.groceries.id }),
      ];

      for (const body of attempts) {
        const response = await post(s, body);
        expect([response.statusCode, errorOf(response).code]).toEqual([404, 'CATEGORY_NOT_FOUND']);
      }
      expect(await s.db.select().from(records)).toHaveLength(0);
    });

    it('treats another user’s account like a missing one: the same answer', async () => {
      const s = await setup();

      const stranger = await post(s, expense(s, { accountId: s.alexAccount.id }));
      const missing = await post(s, expense(s, { accountId: NO_SUCH_ID }));

      expect([stranger.statusCode, stranger.json()]).toEqual([missing.statusCode, missing.json()]);
    });
  });

  it('accepts a subcategory, a category with subcategories and one without (D10)', async () => {
    const s = await setup();

    for (const categoryId of [s.groceries.id, s.food.id, s.creditCard.id]) {
      expect((await addRecord(s, expense(s, { categoryId }))).categoryId).toBe(categoryId);
    }
  });

  describe('opening dates (D2)', () => {
    it('refuses a record on the opening date and before it, and accepts the day after', async () => {
      const s = await setup();

      for (const date of ['2026-11-01', '2026-10-31', '2020-01-01']) {
        const response = await post(s, expense(s, { date }));
        expect([response.statusCode, errorOf(response).code]).toEqual([409, 'BEFORE_OPENING_DATE']);
        expect(errorOf(response).message).toMatch(/^date: /);
      }
      expect((await post(s, expense(s, { date: '2026-11-02' }))).statusCode).toBe(201);
      expect(await s.db.select().from(records)).toHaveLength(1);
    });

    it('applies the opening date of each account of a transfer', async () => {
      const s = await setup();
      const late = await addAccount(s.app, s.cookie, { ...SAVINGS, name: 'Late', openingDate: '2026-11-20' });

      // To the late account, from it, and on its opening date.
      for (const body of [
        transfer(s, { toAccountId: late.id, toAmountMinor: undefined, date: '2026-11-10' }),
        transfer(s, { accountId: late.id, toAccountId: s.savings.id, toAmountMinor: undefined, date: '2026-11-10' }),
        transfer(s, { toAccountId: late.id, toAmountMinor: undefined, date: '2026-11-20' }),
      ]) {
        const response = await post(s, body);
        expect([response.statusCode, errorOf(response).code]).toEqual([409, 'BEFORE_OPENING_DATE']);
      }
      expect((await post(s, transfer(s, { toAccountId: late.id, toAmountMinor: undefined, date: '2026-11-21' }))).statusCode).toBe(201);
    });

    it('refuses to move a record onto the opening date with a replace', async () => {
      const s = await setup();
      const existing = await addRecord(s, expense(s));

      const response = await call(s.app, 'PUT', `/api/records/${existing.id}`, s.cookie, expense(s, { date: '2026-11-01' }));

      expect([response.statusCode, errorOf(response).code]).toEqual([409, 'BEFORE_OPENING_DATE']);
      expect((await s.db.select().from(records))[0]?.date).toBe('2026-11-24');
    });
  });

  describe('the horizon (D21)', () => {
    it('accepts a date a year from today and refuses one three days past it, for a create and a replace', async () => {
      const s = await setup();
      const lastDay = latestRecordDate(utcToday());
      const tooLate = addDays(lastDay, 3);
      const existing = await addRecord(s, expense(s));

      expect((await post(s, expense(s, { date: lastDay }))).statusCode).toBe(201);
      const created = await post(s, expense(s, { date: tooLate }));
      expect([created.statusCode, errorOf(created).code, errorOf(created).message]).toEqual([
        400,
        'INVALID_INPUT',
        'date: Choose a date within a year from today',
      ]);

      const put = (date: string) => call(s.app, 'PUT', `/api/records/${existing.id}`, s.cookie, expense(s, { date }));
      expect((await put(lastDay)).statusCode).toBe(200);
      expect((await put(tooLate)).statusCode).toBe(400);
    });
  });
});

describe('GET /api/records', () => {
  const list = async (s: Setup, query: string, cookie = s.cookie) =>
    call(s.app, 'GET', `/api/records${query}`, cookie);

  it("lists only the user's records in the period, both ends included", async () => {
    const s = await setup();
    const first = await addRecord(s, expense(s, { date: '2026-11-05' }));
    const last = await addRecord(s, expense(s, { date: '2026-11-30' }));
    await addRecord(s, expense(s, { date: '2026-11-15' }));
    // Just outside the period on both sides, and another user's record inside it.
    await addRecord(s, expense(s, { date: '2026-11-04' }));
    await addRecord(s, expense(s, { date: '2026-12-01' }));
    await addRecord(
      s,
      { kind: 'expense', date: '2026-11-15', accountId: s.alexAccount.id, amountMinor: 1, categoryId: s.alexFood.id },
      s.alexCookie,
    );

    const response = await list(s, '?from=2026-11-05&to=2026-11-30');

    expect(response.statusCode).toBe(200);
    const body = recordsResponseSchema.parse(response.json());
    expect(body.records.map((record) => record.date)).toEqual(['2026-11-30', '2026-11-15', '2026-11-05']);
    expect(body.records[0]?.id).toBe(last.id);
    expect(body.records[2]?.id).toBe(first.id);
    expect(JSON.stringify(body)).not.toContain('userId');
  });

  it('puts the newest date first, and within a day the one created last', async () => {
    const s = await setup();
    const older = await addRecord(s, expense(s, { date: '2026-11-10', description: 'older' }));
    const first = await addRecord(s, expense(s, { date: '2026-11-20', description: 'first of the day' }));
    const second = await addRecord(s, expense(s, { date: '2026-11-20', description: 'second of the day' }));
    // Settle the creation times, so the test does not depend on the clock's resolution.
    const base = Date.parse('2026-11-20T09:00:00Z');
    for (const [offset, record] of [first, second].entries()) {
      await s.db.update(records).set({ createdAt: new Date(base + offset * 60_000) }).where(eq(records.id, record.id));
    }

    const body = recordsResponseSchema.parse((await list(s, '?from=2026-11-01&to=2026-11-30')).json());

    expect(body.records.map((record) => record.id)).toEqual([second.id, first.id, older.id]);
  });

  it('answers an empty list for a period without records', async () => {
    const s = await setup();

    expect((await list(s, '?from=2026-11-01&to=2026-11-30')).json()).toEqual({ records: [] });
  });

  it.each([
    ['to before from', '?from=2026-11-30&to=2026-11-01', /^to: /],
    ['no from', '?to=2026-11-30', /^from: /],
    ['no to', '?from=2026-11-01', /^to: /],
    ['no dates', '', /^from: /],
    ['a date that does not exist', '?from=2026-02-30&to=2026-03-30', /^from: /],
    ['a span of 367 days', '?from=2026-01-01&to=2027-01-03', /^to: /],
    ['a repeated parameter', '?from=2026-11-01&from=2026-11-02&to=2026-11-30', /^from: /],
  ])('answers 400 INVALID_INPUT for %s', async (_label, query, message) => {
    const s = await setup();

    const response = await list(s, query);

    expect(response.statusCode).toBe(400);
    expect(errorOf(response).code).toBe('INVALID_INPUT');
    expect(errorOf(response).message).toMatch(message);
  });

  it('accepts a span of 366 days', async () => {
    const s = await setup();

    expect((await list(s, '?from=2026-01-01&to=2027-01-02')).statusCode).toBe(200);
  });
});

describe('GET /api/records/:id', () => {
  it('answers the record', async () => {
    const s = await setup();
    const created = await addRecord(s, transfer(s));

    const response = await call(s.app, 'GET', `/api/records/${created.id}`, s.cookie);

    expect(response.statusCode).toBe(200);
    expect(moneyRecordSchema.parse(response.json())).toEqual(created);
  });

  it("answers the same 404 for another user's record, a missing one and a malformed id", async () => {
    const s = await setup();
    const mine = await addRecord(s, expense(s));

    const answers = [];
    for (const [id, cookie] of [[mine.id, s.alexCookie], [NO_SUCH_ID, s.cookie], ['not-a-uuid', s.cookie], ['123', s.cookie]] as const) {
      const response = await call(s.app, 'GET', `/api/records/${id}`, cookie);
      answers.push([response.statusCode, response.json()]);
    }

    for (const answer of answers) expect(answer).toEqual([404, { code: 'NOT_FOUND', message: 'Record not found' }]);
  });
});

describe('PUT /api/records/:id', () => {
  const put = (s: Setup, id: string, body: unknown, cookie = s.cookie) => call(s.app, 'PUT', `/api/records/${id}`, cookie, body);

  it('replaces every field, and keeps the id', async () => {
    const s = await setup();
    const created = await addRecord(s, expense(s, { description: 'Albert Heijn' }));

    const response = await put(s, created.id, {
      kind: 'refund',
      date: '2026-11-25',
      accountId: s.savings.id,
      amountMinor: 700,
      categoryId: s.food.id,
      description: 'Returned',
    });

    expect(response.statusCode).toBe(200);
    expect(moneyRecordSchema.parse(response.json())).toEqual({
      id: created.id,
      kind: 'refund',
      date: '2026-11-25',
      description: 'Returned',
      accountId: s.savings.id,
      amountMinor: 700,
      categoryId: s.food.id,
      toAccountId: null,
      toAmountMinor: null,
    });
    expect(await s.db.select().from(records)).toHaveLength(1);
  });

  it('clears the description when the body has none', async () => {
    const s = await setup();
    const created = await addRecord(s, expense(s, { description: 'Albert Heijn' }));

    expect((moneyRecordSchema.parse((await put(s, created.id, expense(s))).json())).description).toBeNull();
  });

  it('clears and sets the right columns when the kind changes, there and back', async () => {
    const s = await setup();
    const created = await addRecord(s, expense(s));

    const asTransfer = moneyRecordSchema.parse((await put(s, created.id, transfer(s))).json());
    expect(asTransfer).toMatchObject({ kind: 'transfer', categoryId: null, toAccountId: s.wise.id, toAmountMinor: 53820 });

    const backToExpense = moneyRecordSchema.parse((await put(s, created.id, expense(s))).json());
    expect(backToExpense).toMatchObject({ kind: 'expense', categoryId: s.groceries.id, toAccountId: null, toAmountMinor: null });
  });

  it("answers 404 for another user's record and a missing one, and changes nothing", async () => {
    const s = await setup();
    const mine = await addRecord(s, expense(s));
    const theirs = { kind: 'expense', date: '2026-11-24', accountId: s.alexAccount.id, amountMinor: 1, categoryId: s.alexFood.id };

    const stranger = await put(s, mine.id, theirs, s.alexCookie);
    const missing = await put(s, NO_SUCH_ID, theirs, s.alexCookie);

    expect([stranger.statusCode, stranger.json()]).toEqual([missing.statusCode, missing.json()]);
    expect(stranger.statusCode).toBe(404);
    expect(moneyRecordSchema.parse((await call(s.app, 'GET', `/api/records/${mine.id}`, s.cookie)).json())).toEqual(mine);
  });

  it('refuses another user’s account or category in the body, and changes nothing', async () => {
    const s = await setup();
    const mine = await addRecord(s, expense(s));

    const account = await put(s, mine.id, expense(s, { accountId: s.alexAccount.id }));
    const category = await put(s, mine.id, expense(s, { categoryId: s.alexFood.id }));

    expect([account.statusCode, errorOf(account).code]).toEqual([404, 'ACCOUNT_NOT_FOUND']);
    expect([category.statusCode, errorOf(category).code]).toEqual([404, 'CATEGORY_NOT_FOUND']);
    expect(moneyRecordSchema.parse((await call(s.app, 'GET', `/api/records/${mine.id}`, s.cookie)).json())).toEqual(mine);
  });

  it('answers 404 for a malformed id, and 400 for a bad body', async () => {
    const s = await setup();
    const mine = await addRecord(s, expense(s));

    expect((await put(s, 'not-a-uuid', expense(s))).statusCode).toBe(404);
    expect((await put(s, mine.id, expense(s, { amountMinor: 0 }))).statusCode).toBe(400);
  });
});

describe('DELETE /api/records/:id', () => {
  it('deletes the record with 204 and no body, and a second delete answers 404', async () => {
    const s = await setup();
    const created = await addRecord(s, expense(s));

    const first = await call(s.app, 'DELETE', `/api/records/${created.id}`, s.cookie);
    const second = await call(s.app, 'DELETE', `/api/records/${created.id}`, s.cookie);

    expect([first.statusCode, first.body]).toEqual([204, '']);
    expect(second.statusCode).toBe(404);
    expect(await s.db.select().from(records)).toHaveLength(0);
  });

  it("answers 404 for another user's record and a malformed id, and deletes nothing", async () => {
    const s = await setup();
    const mine = await addRecord(s, expense(s));

    expect((await call(s.app, 'DELETE', `/api/records/${mine.id}`, s.alexCookie)).statusCode).toBe(404);
    expect((await call(s.app, 'DELETE', '/api/records/not-a-uuid', s.cookie)).statusCode).toBe(404);
    expect(await s.db.select().from(records)).toHaveLength(1);
  });
});

describe('balances', () => {
  it('count each kind in the right direction, and a transfer on both sides in each currency', async () => {
    const s = await setup();
    expect((await balances(s)).byName).toEqual({ 'ING checking': 214000, 'Wise USD': 31000, Savings: 100000 });

    await addRecord(s, expense(s));
    expect((await balances(s)).byName['ING checking']).toBe(214000 - 2340);
    await addRecord(s, income(s));
    expect((await balances(s)).byName['ING checking']).toBe(214000 - 2340 + 250000);
    await addRecord(s, refund(s));
    expect((await balances(s)).byName['ING checking']).toBe(214000 - 2340 + 250000 + 500);
    await addRecord(s, transfer(s));

    const after = await balances(s);
    expect(after.byName).toEqual({
      'ING checking': 214000 - 2340 + 250000 + 500 - 50000,
      'Wise USD': 31000 + 53820,
      Savings: 100000,
    });
    // The totals are per currency, the base currency (EUR) first.
    expect(after.totals).toEqual([
      { currency: 'EUR', balanceMinor: 214000 - 2340 + 250000 + 500 - 50000 + 100000 },
      { currency: 'USD', balanceMinor: 31000 + 53820 },
    ]);
  });

  it('counts a transfer between two accounts in one currency once on each side', async () => {
    const s = await setup();

    await addRecord(s, transfer(s, { toAccountId: s.savings.id, toAmountMinor: undefined, amountMinor: 10000 }));

    expect((await balances(s)).byName).toMatchObject({ 'ING checking': 204000, Savings: 110000 });
  });

  it('move back when a record is edited or deleted', async () => {
    const s = await setup();
    const spent = await addRecord(s, expense(s));
    const moved = await addRecord(s, transfer(s));

    await call(s.app, 'PUT', `/api/records/${spent.id}`, s.cookie, expense(s, { amountMinor: 3000 }));
    expect((await balances(s)).byName['ING checking']).toBe(214000 - 3000 - 50000);

    await call(s.app, 'PUT', `/api/records/${spent.id}`, s.cookie, expense(s, { accountId: s.savings.id }));
    expect((await balances(s)).byName).toMatchObject({ 'ING checking': 214000 - 50000, Savings: 100000 - 2340 });

    await call(s.app, 'DELETE', `/api/records/${moved.id}`, s.cookie);
    await call(s.app, 'DELETE', `/api/records/${spent.id}`, s.cookie);
    expect((await balances(s)).byName).toEqual({ 'ING checking': 214000, 'Wise USD': 31000, Savings: 100000 });
  });

  it('count a record dated in the future, as the bank will once the day comes (D11)', async () => {
    const s = await setup();

    await addRecord(s, expense(s, { date: latestRecordDate(utcToday()) }));

    expect((await balances(s)).byName['ING checking']).toBe(214000 - 2340);
  });

  it('leave out a record on or before the opening date, which the API refuses but the table allows (D13)', async () => {
    const s = await setup();

    const [owner] = await s.db.select({ userId: accounts.userId }).from(accounts).where(eq(accounts.id, s.ing.id));
    if (!owner) throw new Error('no owner');
    const { userId } = owner;
    const categorized = { userId, kind: 'expense', accountId: s.ing.id, categoryId: s.groceries.id, categoryKind: 'expense' };
    await s.db.insert(records).values([
      { ...categorized, date: '2026-11-01', amountMinor: 1000 },
      { ...categorized, date: '2026-10-15', amountMinor: 2000 },
      { userId, kind: 'transfer', date: '2026-11-01', accountId: s.ing.id, amountMinor: 3000, toAccountId: s.wise.id, toAmountMinor: 3300 },
    ]);

    expect((await balances(s)).byName).toEqual({ 'ING checking': 214000, 'Wise USD': 31000, Savings: 100000 });
    expect(await s.db.select().from(records)).toHaveLength(3);
  });

  it("do not count another user's records", async () => {
    const s = await setup();
    await addRecord(
      s,
      { kind: 'expense', date: '2026-11-24', accountId: s.alexAccount.id, amountMinor: 5000, categoryId: s.alexFood.id },
      s.alexCookie,
    );

    expect((await balances(s)).byName['ING checking']).toBe(214000);
    expect((await balances(s, s.alexCookie)).byName['Alex bank']).toBe(209000);
  });
});

describe('moving the opening date (D2)', () => {
  const patch = (s: Setup, id: string, body: unknown, cookie = s.cookie) => call(s.app, 'PATCH', `/api/accounts/${id}`, cookie, body);

  it('refuses a date on or past a record, on either side of a transfer, and changes nothing', async () => {
    const s = await setup();
    await addRecord(s, transfer(s));

    for (const account of [s.ing, s.wise]) {
      for (const openingDate of ['2026-11-24', '2026-11-25', '2027-01-01']) {
        const response = await patch(s, account.id, { openingDate, name: 'Renamed', openingBalanceMinor: 1 });
        expect([response.statusCode, errorOf(response).code]).toEqual([409, 'RECORDS_BEFORE_OPENING_DATE']);
      }
    }
    const [row] = await s.db.select().from(accounts).where(eq(accounts.id, s.ing.id));
    expect(row).toMatchObject({ name: 'ING checking', openingBalanceMinor: 214000, openingDate: '2026-11-01' });
  });

  it('accepts the day before the record, an earlier day, and the same day', async () => {
    const s = await setup();
    await addRecord(s, transfer(s));

    expect((await patch(s, s.ing.id, { openingDate: '2026-11-23' })).json()).toMatchObject({ openingDate: '2026-11-23' });
    expect((await patch(s, s.ing.id, { openingDate: '2026-10-01' })).json()).toMatchObject({ openingDate: '2026-10-01' });
    expect((await patch(s, s.wise.id, { openingDate: '2026-11-01' })).statusCode).toBe(200);
  });

  it('does not look at records when the body has no date, so a rename still works', async () => {
    const s = await setup();
    await addRecord(s, expense(s));

    expect((await patch(s, s.ing.id, { name: 'Renamed' })).json()).toMatchObject({ name: 'Renamed' });
  });

  it('answers 404 for another user’s account and a missing one, not 409', async () => {
    const s = await setup();
    await addRecord(s, expense(s));

    const stranger = await patch(s, s.ing.id, { openingDate: '2026-11-24' }, s.alexCookie);
    const missing = await patch(s, NO_SUCH_ID, { openingDate: '2026-11-24' });

    expect([stranger.statusCode, missing.statusCode]).toEqual([404, 404]);
  });

  it('keeps the balance as it was when the date moves earlier', async () => {
    const s = await setup();
    await addRecord(s, expense(s));

    const before = (await balances(s)).byName['ING checking'];
    await patch(s, s.ing.id, { openingDate: '2026-10-01' });

    expect((await balances(s)).byName['ING checking']).toBe(before);
  });
});

describe('an archived account (D5)', () => {
  /**
   * "Old", opened at zero, with a transfer in, a transfer out and an expense that bring it back to
   * zero, then archived. Its records touch it on both sides of a transfer.
   */
  async function withArchived() {
    const s = await setup();
    const old = await addAccount(s.app, s.cookie, { ...SAVINGS, name: 'Old', openingBalanceMinor: 0 });
    const transferIn = await addRecord(s, transfer(s, { accountId: s.savings.id, toAccountId: old.id, amountMinor: 1500, toAmountMinor: 1500 }));
    const transferOut = await addRecord(s, transfer(s, { accountId: old.id, toAccountId: s.ing.id, amountMinor: 500, toAmountMinor: 500 }));
    const spent = await addRecord(s, expense(s, { accountId: old.id, amountMinor: 1000 }));
    const archived = await call(s.app, 'POST', `/api/accounts/${old.id}/archive`, s.cookie);
    if (archived.statusCode !== 200) throw new Error(`archive failed: ${archived.statusCode} ${archived.body}`);
    return { ...s, old, frozen: [transferIn, transferOut, spent] };
  }

  const get = (s: Setup, id: string) => call(s.app, 'GET', `/api/records/${id}`, s.cookie);

  it.each([
    ['an expense on it', (s: Setup, old: string) => expense(s, { accountId: old })],
    ['a transfer from it', (s: Setup, old: string) => transfer(s, { accountId: old, toAccountId: s.savings.id, amountMinor: 1, toAmountMinor: 1 })],
    ['a transfer to it', (s: Setup, old: string) => transfer(s, { accountId: s.savings.id, toAccountId: old, amountMinor: 1, toAmountMinor: 1 })],
  ])('refuses %s with 409 ACCOUNT_ARCHIVED, and writes nothing', async (_label, body) => {
    const s = await withArchived();

    const response = await post(s, body(s, s.old.id));

    expect([response.statusCode, errorOf(response).code]).toEqual([409, 'ACCOUNT_ARCHIVED']);
    expect(await s.db.select().from(records)).toHaveLength(3);
  });

  it('refuses to replace or delete its records, on either side of a transfer, and changes nothing', async () => {
    const s = await withArchived();

    for (const record of s.frozen) {
      // The body moves the record to active accounts, so only the record's own accounts can refuse it.
      const replaced = await call(s.app, 'PUT', `/api/records/${record.id}`, s.cookie, expense(s));
      const deleted = await call(s.app, 'DELETE', `/api/records/${record.id}`, s.cookie);

      expect([replaced.statusCode, errorOf(replaced).code]).toEqual([409, 'ACCOUNT_ARCHIVED']);
      expect([deleted.statusCode, errorOf(deleted).code]).toEqual([409, 'ACCOUNT_ARCHIVED']);
      expect(moneyRecordSchema.parse((await get(s, record.id)).json())).toEqual(record);
    }
    expect((await balances(s)).byName.Old).toBe(0);
  });

  it('lets its records be replaced and deleted again once it is restored', async () => {
    const s = await withArchived();
    const [transferIn, , spent] = s.frozen;
    await call(s.app, 'POST', `/api/accounts/${s.old.id}/restore`, s.cookie);

    const replaced = await call(s.app, 'PUT', `/api/records/${spent?.id}`, s.cookie, expense(s, { accountId: s.old.id, amountMinor: 900 }));
    const deleted = await call(s.app, 'DELETE', `/api/records/${transferIn?.id}`, s.cookie);

    expect(replaced.statusCode).toBe(200);
    expect(deleted.statusCode).toBe(204);
  });

  it('refuses to move a record of an active account onto it', async () => {
    const s = await withArchived();
    const mine = await addRecord(s, expense(s));

    const moved = await call(s.app, 'PUT', `/api/records/${mine.id}`, s.cookie, expense(s, { accountId: s.old.id }));
    const transferred = await call(s.app, 'PUT', `/api/records/${mine.id}`, s.cookie, transfer(s, { toAccountId: s.old.id, toAmountMinor: 50000 }));

    for (const response of [moved, transferred]) {
      expect([response.statusCode, errorOf(response).code]).toEqual([409, 'ACCOUNT_ARCHIVED']);
    }
    expect(moneyRecordSchema.parse((await get(s, mine.id)).json())).toEqual(mine);
  });

  it("answers 404 for another user's frozen record, as for any other", async () => {
    const s = await withArchived();
    const [record] = s.frozen;
    const theirs = { kind: 'expense', date: '2026-11-24', accountId: s.alexAccount.id, amountMinor: 1, categoryId: s.alexFood.id };

    const replaced = await call(s.app, 'PUT', `/api/records/${record?.id}`, s.alexCookie, theirs);
    const deleted = await call(s.app, 'DELETE', `/api/records/${record?.id}`, s.alexCookie);
    const missing = await call(s.app, 'DELETE', `/api/records/${NO_SUCH_ID}`, s.alexCookie);

    expect([replaced.statusCode, errorOf(replaced).code]).toEqual([404, 'NOT_FOUND']);
    expect([deleted.statusCode, deleted.json()]).toEqual([missing.statusCode, missing.json()]);
    expect(await s.db.select().from(records)).toHaveLength(3);
  });
});

describe('an archived category (D9)', () => {
  const archive = (s: Setup, id: string) => call(s.app, 'POST', `/api/categories/${id}/archive`, s.cookie);

  it('is refused for a new record, and so is a subcategory of one, with 409 CATEGORY_ARCHIVED', async () => {
    const s = await setup();
    const takeaway = (await categoriesOf(s.app, s.cookie)).find((c) => c.name === 'Restaurants');
    await archive(s, s.creditCard.id);
    await archive(s, s.food.id);

    for (const categoryId of [s.creditCard.id, s.food.id, s.groceries.id, takeaway?.id]) {
      const response = await post(s, expense(s, { categoryId }));
      expect([response.statusCode, errorOf(response).code]).toEqual([409, 'CATEGORY_ARCHIVED']);
    }
    expect(await s.db.select().from(records)).toHaveLength(0);
  });

  it('still answers 404 for one of the wrong kind or another user’s, not 409', async () => {
    const s = await setup();
    await archive(s, s.salary.id);
    await call(s.app, 'POST', `/api/categories/${s.alexFood.id}/archive`, s.alexCookie);

    const wrongKind = await post(s, expense(s, { categoryId: s.salary.id }));
    const theirs = await post(s, expense(s, { categoryId: s.alexFood.id }));

    for (const response of [wrongKind, theirs]) {
      expect([response.statusCode, errorOf(response).code]).toEqual([404, 'CATEGORY_NOT_FOUND']);
    }
  });

  it('stays on a record that has it, which can still be edited', async () => {
    const s = await setup();
    const record = await addRecord(s, expense(s, { categoryId: s.groceries.id }));
    await archive(s, s.food.id);

    const response = await call(s.app, 'PUT', `/api/records/${record.id}`, s.cookie, expense(s, { categoryId: s.groceries.id, amountMinor: 999, description: 'Corrected' }));

    expect(response.statusCode).toBe(200);
    expect(moneyRecordSchema.parse(response.json())).toMatchObject({ categoryId: s.groceries.id, amountMinor: 999, description: 'Corrected' });
  });

  it('cannot be chosen for a record that had another category, and the record stays as it was', async () => {
    const s = await setup();
    const record = await addRecord(s, expense(s, { categoryId: s.creditCard.id }));
    await archive(s, s.food.id);

    const response = await call(s.app, 'PUT', `/api/records/${record.id}`, s.cookie, expense(s, { categoryId: s.groceries.id }));

    expect([response.statusCode, errorOf(response).code]).toEqual([409, 'CATEGORY_ARCHIVED']);
    expect(moneyRecordSchema.parse((await call(s.app, 'GET', `/api/records/${record.id}`, s.cookie)).json())).toEqual(record);
  });

  it("answers 404, not 409, for another user's record with an archived category in the body", async () => {
    const s = await setup();
    const record = await addRecord(s, expense(s));
    const alexList = await categoriesOf(s.app, s.alexCookie);
    const alexGroceries = alexList.find((c) => c.name === 'Groceries');
    await call(s.app, 'POST', `/api/categories/${s.alexFood.id}/archive`, s.alexCookie);
    const body = { kind: 'expense', date: '2026-11-24', accountId: s.alexAccount.id, amountMinor: 1, categoryId: alexGroceries?.id };

    const response = await call(s.app, 'PUT', `/api/records/${record.id}`, s.alexCookie, body);

    expect([response.statusCode, errorOf(response).code]).toEqual([404, 'NOT_FOUND']);
  });
});

describe('deleting an account or a category that has records (D12)', () => {
  it('answers 409 ACCOUNT_HAS_RECORDS for an account on either side of a transfer, and deletes nothing', async () => {
    const s = await setup();
    await addRecord(s, transfer(s));
    await addRecord(s, expense(s, { accountId: s.savings.id }));

    for (const account of [s.ing, s.wise, s.savings]) {
      const response = await call(s.app, 'DELETE', `/api/accounts/${account.id}`, s.cookie);
      expect([response.statusCode, errorOf(response).code]).toEqual([409, 'ACCOUNT_HAS_RECORDS']);
    }
    // Sam's three accounts and Alex's one.
    expect(await s.db.select().from(accounts)).toHaveLength(4);
  });

  it('answers 409 CATEGORY_HAS_RECORDS for the category, and for a parent whose subcategory has records', async () => {
    const s = await setup();
    await addRecord(s, expense(s, { categoryId: s.groceries.id }));
    await addRecord(s, expense(s, { categoryId: s.creditCard.id }));

    for (const category of [s.groceries, s.food, s.creditCard]) {
      const response = await call(s.app, 'DELETE', `/api/categories/${category.id}`, s.cookie);
      expect([response.statusCode, errorOf(response).code]).toEqual([409, 'CATEGORY_HAS_RECORDS']);
    }
    const remaining = await s.db.select({ id: categories.id }).from(categories);
    expect(remaining.map((c) => c.id)).toEqual(expect.arrayContaining([s.groceries.id, s.food.id, s.creditCard.id]));
  });

  it('deletes them again once their records are gone, and others never had any', async () => {
    const s = await setup();
    const used = await addRecord(s, transfer(s));
    await addRecord(s, expense(s, { accountId: s.savings.id, categoryId: s.groceries.id }));
    await call(s.app, 'DELETE', `/api/records/${used.id}`, s.cookie);

    expect((await call(s.app, 'DELETE', `/api/accounts/${s.wise.id}`, s.cookie)).statusCode).toBe(204);
    expect((await call(s.app, 'DELETE', `/api/accounts/${s.ing.id}`, s.cookie)).statusCode).toBe(204);
    expect((await call(s.app, 'DELETE', `/api/categories/${s.creditCard.id}`, s.cookie)).statusCode).toBe(204);
    expect((await call(s.app, 'DELETE', `/api/accounts/${s.savings.id}`, s.cookie)).statusCode).toBe(409);
  });
});

describe('logs', () => {
  it('hold no description or amount when the database refuses the insert, only the error code', async () => {
    const output = captureOutput();
    const built = await buildTestApp({}, {}, output.fastifyOptions);
    const { app, db } = built;
    const cookie = await signUp(app);
    const account = await addAccount(app, cookie, ING);
    const list = await categoriesOf(app, cookie);
    await db.execute(sql`alter table records add constraint reject_every_row check (false)`);

    const response = await call(app, 'POST', '/api/records', cookie, {
      kind: 'expense',
      date: '2026-11-24',
      accountId: account.id,
      amountMinor: 987654321,
      categoryId: find(list, 'Groceries', 'Food').id,
      description: 'secret-note-9f3a',
    });

    expect(response.statusCode).toBe(500);
    expect(errorOf(response).code).toBe('INTERNAL_SERVER_ERROR');
    expect(output.pino()).toContain('23514');
    expect(output.pino()).toContain('reject_every_row');
    for (const value of ['secret-note-9f3a', '987654321']) {
      expect(output.pino()).not.toContain(value);
      expect(output.console()).not.toContain(value);
    }
  });
});
