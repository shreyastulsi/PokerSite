import { PGlite } from '@electric-sql/pglite';
import type { Db, Queryable, QueryResult, SqlParam } from './types';

interface PGliteLike {
  query<T>(sql: string, params?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }>;
  exec(sql: string): Promise<unknown>;
}

function wrap(client: PGliteLike): Queryable {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: readonly SqlParam[] = []): Promise<QueryResult<T>> {
      const res = await client.query<T>(sql, [...params]);
      return { rows: res.rows, rowCount: Math.max(res.affectedRows ?? 0, res.rows.length) };
    },
    async exec(sql: string): Promise<void> {
      await client.exec(sql);
    },
  };
}

export class PgliteDb implements Db {
  readonly kind = 'pglite' as const;
  private readonly base: Queryable;

  private constructor(private readonly pg: PGlite) {
    this.base = wrap(pg);
  }

  /**
   * @param dataDir a directory path for a persistent database, or `undefined`
   *                / `'memory'` for a throwaway in-memory database.
   */
  static async open(dataDir?: string): Promise<PgliteDb> {
    const pg = dataDir === undefined || dataDir === 'memory' ? new PGlite() : new PGlite(dataDir);
    await pg.waitReady;
    // Timestamps are stored and compared in UTC everywhere.
    await pg.exec(`SET TIME ZONE 'UTC'`);
    return new PgliteDb(pg);
  }

  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<QueryResult<T>> {
    return this.base.query<T>(sql, params);
  }

  exec(sql: string): Promise<void> {
    return this.base.exec(sql);
  }

  async tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    // PGlite serialises transactions on its single connection, rolls back when
    // the callback throws, and re-throws the callback's error.
    const result = await this.pg.transaction(async (t) => fn(wrap(t)));
    return result as T;
  }

  /**
   * A copy of this database (schema and data) as an independent in-memory
   * instance. Lets a test suite migrate once and hand each test its own copy.
   */
  async clone(): Promise<PgliteDb> {
    const copy = (await this.pg.clone()) as PGlite;
    await copy.waitReady;
    await copy.exec(`SET TIME ZONE 'UTC'`);
    return new PgliteDb(copy);
  }

  async close(): Promise<void> {
    if (!this.pg.closed) await this.pg.close();
  }
}
