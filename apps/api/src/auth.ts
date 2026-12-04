import { APIError, betterAuth, type BetterAuthOptions } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware } from 'better-auth/api';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, deleteUserInputSchema } from '@extracker/shared';
import { addDefaultCategories } from './categories.ts';
import type { Config } from './config.ts';
import type { Database, DrizzleDb } from './db/client.ts';
import * as schema from './db/schema.ts';
import { writeAuthLog } from './log.ts';

export type AuthConfig = Pick<
  Config,
  'APP_URL' | 'AUTH_SECRET' | 'AUTH_SIGNUP_ENABLED' | 'DEFAULT_CURRENCY' | 'DEFAULT_LOCALE' | 'LOG_LEVEL'
>;

export interface CreateAuthOptions {
  /** The server, the reset command and the tests pass the Drizzle adapter, from drizzleAuthAdapter(). */
  database: BetterAuthOptions['database'];
  config: AuthConfig;
  /**
   * Runs once for every new user, after sign-up has committed: gives them the suggested categories.
   * The server and the tests pass one that writes with their own database. The CLI creates no users.
   */
  onUserCreated: (userId: string) => Promise<void>;
}

// Better Auth has its own logger with fewer levels than pino.
const betterAuthLogLevel = {
  fatal: 'error',
  error: 'error',
  warn: 'warn',
  info: 'info',
  debug: 'debug',
  trace: 'debug',
  silent: 'error',
} as const;

export function createAuth({ database, config, onUserCreated }: CreateAuthOptions) {
  return betterAuth({
    // Public origin of the web app, and so the only trusted origin.
    baseURL: config.APP_URL,
    // Better Auth's default, written out because the proxies pass /api through unchanged for it.
    basePath: '/api/auth',
    secret: config.AUTH_SECRET,
    database,
    emailAndPassword: {
      enabled: true,
      disableSignUp: !config.AUTH_SIGNUP_ENABLED,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      autoSignIn: true,
    },
    user: {
      // "user" is a reserved word in Postgres.
      modelName: 'users',
      additionalFields: {
        // input: false, so sign-up cannot set them. Every new user starts with the server's defaults,
        // and people change them with PATCH /api/me.
        baseCurrency: { type: 'string', required: true, input: false, defaultValue: config.DEFAULT_CURRENCY },
        locale: { type: 'string', required: true, input: false, defaultValue: config.DEFAULT_LOCALE },
      },
      // Deletes the sessions, the sign-in methods and the user in one transaction. The money
      // accounts go with them: accounts.user_id cascades (migration 0003).
      deleteUser: { enabled: true },
    },
    // PATCH /api/me replaces Better Auth's update-user, which checks nothing about the name and
    // would be a second way to change it. Switching the path off answers 404 and leaves
    // auth.api.updateUser alone.
    disabledPaths: ['/update-user'],
    // Better Auth allows 3 password tries per 10 s on /change-password and 100 on /delete-user.
    // Rate limits only run when NODE_ENV is production, so the tests cannot reach the 429.
    rateLimit: { customRules: { '/delete-user': { window: 10, max: 3 } } },
    hooks: {
      // Runs before every Better Auth endpoint, including the getSession behind every request, so
      // it does nothing unless the path is /delete-user. Without it, a session less than a day old
      // (freshAge) deletes the user with no password, and anyone at an unlocked device could erase
      // everything. If an upgrade changes ctx.path or ctx.body, the PASSWORD_REQUIRED test fails.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/delete-user') return;
        if (!deleteUserInputSchema.safeParse(ctx.body).success) {
          throw APIError.from('BAD_REQUEST', { code: 'PASSWORD_REQUIRED', message: 'Enter your password.' });
        }
      }),
    },
    databaseHooks: {
      user: {
        create: {
          // Runs after sign-up's transaction commits (Better Auth 1.7.28), so our own db sees the
          // user and PGlite's one connection is free. It must not throw: the user, the password and
          // the session are committed already, and a throw would answer sign-up with an error and no
          // cookie. If it fails, the person sees an empty list and can add the suggested categories.
          after: async (user, context) => {
            try {
              await onUserCreated(user.id);
            } catch (error) {
              // Through Better Auth's logger, so writeAuthLog cleans the error first.
              const message = 'Could not add the suggested categories';
              if (context) context.context.logger.error(message, error);
              else writeAuthLog('error', message, error);
            }
          },
        },
      },
    },
    session: { modelName: 'sessions' },
    // Better Auth's "account" is a sign-in method. The name "accounts" is kept for money accounts.
    account: { modelName: 'auth_accounts' },
    verification: { modelName: 'verifications' },
    advanced: {
      database: { generateId: 'uuid' },
      cookiePrefix: 'extracker',
      // nginx sets X-Real-IP to the connecting address. X-Forwarded-For can be forged by the client.
      ipAddress: { ipAddressHeaders: ['x-real-ip'] },
      // Better Auth turns its origin check off when it detects a test run. Keep it on, so the
      // tests check what production does.
      disableOriginCheck: false,
    },
    // Better Auth prints errors from the database as they are, query values included, and the
    // user row's failure at level error. writeAuthLog cleans them first.
    logger: { level: betterAuthLogLevel[config.LOG_LEVEL], disabled: config.LOG_LEVEL === 'silent', log: writeAuthLog },
    // Without this, an error that is not an API error (the password row or the session row could
    // not be written) is printed raw by better-call's router, whatever the log level, and answered
    // as `500 null`. With it, the error reaches auth-routes.ts, which logs it cleaned and answers
    // { code, message }. API errors (wrong password, closed sign-up) still become responses.
    onAPIError: { throw: true },
    // Off by default. Written out so nobody has to check.
    telemetry: { enabled: false },
  });
}

/**
 * The Drizzle adapter with the options production uses, so the tests and production share the
 * adapter settings. The tests give it a PGlite database, which differs from production Postgres.
 */
export function drizzleAuthAdapter(db: DrizzleDb) {
  // With transactions, sign-up writes the user and their password together or not at all.
  return drizzleAdapter(db, { provider: 'pg', schema, transaction: true });
}

/** Better Auth on Postgres, for the server and the reset command. */
export function createDatabaseAuth(database: Database, config: AuthConfig) {
  return createAuth({
    database: drizzleAuthAdapter(database.db),
    config,
    onUserCreated: (userId) => addDefaultCategories(database.db, userId),
  });
}

export type Auth = ReturnType<typeof createAuth>;
export type AuthSession = Auth['$Infer']['Session'];
