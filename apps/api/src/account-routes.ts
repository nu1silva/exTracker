import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  accountSchema,
  accountsResponseSchema,
  balancesQuerySchema,
  balancesResponseSchema,
  createAccountInputSchema,
  updateAccountInputSchema,
  type Account,
  type AccountsResponse,
  type BalancesResponse,
} from '@extracker/shared';
import {
  archiveAccount,
  balancesAt,
  createAccount,
  deleteAccount,
  listAccounts,
  restoreAccount,
  totalsByCurrency,
  updateAccount,
} from './accounts.ts';
import type { DrizzleDb } from './db/client.ts';
import { httpError, parseBody } from './http-error.ts';
import { errorJsonSchema, toResponseSchema } from './response-schema.ts';
import { signedInUser } from './session.ts';

export interface AccountRoutesOptions {
  db: DrizzleDb;
}

const accountJsonSchema = toResponseSchema(accountSchema);
const accountsJsonSchema = toResponseSchema(accountsResponseSchema);
const balancesJsonSchema = toResponseSchema(balancesResponseSchema);

const notFound = () => httpError(404, 'NOT_FOUND', 'Account not found');

// Postgres answers a malformed uuid with an error, and so a 500. It cannot be an account anyway.
function accountId(params: { id: string }) {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw notFound();
  return id.data;
}

/**
 * The accounts of the signed-in user. requireSession also checks the origin of every write.
 * Another user's account, a missing one and a malformed id all answer 404 (D13).
 */
export async function accountRoutes(app: FastifyInstance, { db }: AccountRoutesOptions) {
  const preHandler = app.requireSession;

  app.get(
    '/api/accounts',
    { preHandler, schema: { response: { 200: accountsJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<AccountsResponse> => {
      const user = signedInUser(request);
      const list = await listAccounts(db, user.id);
      return { accounts: list, totals: totalsByCurrency(list, user.baseCurrency) };
    },
  );

  // What Analytics draws its balance line from (phase 1.8's D6). It sums records, but each account's
  // sums are in accounts.ts with the balance they share an expression with.
  app.get(
    '/api/balances',
    { preHandler, schema: { response: { 200: balancesJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<BalancesResponse> => {
      const { at } = parseBody(balancesQuerySchema, request.query);
      return { balances: await balancesAt(db, signedInUser(request).id, at) };
    },
  );

  app.post(
    '/api/accounts',
    {
      preHandler,
      schema: { response: { 201: accountJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 409: errorJsonSchema } },
    },
    async (request, reply): Promise<Account> => {
      const input = parseBody(createAccountInputSchema, request.body);
      const account = await createAccount(db, signedInUser(request).id, input);
      return reply.code(201).send(account);
    },
  );

  app.patch<{ Params: { id: string } }>(
    '/api/accounts/:id',
    {
      preHandler,
      schema: {
        response: {
          200: accountJsonSchema,
          400: errorJsonSchema,
          401: errorJsonSchema,
          403: errorJsonSchema,
          404: errorJsonSchema,
          409: errorJsonSchema,
        },
      },
    },
    async (request): Promise<Account> => {
      const id = accountId(request.params);
      const input = parseBody(updateAccountInputSchema, request.body);
      const account = await updateAccount(db, signedInUser(request).id, id, input);
      if (!account) throw notFound();
      return account;
    },
  );

  // Archiving and restoring take no body and have their own routes (D7): archiving has its own rule,
  // a zero balance, and the edit form's body stays as it is. A second click changes nothing.
  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/archive',
    {
      preHandler,
      schema: { response: { 200: accountJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema, 409: errorJsonSchema } },
    },
    async (request): Promise<Account> => {
      const account = await archiveAccount(db, signedInUser(request).id, accountId(request.params));
      if (!account) throw notFound();
      return account;
    },
  );

  app.post<{ Params: { id: string } }>(
    '/api/accounts/:id/restore',
    { preHandler, schema: { response: { 200: accountJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema } } },
    async (request): Promise<Account> => {
      const account = await restoreAccount(db, signedInUser(request).id, accountId(request.params));
      if (!account) throw notFound();
      return account;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/accounts/:id',
    {
      preHandler,
      schema: { response: { 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema, 409: errorJsonSchema } },
    },
    async (request, reply) => {
      const deleted = await deleteAccount(db, signedInUser(request).id, accountId(request.params));
      if (!deleted) throw notFound();
      return reply.code(204).send();
    },
  );
}
