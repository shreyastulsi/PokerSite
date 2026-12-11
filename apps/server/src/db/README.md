# Database layer

One small interface over Postgres, with two backends that run the same SQL:

- **PGlite** (embedded Postgres): tests (in memory) and local development (a data directory).
- **`pg`** (a connection pool): used whenever `DATABASE_URL` is set.

Import from `src/db` (the `index.ts`).

## Opening a database

```ts
import { openDb, runMigrations } from '../db';

const db = await openDb();     // reads DATABASE_URL and PGLITE_DATA_DIR
await runMigrations(db);       // openDb does not migrate
// ...
await db.close();
```

```ts
function openDb(config?: DbConfig): Promise<Db>;          // default: dbConfigFromEnv()
function openMemoryDb(): Promise<PgliteDb>;               // fresh in-memory database, for tests
function dbConfigFromEnv(env?: Record<string, string | undefined>): DbConfig;
function defaultPgliteDataDir(): string;                  // apps/server/data/pglite

interface DbConfig {
  databaseUrl?: string;      // set -> pg pool
  pgliteDataDir?: string;    // used only without databaseUrl; a directory, or 'memory'. Default apps/server/data/pglite
  poolMax?: number;          // pg pool size, default 10
}
```

| Environment variable | Effect |
|---|---|
| `DATABASE_URL` | A Postgres connection string. Selects the `pg` backend. |
| `PGLITE_DATA_DIR` | Directory for the embedded database, or `memory`. Ignored when `DATABASE_URL` is set. |

`PgliteDb.open(dataDir?)` and `PgDb.open({ connectionString, max? })` are exported for callers that need a specific backend. `PgliteDb` also has `clone()`, which returns an independent in-memory copy (tests use it to damage a copy without touching the original).

## The interface

```ts
type SqlParam = string | number | bigint | boolean | null | Date | readonly string[] | readonly number[];

interface QueryResult<T> { rows: T[]; rowCount: number }

interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;    // one or more statements, no parameters, no result
}

interface Db extends Queryable {
  readonly kind: 'pglite' | 'pg';
  tx<T>(fn: (tx: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

function sqlState(err: unknown): string | undefined;   // the Postgres SQLSTATE of an error from either backend
```

Rules:

- Placeholders are `$1`, `$2`, ... on both backends.
- `tx(fn)` commits when `fn` resolves and rolls back when it throws; the original error is re-thrown. A failure at COMMIT (a deferred constraint) also rejects and rolls back.
- **Inside `fn`, use only the `tx` argument.** Calling the outer `db` from inside deadlocks on PGlite (it has one connection) and runs outside the transaction on `pg`. Transactions do not nest.
- PGlite runs one transaction at a time; `pg` runs them in parallel. Code that must be safe under concurrency has to take row locks (`SELECT ... FOR UPDATE`) and should be tested on real Postgres as well (see below).
- Both backends run with the session time zone set to UTC.

Result conventions, identical on both backends:

| Column type | JavaScript value |
|---|---|
| `bigint` | `number` when it is a safe integer, otherwise `bigint` |
| `numeric`, including `sum(bigint)` | `string` |
| `integer`, `boolean`, `text`, `uuid` | `number`, `boolean`, `string`, `string` |
| `timestamptz` | `Date` |
| `jsonb` | parsed value |

## Migrations

```ts
function runMigrations(db: Db, options?: MigrateOptions): Promise<MigrationResult>;
function loadMigrations(dir?: string): Promise<MigrationFile[]>;
function listAppliedMigrations(db: Db): Promise<AppliedMigration[]>;
function defaultMigrationsDir(): string;     // apps/server/migrations

interface MigrateOptions  { dir?: string; allowOutOfOrder?: boolean }
interface MigrationResult {
  applied: { version: number; name: string }[];   // applied by this call, in order
  alreadyApplied: number;                         // files on disk that were already applied
  unknownApplied: number[];                       // versions in the database with no file on disk
}
```

`runMigrations` applies the `.sql` files in `apps/server/migrations` in ascending number order, each once and each in its own transaction, and records them in `schema_migrations (version, name, checksum, applied_at)`. It is safe to call on every start and from several processes at once.

Rules for migration files:

- Name: `NNN_lower_snake_case.sql`, at least three digits, for example `007_add_tables.sql`. Any other `.sql` name in the directory is an error, as are two files with the same number.
- Do not write `BEGIN` or `COMMIT` in a file: the runner wraps each file in one transaction, so a failing file leaves nothing behind.
- **Never edit a file after it has been applied anywhere.** The runner stores a checksum and throws `MigrationError` when a recorded file has changed. Add a new, higher-numbered file instead.
- A new file must have a higher number than everything already applied. A lower one throws `MigrationError` unless `allowOutOfOrder: true` is passed after checking by hand that it is safe.
- The SQL must run on Postgres 16 and on PGlite. Extensions are not assumed.
- Numbering: `001` to `004` are the wallet's (see `src/wallet/README.md`). Other areas use higher numbers (`100` and up).

## Tests

From `apps/server`:

```
npx vitest run test/db
```

`test/db/db.test.ts` runs the `Db` contract against PGlite, and against the `pg` backend as well when `WALLET_TEST_DATABASE_URL` holds a Postgres connection string whose role may create databases (each test file creates and drops its own database). `test/db/migrate.test.ts` covers the runner: applies once, re-runnable, concurrent runners, edited files, out-of-order files, bad names.
