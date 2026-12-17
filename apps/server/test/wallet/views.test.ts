import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import { ValidationError } from '../../src/wallet';
import { admin, fundPlay, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

/** Balance and paginated transaction history. */
describe('balance and history', () => {
  let db: Db;
  let h: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    h = realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, playMoney: { grantCents: 1_000_000, dailyCapCents: 100_000_000 } } });
  });

  afterAll(async () => {
    await db.close();
  });

  it('a user the wallet has never seen has a zero balance and an empty history, and reading creates nothing', async () => {
    const userId = uid();
    const zero = { availableCents: 0, atTablesCents: 0, pendingWithdrawalCents: 0, heldCents: 0, unclearedCents: 0, withdrawableCents: 0, owedCents: 0, frozen: false };
    expect(await h.wallet.getBalance(userId)).toEqual({ userId, suspended: false, usd: { currency: 'USD', ...zero }, play: { currency: 'PLAY', ...zero } });
    expect(await h.wallet.listTransactions({ userId })).toEqual({ items: [], nextCursor: null });
    expect(await h.wallet.listOpenSeats(userId)).toEqual([]);
    expect(await h.wallet.listHolds(userId)).toEqual([]);
    expect(await h.wallet.getTableEscrow(uid())).toBeNull();
    expect(await h.wallet.getDeposit(uid())).toBeNull();
    expect(await h.wallet.getWithdrawal(uid())).toBeNull();
    expect(await h.wallet.getAdjustment(uid())).toBeNull();
    expect((await db.query('SELECT 1 FROM wallet_account WHERE owner_ref = $1', [userId])).rows).toHaveLength(0);
    expect((await db.query('SELECT 1 FROM wallet_user WHERE user_id = $1', [userId])).rows).toHaveLength(0);
    await expect(h.wallet.getBalance('not-a-uuid')).rejects.toBeInstanceOf(ValidationError);
  });

  it('breaks the balance down by where the money is', async () => {
    const userId = uid();
    await fundUsd(h, userId, 50_000);
    await fundUsd(h, userId, 20_000, 'pay_by_bank', 'tok_bank_1');
    await fundPlay(h, userId, 9_000);
    const usdSeat = uid();
    await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: usdSeat, amountCents: 10_000, currency: 'USD' });
    await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 4_000, currency: 'PLAY' });
    await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 5_000, reason: 'check', actor: admin(), idempotencyKey: uid() });
    const { withdrawal } = await h.wallet.startWithdrawal({ userId, amountCents: 15_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
    await h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 });

    const balance = await h.wallet.getBalance(userId);
    expect(balance.usd).toEqual({
      currency: 'USD',
      availableCents: 40_000, // 70,000 - 10,000 at a table - 5,000 held - 15,000 being withdrawn
      atTablesCents: 10_000,
      pendingWithdrawalCents: 15_000,
      heldCents: 5_000,
      unclearedCents: 20_000,
      withdrawableCents: 20_000,
      owedCents: 0,
      frozen: false,
    });
    expect(balance.play).toMatchObject({ availableCents: 5_000, atTablesCents: 4_000, withdrawableCents: 0 });
    // Everything the player owns adds up to everything that came in.
    const { usd } = balance;
    expect(usd.availableCents + usd.atTablesCents + usd.pendingWithdrawalCents + usd.heldCents).toBe(70_000);
    expect(await h.wallet.listOpenSeats(userId)).toHaveLength(2);
  });

  it('lists history newest first and pages through it without gaps or repeats', async () => {
    const userId = uid();
    await fundPlay(h, userId, 100_000);
    const expected: { kind: string; amountCents: number }[] = [{ kind: 'play_grant', amountCents: 100_000 }];
    let balance = 100_000;
    const balances = [balance];
    for (let i = 1; i <= 12; i += 1) {
      const seatSessionId = uid();
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: i * 100, currency: 'PLAY' });
      expected.push({ kind: 'buy_in', amountCents: -i * 100 });
      balances.push((balance -= i * 100));
      if (i % 3 === 0) {
        await h.wallet.cashOut({ seatSessionId, amountCents: i * 100 });
        expected.push({ kind: 'cash_out', amountCents: i * 100 });
        balances.push((balance += i * 100));
      }
      h.clock.advanceMinutes(1);
    }
    expected.reverse();
    balances.reverse();

    const all = await h.wallet.listTransactions({ userId, currency: 'PLAY', limit: 200 });
    expect(all.nextCursor).toBeNull();
    expect(all.items.map((i) => ({ kind: i.kind, amountCents: i.amountCents }))).toEqual(expected);
    expect(all.items.map((i) => i.balanceAfterCents)).toEqual(balances);
    expect(all.items.every((i) => i.currency === 'PLAY')).toBe(true);
    expect(all.items[0]?.balanceAfterCents).toBe((await h.wallet.getBalance(userId)).play.availableCents);

    // Page through five at a time.
    const paged: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const page = await h.wallet.listTransactions({ userId, currency: 'PLAY', limit: 5, ...(cursor !== null ? { before: cursor } : {}) });
      expect(page.items.length).toBeLessThanOrEqual(5);
      paged.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor !== null && pages < 20);
    expect(pages).toBe(Math.ceil(expected.length / 5));
    expect(paged).toEqual(all.items.map((i) => i.id));
    expect(new Set(paged).size).toBe(paged.length);

    // An exact fit has no next page.
    const exact = await h.wallet.listTransactions({ userId, currency: 'PLAY', limit: expected.length });
    expect(exact.nextCursor).toBeNull();
    const oneShort = await h.wallet.listTransactions({ userId, currency: 'PLAY', limit: expected.length - 1 });
    expect(oneShort.nextCursor).toBe(oneShort.items[oneShort.items.length - 1]?.id);

    // Filter by kind; the default currency is USD.
    const cashOuts = await h.wallet.listTransactions({ userId, currency: 'PLAY', kinds: ['cash_out'] });
    expect(cashOuts.items.map((i) => i.amountCents)).toEqual([1_200, 900, 600, 300]);
    expect(cashOuts.items.every((i) => i.causeType === 'seat_session')).toBe(true);

    // Leave kinds out: with every table move excluded only the grant is left, and the limit counts what remains.
    const noTables = await h.wallet.listTransactions({ userId, currency: 'PLAY', excludeKinds: ['buy_in', 'top_up', 'cash_out'] });
    expect(noTables.items.map((i) => i.kind)).toEqual(['play_grant']);
    expect(noTables.nextCursor).toBeNull();
    const noBuyIns = await h.wallet.listTransactions({ userId, currency: 'PLAY', excludeKinds: ['buy_in'], limit: 3 });
    expect(noBuyIns.items.map((i) => i.kind)).toEqual(['cash_out', 'cash_out', 'cash_out']);
    expect(noBuyIns.nextCursor).not.toBeNull();
    expect((await h.wallet.listTransactions({ userId })).items).toEqual([]);
  });

  it('shows only the user\'s own cash movements: hands at a table are not listed one by one', async () => {
    const a = uid();
    const b = uid();
    await fundPlay(h, a, 10_000);
    await fundPlay(h, b, 10_000);
    const tableId = uid();
    const seatA = uid();
    const seatB = uid();
    await h.wallet.buyIn({ userId: a, tableId, seatSessionId: seatA, amountCents: 10_000, currency: 'PLAY' });
    await h.wallet.buyIn({ userId: b, tableId, seatSessionId: seatB, amountCents: 10_000, currency: 'PLAY' });
    for (let i = 0; i < 5; i += 1) {
      await h.wallet.settleHand({ tableId, handId: uid(), deltas: [{ seatSessionId: seatA, deltaCents: 500 }, { seatSessionId: seatB, deltaCents: -500 }] });
    }
    await h.wallet.cashOut({ seatSessionId: seatA, amountCents: 12_500 });
    const history = await h.wallet.listTransactions({ userId: a, currency: 'PLAY' });
    expect(history.items.map((i) => [i.kind, i.amountCents])).toEqual([
      ['cash_out', 12_500],
      ['buy_in', -10_000],
      ['play_grant', 10_000],
    ]);
    expect((await h.wallet.listTransactions({ userId: b, currency: 'PLAY' })).items).toHaveLength(2);
  });

  it('validates paging input', async () => {
    const userId = uid();
    await expect(h.wallet.listTransactions({ userId, limit: 0 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.listTransactions({ userId, limit: 201 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.listTransactions({ userId, limit: 2.5 })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.listTransactions({ userId, before: "1; DROP TABLE ledger_entry" })).rejects.toBeInstanceOf(ValidationError);
    await expect(h.wallet.listTransactions({ userId, currency: 'EUR' as 'USD' })).rejects.toBeInstanceOf(ValidationError);
  });
});
