import { inspect } from 'node:util';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiErrorSchema } from '@extracker/shared';
import { cleanError } from '../src/log.ts';
import { PASSWORD, buildTestApp, postJson } from './support.ts';

// Logs must not hold what people typed: names and amounts, and on sign-up the email and the
// password hash. Each test also checks that the raw error does hold the value, so a test that
// stopped looking at the right place would fail instead of passing on empty output.

const SECRET = 'secret-name-9f3a';
const EMAIL = 'sam@example.com';
// What Better Auth stores for a password: a 16-byte salt and a 64-byte key, both in hex.
const HASH_SHAPE = /[0-9a-f]{32}:[0-9a-f]{64,}/;

afterEach(() => {
  vi.restoreAllMocks();
});

type Built = Awaited<ReturnType<typeof buildTestApp>>;

/** A real failed query: the second insert breaks a unique constraint. */
async function queryError(db: Built['db']): Promise<Error> {
  await db.execute(sql`create table notes (name text unique)`);
  await db.execute(sql`insert into notes (name) values (${SECRET})`);
  try {
    await db.execute(sql`insert into notes (name) values (${SECRET})`);
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected the second insert to fail');
}

/** Every line pino wrote, and everything written to the console, as text. */
function captureOutput() {
  const lines: string[] = [];
  const stream = {
    write: (line: string) => {
      lines.push(line);
    },
  };
  const calls: unknown[][] = [];
  for (const level of ['log', 'debug', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      calls.push(args);
    });
  }
  return {
    // `level` is pino's, and independent of Better Auth's LOG_LEVEL.
    fastifyOptions: { logger: { level: 'info', stream } },
    pino: () => lines.join(''),
    console: () => inspect(calls, { depth: null, maxStringLength: null }),
  };
}

describe('cleanError', () => {
  it('drops the values of a failed query and keeps what finds the problem', async () => {
    const { db } = await buildTestApp();
    const raw = await queryError(db);
    // The control: without cleaning, the value is in the message, the parameters and the detail.
    expect(raw.message).toContain(SECRET);
    expect(inspect(raw.cause, { depth: null })).toContain(SECRET);

    const cleaned = cleanError(raw);

    expect(JSON.stringify(cleaned)).not.toContain(SECRET);
    expect(inspect(cleaned, { depth: null })).not.toContain(SECRET);
    expect(cleaned.stack).not.toContain(SECRET);
    expect(cleaned).toMatchObject({
      type: 'DrizzleQueryError',
      // The query has placeholders, not values.
      message: 'Failed query: insert into notes (name) values ($1)',
      cause: { code: '23505', table: 'notes', constraint: 'notes_name_key' },
    });
    expect(Object.keys(cleaned)).not.toContain('params');
    expect(JSON.stringify(cleaned)).not.toContain('detail');
    // The frames stay, so the log still says where it failed.
    expect(cleaned.stack).toMatch(/\n\s+at /);
  });

  it('cleans a failed query that another error wraps', async () => {
    const { db } = await buildTestApp();
    const wrapper = new Error('could not save the note', { cause: await queryError(db) });
    // pino's own serializer would append the cause's message to this one.
    expect(wrapper.cause).toBeInstanceOf(Error);

    const cleaned = cleanError(wrapper);

    expect(inspect(cleaned, { depth: null })).not.toContain(SECRET);
    expect(cleaned).toMatchObject({
      message: 'could not save the note',
      cause: { cause: { code: '23505', constraint: 'notes_name_key' } },
    });
  });

  it('leaves other errors as pino serializes them', () => {
    const cleaned = cleanError(Object.assign(new RangeError('out of range'), { code: 'E_RANGE' }));

    expect(cleaned).toMatchObject({ type: 'RangeError', message: 'out of range', code: 'E_RANGE' });
    expect(cleaned.stack).toMatch(/^RangeError: out of range\n\s+at /);
    // Not an error at all: returned as it is, as pino does.
    expect(cleanError('plain text' as never)).toBe('plain text');
  });
});

describe('the logger of the app', () => {
  it('cleans the error a failing route logs, and still answers with { code, message }', async () => {
    const output = captureOutput();
    const { app, db } = await buildTestApp({}, {}, output.fastifyOptions);
    const raw = await queryError(db);
    app.get('/api/fails', async () => {
      throw raw;
    });

    const response = await app.inject({ method: 'GET', url: '/api/fails' });

    expect(response.statusCode).toBe(500);
    expect(apiErrorSchema.parse(response.json()).code).toBe('INTERNAL_SERVER_ERROR');
    expect(output.pino()).toContain('23505');
    expect(output.pino()).toContain('notes_name_key');
    expect(output.pino()).not.toContain(SECRET);
  });

  it('cleans an error logged directly', async () => {
    const output = captureOutput();
    const { app, db } = await buildTestApp({}, {}, output.fastifyOptions);

    app.log.error({ err: await queryError(db) }, 'save failed');

    expect(output.pino()).toContain('save failed');
    expect(output.pino()).toContain('23505');
    expect(output.pino()).not.toContain(SECRET);
  });
});

describe('sign-up when the database refuses a row', () => {
  // The password row fails after the user row was written. Better Auth does not catch that one.
  // When the user row fails it does, and answers 422 itself.
  const cases = [
    { table: 'auth_accounts', status: 500, code: 'INTERNAL_SERVER_ERROR' },
    { table: 'users', status: 422, code: 'FAILED_TO_CREATE_USER' },
  ];

  for (const { table, status, code } of cases) {
    for (const level of ['silent', 'error']) {
      it(`keeps the email and password hash out of every log when ${table} fails, at Better Auth's level ${level}`, async () => {
        const output = captureOutput();
        const { app, auth, db } = await buildTestApp({ LOG_LEVEL: level }, {}, output.fastifyOptions);
        await db.execute(sql.raw(`alter table ${table} add constraint reject_every_row check (false)`));
        // The hash is random, so take it from where Better Auth makes it.
        const hash = vi.spyOn((await auth.$context).password, 'hash');

        const response = await postJson(app, '/api/auth/sign-up/email', { name: 'Sam', email: EMAIL, password: PASSWORD });

        expect(response.statusCode).toBe(status);
        expect(apiErrorSchema.parse(response.json()).code).toBe(code);
        const hashes = await Promise.all(hash.mock.results.map((result) => result.value as Promise<string>));
        if (table === 'auth_accounts') expect(hashes).toHaveLength(1);

        for (const text of [output.pino(), output.console()]) {
          expect(text).not.toContain(EMAIL);
          expect(text).not.toMatch(HASH_SHAPE);
          for (const value of hashes) expect(text).not.toContain(value);
        }
        // Not empty because logging broke: the failure is logged, with its code.
        if (table === 'auth_accounts') {
          expect(output.pino()).toContain('23514');
          expect(output.pino()).toContain('reject_every_row');
        }
        if (table === 'users' && level === 'error') expect(output.console()).toContain('23514');
        // Silent means silent: better-call's own `# SERVER_ERROR` print must not come back either.
        if (level === 'silent') expect(output.console()).toBe(inspect([], { depth: null }));
      });
    }
  }
});
