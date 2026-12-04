import { z } from 'zod';
import { apiErrorSchema } from '@extracker/shared';

// The shared Zod schemas also define how Fastify serializes each response.
export function toResponseSchema(schema: z.ZodType) {
  const { $schema: _draft, ...jsonSchema } = z.toJSONSchema(schema, { target: 'draft-7' });
  return jsonSchema;
}

/** For the error statuses of a route: 400, 401, 403, 404 and 409 all have the { code, message } shape. */
export const errorJsonSchema = toResponseSchema(apiErrorSchema);
