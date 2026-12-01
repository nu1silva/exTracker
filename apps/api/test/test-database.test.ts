import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { buildTestApp, createTestDatabase, signUp } from './support.ts';

// What every later test relies on: real migrations, and a database of its own for each test.

const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8')) as {
  entries: unknown[];
};

async function userCount(db: Awaited<ReturnType<typeof buildTestApp>>['db']) {
  const { rows } = await db.execute<{ n: number }>(sql`select count(*)::int as n from users`);
  return rows[0]?.n;
}

describe('the test database', () => {
  it('has every migration applied', async () => {
    const { db } = await buildTestApp();

    const applied = await db.execute<{ n: number }>(sql`select count(*)::int as n from drizzle.__drizzle_migrations`);
    expect(applied.rows[0]?.n).toBe(journal.entries.length);

    // What the end-to-end check of phase 1.1 looks at in psql.
    const columns = await db.execute<{ column_name: string; data_type: string; is_nullable: string }>(sql`
      select column_name, data_type, is_nullable from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name in ('id', 'base_currency', 'locale')
      order by column_name`);
    expect(columns.rows).toEqual([
      { column_name: 'base_currency', data_type: 'text', is_nullable: 'NO' },
      { column_name: 'id', data_type: 'uuid', is_nullable: 'NO' },
      { column_name: 'locale', data_type: 'text', is_nullable: 'NO' },
    ]);
  });

  it('gives every test an empty database of its own', async () => {
    const first = await buildTestApp();
    await signUp(first.app);
    expect(await userCount(first.db)).toBe(1);

    // Built after the first one wrote a row, and still empty: the copies share nothing.
    const second = await buildTestApp();
    expect(await userCount(second.db)).toBe(0);
    await signUp(second.app);
    expect(await userCount(second.db)).toBe(1);
    expect(await userCount(first.db)).toBe(1);
  });

  it('closes the database with the app', async () => {
    const { app, db } = await buildTestApp();
    await app.close();

    await expect(db.execute(sql`select 1`)).rejects.toThrow();
  });

  it('closes the database it started when a migration fails', async () => {
    const create = vi.spyOn(PGlite, 'create');
    try {
      await expect(createTestDatabase('/no/such/migrations')).rejects.toThrow();
      const started = (await create.mock.results[0]?.value) as PGlite;
      expect(started.closed).toBe(true);
    } finally {
      create.mockRestore();
    }
  });

  it('closes its database when set-up fails, so a typo does not leak one per test', async () => {
    const close = vi.spyOn(PGlite.prototype, 'close');
    try {
      // buildApp throws when it has no config.
      await expect(buildTestApp({}, { config: undefined as never })).rejects.toThrow();
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });
});

describe('the PGlite dependency', () => {
  it('stays out of the production install', () => {
    const repo = new URL('../../../', import.meta.url);
    const lockfile = readFileSync(new URL('pnpm-lock.yaml', repo), 'utf8');

    // The lockfile must list PGlite at all, or this test is reading the wrong thing.
    expect(lockfile).toContain("'@electric-sql/pglite@");
    // As a peer of drizzle-orm, in any position, pnpm would install it in the API image. The
    // override in pnpm-workspace.yaml removes that peer link.
    expect(lockfile).not.toMatch(/\(@electric-sql\/pglite@/);

    // As a runtime dependency of any workspace project (apps/* and packages/*) it would be
    // installed there too. Only devDependencies are fine.
    const projects = ['apps', 'packages'].flatMap((dir) =>
      readdirSync(new URL(`${dir}/`, repo)).map((name) => `${dir}/${name}/package.json`),
    );
    const manifests = ['package.json', ...projects].filter((path) => existsSync(new URL(path, repo)));
    expect(manifests.length).toBeGreaterThan(3);
    for (const path of manifests) {
      const manifest = JSON.parse(readFileSync(new URL(path, repo), 'utf8')) as Record<
        string,
        Record<string, string> | undefined
      >;
      for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        expect(Object.keys(manifest[group] ?? {}), `${path} ${group}`).not.toContain('@electric-sql/pglite');
      }
    }
  });
});
