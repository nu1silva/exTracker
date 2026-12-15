import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import type { FastifyServerOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, onTestFinished, vi } from 'vitest';
import { buildApp, type AppDependencies } from '../src/app.ts';
import { createAuth, drizzleAuthAdapter } from '../src/auth.ts';
import { addDefaultCategories } from '../src/categories.ts';
import { loadConfig, type Config } from '../src/config.ts';
import * as schema from '../src/db/schema.ts';

export const APP_URL = 'http://localhost:8080';
export const PASSWORD = 'correct horse battery';

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({
    DATABASE_URL: 'postgres://test@localhost/test',
    APP_URL,
    AUTH_SECRET: 'test-secret-that-is-long-enough-0123456789abcdef',
    // Silent hides the database errors that Better Auth catches itself. TEST_LOG_LEVEL=error shows them.
    LOG_LEVEL: process.env.TEST_LOG_LEVEL ?? 'silent',
    ...env,
  });
}

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));

function wrap(client: PGlite) {
  return { client, db: drizzle({ client, schema }) };
}

/**
 * PGlite (Postgres in WebAssembly, so no server) with every migration applied. Production runs
 * Postgres 17 and PGlite is 18, so keep to SQL that both accept. `options` is for a test that needs
 * PGlite to behave like node-postgres, such as returning bigint as text.
 */
export async function createTestDatabase(folder = migrationsFolder, options: PGliteOptions = {}) {
  const database = wrap(await PGlite.create(options));
  try {
    await migrate(database.db, { migrationsFolder: folder });
  } catch (error) {
    // A broken migration must not leave a started PGlite (about 0.6 GB) behind in every file.
    await database.client.close();
    throw error;
  }
  return database;
}

// Starting PGlite and migrating takes about a second, so each test file does it once, in a hook,
// and every test gets a copy. Every file that imports this module starts one, so import it only to
// build apps. It relies on Vitest loading modules again for every test file (isolate: true, the default).
let template: ReturnType<typeof createTestDatabase> | undefined;

function templateDatabase() {
  return (template ??= createTestDatabase());
}

// A hook gets 10 s by default, not the 5 s of a test. It takes 0.6 s alone and a few seconds when
// the machine is busy with other builds, and a small CI runner is slower, so allow 30 s: only a
// hang should fail here.
beforeAll(async () => {
  await templateDatabase();
}, 30_000);

afterAll(async () => {
  await template?.then(({ client }) => client.close(), () => {});
});

async function copyOfTemplate() {
  // clone() is typed as PGliteInterface, but it returns a PGlite, which drizzle needs.
  return wrap((await (await templateDatabase()).client.clone()) as PGlite);
}

/**
 * The real app with Better Auth on a PGlite database of its own, so no test needs a Postgres
 * server. `env` sets environment variables; `overrides` replaces dependencies, such as `checkDatabase`;
 * `fastifyOptions` is for what a test needs from Fastify, such as a pino stream to read the logs.
 */
export async function buildTestApp(
  env: Record<string, string> = {},
  overrides: Partial<AppDependencies> = {},
  fastifyOptions: FastifyServerOptions = {},
) {
  const config = testConfig({ AUTH_SIGNUP_ENABLED: 'true', ...env });
  const { client, db } = await copyOfTemplate();
  try {
    const auth = createAuth({
      database: drizzleAuthAdapter(db),
      config,
      // As in production: every new user starts with the suggested categories.
      onUserCreated: (userId) => addDefaultCategories(db, userId),
    });
    // As in server.ts, wait for Better Auth's start-up, so a bad option fails here.
    await auth.$context;
    const app = buildApp({ checkDatabase: async () => {}, auth, config, db, ...overrides }, fastifyOptions);
    app.addHook('onClose', () => client.close());
    // A test that forgot to close its app would leak a whole database. Closing an app twice is
    // harmless. This is the global hook, so it is for sequential tests and not for beforeAll.
    onTestFinished(() => app.close());
    return { app, auth, config, db };
  } catch (error) {
    // Without this, every test that fails to build its app would leave a database open, 80 to
    // 180 MB each, until the process ends.
    await client.close();
    throw error;
  }
}

type App = ReturnType<typeof buildApp>;

/** The Cookie header a browser would send back after this response. */
export function cookiesFrom(response: LightMyRequestResponse): string {
  return setCookies(response)
    .map((line) => line.split(';')[0])
    .join('; ');
}

export function setCookies(response: LightMyRequestResponse): string[] {
  const header = response.headers['set-cookie'];
  if (header === undefined) return [];
  return Array.isArray(header) ? header : [header];
}

/** The session cookie line from a response, if it set one. */
export function sessionCookieLine(response: LightMyRequestResponse): string | undefined {
  return setCookies(response).find((line) => line.startsWith('extracker.session_token='));
}

/** Sends a JSON POST the way better-auth/client does: same-origin, with a JSON body. */
export function postJson(app: App, url: string, body: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: 'POST',
    url,
    headers: { origin: APP_URL, 'content-type': 'application/json', ...headers },
    payload: JSON.stringify(body),
  });
}

export async function signUp(app: App, email = 'sam@example.com', name = 'Sam de Vries') {
  const response = await postJson(app, '/api/auth/sign-up/email', { name, email, password: PASSWORD });
  if (response.statusCode !== 200) throw new Error(`sign-up failed: ${response.statusCode} ${response.body}`);
  return cookiesFrom(response);
}

export function getMe(app: App, cookie?: string) {
  return app.inject({ method: 'GET', url: '/api/me', headers: cookie ? { cookie } : {} });
}

/** Every line pino wrote, and everything written to the console, as text. */
export function captureOutput() {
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
