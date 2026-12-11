/**
 * Database abstraction shared by every server module.
 *
 * Two implementations exist: PGlite (embedded Postgres, used in tests and
 * local development) and `pg` (a connection pool, used when DATABASE_URL is
 * set). Both speak the same SQL dialect, so module code is written once
 * against the `Db` / `Queryable` interfaces below.
 */

/** A value that may be bound to a `$n` placeholder. */
export type SqlParam =
  | string
  | number
  | bigint
  | boolean
  | null
  | Date
  | readonly string[]
  | readonly number[];

export interface QueryResult<T> {
  rows: T[];
  /** Rows returned by a SELECT / RETURNING, or rows affected by a write. */
  rowCount: number;
}

/** Something that can run SQL: the database itself, or an open transaction. */
export interface Queryable {
  /**
   * Run one parameterised statement.
   *
   * Result conventions (identical on both backends):
   * - `bigint` columns arrive as a JS `number` when they are a safe integer,
   *   otherwise as a JS `bigint`;
   * - `numeric` (including `sum(bigint)`) arrives as a `string`;
   * - `timestamptz` arrives as a `Date`; `jsonb` arrives parsed.
   */
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<QueryResult<T>>;
  /** Run one or more statements with no parameters and no result (DDL, migrations). */
  exec(sql: string): Promise<void>;
}

export type DbKind = 'pglite' | 'pg';

export interface Db extends Queryable {
  readonly kind: DbKind;
  /**
   * Run `fn` inside one database transaction. Commits when `fn` resolves and
   * rolls back when it throws (the original error is re-thrown).
   *
   * Inside `fn`, use only the transaction-scoped client that is passed in.
   * Calling the outer `db` from inside `fn` deadlocks on PGlite (one
   * connection) and escapes the transaction on `pg`. Transactions do not nest.
   */
  tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** Postgres SQLSTATE of an error thrown by either backend, if it has one. */
export function sqlState(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    return typeof code === 'string' ? code : undefined;
  }
  return undefined;
}
