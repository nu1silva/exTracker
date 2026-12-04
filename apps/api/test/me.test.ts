import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { accountsResponseSchema, apiErrorSchema, meResponseSchema, type CreateAccountInput } from '@extracker/shared';
import { updateUserSettings } from '../src/users.ts';
import { APP_URL, PASSWORD, buildTestApp, captureOutput, getMe, postJson, signUp } from './support.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

type Built = Awaited<ReturnType<typeof buildTestApp>>;

const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';

/** A PATCH the way the web app sends it: with the cookie and the app's Origin. */
function patchMe(app: Built['app'], cookie: string, body: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'PATCH',
    url: '/api/me',
    headers: { cookie, origin: APP_URL, 'content-type': 'application/json', ...headers },
    payload: JSON.stringify(body),
  });
}

async function me(app: Built['app'], cookie: string) {
  const response = await getMe(app, cookie);
  expect(response.statusCode).toBe(200);
  return meResponseSchema.parse(response.json());
}

describe('PATCH /api/me, signed out and from another site', () => {
  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();

    // A valid body: Fastify parses the body before requireSession runs.
    const response = await patchMe(app, '', { name: 'New' });

    expect(response.statusCode).toBe(401);
    expect(apiErrorSchema.parse(response.json()).code).toBe('UNAUTHORIZED');
  });

  it.each([
    ['no Origin header', { origin: '' }],
    ['another origin', { origin: 'https://evil.example' }],
  ])('answers 403 INVALID_ORIGIN with %s, and changes nothing', async (_label, headers) => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await me(app, cookie);

    const response = await app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: { cookie, 'content-type': 'application/json', ...(headers.origin ? headers : {}) },
      payload: JSON.stringify({ name: 'New' }),
    });

    expect(response.statusCode).toBe(403);
    expect(apiErrorSchema.parse(response.json()).code).toBe('INVALID_ORIGIN');
    expect(await me(app, cookie)).toEqual(before);
  });
});

describe('PATCH /api/me', () => {
  it('changes the name, trimmed, and GET /api/me then shows it', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app, 'sam@example.com', 'Sam');

    const response = await patchMe(app, cookie, { name: '  Samantha de Vries  ' });

    expect(response.statusCode).toBe(200);
    const body = meResponseSchema.parse(response.json());
    expect(body).toEqual({
      id: expect.any(String),
      name: 'Samantha de Vries',
      email: 'sam@example.com',
      baseCurrency: 'EUR',
      locale: 'en-IE',
    });
    expect(await me(app, cookie)).toEqual(body);
  });

  it('changes the base currency alone', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await patchMe(app, cookie, { baseCurrency: 'USD' });

    expect(meResponseSchema.parse(response.json())).toMatchObject({ name: 'Sam de Vries', baseCurrency: 'USD', locale: 'en-IE' });
    expect(await me(app, cookie)).toMatchObject({ baseCurrency: 'USD', locale: 'en-IE' });
  });

  it('changes the locale alone', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await patchMe(app, cookie, { locale: 'de-DE' });

    expect(meResponseSchema.parse(response.json())).toMatchObject({ baseCurrency: 'EUR', locale: 'de-DE' });
    expect(await me(app, cookie)).toMatchObject({ baseCurrency: 'EUR', locale: 'de-DE' });
  });

  it('changes all three together', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    await patchMe(app, cookie, { name: 'Alex', baseCurrency: 'GBP', locale: 'en-GB' });

    expect(await me(app, cookie)).toMatchObject({ name: 'Alex', baseCurrency: 'GBP', locale: 'en-GB' });
  });

  it('answers 200 and changes nothing for an empty body', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await me(app, cookie);

    const response = await patchMe(app, cookie, {});

    expect(response.statusCode).toBe(200);
    expect(meResponseSchema.parse(response.json())).toEqual(before);
    expect(await me(app, cookie)).toEqual(before);
  });

  it('never changes the email, however the answer is built', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app, 'sam@example.com');

    await patchMe(app, cookie, { name: 'Alex' });

    expect((await me(app, cookie)).email).toBe('sam@example.com');
  });

  const refused: [string, unknown][] = [
    ['a currency in lower case', { baseCurrency: 'eur' }],
    ['a withdrawn currency', { baseCurrency: 'BGN' }],
    ['a code that is not a currency', { baseCurrency: 'XAU' }],
    ['a locale that is not BCP 47', { locale: 'not a locale' }],
    ['an empty locale', { locale: '' }],
    ['an empty name', { name: '' }],
    ['a blank name', { name: '   ' }],
    ['a name of 101 characters', { name: 'x'.repeat(101) }],
    ['a name with a NUL character', { name: 'Sa\u0000m' }],
    ['a name that is a number', { name: 5 }],
    ['an email', { email: 'other@example.com' }],
    ['an id', { id: NO_SUCH_ID }],
    ['a userId', { userId: NO_SUCH_ID }],
    ['an image', { image: 'https://example.com/me.png' }],
    ['an array', []],
    ['a valid field beside an unknown one', { name: 'Alex', admin: true }],
  ];

  it.each(refused)('refuses %s with 400 INVALID_INPUT, and changes nothing', async (_label, body) => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const before = await me(app, cookie);

    const response = await patchMe(app, cookie, body);

    expect(response.statusCode).toBe(400);
    expect(apiErrorSchema.parse(response.json()).code).toBe('INVALID_INPUT');
    expect(await me(app, cookie)).toEqual(before);
  });

  it('refuses a request with no body', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await app.inject({ method: 'PATCH', url: '/api/me', headers: { cookie, origin: APP_URL } });

    expect(response.statusCode).toBe(400);
    expect(apiErrorSchema.parse(response.json()).code).toBe('INVALID_INPUT');
  });

  it('changes only the signed-in user', async () => {
    const { app } = await buildTestApp();
    const sam = await signUp(app, 'sam@example.com', 'Sam');
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    const samBefore = await me(app, sam);

    await patchMe(app, alex, { name: 'Alexandra', baseCurrency: 'USD', locale: 'en-US' });

    expect(await me(app, sam)).toEqual(samBefore);
    expect(await me(app, alex)).toMatchObject({ name: 'Alexandra', baseCurrency: 'USD', locale: 'en-US' });
  });

  it('puts the new base currency first in the totals of the accounts', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const account = (currency: string, name: string): CreateAccountInput => ({
      name,
      type: 'checking',
      currency,
      openingBalanceMinor: 1000,
      openingDate: '2026-11-01',
    });
    for (const body of [account('EUR', 'Euros'), account('USD', 'Dollars')]) {
      const created = await app.inject({
        method: 'POST',
        url: '/api/accounts',
        headers: { cookie, origin: APP_URL, 'content-type': 'application/json' },
        payload: JSON.stringify(body),
      });
      expect(created.statusCode).toBe(201);
    }
    const totals = async () =>
      accountsResponseSchema
        .parse((await app.inject({ method: 'GET', url: '/api/accounts', headers: { cookie } })).json())
        .totals.map((total) => total.currency);

    expect(await totals()).toEqual(['EUR', 'USD']);
    await patchMe(app, cookie, { baseCurrency: 'USD' });
    expect(await totals()).toEqual(['USD', 'EUR']);
  });
});

describe('updateUserSettings', () => {
  it('returns undefined when there is no such user, with changes and without', async () => {
    const { db } = await buildTestApp();

    expect(await updateUserSettings(db, NO_SUCH_ID, { name: 'New' })).toBeUndefined();
    expect(await updateUserSettings(db, NO_SUCH_ID, {})).toBeUndefined();
  });

  it('moves updated_at when it changes something', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);
    const { id } = await me(app, cookie);
    const updatedAt = async () => {
      const result = await db.execute(sql`select updated_at from users where id = ${id}`);
      return new Date(result.rows[0]?.updated_at as string).getTime();
    };
    const before = await updatedAt();

    await new Promise((resolve) => setTimeout(resolve, 20));
    await updateUserSettings(db, id, { name: 'Alex' });

    expect(await updatedAt()).toBeGreaterThan(before);
  });
});

describe("Better Auth's own update-user", () => {
  it('is switched off, so the name cannot change that way', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app, 'sam@example.com', 'Sam');

    const response = await postJson(app, '/api/auth/update-user', { name: '' }, { cookie });

    expect(response.statusCode).toBe(404);
    expect((await me(app, cookie)).name).toBe('Sam');
  });
});

describe('sign-up', () => {
  it('cannot set the base currency or the locale: the server defaults are stored', async () => {
    const { app } = await buildTestApp({ DEFAULT_CURRENCY: 'EUR', DEFAULT_LOCALE: 'en-IE' });

    const response = await postJson(app, '/api/auth/sign-up/email', {
      name: 'Sam',
      email: 'sam@example.com',
      password: PASSWORD,
      baseCurrency: 'USD',
      locale: 'en-US',
    });

    expect(response.statusCode).toBe(200);
    const cookie = response.headers['set-cookie'];
    const header = (Array.isArray(cookie) ? cookie : [cookie ?? '']).map((line) => line.split(';')[0]).join('; ');
    expect(await me(app, header)).toMatchObject({ baseCurrency: 'EUR', locale: 'en-IE' });
  });
});

describe('the logs of PATCH /api/me', () => {
  it('keep the name out of the log when the database refuses the update, and the answer is 500', async () => {
    const output = captureOutput();
    const { app, db } = await buildTestApp({}, {}, output.fastifyOptions);
    const cookie = await signUp(app);
    // NOT VALID: the user row already exists and would fail a plain `check (false)`. New and
    // changed rows still have to pass it.
    await db.execute(sql`alter table users add constraint reject_every_update check (false) not valid`);

    const response = await patchMe(app, cookie, { name: 'secret-name-9f3a' });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).code).toBe('INTERNAL_SERVER_ERROR');
    // Not empty because logging broke: the failure is logged, with its code.
    expect(output.pino()).toContain('23514');
    expect(output.pino()).toContain('reject_every_update');
    expect(output.pino()).not.toContain('secret-name-9f3a');
    expect(output.console()).not.toContain('secret-name-9f3a');
  });
});
