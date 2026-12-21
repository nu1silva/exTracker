import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountSchema,
  apiErrorSchema,
  categoriesResponseSchema,
  dailyTotalsResponseSchema,
  moneyRecordSchema,
  type Category,
  type DailyTotal,
} from '@extracker/shared';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { dailyTotals } from '../src/records.ts';
import { APP_URL, buildTestApp, createTestDatabase, signUp } from './support.ts';

type Built = Awaited<ReturnType<typeof buildTestApp>>;

/** A request the way the web app sends it: with the cookie and the app's Origin. */
function call(app: Built['app'], method: 'GET' | 'POST', url: string, cookie: string, body?: unknown) {
  return app.inject({
    method,
    url,
    headers: { cookie, origin: APP_URL, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    payload: body === undefined ? undefined : JSON.stringify(body),
  });
}

const errorOf = (response: { json: () => unknown }) => apiErrorSchema.parse(response.json());

// Opened long before any date below, so a record may be dated in any month of the tests.
const account = (name: string, currency = 'EUR', openingBalanceMinor = 1000000) => ({
  name,
  type: 'checking',
  currency,
  openingBalanceMinor,
  openingDate: '2023-12-31',
});

async function addAccount(s: { app: Built['app']; cookie: string }, body: Record<string, unknown>) {
  const response = await call(s.app, 'POST', '/api/accounts', s.cookie, body);
  if (response.statusCode !== 201) throw new Error(`account failed: ${response.statusCode} ${response.body}`);
  return accountSchema.parse(response.json());
}

function find(list: Category[], name: string, parentName?: string) {
  const parent = parentName === undefined ? null : (list.find((c) => c.name === parentName && c.parentId === null)?.id ?? 'none');
  const found = list.find((c) => c.name === name && c.parentId === parent);
  if (!found) throw new Error(`no category ${name}`);
  return found;
}

async function setup() {
  const built = await buildTestApp();
  const cookie = await signUp(built.app);
  const alex = await signUp(built.app, 'alex@example.com', 'Alex');
  const mine = categoriesResponseSchema.parse((await call(built.app, 'GET', '/api/categories', cookie)).json()).categories;
  const s = { ...built, cookie, alex, food: find(mine, 'Food'), leisure: find(mine, 'Leisure'), salary: find(mine, 'Salary', 'Income') };
  return { ...s, ing: await addAccount(s, account('ING')), wise: await addAccount(s, account('Wise', 'USD')), savings: await addAccount(s, account('Savings')) };
}

type S = Awaited<ReturnType<typeof setup>>;

async function addRecord(s: { app: Built['app'] }, cookie: string, body: Record<string, unknown>) {
  const response = await call(s.app, 'POST', '/api/records', cookie, { amountMinor: 1000, ...body });
  if (response.statusCode !== 201) throw new Error(`record failed: ${response.statusCode} ${response.body}`);
  return moneyRecordSchema.parse(response.json());
}

const spend = (s: S, accountId: string, categoryId: string, date: string, amountMinor: number, kind = 'expense') =>
  addRecord(s, s.cookie, { kind, date, accountId, categoryId, amountMinor });

async function totals(s: S, from: string, to: string, cookie = s.cookie) {
  const response = await call(s.app, 'GET', `/api/daily-totals?from=${from}&to=${to}`, cookie);
  expect(response.statusCode).toBe(200);
  return dailyTotalsResponseSchema.parse(response.json()).dailyTotals;
}

/** Rows as "date account currency in out" text, so a test reads what it expects. */
function lines(s: S, rows: DailyTotal[]) {
  const names = new Map([
    [s.ing.id, 'ING'],
    [s.wise.id, 'Wise'],
    [s.savings.id, 'Savings'],
  ]);
  return rows.map((row) => `${row.date} ${names.get(row.accountId) ?? row.accountId} ${row.currency} in ${row.incomeMinor} out ${row.expenseMinor}`);
}

describe('GET /api/daily-totals', () => {
  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();

    const response = await call(app, 'GET', '/api/daily-totals?from=2026-11-01&to=2026-11-30', '');

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  it('answers nothing for a person without records', async () => {
    const s = await setup();

    expect(await totals(s, '2026-11-01', '2026-11-30')).toEqual([]);
  });

  it('adds expenses and income, takes refunds off the expenses, and leaves transfers out', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-03', 1000);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-03', 250);
    await spend(s, s.ing.id, s.food.id, '2026-11-03', 400, 'refund');
    await spend(s, s.ing.id, s.salary.id, '2026-11-03', 500000, 'income');
    await addRecord(s, s.cookie, { kind: 'transfer', date: '2026-11-03', accountId: s.ing.id, toAccountId: s.savings.id, amountMinor: 10000 });
    await addRecord(s, s.cookie, { kind: 'transfer', date: '2026-11-04', accountId: s.ing.id, toAccountId: s.savings.id, amountMinor: 10000 });

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual(['2026-11-03 ING EUR in 500000 out 850']);
  });

  it('answers a negative expense for a day when its refunds are larger', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 300, 'refund');

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual(['2026-11-02 ING EUR in 0 out -300']);
  });

  it('keeps each day, each account and each currency apart, in date order', async () => {
    const s = await setup();
    await spend(s, s.wise.id, s.leisure.id, '2026-11-09', 300);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-10', 90);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-09', 700);
    await spend(s, s.savings.id, s.leisure.id, '2026-11-09', 50);

    const rows = await totals(s, '2026-11-01', '2026-11-30');

    expect(rows.map((row) => row.date)).toEqual(['2026-11-09', '2026-11-09', '2026-11-09', '2026-11-10']);
    expect(lines(s, rows).sort()).toEqual([
      '2026-11-09 ING EUR in 0 out 700',
      '2026-11-09 Savings EUR in 0 out 50',
      '2026-11-09 Wise USD in 0 out 300',
      '2026-11-10 ING EUR in 0 out 90',
    ]);
  });

  it('runs across a month and a year', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-12-31', 5);
    await spend(s, s.ing.id, s.food.id, '2027-01-01', 7);

    expect(lines(s, await totals(s, '2026-12-30', '2027-01-02'))).toEqual(['2026-12-31 ING EUR in 0 out 5', '2027-01-01 ING EUR in 0 out 7']);
  });

  it('includes both dates, and nothing from the day before or the day after', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-09-30', 1);
    await spend(s, s.ing.id, s.food.id, '2026-10-01', 10);
    await spend(s, s.ing.id, s.food.id, '2026-11-25', 100);
    await spend(s, s.ing.id, s.food.id, '2026-11-26', 1000);

    expect(lines(s, await totals(s, '2026-10-01', '2026-11-25'))).toEqual(['2026-10-01 ING EUR in 0 out 10', '2026-11-25 ING EUR in 0 out 100']);
  });

  it('reaches the leap day', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2024-02-28', 1);
    await spend(s, s.ing.id, s.food.id, '2024-02-29', 10);
    await spend(s, s.ing.id, s.food.id, '2024-03-01', 100);

    expect(lines(s, await totals(s, '2024-02-29', '2024-02-29'))).toEqual(['2024-02-29 ING EUR in 0 out 10']);
  });

  it('counts records on an archived account and in an archived category', async () => {
    const s = await setup();
    const closed = await addAccount(s, account('Old wallet', 'EUR', 5000));
    await spend(s, closed.id, s.food.id, '2026-11-02', 5000);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-02', 700);
    expect((await call(s.app, 'POST', `/api/accounts/${closed.id}/archive`, s.cookie)).statusCode).toBe(200);
    expect((await call(s.app, 'POST', `/api/categories/${s.leisure.id}/archive`, s.cookie)).statusCode).toBe(200);

    const rows = await totals(s, '2026-11-01', '2026-11-30');

    expect(rows.map((row) => row.expenseMinor).sort((a, b) => a - b)).toEqual([700, 5000]);
  });

  it('never shows another user’s records', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 1234);
    const theirAccount = await addAccount({ app: s.app, cookie: s.alex }, account('Alex bank'));
    const theirFood = find(
      categoriesResponseSchema.parse((await call(s.app, 'GET', '/api/categories', s.alex)).json()).categories,
      'Food',
    );
    await addRecord(s, s.alex, { kind: 'expense', date: '2026-11-02', accountId: theirAccount.id, categoryId: theirFood.id, amountMinor: 9999 });

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual(['2026-11-02 ING EUR in 0 out 1234']);
    const theirs = await totals(s, '2026-11-01', '2026-11-30', s.alex);
    expect(theirs.map((row) => [row.accountId, row.expenseMinor])).toEqual([[theirAccount.id, 9999]]);
  });

  it('has only the fields of the schema', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 100);

    const response = await call(s.app, 'GET', '/api/daily-totals?from=2026-11-01&to=2026-11-30', s.cookie);

    expect(Object.keys(response.json() as object)).toEqual(['dailyTotals']);
    const [row] = (response.json() as { dailyTotals: object[] }).dailyTotals;
    expect(Object.keys(row ?? {}).sort()).toEqual(['accountId', 'currency', 'date', 'expenseMinor', 'incomeMinor']);
  });

  describe('the range', () => {
    it.each([
      ['62 days apart, so a month and the month before', '2026-07-01', '2026-09-01'],
      ['one day', '2026-11-17', '2026-11-17'],
      ['the first dates a date can hold', '0001-01-01', '0001-03-01'],
      ['the last dates a date can hold', '9999-12-01', '9999-12-31'],
    ])('takes %s', async (_label, from, to) => {
      const s = await setup();

      expect(await totals(s, from, to)).toEqual([]);
    });

    it.each([
      ['a date that does not exist', '2026-02-30', '2026-03-31', 'from: Enter a valid date'],
      ['a month, not a date', '2026-11', '2026-11-30', 'from: Enter a valid date'],
      ['year 0', '0000-12-31', '0001-01-31', 'from: Enter a valid date'],
      ['an end before the start', '2026-11-17', '2026-11-16', 'to: The end date is before the start date'],
      ['63 days apart', '2026-07-01', '2026-09-02', 'to: Ask for at most 62 days at a time'],
      ['a year', '2025-11-01', '2026-11-01', 'to: Ask for at most 62 days at a time'],
    ])('refuses %s with 400', async (_label, from, to, message) => {
      const s = await setup();

      const response = await call(s.app, 'GET', `/api/daily-totals?from=${from}&to=${to}`, s.cookie);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain(message);
    });

    it.each(['/api/daily-totals', '/api/daily-totals?from=2026-11-01', '/api/daily-totals?to=2026-11-30'])('refuses %s with 400', async (url) => {
      const s = await setup();

      const response = await call(s.app, 'GET', url, s.cookie);

      expect(response.statusCode).toBe(400);
    });

    it('ignores other parameters, because a query string changes nothing', async () => {
      const s = await setup();

      const response = await call(s.app, 'GET', '/api/daily-totals?from=2026-11-01&to=2026-11-30&userId=someone-else', s.cookie);

      expect(response.statusCode).toBe(200);
    });
  });

  // node-postgres returns bigint as text, and a sum over it is numeric, which both drivers return as
  // text. Without mapWith(Number) the amounts would be strings, and Fastify would hide it by turning
  // "2250" into 2250, so only a direct call sees it.
  it('answers numbers, with bigint as text as in production', async () => {
    const { client, db } = await createTestDatabase(undefined, { parsers: { 20: (value: string) => value } });
    onTestFinished(() => client.close());
    const [user] = await db.insert(users).values({ name: 'Sam', email: 'sam@example.com' }).returning({ id: users.id });
    if (!user) throw new Error('no user');
    const [bank] = await db
      .insert(accounts)
      .values({ userId: user.id, name: 'ING', type: 'checking', currency: 'EUR', openingDate: '2026-01-01' })
      .returning({ id: accounts.id });
    const [food] = await db
      .insert(categories)
      .values({ userId: user.id, kind: 'expense', name: 'Food', color: 'orange' })
      .returning({ id: categories.id });
    const [pay] = await db.insert(categories).values({ userId: user.id, kind: 'income', name: 'Pay' }).returning({ id: categories.id });
    if (!bank || !food || !pay) throw new Error('no account or category');
    const base = { userId: user.id, date: '2026-11-24', accountId: bank.id };
    const spendBase = { ...base, categoryId: food.id, categoryKind: 'expense' };
    await db.insert(records).values([
      { ...spendBase, kind: 'expense', amountMinor: 2340 },
      { ...spendBase, kind: 'expense', amountMinor: 10 ** 12 },
      { ...spendBase, kind: 'refund', amountMinor: 500 },
      { ...base, categoryId: pay.id, categoryKind: 'income', kind: 'income', amountMinor: 10 ** 12 + 7 },
    ]);

    const rows = await dailyTotals(db, user.id, { from: '2026-11-01', to: '2026-11-30' });

    expect(rows).toEqual([
      { date: '2026-11-24', accountId: bank.id, currency: 'EUR', incomeMinor: 10 ** 12 + 7, expenseMinor: 10 ** 12 + 1840 },
    ]);
    expect(typeof rows[0]?.incomeMinor).toBe('number');
    expect(typeof rows[0]?.expenseMinor).toBe('number');
  });
});
