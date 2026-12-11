import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import {
  ALLOW_ALL_GATE_FOR_TESTS,
  DEFAULT_WALLET_CONFIG,
  DuplicateError,
  LimitExceededError,
  MockPaymentAdapter,
  NotEligibleError,
  RealMoneyDisabledError,
  ValidationError,
  createWalletService,
  type EligibilityGate,
} from '../../src/wallet';
import { admin, countRows, expectBooksBalanced, fundUsd, migratedDb, playMoneyWallet, realMoneyWallet, uid, type Harness } from './helpers';

/** The realMoneyEnabled switch, the play-money faucet, and the factory's safety checks. */
describe('real money off (the default) and play money', () => {
  let db: Db;
  let h: Harness;
  /** Passed to the play-money service to prove it is never called. */
  let idle: MockPaymentAdapter;

  beforeAll(async () => {
    db = await migratedDb();
    idle = new MockPaymentAdapter({ name: 'idle-mock' });
    h = playMoneyWallet(db, { adapters: [idle] });
  });

  afterEach(async () => {
    await expectBooksBalanced(h);
  });

  afterAll(async () => {
    await db.close();
  });

  it('is off by default, with every fee at zero', () => {
    expect(DEFAULT_WALLET_CONFIG.realMoneyEnabled).toBe(false);
    expect(h.wallet.config.realMoneyEnabled).toBe(false);
    expect(h.wallet.config.allowMockAdapters).toBe(false);
    for (const rule of [...Object.values(h.wallet.config.fees.deposit), ...Object.values(h.wallet.config.fees.withdrawal)]) {
      expect(rule).toEqual({ flatCents: 0, bps: 0, minCents: 0 });
    }
    for (const amountCents of [1, 999, 10_000, 123_456_789]) {
      for (const rail of ['card', 'pay_by_bank', 'apple_pay'] as const) {
        expect(h.wallet.quote({ direction: 'deposit', rail, amountCents }).feeCents).toBe(0);
      }
      for (const speed of ['instant', 'standard'] as const) {
        expect(h.wallet.quote({ direction: 'withdrawal', speed, amountCents }).feeCents).toBe(0);
      }
    }
  });

  describe('faucet', () => {
    it('grants play money from the faucet account, idempotently', async () => {
      const userId = uid();
      const key = `grant-${uid()}`;
      const first = await h.wallet.grantPlayMoney({ userId, idempotencyKey: key });
      expect(first).toMatchObject({ replayed: false, amountCents: 1_000_000, balanceCents: 1_000_000, remainingTodayCents: 0 });
      const retry = await h.wallet.grantPlayMoney({ userId, idempotencyKey: key });
      expect(retry).toMatchObject({ replayed: true, transferId: first.transferId, balanceCents: 1_000_000 });
      const balance = await h.wallet.getBalance(userId);
      expect(balance.play).toMatchObject({ availableCents: 1_000_000, withdrawableCents: 0 });
      expect(balance.usd.availableCents).toBe(0);

      const entries = await db.query<{ kind: string; amount_cents: number }>(
        `SELECT a.kind, e.amount_cents FROM ledger_entry e JOIN wallet_account a ON a.id = e.account_id WHERE e.transfer_id = $1 ORDER BY e.amount_cents`,
        [first.transferId],
      );
      expect(entries.rows).toEqual([
        { kind: 'play_money_faucet', amount_cents: -1_000_000 },
        { kind: 'player_cash', amount_cents: 1_000_000 },
      ]);
      const history = await h.wallet.listTransactions({ userId, currency: 'PLAY' });
      expect(history.items).toHaveLength(1);
      expect(history.items[0]).toMatchObject({ kind: 'play_grant', amountCents: 1_000_000, balanceAfterCents: 1_000_000, currency: 'PLAY' });
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 5, idempotencyKey: key })).rejects.toBeInstanceOf(DuplicateError);
    });

    it('enforces the per-user cap over a rolling 24 hours', async () => {
      const userId = uid();
      await h.wallet.grantPlayMoney({ userId, amountCents: 600_000, idempotencyKey: uid() });
      const second = await h.wallet.grantPlayMoney({ userId, amountCents: 400_000, idempotencyKey: uid() });
      expect(second).toMatchObject({ balanceCents: 1_000_000, remainingTodayCents: 0 });
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 1, idempotencyKey: uid() })).rejects.toMatchObject({
        code: 'limit_exceeded',
        details: { limit: 'play_money_daily', limitCents: 1_000_000, usedCents: 1_000_000, remainingCents: 0 },
      });
      // The cap is per user.
      await h.wallet.grantPlayMoney({ userId: uid(), idempotencyKey: uid() });

      h.clock.advanceHours(23);
      await expect(h.wallet.grantPlayMoney({ userId, idempotencyKey: uid() })).rejects.toBeInstanceOf(LimitExceededError);
      h.clock.advanceHours(1);
      h.clock.advanceMinutes(1);
      const next = await h.wallet.grantPlayMoney({ userId, idempotencyKey: uid() });
      expect(next.balanceCents).toBe(2_000_000);
      expect(await countRows(db, 'ledger_transfer', `kind = 'play_grant' AND cause_id = $1`, [userId])).toBe(3);
    });

    it('twenty concurrent grants cannot exceed the cap', async () => {
      const userId = uid();
      const outcomes = await Promise.allSettled(
        Array.from({ length: 20 }, () => h.wallet.grantPlayMoney({ userId, amountCents: 300_000, idempotencyKey: uid() })),
      );
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(3);
      for (const o of outcomes) if (o.status === 'rejected') expect(o.reason).toBeInstanceOf(LimitExceededError);
      expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(900_000);
    });

    it('validates its input', async () => {
      const userId = uid();
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 0, idempotencyKey: uid() })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 1.5, idempotencyKey: uid() })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.grantPlayMoney({ userId, idempotencyKey: '' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.grantPlayMoney({ userId: 'nobody', idempotencyKey: uid() })).rejects.toBeInstanceOf(ValidationError);
    });
  });

  describe('with real money off, the faucet is the only way to fund a wallet', () => {
    it('refuses every real-money operation and never calls a payment adapter', async () => {
      const userId = uid();
      const refused = [
        () => h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok', idempotencyKey: uid() }),
        () => h.wallet.confirmDeposit({ depositId: uid(), userId, quoteVersion: 1 }),
        () => h.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok', idempotencyKey: uid() }),
        () => h.wallet.confirmWithdrawal({ withdrawalId: uid(), userId, quoteVersion: 1 }),
        () => h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' }),
        () => h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 1_000, reason: 'free money', actor: admin(), idempotencyKey: uid() }),
        () => h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 1_000, counterAccount: 'promo_funding', reason: 'promo', actor: admin(), idempotencyKey: uid() }),
        () => h.wallet.refundDeposit({ depositId: uid(), actor: admin(), reason: 'x' }),
        () => h.wallet.approveWithdrawal({ withdrawalId: uid(), actor: admin(), reason: 'x' }),
      ];
      for (const attempt of refused) {
        await expect(attempt()).rejects.toBeInstanceOf(RealMoneyDisabledError);
      }
      expect((await h.wallet.reconcilePending())).toEqual({ resolved: [], stillPending: [], needsAttention: [] });
      expect(idle.calls).toHaveLength(0);
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, atTablesCents: 0 });
    });

    it('holds no USD anywhere after a full play-money session', async () => {
      const a = uid();
      const b = uid();
      await h.wallet.grantPlayMoney({ userId: a, amountCents: 50_000, idempotencyKey: uid() });
      await h.wallet.grantPlayMoney({ userId: b, amountCents: 50_000, idempotencyKey: uid() });
      const tableId = uid();
      const seatA = uid();
      const seatB = uid();
      await h.wallet.buyIn({ userId: a, tableId, seatSessionId: seatA, amountCents: 20_000, currency: 'PLAY' });
      await h.wallet.buyIn({ userId: b, tableId, seatSessionId: seatB, amountCents: 20_000, currency: 'PLAY' });
      await h.wallet.settleHand({ tableId, handId: uid(), deltas: [{ seatSessionId: seatA, deltaCents: 7_000 }, { seatSessionId: seatB, deltaCents: -7_000 }] });
      await h.wallet.cashOut({ seatSessionId: seatA, amountCents: 27_000 });
      await h.wallet.cashOut({ seatSessionId: seatB, amountCents: 13_000 });
      expect((await h.wallet.getBalance(a)).play.availableCents).toBe(57_000);
      expect((await h.wallet.getBalance(b)).play.availableCents).toBe(43_000);

      expect(await countRows(db, 'ledger_transfer', `currency = 'USD'`)).toBe(0);
      expect(await countRows(db, 'wallet_account', `currency = 'USD' AND balance_cents <> 0`)).toBe(0);
      expect(await countRows(db, 'deposit')).toBe(0);
      expect(await countRows(db, 'withdrawal')).toBe(0);
      expect(idle.calls).toHaveLength(0);
    });

    it('play money can never become USD: a table holds one currency', async () => {
      const real = realMoneyWallet(db);
      const userId = uid();
      await fundUsd(real, userId, 10_000);
      await real.wallet.grantPlayMoney({ userId, amountCents: 10_000, idempotencyKey: uid() });
      const tableId = uid();
      await real.wallet.buyIn({ userId, tableId, seatSessionId: uid(), amountCents: 5_000, currency: 'PLAY' });
      await expect(real.wallet.buyIn({ userId, tableId, seatSessionId: uid(), amountCents: 5_000, currency: 'USD' })).rejects.toMatchObject({
        code: 'invalid_state',
        details: { tableCurrency: 'PLAY' },
      });
      expect((await real.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, atTablesCents: 0 });
      // The switch is per service: the play-money service still refuses USD for the same user.
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(RealMoneyDisabledError);
    });

    it('still records what a processor has already done, without calling one', async () => {
      // A deposit left in an unknown state by a service that had real money on.
      const mock = new MockPaymentAdapter({ name: `shared-${uid().slice(0, 8)}`, deposit: 'unknown_taken' });
      const on = realMoneyWallet(db, { adapters: [mock] });
      const userId = uid();
      const { deposit } = await on.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect((await on.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).deposit.status).toBe('submitted');
      const callsBefore = mock.calls.length;

      // Real money is then switched off. The processor's webhook must still be honoured: the player was charged.
      const off = playMoneyWallet(db, { adapters: [mock] });
      expect(await off.wallet.reconcilePending()).toEqual({ resolved: [], stillPending: [], needsAttention: [] });
      const applied = await off.wallet.handleProcessorEvent({ processor: mock.name, eventId: uid(), type: 'deposit.authorized', objectId: deposit.id });
      expect(applied).toMatchObject({ outcome: 'applied', status: 'credited' });
      expect((await off.wallet.getBalance(userId)).usd.availableCents).toBe(5_000);
      expect(mock.calls.length).toBe(callsBefore);
      // The balance is visible but cannot be used or withdrawn while the switch is off.
      await expect(off.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(RealMoneyDisabledError);
    });
  });

  describe('real money on: the eligibility gate', () => {
    it('is asked for USD deposits, withdrawals and buy-ins, and never for play money', async () => {
      const asked: string[] = [];
      let allowBuyIn = true;
      const gate: EligibilityGate = {
        check: async ({ action, userId, amountCents }) => {
          asked.push(`${action}:${amountCents}:${userId.length}`);
          return action === 'buy_in' && !allowBuyIn ? { allowed: false, reasonCode: 'outside_allowed_state' } : { allowed: true };
        },
      };
      const real = realMoneyWallet(db, { gate, config: { cashier: { reviewRules: [] } } });
      const userId = uid();
      await fundUsd(real, userId, 10_000);
      await real.wallet.grantPlayMoney({ userId, amountCents: 10_000, idempotencyKey: uid() });
      await real.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 2_000, currency: 'PLAY' });
      const seatSessionId = uid();
      await real.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 3_000, currency: 'USD' });
      const { withdrawal } = await real.wallet.startWithdrawal({ userId, amountCents: 4_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await real.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 });
      expect(asked).toEqual(['deposit:10000:36', 'buy_in:3000:36', 'withdraw:4000:36']);

      allowBuyIn = false;
      await expect(real.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toMatchObject({
        code: 'not_eligible',
        details: { reasonCode: 'outside_allowed_state' },
      });
      await expect(real.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(NotEligibleError);
      // A retry of the buy-in that already went through still answers, and cash-out is never gated.
      const replay = await real.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 3_000, currency: 'USD' }).catch((e: unknown) => e);
      expect(replay).toBeInstanceOf(DuplicateError); // different table id: not the same request
      await real.wallet.cashOut({ seatSessionId, amountCents: 3_000 });
      expect((await real.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 6_000, atTablesCents: 0, pendingWithdrawalCents: 4_000 });
    });
  });

  describe('createWalletService refuses unsafe configurations', () => {
    const liveLike = (): MockPaymentAdapter => new MockPaymentAdapter({ name: `sandbox-${uid().slice(0, 8)}`, mode: 'sandbox' });

    it('real money needs an eligibility gate and at least one adapter', () => {
      expect(() => createWalletService({ db, config: { realMoneyEnabled: true }, adapters: [liveLike()] })).toThrow(/eligibility gate/);
      expect(() => createWalletService({ db, config: { realMoneyEnabled: true }, gate: ALLOW_ALL_GATE_FOR_TESTS })).toThrow(/at least one payment adapter/);
      expect(() => createWalletService({ db, config: { realMoneyEnabled: true }, gate: ALLOW_ALL_GATE_FOR_TESTS, adapters: [liveLike()] })).not.toThrow();
    });

    it('a mock adapter cannot run with real money unless explicitly allowed', () => {
      const mock = new MockPaymentAdapter({ name: 'mock-x' });
      expect(() => createWalletService({ db, config: { realMoneyEnabled: true }, gate: ALLOW_ALL_GATE_FOR_TESTS, adapters: [liveLike(), mock] })).toThrow(
        /is a mock; it cannot run with real money enabled/,
      );
      expect(() =>
        createWalletService({ db, config: { realMoneyEnabled: true, allowMockAdapters: true }, gate: ALLOW_ALL_GATE_FOR_TESTS, adapters: [mock] }),
      ).not.toThrow();
      // With real money off a mock may be present: it is never called.
      expect(() => createWalletService({ db, adapters: [mock] })).not.toThrow();
    });

    it('adapter names must be unique and non-empty', () => {
      const a = new MockPaymentAdapter({ name: 'same' });
      const b = new MockPaymentAdapter({ name: 'same' });
      expect(() => createWalletService({ db, adapters: [a, b] })).toThrow(ValidationError);
      expect(() => createWalletService({ db, adapters: [new MockPaymentAdapter({ name: '' })] })).toThrow(ValidationError);
    });

    it('validates the configuration', () => {
      expect(() => createWalletService({ db, config: { cashier: { minDepositCents: -1 } } })).toThrow(ValidationError);
      expect(() => createWalletService({ db, config: { fees: { deposit: { card: { bps: 10_001 } } } } })).toThrow(ValidationError);
      expect(() => createWalletService({ db, config: { fees: { deposit: { card: { flatCents: 1.5 } } } } })).toThrow(ValidationError);
      expect(() => createWalletService({ db, config: { rake: { bps: 500 } } as never })).toThrow(/invalid wallet config/);
      expect(() => createWalletService({ db, config: { responsiblePlay: { depositLimitMinCents: 5_000, depositLimitMaxCents: 1_000 } } })).toThrow(ValidationError);
      expect(() => createWalletService({ db, config: { cashier: { minDepositCents: 5_000, maxDepositCents: 1_000 } } })).toThrow(ValidationError);
      // Overrides merge onto the defaults.
      const service = createWalletService({ db, config: { playMoney: { dailyCapCents: 5_000_000 } } });
      expect(service.config.playMoney).toEqual({ grantCents: 1_000_000, dailyCapCents: 5_000_000 });
      expect(service.config.cashier.minDepositCents).toBe(1_000);
    });
  });
});
