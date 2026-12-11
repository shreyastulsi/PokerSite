import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PgliteDb, dbConfigFromEnv, openDb, openMemoryDb, sqlState, type Db } from '../../src/db';
import { emptyDb, onPostgres } from '../wallet/helpers';

/**
 * The contract both backends must meet. PGlite is always tested; the `pg`
 * pool is tested as well when WALLET_TEST_DATABASE_URL points at a server.
 */
const backends: { name: string; open: () => Promise<Db> }[] = [{ name: 'PGlite', open: () => openMemoryDb() }];
if (onPostgres) backends.push({ name: 'pg pool', open: () => emptyDb() });

describe.each(backends)('Db contract ($name backend)', ({ name, open }) => {
  let db: Db;

  beforeAll(async () => {
    db = await open();
    await db.exec(`
      CREATE TABLE item (id integer PRIMARY KEY, qty bigint NOT NULL, at timestamptz, meta jsonb, tags text[] NOT NULL DEFAULT '{}');
      CREATE TABLE other (id integer PRIMARY KEY);
    `);
  });

  afterAll(async () => {
    await db.close();
  });

  it('reports its kind', () => {
    expect(db.kind).toBe(name === 'PGlite' ? 'pglite' : 'pg');
  });

  it('runs parameterised queries and reports rowCount', async () => {
    const inserted = await db.query('INSERT INTO item (id, qty, at, meta, tags) VALUES ($1, $2, $3, $4::jsonb, $5::text[])', [
      1,
      500,
      '2027-01-01T00:00:00.000Z',
      JSON.stringify({ a: 1 }),
      ['x', 'y'],
    ]);
    expect(inserted.rowCount).toBe(1);

    const selected = await db.query<{ id: number; qty: number; at: Date; meta: { a: number }; tags: string[] }>(
      'SELECT id, qty, at, meta, tags FROM item WHERE id = $1',
      [1],
    );
    expect(selected.rowCount).toBe(1);
    const row = selected.rows[0];
    expect(row?.qty).toBe(500);
    expect(typeof row?.qty).toBe('number');
    expect(row?.at).toBeInstanceOf(Date);
    expect(row?.at.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    expect(row?.meta).toEqual({ a: 1 });
    expect(row?.tags).toEqual(['x', 'y']);
  });

  it('returns sum(bigint) as a decimal string and big values as bigint', async () => {
    const res = await db.query<{ total: string; big: bigint }>('SELECT SUM(qty) AS total, 9007199254740993::bigint AS big FROM item');
    expect(res.rows[0]?.total).toBe('500');
    expect(res.rows[0]?.big).toBe(9007199254740993n);
  });

  it('commits a transaction when the callback resolves', async () => {
    const value = await db.tx(async (tx) => {
      await tx.query('INSERT INTO other (id) VALUES ($1)', [1]);
      await tx.query('INSERT INTO other (id) VALUES ($1)', [2]);
      return 'done';
    });
    expect(value).toBe('done');
    const res = await db.query('SELECT id FROM other ORDER BY id');
    expect(res.rows).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it('rolls back everything when the callback throws, and re-throws the same error', async () => {
    const boom = new Error('boom');
    await expect(
      db.tx(async (tx) => {
        await tx.query('INSERT INTO other (id) VALUES ($1)', [10]);
        throw boom;
      }),
    ).rejects.toBe(boom);
    const res = await db.query('SELECT id FROM other WHERE id = 10');
    expect(res.rows).toHaveLength(0);
  });

  it('rolls back when a statement fails, exposes the SQLSTATE, and stays usable', async () => {
    let caught: unknown;
    try {
      await db.tx(async (tx) => {
        await tx.query('INSERT INTO other (id) VALUES ($1)', [20]);
        await tx.query('INSERT INTO other (id) VALUES ($1)', [1]); // duplicate key
      });
    } catch (err) {
      caught = err;
    }
    expect(sqlState(caught)).toBe('23505');
    expect((await db.query('SELECT id FROM other WHERE id = 20')).rows).toHaveLength(0);
    expect((await db.query<{ one: number }>('SELECT 1 AS one')).rows[0]?.one).toBe(1);
  });

  it('a constraint that fails at COMMIT rejects the transaction, rolls it back, and leaves the database usable', async () => {
    await db.exec(`
      CREATE TABLE parent (id integer PRIMARY KEY);
      CREATE TABLE child (id integer PRIMARY KEY, parent_id integer NOT NULL REFERENCES parent(id) DEFERRABLE INITIALLY DEFERRED);
    `);
    let caught: unknown;
    try {
      await db.tx(async (tx) => {
        await tx.query('INSERT INTO other (id) VALUES ($1)', [30]);
        await tx.query('INSERT INTO child (id, parent_id) VALUES (1, 999)'); // checked only at COMMIT
      });
    } catch (err) {
      caught = err;
    }
    expect(sqlState(caught)).toBe('23503');
    expect((await db.query('SELECT id FROM other WHERE id = 30')).rows).toHaveLength(0);
    expect((await db.query('SELECT id FROM child')).rows).toHaveLength(0);
    // Every pooled connection is still clean: run more transactions than the pool is likely to hold.
    for (let i = 0; i < 25; i += 1) {
      expect(await db.tx(async (tx) => (await tx.query<{ v: number }>('SELECT $1::int AS v', [i])).rows[0]?.v)).toBe(i);
    }
  });

  it('timestamps are read and written in UTC', async () => {
    const res = await db.query<{ zone: string; at: Date }>(`SELECT current_setting('TimeZone') AS zone, '2027-06-01 12:00:00'::timestamptz AS at`);
    expect(res.rows[0]?.zone).toBe('UTC');
    expect(res.rows[0]?.at.toISOString()).toBe('2027-06-01T12:00:00.000Z');
    const inTx = await db.tx(async (tx) => (await tx.query<{ zone: string }>(`SELECT current_setting('TimeZone') AS zone`)).rows[0]?.zone);
    expect(inTx).toBe('UTC');
  });

  it('row locks make concurrent read-modify-write transactions safe', async () => {
    await db.exec('CREATE TABLE counter (id integer PRIMARY KEY, n integer NOT NULL); INSERT INTO counter VALUES (1, 0);');
    await Promise.all(
      Array.from({ length: 20 }, () =>
        db.tx(async (tx) => {
          const cur = await tx.query<{ n: number }>('SELECT n FROM counter WHERE id = 1 FOR UPDATE');
          await new Promise((resolve) => setTimeout(resolve, 1));
          await tx.query('UPDATE counter SET n = $1 WHERE id = 1', [(cur.rows[0]?.n ?? 0) + 1]);
        }),
      ),
    );
    expect((await db.query<{ n: number }>('SELECT n FROM counter WHERE id = 1')).rows[0]?.n).toBe(20);
  });

  it('exec runs several statements', async () => {
    await db.exec('CREATE TABLE a1 (id integer); CREATE TABLE a2 (id integer); INSERT INTO a1 VALUES (1), (2);');
    expect((await db.query('SELECT id FROM a1')).rowCount).toBe(2);
  });

  it.skipIf(name !== 'PGlite')('clone gives an independent copy (PGlite only)', async () => {
    const copy = await (db as PgliteDb).clone();
    await copy.query('INSERT INTO other (id) VALUES ($1)', [99]);
    expect((await copy.query('SELECT id FROM other WHERE id = 99')).rows).toHaveLength(1);
    expect((await db.query('SELECT id FROM other WHERE id = 99')).rows).toHaveLength(0);
    await copy.close();
  });
});

describe('openDb', () => {
  it('opens an in-memory PGlite database when no DATABASE_URL is given', async () => {
    const db: Db = await openDb({ pgliteDataDir: 'memory' });
    expect(db.kind).toBe('pglite');
    expect((await db.query<{ v: number }>('SELECT 41 + 1 AS v')).rows[0]?.v).toBe(42);
    await db.close();
  });

  it('reads its configuration from the environment', () => {
    expect(dbConfigFromEnv({ DATABASE_URL: 'postgres://u@h/db', PGLITE_DATA_DIR: '/tmp/x' })).toEqual({
      databaseUrl: 'postgres://u@h/db',
      pgliteDataDir: '/tmp/x',
    });
    expect(dbConfigFromEnv({ DATABASE_URL: '' })).toEqual({});
  });

  it('chooses the pg backend when a DATABASE_URL is set (no server here, so connecting fails)', async () => {
    await expect(openDb({ databaseUrl: 'postgres://nobody@127.0.0.1:1/none' })).rejects.toBeInstanceOf(Error);
  });
});
