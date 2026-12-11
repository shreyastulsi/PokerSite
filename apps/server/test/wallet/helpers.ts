import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { PgDb, PgliteDb, openMemoryDb, runMigrations, type Db, type Queryable, type SqlParam } from '../../src/db';
import {
  ALLOW_ALL_GATE_FOR_TESTS,
  ManualClock,
  MockPaymentAdapter,
  createWalletService,
  type Actor,
  type DeepPartial,
  type EligibilityGate,
  type PaymentAdapter,
  type WalletConfig,
  type WalletService,
} from '../../src/wallet';

export const uid = (): string => randomUUID();

/** A new admin actor (each call is a different admin). */
export const admin = (): Extract<Actor, { type: 'admin' }> => ({ type: 'admin', id: uid() });

/**
 * The suites run on in-memory PGlite by default. Set WALLET_TEST_DATABASE_URL
 * to a Postgres connection string (a role that may CREATE DATABASE) to run the
 * same suites against a real server: each test file then gets its own
 * database, dropped when the file finishes. See src/wallet/README.md.
 */
const POSTGRES_URL = process.env.WALLET_TEST_DATABASE_URL ?? '';
export const onPostgres = POSTGRES_URL !== '';

async function withAdminClient(run: (client: pg.Client) => Promise<void>): Promise<void> {
  const client = new pg.Client({ connectionString: POSTGRES_URL });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

async function freshPostgresDb(migrate: boolean): Promise<Db> {
  const name = `wallet_test_${randomUUID().replaceAll('-', '')}`;
  await withAdminClient(async (client) => {
    await client.query(`CREATE DATABASE ${name}`);
  });
  const url = new URL(POSTGRES_URL);
  url.pathname = `/${name}`;
  const inner = await PgDb.open({ connectionString: url.toString(), max: 20 });
  if (migrate) await runMigrations(inner);
  return {
    kind: inner.kind,
    query: <T = Record<string, unknown>>(sql: string, params?: readonly SqlParam[]) => inner.query<T>(sql, params),
    exec: (sql: string) => inner.exec(sql),
    tx: <T>(fn: (tx: Queryable) => Promise<T>) => inner.tx(fn),
    close: async () => {
      await inner.close();
      await withAdminClient(async (client) => {
        await client.query(`DROP DATABASE IF EXISTS ${name}`);
      });
    },
  };
}

/** A fresh, empty database on the backend under test. */
export function emptyDb(): Promise<Db> {
  return onPostgres ? freshPostgresDb(false) : openMemoryDb();
}

/** A fresh, migrated database on the backend under test. */
export async function migratedDb(): Promise<Db> {
  if (onPostgres) return freshPostgresDb(true);
  const db = await openMemoryDb();
  await runMigrations(db);
  return db;
}

/**
 * An independent copy of a database (schema and data). PGlite only: the tests
 * that damage a copy on purpose are skipped on Postgres (`it.skipIf(onPostgres)`).
 */
export function copyOf(db: Db): Promise<Db> {
  if (!(db instanceof PgliteDb)) throw new Error('copyOf is only available on the PGlite backend');
  return db.clone();
}

export interface Harness {
  db: Db;
  clock: ManualClock;
  wallet: WalletService;
  /** The first (or only) mock processor. */
  mock: MockPaymentAdapter;
  adapters: PaymentAdapter[];
}

export interface HarnessOptions {
  config?: DeepPartial<WalletConfig>;
  adapters?: PaymentAdapter[];
  gate?: EligibilityGate;
  clock?: ManualClock;
}

/** A wallet with real money ON, a mock processor and an allow-all gate. */
export function realMoneyWallet(db: Db, options: HarnessOptions = {}): Harness {
  const clock = options.clock ?? new ManualClock('2027-03-01T12:00:00.000Z');
  const mock = new MockPaymentAdapter({ name: `mock-${uid().slice(0, 8)}` });
  const adapters = options.adapters ?? [mock];
  const wallet = createWalletService({
    db,
    clock,
    adapters,
    gate: options.gate ?? ALLOW_ALL_GATE_FOR_TESTS,
    config: {
      realMoneyEnabled: true,
      allowMockAdapters: true,
      ...options.config,
    } as DeepPartial<WalletConfig>,
  });
  const first = adapters[0];
  return { db, clock, wallet, mock: first instanceof MockPaymentAdapter ? first : mock, adapters };
}

/** A wallet with the default configuration: real money OFF, play money only. */
export function playMoneyWallet(db: Db, options: HarnessOptions = {}): Harness {
  const clock = options.clock ?? new ManualClock('2027-03-01T12:00:00.000Z');
  const mock = new MockPaymentAdapter({ name: `mock-${uid().slice(0, 8)}` });
  const adapters = options.adapters ?? [];
  const wallet = createWalletService({ db, clock, adapters, ...(options.config ? { config: options.config } : {}) });
  return { db, clock, wallet, mock, adapters };
}

/** Deposit USD by card through the harness's processor. Returns the deposit id. */
export async function fundUsd(h: Harness, userId: string, amountCents: number, rail: 'card' | 'pay_by_bank' | 'apple_pay' = 'card', methodRef = 'tok_card_1'): Promise<string> {
  const { deposit, quote } = await h.wallet.startDeposit({ userId, amountCents, rail, methodRef, idempotencyKey: `dep-${uid()}` });
  const result = await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
  if (result.deposit.status !== 'credited' && result.deposit.status !== 'credited_held') {
    throw new Error(`test funding failed: deposit is ${result.deposit.status}`);
  }
  return deposit.id;
}

/** Grant play money (one faucet grant of the given size). */
export async function fundPlay(h: Harness, userId: string, amountCents: number): Promise<void> {
  await h.wallet.grantPlayMoney({ userId, amountCents, idempotencyKey: `grant-${uid()}` });
}

/** The invariants that must hold after every operation. */
export async function expectBooksBalanced(h: Harness): Promise<void> {
  const report = await h.wallet.reconcile();
  if (!report.ok) throw new Error(`books do not balance: ${JSON.stringify(report.discrepancies)}`);
  if (report.sumByCurrency.USD !== 0 || report.sumByCurrency.PLAY !== 0) {
    throw new Error(`accounts do not sum to zero: ${JSON.stringify(report.sumByCurrency)}`);
  }
}

export async function countRows(db: Db, table: string, where = 'TRUE', params: (string | number)[] = []): Promise<number> {
  const res = await db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, params);
  return Number(res.rows[0]?.n ?? 0);
}

/** Balance of a system or processor account. */
export async function accountBalance(db: Db, ownerType: string, ownerRef: string, kind: string, currency: string): Promise<number> {
  const res = await db.query<{ balance_cents: number }>(
    'SELECT balance_cents FROM wallet_account WHERE owner_type = $1 AND owner_ref = $2 AND kind = $3 AND currency = $4',
    [ownerType, ownerRef, kind, currency],
  );
  return Number(res.rows[0]?.balance_cents ?? 0);
}
