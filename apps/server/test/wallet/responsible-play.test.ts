import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import { ExcludedError, InvalidStateError, LimitExceededError, SuspendedError, ValidationError } from '../../src/wallet';
import { admin, expectBooksBalanced, fundPlay, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

const DAY = 86_400_000;

/** Deposit limits, time-outs, self-exclusion and suspension. */
describe('responsible play', () => {
  let db: Db;

  beforeAll(async () => {
    db = await migratedDb();
  });

  afterAll(async () => {
    await db.close();
  });

  /** A fresh service with its own clock, so tests can move time freely. No withdrawal review. */
  const wallet = (config: Record<string, unknown> = {}): Harness =>
    realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, playMoney: { grantCents: 1_000_000, dailyCapCents: 100_000_000 }, ...config } });

  let last: Harness | null = null;
  const fresh = (config: Record<string, unknown> = {}): Harness => {
    last = wallet(config);
    return last;
  };
  afterEach(async () => {
    if (last !== null) await expectBooksBalanced(last);
  });

  async function deposit(h: Harness, userId: string, amountCents: number): Promise<string> {
    return fundUsd(h, userId, amountCents);
  }

  /** Try a deposit that is expected to be refused; returns the error and the deposit's stored state. */
  async function refusedDeposit(h: Harness, userId: string, amountCents: number) {
    const { deposit: draft } = await h.wallet.startDeposit({ userId, amountCents, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: uid() });
    const calls = h.mock.callCount('createDeposit');
    let error: unknown = null;
    try {
      await h.wallet.confirmDeposit({ depositId: draft.id, userId, quoteVersion: 1 });
    } catch (err) {
      error = err;
    }
    expect(h.mock.callCount('createDeposit')).toBe(calls);
    return { error, stored: await h.wallet.getDeposit(draft.id) };
  }

  describe('deposit limits', () => {
    it('daily limit: blocks the deposit that would exceed it, over a rolling 24 hours', async () => {
      const h = fresh();
      const userId = uid();
      const set = await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 5_000 });
      expect(set).toMatchObject({ outcome: 'applied', limit: { window: 'daily', amountCents: 5_000, usedCents: 0, remainingCents: 5_000, pending: null } });
      expect(set.effectiveAt).toEqual(h.clock.now());

      await deposit(h, userId, 3_000);
      const refused = await refusedDeposit(h, userId, 2_001);
      expect(refused.error).toBeInstanceOf(LimitExceededError);
      expect(refused.error).toMatchObject({
        code: 'limit_exceeded',
        details: { limit: 'deposit', window: 'daily', limitCents: 5_000, usedCents: 3_000, remainingCents: 2_000 },
      });
      expect(refused.stored).toMatchObject({ status: 'blocked', failureCode: 'limit_exceeded' });
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(3_000);

      // Exactly up to the limit is fine.
      await deposit(h, userId, 2_000);
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily).toMatchObject({ usedCents: 5_000, remainingCents: 0 });
      expect((await refusedDeposit(h, userId, 1_000)).error).toBeInstanceOf(LimitExceededError);

      // 23 hours later the window still covers both deposits; just after 24 hours it does not.
      h.clock.advanceHours(23);
      expect((await refusedDeposit(h, userId, 1_000)).error).toBeInstanceOf(LimitExceededError);
      h.clock.advanceHours(1);
      h.clock.advanceMinutes(1);
      await deposit(h, userId, 5_000);
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);
    });

    it('weekly and monthly limits use rolling 7 and 30 day windows, and all limits apply together', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'weekly', amountCents: 10_000 });
      await h.wallet.setDepositLimit({ userId, window: 'monthly', amountCents: 25_000 });

      await deposit(h, userId, 6_000); // day 0
      h.clock.advanceDays(3);
      const weekly = await refusedDeposit(h, userId, 4_001); // day 3: 6,000 + 4,001 > 10,000
      expect(weekly.error).toMatchObject({ code: 'limit_exceeded', details: { window: 'weekly', usedCents: 6_000 } });
      await deposit(h, userId, 4_000); // day 3: week is now full
      h.clock.advanceDays(4);
      h.clock.advanceMinutes(1); // day 7: the day-0 deposit left the weekly window
      await deposit(h, userId, 6_000);
      h.clock.advanceDays(7); // day 14: weekly window is empty again, month holds 16,000
      await deposit(h, userId, 9_000); // month: 25,000
      h.clock.advanceDays(8); // day 22: weekly empty, month still full
      const monthly = await refusedDeposit(h, userId, 1_000);
      expect(monthly.error).toMatchObject({ code: 'limit_exceeded', details: { window: 'monthly', limitCents: 25_000, usedCents: 25_000, remainingCents: 0 } });
      h.clock.advanceDays(8);
      h.clock.advanceMinutes(2); // day 30: the day-0 deposit left the monthly window
      await deposit(h, userId, 6_000);
      expect((await refusedDeposit(h, userId, 1_000)).error).toBeInstanceOf(LimitExceededError);

      const status = await h.wallet.getResponsiblePlayStatus(userId);
      expect(status.limits.daily).toMatchObject({ amountCents: null, remainingCents: null });
      expect(status.limits.weekly).toMatchObject({ amountCents: 10_000, usedCents: 6_000 });
      expect(status.limits.monthly).toMatchObject({ amountCents: 25_000, usedCents: 25_000 });
    });

    it('a decrease takes effect immediately', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 10_000 });
      await deposit(h, userId, 4_000);
      const lowered = await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 5_000 });
      expect(lowered).toMatchObject({ outcome: 'applied', limit: { amountCents: 5_000, usedCents: 4_000, remainingCents: 1_000, pending: null } });
      expect(lowered.effectiveAt).toEqual(h.clock.now());
      // In force for the very next deposit.
      expect((await refusedDeposit(h, userId, 1_001)).error).toBeInstanceOf(LimitExceededError);
      await deposit(h, userId, 1_000);
      // Lowering below what is already used is allowed; nothing more can be deposited.
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 1_000 });
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily).toMatchObject({ amountCents: 1_000, usedCents: 5_000, remainingCents: 0 });
      expect((await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 1_000 })).outcome).toBe('unchanged');
    });

    it('an increase waits out the cooling period and then needs the player to confirm', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 3_000 });
      const start = h.clock.now();
      const raised = await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 8_000 });
      expect(raised.outcome).toBe('pending');
      expect(raised.effectiveAt).toEqual(new Date(start.getTime() + DAY));
      // The old limit stays in force.
      expect(raised.limit).toMatchObject({ amountCents: 3_000, pending: { newAmountCents: 8_000, confirmable: false } });
      expect((await refusedDeposit(h, userId, 3_001)).error).toBeInstanceOf(LimitExceededError);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(InvalidStateError);

      h.clock.advanceHours(23);
      h.clock.advanceMinutes(59);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toMatchObject({ code: 'invalid_state' });
      h.clock.advanceMinutes(1);
      // The cooling period is over, but the limit does not rise by itself.
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily).toMatchObject({ amountCents: 3_000, pending: { newAmountCents: 8_000, confirmable: true } });
      expect((await refusedDeposit(h, userId, 3_001)).error).toBeInstanceOf(LimitExceededError);

      const confirmed = await h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' });
      expect(confirmed).toMatchObject({ amountCents: 8_000, pending: null });
      await deposit(h, userId, 8_000);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(InvalidStateError);
    });

    it('removing a limit is treated as an increase', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'weekly', amountCents: 5_000 });
      const removal = await h.wallet.setDepositLimit({ userId, window: 'weekly', amountCents: null });
      expect(removal).toMatchObject({ outcome: 'pending', limit: { amountCents: 5_000, pending: { newAmountCents: null } } });
      expect((await refusedDeposit(h, userId, 5_001)).error).toBeInstanceOf(LimitExceededError);
      h.clock.advanceHours(24);
      expect(await h.wallet.confirmDepositLimitIncrease({ userId, window: 'weekly' })).toMatchObject({ amountCents: null, remainingCents: null, pending: null });
      await deposit(h, userId, 50_000);
      // No limit and none requested: nothing to do.
      expect((await h.wallet.setDepositLimit({ userId, window: 'weekly', amountCents: null })).outcome).toBe('unchanged');
    });

    it('a pending increase can be cancelled, is replaced by a newer request, and is dropped by a decrease', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 3_000 });
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 8_000 });
      expect((await h.wallet.cancelDepositLimitIncrease({ userId, window: 'daily' })).pending).toBeNull();
      h.clock.advanceHours(25);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(InvalidStateError);

      // A newer request restarts the cooling period.
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 8_000 });
      h.clock.advanceHours(20);
      const replaced = await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 9_000 });
      expect(replaced.effectiveAt).toEqual(new Date(h.clock.now().getTime() + DAY));
      h.clock.advanceHours(5);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(InvalidStateError);

      // A decrease applies at once and drops the pending increase.
      const lowered = await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 2_000 });
      expect(lowered).toMatchObject({ outcome: 'applied', limit: { amountCents: 2_000, pending: null } });
      h.clock.advanceHours(48);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily.amountCents).toBe(2_000);
    });

    it('validates the window and the range', async () => {
      const h = fresh();
      const userId = uid();
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 999 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 10_000_001 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 50.5 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'yearly' as 'daily', amountCents: 5_000 })).rejects.toBeInstanceOf(ValidationError);
      expect((await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 1_000 })).outcome).toBe('applied');
      expect((await h.wallet.setDepositLimit({ userId, window: 'monthly', amountCents: 10_000_000 })).outcome).toBe('applied');
    });

    it('counts deposits net of paid withdrawals by default, and gross when configured', async () => {
      const net = fresh();
      net.mock.payout = 'pay';
      const userId = uid();
      await net.wallet.setDepositLimit({ userId, window: 'weekly', amountCents: 10_000 });
      await deposit(net, userId, 10_000);
      expect((await refusedDeposit(net, userId, 1_000)).error).toBeInstanceOf(LimitExceededError);
      const { withdrawal } = await net.wallet.startWithdrawal({ userId, amountCents: 4_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect((await net.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 })).status).toBe('paid');
      expect((await net.wallet.getResponsiblePlayStatus(userId)).limits.weekly).toMatchObject({ usedCents: 6_000, remainingCents: 4_000 });
      await deposit(net, userId, 4_000);
      expect((await refusedDeposit(net, userId, 1_000)).error).toBeInstanceOf(LimitExceededError);

      const gross = fresh({ responsiblePlay: { depositLimitNetOfWithdrawals: false } });
      gross.mock.payout = 'pay';
      const other = uid();
      await gross.wallet.setDepositLimit({ userId: other, window: 'weekly', amountCents: 10_000 });
      await deposit(gross, other, 10_000);
      const wd = await gross.wallet.startWithdrawal({ userId: other, amountCents: 4_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await gross.wallet.confirmWithdrawal({ withdrawalId: wd.withdrawal.id, userId: other, quoteVersion: 1 });
      expect((await refusedDeposit(gross, other, 1_000)).error).toBeInstanceOf(LimitExceededError);
    });

    it('declined and failed deposits do not use up the limit', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 5_000 });
      h.mock.enqueueDeposit('decline');
      const { deposit: declined } = await h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect((await h.wallet.confirmDeposit({ depositId: declined.id, userId, quoteVersion: 1 })).deposit.status).toBe('failed');
      await deposit(h, userId, 5_000);
    });
  });

  describe('time-out (cool-off)', () => {
    it('blocks deposits and buy-ins until it ends, then lifts by itself', async () => {
      const h = fresh();
      const userId = uid();
      await deposit(h, userId, 20_000);
      await fundPlay(h, userId, 50_000);
      const seatSessionId = uid();
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 5_000, currency: 'USD' });

      const start = h.clock.now();
      const restriction = await h.wallet.startCoolOff({ userId, duration: '4h' });
      expect(restriction).toMatchObject({ type: 'cool_off', origin: 'player', userId });
      expect(restriction.endsAt).toEqual(new Date(start.getTime() + 4 * 3_600_000));

      const refused = await refusedDeposit(h, userId, 2_000);
      expect(refused.error).toBeInstanceOf(ExcludedError);
      expect(refused.error).toMatchObject({ code: 'excluded', details: { restriction: 'cool_off', permanent: false, endsAt: restriction.endsAt?.toISOString() } });
      expect(refused.stored).toMatchObject({ status: 'blocked', failureCode: 'excluded' });
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'PLAY' })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.topUp({ userId, seatSessionId, amountCents: 1_000, idempotencyKey: uid() })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 1_000, idempotencyKey: uid() })).rejects.toBeInstanceOf(ExcludedError);

      const status = await h.wallet.getResponsiblePlayStatus(userId);
      expect(status).toMatchObject({ blocked: true, selfExclusion: { active: false } });
      expect(status.coolOffEndsAt).toEqual(restriction.endsAt);

      // Chips already at the table still settle and cash out.
      await h.wallet.cashOut({ seatSessionId, amountCents: 5_000 });

      h.clock.advanceHours(3);
      h.clock.advanceMinutes(59);
      expect((await refusedDeposit(h, userId, 2_000)).error).toBeInstanceOf(ExcludedError);
      h.clock.advanceMinutes(1);
      await deposit(h, userId, 2_000);
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' });
      expect(await h.wallet.getResponsiblePlayStatus(userId)).toMatchObject({ blocked: false, coolOffEndsAt: null });

      const audit = await h.wallet.listAuditLog({ subjectUserId: userId, objectType: 'account_restriction' });
      expect(audit[0]).toMatchObject({ action: 'responsible_play.cool_off.start', actorType: 'user', actorId: userId });
    });

    it('validates the duration and who may apply it', async () => {
      const h = fresh();
      const userId = uid();
      await expect(h.wallet.startCoolOff({ userId, duration: '2h' as '1h' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.startCoolOff({ userId, duration: '1h', actor: { type: 'user', id: uid() } })).rejects.toBeInstanceOf(ValidationError);
      // Staff may apply one, with a reason.
      await expect(h.wallet.startCoolOff({ userId, duration: '1h', actor: admin() })).rejects.toBeInstanceOf(ValidationError);
      const applied = await h.wallet.startCoolOff({ userId, duration: '1h', actor: admin(), reason: 'player asked support by phone' });
      expect(applied.origin).toBe('operator');
    });
  });

  describe('self-exclusion', () => {
    it('blocks deposits and buy-ins for the whole period, and afterwards until the player acknowledges', async () => {
      const h = fresh();
      const userId = uid();
      await deposit(h, userId, 20_000);
      const start = h.clock.now();
      const restriction = await h.wallet.selfExclude({ userId, period: '24h' });
      expect(restriction).toMatchObject({ type: 'self_exclusion', origin: 'player' });
      expect(restriction.endsAt).toEqual(new Date(start.getTime() + DAY));

      const refused = await refusedDeposit(h, userId, 2_000);
      expect(refused.error).toMatchObject({ code: 'excluded', details: { restriction: 'self_exclusion', permanent: false, awaitingAcknowledgement: false } });
      expect(refused.stored?.failureCode).toBe('excluded');
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'PLAY' })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.grantPlayMoney({ userId, idempotencyKey: uid() })).rejects.toBeInstanceOf(ExcludedError);
      expect(await h.wallet.getResponsiblePlayStatus(userId)).toMatchObject({
        blocked: true,
        selfExclusion: { active: true, permanent: false, endsAt: restriction.endsAt, awaitingAcknowledgement: false },
      });

      // It cannot be ended early.
      await expect(h.wallet.acknowledgeExclusionEnd({ userId })).rejects.toBeInstanceOf(InvalidStateError);
      h.clock.advanceHours(23);
      await expect(h.wallet.acknowledgeExclusionEnd({ userId })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await refusedDeposit(h, userId, 2_000)).error).toBeInstanceOf(ExcludedError);

      // The period is over, but access returns only after the player acknowledges.
      h.clock.advanceHours(2);
      const waiting = await refusedDeposit(h, userId, 2_000);
      expect(waiting.error).toMatchObject({ code: 'excluded', details: { awaitingAcknowledgement: true } });
      expect((await h.wallet.getResponsiblePlayStatus(userId)).selfExclusion).toMatchObject({ active: true, awaitingAcknowledgement: true });

      const after = await h.wallet.acknowledgeExclusionEnd({ userId });
      expect(after).toMatchObject({ blocked: false, selfExclusion: { active: false, permanent: false, endsAt: null } });
      await deposit(h, userId, 2_000);
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' });

      const actions = (await h.wallet.listAuditLog({ subjectUserId: userId })).map((a) => a.action);
      expect(actions).toContain('responsible_play.self_exclusion.start');
      expect(actions).toContain('responsible_play.self_exclusion.acknowledge_end');
    });

    it('each period runs its full length', async () => {
      const h = fresh();
      const days: Record<string, number> = { '24h': 1, '1w': 7, '1m': 31, '6m': 184, '1y': 366 };
      for (const [period, length] of Object.entries(days)) {
        const userId = uid();
        const start = h.clock.now();
        const r = await h.wallet.selfExclude({ userId, period: period as '24h' });
        expect(r.endsAt).toEqual(new Date(start.getTime() + length * DAY));
      }
      await expect(h.wallet.selfExclude({ userId: uid(), period: '2y' as '1y' })).rejects.toBeInstanceOf(ValidationError);
      const limited = fresh({ responsiblePlay: { selfExclusionPeriods: ['6m', '1y', 'permanent'] } });
      await expect(limited.wallet.selfExclude({ userId: uid(), period: '24h' })).rejects.toBeInstanceOf(ValidationError);
    });

    it('a longer exclusion started during a shorter one keeps blocking after the shorter one ends', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.selfExclude({ userId, period: '24h' });
      await h.wallet.selfExclude({ userId, period: '1w' });
      h.clock.advanceDays(2);
      await expect(h.wallet.acknowledgeExclusionEnd({ userId })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await refusedDeposit(h, userId, 2_000)).error).toBeInstanceOf(ExcludedError);
      h.clock.advanceDays(6);
      expect((await h.wallet.acknowledgeExclusionEnd({ userId })).blocked).toBe(false);
    });

    it('permanent self-exclusion never ends and cannot be acknowledged away', async () => {
      const h = fresh();
      const userId = uid();
      await deposit(h, userId, 5_000);
      const r = await h.wallet.selfExclude({ userId, period: 'permanent' });
      expect(r.endsAt).toBeNull();
      h.clock.advanceDays(3_650);
      const refused = await refusedDeposit(h, userId, 2_000);
      expect(refused.error).toMatchObject({ code: 'excluded', details: { permanent: true, endsAt: null } });
      await expect(h.wallet.acknowledgeExclusionEnd({ userId })).rejects.toMatchObject({ code: 'invalid_state', details: { permanent: true } });
      expect(await h.wallet.getResponsiblePlayStatus(userId)).toMatchObject({
        blocked: true,
        selfExclusion: { active: true, permanent: true, endsAt: null, awaitingAcknowledgement: false },
      });
    });

    it('withdrawing an existing balance stays possible during self-exclusion', async () => {
      const h = fresh();
      const userId = uid();
      await deposit(h, userId, 20_000);
      const seatSessionId = uid();
      const tableId = uid();
      await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 8_000, currency: 'USD' });
      await h.wallet.selfExclude({ userId, period: '6m' });

      // The seat is cashed out by the table server, then the whole balance can leave.
      await h.wallet.cashOut({ seatSessionId, amountCents: 8_000 });
      const { withdrawal } = await h.wallet.startWithdrawal({ userId, amountCents: 20_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      const sent = await h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 });
      expect(sent.status).toBe('sent_to_processor');
      await h.wallet.handleProcessorEvent({ processor: h.mock.name, eventId: uid(), type: 'payout.paid', objectId: withdrawal.id });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, pendingWithdrawalCents: 0 });
      // Viewing always works.
      expect((await h.wallet.listTransactions({ userId })).items.length).toBeGreaterThan(0);
    });

    it('withdrawalDuringExclusion = false blocks withdrawals too', async () => {
      const h = fresh({ responsiblePlay: { withdrawalDuringExclusion: false } });
      const userId = uid();
      await deposit(h, userId, 20_000);
      await h.wallet.selfExclude({ userId, period: '1w' });
      const { withdrawal } = await h.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await expect(h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(ExcludedError);
      expect(await h.wallet.getWithdrawal(withdrawal.id)).toMatchObject({ status: 'blocked', failureCode: 'excluded' });
    });

    it('exclusionBlocksPlayMoney = false leaves play money usable', async () => {
      const h = fresh({ responsiblePlay: { exclusionBlocksPlayMoney: false } });
      const userId = uid();
      await h.wallet.selfExclude({ userId, period: '1w' });
      await h.wallet.grantPlayMoney({ userId, amountCents: 5_000, idempotencyKey: uid() });
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'PLAY' });
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(ExcludedError);
    });

    it('limits can be tightened but not loosened while excluded, and a pending increase is dropped', async () => {
      const h = fresh();
      const userId = uid();
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 5_000 });
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 9_000 });
      await h.wallet.selfExclude({ userId, period: '24h' });
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily.pending).toBeNull();

      expect((await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 2_000 })).outcome).toBe('applied');
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 9_000 })).rejects.toBeInstanceOf(ExcludedError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: null })).rejects.toBeInstanceOf(ExcludedError);
      h.clock.advanceHours(30);
      await expect(h.wallet.confirmDepositLimitIncrease({ userId, window: 'daily' })).rejects.toBeInstanceOf(ExcludedError);
    });

    it('staff can apply a self-exclusion at the player\'s request, with a reason and an audit row', async () => {
      const h = fresh();
      const userId = uid();
      const staff = admin();
      await expect(h.wallet.selfExclude({ userId, period: '6m', actor: staff })).rejects.toBeInstanceOf(ValidationError);
      const r = await h.wallet.selfExclude({ userId, period: '6m', actor: staff, reason: 'requested by email' });
      expect(r.origin).toBe('operator');
      const audit = await h.wallet.listAuditLog({ subjectUserId: userId });
      expect(audit[0]).toMatchObject({ action: 'responsible_play.self_exclusion.start', actorType: 'admin', actorId: staff.id, reason: 'requested by email' });
    });
  });

  describe('suspension', () => {
    it('blocks everything except viewing, and lets chips already at a table come home', async () => {
      const h = fresh({ cashier: { reviewRules: ['first_withdrawal'] } });
      const userId = uid();
      await deposit(h, userId, 30_000);
      await fundPlay(h, userId, 10_000);
      const tableId = uid();
      const seatSessionId = uid();
      const opponent = uid();
      const opponentSeat = uid();
      await deposit(h, opponent, 10_000);
      await h.wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 10_000, currency: 'USD' });
      await h.wallet.buyIn({ userId: opponent, tableId, seatSessionId: opponentSeat, amountCents: 10_000, currency: 'USD' });
      const pendingDraft = await h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: uid() });
      const inReview = await h.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect((await h.wallet.confirmWithdrawal({ withdrawalId: inReview.withdrawal.id, userId, quoteVersion: 1 })).status).toBe('in_review');
      await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 50_000 });

      const staff = admin();
      expect(await h.wallet.setSuspended({ userId, suspended: true, actor: staff, reason: 'security review' })).toEqual({ userId, suspended: true });

      // Everything that moves money at the user's request is refused.
      await expect(h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok', idempotencyKey: uid() })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.confirmDeposit({ depositId: pendingDraft.deposit.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok', idempotencyKey: uid() })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.cancelWithdrawal({ withdrawalId: inReview.withdrawal.id, userId })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'PLAY' })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.topUp({ userId, seatSessionId, amountCents: 1_000, idempotencyKey: uid() })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.grantPlayMoney({ userId, amountCents: 1_000, idempotencyKey: uid() })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 60_000 })).rejects.toBeInstanceOf(SuspendedError);
      await expect(h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: null })).rejects.toBeInstanceOf(SuspendedError);
      expect(h.mock.callCount('createPayout')).toBe(0);

      // Viewing works.
      const balance = await h.wallet.getBalance(userId);
      expect(balance.suspended).toBe(true);
      expect(balance.usd).toMatchObject({ availableCents: 15_000, atTablesCents: 10_000, pendingWithdrawalCents: 5_000 });
      expect((await h.wallet.listTransactions({ userId })).items.length).toBeGreaterThan(0);
      expect((await h.wallet.getResponsiblePlayStatus(userId)).limits.daily.amountCents).toBe(50_000);
      expect((await h.wallet.getDeposit(pendingDraft.deposit.id))?.status).toBe('blocked');
      expect(await h.wallet.listOpenSeats(userId)).toHaveLength(1);

      // Protective actions stay possible.
      expect((await h.wallet.setDepositLimit({ userId, window: 'daily', amountCents: 10_000 })).outcome).toBe('applied');
      await h.wallet.selfExclude({ userId, period: '24h' });

      // The hand in progress settles and the seat is cashed out: the books stay whole.
      await h.wallet.settleHand({
        tableId,
        handId: uid(),
        deltas: [
          { seatSessionId, deltaCents: 2_500 },
          { seatSessionId: opponentSeat, deltaCents: -2_500 },
        ],
      });
      await h.wallet.cashOut({ seatSessionId, amountCents: 12_500 });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 27_500, atTablesCents: 0 });

      const audit = await h.wallet.listAuditLog({ subjectUserId: userId, objectType: 'wallet_user' });
      expect(audit.find((a) => a.action === 'account.suspend')).toMatchObject({
        actorType: 'admin',
        actorId: staff.id,
        reason: 'security review',
        before: { suspended: false },
        after: { suspended: true },
      });
    });

    it('lifting the suspension restores access', async () => {
      const h = fresh();
      const userId = uid();
      await deposit(h, userId, 10_000);
      await h.wallet.setSuspended({ userId, suspended: true, actor: admin(), reason: 'check' });
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(SuspendedError);
      await h.wallet.setSuspended({ userId, suspended: false, actor: admin(), reason: 'check passed' });
      expect((await h.wallet.getBalance(userId)).suspended).toBe(false);
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' });
      await deposit(h, userId, 2_000);
      expect((await h.wallet.listAuditLog({ subjectUserId: userId, objectType: 'wallet_user' })).map((a) => a.action)).toEqual(['account.unsuspend', 'account.suspend']);
      // Only an admin (or the system) can suspend, and a reason is required.
      await expect(h.wallet.setSuspended({ userId, suspended: true, actor: { type: 'user', id: userId }, reason: 'x' })).rejects.toMatchObject({ code: 'forbidden' });
      await expect(h.wallet.setSuspended({ userId, suspended: true, actor: admin(), reason: '' })).rejects.toBeInstanceOf(ValidationError);
    });
  });
});
