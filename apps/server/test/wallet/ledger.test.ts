import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sqlState, type Db } from '../../src/db';
import { DuplicateError, InsufficientFundsError, ManualClock, ValidationError, WalletFrozenError } from '../../src/wallet';
import { Ledger } from '../../src/wallet/ledger';
import { admin, expectBooksBalanced, fundPlay, migratedDb, playMoneyWallet, uid, type Harness } from './helpers';

/**
 * The ledger core and the database-level guarantees: append-only entries,
 * balances that only move through entries, balanced transfers, no overdraft.
 */
describe('ledger core', () => {
  let db: Db;
  let h: Harness;
  const ledger = new Ledger();
  const clock = new ManualClock('2027-03-01T12:00:00.000Z');

  beforeAll(async () => {
    db = await migratedDb();
    h = playMoneyWallet(db, { clock });
  });

  afterAll(async () => {
    await expectBooksBalanced(h);
    await db.close();
  });

  async function twoCashAccounts(fundFirst: number): Promise<{ a: string; b: string; userA: string; userB: string }> {
    const userA = uid();
    const userB = uid();
    if (fundFirst > 0) await fundPlay(h, userA, fundFirst);
    const ids = await db.tx(async (tx) => ({
      a: await ledger.ensureUserAccount(tx, userA, 'player_cash', 'PLAY', clock.now()),
      b: await ledger.ensureUserAccount(tx, userB, 'player_cash', 'PLAY', clock.now()),
    }));
    return { ...ids, userA, userB };
  }

  const post = (key: string, a: string, b: string, cents: number, extra: { allowFrozenDebit?: boolean } = {}) =>
    db.tx((tx) =>
      ledger.postTransfer(tx, {
        idempotencyKey: key,
        kind: 'adjustment',
        currency: 'PLAY',
        legs: [
          { accountId: a, amountCents: -cents },
          { accountId: b, amountCents: cents },
        ],
        fingerprint: { a, b, cents },
        causeType: 'test',
        causeId: key,
        actor: { type: 'system' },
        now: clock.now(),
        ...extra,
      }),
    );

  it('posts a balanced transfer and updates both balances and balance_after', async () => {
    const { a, b, userA, userB } = await twoCashAccounts(10_000);
    const posted = await post(`k-${uid()}`, a, b, 2_500);
    expect(posted.replayed).toBe(false);
    expect((await h.wallet.getBalance(userA)).play.availableCents).toBe(7_500);
    expect((await h.wallet.getBalance(userB)).play.availableCents).toBe(2_500);

    const entries = await db.query<{ account_id: string; amount_cents: number; balance_after_cents: number }>(
      'SELECT account_id, amount_cents, balance_after_cents FROM ledger_entry WHERE transfer_id = $1 ORDER BY amount_cents',
      [posted.transferId],
    );
    expect(entries.rows).toEqual([
      { account_id: a, amount_cents: -2_500, balance_after_cents: 7_500 },
      { account_id: b, amount_cents: 2_500, balance_after_cents: 2_500 },
    ]);
  });

  it('is idempotent: the same key posts once and a retry returns the original transfer', async () => {
    const { a, b, userA } = await twoCashAccounts(10_000);
    const key = `k-${uid()}`;
    const first = await post(key, a, b, 1_000);
    const retry = await post(key, a, b, 1_000);
    expect(retry).toEqual({ transferId: first.transferId, replayed: true });
    expect((await h.wallet.getBalance(userA)).play.availableCents).toBe(9_000);
    const transfers = await db.query('SELECT 1 FROM ledger_transfer WHERE idempotency_key = $1', [key]);
    expect(transfers.rows).toHaveLength(1);
  });

  it('refuses a key that is reused for a different request', async () => {
    const { a, b, userA } = await twoCashAccounts(10_000);
    const key = `k-${uid()}`;
    await post(key, a, b, 1_000);
    await expect(post(key, a, b, 1_001)).rejects.toBeInstanceOf(DuplicateError);
    expect((await h.wallet.getBalance(userA)).play.availableCents).toBe(9_000);
  });

  it('refuses an overdraft with InsufficientFundsError and writes nothing', async () => {
    const { a, b, userA } = await twoCashAccounts(500);
    const key = `k-${uid()}`;
    await expect(post(key, a, b, 501)).rejects.toBeInstanceOf(InsufficientFundsError);
    expect((await h.wallet.getBalance(userA)).play.availableCents).toBe(500);
    expect((await db.query('SELECT 1 FROM ledger_transfer WHERE idempotency_key = $1', [key])).rows).toHaveLength(0);
    // Exactly the balance is fine.
    await post(`k-${uid()}`, a, b, 500);
    expect((await h.wallet.getBalance(userA)).play.availableCents).toBe(0);
  });

  it('refuses legs that do not sum to zero, fractional cents and empty transfers', async () => {
    const { a, b } = await twoCashAccounts(1_000);
    const bad = (legs: { accountId: string; amountCents: number }[]) =>
      db.tx((tx) =>
        ledger.postTransfer(tx, {
          idempotencyKey: `k-${uid()}`,
          kind: 'adjustment',
          currency: 'PLAY',
          legs,
          fingerprint: {},
          causeType: 'test',
          causeId: 'x',
          actor: { type: 'system' },
          now: clock.now(),
        }),
      );
    await expect(bad([{ accountId: a, amountCents: -100 }, { accountId: b, amountCents: 99 }])).rejects.toBeInstanceOf(ValidationError);
    await expect(bad([{ accountId: a, amountCents: -0.5 }, { accountId: b, amountCents: 0.5 }])).rejects.toBeInstanceOf(ValidationError);
    await expect(bad([])).rejects.toBeInstanceOf(ValidationError);
    await expect(bad([{ accountId: a, amountCents: 0 }])).rejects.toBeInstanceOf(ValidationError);
  });

  it('will not debit a frozen cash account unless the caller is allowed to', async () => {
    const { a, b, userA } = await twoCashAccounts(1_000);
    await h.wallet.setWalletFrozen({ userId: userA, currency: 'PLAY', frozen: true, actor: admin(), reason: 'test freeze' });
    await expect(post(`k-${uid()}`, a, b, 100)).rejects.toBeInstanceOf(WalletFrozenError);
    await post(`k-${uid()}`, a, b, 100, { allowFrozenDebit: true });
    // Credits to a frozen account are always fine.
    await post(`k-${uid()}`, b, a, 100);
    expect((await h.wallet.getBalance(userA)).play).toMatchObject({ availableCents: 1_000, frozen: true });
  });

  describe('database guarantees', () => {
    it('rejects UPDATE, DELETE and TRUNCATE on ledger entries', async () => {
      const { a, b } = await twoCashAccounts(1_000);
      const posted = await post(`k-${uid()}`, a, b, 100);
      await expect(db.query('UPDATE ledger_entry SET amount_cents = 1 WHERE transfer_id = $1', [posted.transferId])).rejects.toThrow(
        /append-only/,
      );
      await expect(db.query('DELETE FROM ledger_entry WHERE transfer_id = $1', [posted.transferId])).rejects.toThrow(/append-only/);
      await expect(db.exec('TRUNCATE ledger_entry')).rejects.toThrow(/append-only/);
      await expect(db.exec('TRUNCATE ledger_transfer CASCADE')).rejects.toThrow(/append-only/);
      const still = await db.query('SELECT 1 FROM ledger_entry WHERE transfer_id = $1', [posted.transferId]);
      expect(still.rows).toHaveLength(2);
    });

    it('rejects UPDATE and DELETE on transfers and on the audit log', async () => {
      const { a, b, userA } = await twoCashAccounts(1_000);
      const posted = await post(`k-${uid()}`, a, b, 100);
      await expect(db.query(`UPDATE ledger_transfer SET kind = 'deposit' WHERE id = $1`, [posted.transferId])).rejects.toThrow(/append-only/);
      await expect(db.query('DELETE FROM ledger_transfer WHERE id = $1', [posted.transferId])).rejects.toThrow(/append-only/);

      await h.wallet.setWalletFrozen({ userId: userA, currency: 'PLAY', frozen: true, actor: admin(), reason: 'audit test' });
      await expect(db.query(`UPDATE audit_log SET reason = 'edited' WHERE subject_user_id = $1`, [userA])).rejects.toThrow(/append-only/);
      await expect(db.query('DELETE FROM audit_log WHERE subject_user_id = $1', [userA])).rejects.toThrow(/append-only/);
      await expect(db.exec('TRUNCATE audit_log')).rejects.toThrow(/append-only/);
    });

    it('rejects a direct UPDATE of a balance and any DELETE of an account', async () => {
      const { a } = await twoCashAccounts(1_000);
      await expect(db.query('UPDATE wallet_account SET balance_cents = 999999 WHERE id = $1', [a])).rejects.toThrow(
        /changes only through ledger_entry/,
      );
      await expect(db.query('DELETE FROM wallet_account WHERE id = $1', [a])).rejects.toThrow(/never deleted/);
      await expect(db.query(`UPDATE wallet_account SET currency = 'USD' WHERE id = $1`, [a])).rejects.toThrow(/immutable/);
      const row = await db.query<{ balance_cents: number }>('SELECT balance_cents FROM wallet_account WHERE id = $1', [a]);
      expect(row.rows[0]?.balance_cents).toBe(1_000);
    });

    it('rejects, at commit, a transfer whose entries do not sum to zero', async () => {
      const { a } = await twoCashAccounts(1_000);
      const transferId = uid();
      let caught: unknown;
      try {
        await db.tx(async (tx) => {
          await tx.query(
            `INSERT INTO ledger_transfer (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, created_at)
             VALUES ($1, $2, 'adjustment', 'PLAY', 'x', 'test', 'x', 'system', now())`,
            [transferId, `raw-${transferId}`],
          );
          // One-sided entry: money from nowhere.
          await tx.query('INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ($1, $2, 500, now())', [
            transferId,
            a,
          ]);
        });
      } catch (err) {
        caught = err;
      }
      expect(String((caught as Error).message)).toMatch(/unbalanced by 500/);
      expect(sqlState(caught)).toBe('23514');
      const row = await db.query<{ balance_cents: number }>('SELECT balance_cents FROM wallet_account WHERE id = $1', [a]);
      expect(row.rows[0]?.balance_cents).toBe(1_000);
      expect((await db.query('SELECT 1 FROM ledger_transfer WHERE id = $1', [transferId])).rows).toHaveLength(0);
    });

    it('rejects, in the database itself, a player balance going below zero', async () => {
      const { a, b } = await twoCashAccounts(100);
      const transferId = uid();
      let caught: unknown;
      try {
        await db.tx(async (tx) => {
          await tx.query(
            `INSERT INTO ledger_transfer (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, created_at)
             VALUES ($1, $2, 'adjustment', 'PLAY', 'x', 'test', 'x', 'system', now())`,
            [transferId, `raw-${transferId}`],
          );
          // Bypasses the application check entirely; balanced, but overdraws account a.
          await tx.query(
            'INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ($1, $2, -101, now()), ($1, $3, 101, now())',
            [transferId, a, b],
          );
        });
      } catch (err) {
        caught = err;
      }
      expect(sqlState(caught)).toBe('23514');
      expect(String((caught as Error).message)).toMatch(/wallet_account_balance_non_negative/);
    });

    it('rejects an entry in the wrong currency', async () => {
      const userA = uid();
      const ids = await db.tx(async (tx) => ({
        play: await ledger.ensureUserAccount(tx, userA, 'player_cash', 'PLAY', clock.now()),
        usd: await ledger.ensureUserAccount(tx, userA, 'player_cash', 'USD', clock.now()),
        faucet: await ledger.systemAccountId(tx, 'play_money_faucet', 'PLAY'),
      }));
      // Through the API: a typed error.
      await expect(
        db.tx((tx) =>
          ledger.postTransfer(tx, {
            idempotencyKey: `k-${uid()}`,
            kind: 'adjustment',
            currency: 'PLAY',
            legs: [
              { accountId: ids.faucet, amountCents: -100 },
              { accountId: ids.usd, amountCents: 100 },
            ],
            fingerprint: {},
            causeType: 'test',
            causeId: 'x',
            actor: { type: 'system' },
            now: clock.now(),
          }),
        ),
      ).rejects.toThrow(/currency/);
      // Straight into the table: the trigger refuses. Play money can never become USD.
      const transferId = uid();
      await expect(
        db.tx(async (tx) => {
          await tx.query(
            `INSERT INTO ledger_transfer (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, created_at)
             VALUES ($1, $2, 'adjustment', 'PLAY', 'x', 'test', 'x', 'system', now())`,
            [transferId, `raw-${transferId}`],
          );
          await tx.query(
            'INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ($1, $2, -100, now()), ($1, $3, 100, now())',
            [transferId, ids.faucet, ids.usd],
          );
        }),
      ).rejects.toThrow(/not in currency PLAY/);
    });

    it('requires an identity and a reason on admin audit rows', async () => {
      await expect(
        db.query(
          `INSERT INTO audit_log (actor_type, actor_id, action, object_type, object_id, created_at)
           VALUES ('admin', $1, 'x', 'y', 'z', now())`,
          [uid()],
        ),
      ).rejects.toThrow(/audit_log_admin_needs_identity_and_reason/);
    });
  });
});
