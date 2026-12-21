import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountSchema,
  accountsResponseSchema,
  apiErrorSchema,
  balancesResponseSchema,
  categoriesResponseSchema,
  moneyRecordSchema,
  type BalanceAt,
} from '@extracker/shared';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { balancesAt } from '../src/accounts.ts';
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

const account = (name: string, openingDate: string, openingBalanceMinor: number, currency = 'EUR') => ({
  name,
  type: 'checking',
  currency,
  openingBalanceMinor,
  openingDate,
});

async function addAccount(app: Built['app'], cookie: string, body: Record<string, unknown>) {
  const response = await call(app, 'POST', '/api/accounts', cookie, body);
  if (response.statusCode !== 201) throw new Error(`account failed: ${response.statusCode} ${response.body}`);
  return accountSchema.parse(response.json());
}

async function setup() {
  const built = await buildTestApp();
  const cookie = await signUp(built.app);
  const alex = await signUp(built.app, 'alex@example.com', 'Alex');
  const mine = categoriesResponseSchema.parse((await call(built.app, 'GET', '/api/categories', cookie)).json()).categories;
  const named = (name: string) => {
    const found = mine.find((category) => category.name === name && category.parentId === null);
    if (!found) throw new Error(`no category ${name}`);
    return found;
  };
  return {
    ...built,
    cookie,
    alex,
    food: named('Food'),
    income: named('Income'),
    // Opened on 31 January, so the first day a record may have is 1 February.
    ing: await addAccount(built.app, cookie, account('ING', '2026-01-31', 100000)),
    // Opened on 1 March, a month later.
    savings: await addAccount(built.app, cookie, account('Savings', '2026-03-01', 0)),
    wise: await addAccount(built.app, cookie, account('Wise', '2026-01-31', 50000, 'USD')),
  };
}

type S = Awaited<ReturnType<typeof setup>>;

async function addRecord(s: { app: Built['app'] }, cookie: string, body: Record<string, unknown>) {
  const response = await call(s.app, 'POST', '/api/records', cookie, { amountMinor: 1000, ...body });
  if (response.statusCode !== 201) throw new Error(`record failed: ${response.statusCode} ${response.body}`);
  return moneyRecordSchema.parse(response.json());
}

async function balances(s: S, dates: string[], cookie = s.cookie) {
  const response = await call(s.app, 'GET', `/api/balances?at=${dates.join(',')}`, cookie);
  expect(response.statusCode).toBe(200);
  return balancesResponseSchema.parse(response.json()).balances;
}

/** Rows as "date account balance" text, so a test reads what it expects. */
function lines(s: S, rows: BalanceAt[]) {
  const names = new Map([
    [s.ing.id, 'ING'],
    [s.savings.id, 'Savings'],
    [s.wise.id, 'Wise'],
  ]);
  return rows.map((row) => `${row.date} ${names.get(row.accountId) ?? row.accountId} ${row.balanceMinor}`).sort();
}

describe('GET /api/balances', () => {
  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();

    const response = await call(app, 'GET', '/api/balances?at=2026-11-30', '');

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  it('answers the opening balance for an account without records, on its opening date and after', async () => {
    const s = await setup();

    expect(lines(s, await balances(s, ['2026-01-31', '2026-06-30']))).toEqual([
      '2026-01-31 ING 100000',
      '2026-01-31 Wise 50000',
      '2026-06-30 ING 100000',
      '2026-06-30 Savings 0',
      '2026-06-30 Wise 50000',
    ]);
  });

  it('adds the records up to and including the date: expense, income, refund and both sides of a transfer', async () => {
    const s = await setup();
    await addRecord(s, s.cookie, { kind: 'expense', date: '2026-02-10', accountId: s.ing.id, categoryId: s.food.id, amountMinor: 1000 });
    await addRecord(s, s.cookie, { kind: 'income', date: '2026-02-20', accountId: s.ing.id, categoryId: s.income.id, amountMinor: 5000 });
    await addRecord(s, s.cookie, { kind: 'refund', date: '2026-03-05', accountId: s.ing.id, categoryId: s.food.id, amountMinor: 200 });
    await addRecord(s, s.cookie, { kind: 'transfer', date: '2026-03-10', accountId: s.ing.id, toAccountId: s.savings.id, amountMinor: 3000 });

    const rows = await balances(s, ['2026-01-31', '2026-02-10', '2026-02-28', '2026-03-31']);

    expect(lines(s, rows)).toEqual([
      '2026-01-31 ING 100000',
      '2026-01-31 Wise 50000',
      '2026-02-10 ING 99000',
      '2026-02-10 Wise 50000',
      '2026-02-28 ING 104000',
      '2026-02-28 Wise 50000',
      '2026-03-31 ING 101200',
      '2026-03-31 Savings 3000',
      '2026-03-31 Wise 50000',
    ]);
  });

  it('has no row for an account before its opening date, and the opening balance on it', async () => {
    const s = await setup();

    expect(lines(s, await balances(s, ['2026-02-28', '2026-03-01']))).toEqual([
      '2026-02-28 ING 100000',
      '2026-02-28 Wise 50000',
      '2026-03-01 ING 100000',
      '2026-03-01 Savings 0',
      '2026-03-01 Wise 50000',
    ]);
  });

  it('leaves out a record dated after the date, which the balance of the Accounts tab counts', async () => {
    const s = await setup();
    await addRecord(s, s.cookie, { kind: 'expense', date: '2026-05-15', accountId: s.ing.id, categoryId: s.food.id, amountMinor: 2500 });

    const rows = await balances(s, ['2026-05-14', '2026-05-15']);

    expect(lines(s, rows).filter((line) => line.includes('ING'))).toEqual(['2026-05-14 ING 100000', '2026-05-15 ING 97500']);
    const list = accountsResponseSchema.parse((await call(s.app, 'GET', '/api/accounts', s.cookie)).json());
    expect(list.accounts.find((a) => a.id === s.ing.id)?.balanceMinor).toBe(97500);
  });

  it('keeps each account in its own currency, and can be below zero', async () => {
    const s = await setup();
    await addRecord(s, s.cookie, { kind: 'expense', date: '2026-02-02', accountId: s.wise.id, categoryId: s.food.id, amountMinor: 80000 });

    expect(lines(s, await balances(s, ['2026-02-02'])).filter((line) => line.includes('Wise'))).toEqual(['2026-02-02 Wise -30000']);
  });

  it('includes an archived account, which keeps its records', async () => {
    const s = await setup();
    const closed = await addAccount(s.app, s.cookie, account('Old wallet', '2026-01-31', 5000));
    await addRecord(s, s.cookie, { kind: 'expense', date: '2026-02-05', accountId: closed.id, categoryId: s.food.id, amountMinor: 5000 });
    expect((await call(s.app, 'POST', `/api/accounts/${closed.id}/archive`, s.cookie)).statusCode).toBe(200);

    const rows = await balances(s, ['2026-02-04', '2026-02-05']);

    expect(rows.filter((row) => row.accountId === closed.id).map((row) => [row.date, row.balanceMinor])).toEqual([
      ['2026-02-04', 5000],
      ['2026-02-05', 0],
    ]);
  });

  it('answers a date given twice once, and every date asked, in order of date', async () => {
    const s = await setup();

    const rows = await balances(s, ['2026-06-30', '2026-02-28', '2026-06-30']);

    expect(rows.map((row) => row.date)).toEqual(['2026-02-28', '2026-02-28', '2026-06-30', '2026-06-30', '2026-06-30']);
  });

  it('never shows another user’s accounts', async () => {
    const s = await setup();
    const theirs = await addAccount(s.app, s.alex, account('Alex bank', '2026-01-31', 777700));

    const mine = await balances(s, ['2026-06-30']);
    const their = await balances(s, ['2026-06-30'], s.alex);

    expect(mine.some((row) => row.accountId === theirs.id)).toBe(false);
    expect(mine.length).toBe(3);
    expect(their.map((row) => [row.accountId, row.balanceMinor])).toEqual([[theirs.id, 777700]]);
  });

  it('answers nothing for a person without accounts', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await call(app, 'GET', '/api/balances?at=2026-06-30', cookie);

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ balances: [] });
  });

  it('has only the fields of the schema', async () => {
    const s = await setup();

    const [row] = (await call(s.app, 'GET', '/api/balances?at=2026-06-30', s.cookie)).json<{ balances: object[] }>().balances;

    expect(Object.keys(row ?? {}).sort()).toEqual(['accountId', 'balanceMinor', 'date']);
  });

  describe('the dates', () => {
    it('takes 32 dates, the end of a month and each day of the next', async () => {
      const s = await setup();
      const dates = ['2026-05-31', ...Array.from({ length: 31 }, (_, index) => `2026-07-${String(index + 1).padStart(2, '0')}`)];

      const rows = await balances(s, dates);

      expect(new Set(rows.map((row) => row.date)).size).toBe(32);
      expect(rows).toHaveLength(32 * 3);
    });

    it.each([
      ['no date', '/api/balances', 'at'],
      ['an empty list', '/api/balances?at=', 'at.0: Enter a valid date'],
      ['a date that does not exist', '/api/balances?at=2026-02-30', 'at.0: Enter a valid date'],
      ['a month, not a date', '/api/balances?at=2026-06', 'at.0: Enter a valid date'],
      ['year 0', '/api/balances?at=0000-12-31', 'at.0: Enter a valid date'],
      ['one date in the list that is not one', '/api/balances?at=2026-06-30,soon', 'at.1: Enter a valid date'],
      ['a trailing comma', '/api/balances?at=2026-06-30,', 'at.1: Enter a valid date'],
      ['the list twice', '/api/balances?at=2026-06-30&at=2026-07-31', 'at'],
      [
        '33 dates',
        `/api/balances?at=${Array.from({ length: 33 }, (_, index) => `2026-${index < 31 ? '01' : '02'}-${String((index % 31) + 1).padStart(2, '0')}`).join(',')}`,
        'at: Ask for at most 32 dates at a time',
      ],
    ])('refuses %s with 400', async (_label, url, message) => {
      const s = await setup();

      const response = await call(s.app, 'GET', url, s.cookie);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain(message);
    });

    it('ignores other parameters, because a query string changes nothing', async () => {
      const s = await setup();

      const response = await call(s.app, 'GET', '/api/balances?at=2026-06-30&userId=someone-else', s.cookie);

      expect(response.statusCode).toBe(200);
    });
  });

  // node-postgres returns bigint as text, and a sum over it is numeric, which both drivers return as
  // text. Without mapWith(Number) the balances would be strings, and Fastify would hide it by turning
  // "2250" into 2250, so only a direct call sees it.
  it('answers numbers, with bigint as text as in production', async () => {
    const { client, db } = await createTestDatabase(undefined, { parsers: { 20: (value: string) => value } });
    onTestFinished(() => client.close());
    const [user] = await db.insert(users).values({ name: 'Sam', email: 'sam@example.com' }).returning({ id: users.id });
    if (!user) throw new Error('no user');
    const [bank, other] = await db
      .insert(accounts)
      .values([
        { userId: user.id, name: 'ING', type: 'checking', currency: 'EUR', openingBalanceMinor: 10 ** 12, openingDate: '2026-01-01' },
        { userId: user.id, name: 'Savings', type: 'savings', currency: 'EUR', openingDate: '2026-01-01' },
      ])
      .returning({ id: accounts.id });
    const [food] = await db
      .insert(categories)
      .values({ userId: user.id, kind: 'expense', name: 'Food', color: 'orange' })
      .returning({ id: categories.id });
    if (!bank || !other || !food) throw new Error('no account or category');
    const base = { userId: user.id, accountId: bank.id, categoryId: food.id, categoryKind: 'expense' };
    await db.insert(records).values([
      { ...base, kind: 'expense', date: '2026-11-24', amountMinor: 2340 },
      { ...base, kind: 'refund', date: '2026-11-25', amountMinor: 500 },
      { userId: user.id, kind: 'transfer', date: '2026-11-26', accountId: bank.id, toAccountId: other.id, amountMinor: 700, toAmountMinor: 700 },
    ]);

    const rows = await balancesAt(db, user.id, ['2026-11-25', '2026-11-26']);

    const byAccount = (date: string, accountId: string) => rows.find((row) => row.date === date && row.accountId === accountId)?.balanceMinor;
    expect(byAccount('2026-11-25', bank.id)).toBe(10 ** 12 - 1840);
    expect(byAccount('2026-11-26', bank.id)).toBe(10 ** 12 - 2540);
    expect(byAccount('2026-11-26', other.id)).toBe(700);
    expect(rows.every((row) => typeof row.balanceMinor === 'number' && typeof row.date === 'string')).toBe(true);
  });
});
