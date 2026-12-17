import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  budgetSchema,
  budgetsResponseSchema,
  createBudgetInputSchema,
  updateBudgetInputSchema,
  type Budget,
  type BudgetsResponse,
} from '@extracker/shared';
import { createBudget, deleteBudget, listBudgets, updateBudget } from './budgets.ts';
import type { DrizzleDb } from './db/client.ts';
import { httpError, parseBody } from './http-error.ts';
import { errorJsonSchema, toResponseSchema } from './response-schema.ts';
import { signedInUser } from './session.ts';

export interface BudgetRoutesOptions {
  db: DrizzleDb;
}

const budgetJsonSchema = toResponseSchema(budgetSchema);
const budgetsJsonSchema = toResponseSchema(budgetsResponseSchema);

const notFound = () => httpError(404, 'NOT_FOUND', 'Budget not found');

// Postgres answers a malformed uuid with an error, and so a 500. It cannot be a budget anyway.
function budgetId(params: { id: string }) {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw notFound();
  return id.data;
}

/**
 * The budgets of the signed-in user. requireSession also checks the origin of every write. Another
 * user's budget, a missing one and a malformed id all answer 404, as for accounts. A category in the
 * body that is missing or another user's answers `404 CATEGORY_NOT_FOUND`.
 */
export async function budgetRoutes(app: FastifyInstance, { db }: BudgetRoutesOptions) {
  const preHandler = app.requireSession;

  app.get(
    '/api/budgets',
    { preHandler, schema: { response: { 200: budgetsJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<BudgetsResponse> => ({ budgets: await listBudgets(db, signedInUser(request).id) }),
  );

  app.post(
    '/api/budgets',
    {
      preHandler,
      schema: {
        response: {
          201: budgetJsonSchema,
          400: errorJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          404: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request, reply): Promise<Budget> => {
      const input = parseBody(createBudgetInputSchema, request.body);
      return reply.code(201).send(await createBudget(db, signedInUser(request).id, input));
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/budgets/:id',
    {
      preHandler,
      schema: {
        response: {
          200: budgetJsonSchema,
          400: errorJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          404: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request): Promise<Budget> => {
      const id = budgetId(request.params);
      const input = parseBody(updateBudgetInputSchema, request.body);
      const budget = await updateBudget(db, signedInUser(request).id, id, input);
      if (!budget) throw notFound();
      return budget;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/budgets/:id',
    { preHandler, schema: { response: { 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema } } },
    async (request, reply) => {
      const deleted = await deleteBudget(db, signedInUser(request).id, budgetId(request.params));
      if (!deleted) throw notFound();
      return reply.code(204).send();
    },
  );
}
