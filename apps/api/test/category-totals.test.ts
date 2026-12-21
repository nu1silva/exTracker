import { describe, expect, it, onTestFinished } from 'vitest';
import {
  accountSchema,
  apiErrorSchema,
  categoriesResponseSchema,
  categoryTotalsResponseSchema,
  moneyRecordSchema,
  type Category,
  type CategoryTotal,
} from '@extracker/shared';
import { accounts, categories, records, users } from '../src/db/schema.ts';
import { categoryTotals } from '../src/records.ts';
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
    income: find(mine, 'Income'),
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

async function totals(s: S, from: string, to: string, cookie = s.cookie) {
  const response = await call(s.app, 'GET', `/api/category-totals?from=${from}&to=${to}`, cookie);
  expect(response.statusCode).toBe(200);
  return categoryTotalsResponseSchema.parse(response.json()).categoryTotals;
}

/** Rows as "month account category kind currency amount" text, so a test reads what it expects. */
function lines(s: S, rows: CategoryTotal[]) {
  const names = new Map([
    [s.food.id, 'Food'],
    [s.groceries.id, 'Groceries'],
    [s.leisure.id, 'Leisure'],
    [s.transport.id, 'Transport'],
    [s.income.id, 'Income'],
    [s.salary.id, 'Salary'],
    [s.ing.id, 'ING'],
    [s.wise.id, 'Wise'],
    [s.savings.id, 'Savings'],
  ]);
  const name = (id: string) => names.get(id) ?? id;
  return rows
    .map((row) => `${row.month} ${name(row.accountId)} ${name(row.categoryId)} ${row.categoryKind} ${row.currency} ${row.amountMinor}`)
    .sort();
}

describe('GET /api/category-totals', () => {
  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();

    const response = await call(app, 'GET', '/api/category-totals?from=2026-11-01&to=2026-11-30', '');

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  it('answers nothing for a person without records', async () => {
    const s = await setup();

    expect(await totals(s, '2026-11-01', '2026-11-30')).toEqual([]);
  });

  it('adds expenses, takes refunds off, adds income under its own category, and leaves transfers out', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.groceries.id, '2026-11-03', 1000);
    await spend(s, s.ing.id, s.food.id, '2026-11-05', 2500);
    await spend(s, s.ing.id, s.food.id, '2026-11-06', 400, 'refund');
    await spend(s, s.ing.id, s.food.id, '2026-11-12', 150);
    await spend(s, s.ing.id, s.salary.id, '2026-11-07', 500000, 'income');
    await spend(s, s.ing.id, s.income.id, '2026-11-08', 2000, 'income');
    await addRecord(s, s.cookie, { kind: 'transfer', date: '2026-11-08', accountId: s.ing.id, toAccountId: s.savings.id, amountMinor: 10000 });

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual([
      '2026-11 ING Food expense EUR 2250',
      '2026-11 ING Groceries expense EUR 1000',
      '2026-11 ING Income income EUR 2000',
      '2026-11 ING Salary income EUR 500000',
    ]);
  });

  it('keeps each account apart, a subcategory apart from its parent, and each currency apart', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.leisure.id, '2026-11-09', 700);
    await spend(s, s.savings.id, s.leisure.id, '2026-11-09', 50);
    await spend(s, s.wise.id, s.leisure.id, '2026-11-09', 300);
    await spend(s, s.ing.id, s.groceries.id, '2026-11-10', 90);

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual([
      '2026-11 ING Groceries expense EUR 90',
      '2026-11 ING Leisure expense EUR 700',
      '2026-11 Savings Leisure expense EUR 50',
      '2026-11 Wise Leisure expense USD 300',
    ]);
  });

  it('answers a row for each month, and a negative amount when refunds are larger', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.transport.id, '2026-09-15', 2000);
    await spend(s, s.ing.id, s.transport.id, '2026-10-15', 500, 'refund');
    await spend(s, s.ing.id, s.transport.id, '2026-11-15', 1200);

    expect(lines(s, await totals(s, '2026-09-01', '2026-12-31'))).toEqual([
      '2026-09 ING Transport expense EUR 2000',
      '2026-10 ING Transport expense EUR -500',
      '2026-11 ING Transport expense EUR 1200',
    ]);
  });

  it('answers in order: by month, then category, then account', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.leisure.id, '2026-11-02', 1);
    await spend(s, s.ing.id, s.leisure.id, '2026-10-02', 2);
    await spend(s, s.wise.id, s.leisure.id, '2026-10-02', 3);

    const rows = await totals(s, '2026-10-01', '2026-11-30');

    const [first, second] = [s.ing.id, s.wise.id].sort();
    expect(rows.map((row) => [row.month, row.accountId])).toEqual([
      ['2026-10', first],
      ['2026-10', second],
      ['2026-11', s.ing.id],
    ]);
  });

  it('includes both dates, and nothing from the day before or the day after', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-09-30', 1);
    await spend(s, s.ing.id, s.food.id, '2026-10-01', 10);
    await spend(s, s.ing.id, s.food.id, '2026-11-30', 100);
    await spend(s, s.ing.id, s.food.id, '2026-12-01', 1000);

    expect(lines(s, await totals(s, '2026-10-01', '2026-11-30'))).toEqual(['2026-10 ING Food expense EUR 10', '2026-11 ING Food expense EUR 100']);
  });

  it('ends in the middle of a month, as a period that ends today does', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-01', 1);
    await spend(s, s.ing.id, s.food.id, '2026-11-17', 10);
    await spend(s, s.ing.id, s.food.id, '2026-11-18', 100);

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-17'))).toEqual(['2026-11 ING Food expense EUR 11']);
    expect(lines(s, await totals(s, '2026-11-17', '2026-11-17'))).toEqual(['2026-11 ING Food expense EUR 10']);
  });

  it('reaches the last day of a leap February, and no further', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2024-01-31', 1);
    await spend(s, s.ing.id, s.food.id, '2024-02-01', 10);
    await spend(s, s.ing.id, s.food.id, '2024-02-29', 100);
    await spend(s, s.ing.id, s.food.id, '2024-03-01', 1000);

    expect(lines(s, await totals(s, '2024-02-01', '2024-02-29'))).toEqual(['2024-02 ING Food expense EUR 110']);
  });

  it('counts records on an archived account and in an archived category, which are past spending', async () => {
    const s = await setup();
    const closed = await addAccount(s, account('Old wallet', 'EUR', 5000));
    await spend(s, closed.id, s.food.id, '2026-11-02', 5000);
    await spend(s, s.ing.id, s.leisure.id, '2026-11-03', 700);
    expect((await call(s.app, 'POST', `/api/accounts/${closed.id}/archive`, s.cookie)).statusCode).toBe(200);
    expect((await call(s.app, 'POST', `/api/categories/${s.leisure.id}/archive`, s.cookie)).statusCode).toBe(200);

    // The closed account has no name in `lines`, so its random id is in the text: sort the expected
    // rows as `lines` does, or the test fails when the id starts with a letter.
    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual(
      [`2026-11 ${closed.id} Food expense EUR 5000`, '2026-11 ING Leisure expense EUR 700'].sort(),
    );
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

    expect(lines(s, await totals(s, '2026-11-01', '2026-11-30'))).toEqual(['2026-11 ING Food expense EUR 1234']);
    const theirs = await totals(s, '2026-11-01', '2026-11-30', s.alex);
    expect(theirs.map((row) => [row.accountId, row.categoryId, row.amountMinor])).toEqual([[theirAccount.id, theirFood.id, 9999]]);
  });

  it('has only the fields of the schema', async () => {
    const s = await setup();
    await spend(s, s.ing.id, s.food.id, '2026-11-02', 100);

    const response = await call(s.app, 'GET', '/api/category-totals?from=2026-11-01&to=2026-11-30', s.cookie);

    expect(Object.keys(response.json() as object)).toEqual(['categoryTotals']);
    const [row] = (response.json() as { categoryTotals: object[] }).categoryTotals;
    expect(Object.keys(row ?? {}).sort()).toEqual(['accountId', 'amountMinor', 'categoryId', 'categoryKind', 'currency', 'month']);
  });

  it('is gone from its old address', async () => {
    const s = await setup();

    const response = await call(s.app, 'GET', '/api/spending?from=2026-11&to=2026-11', s.cookie);

    expect(response.statusCode).toBe(404);
  });

  describe('the range', () => {
    it.each([
      ['a year with a leap day, both ends included', '2024-01-01', '2025-01-01'],
      ['one day', '2026-11-17', '2026-11-17'],
      ['the first dates a date can hold', '0001-01-01', '0001-12-31'],
      ['the last dates a date can hold', '9999-12-01', '9999-12-31'],
    ])('takes %s', async (_label, from, to) => {
      const s = await setup();

      expect(await totals(s, from, to)).toEqual([]);
    });

    it.each([
      ['a date that does not exist', '2026-02-30', '2026-03-31', 'from: Enter a valid date'],
      ['a month, not a date', '2026-11', '2026-11-30', 'from: Enter a valid date'],
      ['year 0', '0000-12-31', '0001-01-31', 'from: Enter a valid date'],
      ['a name', 'november', '2026-11-30', 'from'],
      ['an end before the start', '2026-11-17', '2026-11-16', 'to: The end date is before the start date'],
      ['367 days', '2024-01-01', '2025-01-02', 'to: Ask for at most a year at a time'],
      ['a long time', '2020-01-01', '2026-12-31', 'to: Ask for at most a year at a time'],
    ])('refuses %s with 400', async (_label, from, to, message) => {
      const s = await setup();

      const response = await call(s.app, 'GET', `/api/category-totals?from=${from}&to=${to}`, s.cookie);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain(message);
    });

    it.each(['/api/category-totals', '/api/category-totals?from=2026-11-01', '/api/category-totals?to=2026-11-30'])(
      'refuses %s with 400',
      async (url) => {
        const s = await setup();

        const response = await call(s.app, 'GET', url, s.cookie);

        expect(response.statusCode).toBe(400);
      },
    );

    it('ignores other parameters, because a query string changes nothing', async () => {
      const s = await setup();

      const response = await call(s.app, 'GET', '/api/category-totals?from=2026-11-01&to=2026-11-30&userId=someone-else', s.cookie);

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

    const rows = await categoryTotals(db, user.id, { from: '2026-11-01', to: '2026-11-30' });

    expect(rows).toEqual([
      { month: '2026-11', accountId: bank.id, currency: 'EUR', categoryKind: 'expense', categoryId: food.id, amountMinor: 10 ** 12 + 1840 },
    ]);
    expect(typeof rows[0]?.amountMinor).toBe('number');
  });
});
