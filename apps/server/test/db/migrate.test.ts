import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MigrationError, listAppliedMigrations, loadMigrations, runMigrations, type Db } from '../../src/db';
import { emptyDb } from '../wallet/helpers';

describe('migration runner', () => {
  let db: Db;
  let dir: string;

  beforeEach(async () => {
    // PGlite in memory, or a fresh database on real Postgres when WALLET_TEST_DATABASE_URL is set.
    db = await emptyDb();
    dir = await mkdtemp(path.join(os.tmpdir(), 'poker-migrations-'));
  });

  afterEach(async () => {
    await db.close();
    await rm(dir, { recursive: true, force: true });
  });

  const write = (name: string, sql: string): Promise<void> => writeFile(path.join(dir, name), sql, 'utf8');

  it('applies numbered files in order, once each, and records them', async () => {
    await write('002_second.sql', 'ALTER TABLE t ADD COLUMN b integer; INSERT INTO t (a, b) VALUES (1, 2);');
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await write('010_tenth.sql', 'INSERT INTO t (a, b) VALUES (10, 10);');

    const first = await runMigrations(db, { dir });
    expect(first.applied).toEqual([
      { version: 1, name: 'first' },
      { version: 2, name: 'second' },
      { version: 10, name: 'tenth' },
    ]);
    expect(first.alreadyApplied).toBe(0);

    const recorded = await listAppliedMigrations(db);
    expect(recorded.map((m) => m.version)).toEqual([1, 2, 10]);
    expect(recorded.every((m) => m.checksum.length === 64 && m.appliedAt instanceof Date)).toBe(true);
    expect((await db.query('SELECT a, b FROM t ORDER BY a')).rows).toEqual([
      { a: 1, b: 2 },
      { a: 10, b: 10 },
    ]);
  });

  it('is re-runnable: a second run applies nothing and changes nothing', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer); INSERT INTO t VALUES (1);');
    await runMigrations(db, { dir });
    const second = await runMigrations(db, { dir });
    const third = await runMigrations(db, { dir });
    expect(second.applied).toEqual([]);
    expect(second.alreadyApplied).toBe(1);
    expect(third.applied).toEqual([]);
    expect((await db.query('SELECT a FROM t')).rows).toEqual([{ a: 1 }]);
    expect(await listAppliedMigrations(db)).toHaveLength(1);
  });

  it('applies only the new file when a later-numbered migration is added', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await runMigrations(db, { dir });
    await write('002_added_later.sql', 'CREATE TABLE u (b integer);');
    const result = await runMigrations(db, { dir });
    expect(result.applied).toEqual([{ version: 2, name: 'added_later' }]);
    expect(result.alreadyApplied).toBe(1);
  });

  it('rolls a failing migration back completely and does not record it', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await write('002_broken.sql', 'CREATE TABLE half_done (x integer); SELECT * FROM table_that_does_not_exist;');
    await expect(runMigrations(db, { dir })).rejects.toThrow();
    expect((await listAppliedMigrations(db)).map((m) => m.version)).toEqual([1]);
    const tables = await db.query(`SELECT 1 FROM information_schema.tables WHERE table_name = 'half_done'`);
    expect(tables.rows).toHaveLength(0);

    // Fixing the file and running again completes the job.
    await write('002_broken.sql', 'CREATE TABLE half_done (x integer);');
    const retry = await runMigrations(db, { dir });
    expect(retry.applied).toEqual([{ version: 2, name: 'broken' }]);
  });

  it('refuses to run when an applied migration was edited', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await runMigrations(db, { dir });
    await write('001_first.sql', 'CREATE TABLE t (a integer, sneaky integer);');
    await expect(runMigrations(db, { dir })).rejects.toThrow(MigrationError);
    await expect(runMigrations(db, { dir })).rejects.toThrow(/changed after it was applied/);
  });

  it('rejects two files with the same number and badly named files', async () => {
    await write('001_first.sql', 'SELECT 1;');
    await write('001_also_first.sql', 'SELECT 1;');
    await expect(loadMigrations(dir)).rejects.toThrow(/share number 1/);
    await rm(path.join(dir, '001_also_first.sql'));
    await write('2-bad-name.sql', 'SELECT 1;');
    await expect(loadMigrations(dir)).rejects.toThrow(/not named/);
  });

  it('ignores files that are not .sql', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await write('README.md', 'notes');
    expect((await loadMigrations(dir)).map((m) => m.fileName)).toEqual(['001_first.sql']);
  });

  it('stops on a lower-numbered file that appears after a higher one was applied, unless allowed', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await write('003_third.sql', 'CREATE TABLE v (c integer);');
    await runMigrations(db, { dir });
    await write('002_late.sql', 'CREATE TABLE u (b integer);');
    await expect(runMigrations(db, { dir })).rejects.toThrow(/lower number/);
    const forced = await runMigrations(db, { dir, allowOutOfOrder: true });
    expect(forced.applied).toEqual([{ version: 2, name: 'late' }]);
  });

  it('reports versions applied in the database that have no file', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer);');
    await write('002_second.sql', 'CREATE TABLE u (b integer);');
    await runMigrations(db, { dir });
    await rm(path.join(dir, '002_second.sql'));
    expect((await runMigrations(db, { dir })).unknownApplied).toEqual([2]);
  });

  it('several runners started at once apply each migration exactly once', async () => {
    await write('001_first.sql', 'CREATE TABLE t (a integer); INSERT INTO t VALUES (1);');
    await write('002_second.sql', 'INSERT INTO t VALUES (2);');
    await write('003_third.sql', 'INSERT INTO t VALUES (3);');
    const results = await Promise.all(Array.from({ length: 6 }, () => runMigrations(db, { dir })));
    const applied = results.flatMap((r) => r.applied.map((m) => m.version)).sort();
    expect(applied).toEqual([1, 2, 3]);
    for (const r of results) expect(r.applied.length + r.alreadyApplied).toBe(3);
    expect((await db.query('SELECT a FROM t ORDER BY a')).rows).toEqual([{ a: 1 }, { a: 2 }, { a: 3 }]);
    expect(await listAppliedMigrations(db)).toHaveLength(3);
  });

  it('applies the real migrations to an empty database, and again without change', async () => {
    const first = await runMigrations(db);
    expect(first.applied.map((m) => m.version)).toEqual(first.applied.map((m) => m.version).sort((a, b) => a - b));
    expect(first.applied.length).toBeGreaterThanOrEqual(4);
    expect(first.applied[0]).toEqual({ version: 1, name: 'ledger_core' });

    const again = await runMigrations(db);
    expect(again.applied).toEqual([]);
    expect(again.alreadyApplied).toBe(first.applied.length);

    // Ten system accounts are seeded exactly once.
    const accounts = await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM wallet_account WHERE owner_type = 'system'`);
    expect(Number(accounts.rows[0]?.n)).toBe(10);
  });
});
