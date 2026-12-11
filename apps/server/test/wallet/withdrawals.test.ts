import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import {
  DuplicateError,
  ForbiddenError,
  InsufficientFundsError,
  InvalidStateError,
  MockPaymentAdapter,
  NotFoundError,
  SuspendedError,
  ValidationError,
  WalletFrozenError,
  type EligibilityGate,
  type Withdrawal,
} from '../../src/wallet';
import { accountBalance, admin, countRows, expectBooksBalanced, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

/** The withdrawal state machine: draft, blocked, requested, in_review, sent_to_processor, paid, failed_returned, cancelled, rejected. */
describe('withdrawals', () => {
  let db: Db;
  /** No review rules: withdrawals go straight to the processor. */
  let direct: Harness;
  /** The default review rules. */
  let reviewed: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    direct = realMoneyWallet(db, { config: { cashier: { reviewRules: [] } } });
    reviewed = realMoneyWallet(db);
  });

  afterEach(async () => {
    await expectBooksBalanced(direct);
  });

  afterAll(async () => {
    await db.close();
  });

  const clearing = (name: string): Promise<number> => accountBalance(db, 'processor', name, 'processor_clearing', 'USD');
  const feeRevenue = (): Promise<number> => accountBalance(db, 'system', 'system', 'fee_revenue', 'USD');
  const statuses = async (hh: Harness, id: string): Promise<string[]> => (await hh.wallet.getStatusHistory('withdrawal', id)).map((e) => e.to);

  const noReview = (extra: Record<string, unknown> = {}, adapters?: MockPaymentAdapter[]): Harness =>
    realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, ...extra }, ...(adapters ? { adapters } : {}) });

  async function funded(hh: Harness, amountCents: number): Promise<string> {
    const userId = uid();
    await fundUsd(hh, userId, amountCents);
    return userId;
  }

  async function request(hh: Harness, userId: string, amountCents: number, speed: 'instant' | 'standard' = 'standard', methodRef = 'tok_card_1'): Promise<Withdrawal> {
    const { withdrawal, quote } = await hh.wallet.startWithdrawal({ userId, amountCents, speed, methodRef, idempotencyKey: `wd-${uid()}` });
    return hh.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: quote.feeScheduleVersion });
  }

  describe('happy path', () => {
    it('draft -> requested -> sent_to_processor -> paid', async () => {
      const hh = noReview();
      const userId = await funded(hh, 20_000);
      const { withdrawal, quote } = await hh.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect(withdrawal).toMatchObject({ status: 'draft', amountCents: 5_000, feeCents: 0, speed: 'standard', currency: 'USD', reviewReasons: [] });
      expect(quote).toMatchObject({ direction: 'withdrawal', method: 'standard', amountCents: 5_000, feeCents: 0, totalCents: 5_000, netCents: 5_000 });
      // A draft reserves nothing.
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0 });

      const sent = await hh.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: quote.feeScheduleVersion });
      expect(sent).toMatchObject({ status: 'sent_to_processor', processor: hh.mock.name });
      expect(sent.processorRef).toBe(hh.mock.refFor(withdrawal.id));
      // The funds are reserved: out of the spendable balance, not yet gone.
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 15_000, pendingWithdrawalCents: 5_000 });
      expect(await clearing(hh.mock.name)).toBe(-20_000);
      expect(hh.mock.calls.filter((c) => c.op === 'createPayout')).toEqual([{ op: 'createPayout', idempotencyKey: withdrawal.id, amountCents: 5_000 }]);

      const paid = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.paid', objectId: withdrawal.id });
      expect(paid).toMatchObject({ outcome: 'applied', objectType: 'withdrawal', status: 'paid' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 15_000, pendingWithdrawalCents: 0 });
      expect(await clearing(hh.mock.name)).toBe(-15_000);
      expect(await statuses(hh, withdrawal.id)).toEqual(['draft', 'requested', 'sent_to_processor', 'paid']);
      expect((await hh.wallet.getWithdrawal(withdrawal.id))?.confirmedAt).not.toBeNull();
      // A second "paid" notification changes nothing.
      expect((await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.paid', objectId: withdrawal.id })).outcome).toBe('noop');
      expect(await clearing(hh.mock.name)).toBe(-15_000);

      expect((await hh.wallet.listTransactions({ userId })).items.map((i) => [i.kind, i.amountCents])).toEqual([
        ['withdrawal_request', -5_000],
        ['deposit', 20_000],
      ]);
    });

    it('a processor that confirms in the same call takes it straight to paid', async () => {
      const hh = noReview();
      hh.mock.payout = 'pay';
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 20_000, 'instant');
      expect(wd.status).toBe('paid');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 0, pendingWithdrawalCents: 0 });
      expect(await clearing(hh.mock.name)).toBe(0);
      expect(await statuses(hh, wd.id)).toEqual(['draft', 'requested', 'sent_to_processor', 'paid']);
    });

    it('charges exactly the quoted fee, only when the payout is confirmed', async () => {
      const hh = noReview({ fees: { version: 5, withdrawal: { instant: { flatCents: 100, bps: 150, minCents: 0 } } } });
      const userId = await funded(hh, 30_000);
      const feeBefore = await feeRevenue();
      const { withdrawal, quote } = await hh.wallet.startWithdrawal({ userId, amountCents: 10_000, speed: 'instant', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect(quote).toMatchObject({ amountCents: 10_000, feeCents: 250, totalCents: 10_000, netCents: 9_750, feeScheduleVersion: 5 });
      expect(quote).toEqual(hh.wallet.quote({ direction: 'withdrawal', speed: 'instant', amountCents: 10_000 }));
      const sent = await hh.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 5 });
      expect(sent).toMatchObject({ status: 'sent_to_processor', feeCents: 250 });
      // The processor is asked to pay the net amount; no fee is taken yet.
      expect(hh.mock.calls.find((c) => c.op === 'createPayout')?.amountCents).toBe(9_750);
      expect((await feeRevenue()) - feeBefore).toBe(0);
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 10_000 });

      await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.paid', objectId: withdrawal.id });
      expect((await feeRevenue()) - feeBefore).toBe(250);
      expect(await clearing(hh.mock.name)).toBe(-30_000 + 9_750);
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0 });
      expect(await countRows(db, 'ledger_transfer', `kind = 'withdrawal_fee' AND cause_id = $1`, [withdrawal.id])).toBe(1);

      // A payout that fails costs the player nothing: the whole amount comes back and no fee is kept.
      const second = await request(hh, userId, 10_000, 'instant');
      await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.failed', objectId: second.id });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0 });
      expect((await feeRevenue()) - feeBefore).toBe(250);
    });

    it('start is idempotent on its key; confirm twice reserves and sends once', async () => {
      const hh = noReview();
      const userId = await funded(hh, 20_000);
      const key = `wd-${uid()}`;
      const input = { userId, amountCents: 5_000, speed: 'standard' as const, methodRef: 'tok_card_1', idempotencyKey: key };
      const first = await hh.wallet.startWithdrawal(input);
      const retry = await hh.wallet.startWithdrawal(input);
      expect(retry.withdrawal.id).toBe(first.withdrawal.id);
      await expect(hh.wallet.startWithdrawal({ ...input, amountCents: 5_001 })).rejects.toBeInstanceOf(DuplicateError);

      const confirm = { withdrawalId: first.withdrawal.id, userId, quoteVersion: 1 };
      const results = await Promise.all(Array.from({ length: 4 }, () => hh.wallet.confirmWithdrawal(confirm)));
      for (const r of results) expect(r.status).toBe('sent_to_processor');
      expect((await hh.wallet.confirmWithdrawal(confirm)).status).toBe('sent_to_processor');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 15_000, pendingWithdrawalCents: 5_000 });
      expect(await countRows(db, 'ledger_transfer', `kind = 'withdrawal_request' AND cause_id = $1`, [first.withdrawal.id])).toBe(1);
      await expect(hh.wallet.confirmWithdrawal({ ...confirm, userId: uid() })).rejects.toBeInstanceOf(NotFoundError);
    });

    it('two withdrawals racing for the same balance: exactly one is reserved', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const drafts = await Promise.all(
        [0, 1, 2].map(() => hh.wallet.startWithdrawal({ userId, amountCents: 7_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() })),
      );
      const outcomes = await Promise.allSettled(
        drafts.map((d) => hh.wallet.confirmWithdrawal({ withdrawalId: d.withdrawal.id, userId, quoteVersion: 1 })),
      );
      expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
      for (const o of outcomes) if (o.status === 'rejected') expect(o.reason).toBeInstanceOf(InsufficientFundsError);
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 3_000, pendingWithdrawalCents: 7_000 });
    });
  });

  describe('blocked: the guard fails, nothing is reserved', () => {
    async function expectBlocked(hh: Harness, userId: string, withdrawalId: string, error: unknown, failureCode: string): Promise<void> {
      const before = await hh.wallet.getBalance(userId);
      await expect(hh.wallet.confirmWithdrawal({ withdrawalId, userId, quoteVersion: hh.wallet.config.fees.version })).rejects.toBeInstanceOf(
        error as new () => Error,
      );
      expect(await hh.wallet.getWithdrawal(withdrawalId)).toMatchObject({ status: 'blocked', failureCode });
      expect(await statuses(hh, withdrawalId)).toEqual(['draft', 'blocked']);
      expect((await hh.wallet.getBalance(userId)).usd).toEqual(before.usd);
      expect(hh.mock.callCount('createPayout')).toBe(0);
    }
    const start = async (hh: Harness, userId: string, amountCents: number) =>
      (await hh.wallet.startWithdrawal({ userId, amountCents, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() })).withdrawal.id;

    it('validates the request before a draft exists', async () => {
      const userId = await funded(direct, 20_000);
      const base = { userId, speed: 'standard' as const, methodRef: 'tok', idempotencyKey: uid() };
      await expect(direct.wallet.startWithdrawal({ ...base, amountCents: 999 })).rejects.toBeInstanceOf(ValidationError);
      await expect(direct.wallet.startWithdrawal({ ...base, amountCents: 5_000, speed: 'overnight' as 'instant' })).rejects.toBeInstanceOf(ValidationError);
      const standardOnly = noReview({ cashier: { reviewRules: [], withdrawalSpeeds: ['standard'] } });
      await expect(standardOnly.wallet.startWithdrawal({ ...base, amountCents: 5_000, speed: 'instant' })).rejects.toBeInstanceOf(ValidationError);
    });

    it('insufficient funds', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      await expectBlocked(hh, userId, await start(hh, userId, 10_001), InsufficientFundsError, 'insufficient_funds');
      // Chips at a table are not withdrawable either.
      await hh.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 6_000, currency: 'USD' });
      await expectBlocked(hh, userId, await start(hh, userId, 5_000), InsufficientFundsError, 'insufficient_funds');
    });

    it('uncleared bank deposits are playable but not withdrawable', async () => {
      const hh = noReview();
      const userId = uid();
      const depositId = await fundUsd(hh, userId, 20_000, 'pay_by_bank', 'tok_bank_1');
      await fundUsd(hh, userId, 3_000, 'card');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 23_000, unclearedCents: 20_000, withdrawableCents: 3_000 });
      const id = await start(hh, userId, 3_001);
      await expect(hh.wallet.confirmWithdrawal({ withdrawalId: id, userId, quoteVersion: 1 })).rejects.toMatchObject({
        code: 'insufficient_funds',
        details: { availableCents: 23_000, unclearedCents: 20_000, withdrawableCents: 3_000, requiredCents: 3_001, withdrawalId: id },
      });
      expect((await request(hh, userId, 3_000)).status).toBe('sent_to_processor');
      await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'deposit.cleared', objectId: depositId });
      expect((await request(hh, userId, 20_000, 'standard', 'tok_bank_1')).status).toBe('sent_to_processor');
    });

    it('quote expired', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const id = await start(hh, userId, 5_000);
      await expect(hh.wallet.confirmWithdrawal({ withdrawalId: id, userId, quoteVersion: 2 })).rejects.toMatchObject({
        code: 'invalid_state',
        details: { reason: 'quote_expired' },
      });
      expect(await hh.wallet.getWithdrawal(id)).toMatchObject({ status: 'blocked', failureCode: 'quote_expired' });
      expect((await hh.wallet.getBalance(userId)).usd.pendingWithdrawalCents).toBe(0);
    });

    it('not eligible', async () => {
      let allow = true;
      const gate: EligibilityGate = { check: async ({ action }) => (allow || action !== 'withdraw' ? { allowed: true } : { allowed: false, reasonCode: 'identity_not_verified' }) };
      const hh = realMoneyWallet(db, { gate, config: { cashier: { reviewRules: [] } } });
      const userId = await funded(hh, 10_000);
      allow = false;
      const id = await start(hh, userId, 5_000);
      await expect(hh.wallet.confirmWithdrawal({ withdrawalId: id, userId, quoteVersion: 1 })).rejects.toMatchObject({
        code: 'not_eligible',
        details: { reasonCode: 'identity_not_verified' },
      });
      expect((await hh.wallet.getWithdrawal(id))?.failureCode).toBe('not_eligible:identity_not_verified');
    });

    it('frozen wallet', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const id = await start(hh, userId, 5_000);
      await hh.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: true, actor: admin(), reason: 'chargeback risk' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ frozen: true, withdrawableCents: 0 });
      await expectBlocked(hh, userId, id, WalletFrozenError, 'wallet_frozen');
      await hh.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: false, actor: admin(), reason: 'cleared' });
      expect((await request(hh, userId, 5_000)).status).toBe('sent_to_processor');
    });

    it('suspended', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const id = await start(hh, userId, 5_000);
      await hh.wallet.setSuspended({ userId, suspended: true, actor: admin(), reason: 'under review' });
      await expectBlocked(hh, userId, id, SuspendedError, 'suspended');
      await expect(start(hh, userId, 5_000)).rejects.toBeInstanceOf(SuspendedError);
    });

    it('amount does not exceed the fee', async () => {
      const hh = noReview({ fees: { version: 6, withdrawal: { standard: { flatCents: 1_500, bps: 0, minCents: 0 } } } });
      const userId = await funded(hh, 10_000);
      await expectBlocked(hh, userId, await start(hh, userId, 1_500), ValidationError, 'amount_not_above_fee');
    });

    it('no processor supports the speed', async () => {
      const standardOnly = new MockPaymentAdapter({ name: `std-${uid().slice(0, 8)}`, speeds: ['standard'] });
      const hh = noReview({}, [standardOnly]);
      const userId = await funded(hh, 10_000);
      const id = (await hh.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'instant', methodRef: 'tok_card_1', idempotencyKey: uid() })).withdrawal.id;
      await expectBlocked(hh, userId, id, InvalidStateError, 'no_processor');
    });
  });

  describe('failure and reversal', () => {
    it('processor rejects at once -> failed_returned, funds back in the wallet', async () => {
      const hh = noReview();
      hh.mock.payout = 'reject';
      const userId = await funded(hh, 10_000);
      const wd = await request(hh, userId, 6_000);
      expect(wd).toMatchObject({ status: 'failed_returned', failureCode: 'mock_rejected', processor: hh.mock.name });
      expect(wd.failedAt).not.toBeNull();
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
      expect(await clearing(hh.mock.name)).toBe(-10_000);
      expect(await statuses(hh, wd.id)).toEqual(['draft', 'requested', 'failed_returned']);
      expect((await hh.wallet.listTransactions({ userId })).items.map((i) => [i.kind, i.amountCents])).toEqual([
        ['withdrawal_return', 6_000],
        ['withdrawal_request', -6_000],
        ['deposit', 10_000],
      ]);
    });

    it('payout fails after it was sent -> failed_returned', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const wd = await request(hh, userId, 6_000);
      const failed = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.failed', objectId: wd.id, code: 'account_closed' });
      expect(failed).toMatchObject({ outcome: 'applied', status: 'failed_returned' });
      expect(await hh.wallet.getWithdrawal(wd.id)).toMatchObject({ status: 'failed_returned', failureCode: 'account_closed' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
      expect((await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.failed', objectId: wd.id })).outcome).toBe('noop');
      // "paid" after "failed" does not fit and is refused.
      await expect(
        hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.paid', objectId: wd.id }),
      ).rejects.toBeInstanceOf(InvalidStateError);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);
    });

    it('a payout that bounces after it was confirmed paid is put back, fee included', async () => {
      const hh = noReview({ fees: { version: 8, withdrawal: { standard: { flatCents: 200, bps: 0, minCents: 0 } } } });
      hh.mock.payout = 'pay';
      const userId = await funded(hh, 10_000);
      const feeBefore = await feeRevenue();
      const { withdrawal } = await hh.wallet.startWithdrawal({ userId, amountCents: 6_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      expect((await hh.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 8 })).status).toBe('paid');
      expect((await feeRevenue()) - feeBefore).toBe(200);
      expect(await clearing(hh.mock.name)).toBe(-10_000 + 5_800);

      const returned = await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.returned', objectId: withdrawal.id });
      expect(returned).toMatchObject({ outcome: 'applied', status: 'failed_returned' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
      expect((await feeRevenue()) - feeBefore).toBe(0);
      expect(await clearing(hh.mock.name)).toBe(-10_000);
      expect(await statuses(hh, withdrawal.id)).toEqual(['draft', 'requested', 'sent_to_processor', 'paid', 'failed_returned']);
      expect((await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.returned', objectId: withdrawal.id })).outcome).toBe('noop');
    });
  });

  describe('processor fail-over', () => {
    const pair = (first: ConstructorParameters<typeof MockPaymentAdapter>[0], second: ConstructorParameters<typeof MockPaymentAdapter>[0]) => {
      const a = new MockPaymentAdapter({ name: `primary-${uid().slice(0, 8)}`, ...first });
      const b = new MockPaymentAdapter({ name: `backup-${uid().slice(0, 8)}`, ...second });
      return { a, b, hh: noReview({}, [a, b]) };
    };

    it('fails over to the next processor when the first is certainly unavailable', async () => {
      const { a, b, hh } = pair({ payout: 'unavailable' }, {});
      const userId = await funded(hh, 10_000); // deposits go through the first adapter
      const wd = await request(hh, userId, 4_000);
      expect(wd).toMatchObject({ status: 'sent_to_processor', processor: b.name });
      expect(a.callCount('createPayout')).toBe(1);
      expect(b.callCount('createPayout')).toBe(1);
      await hh.wallet.handleProcessorEvent({ processor: b.name, eventId: uid(), type: 'payout.paid', objectId: wd.id });
      expect(await clearing(a.name)).toBe(-10_000);
      expect(await clearing(b.name)).toBe(4_000);
      // The processor that did not send the payout cannot report on it.
      const wd2 = await request(hh, userId, 1_000);
      await expect(
        hh.wallet.handleProcessorEvent({ processor: a.name, eventId: uid(), type: 'payout.paid', objectId: wd2.id }),
      ).rejects.toBeInstanceOf(InvalidStateError);
    });

    it('returns the funds when every processor is unavailable', async () => {
      const { a, b, hh } = pair({ payout: 'unavailable' }, { payout: 'unavailable' });
      const userId = await funded(hh, 10_000);
      const wd = await request(hh, userId, 4_000);
      expect(wd).toMatchObject({ status: 'failed_returned', failureCode: 'processor_unavailable' });
      expect(a.callCount('createPayout')).toBe(1);
      expect(b.callCount('createPayout')).toBe(1);
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
    });

    it('never fails over when the outcome is unknown: the player could be paid twice', async () => {
      for (const behaviour of ['unknown_sent', 'unknown_not_sent', 'throw'] as const) {
        const { a, b, hh } = pair({ payout: behaviour }, {});
        const userId = await funded(hh, 10_000);
        const wd = await request(hh, userId, 4_000);
        // Shown as sent, awaiting confirmation: never as paid, never as failed.
        expect(wd).toMatchObject({ status: 'sent_to_processor', processor: a.name });
        expect(b.callCount('createPayout')).toBe(0);
        await hh.wallet.confirmWithdrawal({ withdrawalId: wd.id, userId, quoteVersion: 1 });
        expect(a.callCount('createPayout')).toBe(1);
        expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 6_000, pendingWithdrawalCents: 4_000 });
      }
    });
  });

  describe('unknown outcome and reconcilePending', () => {
    const mine = <T extends { objectId: string }>(list: T[], id: string): T | undefined => list.find((x) => x.objectId === id);

    it('sent but the answer was lost: stays pending until the processor settles it, then paid', async () => {
      const hh = noReview();
      hh.mock.payout = 'unknown_sent';
      const userId = await funded(hh, 10_000);
      const wd = await request(hh, userId, 4_000);
      expect(wd.status).toBe('sent_to_processor');

      let report = await hh.wallet.reconcilePending();
      expect(mine(report.stillPending, wd.id)?.status).toBe('sent_to_processor');
      expect((await hh.wallet.getBalance(userId)).usd.pendingWithdrawalCents).toBe(4_000);

      hh.mock.settlePayout(wd.id, 'paid');
      report = await hh.wallet.reconcilePending();
      expect(mine(report.resolved, wd.id)?.status).toBe('paid');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 6_000, pendingWithdrawalCents: 0 });
      expect(await clearing(hh.mock.name)).toBe(-6_000);
    });

    it('accepted, then the processor reports it failed: reconcilePending returns the funds', async () => {
      const hh = noReview();
      const userId = await funded(hh, 10_000);
      const wd = await request(hh, userId, 4_000);
      hh.mock.settlePayout(wd.id, 'failed');
      const report = await hh.wallet.reconcilePending();
      expect(mine(report.resolved, wd.id)?.status).toBe('failed_returned');
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
    });

    it('never sent: reconcilePending returns the funds once the processor says it never saw it', async () => {
      for (const behaviour of ['unknown_not_sent', 'throw'] as const) {
        const hh = noReview();
        hh.mock.payout = behaviour;
        const userId = await funded(hh, 10_000);
        const wd = await request(hh, userId, 4_000);
        expect(wd.status).toBe('sent_to_processor');
        const report = await hh.wallet.reconcilePending();
        expect(mine(report.resolved, wd.id)?.status).toBe('failed_returned');
        expect(await hh.wallet.getWithdrawal(wd.id)).toMatchObject({ status: 'failed_returned', failureCode: 'not_sent' });
        expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, pendingWithdrawalCents: 0 });
      }
    });
  });

  describe('review', () => {
    it('the first withdrawal goes to review; approval by another admin sends it', async () => {
      const hh = realMoneyWallet(db);
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 5_000);
      expect(wd).toMatchObject({ status: 'in_review', reviewReasons: ['first_withdrawal'], reviewDecision: null });
      // Reserved while in review, and nothing was sent.
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 15_000, pendingWithdrawalCents: 5_000 });
      expect(hh.mock.callCount('createPayout')).toBe(0);
      expect((await hh.wallet.listWithdrawalsInReview()).map((w) => w.id)).toContain(wd.id);

      const reviewer = admin();
      const approved = await hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: reviewer, reason: 'identity confirmed, funds match play' });
      expect(approved).toMatchObject({ status: 'sent_to_processor', reviewDecision: 'approved', reviewedBy: reviewer.id });
      expect(hh.mock.callCount('createPayout')).toBe(1);
      expect((await hh.wallet.listWithdrawalsInReview()).map((w) => w.id)).not.toContain(wd.id);
      expect(await statuses(hh, wd.id)).toEqual(['draft', 'requested', 'in_review', 'sent_to_processor']);

      const audit = await hh.wallet.listAuditLog({ objectType: 'withdrawal', objectId: wd.id });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'withdrawal.approve',
        actorType: 'admin',
        actorId: reviewer.id,
        subjectUserId: userId,
        reason: 'identity confirmed, funds match play',
        before: { status: 'in_review', reviewReasons: ['first_withdrawal'] },
      });

      // Approving again is a no-op and sends nothing more.
      await hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'again' });
      expect(hh.mock.callCount('createPayout')).toBe(1);

      await hh.wallet.handleProcessorEvent({ processor: hh.mock.name, eventId: uid(), type: 'payout.paid', objectId: wd.id });
      // With one paid withdrawal to the method that funded the wallet, the next one needs no review.
      const next = await request(hh, userId, 5_000);
      expect(next).toMatchObject({ status: 'sent_to_processor', reviewReasons: [] });
    });

    it('an admin cannot approve or reject their own withdrawal; a non-admin cannot review', async () => {
      const hh = realMoneyWallet(db);
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 5_000);
      const self = { type: 'admin' as const, id: userId };
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: self, reason: 'mine' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(hh.wallet.rejectWithdrawal({ withdrawalId: wd.id, actor: self, reason: 'mine' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: { type: 'user', id: uid() }, reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: { type: 'system' }, reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: '' })).rejects.toBeInstanceOf(ValidationError);
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: uid(), actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);
      expect((await hh.wallet.getWithdrawal(wd.id))?.status).toBe('in_review');
      expect(hh.mock.callCount('createPayout')).toBe(0);
      // The database refuses it as well.
      await expect(db.query('UPDATE withdrawal SET reviewed_by = user_id WHERE id = $1', [wd.id])).rejects.toThrow(/withdrawal_reviewer_is_not_requester/);
    });

    it('rejected: funds return to the wallet, with an audit row', async () => {
      const hh = realMoneyWallet(db);
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 5_000);
      const reviewer = admin();
      const rejected = await hh.wallet.rejectWithdrawal({ withdrawalId: wd.id, actor: reviewer, reason: 'destination does not belong to the player' });
      expect(rejected).toMatchObject({ status: 'rejected', reviewDecision: 'rejected', reviewedBy: reviewer.id, failureCode: 'rejected_in_review' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0, heldCents: 0 });
      expect(hh.mock.callCount('createPayout')).toBe(0);
      expect(await statuses(hh, wd.id)).toEqual(['draft', 'requested', 'in_review', 'rejected']);
      const audit = await hh.wallet.listAuditLog({ objectType: 'withdrawal', objectId: wd.id });
      expect(audit[0]).toMatchObject({ action: 'withdrawal.reject', actorId: reviewer.id, reason: 'destination does not belong to the player' });

      // Rejecting again is a no-op; approving a rejected withdrawal is refused.
      expect((await hh.wallet.rejectWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'again' })).status).toBe('rejected');
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'changed my mind' })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await hh.wallet.getBalance(userId)).usd.availableCents).toBe(20_000);
    });

    it('rejected with holdFunds: the money moves under an operator hold instead', async () => {
      const hh = realMoneyWallet(db);
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 5_000);
      await hh.wallet.rejectWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'integrity review open', holdFunds: true });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 15_000, pendingWithdrawalCents: 0, heldCents: 5_000 });
      const holds = await hh.wallet.listHolds(userId);
      expect(holds).toHaveLength(1);
      expect(holds[0]).toMatchObject({ status: 'active', amountCents: 5_000, reasonCode: 'withdrawal_rejected' });
      // With a hold active, the next withdrawal is reviewed for integrity.
      const next = await request(hh, userId, 5_000);
      expect(next.reviewReasons).toContain('integrity_hold');
    });

    it('review reasons: method mismatch, integrity flag, velocity', async () => {
      const hh = realMoneyWallet(db, { config: { cashier: { reviewRules: ['integrity_hold', 'method_mismatch', 'velocity'], velocity: { maxWithdrawals: 2, windowHours: 24 } } } });
      const userId = await funded(hh, 50_000);
      // Same method as the deposit, no flag, no history: straight through.
      expect((await request(hh, userId, 1_000)).status).toBe('sent_to_processor');
      // A destination that never funded the wallet.
      expect(await request(hh, userId, 1_000, 'standard', 'tok_other_bank')).toMatchObject({ status: 'in_review', reviewReasons: ['method_mismatch'] });
      // The third inside 24 hours trips the velocity rule.
      expect(await request(hh, userId, 1_000)).toMatchObject({ status: 'in_review', reviewReasons: ['velocity'] });
      hh.clock.advanceHours(25);
      expect((await request(hh, userId, 1_000)).status).toBe('sent_to_processor');

      const flagger = admin();
      await hh.wallet.setWithdrawalReviewRequired({ userId, required: true, actor: flagger, reason: 'collusion report' });
      expect(await request(hh, userId, 1_000)).toMatchObject({ status: 'in_review', reviewReasons: ['integrity_hold'] });
      const audit = await hh.wallet.listAuditLog({ subjectUserId: userId, objectType: 'wallet_user' });
      expect(audit[0]).toMatchObject({ action: 'wallet.review_flag.set', actorId: flagger.id, reason: 'collusion report' });
    });

    it('a suspended player\'s withdrawal cannot be approved', async () => {
      const hh = realMoneyWallet(db);
      const userId = await funded(hh, 20_000);
      const wd = await request(hh, userId, 5_000);
      await hh.wallet.setSuspended({ userId, suspended: true, actor: admin(), reason: 'fraud review' });
      await expect(hh.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'ok' })).rejects.toBeInstanceOf(SuspendedError);
      expect(hh.mock.callCount('createPayout')).toBe(0);
      // It can still be rejected, which returns the funds to the (suspended) wallet.
      await hh.wallet.rejectWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'fraud review' });
      expect((await hh.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0 });
    });
  });

  describe('cancel', () => {
    it('the player can cancel while it waits for review; funds return', async () => {
      const userId = await funded(reviewed, 20_000);
      const wd = await request(reviewed, userId, 5_000);
      expect(wd.status).toBe('in_review');
      const cancelled = await reviewed.wallet.cancelWithdrawal({ withdrawalId: wd.id, userId });
      expect(cancelled.status).toBe('cancelled');
      expect((await reviewed.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, pendingWithdrawalCents: 0 });
      expect(await statuses(reviewed, wd.id)).toEqual(['draft', 'requested', 'in_review', 'cancelled']);
      // Cancelling again is a no-op; it can no longer be approved.
      expect((await reviewed.wallet.cancelWithdrawal({ withdrawalId: wd.id, userId })).status).toBe('cancelled');
      await expect(reviewed.wallet.approveWithdrawal({ withdrawalId: wd.id, actor: admin(), reason: 'late' })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await reviewed.wallet.getBalance(userId)).usd.availableCents).toBe(20_000);
    });

    it('cannot be cancelled once it was approved or sent, or by someone else', async () => {
      const userId = await funded(direct, 20_000);
      const sent = await request(direct, userId, 5_000);
      await expect(direct.wallet.cancelWithdrawal({ withdrawalId: sent.id, userId })).rejects.toBeInstanceOf(InvalidStateError);
      await expect(direct.wallet.cancelWithdrawal({ withdrawalId: sent.id, userId: uid() })).rejects.toBeInstanceOf(NotFoundError);
      expect((await direct.wallet.getBalance(userId)).usd.pendingWithdrawalCents).toBe(5_000);

      const { withdrawal } = await direct.wallet.startWithdrawal({ userId, amountCents: 5_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await expect(direct.wallet.cancelWithdrawal({ withdrawalId: withdrawal.id, userId })).rejects.toBeInstanceOf(InvalidStateError);
    });
  });
});
