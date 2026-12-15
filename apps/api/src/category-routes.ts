import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  categoriesResponseSchema,
  categorySchema,
  createCategoryInputSchema,
  updateCategoryInputSchema,
  type CategoriesResponse,
  type Category,
} from '@extracker/shared';
import {
  addDefaultCategories,
  createCategory,
  deleteCategory,
  listCategories,
  updateCategory,
} from './categories.ts';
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
