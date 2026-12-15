import { apiErrorSchema, type ApiError } from '@extracker/shared';

/** The API answered 401: nobody is signed in, or the session has ended. */
export class UnauthorizedError extends Error {
  override name = 'UnauthorizedError';
  constructor() {
    super('Not signed in');
  }
}

/** The API answered with another error status. */
export class ApiRequestError extends Error {
  override name = 'ApiRequestError';
  readonly status: number;
  readonly body: ApiError | undefined;

  constructor(status: number, body: ApiError | undefined) {
    super(body?.message ?? `The API answered HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

interface Schema<T> {
  parse(data: unknown): T;
}

/** A 401 means the session ended. Any other error status carries `{ code, message }`. */
async function throwForStatus(response: Response): Promise<void> {
  if (response.status === 401) throw new UnauthorizedError();
  if (!response.ok) {
    const body = apiErrorSchema.safeParse(await response.json().catch(() => undefined));
    throw new ApiRequestError(response.status, body.success ? body.data : undefined);
  }
}

/** GETs an API path and parses the body with a shared schema. A 401 throws UnauthorizedError. */
export async function fetchJson<T>(
  path: string,
  schema: Schema<T>,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const response = await fetchImpl(path, { headers: { accept: 'application/json' }, signal: signal ?? null });
  await throwForStatus(response);
  return schema.parse(await response.json());
}

/**
 * Sends a POST, PUT, PATCH or DELETE and parses the answer with a shared schema, or with no schema
 * when the answer has no body (a 204). `content-type` is sent only when there is a body: the API
 * refuses an empty body labelled JSON. Same-origin writes carry `Origin` on their own, which is
 * what the API's origin check reads. A 401 throws UnauthorizedError.
 */
export function sendJson<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  schema: Schema<T>,
  fetchImpl?: typeof fetch,
): Promise<T>;
export function sendJson(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  schema: undefined,
  fetchImpl?: typeof fetch,
): Promise<void>;
export async function sendJson<T>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  schema: Schema<T> | undefined,
  fetchImpl: typeof fetch = fetch,
): Promise<T | void> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetchImpl(path, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  await throwForStatus(response);
  if (schema) return schema.parse(await response.json());
}
