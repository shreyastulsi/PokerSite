import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import { InsufficientFundsError, LimitExceededError } from '../../src/wallet';
import { admin, countRows, expectBooksBalanced, fundPlay, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

/**
 * Many requests at once. On PGlite transactions are serialised by its single
 * connection; with WALLET_TEST_DATABASE_URL set these run truly in parallel on
 * a real Postgres pool, which is where the row locks earn their keep.
 */
describe('concurrency', () => {
  let db: Db;
  let h: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    h = realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, playMoney: { grantCents: 1_000_000, dailyCapCents: 1_000_000 } } });
  });

  afterEach(async () => {
    await expectBooksBalanced(h);
    expect(await countRows(db, 'wallet_account', 'balance_cents < 0 AND NOT allow_negative')).toBe(0);
  });

  afterAll(async () => {
    await db.close();
  });

  const settled = async <T>(tasks: Promise<T>[]): Promise<{ ok: T[]; errors: unknown[] }> => {
    const results = await Promise.allSettled(tasks);
    return {
      ok: results.filter((r): r is PromiseFulfilledResult<Awaited<T>> => r.status === 'fulfilled').map((r) => r.value),
      errors: results.filter((r): r is PromiseRejectedResult => r.status === 'rejected').map((r) => r.reason as unknown),
    };
  };

  it('fifty parallel buy-ins against one wallet: only what the balance covers succeeds', async () => {
    const userId = uid();
    await fundUsd(h, userId, 10_000);
    const { ok, errors } = await settled(
      Array.from({ length: 50 }, () => h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 3_000, currency: 'USD' })),
    );
    expect(ok).toHaveLength(3);
    expect(errors).toHaveLength(47);
    for (const e of errors) expect(e).toBeInstanceOf(InsufficientFundsError);
    expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 1_000, atTablesCents: 9_000 });
    expect(await h.wallet.listOpenSeats(userId)).toHaveLength(3);
  });

  it('a buy-in, a withdrawal and a hold racing for the same money cannot spend it twice', async () => {
    for (let round = 0; round < 5; round += 1) {
      const userId = uid();
      await fundUsd(h, userId, 10_000);
      const { withdrawal } = await h.wallet.startWithdrawal({ userId, amountCents: 8_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      const { ok, errors } = await settled<unknown>([
        h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 8_000, currency: 'USD' }),
        h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 }),
        h.wallet.placeHold({ userId, currency: 'USD', amountCents: 8_000, reason: 'race', actor: admin(), idempotencyKey: uid() }),
      ]);
      expect(ok).toHaveLength(1);
      expect(errors).toHaveLength(2);
      for (const e of errors) expect(e).toBeInstanceOf(InsufficientFundsError);
      const { usd } = await h.wallet.getBalance(userId);
      expect(usd.availableCents).toBe(2_000);
      expect(usd.atTablesCents + usd.pendingWithdrawalCents + usd.heldCents).toBe(8_000);
    }
  });

  it('the same request sent many times at once takes effect once (buy-in, top-up, cash-out, grant, hand)', async () => {
    const a = uid();
    const b = uid();
    await fundUsd(h, a, 20_000);
    await fundUsd(h, b, 20_000);
    const tableId = uid();
    const seatA = uid();
    const seatB = uid();
    const many = <T>(fn: () => Promise<T>, n = 25): Promise<T[]> => Promise.all(Array.from({ length: n }, fn));

    const buyIns = await many(() => h.wallet.buyIn({ userId: a, tableId, seatSessionId: seatA, amountCents: 10_000, currency: 'USD' }));
    expect(buyIns.filter((r) => !r.replayed)).toHaveLength(1);
    await h.wallet.buyIn({ userId: b, tableId, seatSessionId: seatB, amountCents: 10_000, currency: 'USD' });

    const topUpKey = `top_up:${seatA}:1`;
    const topUps = await many(() => h.wallet.topUp({ userId: a, seatSessionId: seatA, amountCents: 2_000, idempotencyKey: topUpKey }));
    expect(topUps.filter((r) => !r.replayed)).toHaveLength(1);

    const handId = uid();
    const deltas = [{ seatSessionId: seatA, deltaCents: -4_000 }, { seatSessionId: seatB, deltaCents: 4_000 }];
    const hands = await many(() => h.wallet.settleHand({ tableId, handId, deltas }));
    expect(hands.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(hands.map((r) => r.transferId)).size).toBe(1);

    const cashOuts = await many(() => h.wallet.cashOut({ seatSessionId: seatA, amountCents: 8_000 }));
    expect(cashOuts.filter((r) => !r.replayed)).toHaveLength(1);

    const grantKey = uid();
    const grants = await many(() => h.wallet.grantPlayMoney({ userId: a, amountCents: 5_000, idempotencyKey: grantKey }));
    expect(grants.filter((r) => !r.replayed)).toHaveLength(1);

    expect((await h.wallet.getBalance(a)).usd).toMatchObject({ availableCents: 16_000, atTablesCents: 0 });
    expect((await h.wallet.getBalance(a)).play.availableCents).toBe(5_000);
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(14_000);
    expect((await h.wallet.getTableEscrow(tableId))?.handsSettled).toBe(1);
  });

  it('many hands, top-ups and a cash-out on one table at once: every chip is accounted for', async () => {
    const tableId = uid();
    const seats: { userId: string; seatSessionId: string }[] = [];
    for (let i = 0; i < 6; i += 1) {
      const userId = uid();
      const seatSessionId = uid();
      await fundPlay(h, userId, 200_000);
      await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 100_000, currency: 'PLAY' });
      seats.push({ userId, seatSessionId });
    }
    // 60 hands: in hand i, seat (i mod 6) pays 100 to each of the two seats after it. Stacks cannot run out.
    const expected = new Map(seats.map((s) => [s.seatSessionId, 100_000]));
    const hands = Array.from({ length: 60 }, (_, i) => {
      const loser = seats[i % 6]!;
      const w1 = seats[(i + 1) % 6]!;
      const w2 = seats[(i + 2) % 6]!;
      expected.set(loser.seatSessionId, expected.get(loser.seatSessionId)! - 200);
      expected.set(w1.seatSessionId, expected.get(w1.seatSessionId)! + 100);
      expected.set(w2.seatSessionId, expected.get(w2.seatSessionId)! + 100);
      return {
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId: loser.seatSessionId, deltaCents: -200 },
          { seatSessionId: w1.seatSessionId, deltaCents: 100 },
          { seatSessionId: w2.seatSessionId, deltaCents: 100 },
        ],
      };
    });
    const topUps = seats.slice(0, 3).map((s, i) => {
      expected.set(s.seatSessionId, expected.get(s.seatSessionId)! + 5_000);
      return h.wallet.topUp({ userId: s.userId, seatSessionId: s.seatSessionId, amountCents: 5_000, idempotencyKey: `top_up:${s.seatSessionId}:${i}` });
    });
    // A seventh player sits down while all of this is going on.
    const late = { userId: uid(), seatSessionId: uid() };
    await fundPlay(h, late.userId, 50_000);
    expected.set(late.seatSessionId, 50_000);

    await Promise.all([
      ...hands.map((hand) => h.wallet.settleHand(hand)),
      ...topUps,
      h.wallet.buyIn({ userId: late.userId, tableId, seatSessionId: late.seatSessionId, amountCents: 50_000, currency: 'PLAY' }),
    ]);

    const escrow = await h.wallet.getTableEscrow(tableId);
    expect(escrow?.handsSettled).toBe(60);
    expect(escrow?.totalCents).toBe(600_000 + 15_000 + 50_000);
    for (const seat of escrow?.seats ?? []) expect(seat.balanceCents).toBe(expected.get(seat.seatSessionId));
    const report = await h.wallet.reconcile({
      tables: [{ tableId, seats: [...expected].map(([seatSessionId, stackCents]) => ({ seatSessionId, stackCents })) }],
    });
    expect(report.discrepancies).toEqual([]);

    // Everyone leaves at once.
    await Promise.all([...expected].map(([seatSessionId, stackCents]) => h.wallet.cashOut({ seatSessionId, amountCents: stackCents })));
    expect((await h.wallet.getTableEscrow(tableId))?.totalCents).toBe(0);
    let total = 0;
    for (const s of [...seats, late]) total += (await h.wallet.getBalance(s.userId)).play.availableCents;
    expect(total).toBe(6 * 200_000 + 50_000);
  });

  it('players at two tables settling against each other in opposite directions do not deadlock', async () => {
    const users = [uid(), uid()] as const;
    const tables = [uid(), uid()] as const;
    const seat: Record<string, string> = {};
    for (const userId of users) {
      await fundPlay(h, userId, 400_000);
      for (const tableId of tables) {
        const seatSessionId = uid();
        seat[`${userId}:${tableId}`] = seatSessionId;
        await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 200_000, currency: 'PLAY' });
      }
    }
    const tasks: Promise<unknown>[] = [];
    for (let i = 0; i < 40; i += 1) {
      const tableId = tables[i % 2]!;
      const [winner, loser] = i % 4 < 2 ? [users[0], users[1]] : [users[1], users[0]];
      tasks.push(
        h.wallet.settleHand({
          tableId,
          handId: uid(),
          deltas: [
            { seatSessionId: seat[`${winner}:${tableId}`]!, deltaCents: 500 },
            { seatSessionId: seat[`${loser}:${tableId}`]!, deltaCents: -500 },
          ],
        }),
      );
    }
    await Promise.all(tasks);
    for (const tableId of tables) {
      const escrow = await h.wallet.getTableEscrow(tableId);
      expect(escrow?.totalCents).toBe(400_000);
      expect(escrow?.handsSettled).toBe(20);
      // Each player won ten and lost ten hands at each table.
      expect(escrow?.seats.map((s) => s.balanceCents)).toEqual([200_000, 200_000]);
    }
  });

  it('parallel withdrawals cannot reserve more than the balance', async () => {
    const userId = uid();
    await fundUsd(h, userId, 10_000);
    const drafts = await Promise.all(
      Array.from({ length: 12 }, () => h.wallet.startWithdrawal({ userId, amountCents: 3_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() })),
    );
    const { ok, errors } = await settled(drafts.map((d) => h.wallet.confirmWithdrawal({ withdrawalId: d.withdrawal.id, userId, quoteVersion: 1 })));
    expect(ok).toHaveLength(3);
    for (const e of errors) expect(e).toBeInstanceOf(InsufficientFundsError);
    expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 1_000, pendingWithdrawalCents: 9_000 });
    expect(h.mock.calls.filter((c) => c.op === 'createPayout' && drafts.some((d) => d.withdrawal.id === c.idempotencyKey))).toHaveLength(3);
  });

  it('parallel deposits respect a deposit limit', async () => {
    const userId = uid();
    await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 10_000 });
    const drafts = await Promise.all(
      Array.from({ length: 10 }, () => h.wallet.startDeposit({ userId, amountCents: 4_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: uid() })),
    );
    const { ok, errors } = await settled(drafts.map((d) => h.wallet.confirmDeposit({ depositId: d.deposit.id, userId, quoteVersion: 1 })));
    expect(ok).toHaveLength(2);
    expect(errors).toHaveLength(8);
    for (const e of errors) expect(e).toBeInstanceOf(LimitExceededError);
    expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(8_000);
    expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily).toMatchObject({ usedCents: 8_000, remainingCents: 2_000 });
  });

  it('parallel faucet grants respect the daily cap', async () => {
    const userId = uid();
    const { ok, errors } = await settled(Array.from({ length: 30 }, () => h.wallet.grantPlayMoney({ userId, amountCents: 400_000, idempotencyKey: uid() })));
    expect(ok).toHaveLength(2);
    for (const e of errors) expect(e).toBeInstanceOf(LimitExceededError);
    expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(800_000);
  });

  it('one webhook delivered ten times at once, and ten approvals of one adjustment, apply once', async () => {
    const userId = uid();
    const { deposit } = await h.wallet.startDeposit({ userId, amountCents: 20_000, rail: 'pay_by_bank', methodRef: 'tok_bank_1', idempotencyKey: uid() });
    await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
    const event = { processor: h.mock.name, eventId: uid(), type: 'deposit.returned' as const, objectId: deposit.id };
    const results = await Promise.all(Array.from({ length: 10 }, () => h.wallet.handleProcessorEvent(event)));
    expect(results.filter((r) => r.outcome === 'applied')).toHaveLength(1);
    expect(results.filter((r) => r.outcome === 'duplicate')).toHaveLength(9);
    expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, owedCents: 0 });
    expect(await countRows(db, 'ledger_transfer', `kind = 'deposit_return' AND cause_id = $1`, [deposit.id])).toBe(1);

    const adj = await h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 700, reason: 'goodwill', actor: admin(), idempotencyKey: uid() });
    const approvals = await Promise.all(Array.from({ length: 10 }, () => h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'ok' })));
    expect(new Set(approvals.map((a) => a.transferId)).size).toBe(1);
    expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(700);
  });

  it('first-time users created by many requests at once get exactly one wallet each', async () => {
    const userId = uid();
    await Promise.all([
      ...Array.from({ length: 10 }, () => h.wallet.grantPlayMoney({ userId, amountCents: 1_000, idempotencyKey: uid() })),
      ...Array.from({ length: 5 }, () => h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 5_000 })),
      ...Array.from({ length: 5 }, () => h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: false, actor: admin(), reason: 'no-op' })),
    ]);
    expect(await countRows(db, 'wallet_user', 'user_id = $1', [userId])).toBe(1);
    expect(await countRows(db, 'wallet_account', `owner_ref = $1 AND kind = 'player_cash'`, [userId])).toBe(2);
    expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(10_000);
  });
});
