import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  MAX_AMOUNT_MINOR,
  MAX_BUDGET_CATEGORIES,
  accountSchema,
  apiErrorSchema,
  budgetSchema,
  budgetsResponseSchema,
  categoriesResponseSchema,
  type Budget,
  type Category,
} from '@extracker/shared';
import { createBudget, listBudgets } from '../src/budgets.ts';
import { budgetCategories, budgets, categories, users } from '../src/db/schema.ts';
import { APP_URL, buildTestApp, createTestDatabase, signUp } from './support.ts';

type Built = Awaited<ReturnType<typeof buildTestApp>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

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

function errorOf(response: { json: () => unknown }) {
  return apiErrorSchema.parse(response.json());
}

function named(list: Category[], name: string, parentName?: string) {
  const parent = parentName === undefined ? undefined : list.find((c) => c.name === parentName && c.parentId === null);
  const found = list.find((c) => c.name === name && c.parentId === (parent?.id ?? null));
  if (!found) throw new Error(`no category ${parentName ? `${parentName} > ` : ''}${name}`);
  return found;
}

async function listCategories(app: Built['app'], cookie: string) {
  const response = await call(app, 'GET', '/api/categories', cookie);
  return categoriesResponseSchema.parse(response.json()).categories;
}

/** Two users who start with the suggested categories, and what the tests below use of them. */
async function setup() {
  const built = await buildTestApp();
  const cookie = await signUp(built.app);
  const alex = await signUp(built.app, 'alex@example.com', 'Alex');
  const mine = await listCategories(built.app, cookie);
  return {
    ...built,
    cookie,
    alex,
    food: named(mine, 'Food'),
    groceries: named(mine, 'Groceries', 'Food'),
    shopping: named(mine, 'Shopping'),
    leisure: named(mine, 'Leisure'),
    transport: named(mine, 'Transport'),
    housing: named(mine, 'Housing'),
    salary: named(mine, 'Salary', 'Income'),
    alexFood: named(await listCategories(built.app, alex), 'Food'),
  };
}

type S = Awaited<ReturnType<typeof setup>>;

const FUN = (s: S, overrides: Record<string, unknown> = {}) => ({
  name: 'Fun money',
  categoryIds: [s.leisure.id, s.shopping.id],
  limitMinor: 30000,
  type: 'day_to_day',
  ...overrides,
});

async function addBudget(s: S, body: Record<string, unknown>, cookie = s.cookie) {
  const response = await call(s.app, 'POST', '/api/budgets', cookie, body);
  if (response.statusCode !== 201) throw new Error(`create failed: ${response.statusCode} ${response.body}`);
  return budgetSchema.parse(response.json());
}

async function listBudgetsOver(s: S, cookie = s.cookie) {
  const response = await call(s.app, 'GET', '/api/budgets', cookie);
  expect(response.statusCode).toBe(200);
  return budgetsResponseSchema.parse(response.json()).budgets;
}

const archive = (s: S, id: string) => call(s.app, 'POST', `/api/categories/${id}/archive`, s.cookie);

/** What a refused write must leave as it was: the rows of both tables. */
async function rows(s: S) {
  return {
    budgets: (await s.db.select().from(budgets)).map((row) => ({ ...row, updatedAt: undefined })).sort((a, b) => (a.id < b.id ? -1 : 1)),
    links: (await s.db.select().from(budgetCategories)).sort((a, b) => (a.categoryId < b.categoryId ? -1 : 1)),
  };
}

describe('signed out and from another site', () => {
  const body = { name: 'Fun', categoryIds: [NO_SUCH_ID], limitMinor: 100, type: 'fixed' };
  const routes: [string, Method, string, unknown][] = [
    ['GET /api/budgets', 'GET', '/api/budgets', undefined],
    ['POST /api/budgets', 'POST', '/api/budgets', body],
    ['PATCH /api/budgets/:id', 'PATCH', `/api/budgets/${NO_SUCH_ID}`, { name: 'New' }],
    ['DELETE /api/budgets/:id', 'DELETE', `/api/budgets/${NO_SUCH_ID}`, undefined],
  ];

  it.each(routes)('%s answers 401 without a session', async (_label, method, url, payload) => {
    const { app } = await buildTestApp();

    const response = await call(app, method, url, '', payload);

    expect(response.statusCode).toBe(401);
    expect(errorOf(response).code).toBe('UNAUTHORIZED');
  });

  const origins: [string, Record<string, string>][] = [
    ['no Origin header', {}],
    ['another origin', { origin: 'https://evil.example' }],
  ];

  for (const [label, method, url, payload] of routes.filter(([, method]) => method !== 'GET')) {
    it.each(origins)(`${label} answers 403 INVALID_ORIGIN with %s, and changes nothing`, async (_origin, headers) => {
      const s = await setup();
      const existing = await addBudget(s, FUN(s));
      const target = method === 'POST' ? url : `/api/budgets/${existing.id}`;
      const before = await rows(s);

      const response = await s.app.inject({
        method,
        url: target,
        // No Content-Type without a body: Fastify answers a bodiless request that has one with 400.
        headers: { cookie: s.cookie, ...(payload === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        payload: payload === undefined ? undefined : JSON.stringify(method === 'POST' ? FUN(s, { name: 'Another' }) : payload),
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('INVALID_ORIGIN');
      expect(await rows(s)).toEqual(before);
    });
  }
});

describe('POST /api/budgets', () => {
  it('makes a budget of one category in the base currency, and answers 201 without the owner', async () => {
    const s = await setup();

    const response = await call(s.app, 'POST', '/api/budgets', s.cookie, {
      name: 'Food',
      categoryIds: [s.food.id],
      limitMinor: 50000,
      type: 'day_to_day',
    });

    expect(response.statusCode).toBe(201);
    expect(budgetSchema.parse(response.json())).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      name: 'Food',
      categoryIds: [s.food.id],
      limitMinor: 50000,
      currency: 'EUR',
      type: 'day_to_day',
    });
    expect(Object.keys(response.json() as object).sort()).toEqual(['categoryIds', 'currency', 'id', 'limitMinor', 'name', 'type']);
  });

  it('makes a budget of several categories, a fixed cost, and trims the name', async () => {
    const s = await setup();

    const budget = await addBudget(s, FUN(s, { name: '  Fun money  ', type: 'fixed', categoryIds: [s.leisure.id, s.shopping.id, s.transport.id] }));

    expect(budget.name).toBe('Fun money');
    expect(budget.type).toBe('fixed');
    expect(budget.categoryIds).toEqual([s.leisure.id, s.shopping.id, s.transport.id].sort());
    expect(await listBudgetsOver(s)).toEqual([budget]);
  });

  it('keeps the base currency a budget was made with, and gives a new one the base currency of now', async () => {
    const s = await setup();
    const first = await addBudget(s, FUN(s, { name: 'First', categoryIds: [s.food.id] }));

    await s.db.update(users).set({ baseCurrency: 'USD' }).where(eq(users.email, 'sam@example.com'));
    const second = await addBudget(s, FUN(s, { name: 'Second' }));
    const others = await addBudget(s, FUN(s, { categoryIds: [s.alexFood.id] }), s.alex);

    expect([first.currency, second.currency, others.currency]).toEqual(['EUR', 'USD', 'EUR']);
    expect((await listBudgetsOver(s)).map((budget) => [budget.name, budget.currency])).toEqual([
      ['First', 'EUR'],
      ['Second', 'USD'],
    ]);
  });

  it('lets two people have a budget of the same name', async () => {
    const s = await setup();
    await addBudget(s, FUN(s));

    const theirs = await addBudget(s, FUN(s, { categoryIds: [s.alexFood.id] }), s.alex);

    expect(theirs.name).toBe('Fun money');
  });

  // Each refusal has a category beside the refused one that is fine, so a budget written before the
  // refusal would show: the budget and its links must not exist.
  describe('refuses, and writes nothing', () => {
    const notFound: [string, (s: S) => string][] = [
      ['an income category', (s) => s.salary.id],
      ['a subcategory', (s) => s.groceries.id],
      ["another user's category", (s) => s.alexFood.id],
      ['a missing category', () => NO_SUCH_ID],
    ];

    it.each(notFound)('with %s: 404 CATEGORY_NOT_FOUND', async (_label, pick) => {
      const s = await setup();

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, FUN(s, { categoryIds: [s.leisure.id, pick(s)] }));

      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('CATEGORY_NOT_FOUND');
      expect(await rows(s)).toEqual({ budgets: [], links: [] });
    });

    it('with an archived category: 409 CATEGORY_ARCHIVED', async () => {
      const s = await setup();
      await archive(s, s.shopping.id);

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, FUN(s));

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('CATEGORY_ARCHIVED');
      expect(await rows(s)).toEqual({ budgets: [], links: [] });
    });

    it('with a category that is in another budget: 409 CATEGORY_IN_BUDGET', async () => {
      const s = await setup();
      await addBudget(s, FUN(s, { name: 'Food', categoryIds: [s.food.id] }));
      const before = await rows(s);

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, FUN(s, { categoryIds: [s.leisure.id, s.food.id] }));

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('CATEGORY_IN_BUDGET');
      expect(await rows(s)).toEqual(before);
    });

    it('with a name that is taken, whatever the case: 409 BUDGET_NAME_TAKEN', async () => {
      const s = await setup();
      await addBudget(s, FUN(s, { categoryIds: [s.food.id] }));
      const before = await rows(s);

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, FUN(s, { name: 'FUN MONEY' }));

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('BUDGET_NAME_TAKEN');
      expect(await rows(s)).toEqual(before);
    });

    const invalid: [string, (s: S) => Record<string, unknown>, string][] = [
      ['a currency', (s) => FUN(s, { currency: 'USD' }), 'currency'],
      ['an owner', (s) => FUN(s, { userId: randomUUID() }), 'userId'],
      ['an unknown key', (s) => FUN(s, { color: 'red' }), 'color'],
      ['no categories', (s) => FUN(s, { categoryIds: [] }), 'categoryIds: Choose at least one category'],
      ['no categoryIds', (s) => ({ ...FUN(s), categoryIds: undefined }), 'categoryIds'],
      ['a category twice', (s) => FUN(s, { categoryIds: [s.leisure.id, s.leisure.id] }), 'categoryIds: Choose each category once'],
      ['too many categories', (s) => FUN(s, { categoryIds: Array.from({ length: MAX_BUDGET_CATEGORIES + 1 }, () => randomUUID()) }), 'categoryIds'],
      ['an id that is not one', (s) => FUN(s, { categoryIds: [s.leisure.id, 'food'] }), 'categoryIds'],
      ['a limit of 0', (s) => FUN(s, { limitMinor: 0 }), 'limitMinor'],
      ['a limit with a fraction', (s) => FUN(s, { limitMinor: 10.5 }), 'limitMinor'],
      ['a limit above the largest amount', (s) => FUN(s, { limitMinor: MAX_AMOUNT_MINOR + 1 }), 'limitMinor'],
      ['a blank name', (s) => FUN(s, { name: '   ' }), 'name: Enter a name'],
      ['a name of 51 characters', (s) => FUN(s, { name: 'x'.repeat(51) }), 'name'],
      ['a name with a null character', (s) => FUN(s, { name: 'Fun\u0000' }), 'name'],
      ['a type that is not one', (s) => FUN(s, { type: 'paced' }), 'type'],
      ['no type', (s) => ({ ...FUN(s), type: undefined }), 'type'],
    ];

    it.each(invalid)('with %s: 400 INVALID_INPUT', async (_label, body, message) => {
      const s = await setup();

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, body(s));

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain(message);
      expect(await rows(s)).toEqual({ budgets: [], links: [] });
    });

    it('with no body: 400', async () => {
      const s = await setup();

      const response = await s.app.inject({ method: 'POST', url: '/api/budgets', headers: { cookie: s.cookie, origin: APP_URL } });

      expect(response.statusCode).toBe(400);
      expect(await rows(s)).toEqual({ budgets: [], links: [] });
    });

    // The only test that the budget and its categories are one transaction: the second statement
    // fails after the first has run, and the budget must go with it.
    it('with a failing insert of its categories: 500, and no budget', async () => {
      const s = await setup();
      // One statement per call: a prepared statement takes only one.
      await s.db.execute(sql.raw(`
        create function refuse_every_insert() returns trigger language plpgsql as $$
        begin
          raise exception 'no inserts in this test';
        end
        $$`));
      await s.db.execute(sql.raw(`
        create trigger refuse_link_insert before insert on budget_categories
          for each statement execute function refuse_every_insert()`));

      const response = await call(s.app, 'POST', '/api/budgets', s.cookie, FUN(s));

      expect(response.statusCode).toBe(500);
      expect(await rows(s)).toEqual({ budgets: [], links: [] });
    });
  });
});

describe('GET /api/budgets', () => {
  it('lists nothing at first, and then a person’s own budgets by name', async () => {
    const s = await setup();
    expect(await listBudgetsOver(s)).toEqual([]);
    const zoo = await addBudget(s, FUN(s, { name: 'Zoo', categoryIds: [s.transport.id] }));
    const apples = await addBudget(s, FUN(s, { name: 'apples', categoryIds: [s.food.id] }));
    await addBudget(s, FUN(s, { name: 'Theirs', categoryIds: [s.alexFood.id] }), s.alex);

    expect(await listBudgetsOver(s)).toEqual([apples, zoo]);
  });

  it('lists a budget whose categories are archived, with them', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));
    await archive(s, s.leisure.id);
    await archive(s, s.shopping.id);

    expect(await listBudgetsOver(s)).toEqual([budget]);
  });
});

describe('PATCH /api/budgets/:id', () => {
  const patch = (s: S, id: string, body: unknown, cookie = s.cookie) => call(s.app, 'PATCH', `/api/budgets/${id}`, cookie, body);

  it('changes the name, the limit and the type, one at a time, and keeps the rest', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));

    const renamed = await patch(s, budget.id, { name: 'Treats' });
    const raised = await patch(s, budget.id, { limitMinor: 45000 });
    const fixed = await patch(s, budget.id, { type: 'fixed' });

    expect(budgetSchema.parse(renamed.json())).toEqual({ ...budget, name: 'Treats' });
    expect(budgetSchema.parse(raised.json())).toEqual({ ...budget, name: 'Treats', limitMinor: 45000 });
    expect(budgetSchema.parse(fixed.json())).toEqual({ ...budget, name: 'Treats', limitMinor: 45000, type: 'fixed' });
    expect(await listBudgetsOver(s)).toEqual([budgetSchema.parse(fixed.json())]);
  });

  it('answers an empty body with the budget as it is', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));

    const response = await patch(s, budget.id, {});

    expect(response.statusCode).toBe(200);
    expect(budgetSchema.parse(response.json())).toEqual(budget);
  });

  it('takes the new set of categories as the whole set: some added, some taken out', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));

    const response = await patch(s, budget.id, { categoryIds: [s.shopping.id, s.transport.id, s.housing.id] });

    expect(response.statusCode).toBe(200);
    expect(budgetSchema.parse(response.json()).categoryIds).toEqual([s.shopping.id, s.transport.id, s.housing.id].sort());
    expect((await rows(s)).links.map((link) => link.categoryId).sort()).toEqual([s.shopping.id, s.transport.id, s.housing.id].sort());
  });

  it('lets a category go from one budget to another, once the first has let it go', async () => {
    const s = await setup();
    const first = await addBudget(s, FUN(s, { name: 'First', categoryIds: [s.food.id, s.leisure.id] }));
    const second = await addBudget(s, FUN(s, { name: 'Second', categoryIds: [s.shopping.id] }));

    await patch(s, first.id, { categoryIds: [s.leisure.id] });
    const moved = await patch(s, second.id, { categoryIds: [s.shopping.id, s.food.id] });

    expect(moved.statusCode).toBe(200);
    expect(budgetSchema.parse(moved.json()).categoryIds).toEqual([s.shopping.id, s.food.id].sort());
  });

  it('keeps an archived category that it already holds, and takes it out when asked', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));
    await archive(s, s.leisure.id);

    const kept = await patch(s, budget.id, { name: 'Still fun', categoryIds: [s.leisure.id, s.shopping.id, s.food.id] });
    const dropped = await patch(s, budget.id, { categoryIds: [s.shopping.id, s.food.id] });

    expect(kept.statusCode).toBe(200);
    expect(budgetSchema.parse(kept.json()).categoryIds).toEqual([s.leisure.id, s.shopping.id, s.food.id].sort());
    expect(budgetSchema.parse(dropped.json()).categoryIds).toEqual([s.shopping.id, s.food.id].sort());
  });

  // Each one sends a new name too, and the budget's first statement has already run when the
  // categories fail: the name must come back as it was.
  describe('refuses, and changes nothing', () => {
    it.each([
      ['an income category', (s: S) => s.salary.id, 404, 'CATEGORY_NOT_FOUND'],
      ['a subcategory', (s: S) => s.groceries.id, 404, 'CATEGORY_NOT_FOUND'],
      ["another user's category", (s: S) => s.alexFood.id, 404, 'CATEGORY_NOT_FOUND'],
      ['a missing category', () => NO_SUCH_ID, 404, 'CATEGORY_NOT_FOUND'],
    ])('with %s', async (_label, pick, status, code) => {
      const s = await setup();
      const budget = await addBudget(s, FUN(s));
      const before = await rows(s);

      const response = await patch(s, budget.id, { name: 'Renamed', limitMinor: 1, categoryIds: [s.leisure.id, pick(s)] });

      expect(response.statusCode).toBe(status);
      expect(errorOf(response).code).toBe(code);
      expect(await rows(s)).toEqual(before);
    });

    it('with an archived category that it does not hold yet: 409 CATEGORY_ARCHIVED', async () => {
      const s = await setup();
      const budget = await addBudget(s, FUN(s));
      await archive(s, s.transport.id);
      const before = await rows(s);

      const response = await patch(s, budget.id, { name: 'Renamed', categoryIds: [s.leisure.id, s.transport.id] });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('CATEGORY_ARCHIVED');
      expect(await rows(s)).toEqual(before);
    });

    it('with a category of another budget: 409 CATEGORY_IN_BUDGET', async () => {
      const s = await setup();
      const budget = await addBudget(s, FUN(s));
      await addBudget(s, FUN(s, { name: 'Food', categoryIds: [s.food.id] }));
      const before = await rows(s);

      const response = await patch(s, budget.id, { name: 'Renamed', categoryIds: [s.leisure.id, s.food.id] });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('CATEGORY_IN_BUDGET');
      expect(await rows(s)).toEqual(before);
    });

    it('with a name that another budget has, whatever the case: 409 BUDGET_NAME_TAKEN', async () => {
      const s = await setup();
      const budget = await addBudget(s, FUN(s));
      await addBudget(s, FUN(s, { name: 'Food', categoryIds: [s.food.id] }));
      const before = await rows(s);

      const response = await patch(s, budget.id, { name: 'FOOD', categoryIds: [s.leisure.id] });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response).code).toBe('BUDGET_NAME_TAKEN');
      expect(await rows(s)).toEqual(before);
    });

    it.each([
      ['a single categoryId', (s: S) => ({ categoryId: s.food.id })],
      ['a currency', () => ({ currency: 'USD' })],
      ['an owner', () => ({ userId: randomUUID() })],
      ['no categories', () => ({ categoryIds: [] })],
      ['a category twice', (s: S) => ({ categoryIds: [s.food.id, s.food.id] })],
      ['a limit of 0', () => ({ limitMinor: 0 })],
      ['a blank name', () => ({ name: ' ' })],
      ['a type that is not one', () => ({ type: 'paced' })],
    ])('with %s: 400', async (_label, body) => {
      const s = await setup();
      const budget = await addBudget(s, FUN(s));
      const before = await rows(s);

      const response = await patch(s, budget.id, body(s));

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(await rows(s)).toEqual(before);
    });

    it("with another user's budget, a missing one or a malformed id: 404, and nothing of theirs changes", async () => {
      const s = await setup();
      const mine = await addBudget(s, FUN(s));
      const theirs = await addBudget(s, FUN(s, { categoryIds: [s.alexFood.id] }), s.alex);
      const before = await rows(s);

      const others = await patch(s, theirs.id, { name: 'Mine now', categoryIds: [s.food.id] });
      const missing = await patch(s, NO_SUCH_ID, { name: 'Nobody' });
      const malformed = await patch(s, 'not-an-id', { name: 'Nobody' });

      expect([others.statusCode, missing.statusCode, malformed.statusCode]).toEqual([404, 404, 404]);
      expect(errorOf(others).code).toBe('NOT_FOUND');
      expect(await rows(s)).toEqual(before);
      expect(await listBudgetsOver(s)).toEqual([mine]);
    });
  });
});

describe('DELETE /api/budgets/:id', () => {
  it('deletes a budget and its categories, and answers 404 the second time', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));
    const kept = await addBudget(s, FUN(s, { name: 'Food', categoryIds: [s.food.id] }));

    const response = await call(s.app, 'DELETE', `/api/budgets/${budget.id}`, s.cookie);
    const again = await call(s.app, 'DELETE', `/api/budgets/${budget.id}`, s.cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(again.statusCode).toBe(404);
    expect(await listBudgetsOver(s)).toEqual([kept]);
    expect((await rows(s)).links.map((link) => link.categoryId)).toEqual([s.food.id]);
  });

  it('frees its categories for another budget', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));
    await call(s.app, 'DELETE', `/api/budgets/${budget.id}`, s.cookie);

    const again = await addBudget(s, FUN(s));

    expect(again.categoryIds).toEqual(budget.categoryIds);
  });

  it("answers 404 for another user's budget, a missing one and a malformed id, and deletes nothing", async () => {
    const s = await setup();
    const theirs = await addBudget(s, FUN(s, { categoryIds: [s.alexFood.id] }), s.alex);
    const before = await rows(s);

    const others = await call(s.app, 'DELETE', `/api/budgets/${theirs.id}`, s.cookie);
    const missing = await call(s.app, 'DELETE', `/api/budgets/${NO_SUCH_ID}`, s.cookie);
    const malformed = await call(s.app, 'DELETE', '/api/budgets/not-an-id', s.cookie);

    expect([others.statusCode, missing.statusCode, malformed.statusCode]).toEqual([404, 404, 404]);
    expect(await rows(s)).toEqual(before);
  });
});

describe('categories that are deleted, merged or archived', () => {
  it('takes a deleted category out of its budget, and leaves the budget even with none', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));

    const first = await call(s.app, 'DELETE', `/api/categories/${s.leisure.id}`, s.cookie);
    expect(first.statusCode).toBe(204);
    expect((await listBudgetsOver(s))[0]?.categoryIds).toEqual([s.shopping.id]);

    const second = await call(s.app, 'DELETE', `/api/categories/${s.shopping.id}`, s.cookie);
    expect(second.statusCode).toBe(204);
    expect(await listBudgetsOver(s)).toEqual([{ ...budget, categoryIds: [] }]);
  });

  it('takes the merged category out of its budget, and leaves the target’s budget as it was', async () => {
    const s = await setup();
    const foodBudget = await addBudget(s, FUN(s, { name: 'Food', categoryIds: [s.food.id] }));
    const shoppingBudget = await addBudget(s, FUN(s, { name: 'Shopping', categoryIds: [s.shopping.id] }));
    const account = accountSchema.parse(
      (
        await call(s.app, 'POST', '/api/accounts', s.cookie, {
          name: 'ING',
          type: 'checking',
          currency: 'EUR',
          openingBalanceMinor: 100000,
          openingDate: '2026-11-01',
        })
      ).json(),
    );
    const record = { kind: 'expense', date: '2026-11-24', accountId: account.id, amountMinor: 1000, categoryId: s.food.id };
    expect((await call(s.app, 'POST', '/api/records', s.cookie, record)).statusCode).toBe(201);

    const merged = await call(s.app, 'POST', `/api/categories/${s.food.id}/merge`, s.cookie, { intoId: s.shopping.id });

    expect(merged.statusCode).toBe(204);
    const after = await listBudgetsOver(s);
    expect(after.find((budget) => budget.name === 'Food')).toEqual({ ...foodBudget, categoryIds: [] });
    expect(after.find((budget) => budget.name === 'Shopping')).toEqual(shoppingBudget);
  });

  it('keeps an archived category in its budget, and brings nothing back by restoring it', async () => {
    const s = await setup();
    const budget = await addBudget(s, FUN(s));

    await archive(s, s.leisure.id);
    expect(await listBudgetsOver(s)).toEqual([budget]);

    await call(s.app, 'POST', `/api/categories/${s.leisure.id}/restore`, s.cookie);
    expect(await listBudgetsOver(s)).toEqual([budget]);
  });
});

describe('what the drivers return', () => {
  // node-postgres returns bigint as text, and PGlite as a number. A limit that stayed text would be
  // "30000" in the list, and the categories come from json_agg, which both parse to an array.
  it('is a number for the limit and an array for the categories, with bigint as text', async () => {
    const { client, db } = await createTestDatabase(undefined, { parsers: { 20: (value: string) => value } });
    onTestFinished(() => client.close());
    const [user] = await db.insert(users).values({ name: 'Sam', email: 'sam@example.com' }).returning({ id: users.id });
    if (!user) throw new Error('no user');
    const inserted = await db
      .insert(categories)
      .values([
        { userId: user.id, kind: 'expense', name: 'Food', color: 'orange' },
        { userId: user.id, kind: 'expense', name: 'Leisure', color: 'olive' },
      ])
      .returning({ id: categories.id });
    const ids = inserted.map((row) => row.id);

    const made = await createBudget(db, user.id, { name: 'Fun', categoryIds: ids, limitMinor: MAX_AMOUNT_MINOR, type: 'fixed' });
    const listed = await listBudgets(db, user.id);

    expect(made).toEqual({ id: expect.any(String), name: 'Fun', categoryIds: [...ids].sort(), limitMinor: MAX_AMOUNT_MINOR, currency: 'EUR', type: 'fixed' });
    expect(listed).toEqual([made]);
    expect(typeof listed[0]?.limitMinor).toBe('number');
  });
});

describe('the list as Fastify serializes it', () => {
  it('has only the fields of the schema', async () => {
    const s = await setup();
    await addBudget(s, FUN(s));

    const response = await call(s.app, 'GET', '/api/budgets', s.cookie);

    const [budget] = (response.json() as { budgets: Budget[] }).budgets;
    expect(Object.keys(budget ?? {}).sort()).toEqual(['categoryIds', 'currency', 'id', 'limitMinor', 'name', 'type']);
  });
});
