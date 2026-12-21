import { queryOptions } from '@tanstack/react-query';
import {
  balancesResponseSchema,
  categoryTotalsResponseSchema,
  dailyTotalsResponseSchema,
  type BalancesResponse,
  type CategoryTotalsResponse,
  type DailyTotalsResponse,
} from '@extracker/shared';
import { accountsQueryKey } from './accounts.ts';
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

/** The dates from `from` to `to`, both included. At most 62 days apart, which the API refuses past. */
export function fetchDailyTotals(
  range: { from: string; to: string },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<DailyTotalsResponse> {
  const query = new URLSearchParams({ from: range.from, to: range.to });
  return fetchJson(`/api/daily-totals?${query}`, dailyTotalsResponseSchema, signal, fetchImpl);
}

/**
 * Income and spending by day and account, for the dashboard (phase 1.9). Its key is under
 * `['records']`, as the category totals' is, so every change to a record reloads it.
 */
export function dailyTotalsQuery(range: { from: string; to: string }) {
  return queryOptions({
    queryKey: [...recordsQueryKey, 'daily-totals', range.from, range.to],
    queryFn: ({ signal }) => fetchDailyTotals(range, signal),
    retry: retryOnce,
  });
}

/** What each account held at the end of each of these dates, as `2026-10-31`. At most 32, which the API refuses past. */
export function fetchBalances(dates: string[], signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<BalancesResponse> {
  const query = new URLSearchParams({ at: dates.join(',') });
  return fetchJson(`/api/balances?${query}`, balancesResponseSchema, signal, fetchImpl);
}

/**
 * Balances at the end of some dates. Its key is under `['accounts']`: a record and an account both
 * move a balance, and both already invalidate that key (`refreshAfterRecordChange`, the account
 * form), so it reloads with no more code.
 */
export function balancesQuery(dates: string[]) {
  return queryOptions({
    queryKey: [...accountsQueryKey, 'balances', ...dates],
    queryFn: ({ signal }) => fetchBalances(dates, signal),
    retry: retryOnce,
  });
}
