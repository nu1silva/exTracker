import { err as serializeError } from 'pino-std-serializers';

// A failed Drizzle query. Its message, `params` and stack all hold the values the query was run
// with: account names and amounts, and on sign-up the email and the password hash.
interface QueryError extends Error {
  query: string;
  params: unknown[];
}

// Found by its shape, not with instanceof: pnpm can install drizzle-orm twice (Better Auth gets
// its own copy when the peers differ), and then the class is not the one we import.
function isQueryError(error: unknown): error is QueryError {
  return (
    error instanceof Error &&
    typeof (error as Partial<QueryError>).query === 'string' &&
    Array.isArray((error as Partial<QueryError>).params)
  );
}

// Bounded, so a cycle in `cause` cannot loop.
function causeHasQueryError(error: Error): boolean {
  let cause = error.cause;
  for (let depth = 0; cause instanceof Error && depth < 10; depth++) {
    if (isQueryError(cause)) return true;
    cause = cause.cause;
  }
  return false;
}

function withoutCause(error: Error): Error {
  const copy = Object.create(Object.getPrototypeOf(error), Object.getOwnPropertyDescriptors(error)) as Error;
  delete copy.cause;
  return copy;
}

/** What the `err` serializer returns, as Fastify's logger options expect it. */
export interface CleanedError {
  [key: string]: unknown;
  type: string;
  message: string;
  stack: string;
}

function cleanQueryError(error: QueryError): CleanedError {
  // The stack starts with the message, which holds the values. Keep only the frames after it.
  const header = `${error.name}: ${error.message}`;
  const frames = error.stack?.startsWith(header) ? error.stack.slice(header.length) : '';

  // Drizzle puts the Postgres error in `cause`. Its `detail` repeats the values
  // (`Key (name)=(ING checking) already exists.`), so only the fields without values are kept.
  const { code, message, table, constraint } = (error.cause ?? {}) as Record<string, unknown>;

  return {
    type: error.constructor.name,
    // The query has placeholders ($1, $2), not values.
    message: `Failed query: ${error.query}`,
    stack: `${error.name}: Failed query: ${error.query}${frames}`,
    cause: { code, message, table, constraint },
  };
}

/**
 * The `err` serializer of every logger. Errors that carry query values are logged without them;
 * others go through pino's usual error serializer, so the output looks the same as before.
 */
export function cleanError(error: Error): CleanedError {
  if (isQueryError(error)) return cleanQueryError(error);
  if (causeHasQueryError(error)) {
    // pino appends the message and stack of every cause to the error's own, values included.
    // Serialize the error without its cause and clean the cause on its own.
    return { ...serializeError(withoutCause(error)), cause: cleanError(error.cause as Error) };
  }
  // Not an error at all, such as `{ err: 'text' }`: pino's serializer returns it unchanged.
  return serializeError(error);
}

/**
 * Better Auth's `logger.log`: the same console output, with errors cleaned. Better Auth has
 * already checked the log level when it calls this.
 */
export function writeAuthLog(level: 'debug' | 'info' | 'warn' | 'error', message: string, ...args: unknown[]) {
  console[level](`[Better Auth] ${message}`, ...args.map((arg) => (arg instanceof Error ? cleanError(arg) : arg)));
}
