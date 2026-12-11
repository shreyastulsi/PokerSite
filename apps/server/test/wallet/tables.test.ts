import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { sqlState, type Db } from '../../src/db';
import {
  DuplicateError,
  EscrowMismatchError,
  InsufficientFundsError,
  InvalidStateError,
  NotFoundError,
  ValidationError,
} from '../../src/wallet';
import { countRows, expectBooksBalanced, fundPlay, migratedDb, playMoneyWallet, uid, type Harness } from './helpers';

/** Buy-in, top-up, hand settlement and cash-out against table escrow (play money: same ledger code path as USD). */
describe('table escrow', () => {
  let db: Db;
  let h: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    h = playMoneyWallet(db, { config: { playMoney: { dailyCapCents: 100_000_000, grantCents: 1_000_000 } } });
  });

  afterEach(async () => {
    // Zero-sum and balance-equals-entries hold after every operation in this file.
    await expectBooksBalanced(h);
  });

  afterAll(async () => {
    await db.close();
  });

  async function seated(stacks: number[]): Promise<{ tableId: string; seats: { userId: string; seatSessionId: string }[] }> {
    const tableId = uid();
    const seats: { userId: string; seatSessionId: string }[] = [];
    for (const stack of stacks) {
      const userId = uid();
      const seatSessionId = uid();
      await fundPlay(h, userId, stack);
      await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: stack, currency: 'PLAY' });
      seats.push({ userId, seatSessionId });
    }
    return { tableId, seats };
  }

  it('buy-in moves money from the wallet to the seat escrow', async () => {
    const userId = uid();
    const tableId = uid();
    const seatSessionId = uid();
    await fundPlay(h, userId, 50_000);

    const result = await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 20_000, currency: 'PLAY' });
    expect(result).toMatchObject({ replayed: false, seatSessionId, tableId, currency: 'PLAY', seatEscrowCents: 20_000 });

    const balance = await h.wallet.getBalance(userId);
    expect(balance.play).toMatchObject({ availableCents: 30_000, atTablesCents: 20_000 });
    const escrow = await h.wallet.getTableEscrow(tableId);
    expect(escrow).toMatchObject({ tableId, currency: 'PLAY', totalCents: 20_000, handsSettled: 0, lastSettledHandId: null });
    expect(escrow?.seats).toEqual([
      { seatSessionId, userId, status: 'open', balanceCents: 20_000, boughtInCents: 20_000, cashedOutCents: null },
    ]);
    expect(await h.wallet.listOpenSeats(userId)).toEqual([{ seatSessionId, tableId, currency: 'PLAY', balanceCents: 20_000 }]);
  });

  it('buy-in is idempotent on the seat session: a retry posts nothing', async () => {
    const userId = uid();
    const tableId = uid();
    const seatSessionId = uid();
    await fundPlay(h, userId, 50_000);
    const first = await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 20_000, currency: 'PLAY' });
    const retry = await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 20_000, currency: 'PLAY' });
    expect(retry.replayed).toBe(true);
    expect(retry.transferId).toBe(first.transferId);
    expect(retry.seatEscrowCents).toBe(20_000);
    expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(30_000);
    // Same seat session, different amount: refused, not silently accepted.
    await expect(h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 20_001, currency: 'PLAY' })).rejects.toBeInstanceOf(
      DuplicateError,
    );
  });

  it('one hundred concurrent identical buy-ins produce exactly one transfer', async () => {
    const userId = uid();
    const tableId = uid();
    const seatSessionId = uid();
    await fundPlay(h, userId, 50_000);
    const results = await Promise.all(
      Array.from({ length: 100 }, () => h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 10_000, currency: 'PLAY' })),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.transferId)).size).toBe(1);
    expect(await countRows(db, 'ledger_transfer', 'idempotency_key = $1', [`buy_in:${seatSessionId}`])).toBe(1);
    expect((await h.wallet.getBalance(userId)).play).toMatchObject({ availableCents: 40_000, atTablesCents: 10_000 });
  });

  it('parallel buy-ins at different tables cannot overdraw the wallet', async () => {
    const userId = uid();
    await fundPlay(h, userId, 10_000);
    // Ten requests of 3,000 against a balance of 10,000: exactly three can succeed.
    const outcomes = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 3_000, currency: 'PLAY' }),
      ),
    );
    const ok = outcomes.filter((o) => o.status === 'fulfilled');
    const failed = outcomes.filter((o): o is PromiseRejectedResult => o.status === 'rejected');
    expect(ok).toHaveLength(3);
    expect(failed).toHaveLength(7);
    for (const f of failed) expect(f.reason).toBeInstanceOf(InsufficientFundsError);
    const balance = await h.wallet.getBalance(userId);
    expect(balance.play.availableCents).toBe(1_000);
    expect(balance.play.atTablesCents).toBe(9_000);
    const negatives = await countRows(db, 'wallet_account', 'balance_cents < 0 AND NOT allow_negative');
    expect(negatives).toBe(0);
  });

  it('refuses a buy-in above the balance and leaves no seat behind', async () => {
    const userId = uid();
    const tableId = uid();
    const seatSessionId = uid();
    await fundPlay(h, userId, 5_000);
    await expect(h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 5_001, currency: 'PLAY' })).rejects.toBeInstanceOf(
      InsufficientFundsError,
    );
    expect(await countRows(db, 'seat_escrow', 'seat_session_id = $1', [seatSessionId])).toBe(0);
    expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(5_000);
    // The same seat session can be retried once the player has the funds.
    await fundPlay(h, userId, 1);
    await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 5_001, currency: 'PLAY' });
  });

  it('validates buy-in input', async () => {
    const userId = uid();
    const base = { userId, tableId: uid(), seatSessionId: uid(), currency: 'PLAY' as const };
    await expect(h.wallet.buyIn({ ...base, amountCents: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.buyIn({ ...base, amountCents: -5 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.buyIn({ ...base, amountCents: 10.5 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.buyIn({ ...base, amountCents: 100, userId: 'not-a-uuid' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('keeps one currency per table and one buy-in per seat session', async () => {
    const { tableId, seats } = await seated([10_000]);
    const seat = seats[0]!;
    await fundPlay(h, seat.userId, 10_000);
    // A second buy-in for the same seat session under another key is a mistake: top up instead.
    await expect(
      h.wallet.buyIn({ userId: seat.userId, tableId, seatSessionId: seat.seatSessionId, amountCents: 1_000, currency: 'PLAY', idempotencyKey: 'other' }),
    ).rejects.toBeInstanceOf(InvalidStateError);
  });

  it('top-up adds chips, is idempotent on its key, and needs an open seat', async () => {
    const { tableId, seats } = await seated([10_000]);
    const { userId, seatSessionId } = seats[0]!;
    await fundPlay(h, userId, 8_000);

    const key = `top_up:${seatSessionId}:1`;
    const first = await h.wallet.topUp({ userId, seatSessionId, amountCents: 5_000, idempotencyKey: key });
    expect(first).toMatchObject({ replayed: false, tableId, seatEscrowCents: 15_000 });
    const retry = await h.wallet.topUp({ userId, seatSessionId, amountCents: 5_000, idempotencyKey: key });
    expect(retry).toMatchObject({ replayed: true, transferId: first.transferId, seatEscrowCents: 15_000 });
    expect((await h.wallet.getBalance(userId)).play).toMatchObject({ availableCents: 3_000, atTablesCents: 15_000 });
    expect((await h.wallet.getTableEscrow(tableId))?.seats[0]?.boughtInCents).toBe(15_000);

    await expect(h.wallet.topUp({ userId, seatSessionId, amountCents: 3_001, idempotencyKey: `top_up:${seatSessionId}:2` })).rejects.toBeInstanceOf(
      InsufficientFundsError,
    );
    await expect(h.wallet.topUp({ userId, seatSessionId: uid(), amountCents: 100, idempotencyKey: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(h.wallet.topUp({ userId: uid(), seatSessionId, amountCents: 100, idempotencyKey: 'y' })).rejects.toBeInstanceOf(InvalidStateError);

    await h.wallet.cashOut({ seatSessionId, amountCents: 15_000 });
    await expect(h.wallet.topUp({ userId, seatSessionId, amountCents: 100, idempotencyKey: `top_up:${seatSessionId}:3` })).rejects.toBeInstanceOf(
      InvalidStateError,
    );
  });

  it('settles a hand inside escrow: deltas move between seats and the table total is unchanged', async () => {
    const { tableId, seats } = await seated([10_000, 10_000, 10_000]);
    const [a, b, c] = seats as [(typeof seats)[0], (typeof seats)[0], (typeof seats)[0]];
    const handId = uid();
    const result = await h.wallet.settleHand({
      tableId,
      handId,
      deltas: [
        { seatSessionId: a.seatSessionId, deltaCents: 4_500 },
        { seatSessionId: b.seatSessionId, deltaCents: -3_000 },
        { seatSessionId: c.seatSessionId, deltaCents: -1_500 },
      ],
    });
    expect(result).toMatchObject({ replayed: false, handId, tableId });

    const escrow = await h.wallet.getTableEscrow(tableId);
    expect(escrow?.totalCents).toBe(30_000);
    expect(escrow?.lastSettledHandId).toBe(handId);
    expect(escrow?.handsSettled).toBe(1);
    const bySeat = new Map(escrow?.seats.map((s) => [s.seatSessionId, s.balanceCents]));
    expect(bySeat.get(a.seatSessionId)).toBe(14_500);
    expect(bySeat.get(b.seatSessionId)).toBe(7_000);
    expect(bySeat.get(c.seatSessionId)).toBe(8_500);

    // Wallet balances are untouched by a hand.
    expect((await h.wallet.getBalance(a.userId)).play).toMatchObject({ availableCents: 0, atTablesCents: 14_500 });
  });

  it('hand settlement is idempotent on the hand id', async () => {
    const { tableId, seats } = await seated([10_000, 10_000]);
    const [a, b] = seats as [(typeof seats)[0], (typeof seats)[0]];
    const handId = uid();
    const deltas = [
      { seatSessionId: a.seatSessionId, deltaCents: 2_000 },
      { seatSessionId: b.seatSessionId, deltaCents: -2_000 },
    ];
    const first = await h.wallet.settleHand({ tableId, handId, deltas });
    // Retried five times, in a different order, concurrently.
    const retries = await Promise.all(Array.from({ length: 5 }, () => h.wallet.settleHand({ tableId, handId, deltas: [...deltas].reverse() })));
    for (const r of retries) expect(r).toEqual({ ...first, replayed: true });
    const escrow = await h.wallet.getTableEscrow(tableId);
    expect(escrow?.handsSettled).toBe(1);
    expect(escrow?.seats.map((s) => s.balanceCents).sort()).toEqual([12_000, 8_000].sort());
    expect(await countRows(db, 'hand_settlement', 'hand_id = $1', [handId])).toBe(1);

    // The same hand id with different numbers is refused.
    await expect(
      h.wallet.settleHand({
        tableId,
        handId,
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 2_001 },
          { seatSessionId: b.seatSessionId, deltaCents: -2_001 },
        ],
      }),
    ).rejects.toBeInstanceOf(DuplicateError);
  });

  it('refuses deltas that do not sum to zero, repeated seats, strangers and overdrawn stacks', async () => {
    const { tableId, seats } = await seated([10_000, 10_000]);
    const other = await seated([10_000]);
    const [a, b] = seats as [(typeof seats)[0], (typeof seats)[0]];

    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 1_000 },
          { seatSessionId: b.seatSessionId, deltaCents: -999 },
        ],
      }),
    ).rejects.toThrow(/sum to zero/);
    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 1_000 },
          { seatSessionId: a.seatSessionId, deltaCents: -1_000 },
        ],
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    // A seat from another table.
    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 1_000 },
          { seatSessionId: other.seats[0]!.seatSessionId, deltaCents: -1_000 },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
    // A seat that never bought in.
    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 1_000 },
          { seatSessionId: uid(), deltaCents: -1_000 },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
    // Losing more than the stack.
    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 10_001 },
          { seatSessionId: b.seatSessionId, deltaCents: -10_001 },
        ],
      }),
    ).rejects.toBeInstanceOf(InsufficientFundsError);
    await expect(h.wallet.settleHand({ tableId: uid(), handId: uid(), deltas: [] })).rejects.toBeInstanceOf(NotFoundError);

    expect((await h.wallet.getTableEscrow(tableId))?.handsSettled).toBe(0);
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(20_000);
  });

  it('records a hand in which no chips changed owner', async () => {
    const { tableId, seats } = await seated([10_000, 10_000]);
    const handId = uid();
    const result = await h.wallet.settleHand({
      tableId,
      handId,
      deltas: seats.map((s) => ({ seatSessionId: s.seatSessionId, deltaCents: 0 })),
    });
    expect(result.replayed).toBe(false);
    expect((await h.wallet.settleHand({ tableId, handId, deltas: [] })).replayed).toBe(true);
    expect((await h.wallet.getTableEscrow(tableId))?.handsSettled).toBe(1);
  });

  it('zero rake: every settlement touches only that table\'s seat escrow, and the database refuses anything else', async () => {
    const { tableId, seats } = await seated([10_000, 10_000]);
    const [a, b] = seats as [(typeof seats)[0], (typeof seats)[0]];
    for (let i = 0; i < 20; i += 1) {
      const win = (i % 7) * 100 + 100;
      await h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: i % 2 === 0 ? a.seatSessionId : b.seatSessionId, deltaCents: win },
          { seatSessionId: i % 2 === 0 ? b.seatSessionId : a.seatSessionId, deltaCents: -win },
        ],
      });
    }
    // Every hand_settlement entry in the database is on a table_escrow account, and each transfer nets to zero.
    const foreign = await db.query(
      `SELECT 1 FROM ledger_entry e JOIN ledger_transfer t ON t.id = e.transfer_id JOIN wallet_account a ON a.id = e.account_id
        WHERE t.kind = 'hand_settlement' AND a.kind <> 'table_escrow'`,
    );
    expect(foreign.rows).toHaveLength(0);
    const unbalanced = await db.query(
      `SELECT e.transfer_id FROM ledger_entry e JOIN ledger_transfer t ON t.id = e.transfer_id
        WHERE t.kind = 'hand_settlement' GROUP BY e.transfer_id HAVING SUM(e.amount_cents) <> 0`,
    );
    expect(unbalanced.rows).toHaveLength(0);
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(20_000);

    // Try to skim a "rake" from a seat into fee revenue by writing entries directly: rejected at commit.
    const seatAccount = await db.query<{ account_id: string }>('SELECT account_id FROM seat_escrow WHERE seat_session_id = $1', [a.seatSessionId]);
    const fee = await db.query<{ id: string }>(`SELECT id FROM wallet_account WHERE kind = 'fee_revenue' AND currency = 'PLAY'`);
    const transferId = uid();
    let caught: unknown;
    try {
      await db.tx(async (tx) => {
        await tx.query(
          `INSERT INTO ledger_transfer (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, created_at)
           VALUES ($1, $2, 'hand_settlement', 'PLAY', 'x', 'hand', 'x', 'system', now())`,
          [transferId, `rake-${transferId}`],
        );
        await tx.query(
          'INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ($1, $2, -50, now()), ($1, $3, 50, now())',
          [transferId, seatAccount.rows[0]!.account_id, fee.rows[0]!.id],
        );
      });
    } catch (err) {
      caught = err;
    }
    expect(sqlState(caught)).toBe('23514');
    expect(String((caught as Error).message)).toMatch(/moves table escrow to or from a non-player account/);
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(20_000);
  });

  it('cash-out returns the exact final stack and a repeat pays nothing more', async () => {
    const { tableId, seats } = await seated([10_000, 10_000]);
    const [a, b] = seats as [(typeof seats)[0], (typeof seats)[0]];
    await h.wallet.settleHand({
      tableId,
      handId: uid(),
      deltas: [
        { seatSessionId: a.seatSessionId, deltaCents: 3_333 },
        { seatSessionId: b.seatSessionId, deltaCents: -3_333 },
      ],
    });

    const out = await h.wallet.cashOut({ seatSessionId: a.seatSessionId, amountCents: 13_333 });
    expect(out).toMatchObject({ replayed: false, userId: a.userId, amountCents: 13_333 });
    expect(out.transferId).not.toBeNull();
    expect((await h.wallet.getBalance(a.userId)).play).toMatchObject({ availableCents: 13_333, atTablesCents: 0 });

    const again = await h.wallet.cashOut({ seatSessionId: a.seatSessionId, amountCents: 13_333 });
    expect(again).toMatchObject({ replayed: true, transferId: out.transferId, amountCents: 13_333 });
    expect((await h.wallet.getBalance(a.userId)).play.availableCents).toBe(13_333);
    await expect(h.wallet.cashOut({ seatSessionId: a.seatSessionId, amountCents: 1 })).rejects.toBeInstanceOf(DuplicateError);

    const escrow = await h.wallet.getTableEscrow(tableId);
    expect(escrow?.totalCents).toBe(6_667);
    expect(await h.wallet.listOpenSeats(a.userId)).toEqual([]);

    // A cashed-out seat can no longer take part in a hand.
    await expect(
      h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: a.seatSessionId, deltaCents: 100 },
          { seatSessionId: b.seatSessionId, deltaCents: -100 },
        ],
      }),
    ).rejects.toBeInstanceOf(InvalidStateError);
  });

  it('refuses a cash-out whose amount differs from the escrow, and pays nothing', async () => {
    const { seats } = await seated([10_000]);
    const { userId, seatSessionId } = seats[0]!;
    await expect(h.wallet.cashOut({ seatSessionId, amountCents: 10_001 })).rejects.toBeInstanceOf(EscrowMismatchError);
    await expect(h.wallet.cashOut({ seatSessionId, amountCents: 9_999 })).rejects.toMatchObject({
      code: 'escrow_mismatch',
      details: { escrowCents: 10_000, reportedCents: 9_999 },
    });
    expect((await h.wallet.getBalance(userId)).play).toMatchObject({ availableCents: 0, atTablesCents: 10_000 });
    await expect(h.wallet.cashOut({ seatSessionId: uid(), amountCents: 0 })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('closes a busted seat with a zero cash-out', async () => {
    const { tableId, seats } = await seated([5_000, 5_000]);
    const [a, b] = seats as [(typeof seats)[0], (typeof seats)[0]];
    await h.wallet.settleHand({
      tableId,
      handId: uid(),
      deltas: [
        { seatSessionId: a.seatSessionId, deltaCents: 5_000 },
        { seatSessionId: b.seatSessionId, deltaCents: -5_000 },
      ],
    });
    const out = await h.wallet.cashOut({ seatSessionId: b.seatSessionId, amountCents: 0 });
    expect(out).toMatchObject({ transferId: null, replayed: false, amountCents: 0 });
    expect((await h.wallet.cashOut({ seatSessionId: b.seatSessionId, amountCents: 0 })).replayed).toBe(true);
    await h.wallet.cashOut({ seatSessionId: a.seatSessionId, amountCents: 10_000 });
    // Closed table: escrow is zero.
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(0);
  });

  it('a full session nets to zero across the table: buy-ins equal cash-outs', async () => {
    const { tableId, seats } = await seated([20_000, 20_000, 20_000, 20_000]);
    const stacks = new Map(seats.map((s) => [s.seatSessionId, 20_000]));
    let seed = 12345;
    const rand = (n: number): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let hand = 0; hand < 60; hand += 1) {
      const winner = seats[rand(seats.length)]!;
      const deltas = seats.map((s) => {
        if (s.seatSessionId === winner.seatSessionId) return { seatSessionId: s.seatSessionId, deltaCents: 0 };
        const stack = stacks.get(s.seatSessionId) ?? 0;
        return { seatSessionId: s.seatSessionId, deltaCents: -Math.min(stack, rand(700)) };
      });
      const pot = -deltas.reduce((sum, d) => sum + d.deltaCents, 0);
      deltas.find((d) => d.seatSessionId === winner.seatSessionId)!.deltaCents = pot;
      await h.wallet.settleHand({ tableId, handId: uid(), deltas });
      for (const d of deltas) stacks.set(d.seatSessionId, (stacks.get(d.seatSessionId) ?? 0) + d.deltaCents);
    }
    // The table's own view of the stacks matches escrow seat by seat.
    const report = await h.wallet.reconcile({
      tables: [{ tableId, seats: seats.map((s) => ({ seatSessionId: s.seatSessionId, stackCents: stacks.get(s.seatSessionId) ?? 0 })) }],
    });
    expect(report.ok).toBe(true);
    expect(report.tables.find((t) => t.tableId === tableId)).toMatchObject({ escrowCents: 80_000, reportedCents: 80_000, matches: true });

    let returned = 0;
    for (const s of seats) {
      const stack = stacks.get(s.seatSessionId) ?? 0;
      await h.wallet.cashOut({ seatSessionId: s.seatSessionId, amountCents: stack });
      returned += (await h.wallet.getBalance(s.userId)).play.availableCents;
    }
    expect(returned).toBe(80_000);
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(0);
  });
});
