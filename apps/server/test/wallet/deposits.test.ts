import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import {
  DuplicateError,
  ForbiddenError,
  InsufficientFundsError,
  InvalidStateError,
  LimitExceededError,
  MockPaymentAdapter,
  NotEligibleError,
  NotFoundError,
  SuspendedError,
  ValidationError,
  computeFee,
  type EligibilityGate,
} from '../../src/wallet';
import { accountBalance, admin, countRows, expectBooksBalanced, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

/** The deposit state machine: draft, blocked, submitted, authorized, credited, credited_held, failed, returned, disputed, refunded. */
describe('deposits', () => {
  let db: Db;
  let h: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    h = realMoneyWallet(db);
  });

  afterEach(async () => {
    await expectBooksBalanced(h);
  });

  afterAll(async () => {
    await db.close();
  });

  const clearing = (name: string): Promise<number> => accountBalance(db, 'processor', name, 'processor_clearing', 'USD');
  const feeRevenue = (): Promise<number> => accountBalance(db, 'system', 'system', 'fee_revenue', 'USD');
  const statuses = async (wallet: Harness['wallet'], id: string): Promise<string[]> =>
    (await wallet.getStatusHistory('deposit', id)).map((e) => e.to);

  async function draft(hh: Harness, userId: string, amountCents: number, rail: 'card' | 'pay_by_bank' | 'apple_pay' = 'card') {
    return hh.wallet.startDeposit({ userId, amountCents, rail, methodRef: 'tok_card_1', idempotencyKey: `dep-${uid()}` });
  }

  describe('quotes and fees', () => {
    it('quotes zero fees by default', () => {
      expect(h.wallet.quote({ direction: 'deposit', rail: 'card', amountCents: 10_000 })).toEqual({
        direction: 'deposit',
        method: 'card',
        amountCents: 10_000,
        feeCents: 0,
        totalCents: 10_000,
        netCents: 10_000,
        feeScheduleVersion: 1,
        expectedArrival: 'Instant',
      });
      expect(h.wallet.quote({ direction: 'withdrawal', speed: 'instant', amountCents: 10_000 })).toMatchObject({
        feeCents: 0,
        totalCents: 10_000,
        netCents: 10_000,
      });
    });

    it('computes percentage plus flat with a minimum, rounding half up', () => {
      expect(computeFee({ flatCents: 30, bps: 290, minCents: 0 }, 10_000)).toBe(320);
      expect(computeFee({ flatCents: 0, bps: 100, minCents: 50 }, 1_000)).toBe(50);
      expect(computeFee({ flatCents: 0, bps: 100, minCents: 50 }, 100_000)).toBe(1_000);
      expect(computeFee({ flatCents: 0, bps: 150, minCents: 0 }, 1_050)).toBe(16); // 15.75
      expect(computeFee({ flatCents: 0, bps: 150, minCents: 0 }, 1_033)).toBe(15); // 15.495
      expect(computeFee({ flatCents: 0, bps: 25, minCents: 0 }, 1_000)).toBe(3); // 2.5 rounds up
      expect(computeFee({ flatCents: 0, bps: 0, minCents: 0 }, 123_456)).toBe(0);
      expect(() => h.wallet.quote({ direction: 'deposit', rail: 'card', amountCents: 0 })).toThrow(ValidationError);
    });

    it('charges exactly the quoted fee, as its own ledger transfer', async () => {
      const fees = realMoneyWallet(db, {
        config: { fees: { version: 7, deposit: { card: { flatCents: 30, bps: 290, minCents: 0 } } } },
      });
      const userId = uid();
      const feeBefore = await feeRevenue();
      const { deposit, quote } = await draft(fees, userId, 10_000);
      expect(quote).toMatchObject({ amountCents: 10_000, feeCents: 320, totalCents: 10_320, netCents: 10_000, feeScheduleVersion: 7 });
      expect(quote).toEqual(fees.wallet.quote({ direction: 'deposit', rail: 'card', amountCents: 10_000 }));

      const result = await fees.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
      expect(result.deposit).toMatchObject({ status: 'credited', amountCents: 10_000, feeCents: 320 });
      // The processor was asked for amount + fee; the wallet got the amount; the fee went to fee revenue.
      expect(fees.mock.calls).toEqual([{ op: 'createDeposit', idempotencyKey: deposit.id, amountCents: 10_320 }]);
      expect((await fees.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);
      expect((await feeRevenue()) - feeBefore).toBe(320);
      expect(await clearing(fees.mock.name)).toBe(-10_320);

      const history = await fees.wallet.listTransactions({ userId });
      expect(history.items.map((i) => [i.kind, i.amountCents, i.balanceAfterCents])).toEqual([
        ['deposit_fee', -320, 10_000],
        ['deposit', 10_320, 10_320],
      ]);
    });
  });

  describe('happy path', () => {
    it('draft -> submitted -> authorized -> credited', async () => {
      const userId = uid();
      const before = await clearing(h.mock.name);
      const { deposit, quote } = await draft(h, userId, 25_000);
      expect(deposit).toMatchObject({ status: 'draft', amountCents: 25_000, feeCents: 0, rail: 'card', currency: 'USD', userId });
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(0);

      const result = await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
      expect(result.coolOffOffered).toBe(false);
      expect(result.deposit).toMatchObject({ status: 'credited', processor: h.mock.name, failureCode: null });
      expect(result.deposit.processorRef).toBe(h.mock.refFor(deposit.id));
      expect(result.deposit.creditedAt).not.toBeNull();
      expect(result.deposit.clearedAt).not.toBeNull();

      expect(await statuses(h.wallet, deposit.id)).toEqual(['draft', 'submitted', 'authorized', 'credited']);
      const balance = await h.wallet.getBalance(userId);
      expect(balance.usd).toMatchObject({ availableCents: 25_000, withdrawableCents: 25_000, unclearedCents: 0 });
      // The processor now owes us the money: its clearing account went down by the same amount.
      expect((await clearing(h.mock.name)) - before).toBe(-25_000);
    });

    it('never stores or returns the payment method token outside the deposit row', async () => {
      const userId = uid();
      const token = `tok_secret_${uid()}`;
      const { deposit, quote } = await h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: token, idempotencyKey: uid() });
      const result = await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
      expect(JSON.stringify(result)).not.toContain(token);
      expect(JSON.stringify(h.mock.calls)).not.toContain(token);
      expect(JSON.stringify(await h.wallet.listAuditLog({ subjectUserId: userId }))).not.toContain(token);
      for (const table of ['ledger_transfer', 'audit_log', 'payment_status_event', 'payment_attempt']) {
        const rows = await db.query(`SELECT * FROM ${table}`);
        expect(JSON.stringify(rows.rows)).not.toContain(token);
      }
    });

    it('startDeposit is idempotent on its key', async () => {
      const userId = uid();
      const key = `dep-${uid()}`;
      const first = await h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: key });
      const retry = await h.wallet.startDeposit({ userId, amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: key });
      expect(retry.deposit.id).toBe(first.deposit.id);
      expect(await countRows(db, 'deposit', 'idempotency_key = $1', [key])).toBe(1);
      await expect(
        h.wallet.startDeposit({ userId, amountCents: 5_001, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: key }),
      ).rejects.toBeInstanceOf(DuplicateError);
      await expect(
        h.wallet.startDeposit({ userId: uid(), amountCents: 5_000, rail: 'card', methodRef: 'tok_card_1', idempotencyKey: key }),
      ).rejects.toBeInstanceOf(DuplicateError);
    });

    it('confirming twice, or five times at once, charges and credits once', async () => {
      const userId = uid();
      const { deposit, quote } = await draft(h, userId, 8_000);
      const input = { depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion };
      const results = await Promise.all(Array.from({ length: 5 }, () => h.wallet.confirmDeposit(input)));
      for (const r of results) expect(r.deposit.status).toBe('credited');
      const again = await h.wallet.confirmDeposit(input);
      expect(again.deposit.status).toBe('credited');
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(8_000);
      expect(await countRows(db, 'ledger_transfer', `cause_type = 'deposit' AND cause_id = $1`, [deposit.id])).toBe(1);
      // The mock is idempotent per key, like a real processor: one charge reference was issued.
      expect(new Set(h.mock.calls.filter((c) => c.idempotencyKey === deposit.id).map((c) => c.amountCents))).toEqual(new Set([8_000]));
    });

    it("refuses another user's deposit id", async () => {
      const { deposit, quote } = await draft(h, uid(), 5_000);
      await expect(
        h.wallet.confirmDeposit({ depositId: deposit.id, userId: uid(), quoteVersion: quote.feeScheduleVersion }),
      ).rejects.toBeInstanceOf(NotFoundError);
      expect((await h.wallet.getDeposit(deposit.id))?.status).toBe('draft');
    });

    it('offers a time-out after rapid repeat deposits', async () => {
      const userId = uid();
      const offered: boolean[] = [];
      for (let i = 0; i < 3; i += 1) {
        const { deposit, quote } = await draft(h, userId, 2_000);
        offered.push((await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion })).coolOffOffered);
        h.clock.advanceMinutes(5);
      }
      expect(offered).toEqual([false, false, true]);
      h.clock.advanceMinutes(61);
      const { deposit, quote } = await draft(h, userId, 2_000);
      expect((await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion })).coolOffOffered).toBe(false);
    });
  });

  describe('blocked: the guard fails, nothing is charged', () => {
    it('validates the request before a draft exists', async () => {
      const userId = uid();
      const base = { userId, rail: 'card' as const, methodRef: 'tok', idempotencyKey: uid() };
      await expect(h.wallet.startDeposit({ ...base, amountCents: 999 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.startDeposit({ ...base, amountCents: 10.5 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.startDeposit({ ...base, amountCents: 5_000, methodRef: '' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.startDeposit({ ...base, amountCents: 5_000, rail: 'wire' as 'card' })).rejects.toBeInstanceOf(ValidationError);
      const capped = realMoneyWallet(db, { config: { cashier: { maxDepositCents: 50_000, depositRails: ['card'] } } });
      await expect(capped.wallet.startDeposit({ ...base, amountCents: 50_001 })).rejects.toBeInstanceOf(LimitExceededError);
      await expect(capped.wallet.startDeposit({ ...base, amountCents: 5_000, rail: 'pay_by_bank' })).rejects.toBeInstanceOf(ValidationError);
      expect(await countRows(db, 'deposit', 'user_id = $1', [userId])).toBe(0);
    });

    it('quote expired', async () => {
      const userId = uid();
      const { deposit } = await draft(h, userId, 5_000);
      const calls = h.mock.calls.length;
      await expect(h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 99 })).rejects.toMatchObject({
        code: 'invalid_state',
        details: { reason: 'quote_expired', depositId: deposit.id },
      });
      expect(await h.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'blocked', failureCode: 'quote_expired' });
      expect(await statuses(h.wallet, deposit.id)).toEqual(['draft', 'blocked']);
      expect(h.mock.calls.length).toBe(calls);
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      // A blocked deposit stays blocked: confirming again does not charge.
      const again = await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(again.deposit.status).toBe('blocked');
      expect(h.mock.calls.length).toBe(calls);
    });

    it('a quote made under an older fee schedule cannot be confirmed', async () => {
      const userId = uid();
      const { deposit, quote } = await draft(h, userId, 5_000);
      // The fee schedule is changed (new version) between quote and confirm.
      const newer = realMoneyWallet(db, { adapters: h.adapters, config: { fees: { version: 2 } } });
      await expect(
        newer.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion }),
      ).rejects.toBeInstanceOf(InvalidStateError);
      expect((await h.wallet.getDeposit(deposit.id))?.failureCode).toBe('quote_expired');
    });

    it('not eligible: the gate refuses, or fails', async () => {
      const refusing: EligibilityGate = { check: async () => ({ allowed: false, reasonCode: 'location_not_allowed' }) };
      const refused = realMoneyWallet(db, { gate: refusing });
      const userId = uid();
      const a = await draft(refused, userId, 5_000);
      await expect(
        refused.wallet.confirmDeposit({ depositId: a.deposit.id, userId, quoteVersion: 1 }),
      ).rejects.toMatchObject({ code: 'not_eligible', details: { reasonCode: 'location_not_allowed' } });
      expect(await refused.wallet.getDeposit(a.deposit.id)).toMatchObject({ status: 'blocked', failureCode: 'not_eligible:location_not_allowed' });
      expect(refused.mock.calls).toHaveLength(0);

      // A gate that throws refuses: fail closed.
      const broken: EligibilityGate = {
        check: async () => {
          throw new Error('identity service is down');
        },
      };
      const closed = realMoneyWallet(db, { gate: broken });
      const b = await draft(closed, userId, 5_000);
      await expect(closed.wallet.confirmDeposit({ depositId: b.deposit.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(NotEligibleError);
      expect((await closed.wallet.getDeposit(b.deposit.id))?.failureCode).toBe('not_eligible:eligibility_check_failed');
      expect(closed.mock.calls).toHaveLength(0);
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(0);
    });

    it('suspended between draft and confirm', async () => {
      const userId = uid();
      const { deposit } = await draft(h, userId, 5_000);
      await h.wallet.setSuspended({ userId, suspended: true, actor: admin(), reason: 'under review' });
      const calls = h.mock.calls.length;
      await expect(h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(SuspendedError);
      expect(await h.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'blocked', failureCode: 'suspended' });
      expect(h.mock.calls.length).toBe(calls);
    });

    it('no processor supports the method', async () => {
      const cardOnly = new MockPaymentAdapter({ name: `cardonly-${uid().slice(0, 8)}`, rails: ['card'] });
      const hh = realMoneyWallet(db, { adapters: [cardOnly] });
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000, 'pay_by_bank');
      await expect(hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(InvalidStateError);
      expect(await hh.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'blocked', failureCode: 'no_processor' });
      expect(cardOnly.calls).toHaveLength(0);
    });
  });

  describe('failure', () => {
    it('declined -> failed, nothing credited', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.deposit = 'decline';
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000);
      const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(result.deposit).toMatchObject({ status: 'failed', failureCode: 'mock_declined', processor: hh.mock.name });
      expect(await statuses(hh.wallet, deposit.id)).toEqual(['draft', 'submitted', 'failed']);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      expect(await countRows(db, 'ledger_transfer', `cause_id = $1`, [deposit.id])).toBe(0);
      expect(await clearing(hh.mock.name)).toBe(0);
      // A failed deposit does not count against a later limit and can simply be tried again as a new deposit.
      hh.mock.deposit = 'authorize';
      await fundUsd(hh, userId, 5_000);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(5_000);
    });

    it('a declined-event for a submitted deposit fails it; a later one is a no-op', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.deposit = 'unknown_not_taken';
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000);
      expect((await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).deposit.status).toBe('submitted');
      const applied = await hh.wallet.handleProcessorEvent({
        processor: hh.mock.name,
        eventId: uid(),
        type: 'deposit.declined',
        objectId: deposit.id,
        code: 'insufficient_funds',
      });
      expect(applied).toMatchObject({ outcome: 'applied', status: 'failed', objectType: 'deposit', objectId: deposit.id });
      expect(await hh.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'failed', failureCode: 'insufficient_funds' });
      const again = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.declined', objectId: deposit.id });
      expect(again.outcome).toBe('noop');
    });
  });

  describe('processor fail-over', () => {
    const pair = (first: ConstructorParameters<typeof MockPaymentAdapter>[0], second: ConstructorParameters<typeof MockPaymentAdapter>[0]) => {
      const a = new MockPaymentAdapter({ name: `primary-${uid().slice(0, 8)}`, ...first });
      const b = new MockPaymentAdapter({ name: `backup-${uid().slice(0, 8)}`, ...second });
      return { a, b, hh: realMoneyWallet(db, { adapters: [a, b] }) };
    };

    it('fails over to the next processor when the first is certainly unavailable', async () => {
      const { a, b, hh } = pair({ deposit: 'unavailable' }, {});
      const userId = uid();
      const { deposit } = await draft(hh, userId, 12_000);
      const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(result.deposit).toMatchObject({ status: 'credited', processor: b.name });
      expect(a.callCount('createDeposit')).toBe(1);
      expect(b.callCount('createDeposit')).toBe(1);
      expect(await clearing(a.name)).toBe(0);
      expect(await clearing(b.name)).toBe(-12_000);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(12_000);
      const attempts = await db.query<{ attempt_no: number; processor: string; status: string }>(
        `SELECT attempt_no, processor, status FROM payment_attempt WHERE object_type = 'deposit' AND object_id = $1 ORDER BY attempt_no`,
        [deposit.id],
      );
      expect(attempts.rows).toEqual([
        { attempt_no: 1, processor: a.name, status: 'unavailable' },
        { attempt_no: 2, processor: b.name, status: 'authorized' },
      ]);
    });

    it('skips processors that do not support the method', async () => {
      const { a, b, hh } = pair({ rails: ['pay_by_bank'] }, {});
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000, 'card');
      const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(result.deposit.processor).toBe(b.name);
      expect(a.calls).toHaveLength(0);
    });

    it('fails the deposit when every processor is unavailable', async () => {
      const { a, b, hh } = pair({ deposit: 'unavailable' }, { deposit: 'unavailable' });
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000);
      const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(result.deposit).toMatchObject({ status: 'failed', failureCode: 'processor_unavailable' });
      expect(a.callCount('createDeposit')).toBe(1);
      expect(b.callCount('createDeposit')).toBe(1);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
    });

    it('does not fail over after a decline', async () => {
      const { b, hh } = pair({ deposit: 'decline' }, {});
      const userId = uid();
      const { deposit } = await draft(hh, userId, 5_000);
      expect((await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).deposit.status).toBe('failed');
      expect(b.calls).toHaveLength(0);
    });

    it('never fails over when the outcome is unknown: the player could be charged twice', async () => {
      for (const behaviour of ['unknown_taken', 'throw'] as const) {
        const { a, b, hh } = pair({ deposit: behaviour }, {});
        const userId = uid();
        const { deposit } = await draft(hh, userId, 5_000);
        const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
        expect(result.deposit.status).toBe('submitted');
        expect(b.calls).toHaveLength(0);
        // Confirming again does not send a second charge either.
        await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
        expect(a.callCount('createDeposit')).toBe(1);
        expect(b.calls).toHaveLength(0);
        expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      }
    });
  });

  describe('unknown outcome', () => {
    const mine = <T extends { objectId: string }>(list: T[], id: string): T | undefined => list.find((x) => x.objectId === id);

    it('charged but the answer was lost: stays submitted, then reconcilePending credits it', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.deposit = 'unknown_taken';
      const userId = uid();
      const { deposit } = await draft(hh, userId, 9_000);
      const result = await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      // Never shown as failed while the outcome is unknown.
      expect(result.deposit).toMatchObject({ status: 'submitted', failureCode: null });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);

      const report = await hh.wallet.reconcilePending();
      expect(mine(report.resolved, deposit.id)).toEqual({ objectType: 'deposit', objectId: deposit.id, status: 'credited' });
      expect(await hh.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'credited', processor: hh.mock.name });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(9_000);
      expect(await statuses(hh.wallet, deposit.id)).toEqual(['draft', 'submitted', 'authorized', 'credited']);
      // Running it again changes nothing.
      const second = await hh.wallet.reconcilePending();
      expect(mine(second.resolved, deposit.id)).toBeUndefined();
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(9_000);
    });

    it('not charged: reconcilePending fails it once the processor says it never saw it', async () => {
      for (const behaviour of ['unknown_not_taken', 'throw'] as const) {
        const hh = realMoneyWallet(db);
        hh.mock.deposit = behaviour;
        const userId = uid();
        const { deposit } = await draft(hh, userId, 9_000);
        expect((await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).deposit.status).toBe('submitted');
        const report = await hh.wallet.reconcilePending();
        expect(mine(report.resolved, deposit.id)?.status).toBe('failed');
        expect(await hh.wallet.getDeposit(deposit.id)).toMatchObject({ status: 'failed', failureCode: 'not_taken' });
        expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      }
    });

    it('a processor event settles an unknown outcome', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.deposit = 'unknown_taken';
      const userId = uid();
      const { deposit } = await draft(hh, userId, 9_000);
      await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      const eventId = uid();
      const event = { processor: hh.mock.name, eventId, type: 'deposit.authorized' as const, objectId: deposit.id, processorRef: 'ref-from-webhook' };
      const applied = await hh.wallet.handleProcessorEvent(event);
      expect(applied).toEqual({ outcome: 'applied', objectType: 'deposit', objectId: deposit.id, status: 'credited', accountReviewRecommended: false });
      // The same webhook delivered again, and the same fact under a new event id: neither credits twice.
      expect((await hh.wallet.handleProcessorEvent(event)).outcome).toBe('duplicate');
      expect((await hh.wallet.handleProcessorEvent({ ...event, eventId: uid() })).outcome).toBe('noop');
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(9_000);
      expect(await hh.wallet.getDeposit(deposit.id)).toMatchObject({ processorRef: 'ref-from-webhook' });
      // And an event can find the deposit by the processor's own reference.
      const byRef = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.authorized', processorRef: 'ref-from-webhook' });
      expect(byRef).toMatchObject({ outcome: 'noop', objectId: deposit.id });
    });

    it('a late authorization after we concluded "not taken" credits the player', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.deposit = 'unknown_not_taken';
      const userId = uid();
      const { deposit } = await draft(hh, userId, 9_000);
      await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      await hh.wallet.reconcilePending();
      expect((await hh.wallet.getDeposit(deposit.id))?.status).toBe('failed');
      const late = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.authorized', objectId: deposit.id, processorRef: 'late-1' });
      expect(late).toMatchObject({ outcome: 'applied', status: 'credited' });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(9_000);
      expect(await statuses(hh.wallet, deposit.id)).toEqual(['draft', 'submitted', 'failed', 'authorized', 'credited']);
    });
  });

  describe('processor events: validation', () => {
    it('rejects events that cannot be matched or do not fit', async () => {
      const userId = uid();
      const { deposit } = await draft(h, userId, 5_000);
      const base = { processor: h.mock.name, eventId: uid(), objectId: deposit.id };
      // A draft was never sent to a processor.
      await expect(h.wallet.handleProcessorEvent({ ...base, type: 'deposit.authorized' })).rejects.toBeInstanceOf(InvalidStateError);
      await expect(h.wallet.handleProcessorEvent({ ...base, type: 'deposit.authorized', objectId: uid() })).rejects.toBeInstanceOf(NotFoundError);
      await expect(h.wallet.handleProcessorEvent({ processor: h.mock.name, eventId: uid(), type: 'deposit.cleared' })).rejects.toBeInstanceOf(ValidationError);
      await expect(
        h.wallet.handleProcessorEvent({ ...base, type: 'deposit.exploded' as 'deposit.cleared' }),
      ).rejects.toBeInstanceOf(ValidationError);

      await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      // A processor that never handled this deposit cannot change it.
      await expect(
        h.wallet.handleProcessorEvent({ processor: 'some-other-processor', eventId: uid(), type: 'deposit.returned', objectId: deposit.id }),
      ).rejects.toBeInstanceOf(InvalidStateError);
      // 'declined' after it was credited makes no sense.
      await expect(h.wallet.handleProcessorEvent({ ...base, type: 'deposit.declined' })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await h.wallet.getDeposit(deposit.id))?.status).toBe('credited');
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(5_000);
      // None of the refused events was recorded, so a correct redelivery is still possible.
      expect(await countRows(db, 'processor_event', 'object_id = $1', [deposit.id])).toBe(0);
    });
  });

  describe('bank deposits: credited_held until cleared', () => {
    it('is playable at once but not withdrawable until the processor reports it cleared', async () => {
      const userId = uid();
      const { deposit } = await draft(h, userId, 30_000, 'pay_by_bank');
      const result = await h.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      expect(result.deposit).toMatchObject({ status: 'credited_held', clearedAt: null });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 30_000, unclearedCents: 30_000, withdrawableCents: 0 });

      // Playable: a buy-in works.
      const seatSessionId = uid();
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 10_000, currency: 'USD' });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, atTablesCents: 10_000, withdrawableCents: 0 });
      await h.wallet.cashOut({ seatSessionId, amountCents: 10_000 });

      const cleared = await h.wallet.handleProcessorEvent({ processor: h.mock.name, eventId: uid(), type: 'deposit.cleared', objectId: deposit.id });
      expect(cleared).toMatchObject({ outcome: 'applied', status: 'credited' });
      expect((await h.wallet.getDeposit(deposit.id))?.clearedAt).not.toBeNull();
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 30_000, unclearedCents: 0, withdrawableCents: 30_000 });
      expect(await statuses(h.wallet, deposit.id)).toEqual(['draft', 'submitted', 'authorized', 'credited_held', 'credited']);
      expect((await h.wallet.handleProcessorEvent({ processor: h.mock.name, eventId: uid(), type: 'deposit.cleared', objectId: deposit.id })).outcome).toBe('noop');
    });

    it('holdBankDepositsUntilCleared = false credits bank deposits as cleared', async () => {
      const hh = realMoneyWallet(db, { config: { cashier: { holdBankDepositsUntilCleared: false } } });
      const userId = uid();
      const { deposit } = await draft(hh, userId, 30_000, 'pay_by_bank');
      expect((await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 })).deposit.status).toBe('credited');
      expect((await hh.wallet.getBalance(userId)).usd.withdrawableCents).toBe(30_000);
    });
  });

  describe('returned (a bank transfer that bounces after credit)', () => {
    it('takes the money back when the wallet still holds it', async () => {
      const hh = realMoneyWallet(db);
      const userId = uid();
      const { deposit } = await draft(hh, userId, 30_000, 'pay_by_bank');
      await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: 1 });
      const result = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.returned', objectId: deposit.id });
      expect(result).toMatchObject({ outcome: 'applied', status: 'returned', accountReviewRecommended: false });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, owedCents: 0, frozen: false, unclearedCents: 0 });
      expect(await clearing(hh.mock.name)).toBe(0);
      expect(await statuses(hh.wallet, deposit.id)).toEqual(['draft', 'submitted', 'authorized', 'credited_held', 'returned']);
      expect((await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.returned', objectId: deposit.id })).outcome).toBe('noop');
    });

    it('books the shortfall as owed and freezes the wallet when the money was already used', async () => {
      const hh = realMoneyWallet(db, {
        config: { fees: { version: 3, deposit: { pay_by_bank: { flatCents: 100, bps: 0, minCents: 0 } } } },
      });
      const userId = uid();
      const feeBefore = await feeRevenue();
      const { deposit, quote } = await draft(hh, userId, 30_000, 'pay_by_bank');
      await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
      expect((await feeRevenue()) - feeBefore).toBe(100);
      const seatSessionId = uid();
      await hh.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 18_000, currency: 'USD' });

      const result = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.returned', objectId: deposit.id });
      expect(result).toMatchObject({ outcome: 'applied', status: 'returned', accountReviewRecommended: true });
      // 12,000 was still in the wallet and is taken back; 18,000 is at a table and becomes a debt. The fee is given back.
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, atTablesCents: 18_000, owedCents: 18_000, frozen: true });
      expect(await clearing(hh.mock.name)).toBe(0);
      expect((await feeRevenue()) - feeBefore).toBe(0);
      const audit = await hh.wallet.listAuditLog({ subjectUserId: userId });
      expect(audit.some((a) => a.action === 'wallet.freeze' && a.actorType === 'system')).toBe(true);

      // The chips come back at cash-out but cannot leave the frozen wallet.
      await hh.wallet.cashOut({ seatSessionId, amountCents: 18_000 });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 18_000, withdrawableCents: 0, frozen: true });
      await expect(hh.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toMatchObject({
        code: 'wallet_frozen',
      });
    });
  });

  describe('chargebacks: disputed', () => {
    async function creditedCard(hh: Harness, amountCents: number): Promise<{ userId: string; depositId: string }> {
      const userId = uid();
      const depositId = await fundUsd(hh, userId, amountCents);
      return { userId, depositId };
    }
    const event = (hh: Harness, depositId: string, type: 'deposit.chargeback_opened' | 'deposit.chargeback_won' | 'deposit.chargeback_lost', eventId = uid()) =>
      hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId, type, objectId: depositId });

    it('opened: the disputed amount is held and the account is flagged for review', async () => {
      const hh = realMoneyWallet(db);
      const { userId, depositId } = await creditedCard(hh, 10_000);
      const opened = await event(hh, depositId, 'deposit.chargeback_opened');
      expect(opened).toMatchObject({ outcome: 'applied', status: 'disputed', accountReviewRecommended: true });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, heldCents: 10_000, owedCents: 10_000, withdrawableCents: 0 });
      // The processor took the money back pending the dispute.
      expect(await clearing(hh.mock.name)).toBe(0);
      const holds = await hh.wallet.listHolds(userId);
      expect(holds).toHaveLength(1);
      expect(holds[0]).toMatchObject({ status: 'active', amountCents: 10_000, reasonCode: 'chargeback', depositId });
      expect((await hh.wallet.listAuditLog({ objectType: 'deposit', objectId: depositId })).map((a) => a.action)).toContain('deposit.chargeback_opened');
      expect((await event(hh, depositId, 'deposit.chargeback_opened')).outcome).toBe('noop');
      // A disputed deposit cannot be refunded.
      await expect(hh.wallet.refundDeposit({ depositId, actor: admin(), reason: 'asked' })).rejects.toBeInstanceOf(InvalidStateError);
    });

    it('won: the hold is released and the deposit is credited again', async () => {
      const hh = realMoneyWallet(db);
      const { userId, depositId } = await creditedCard(hh, 10_000);
      await event(hh, depositId, 'deposit.chargeback_opened');
      const won = await event(hh, depositId, 'deposit.chargeback_won');
      expect(won).toMatchObject({ outcome: 'applied', status: 'credited', accountReviewRecommended: false });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, heldCents: 0, owedCents: 0, frozen: false });
      expect(await clearing(hh.mock.name)).toBe(-10_000);
      expect((await hh.wallet.listHolds(userId))[0]?.status).toBe('released');
      expect(await statuses(hh.wallet, depositId)).toEqual(['draft', 'submitted', 'authorized', 'credited', 'disputed', 'credited']);
      expect((await event(hh, depositId, 'deposit.chargeback_won')).outcome).toBe('noop');

      // A second dispute on the same deposit runs through its own ledger keys.
      await event(hh, depositId, 'deposit.chargeback_opened');
      await event(hh, depositId, 'deposit.chargeback_lost');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, heldCents: 0, owedCents: 0 });
      expect((await hh.wallet.getDeposit(depositId))?.status).toBe('refunded');
    });

    it('lost: the held funds settle the debt', async () => {
      const hh = realMoneyWallet(db);
      const { userId, depositId } = await creditedCard(hh, 10_000);
      await fundUsd(hh, userId, 2_500);
      await event(hh, depositId, 'deposit.chargeback_opened');
      const lost = await event(hh, depositId, 'deposit.chargeback_lost');
      expect(lost).toMatchObject({ outcome: 'applied', status: 'refunded', accountReviewRecommended: false });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 2_500, heldCents: 0, owedCents: 0, frozen: false });
      expect(await clearing(hh.mock.name)).toBe(-2_500);
      expect((await hh.wallet.listHolds(userId))[0]?.status).toBe('forfeited');
      expect((await event(hh, depositId, 'deposit.chargeback_lost')).outcome).toBe('noop');
      // A forfeited hold cannot be released back to the player.
      const holdId = (await hh.wallet.listHolds(userId))[0]!.id;
      await expect(hh.wallet.releaseHold({ holdId, actor: admin(), reason: 'oops' })).rejects.toBeInstanceOf(InvalidStateError);
    });

    it('lost after the money was spent: the shortfall stays owed and the wallet is frozen', async () => {
      const hh = realMoneyWallet(db);
      const { userId, depositId } = await creditedCard(hh, 10_000);
      await hh.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 7_000, currency: 'USD' });
      await event(hh, depositId, 'deposit.chargeback_opened');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, heldCents: 3_000, atTablesCents: 7_000 });
      const lost = await event(hh, depositId, 'deposit.chargeback_lost');
      expect(lost).toMatchObject({ status: 'refunded', accountReviewRecommended: true });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, heldCents: 0, owedCents: 7_000, frozen: true });
    });

    it('events may arrive out of order: a refused event is applied when redelivered', async () => {
      const hh = realMoneyWallet(db);
      const { userId, depositId } = await creditedCard(hh, 10_000);
      const wonEventId = uid();
      await expect(event(hh, depositId, 'deposit.chargeback_won', wonEventId)).rejects.toBeInstanceOf(InvalidStateError);
      await event(hh, depositId, 'deposit.chargeback_opened');
      const redelivered = await event(hh, depositId, 'deposit.chargeback_won', wonEventId);
      expect(redelivered).toMatchObject({ outcome: 'applied', status: 'credited' });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);
    });
  });

  describe('refunds', () => {
    it('refunded: the wallet is debited and the processor returns the money (fee included)', async () => {
      const hh = realMoneyWallet(db, { config: { fees: { version: 4, deposit: { card: { flatCents: 0, bps: 300, minCents: 0 } } } } });
      const userId = uid();
      const feeBefore = await feeRevenue();
      const { deposit, quote } = await draft(hh, userId, 10_000);
      await hh.wallet.confirmDeposit({ depositId: deposit.id, userId, quoteVersion: quote.feeScheduleVersion });
      const actor = admin();
      const refunded = await hh.wallet.refundDeposit({ depositId: deposit.id, actor, reason: 'duplicate charge reported by player' });
      expect(refunded).toMatchObject({ status: 'refunded', refundStatus: 'accepted' });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      expect(await clearing(hh.mock.name)).toBe(0);
      expect((await feeRevenue()) - feeBefore).toBe(0);
      expect(hh.mock.calls.filter((c) => c.op === 'refund')).toEqual([{ op: 'refund', idempotencyKey: `refund:${deposit.id}:1`, amountCents: 10_300 }]);
      expect(await statuses(hh.wallet, deposit.id)).toEqual(['draft', 'submitted', 'authorized', 'credited', 'refunded']);

      const audit = await hh.wallet.listAuditLog({ objectType: 'deposit', objectId: deposit.id });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ action: 'deposit.refund', actorType: 'admin', actorId: actor.id, reason: 'duplicate charge reported by player', subjectUserId: userId });

      // Asking again is a no-op: no second refund is sent.
      const again = await hh.wallet.refundDeposit({ depositId: deposit.id, actor: admin(), reason: 'again' });
      expect(again).toMatchObject({ status: 'refunded', refundStatus: 'accepted' });
      expect(hh.mock.callCount('refund')).toBe(1);
    });

    it('reverses the debit when the processor rejects the refund, and a later try works', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.refundBehaviour = 'reject';
      const userId = uid();
      const depositId = await fundUsd(hh, userId, 10_000);
      const result = await hh.wallet.refundDeposit({ depositId, actor: admin(), reason: 'support approved' });
      expect(result).toMatchObject({ status: 'credited', refundStatus: null });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);
      expect(await clearing(hh.mock.name)).toBe(-10_000);
      expect(await statuses(hh.wallet, depositId)).toEqual(['draft', 'submitted', 'authorized', 'credited', 'refunded', 'credited']);
      const kinds = (await hh.wallet.listTransactions({ userId })).items.map((i) => i.kind);
      expect(kinds).toEqual(['refund_reversal', 'refund', 'deposit']);
      expect((await hh.wallet.listAuditLog({ objectType: 'deposit', objectId: depositId })).map((a) => a.action)).toEqual([
        'deposit.refund_reversed',
        'deposit.refund',
      ]);

      hh.mock.refundBehaviour = 'accept';
      const second = await hh.wallet.refundDeposit({ depositId, actor: admin(), reason: 'second try' });
      expect(second).toMatchObject({ status: 'refunded', refundStatus: 'accepted' });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      expect(hh.mock.calls.filter((c) => c.op === 'refund').map((c) => c.idempotencyKey)).toEqual([`refund:${depositId}:1`, `refund:${depositId}:2`]);
    });

    it('keeps the debit and flags the refund when the processor outcome is unknown', async () => {
      const hh = realMoneyWallet(db);
      hh.mock.refundBehaviour = 'throw';
      const userId = uid();
      const depositId = await fundUsd(hh, userId, 10_000);
      const result = await hh.wallet.refundDeposit({ depositId, actor: admin(), reason: 'support approved' });
      expect(result).toMatchObject({ status: 'refunded', refundStatus: 'unknown' });
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(0);
      const report = await hh.wallet.reconcilePending();
      expect(report.needsAttention.find((n) => n.objectId === depositId)).toMatchObject({ objectType: 'deposit' });
    });

    it('needs an admin, a reason, a credited deposit, and the money still in the wallet', async () => {
      const userId = uid();
      const depositId = await fundUsd(h, userId, 10_000);
      await expect(h.wallet.refundDeposit({ depositId, actor: { type: 'user', id: userId }, reason: 'mine' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.refundDeposit({ depositId, actor: { type: 'system' }, reason: 'auto' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.refundDeposit({ depositId, actor: admin(), reason: '  ' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.refundDeposit({ depositId: uid(), actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);

      const { deposit } = await draft(h, userId, 5_000);
      await expect(h.wallet.refundDeposit({ depositId: deposit.id, actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(InvalidStateError);

      // The player moved the money to a table: a refund would overdraw the wallet, so it is refused and nothing changes.
      const seatSessionId = uid();
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId, amountCents: 4_000, currency: 'USD' });
      const refundCalls = h.mock.callCount('refund');
      await expect(h.wallet.refundDeposit({ depositId, actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(InsufficientFundsError);
      expect((await h.wallet.getDeposit(depositId))?.status).toBe('credited');
      expect(h.mock.callCount('refund')).toBe(refundCalls);
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 6_000, atTablesCents: 4_000 });
    });
  });
});
