import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PgDb } from './pg';
import { PgliteDb } from './pglite';
import type { Db } from './types';

export interface DbConfig {
  /** A Postgres connection string. When set, the `pg` pool backend is used. */
  databaseUrl?: string;
  /**
   * Used only when `databaseUrl` is not set. A directory for a persistent
   * embedded database, or `'memory'` for a throwaway one.
   * Default: `apps/server/data/pglite` (git-ignored).
   */
  pgliteDataDir?: string;
  /** Pool size for the `pg` backend. Default 10. */
  poolMax?: number;
}

/** `apps/server/data/pglite`, resolved from this file's location. */
export function defaultPgliteDataDir(): string {
  return fileURLToPath(new URL('../../data/pglite', import.meta.url));
}

/** Read `DATABASE_URL` and `PGLITE_DATA_DIR` from the environment. */
export function dbConfigFromEnv(env: Record<string, string | undefined> = process.env): DbConfig {
  const config: DbConfig = {};
  if (env.DATABASE_URL !== undefined && env.DATABASE_URL !== '') config.databaseUrl = env.DATABASE_URL;
  if (env.PGLITE_DATA_DIR !== undefined && env.PGLITE_DATA_DIR !== '') config.pgliteDataDir = env.PGLITE_DATA_DIR;
  return config;
}

/**
 * Open the database: `pg` when `databaseUrl` is set, otherwise PGlite.
 * Does not run migrations; call `runMigrations(db)` next.
 */
export async function openDb(config: DbConfig = dbConfigFromEnv()): Promise<Db> {
  if (config.databaseUrl !== undefined && config.databaseUrl !== '') {
    const options = { connectionString: config.databaseUrl, ...(config.poolMax !== undefined ? { max: config.poolMax } : {}) };
    return PgDb.open(options);
  }
  const dataDir = config.pgliteDataDir ?? defaultPgliteDataDir();
  if (dataDir === 'memory') return PgliteDb.open();
  await mkdir(path.dirname(dataDir), { recursive: true });
  return PgliteDb.open(dataDir);
}

/** A fresh in-memory database. For tests. */
export function openMemoryDb(): Promise<PgliteDb> {
  return PgliteDb.open();
}
