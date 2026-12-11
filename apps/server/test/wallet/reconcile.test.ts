import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import type { Discrepancy } from '../../src/wallet';
import { admin, copyOf, expectBooksBalanced, fundPlay, fundUsd, migratedDb, onPostgres, playMoneyWallet, realMoneyWallet, uid, type Harness } from './helpers';

/** reconcile(): the books balance, and table escrow equals the stacks the table server holds. */
describe('reconcile', () => {
  let db: Db;
  let h: Harness;
  const clones: Db[] = [];

  beforeAll(async () => {
    db = await migratedDb();
    h = realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, playMoney: { grantCents: 1_000_000, dailyCapCents: 1_000_000_000 } } });
  });

  afterAll(async () => {
    for (const c of clones) await c.close();
    await db.close();
  });

  /** A private copy of the database to damage. */
  async function damagedCopy(): Promise<{ copy: Db; hh: Harness }> {
    const copy = await copyOf(db);
    clones.push(copy);
    return { copy, hh: playMoneyWallet(copy) };
  }

  const types = (list: Discrepancy[]): string[] => [...new Set(list.map((d) => d.type))].sort();

  async function table(stacks: number[], currency: 'PLAY' | 'USD' = 'PLAY') {
    const tableId = uid();
    const seats: { userId: string; seatSessionId: string; stackCents: number }[] = [];
    for (const stackCents of stacks) {
      const userId = uid();
      const seatSessionId = uid();
      if (currency === 'PLAY') await fundPlay(h, userId, stackCents);
      else await fundUsd(h, userId, stackCents);
      await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: stackCents, currency });
      seats.push({ userId, seatSessionId, stackCents });
    }
    return { tableId, seats };
  }

  it('an empty ledger reconciles', async () => {
    const empty = await migratedDb();
    clones.push(empty);
    const report = await playMoneyWallet(empty).wallet.reconcile({ tables: [], complete: true });
    expect(report).toMatchObject({ ok: true, ledgerBalanced: true, tablesMatch: true, sumByCurrency: { USD: 0, PLAY: 0 }, tables: [], discrepancies: [] });
  });

  it('is clean after a mix of every kind of movement, and the totals are what went in', async () => {
    const t = await table([10_000, 10_000], 'USD');
    const [a, b] = t.seats as [(typeof t.seats)[0], (typeof t.seats)[0]];
    await h.wallet.settleHand({ tableId: t.tableId, handId: uid(), deltas: [{ seatSessionId: a.seatSessionId, deltaCents: 4_000 }, { seatSessionId: b.seatSessionId, deltaCents: -4_000 }] });
    await h.wallet.cashOut({ seatSessionId: a.seatSessionId, amountCents: 14_000 });
    await h.wallet.placeHold({ userId: a.userId, currency: 'USD', amountCents: 2_000, reason: 'check', actor: admin(), idempotencyKey: uid() });
    const { withdrawal } = await h.wallet.startWithdrawal({ userId: a.userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
    await h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId: a.userId, quoteVersion: 1 });
    const adj = await h.wallet.requestAdjustment({ userId: b.userId, currency: 'USD', amountCents: 300, reason: 'goodwill', actor: admin(), idempotencyKey: uid() });
    await h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'ok' });

    const report = await h.wallet.reconcile({ tables: [{ tableId: t.tableId, seats: [{ seatSessionId: b.seatSessionId, stackCents: 6_000 }] }] });
    expect(report.ok).toBe(true);
    expect(report.ledgerBalanced).toBe(true);
    expect(report.tablesMatch).toBe(true);
    expect(report.sumByCurrency).toEqual({ USD: 0, PLAY: 0 });
    expect(report.discrepancies).toEqual([]);
    expect(report.checkedAt).toEqual(h.clock.now());
    expect(report.tables.find((x) => x.tableId === t.tableId)).toEqual({ tableId: t.tableId, currency: 'USD', escrowCents: 6_000, reportedCents: 6_000, matches: true });

    // Player A: 10,000 in + 4,000 won = 7,000 cash + 2,000 held + 5,000 pending withdrawal.
    expect((await h.wallet.getBalance(a.userId)).usd).toMatchObject({ availableCents: 7_000, heldCents: 2_000, pendingWithdrawalCents: 5_000, atTablesCents: 0 });
    expect((await h.wallet.getBalance(b.userId)).usd).toMatchObject({ availableCents: 300, atTablesCents: 6_000 });
  });

  describe('table escrow against reported stacks', () => {
    it('matches by seat and by total', async () => {
      const t = await table([5_000, 7_000, 9_000]);
      const bySeat = await h.wallet.reconcile({ tables: [{ tableId: t.tableId, seats: t.seats.map((s) => ({ seatSessionId: s.seatSessionId, stackCents: s.stackCents })) }] });
      expect(bySeat.ok).toBe(true);
      const byTotal = await h.wallet.reconcile({ tables: [{ tableId: t.tableId, totalCents: 21_000 }] });
      expect(byTotal.ok).toBe(true);
      expect(byTotal.tables.find((x) => x.tableId === t.tableId)).toMatchObject({ escrowCents: 21_000, reportedCents: 21_000, matches: true });
      // Tables the caller did not mention are listed, not judged.
      const silent = await h.wallet.reconcile();
      expect(silent.ok).toBe(true);
      expect(silent.tables.find((x) => x.tableId === t.tableId)).toMatchObject({ escrowCents: 21_000, reportedCents: null, matches: null });
    });

    it('detects a stack that differs from escrow (for example a hand the table applied but never settled)', async () => {
      const t = await table([5_000, 7_000]);
      const [a, b] = t.seats as [(typeof t.seats)[0], (typeof t.seats)[0]];
      // The table moved 1,000 from A to B in memory but the settlement never reached the ledger.
      const report = await h.wallet.reconcile({
        tables: [{ tableId: t.tableId, seats: [{ seatSessionId: a.seatSessionId, stackCents: 4_000 }, { seatSessionId: b.seatSessionId, stackCents: 8_000 }] }],
      });
      expect(report.ok).toBe(false);
      expect(report.ledgerBalanced).toBe(true);
      expect(report.tablesMatch).toBe(false);
      expect(report.discrepancies).toEqual([
        { type: 'seat_stack_mismatch', tableId: t.tableId, seatSessionId: a.seatSessionId, escrowCents: 5_000, reportedCents: 4_000 },
        { type: 'seat_stack_mismatch', tableId: t.tableId, seatSessionId: b.seatSessionId, escrowCents: 7_000, reportedCents: 8_000 },
      ]);
      expect(report.tables.find((x) => x.tableId === t.tableId)).toMatchObject({ matches: false });
    });

    it('detects chips that exist at the table but not in escrow, and the reverse', async () => {
      const t = await table([5_000, 7_000]);
      const [a, b] = t.seats as [(typeof t.seats)[0], (typeof t.seats)[0]];
      const tooMany = await h.wallet.reconcile({ tables: [{ tableId: t.tableId, totalCents: 12_500 }] });
      expect(tooMany.discrepancies).toEqual([{ type: 'table_escrow_mismatch', tableId: t.tableId, escrowCents: 12_000, reportedCents: 12_500 }]);

      const ghost = uid();
      const ghostSeat = await h.wallet.reconcile({
        tables: [{ tableId: t.tableId, seats: [{ seatSessionId: a.seatSessionId, stackCents: 5_000 }, { seatSessionId: ghost, stackCents: 7_000 }] }],
      });
      expect(ghostSeat.ok).toBe(false);
      expect(ghostSeat.discrepancies).toEqual([
        { type: 'seat_not_in_escrow', tableId: t.tableId, seatSessionId: ghost, reportedCents: 7_000 },
        { type: 'seat_not_reported', tableId: t.tableId, seatSessionId: b.seatSessionId, escrowCents: 7_000 },
      ]);

      const unknownTable = uid();
      const unknown = await h.wallet.reconcile({ tables: [{ tableId: unknownTable, totalCents: 900 }] });
      expect(unknown.discrepancies).toEqual([{ type: 'unknown_table', tableId: unknownTable, reportedCents: 900 }]);
    });

    it('with complete = true, escrow on a table nobody reported is a discrepancy (a table process that died)', async () => {
      const isolated = await migratedDb();
      clones.push(isolated);
      const hh = playMoneyWallet(isolated);
      const live = uid();
      const dead = uid();
      for (const tableId of [live, dead]) {
        const userId = uid();
        await fundPlay(hh, userId, 3_000);
        await hh.wallet.buyIn({ userId, tableId, seatSessionId: uid(), amountCents: 3_000, currency: 'PLAY' });
      }
      const partial = await hh.wallet.reconcile({ tables: [{ tableId: live, totalCents: 3_000 }] });
      expect(partial.ok).toBe(true);
      const complete = await hh.wallet.reconcile({ tables: [{ tableId: live, totalCents: 3_000 }], complete: true });
      expect(complete.ok).toBe(false);
      expect(complete.tablesMatch).toBe(false);
      expect(complete.discrepancies).toEqual([{ type: 'unreported_table_with_funds', tableId: dead, escrowCents: 3_000 }]);
    });
  });

  // These damage a private copy of the database; copying is a PGlite feature.
  describe.skipIf(onPostgres)('injected ledger discrepancies', () => {
    it('detects a balance changed behind the ledger\'s back', async () => {
      const t = await table([5_000]);
      const { copy, hh } = await damagedCopy();
      expect((await hh.wallet.reconcile()).ok).toBe(true);

      const account = await copy.query<{ id: string }>(
        `SELECT id FROM wallet_account WHERE owner_type = 'seat_session' AND owner_ref = $1`,
        [t.seats[0]!.seatSessionId],
      );
      const accountId = account.rows[0]!.id;
      // Only possible with the guard trigger switched off, as someone with direct database access might.
      await copy.exec('ALTER TABLE wallet_account DISABLE TRIGGER wallet_account_guard');
      await copy.query('UPDATE wallet_account SET balance_cents = balance_cents + 250 WHERE id = $1', [accountId]);
      await copy.exec('ALTER TABLE wallet_account ENABLE TRIGGER wallet_account_guard');

      const report = await hh.wallet.reconcile({ tables: [{ tableId: t.tableId, seats: [{ seatSessionId: t.seats[0]!.seatSessionId, stackCents: 5_000 }] }] });
      expect(report.ok).toBe(false);
      expect(report.ledgerBalanced).toBe(false);
      expect(report.sumByCurrency.PLAY).toBe(250);
      expect(report.discrepancies).toContainEqual({ type: 'accounts_not_zero_sum', currency: 'PLAY', sumCents: 250 });
      expect(report.discrepancies).toContainEqual({ type: 'account_balance_mismatch', accountId, kind: 'table_escrow', balanceCents: 5_250, entriesSumCents: 5_000 });
      expect(report.discrepancies).toContainEqual({ type: 'seat_stack_mismatch', tableId: t.tableId, seatSessionId: t.seats[0]!.seatSessionId, escrowCents: 5_250, reportedCents: 5_000 });
      // The undamaged original is still clean.
      await expectBooksBalanced(h);
    });

    it('detects a one-sided entry (money from nowhere)', async () => {
      const userId = uid();
      await fundPlay(h, userId, 1_000);
      const { copy, hh } = await damagedCopy();
      const cash = await copy.query<{ id: string }>(`SELECT id FROM wallet_account WHERE owner_type = 'user' AND owner_ref = $1 AND kind = 'player_cash' AND currency = 'PLAY'`, [userId]);
      const transferId = uid();
      await copy.exec('ALTER TABLE ledger_entry DISABLE TRIGGER ledger_transfer_check');
      await copy.tx(async (tx) => {
        await tx.query(
          `INSERT INTO ledger_transfer (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, created_at)
           VALUES ($1, $2, 'adjustment', 'PLAY', 'x', 'test', 'x', 'system', now())`,
          [transferId, `forged-${transferId}`],
        );
        await tx.query('INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ($1, $2, 777, now())', [transferId, cash.rows[0]!.id]);
      });
      await copy.exec('ALTER TABLE ledger_entry ENABLE TRIGGER ledger_transfer_check');

      const report = await hh.wallet.reconcile();
      expect(report.ok).toBe(false);
      expect(report.ledgerBalanced).toBe(false);
      expect(types(report.discrepancies)).toEqual(['accounts_not_zero_sum', 'entries_not_zero_sum', 'unbalanced_transfer']);
      expect(report.discrepancies).toContainEqual({ type: 'unbalanced_transfer', transferId, sumCents: 777 });
      expect(report.discrepancies).toContainEqual({ type: 'entries_not_zero_sum', currency: 'PLAY', sumCents: 777 });
      // The stored balance still equals the sum of its entries, so that check stays quiet: the forgery is caught by the zero-sum checks.
      expect((await hh.wallet.getBalance(userId)).play.availableCents).toBe(1_777);
    });

    it('detects a deleted entry', async () => {
      const userId = uid();
      await fundPlay(h, userId, 1_000);
      const { copy, hh } = await damagedCopy();
      await copy.exec('ALTER TABLE ledger_entry DISABLE TRIGGER ledger_entry_append_only');
      const removed = await copy.query<{ account_id: string }>(
        `DELETE FROM ledger_entry WHERE id = (
           SELECT e.id FROM ledger_entry e JOIN wallet_account a ON a.id = e.account_id
            WHERE a.owner_ref = $1 AND a.kind = 'player_cash' AND a.currency = 'PLAY' LIMIT 1)
         RETURNING account_id`,
        [userId],
      );
      await copy.exec('ALTER TABLE ledger_entry ENABLE TRIGGER ledger_entry_append_only');
      const report = await hh.wallet.reconcile();
      expect(report.ok).toBe(false);
      expect(types(report.discrepancies)).toEqual(['account_balance_mismatch', 'entries_not_zero_sum', 'unbalanced_transfer']);
      expect(report.discrepancies).toContainEqual({ type: 'account_balance_mismatch', accountId: removed.rows[0]!.account_id, kind: 'player_cash', balanceCents: 1_000, entriesSumCents: 0 });
    });

    it('detects a player balance below zero and a closed seat that still holds chips', async () => {
      const t = await table([4_000]);
      const { copy, hh } = await damagedCopy();
      const seat = t.seats[0]!;
      // A seat marked closed without its cash-out.
      await copy.query(`UPDATE seat_escrow SET status = 'closed', closed_at = now() WHERE seat_session_id = $1`, [seat.seatSessionId]);
      // An overdrawn wallet: needs both the check constraints and the guard out of the way.
      const cash = await copy.query<{ id: string }>(`SELECT id FROM wallet_account WHERE owner_type = 'user' AND owner_ref = $1 AND kind = 'player_cash' AND currency = 'PLAY'`, [seat.userId]);
      await copy.exec(`
        ALTER TABLE wallet_account DISABLE TRIGGER wallet_account_guard;
        ALTER TABLE wallet_account DROP CONSTRAINT wallet_account_balance_non_negative;
        ALTER TABLE wallet_account DROP CONSTRAINT wallet_account_player_kinds_never_negative;
      `);
      await copy.query('UPDATE wallet_account SET balance_cents = -50 WHERE id = $1', [cash.rows[0]!.id]);
      await copy.exec('ALTER TABLE wallet_account ENABLE TRIGGER wallet_account_guard');

      const report = await hh.wallet.reconcile();
      expect(report.discrepancies).toContainEqual({ type: 'negative_player_balance', accountId: cash.rows[0]!.id, kind: 'player_cash', balanceCents: -50 });
      expect(report.discrepancies).toContainEqual({ type: 'closed_seat_with_funds', tableId: t.tableId, seatSessionId: seat.seatSessionId, escrowCents: 4_000 });
      expect(report.ok).toBe(false);
    });
  });

  it('property: after any sequence of operations the books balance and no chips are created or destroyed', async () => {
    const fresh = await migratedDb();
    clones.push(fresh);
    const hh = playMoneyWallet(fresh, { config: { playMoney: { grantCents: 1_000_000, dailyCapCents: 1_000_000_000 } } });
    let seed = 20_270_301;
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const users = Array.from({ length: 6 }, () => uid());
    const tables = [uid(), uid()];
    const seats: { userId: string; tableId: string; seatSessionId: string; stack: number }[] = [];
    const holds: string[] = [];
    let granted = 0;

    for (let step = 0; step < 220; step += 1) {
      const userId = users[rand(users.length)]!;
      const roll = rand(100);
      try {
        if (roll < 15) {
          const amount = (rand(50) + 1) * 100;
          await hh.wallet.grantPlayMoney({ userId, amountCents: amount, idempotencyKey: uid() });
          granted += amount;
        } else if (roll < 35) {
          const amount = (rand(30) + 1) * 100;
          const tableId = tables[rand(tables.length)]!;
          const seatSessionId = uid();
          await hh.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: amount, currency: 'PLAY' });
          seats.push({ userId, tableId, seatSessionId, stack: amount });
        } else if (roll < 45 && seats.length > 0) {
          const seat = seats[rand(seats.length)]!;
          const amount = (rand(10) + 1) * 100;
          await hh.wallet.topUp({ userId: seat.userId, seatSessionId: seat.seatSessionId, amountCents: amount, idempotencyKey: uid() });
          seat.stack += amount;
        } else if (roll < 75) {
          const tableId = tables[rand(tables.length)]!;
          const atTable = seats.filter((s) => s.tableId === tableId);
          if (atTable.length >= 2) {
            const winner = atTable[rand(atTable.length)]!;
            const deltas = atTable.map((s) => ({ seatSessionId: s.seatSessionId, deltaCents: s === winner ? 0 : -Math.min(s.stack, rand(900)) }));
            const pot = -deltas.reduce((sum, d) => sum + d.deltaCents, 0);
            deltas.find((d) => d.seatSessionId === winner.seatSessionId)!.deltaCents = pot;
            const handId = uid();
            await hh.wallet.settleHand({ tableId, handId, deltas });
            // A retry of the same hand must change nothing.
            if (rand(3) === 0) expect((await hh.wallet.settleHand({ tableId, handId, deltas })).replayed).toBe(true);
            for (const d of deltas) atTable.find((s) => s.seatSessionId === d.seatSessionId)!.stack += d.deltaCents;
          }
        } else if (roll < 88 && seats.length > 0) {
          const index = rand(seats.length);
          const seat = seats[index]!;
          await hh.wallet.cashOut({ seatSessionId: seat.seatSessionId, amountCents: seat.stack });
          seats.splice(index, 1);
        } else if (roll < 94) {
          const hold = await hh.wallet.placeHold({ userId, currency: 'PLAY', amountCents: (rand(5) + 1) * 100, reason: 'random', actor: admin(), idempotencyKey: uid() });
          holds.push(hold.id);
        } else if (holds.length > 0) {
          await hh.wallet.releaseHold({ holdId: holds.splice(rand(holds.length), 1)[0]!, actor: admin(), reason: 'random' });
        }
      } catch (err) {
        // Refusals (not enough funds, and so on) are fine; anything else is a bug.
        expect((err as { code?: string }).code).toMatch(/^(insufficient_funds|invalid_state)$/);
      }

      if (step % 10 === 0 || step === 219) {
        const report = await hh.wallet.reconcile({
          complete: true,
          tables: tables.map((tableId) => ({
            tableId,
            seats: seats.filter((s) => s.tableId === tableId).map((s) => ({ seatSessionId: s.seatSessionId, stackCents: s.stack })),
          })),
        });
        expect(report.discrepancies).toEqual([]);
        expect(report.ok).toBe(true);
        let wealth = 0;
        for (const u of users) {
          const b = (await hh.wallet.getBalance(u)).play;
          expect(b.availableCents).toBeGreaterThanOrEqual(0);
          wealth += b.availableCents + b.atTablesCents + b.heldCents;
        }
        // Zero rake: everything granted is still owned by the players, to the cent.
        expect(wealth).toBe(granted);
      }
    }
    expect(granted).toBeGreaterThan(0);
  });
});
