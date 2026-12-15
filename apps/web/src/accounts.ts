import { queryOptions } from '@tanstack/react-query';
import {
  accountSchema,
  accountsResponseSchema,
  type Account,
  type AccountsResponse,
  type CreateAccountInput,
  type UpdateAccountInput,
} from '@extracker/shared';
import { UnauthorizedError, fetchJson, sendJson } from './api.ts';

export const accountsQueryKey = ['accounts'] as const;

export function fetchAccounts(signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<AccountsResponse> {
  return fetchJson('/api/accounts', accountsResponseSchema, signal, fetchImpl);
}

export const accountsQuery = queryOptions({
  queryKey: accountsQueryKey,
  queryFn: ({ signal }) => fetchAccounts(signal),
  // A 401 is an answer, not a failure: never retry it. Retry other errors once, so a page that
  // cannot load shows its Retry button soon.
  retry: (failureCount, error) => !(error instanceof UnauthorizedError) && failureCount < 1,
});

export function createAccount(input: CreateAccountInput, fetchImpl?: typeof fetch): Promise<Account> {
  return sendJson('POST', '/api/accounts', input, accountSchema, fetchImpl);
}

export function updateAccount(id: string, input: UpdateAccountInput, fetchImpl?: typeof fetch): Promise<Account> {
  return sendJson('PATCH', `/api/accounts/${encodeURIComponent(id)}`, input, accountSchema, fetchImpl);
}

/** Puts an account away; only at a zero balance (D2). No body, so no `content-type`. */
export function archiveAccount(id: string, fetchImpl?: typeof fetch): Promise<Account> {
  return sendJson('POST', `/api/accounts/${encodeURIComponent(id)}/archive`, undefined, accountSchema, fetchImpl);
}

/** Brings an archived account back. No body, so no `content-type`. */
export function restoreAccount(id: string, fetchImpl?: typeof fetch): Promise<Account> {
  return sendJson('POST', `/api/accounts/${encodeURIComponent(id)}/restore`, undefined, accountSchema, fetchImpl);
}

/** No body and no `content-type`: the API refuses an empty body that is labelled JSON. */
export function deleteAccount(id: string, fetchImpl?: typeof fetch): Promise<void> {
  return sendJson('DELETE', `/api/accounts/${encodeURIComponent(id)}`, undefined, undefined, fetchImpl);
}
