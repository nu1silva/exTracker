import { queryOptions } from '@tanstack/react-query';
import {
  budgetSchema,
  budgetsResponseSchema,
  spendingResponseSchema,
  type Budget,
  type BudgetsResponse,
  type CreateBudgetInput,
  type SpendingResponse,
  type UpdateBudgetInput,
} from '@extracker/shared';
import { UnauthorizedError, fetchJson, sendJson } from './api.ts';
import { recordsQueryKey } from './records.ts';

export const budgetsQueryKey = ['budgets'] as const;

// A 401 is an answer, not a failure: never retry it. Retry other errors once, so a page that
// cannot load shows its Retry button soon.
const retryOnce = (failureCount: number, error: Error) => !(error instanceof UnauthorizedError) && failureCount < 1;

export function fetchBudgets(signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<BudgetsResponse> {
  return fetchJson('/api/budgets', budgetsResponseSchema, signal, fetchImpl);
}

export const budgetsQuery = queryOptions({
  queryKey: budgetsQueryKey,
  queryFn: ({ signal }) => fetchBudgets(signal),
  retry: retryOnce,
});

/** The months from `from` to `to`, both included, as `2026-06`. At most a year, which the API refuses past. */
export function fetchSpending(
  range: { from: string; to: string },
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<SpendingResponse> {
  const query = new URLSearchParams({ from: range.from, to: range.to });
  return fetchJson(`/api/spending?${query}`, spendingResponseSchema, signal, fetchImpl);
}

/**
 * Spending by month, category and currency. Its key is under `['records']` (D8), so every change to
 * a record, which already invalidates that key, reloads it with no more code.
 */
export function spendingQuery(range: { from: string; to: string }) {
  return queryOptions({
    queryKey: [...recordsQueryKey, 'spending', range.from, range.to],
    queryFn: ({ signal }) => fetchSpending(range, signal),
    retry: retryOnce,
  });
}

export function createBudget(input: CreateBudgetInput, fetchImpl?: typeof fetch): Promise<Budget> {
  return sendJson('POST', '/api/budgets', input, budgetSchema, fetchImpl);
}

export function updateBudget(id: string, input: UpdateBudgetInput, fetchImpl?: typeof fetch): Promise<Budget> {
  return sendJson('PATCH', `/api/budgets/${encodeURIComponent(id)}`, input, budgetSchema, fetchImpl);
}

/** No body and no `content-type`: the API refuses an empty body that is labelled JSON. */
export function deleteBudget(id: string, fetchImpl?: typeof fetch): Promise<void> {
  return sendJson('DELETE', `/api/budgets/${encodeURIComponent(id)}`, undefined, undefined, fetchImpl);
}
