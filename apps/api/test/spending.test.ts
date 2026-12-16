import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountSchema,
  apiErrorSchema,
  categoriesResponseSchema,
  moneyRecordSchema,
  spendingResponseSchema,
  type Category,
  type SpendingRow,
} from '@extracker/shared';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { monthlySpending } from '../src/records.ts';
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
  const s = {
    ...built,
    cookie,
    alex,
    food: find(mine, 'Food'),
    groceries: find(mine, 'Groceries', 'Food'),
    leisure: find(mine, 'Leisure'),
    transport: find(mine, 'Transport'),
    salary: find(mine, 'Salary', 'Income'),
  };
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

async function spending(s: S, from: string, to: string, cookie = s.cookie) {
  const response = await call(s.app, 'GET', `/api/spending?from=${from}&to=${to}`, cookie);
  expect(response.statusCode).toBe(200);
  return spendingResponseSchema.parse(response.json()).spending;
}

/** Rows as "month category currency amount" text, so a test reads what it expects. */
function lines(s: S, rows: SpendingRow[]) {
  const names = new Map([
    [s.food.id, 'Food'],
    [s.groceries.id, 'Groceries'],
    [s.leisure.id, 'Leisure'],
    [s.transport.id, 'Transport'],
  ]);
  return rows.map((row) => `${row.month} ${names.get(row.categoryId) ?? row.categoryId} ${row.currency} ${row.amountMinor}`).sort();
}

describe('GET /api/spending', () => {
  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();

    const response = await call(app, 'GET', '/api/spending?from=2026-11&to=2026-11', '');

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  it('answers nothing for a person without records', async () => {
    const s = await setup();

    expect(await spending(s, '2026-11', '2026-11')).toEqual([]);
  });

  it('adds expenses and takes refunds off, and leaves income and transfers out', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.groceries.id, '2026-11-03', 1000);
    await spend(s, s.ing.id, s.food.id, '2026-11-05', 2500);
    await spend(s, s.ing.id, s.food.id, '2026-11-06', 400, 'refund');
    await spend(s, s.ing.id, s.food.id, '2026-11-12', 150);
    await spend(s, s.ing.id, s.salary.id, '2026-11-07', 500000, 'income');
    await addRecord(s, s.cookie, { kind: 'transfer', date: '2026-11-08', accountId: s.ing.id, toAccountId: s.savings.id, amountMinor: 10000 });

    expect(lines(s, await spending(s, '2026-11', '2026-11'))).toEqual(['2026-11 Food EUR 2250', '2026-11 Groceries EUR 1000']);
  });

  it('keeps a subcategory apart from its parent, and each currency apart', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.leisure.id, '2026-11-09', 700);
    await spend(s, s.wise.id, s.leisure.id, '2026-11-09', 300);
    await spend(s, s.ing.id, s.groceries.id, '2026-11-10', 90);

    expect(lines(s, await spending(s, '2026-11', '2026-11'))).toEqual([
      '2026-11 Groceries EUR 90',
      '2026-11 Leisure EUR 700',
      '2026-11 Leisure USD 300',
    ]);
  });

  it('answers a row for each month, and a negative amount when refunds are larger', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.transport.id, '2026-09-15', 2000);
    await spend(s, s.ing.id, s.transport.id, '2026-10-15', 500, 'refund');
    await spend(s, s.ing.id, s.transport.id, '2026-11-15', 1200);

    expect(lines(s, await spending(s, '2026-09', '2026-12'))).toEqual([
      '2026-09 Transport EUR 2000',
      '2026-10 Transport EUR -500',
      '2026-11 Transport EUR 1200',
    ]);
  });

  it('answers in order: by month, then category, then currency', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.leisure.id, '2026-11-02', 1);
    await spend(s, s.ing.id, s.leisure.id, '2026-10-02', 2);
    await spend(s, s.wise.id, s.leisure.id, '2026-10-02', 3);

    const rows = await spending(s, '2026-10', '2026-11');

    expect(rows.map((row) => [row.month, row.currency])).toEqual([
      ['2026-10', 'EUR'],
      ['2026-10', 'USD'],
      ['2026-11', 'EUR'],
    ]);
  });

  it('includes both months, whole, and nothing from the day before or the day after', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-09-30', 1);
    await spend(s, s.ing.id, s.food.id, '2026-10-01', 10);
    await spend(s, s.ing.id, s.food.id, '2026-11-30', 100);
    await spend(s, s.ing.id, s.food.id, '2026-12-01', 1000);

    expect(lines(s, await spending(s, '2026-10', '2026-11'))).toEqual(['2026-10 Food EUR 10', '2026-11 Food EUR 100']);
  });

  it('reaches the last day of a leap February, and no further', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2024-01-31', 1);
    await spend(s, s.ing.id, s.food.id, '2024-02-01', 10);
    await spend(s, s.ing.id, s.food.id, '2024-02-29', 100);
    await spend(s, s.ing.id, s.food.id, '2024-03-01', 1000);

    expect(lines(s, await spending(s, '2024-02', '2024-02'))).toEqual(['2024-02 Food EUR 110']);
  });

  it('counts records on an archived account and in an archived category, which are past spending', async () => {
    const s = await setup();
    const closed = await addAccount(s, account('Old wallet', 'EUR', 5000));
    await spend(s, closed.id, s.food.id, '2026-11-02', 5000);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-03', 700);
    expect((await call(s.app, 'POST', `/api/accounts/${closed.id}/archive`, s.cookie)).statusCode).toBe(200);
    expect((await call(s.app, 'POST', `/api/categories/${s.leisure.id}/archive`, s.cookie)).statusCode).toBe(200);

    expect(lines(s, await spending(s, '2026-11', '2026-11'))).toEqual(['2026-11 Food EUR 5000', '2026-11 Leisure EUR 700']);
  });

  it('never shows another user’s records, and does not count a person’s own twice', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 1234);
    const theirAccount = await addAccount({ app: s.app, cookie: s.alex }, account('Alex bank'));
    const theirFood = find(
      categoriesResponseSchema.parse((await call(s.app, 'GET', '/api/categories', s.alex)).json()).categories,
      'Food',
    );
    await addRecord(s, s.alex, { kind: 'expense', date: '2026-11-02', accountId: theirAccount.id, categoryId: theirFood.id, amountMinor: 9999 });

    expect(lines(s, await spending(s, '2026-11', '2026-11'))).toEqual(['2026-11 Food EUR 1234']);
    const theirs = await spending(s, '2026-11', '2026-11', s.alex);
    expect(theirs.map((row) => [row.categoryId, row.amountMinor])).toEqual([[theirFood.id, 9999]]);
  });

  it('has only the fields of the schema', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 100);

    const response = await call(s.app, 'GET', '/api/spending?from=2026-11&to=2026-11', s.cookie);

    const [row] = (response.json() as { spending: object[] }).spending;
    expect(Object.keys(row ?? {}).sort()).toEqual(['amountMinor', 'categoryId', 'currency', 'month']);
  });

  describe('the range', () => {
    it.each([
      ['a year, both ends included', '2026-01', '2026-12'],
      ['one month', '2026-11', '2026-11'],
      ['the first month a date can hold', '0001-01', '0001-12'],
      ['the last month a date can hold', '9999-12', '9999-12'],
    ])('takes %s', async (_label, from, to) => {
      const s = await setup();

      expect(await spending(s, from, to)).toEqual([]);
    });

    it.each([
      ['a month that is not one', '2026-13', '2026-12', 'from: Enter a valid month'],
      ['a month with one digit', '2026-1', '2026-12', 'from'],
      ['a date, not a month', '2026-11-01', '2026-12', 'from'],
      ['year 0', '0000-01', '2026-12', 'from'],
      ['a name', 'november', '2026-12', 'from'],
      ['an end before the start', '2026-11', '2026-10', 'to: The end month is before the start month'],
      ['13 months', '2026-01', '2027-01', 'to: Ask for at most a year at a time'],
      ['a long time', '2020-01', '2026-12', 'to: Ask for at most a year at a time'],
    ])('refuses %s with 400', async (_label, from, to, message) => {
      const s = await setup();

      const response = await call(s.app, 'GET', `/api/spending?from=${from}&to=${to}`, s.cookie);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain(message);
    });

    it.each(['/api/spending', '/api/spending?from=2026-11', '/api/spending?to=2026-11'])('refuses %s with 400', async (url) => {
      const s = await setup();

      const response = await call(s.app, 'GET', url, s.cookie);

      expect(response.statusCode).toBe(400);
    });

    it('ignores other parameters, because a query string changes nothing', async () => {
      const s = await setup();

      const response = await call(s.app, 'GET', '/api/spending?from=2026-11&to=2026-11&userId=someone-else', s.cookie);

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
    if (!bank || !food) throw new Error('no account or category');
    const base = { userId: user.id, date: '2026-11-24', accountId: bank.id, categoryId: food.id, categoryKind: 'expense' };
    await db.insert(records).values([
      { ...base, kind: 'expense', amountMinor: 2340 },
      { ...base, kind: 'expense', amountMinor: 10 ** 12 },
      { ...base, kind: 'refund', amountMinor: 500 },
    ]);

    const rows = await monthlySpending(db, user.id, { from: '2026-11', to: '2026-11' });

    expect(rows).toEqual([{ month: '2026-11', categoryId: food.id, currency: 'EUR', amountMinor: 10 ** 12 + 1840 }]);
    expect(typeof rows[0]?.amountMinor).toBe('number');
  });
});
