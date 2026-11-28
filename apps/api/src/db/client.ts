import pg from 'pg';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import * as schema from './schema.ts';

/** Any Drizzle Postgres database with our schema: node-postgres in production, PGlite in the tests. */
export type DrizzleDb = PgDatabase<PgQueryResultHKT, typeof schema>;

export function createDatabase(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 3_000 });
  const db = drizzle({ client: pool, schema });

  return {
    db,
    pool,
    /** Resolves when Postgres answers a trivial query; rejects otherwise. */
    async check(): Promise<void> {
      await db.execute(sql`select 1`);
    },
    close: () => pool.end(),
  };
}

export type Database = ReturnType<typeof createDatabase>;
