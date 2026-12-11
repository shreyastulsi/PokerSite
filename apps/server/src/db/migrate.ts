import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './types';

/**
 * Migration runner.
 *
 * Applies `NNN_name.sql` files from a directory in ascending numeric order,
 * each exactly once and each in its own transaction, and records them in
 * `schema_migrations`. Safe to run on every start and from several processes
 * at once (a table lock serialises them).
 */

export interface MigrationFile {
  version: number;
  name: string;
  fileName: string;
  sql: string;
  /** sha256 of the file contents, hex. */
  checksum: string;
}

export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
  appliedAt: Date;
}

export interface MigrationResult {
  /** Migrations applied by this call, in order. */
  applied: { version: number; name: string }[];
  /** Migrations on disk that were already applied. */
  alreadyApplied: number;
  /** Versions recorded in the database that have no file on disk (for example newer code ran before). */
  unknownApplied: number[];
}

export interface MigrateOptions {
  /** Directory holding the `.sql` files. Default: `apps/server/migrations`. */
  dir?: string;
  /**
   * Allow applying a file whose number is lower than one already applied
   * (a late-merged branch). Default false: the runner stops and says so,
   * because the file was written against an older schema.
   */
  allowOutOfOrder?: boolean;
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

const FILE_PATTERN = /^(\d{3,})_([a-z0-9][a-z0-9_]*)\.sql$/;

/** `apps/server/migrations`, resolved from this file's location. */
export function defaultMigrationsDir(): string {
  return fileURLToPath(new URL('../../migrations', import.meta.url));
}

export async function loadMigrations(dir: string = defaultMigrationsDir()): Promise<MigrationFile[]> {
  const names = (await readdir(dir)).filter((n) => n.endsWith('.sql')).sort();
  const files: MigrationFile[] = [];
  const seen = new Map<number, string>();
  for (const fileName of names) {
    const match = FILE_PATTERN.exec(fileName);
    if (match === null) {
      throw new MigrationError(
        `migration file "${fileName}" is not named NNN_lower_snake_case.sql (for example 007_add_tables.sql)`,
      );
    }
    const version = Number(match[1]);
    const clash = seen.get(version);
    if (clash !== undefined) {
      throw new MigrationError(`two migration files share number ${version}: "${clash}" and "${fileName}"`);
    }
    seen.set(version, fileName);
    const sql = await readFile(path.join(dir, fileName), 'utf8');
    files.push({
      version,
      name: match[2] as string,
      fileName,
      sql,
      checksum: createHash('sha256').update(sql).digest('hex'),
    });
  }
  files.sort((a, b) => a.version - b.version);
  return files;
}

/** Arbitrary constant: the advisory lock that serialises creation of `schema_migrations`. */
const MIGRATIONS_ADVISORY_LOCK = 7_274_001;

async function ensureTable(db: Db): Promise<void> {
  await db.tx(async (tx) => {
    // Two processes starting at the same moment against an empty database would
    // otherwise race inside CREATE TABLE IF NOT EXISTS, and one would fail.
    await tx.query('SELECT pg_advisory_xact_lock($1)', [MIGRATIONS_ADVISORY_LOCK]);
    await tx.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    integer     PRIMARY KEY,
        name       text        NOT NULL,
        checksum   text        NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
  });
}

interface AppliedRow {
  version: number;
  name: string;
  checksum: string;
  applied_at: Date;
}

export async function listAppliedMigrations(db: Db): Promise<AppliedMigration[]> {
  await ensureTable(db);
  const res = await db.query<AppliedRow>(
    'SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version',
  );
  return res.rows.map((r) => ({ version: r.version, name: r.name, checksum: r.checksum, appliedAt: r.applied_at }));
}

export async function runMigrations(db: Db, options: MigrateOptions = {}): Promise<MigrationResult> {
  const files = await loadMigrations(options.dir);
  await ensureTable(db);

  const result: MigrationResult = { applied: [], alreadyApplied: 0, unknownApplied: [] };

  for (const file of files) {
    const outcome = await db.tx(async (tx) => {
      // Serialise concurrent runners; the second one re-reads after the first commits.
      await tx.exec('LOCK TABLE schema_migrations IN SHARE ROW EXCLUSIVE MODE');
      const existing = await tx.query<{ checksum: string }>(
        'SELECT checksum FROM schema_migrations WHERE version = $1',
        [file.version],
      );
      const row = existing.rows[0];
      if (row !== undefined) {
        if (row.checksum !== file.checksum) {
          throw new MigrationError(
            `migration ${file.fileName} was changed after it was applied. ` +
              'Never edit an applied migration; add a new, higher-numbered file instead.',
          );
        }
        return 'already' as const;
      }
      if (options.allowOutOfOrder !== true) {
        const newer = await tx.query<{ max: number | null }>('SELECT max(version) AS max FROM schema_migrations');
        const max = newer.rows[0]?.max ?? null;
        if (max !== null && max > file.version) {
          throw new MigrationError(
            `migration ${file.fileName} has a lower number than already-applied migration ${max}. ` +
              'Renumber it above the latest, or pass allowOutOfOrder after checking it is safe.',
          );
        }
      }
      await tx.exec(file.sql);
      await tx.query('INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)', [
        file.version,
        file.name,
        file.checksum,
      ]);
      return 'applied' as const;
    });
    if (outcome === 'applied') result.applied.push({ version: file.version, name: file.name });
    else result.alreadyApplied += 1;
  }

  const onDisk = new Set(files.map((f) => f.version));
  const applied = await db.query<{ version: number }>('SELECT version FROM schema_migrations ORDER BY version');
  result.unknownApplied = applied.rows.map((r) => r.version).filter((v) => !onDisk.has(v));
  return result;
}
