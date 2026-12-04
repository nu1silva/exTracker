import type { z } from 'zod';

/** An error the handler in app.ts turns into `{ code, message }` with this status. */
export function httpError(statusCode: number, code: string, message: string) {
  return Object.assign(new Error(message), { statusCode, code });
}

/**
 * Parses a request body with a shared Zod schema, so the API accepts what the schema accepts
 * (Fastify's own JSON Schema validation would drop refinements). The message names the first
 * field that failed, for example `name: Use at most 100 characters`.
 */
export function parseBody<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  const field = issue?.path.map(String).join('.');
  const message = issue?.message ?? 'Invalid input';
  throw httpError(400, 'INVALID_INPUT', field ? `${field}: ${message}` : message);
}
