import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATEGORIES,
  apiErrorSchema,
  categoriesResponseSchema,
  categorySchema,
  type Category,
} from '@extracker/shared';
import { categories, users } from '../src/db/schema.ts';
import {
  APP_URL,
  PASSWORD,
  buildTestApp,
  captureOutput,
  cookiesFrom,
  getMe,
  postJson,
  sessionCookieLine,
  signUp,
} from './support.ts';

type Built = Awaited<ReturnType<typeof buildTestApp>>;
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

const FOOD = { name: 'Food', kind: 'expense', color: 'orange' } as const;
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

async function addCategory(app: Built['app'], cookie: string, body: Record<string, unknown> = FOOD) {
  const response = await call(app, 'POST', '/api/categories', cookie, body);
  if (response.statusCode !== 201) throw new Error(`create failed: ${response.statusCode} ${response.body}`);
  return categorySchema.parse(response.json());
}

const addSub = (app: Built['app'], cookie: string, parentId: string, name: string) =>
  addCategory(app, cookie, { name, parentId });

async function list(app: Built['app'], cookie: string) {
  const response = await call(app, 'GET', '/api/categories', cookie);
  expect(response.statusCode).toBe(200);
  return categoriesResponseSchema.parse(response.json()).categories;
}

function errorOf(response: { json: () => unknown }) {
  return apiErrorSchema.parse(response.json());
}

/**
 * Signs up and clears the user's categories, so a test starts with an empty list and counts only
 * what it adds. The tests of the suggested set sign up with `signUp` and keep what the user got.
 */
async function signUpEmpty(built: Built, email = 'sam@example.com', name = 'Sam de Vries') {
  const cookie = await signUp(built.app, email, name);
  const [user] = await built.db.select({ id: users.id }).from(users).where(eq(users.email, email));
  if (user) await built.db.delete(categories).where(eq(categories.userId, user.id));
  return cookie;
}

/** A list as names: each top-level category with its kind, color and sorted subcategory names. */
function tree(rows: Category[]) {
  return Object.fromEntries(
    rows
      .filter((row) => row.parentId === null)
      .map((top) => [
        top.name,
        {
          kind: top.kind,
          color: top.color,
          subcategories: rows
            .filter((row) => row.parentId === top.id)
            .map((row) => row.name)
            .sort(),
        },
      ]),
  );
}

describe('signed out and from another site', () => {
  const routes: [string, Method, string, unknown][] = [
    ['GET /api/categories', 'GET', '/api/categories', undefined],
    ['POST /api/categories', 'POST', '/api/categories', FOOD],
    ['POST /api/categories/defaults', 'POST', '/api/categories/defaults', undefined],
    ['PATCH /api/categories/:id', 'PATCH', `/api/categories/${NO_SUCH_ID}`, { name: 'New' }],
    ['DELETE /api/categories/:id', 'DELETE', `/api/categories/${NO_SUCH_ID}`, undefined],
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
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);

      const response = await built.app.inject({
        method,
        url,
        // No Content-Type without a body: Fastify answers a bodiless request that has one with 400.
        headers: { cookie, ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
        payload: body === undefined ? undefined : JSON.stringify(body),
      });

      expect(response.statusCode).toBe(403);
      expect(errorOf(response).code).toBe('INVALID_ORIGIN');
      expect(await built.db.select().from(categories)).toHaveLength(0);
    });
  }
});

describe('POST /api/categories', () => {
  it('creates a category of each kind and answers 201 with the category, without the owner', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);

    const expense = await call(built.app, 'POST', '/api/categories', cookie, { ...FOOD, name: '  Food  ' });
    const income = await call(built.app, 'POST', '/api/categories', cookie, { name: 'Pay', kind: 'income' });

    expect(expense.statusCode).toBe(201);
    expect(categorySchema.parse(expense.json())).toMatchObject({ ...FOOD, parentId: null, archived: false });
    expect(Object.keys(expense.json() as object).sort()).toEqual(['archived', 'color', 'id', 'kind', 'name', 'parentId']);
    expect(income.statusCode).toBe(201);
    expect(categorySchema.parse(income.json())).toMatchObject({ name: 'Pay', kind: 'income', color: null, parentId: null, archived: false });
    expect(await list(built.app, cookie)).toHaveLength(2);
  });

  it('creates a subcategory with its parent’s kind, and no color', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const pay = await addCategory(built.app, cookie, { name: 'Pay', kind: 'income' });
    const food = await addCategory(built.app, cookie);

    const salary = await addSub(built.app, cookie, pay.id, ' Salary ');
    const groceries = await addSub(built.app, cookie, food.id, 'Groceries');

    expect(salary).toMatchObject({ name: 'Salary', parentId: pay.id, kind: 'income', color: null, archived: false });
    expect(groceries).toMatchObject({ name: 'Groceries', parentId: food.id, kind: 'expense', color: null, archived: false });
  });

  describe('refuses input with 400 INVALID_INPUT, and stores nothing', () => {
    const cases: [string, Record<string, unknown>, string][] = [
      ['an empty name', { ...FOOD, name: '' }, 'name'],
      ['a name of spaces', { ...FOOD, name: '   ' }, 'name'],
      ['a name of 51 characters', { ...FOOD, name: 'x'.repeat(51) }, 'name'],
      // Postgres text cannot hold a NUL character, so it would be a 500.
      ['a name with a null character', { ...FOOD, name: 'a\u0000b' }, 'name'],
      ['an unknown kind', { ...FOOD, kind: 'transfer' }, 'kind'],
      ['an unknown color', { ...FOOD, color: 'red' }, 'color'],
      ['an expense category without a color', { name: 'Food', kind: 'expense' }, 'color'],
      ['an income category with a color', { name: 'Pay', kind: 'income', color: 'pink' }, 'color'],
      ['no kind and no parent', { name: 'Food' }, 'kind'],
      ['a subcategory with a kind', { name: 'Rent', parentId: NO_SUCH_ID, kind: 'expense' }, 'kind'],
      ['a subcategory with a color', { name: 'Rent', parentId: NO_SUCH_ID, color: 'pink' }, 'color'],
      ['a parentId that is not a uuid', { name: 'Rent', parentId: 'food' }, 'parentId'],
      ['an owner in the body', { ...FOOD, userId: NO_SUCH_ID }, 'userId'],
    ];

    it.each(cases)('%s', async (_label, body, field) => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);

      const response = await call(built.app, 'POST', '/api/categories', cookie, body);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      // Names the field, so the form can show what to fix.
      expect(errorOf(response).message).toContain(field);
      expect(await list(built.app, cookie)).toEqual([]);
    });

    it.each([['an array', []], ['a string', 'Food'], ['no body', undefined]])('%s', async (_label, body) => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);

      const response = await call(built.app, 'POST', '/api/categories', cookie, body);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
    });
  });

  describe('parents', () => {
    it('answer 404 when the parent is another user’s, missing, or a subcategory, and nothing is written', async () => {
      const built = await buildTestApp();
      const sam = await signUpEmpty(built);
      const alex = await signUpEmpty(built, 'alex@example.com', 'Alex');
      const theirs = await addCategory(built.app, alex);
      const food = await addCategory(built.app, sam, { name: 'Home', kind: 'expense', color: 'green' });
      const groceries = await addSub(built.app, sam, food.id, 'Garden');

      for (const parentId of [theirs.id, NO_SUCH_ID, groceries.id]) {
        const response = await call(built.app, 'POST', '/api/categories', sam, { name: 'Rent', parentId });
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('NOT_FOUND');
      }
      expect(await list(built.app, sam)).toHaveLength(2);
      expect(await list(built.app, alex)).toHaveLength(1);
    });
  });

  describe('names', () => {
    it('are unique among top-level categories, whatever the case and the kind: 409 CATEGORY_NAME_TAKEN', async () => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);
      await addCategory(built.app, cookie);

      for (const body of [{ ...FOOD, name: 'food' }, { name: 'FOOD', kind: 'income' }]) {
        const response = await call(built.app, 'POST', '/api/categories', cookie, body);
        expect(response.statusCode).toBe(409);
        expect(errorOf(response)).toEqual({
          code: 'CATEGORY_NAME_TAKEN',
          message: 'You already have a category with that name.',
        });
      }
      expect(await list(built.app, cookie)).toHaveLength(1);
    });

    it('are unique among the subcategories of one parent, with a message for it', async () => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);
      const food = await addCategory(built.app, cookie);
      await addSub(built.app, cookie, food.id, 'Other');

      const response = await call(built.app, 'POST', '/api/categories', cookie, { name: 'oTHER', parentId: food.id });

      expect(response.statusCode).toBe(409);
      expect(errorOf(response)).toEqual({
        code: 'CATEGORY_NAME_TAKEN',
        message: 'That category already has a subcategory with that name.',
      });
      expect(await list(built.app, cookie)).toHaveLength(2);
    });

    it('may repeat across parents, between a category and a subcategory, and for another user', async () => {
      const built = await buildTestApp();
      const sam = await signUpEmpty(built);
      const alex = await signUpEmpty(built, 'alex@example.com', 'Alex');
      const food = await addCategory(built.app, sam);
      const shopping = await addCategory(built.app, sam, { name: 'Shopping', kind: 'expense', color: 'green' });

      await addSub(built.app, sam, food.id, 'Other');
      await addSub(built.app, sam, shopping.id, 'Other');
      await addCategory(built.app, sam, { name: 'Other', kind: 'expense', color: 'pink' });
      await addSub(built.app, sam, food.id, 'Food');
      await addCategory(built.app, alex);

      expect(await list(built.app, sam)).toHaveLength(6);
    });

    it.each([
      ['a top-level name', () => ({ name: 'Pets', kind: 'expense', color: 'pink' })],
      ['a name under one parent', (parentId: string) => ({ name: 'Other', parentId })],
    ])('let exactly one of six requests at once win: %s', async (_label, bodyFor) => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);
      const food = await addCategory(built.app, cookie);
      const body = bodyFor(food.id);

      const responses = await Promise.all(
        Array.from({ length: 6 }, () => call(built.app, 'POST', '/api/categories', cookie, body)),
      );

      expect(responses.map((response) => response.statusCode).sort()).toEqual([201, 409, 409, 409, 409, 409]);
      expect(await list(built.app, cookie)).toHaveLength(2);
    });
  });
});

describe('GET /api/categories', () => {
  it('answers with an empty list when there are no categories', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);

    expect(await list(built.app, cookie)).toEqual([]);
  });

  it('lists only the categories of the signed-in user, flat, with parentId', async () => {
    const built = await buildTestApp();
    const sam = await signUpEmpty(built);
    const alex = await signUpEmpty(built, 'alex@example.com', 'Alex');
    const food = await addCategory(built.app, sam);
    const groceries = await addSub(built.app, sam, food.id, 'Groceries');
    await addCategory(built.app, alex, { name: 'Pets', kind: 'expense', color: 'pink' });

    expect(await list(built.app, sam)).toEqual([food, groceries]);
    expect((await list(built.app, alex)).map((row) => row.name)).toEqual(['Pets']);
  });

  it('orders by name, ignoring case and accents, the same on every database', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    for (const name of ['Zed', 'Émile', 'bravo']) {
      await addCategory(built.app, cookie, { name, kind: 'expense', color: 'orange' });
    }

    expect((await list(built.app, cookie)).map((row) => row.name)).toEqual(['bravo', 'Émile', 'Zed']);
  });
});

describe('PATCH /api/categories/:id', () => {
  it('changes the name and the color, alone or together, and leaves the rest', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    const url = `/api/categories/${food.id}`;

    const renamed = await call(built.app, 'PATCH', url, cookie, { name: ' Meals ' });
    const recolored = await call(built.app, 'PATCH', url, cookie, { color: 'pink' });
    const both = await call(built.app, 'PATCH', url, cookie, { name: 'Food', color: 'olive' });

    expect(categorySchema.parse(renamed.json())).toEqual({ ...food, name: 'Meals' });
    expect(categorySchema.parse(recolored.json())).toEqual({ ...food, name: 'Meals', color: 'pink' });
    expect(categorySchema.parse(both.json())).toEqual({ ...food, color: 'olive' });
  });

  it('renames a subcategory', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    const groceries = await addSub(built.app, cookie, food.id, 'Groceries');

    const response = await call(built.app, 'PATCH', `/api/categories/${groceries.id}`, cookie, { name: 'Shopping' });

    expect(categorySchema.parse(response.json())).toEqual({ ...groceries, name: 'Shopping' });
  });

  it('answers 200 and changes nothing for {}', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);

    const response = await call(built.app, 'PATCH', `/api/categories/${food.id}`, cookie, {});

    expect(response.statusCode).toBe(200);
    expect(categorySchema.parse(response.json())).toEqual(food);
  });

  it('refuses a color on a subcategory or an income category with 400, and changes nothing', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    const groceries = await addSub(built.app, cookie, food.id, 'Groceries');
    const pay = await addCategory(built.app, cookie, { name: 'Pay', kind: 'income' });
    const before = await list(built.app, cookie);

    for (const id of [groceries.id, pay.id]) {
      const response = await call(built.app, 'PATCH', `/api/categories/${id}`, cookie, { color: 'pink' });
      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(errorOf(response).message).toContain('color');
    }
    expect(await list(built.app, cookie)).toEqual(before);
  });

  it.each([{ kind: 'income' }, { parentId: NO_SUCH_ID }, { userId: NO_SUCH_ID }, { color: 'red' }, { name: '' }])(
    'refuses %j with 400',
    async (body) => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);
      const food = await addCategory(built.app, cookie);

      const response = await call(built.app, 'PATCH', `/api/categories/${food.id}`, cookie, body);

      expect(response.statusCode).toBe(400);
      expect(errorOf(response).code).toBe('INVALID_INPUT');
      expect(await list(built.app, cookie)).toEqual([food]);
    },
  );

  it('refuses a name a sibling has, whatever the case, and lets a category change its own case', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    const home = await addCategory(built.app, cookie, { name: 'Home', kind: 'expense', color: 'green' });
    const other = await addSub(built.app, cookie, food.id, 'Other');
    const misc = await addSub(built.app, cookie, food.id, 'Misc');

    const top = await call(built.app, 'PATCH', `/api/categories/${home.id}`, cookie, { name: 'FOOD' });
    const sibling = await call(built.app, 'PATCH', `/api/categories/${misc.id}`, cookie, { name: 'other' });
    const own = await call(built.app, 'PATCH', `/api/categories/${other.id}`, cookie, { name: 'OTHER' });

    expect([top.statusCode, sibling.statusCode, own.statusCode]).toEqual([409, 409, 200]);
    expect(errorOf(top).message).toBe('You already have a category with that name.');
    expect(errorOf(sibling).message).toBe('That category already has a subcategory with that name.');
  });
});

describe('DELETE /api/categories/:id', () => {
  it('answers 204 with no body, and the subcategories go with the category', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    await addSub(built.app, cookie, food.id, 'Groceries');
    const home = await addCategory(built.app, cookie, { name: 'Home', kind: 'expense', color: 'green' });

    const response = await call(built.app, 'DELETE', `/api/categories/${food.id}`, cookie);

    expect(response.statusCode).toBe(204);
    expect(response.body).toBe('');
    expect(await list(built.app, cookie)).toEqual([home]);
  });

  it('deletes only the subcategory when that is what it is given', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);
    const groceries = await addSub(built.app, cookie, food.id, 'Groceries');

    await call(built.app, 'DELETE', `/api/categories/${groceries.id}`, cookie);

    expect(await list(built.app, cookie)).toEqual([food]);
  });

  it('answers 404 the second time, and frees the name', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const food = await addCategory(built.app, cookie);

    expect((await call(built.app, 'DELETE', `/api/categories/${food.id}`, cookie)).statusCode).toBe(204);
    const again = await call(built.app, 'DELETE', `/api/categories/${food.id}`, cookie);

    expect(again.statusCode).toBe(404);
    expect(errorOf(again).code).toBe('NOT_FOUND');
    await addCategory(built.app, cookie);
  });
});

describe('the categories of other users', () => {
  it('answer 404 to PATCH and DELETE, and stay as they were', async () => {
    const built = await buildTestApp();
    const sam = await signUpEmpty(built);
    const alex = await signUpEmpty(built, 'alex@example.com', 'Alex');
    const theirs = await addCategory(built.app, sam);

    const patched = await call(built.app, 'PATCH', `/api/categories/${theirs.id}`, alex, { name: 'Taken over' });
    const deleted = await call(built.app, 'DELETE', `/api/categories/${theirs.id}`, alex);

    for (const response of [patched, deleted]) {
      expect(response.statusCode).toBe(404);
      expect(errorOf(response).code).toBe('NOT_FOUND');
    }
    expect(await list(built.app, sam)).toEqual([theirs]);
    expect(await list(built.app, alex)).toEqual([]);
  });

  it('answer exactly as a category that does not exist, so ids cannot be probed', async () => {
    const built = await buildTestApp();
    const sam = await signUpEmpty(built);
    const alex = await signUpEmpty(built, 'alex@example.com', 'Alex');
    const theirs = await addCategory(built.app, sam);

    for (const method of ['PATCH', 'DELETE'] as const) {
      const body = method === 'PATCH' ? { name: 'Other' } : undefined;
      const stranger = await call(built.app, method, `/api/categories/${theirs.id}`, alex, body);
      const missing = await call(built.app, method, `/api/categories/${NO_SUCH_ID}`, alex, body);

      expect([stranger.statusCode, stranger.json()]).toEqual([missing.statusCode, missing.json()]);
    }
  });

  it.each(['not-a-uuid', '123', 'DROP%20TABLE', '00000000-0000-4000-8000-00000000000'])(
    'a malformed id %s answers 404, not 500',
    async (id) => {
      const built = await buildTestApp();
      const cookie = await signUpEmpty(built);

      const patched = await call(built.app, 'PATCH', `/api/categories/${id}`, cookie, { name: 'New' });
      const deleted = await call(built.app, 'DELETE', `/api/categories/${id}`, cookie);

      for (const response of [patched, deleted]) {
        expect(response.statusCode).toBe(404);
        expect(errorOf(response).code).toBe('NOT_FOUND');
      }
    },
  );
});

describe('POST /api/categories/defaults', () => {
  it('adds the suggested set to an empty list and answers 201 with the whole list', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);

    const response = await call(built.app, 'POST', '/api/categories/defaults', cookie);

    expect(response.statusCode).toBe(201);
    const rows = categoriesResponseSchema.parse(response.json()).categories;
    expect(rows).toHaveLength(24);
    expect(rows).toEqual(await list(built.app, cookie));
    expect(tree(rows)).toEqual(
      Object.fromEntries(
        DEFAULT_CATEGORIES.map((category) => [
          category.name,
          { kind: category.kind, color: category.color, subcategories: [...category.subcategories].sort() },
        ]),
      ),
    );
  });

  it('answers 409 the second time, and adds nothing', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    await call(built.app, 'POST', '/api/categories/defaults', cookie);

    const again = await call(built.app, 'POST', '/api/categories/defaults', cookie);

    expect(again.statusCode).toBe(409);
    expect(errorOf(again).code).toBe('CATEGORY_NAME_TAKEN');
    expect(await list(built.app, cookie)).toHaveLength(24);
  });

  it('answers 409 and adds nothing when one suggested top-level name is taken', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    await addCategory(built.app, cookie, { name: 'food', kind: 'expense', color: 'pink' });

    const response = await call(built.app, 'POST', '/api/categories/defaults', cookie);

    expect(response.statusCode).toBe(409);
    expect(await list(built.app, cookie)).toHaveLength(1);
  });

  it('adds the set beside other categories, even when one has a subcategory named like a suggested one', async () => {
    const built = await buildTestApp();
    const cookie = await signUpEmpty(built);
    const misc = await addCategory(built.app, cookie, { name: 'Misc', kind: 'expense', color: 'pink' });
    await addSub(built.app, cookie, misc.id, 'Rent');

    const response = await call(built.app, 'POST', '/api/categories/defaults', cookie);

    expect(response.statusCode).toBe(201);
    expect(await list(built.app, cookie)).toHaveLength(26);
  });
});

describe('logs', () => {
  it('hold no category name when the database refuses the insert, only the error code', async () => {
    const output = captureOutput();
    const built = await buildTestApp({}, {}, output.fastifyOptions);
    const cookie = await signUpEmpty(built);
    await built.db.execute(sql`alter table categories add constraint reject_every_row check (false)`);

    const response = await call(built.app, 'POST', '/api/categories', cookie, {
      name: 'secret-name-9f3a',
      kind: 'expense',
      color: 'orange',
    });

    expect(response.statusCode).toBe(500);
    expect(errorOf(response).code).toBe('INTERNAL_SERVER_ERROR');
    // The failure is logged, with what finds it...
    expect(output.pino()).toContain('23514');
    expect(output.pino()).toContain('reject_every_row');
    // ...and without what people typed.
    expect(output.pino()).not.toContain('secret-name-9f3a');
    expect(output.console()).not.toContain('secret-name-9f3a');
  });
});

describe('the suggested categories at sign-up', () => {
  const suggested = Object.fromEntries(
    DEFAULT_CATEGORIES.map((category) => [
      category.name,
      { kind: category.kind, color: category.color, subcategories: [...category.subcategories].sort() },
    ]),
  );

  it('give a new user the whole set, so the hook ran after sign-up committed', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const rows = await list(app, cookie);

    expect(rows).toHaveLength(24);
    expect(tree(rows)).toEqual(suggested);
    // Each subcategory points at a top-level category of the set.
    const tops = new Set(rows.filter((row) => row.parentId === null).map((row) => row.id));
    expect(rows.filter((row) => row.parentId !== null).every((row) => tops.has(row.parentId ?? ''))).toBe(true);
  });

  it('give each user a set of their own', async () => {
    const { app, db } = await buildTestApp();
    const sam = await signUp(app);
    const alex = await signUp(app, 'alex@example.com', 'Alex');

    const [samRows, alexRows] = [await list(app, sam), await list(app, alex)];

    expect(samRows).toHaveLength(24);
    expect(alexRows).toHaveLength(24);
    expect(new Set([...samRows, ...alexRows].map((row) => row.id)).size).toBe(48);
    expect(await db.select().from(categories)).toHaveLength(48);
  });

  it('are not added again by the defaults route, which refuses with 409', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await call(app, 'POST', '/api/categories/defaults', cookie);

    expect(response.statusCode).toBe(409);
    expect(await list(app, cookie)).toHaveLength(24);
  });

  it('may be deleted by the user, and nothing adds them back on its own', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    for (const row of (await list(app, cookie)).filter((row) => row.parentId === null)) {
      await call(app, 'DELETE', `/api/categories/${row.id}`, cookie);
    }

    expect(await list(app, cookie)).toEqual([]);
    // Signing in again does not bring them back, and the button can add them.
    const again = await call(app, 'POST', '/api/categories/defaults', cookie);
    expect(again.statusCode).toBe(201);
    expect(categoriesResponseSchema.parse(again.json()).categories).toHaveLength(24);
  });

  it('fail quietly: sign-up still answers 200 with a session, the list is empty, and the log has the code only', async () => {
    const output = captureOutput();
    const { app, db } = await buildTestApp({ LOG_LEVEL: 'error' }, {}, output.fastifyOptions);
    // Refuses every new row, and not the rows that are there, as Postgres allows for NOT VALID.
    await db.execute(sql`alter table categories add constraint reject_every_row check (false) not valid`);

    const response = await postJson(app, '/api/auth/sign-up/email', {
      name: 'Secret Name',
      email: 'secret-sam@example.com',
      password: PASSWORD,
    });

    expect(response.statusCode).toBe(200);
    expect(sessionCookieLine(response)).toBeDefined();
    const cookie = cookiesFrom(response);
    expect((await getMe(app, cookie)).statusCode).toBe(200);
    expect(await list(app, cookie)).toEqual([]);
    expect(output.console()).toContain('Could not add the suggested categories');
    expect(output.console()).toContain('23514');
    for (const typed of ['secret-sam@example.com', 'Secret Name', 'Groceries', 'Housing']) {
      expect(output.console()).not.toContain(typed);
      expect(output.pino()).not.toContain(typed);
    }
  });
});
