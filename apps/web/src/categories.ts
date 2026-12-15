import { queryOptions } from '@tanstack/react-query';
import {
  categoriesResponseSchema,
  categorySchema,
  type Category,
  type CategoriesResponse,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@extracker/shared';
import { UnauthorizedError, fetchJson, sendJson } from './api.ts';

export const categoriesQueryKey = ['categories'] as const;

export function fetchCategories(signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<CategoriesResponse> {
  return fetchJson('/api/categories', categoriesResponseSchema, signal, fetchImpl);
}

export const categoriesQuery = queryOptions({
  queryKey: categoriesQueryKey,
  queryFn: ({ signal }) => fetchCategories(signal),
  // A 401 is an answer, not a failure: never retry it. Retry other errors once, so a page that
  // cannot load shows its Retry button soon.
  retry: (failureCount, error) => !(error instanceof UnauthorizedError) && failureCount < 1,
});

export function createCategory(input: CreateCategoryInput, fetchImpl?: typeof fetch): Promise<Category> {
  return sendJson('POST', '/api/categories', input, categorySchema, fetchImpl);
}

export function updateCategory(id: string, input: UpdateCategoryInput, fetchImpl?: typeof fetch): Promise<Category> {
  return sendJson('PATCH', `/api/categories/${encodeURIComponent(id)}`, input, categorySchema, fetchImpl);
}

/** No body and no `content-type`: the API refuses an empty body that is labelled JSON. */
export function deleteCategory(id: string, fetchImpl?: typeof fetch): Promise<void> {
  return sendJson('DELETE', `/api/categories/${encodeURIComponent(id)}`, undefined, undefined, fetchImpl);
}

/** Adds the suggested set, and answers with the whole list. It takes no body, so sends no `content-type`. */
export function addDefaultCategories(fetchImpl?: typeof fetch): Promise<CategoriesResponse> {
  return sendJson('POST', '/api/categories/defaults', undefined, categoriesResponseSchema, fetchImpl);
}
