import pg from 'pg';
import type { Db, Queryable, QueryResult, SqlParam } from './types';

const INT8_OID = 20;

/** bigint -> number when safe, else bigint: the same convention PGlite uses. */
function parseInt8(value: string): number | bigint {
  const n = Number(value);
  return Number.isSafeInteger(n) ? n : BigInt(value);
}

interface PgQueryable {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[]; rowCount: number | null }>;
}

function wrap(client: PgQueryable): Queryable {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: readonly SqlParam[] = []): Promise<QueryResult<T>> {
      const res = await client.query(sql, [...params]);
      return { rows: res.rows as T[], rowCount: res.rowCount ?? res.rows.length };
    },
    async exec(sql: string): Promise<void> {
      // No parameters -> simple query protocol, which accepts several statements.
      await client.query(sql);
    },
  };
}

export interface PgDbOptions {
  connectionString: string;
  /** Maximum pool size. Default 10. */
  max?: number;
}

export class PgDb implements Db {
  readonly kind = 'pg' as const;
  private readonly base: Queryable;

  private constructor(private readonly pool: pg.Pool) {
    this.base = wrap(pool);
  }

  static async open(options: PgDbOptions): Promise<PgDb> {
    const types = {
      getTypeParser(oid: number, format?: string) {
        if (oid === INT8_OID && format !== 'binary') return parseInt8;
        return pg.types.getTypeParser(oid, format as 'text');
      },
    };
    const pool = new pg.Pool({
      connectionString: options.connectionString,
      max: options.max ?? 10,
      // Session time zone UTC, to match the PGlite backend.
      options: '-c TimeZone=UTC',
      types: types as unknown as pg.CustomTypesConfig,
    });
    // An idle client erroring must not crash the process; the next checkout reconnects.
    pool.on('error', () => undefined);
    const db = new PgDb(pool);
    await db.query('SELECT 1');
    return db;
  }

  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<QueryResult<T>> {
    return this.base.query<T>(sql, params);
  }

  exec(sql: string): Promise<void> {
    return this.base.exec(sql);
  }

  async tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      let result: T;
      try {
        result = await fn(wrap(client));
      } catch (err) {
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          // The connection is in an unknown state: discard it rather than reuse it.
          broken = rollbackErr instanceof Error ? rollbackErr : new Error(String(rollbackErr));
        }
        throw err;
      }
      try {
        await client.query('COMMIT');
      } catch (commitErr) {
        // A failed COMMIT (for example a deferred constraint) has already rolled back.
        try {
          await client.query('ROLLBACK');
        } catch (rollbackErr) {
          broken = rollbackErr instanceof Error ? rollbackErr : new Error(String(rollbackErr));
        }
        throw commitErr;
      }
      return result;
    } finally {
      client.release(broken);
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
