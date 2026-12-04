import type { FastifyInstance } from 'fastify';
import { meResponseSchema, updateMeInputSchema, type MeResponse } from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { httpError, parseBody } from './http-error.ts';
import { errorJsonSchema, toResponseSchema } from './response-schema.ts';
import { signedInUser } from './session.ts';
import { updateUserSettings } from './users.ts';

export interface MeRoutesOptions {
  db: DrizzleDb;
}

const meJsonSchema = toResponseSchema(meResponseSchema);

/**
 * The signed-in user. Nothing in the path names a user, so no request can reach another one's
 * settings, and nothing here answers 404. requireSession also checks the origin of the write.
 */
export async function meRoutes(app: FastifyInstance, { db }: MeRoutesOptions) {
  const preHandler = app.requireSession;

  app.get(
    '/api/me',
    { preHandler, schema: { response: { 200: meJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema } } },
    async (request): Promise<MeResponse> => {
      const user = signedInUser(request);
      return {
        id: user.id,
        name: user.name,
        email: user.email,
        baseCurrency: user.baseCurrency,
        locale: user.locale,
      };
    },
  );

  app.patch(
    '/api/me',
    {
      preHandler,
      schema: { response: { 200: meJsonSchema, 400: errorJsonSchema, 401: errorJsonSchema, 403: errorJsonSchema } },
    },
    async (request): Promise<MeResponse> => {
      const input = parseBody(updateMeInputSchema, request.body);
      // The answer comes from the updated row: `request.user` still holds the old values.
      const user = await updateUserSettings(db, signedInUser(request).id, input);
      // The user was deleted after requireSession read the session. Treat it as a missing session.
      if (!user) throw httpError(401, 'UNAUTHORIZED', 'Sign in to continue.');
      return user;
    },
  );
}
