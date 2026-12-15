import { queryOptions, type QueryClient } from '@tanstack/react-query';
import {
  moneyRecordSchema,
  recordsResponseSchema,
  type MoneyRecord,
  type RecordInput,
  type RecordsResponse,
} from '@extracker/shared';
import { ApiRequestError, UnauthorizedError, fetchJson, sendJson } from './api.ts';
import { accountsQueryKey } from './accounts.ts';

/** Every record query starts with this, so one invalidation reaches the lists and the single records. */
export const recordsQueryKey = ['records'] as const;

export function fetchRecords(
  range: { from: string; to: string },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<RecordsResponse> {
  const query = new URLSearchParams({ from: range.from, to: range.to });
  return fetchJson(`/api/records?${query}`, recordsResponseSchema, signal, fetchImpl);
}

export function fetchRecord(id: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<MoneyRecord> {
  return fetchJson(`/api/records/${encodeURIComponent(id)}`, moneyRecordSchema, signal, fetchImpl);
}

// A 401 is an answer, not a failure: never retry it. Retry other errors once, so a page that
// cannot load shows its Retry button soon.
const retryOnce = (failureCount: number, error: Error) => !(error instanceof UnauthorizedError) && failureCount < 1;

/** The records from `from` to `to`, both days included. At most a year, which the API refuses past. */
export function recordsQuery(range: { from: string; to: string }) {
  return queryOptions({
    queryKey: [...recordsQueryKey, range.from, range.to],
    queryFn: ({ signal }) => fetchRecords(range, signal),
    retry: retryOnce,
  });
}

/**
 * One record, for the drawer and for a link to a record outside the month on screen. A 404 is the
 * answer for a record that is gone or never was, so it is not asked again.
 */
export function recordQuery(id: string) {
  return queryOptions({
    queryKey: [...recordsQueryKey, 'one', id],
    queryFn: ({ signal }) => fetchRecord(id, signal),
    retry: (failureCount, error) =>
      !(error instanceof ApiRequestError && error.status === 404) && retryOnce(failureCount, error),
  });
}

export function createRecord(input: RecordInput, fetchImpl?: typeof fetch): Promise<MoneyRecord> {
  return sendJson('POST', '/api/records', input, moneyRecordSchema, fetchImpl);
}

/** The whole record, not a patch: an edit can change the kind, and then the category or the second account change too. */
export function replaceRecord(id: string, input: RecordInput, fetchImpl?: typeof fetch): Promise<MoneyRecord> {
  return sendJson('PUT', `/api/records/${encodeURIComponent(id)}`, input, moneyRecordSchema, fetchImpl);
}

/** No body and no `content-type`: the API refuses an empty body that is labelled JSON. */
export function deleteRecord(id: string, fetchImpl?: typeof fetch): Promise<void> {
  return sendJson('DELETE', `/api/records/${encodeURIComponent(id)}`, undefined, undefined, fetchImpl);
}

/**
 * After a record is added, changed or deleted: the lists, and the balances, which records move.
 * Waits for the lists on screen to load again, so the page shows the change when the drawer closes.
 */
export async function refreshAfterRecordChange(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: recordsQueryKey }),
    queryClient.invalidateQueries({ queryKey: accountsQueryKey }),
  ]);
}
