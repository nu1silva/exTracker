import { queryOptions } from '@tanstack/react-query';
import { categoryTotalsResponseSchema, type CategoryTotalsResponse } from '@extracker/shared';
import { UnauthorizedError, fetchJson } from './api.ts';
import { recordsQueryKey } from './records.ts';

// The sums the Budgets tab, Analytics and the dashboard read. Fetching stays here, so the pages and
// cards only combine queries and their views only draw.

// A 401 is an answer, not a failure: never retry it. Retry other errors once, so a page that
// cannot load shows its Retry button soon.
const retryOnce = (failureCount: number, error: Error) => !(error instanceof UnauthorizedError) && failureCount < 1;

/** The dates from `from` to `to`, both included, as `2026-06-01`. At most a year, which the API refuses past. */
export function fetchCategoryTotals(
  range: { from: string; to: string },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<CategoryTotalsResponse> {
  const query = new URLSearchParams({ from: range.from, to: range.to });
  return fetchJson(`/api/category-totals?${query}`, categoryTotalsResponseSchema, signal, fetchImpl);
}

/**
 * What each category took or brought in, by month and account. Its key is under `['records']`
 * (phase 1.7's D8), so every change to a record, which already invalidates that key, reloads it with
 * no more code.
 */
export function categoryTotalsQuery(range: { from: string; to: string }) {
  return queryOptions({
    queryKey: [...recordsQueryKey, 'category-totals', range.from, range.to],
    queryFn: ({ signal }) => fetchCategoryTotals(range, signal),
    retry: retryOnce,
  });
}
