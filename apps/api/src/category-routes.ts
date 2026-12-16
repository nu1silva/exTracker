import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  categoriesResponseSchema,
  categorySchema,
  createCategoryInputSchema,
  mergeCategoryInputSchema,
  updateCategoryInputSchema,
  type CategoriesResponse,
  type Category,
} from '@extracker/shared';
import {
  addDefaultCategories,
  archiveCategory,
  createCategory,
  deleteCategory,
  listCategories,
  restoreCategory,
  updateCategory,
} from './categories.ts';
import { mergeCategory } from './category-merge.ts';
import type { DrizzleDb } from './db/client.ts';
import { httpError, parseBody } from './http-error.ts';
import { errorJsonSchema, toResponseSchema } from './response-schema.ts';
import { signedInUser } from './session.ts';

export interface CategoryRoutesOptions {
  db: DrizzleDb;
}

const categoryJsonSchema = toResponseSchema(categorySchema);
const categoriesJsonSchema = toResponseSchema(categoriesResponseSchema);

const notFound = () => httpError(404, 'NOT_FOUND', 'Category not found');

// Postgres answers a malformed uuid with an error, and so a 500. It cannot be a category anyway.
function categoryId(params: { id: string }) {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw notFound();
  return id.data;
}

/**
 * The categories of the signed-in user. requireSession also checks the origin of every write.
 * Another user's category, a missing one and a malformed id all answer 404, as for accounts.
 */
export async function categoryRoutes(app: FastifyInstance, { db }: CategoryRoutesOptions) {
  const preHandler = app.requireSession;

  app.get(
    '/api/categories',
    { preHandler, schema: { response: { 200: categoriesJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<CategoriesResponse> => ({
      categories: await listCategories(db, signedInUser(request).id),
    }),
  );

  app.post(
    '/api/categories',
    {
      preHandler,
      schema: {
        response: {
          201: categoryJsonSchema,
          400: errorJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          404: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request, reply): Promise<Category> => {
      const input = parseBody(createCategoryInputSchema, request.body);
      const category = await createCategory(db, signedInUser(request).id, input);
      if (!category) throw notFound();
      return reply.code(201).send(category);
    },
  );

  // Adds the suggested set. It takes no body, and does not refuse a person who has other
  // categories: it fails as a whole when one of the suggested top-level names is taken.
  app.post(
    '/api/categories/defaults',
    {
      preHandler,
      schema: {
        response: {
          201: categoriesJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request, reply): Promise<CategoriesResponse> => {
      const user = signedInUser(request);
      await addDefaultCategories(db, user.id);
      return reply.code(201).send({ categories: await listCategories(db, user.id) });
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/categories/:id',
    {
      preHandler,
      schema: {
        response: {
          200: categoryJsonSchema,
          400: errorJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          404: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request): Promise<Category> => {
      const id = categoryId(request.params);
      const input = parseBody(updateCategoryInputSchema, request.body);
      const category = await updateCategory(db, signedInUser(request).id, id, input);
      if (!category) throw notFound();
      return category;
    },
  );

  // Archiving and restoring take no body and have their own routes, as for accounts (D7). A second
  // click changes nothing.
  app.post<{ Params: { id: string } }>(
    '/api/categories/:id/archive',
    { preHandler, schema: { response: { 200: categoryJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema } } },
    async (request): Promise<Category> => {
      const category = await archiveCategory(db, signedInUser(request).id, categoryId(request.params));
      if (!category) throw notFound();
      return category;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/categories/:id/restore',
    { preHandler, schema: { response: { 200: categoryJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema } } },
    async (request): Promise<Category> => {
      const category = await restoreCategory(db, signedInUser(request).id, categoryId(request.params));
      if (!category) throw notFound();
      return category;
    },
  );

  // "Move records and delete" (D10): what a category with records offers in place of a plain delete,
  // which still answers 409 CATEGORY_HAS_RECORDS. 404 NOT_FOUND is the category being deleted, 404
  // CATEGORY_NOT_FOUND the one in the body.
  app.post<{ Params: { id: string } }>(
    '/api/categories/:id/merge',
    {
      preHandler,
      schema: {
        response: { 400: errorJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema, 409: errorJsonSchema },
      },
    },
    async (request, reply) => {
      const id = categoryId(request.params);
      const { intoId } = parseBody(mergeCategoryInputSchema, request.body);
      const merged = await mergeCategory(db, signedInUser(request).id, id, intoId);
      if (!merged) throw notFound();
      return reply.code(204).send();
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/categories/:id',
    {
      preHandler,
      schema: { response: { 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema, 409: errorJsonSchema } },
    },
    async (request, reply) => {
      const deleted = await deleteCategory(db, signedInUser(request).id, categoryId(request.params));
      if (!deleted) throw notFound();
      return reply.code(204).send();
    },
  );
}
