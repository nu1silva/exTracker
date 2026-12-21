import { queryOptions } from '@tanstack/react-query';
import {
  budgetSchema,
  budgetsResponseSchema,
  type Budget,
  type BudgetsResponse,
  type CreateBudgetInput,
  type UpdateBudgetInput,
} from '@extracker/shared';
import { UnauthorizedError, fetchJson, sendJson } from './api.ts';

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
