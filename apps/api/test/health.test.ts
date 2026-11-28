import { afterEach, describe, expect, it } from 'vitest';
import { healthResponseSchema } from '@extracker/shared';
import { buildTestApp } from './support.ts';

describe('GET /api/health', () => {
  let app: Awaited<ReturnType<typeof buildTestApp>>['app'] | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('returns 200 when the database answers', async () => {
    ({ app } = await buildTestApp({}, { checkDatabase: async () => {} }));
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(healthResponseSchema.parse(response.json())).toEqual({ status: 'ok', database: 'up' });
  });

  it('returns 503 when the database check fails', async () => {
    ({ app } = await buildTestApp(
      {},
      {
        checkDatabase: async () => {
          throw new Error('connection refused');
        },
      },
    ));
    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(503);
    expect(healthResponseSchema.parse(response.json())).toEqual({ status: 'error', database: 'down' });
  });
});
