import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema, meResponseSchema } from '@extracker/shared';
import { APP_URL, PASSWORD, buildTestApp, captureOutput, cookiesFrom, getMe, postJson, sessionCookieLine, signUp } from './support.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

type Built = Awaited<ReturnType<typeof buildTestApp>>;

const NEW_PASSWORD = 'a different long password';
const EMAIL = 'sam@example.com';

function signIn(app: Built['app'], email = EMAIL, password = PASSWORD) {
  return postJson(app, '/api/auth/sign-in/email', { email, password });
}

/** A second browser signed in as the same user. */
async function secondDevice(app: Built['app'], email = EMAIL) {
  const response = await signIn(app, email);
  expect(response.statusCode).toBe(200);
  return cookiesFrom(response);
}

const codeOf = (response: { json: () => unknown }) => apiErrorSchema.parse(response.json()).code;
const statusOfMe = async (app: Built['app'], cookie: string) => (await getMe(app, cookie)).statusCode;

// What the web app calls on /api/auth, and relies on. Better Auth's own routes: our tests pin
// their behaviour here, so an upgrade that changes it fails a test and not a person.

describe('POST /api/auth/change-password', () => {
  const body = { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, revokeOtherSessions: true };

  it('refuses a wrong current password with 400 INVALID_PASSWORD, and keeps the old password', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await postJson(app, '/api/auth/change-password', { ...body, currentPassword: 'not the password' }, { cookie });

    expect(response.statusCode).toBe(400);
    expect(codeOf(response)).toBe('INVALID_PASSWORD');
    expect((await signIn(app)).statusCode).toBe(200);
  });

  it('refuses a new password that is too short with 400 PASSWORD_TOO_SHORT', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await postJson(app, '/api/auth/change-password', { ...body, newPassword: 'x'.repeat(11) }, { cookie });

    expect(response.statusCode).toBe(400);
    expect(codeOf(response)).toBe('PASSWORD_TOO_SHORT');
  });

  it('refuses another origin with 403, and the password stays', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await postJson(app, '/api/auth/change-password', body, { cookie, origin: 'https://evil.example' });

    expect(response.statusCode).toBe(403);
    expect((await signIn(app)).statusCode).toBe(200);
  });

  it('answers 401 without a session', async () => {
    const { app } = await buildTestApp();
    await signUp(app);

    const response = await postJson(app, '/api/auth/change-password', body);

    expect(response.statusCode).toBe(401);
  });

  it('signs every other device out, gives this one a new session, and changes the password', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const other = await secondDevice(app);
    expect(await statusOfMe(app, other)).toBe(200);

    const response = await postJson(app, '/api/auth/change-password', body, { cookie });

    expect(response.statusCode).toBe(200);
    const fresh = sessionCookieLine(response);
    expect(fresh).toBeDefined();
    expect(await statusOfMe(app, cookie)).toBe(401);
    expect(await statusOfMe(app, other)).toBe(401);
    expect(await statusOfMe(app, cookiesFrom(response))).toBe(200);
    expect((await signIn(app, EMAIL, NEW_PASSWORD)).statusCode).toBe(200);
    expect((await signIn(app, EMAIL, PASSWORD)).statusCode).toBe(401);
  });
});

describe('POST /api/auth/revoke-other-sessions', () => {
  it('signs the other devices out and keeps this one', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);
    const other = await secondDevice(app);

    const response = await postJson(app, '/api/auth/revoke-other-sessions', {}, { cookie });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: true });
    expect(await statusOfMe(app, other)).toBe(401);
    expect(await statusOfMe(app, cookie)).toBe(200);
  });

  it('answers 401 without a session and 403 from another origin', async () => {
    const { app } = await buildTestApp();
    const cookie = await signUp(app);

    expect((await postJson(app, '/api/auth/revoke-other-sessions', {})).statusCode).toBe(401);
    expect((await postJson(app, '/api/auth/revoke-other-sessions', {}, { cookie, origin: 'https://evil.example' })).statusCode).toBe(403);
  });
});

describe('POST /api/auth/delete-user', () => {
  async function userRows(db: Built['db'], email: string) {
    const tables = {
      users: sql`select count(*)::int as n from users where email = ${email}`,
      sessions: sql`select count(*)::int as n from sessions where user_id in (select id from users where email = ${email})`,
      auth_accounts: sql`select count(*)::int as n from auth_accounts where user_id in (select id from users where email = ${email})`,
      accounts: sql`select count(*)::int as n from accounts where user_id in (select id from users where email = ${email})`,
      categories: sql`select count(*)::int as n from categories where user_id in (select id from users where email = ${email})`,
      records: sql`select count(*)::int as n from records where user_id in (select id from users where email = ${email})`,
    };
    const counts: Record<string, number> = {};
    for (const [table, query] of Object.entries(tables)) counts[table] = (await db.execute(query)).rows[0]?.n as number;
    return counts;
  }

  async function addAccount(app: Built['app'], cookie: string) {
    const response = await app.inject({
      method: 'POST',
      url: '/api/accounts',
      headers: { cookie, origin: APP_URL, 'content-type': 'application/json' },
      payload: JSON.stringify({ name: 'Checking', type: 'checking', currency: 'EUR', openingBalanceMinor: 1000, openingDate: '2026-11-01' }),
    });
    expect(response.statusCode).toBe(201);
    return (response.json() as { id: string }).id;
  }

  // An expense in the user's Groceries, from the suggested categories every new user has.
  async function addRecord(app: Built['app'], cookie: string, accountId: string) {
    const headers = { cookie, origin: APP_URL };
    const { categories } = (await app.inject({ method: 'GET', url: '/api/categories', headers })).json() as {
      categories: { id: string; name: string }[];
    };
    const categoryId = categories.find((category) => category.name === 'Groceries')?.id;
    const response = await app.inject({
      method: 'POST',
      url: '/api/records',
      headers: { ...headers, 'content-type': 'application/json' },
      payload: JSON.stringify({ kind: 'expense', date: '2026-11-24', accountId, amountMinor: 2340, categoryId }),
    });
    expect(response.statusCode).toBe(201);
  }

  it('refuses a request without a password with 400 PASSWORD_REQUIRED, even on a session made a moment ago', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);

    for (const body of [{}, { password: '' }, { callbackURL: '/' }]) {
      const response = await postJson(app, '/api/auth/delete-user', body, { cookie });
      expect(response.statusCode).toBe(400);
      expect(codeOf(response)).toBe('PASSWORD_REQUIRED');
    }

    expect(await userRows(db, EMAIL)).toMatchObject({ users: 1, sessions: 1, auth_accounts: 1 });
    expect(await statusOfMe(app, cookie)).toBe(200);
  });

  it('refuses a wrong password with 400 INVALID_PASSWORD, and the user stays', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);

    const response = await postJson(app, '/api/auth/delete-user', { password: 'not the password' }, { cookie });

    expect(response.statusCode).toBe(400);
    expect(codeOf(response)).toBe('INVALID_PASSWORD');
    expect(await userRows(db, EMAIL)).toMatchObject({ users: 1, sessions: 1, auth_accounts: 1 });
  });

  it('answers 401 without a session and 403 from another origin, and the user stays', async () => {
    const { app, db } = await buildTestApp();
    const cookie = await signUp(app);

    const signedOut = await postJson(app, '/api/auth/delete-user', { password: PASSWORD });
    const crossSite = await postJson(app, '/api/auth/delete-user', { password: PASSWORD }, { cookie, origin: 'https://evil.example' });

    expect(signedOut.statusCode).toBe(401);
    expect(crossSite.statusCode).toBe(403);
    expect(await userRows(db, EMAIL)).toMatchObject({ users: 1 });
  });

  it('deletes the user, the sessions, the sign-in, the money accounts, the categories and the records, and nobody else', async () => {
    const { app, db } = await buildTestApp();
    const sam = await signUp(app, EMAIL, 'Sam');
    const alex = await signUp(app, 'alex@example.com', 'Alex');
    await addRecord(app, sam, await addAccount(app, sam));
    await addRecord(app, alex, await addAccount(app, alex));
    const samsOtherDevice = await secondDevice(app);
    // Every new user starts with the 24 suggested categories.
    expect(await userRows(db, EMAIL)).toEqual({ users: 1, sessions: 2, auth_accounts: 1, accounts: 1, categories: 24, records: 1 });

    const response = await postJson(app, '/api/auth/delete-user', { password: PASSWORD }, { cookie: sam });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ success: true, message: 'User deleted' });
    // The cookie that clears the session.
    expect(sessionCookieLine(response)).toMatch(/Max-Age=0/i);
    expect(await statusOfMe(app, sam)).toBe(401);
    expect(await statusOfMe(app, samsOtherDevice)).toBe(401);
    expect(await userRows(db, EMAIL)).toEqual({ users: 0, sessions: 0, auth_accounts: 0, accounts: 0, categories: 0, records: 0 });
    expect(await userRows(db, 'alex@example.com')).toEqual({
      users: 1,
      sessions: 1,
      auth_accounts: 1,
      accounts: 1,
      categories: 24,
      records: 1,
    });
    expect(meResponseSchema.parse((await getMe(app, alex)).json()).email).toBe('alex@example.com');
    expect((await signIn(app)).statusCode).toBe(401);
  });

  it('is limited to 3 tries per 10 seconds, which the tests cannot exercise: rate limits need NODE_ENV=production', async () => {
    const { auth } = await buildTestApp();

    expect((await auth.$context).rateLimit.customRules?.['/delete-user']).toEqual({ window: 10, max: 3 });
  });
});

describe('what the logs hold when a password is wrong', () => {
  it.each([
    ['change-password', { currentPassword: 'typed-wrong-secret-77', newPassword: NEW_PASSWORD, revokeOtherSessions: true }, 'typed-wrong-secret-77'],
    ['delete-user', { password: 'typed-wrong-secret-77' }, 'typed-wrong-secret-77'],
  ])('%s keeps the typed password out of the pino lines and the console', async (path, body, typed) => {
    const output = captureOutput();
    const { app } = await buildTestApp({ LOG_LEVEL: 'debug' }, {}, output.fastifyOptions);
    const cookie = await signUp(app);

    const response = await postJson(app, `/api/auth/${path}`, body, { cookie });

    expect(response.statusCode).toBe(400);
    for (const text of [output.pino(), output.console()]) {
      expect(text).not.toContain(typed);
      expect(text).not.toContain(NEW_PASSWORD);
      expect(text).not.toContain(PASSWORD);
    }
    // Not empty because logging broke: the request is in the pino lines.
    expect(output.pino()).toContain(`/api/auth/${path}`);
  });
});
