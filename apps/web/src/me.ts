import { queryOptions } from '@tanstack/react-query';
import { meResponseSchema, type MeResponse, type UpdateMeInput } from '@extracker/shared';
import { UnauthorizedError, fetchJson, sendJson } from './api.ts';

export const meQueryKey = ['me'] as const;

/** Asks the API who is signed in. Throws UnauthorizedError when nobody is. */
export function fetchMe(signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<MeResponse> {
  return fetchJson('/api/me', meResponseSchema, signal, fetchImpl);
}

/** Changes the name, base currency or locale. The answer is the whole user, for the `me` cache. */
export function updateMe(input: UpdateMeInput, fetchImpl?: typeof fetch): Promise<MeResponse> {
  return sendJson('PATCH', '/api/me', input, meResponseSchema, fetchImpl);
}

export const meQuery = queryOptions({
  queryKey: meQueryKey,
  queryFn: ({ signal }) => fetchMe(signal),
  // A 401 is an answer, not a failure: never retry it. Retry other errors once.
  retry: (failureCount, error) => !(error instanceof UnauthorizedError) && failureCount < 1,
});
