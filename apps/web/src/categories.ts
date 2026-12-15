import { queryOptions } from '@tanstack/react-query';
import {
  categoriesResponseSchema,
  categorySchema,
  type Category,
  type CategoriesResponse,
  type CreateCategoryInput,
  type MergeCategoryInput,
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

/** Takes the category, and its subcategories with it, out of the record form (D9). No body. */
export function archiveCategory(id: string, fetchImpl?: typeof fetch): Promise<Category> {
  return sendJson('POST', `/api/categories/${encodeURIComponent(id)}/archive`, undefined, categorySchema, fetchImpl);
}

export function restoreCategory(id: string, fetchImpl?: typeof fetch): Promise<Category> {
  return sendJson('POST', `/api/categories/${encodeURIComponent(id)}/restore`, undefined, categorySchema, fetchImpl);
}

/**
 * Moves the records of the category and of its subcategories to `intoId`, then deletes them, in
 * one transaction (D10). The records list and the categories both change.
 */
export function mergeCategory(id: string, intoId: string, fetchImpl?: typeof fetch): Promise<void> {
  const input: MergeCategoryInput = { intoId };
  return sendJson('POST', `/api/categories/${encodeURIComponent(id)}/merge`, input, undefined, fetchImpl);
}
