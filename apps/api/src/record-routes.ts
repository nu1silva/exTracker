import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  categoryTotalsQuerySchema,
  categoryTotalsResponseSchema,
  dailyTotalsQuerySchema,
  dailyTotalsResponseSchema,
  moneyRecordSchema,
  recordInputSchema,
  recordsQuerySchema,
  recordsResponseSchema,
  type CategoryTotalsResponse,
  type DailyTotalsResponse,
  type MoneyRecord,
  type RecordsResponse,
} from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { httpError, parseBody } from './http-error.ts';
import { categoryTotals, createRecord, dailyTotals, deleteRecord, getRecord, listRecords, replaceRecord } from './records.ts';
import { errorJsonSchema, toResponseSchema } from './response-schema.ts';
import { signedInUser } from './session.ts';

export interface RecordRoutesOptions {
  db: DrizzleDb;
}

const recordJsonSchema = toResponseSchema(moneyRecordSchema);
const recordsJsonSchema = toResponseSchema(recordsResponseSchema);
const categoryTotalsJsonSchema = toResponseSchema(categoryTotalsResponseSchema);
const dailyTotalsJsonSchema = toResponseSchema(dailyTotalsResponseSchema);

const notFound = () => httpError(404, 'NOT_FOUND', 'Record not found');

// Postgres answers a malformed uuid with an error, and so a 500. It cannot be a record anyway.
function recordId(params: { id: string }) {
  const id = z.uuid().safeParse(params.id);
  if (!id.success) throw notFound();
  return id.data;
}

// A write can answer these. 404 is a record, an account or a category that is not the user's.
const writeErrors = {
  400: errorJsonSchema,
  401: errorJsonSchema,
  403: errorJsonSchema,
  404: errorJsonSchema,
  409: errorJsonSchema,
};

/**
 * The records of the signed-in user. requireSession also checks the origin of every write. Another
 * user's record, a missing one and a malformed id all answer 404, as for accounts.
 */
export async function recordRoutes(app: FastifyInstance, { db }: RecordRoutesOptions) {
  const preHandler = app.requireSession;

  app.get(
    '/api/records',
    { preHandler, schema: { response: { 200: recordsJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<RecordsResponse> => {
      const query = parseBody(recordsQuerySchema, request.query);
      return { records: await listRecords(db, signedInUser(request).id, query) };
    },
  );

  // What the Budgets tab compares with its limits, and what Analytics charts (phase 1.8's D5). It
  // sums records, so it is here.
  app.get(
    '/api/category-totals',
    { preHandler, schema: { response: { 200: categoryTotalsJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<CategoryTotalsResponse> => {
      const query = parseBody(categoryTotalsQuerySchema, request.query);
      return { categoryTotals: await categoryTotals(db, signedInUser(request).id, query) };
    },
  );

  // What the dashboard's balance line and its running totals are drawn from (phase 1.9's D5). It
  // sums records, so it is here.
  app.get(
    '/api/daily-totals',
    { preHandler, schema: { response: { 200: dailyTotalsJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema } } },
    async (request): Promise<DailyTotalsResponse> => {
      const query = parseBody(dailyTotalsQuerySchema, request.query);
      return { dailyTotals: await dailyTotals(db, signedInUser(request).id, query) };
    },
  );

  app.get<{ Params: { id: string } }>(
    '/api/records/:id',
    { preHandler, schema: { response: { 200: recordJsonSchema, 401: errorJsonSchema, 404: errorJsonSchema } } },
    async (request): Promise<MoneyRecord> => {
      const record = await getRecord(db, signedInUser(request).id, recordId(request.params));
      if (!record) throw notFound();
      return record;
    },
  );

  app.post(
    '/api/records',
    { preHandler, schema: { response: { 201: recordJsonSchema, ...writeErrors } } },
    async (request, reply): Promise<MoneyRecord> => {
      const input = parseBody(recordInputSchema, request.body);
      const record = await createRecord(db, signedInUser(request).id, input);
      return reply.code(201).send(record);
    },
  );

  // PUT, not PATCH: a change of kind changes which of the other fields it has, so the form always
  // sends the whole record, and create and replace take one shape.
  app.put<{ Params: { id: string } }>(
    '/api/records/:id',
    { preHandler, schema: { response: { 200: recordJsonSchema, ...writeErrors } } },
    async (request): Promise<MoneyRecord> => {
      const id = recordId(request.params);
      const input = parseBody(recordInputSchema, request.body);
      const record = await replaceRecord(db, signedInUser(request).id, id, input);
      if (!record) throw notFound();
      return record;
    },
  );

  app.delete<{ Params: { id: string } }>(
    '/api/records/:id',
    {
      preHandler,
      // 409: the record is on an archived account (D5).
      schema: { response: { 401: errorJsonSchema, 403: errorJsonSchema, 404: errorJsonSchema, 409: errorJsonSchema } },
    },
    async (request, reply) => {
      const deleted = await deleteRecord(db, signedInUser(request).id, recordId(request.params));
      if (!deleted) throw notFound();
      return reply.code(204).send();
    },
  );
}
