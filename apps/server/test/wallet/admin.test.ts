import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db';
import {
  DuplicateError,
  ForbiddenError,
  InsufficientFundsError,
  InvalidStateError,
  NotFoundError,
  ValidationError,
  WalletFrozenError,
} from '../../src/wallet';
import { accountBalance, admin, countRows, expectBooksBalanced, fundPlay, fundUsd, migratedDb, realMoneyWallet, uid, type Harness } from './helpers';

/** Admin operations: holds, manual adjustments, freeze. Each one must leave an audit-log row. */
describe('admin operations', () => {
  let db: Db;
  let h: Harness;

  beforeAll(async () => {
    db = await migratedDb();
    h = realMoneyWallet(db, { config: { cashier: { reviewRules: [] }, playMoney: { grantCents: 1_000_000, dailyCapCents: 100_000_000 } } });
  });

  afterEach(async () => {
    await expectBooksBalanced(h);
  });

  afterAll(async () => {
    await db.close();
  });

  describe('holds', () => {
    it('place: moves the amount out of the spendable balance, with an audit row', async () => {
      const userId = uid();
      await fundUsd(h, userId, 20_000);
      const staff = admin();
      const hold = await h.wallet.placeHold({
        userId,
        currency: 'USD',
        amountCents: 12_000,
        reasonCode: 'integrity_review',
        reason: 'possible chip dumping at table 7',
        actor: staff,
        idempotencyKey: `hold-${uid()}`,
      });
      expect(hold).toMatchObject({ userId, currency: 'USD', amountCents: 12_000, status: 'active', reasonCode: 'integrity_review', depositId: null, closedAt: null });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 8_000, heldCents: 12_000, withdrawableCents: 8_000 });

      // Held money cannot be played or withdrawn.
      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 8_001, currency: 'USD' })).rejects.toBeInstanceOf(InsufficientFundsError);
      const { withdrawal } = await h.wallet.startWithdrawal({ userId, amountCents: 8_001, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await expect(h.wallet.confirmWithdrawal({ withdrawalId: withdrawal.id, userId, quoteVersion: 1 })).rejects.toBeInstanceOf(InsufficientFundsError);

      const audit = await h.wallet.listAuditLog({ objectType: 'wallet_hold', objectId: hold.id });
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'wallet.hold.place',
        actorType: 'admin',
        actorId: staff.id,
        subjectUserId: userId,
        reason: 'possible chip dumping at table 7',
        after: { currency: 'USD', amountCents: 12_000, reasonCode: 'integrity_review' },
      });
      expect((await h.wallet.listTransactions({ userId })).items[0]).toMatchObject({ kind: 'hold', amountCents: -12_000, causeType: 'hold', causeId: hold.id });
      expect(await h.wallet.listHolds(userId)).toEqual([hold]);
    });

    it('release: returns the money, with an audit row; releasing twice is a no-op', async () => {
      const userId = uid();
      await fundUsd(h, userId, 20_000);
      const hold = await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 12_000, reason: 'review', actor: admin(), idempotencyKey: uid() });
      const staff = admin();
      const released = await h.wallet.releaseHold({ holdId: hold.id, actor: staff, reason: 'review closed, no finding' });
      expect(released).toMatchObject({ id: hold.id, status: 'released' });
      expect(released.closedAt).not.toBeNull();
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 20_000, heldCents: 0 });

      const audit = await h.wallet.listAuditLog({ objectType: 'wallet_hold', objectId: hold.id });
      expect(audit.map((a) => a.action)).toEqual(['wallet.hold.release', 'wallet.hold.place']);
      expect(audit[0]).toMatchObject({ actorId: staff.id, reason: 'review closed, no finding', before: { status: 'active', amountCents: 12_000 }, after: { status: 'released' } });

      const again = await h.wallet.releaseHold({ holdId: hold.id, actor: admin(), reason: 'again' });
      expect(again.status).toBe('released');
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(20_000);
      expect(await h.wallet.listAuditLog({ objectType: 'wallet_hold', objectId: hold.id })).toHaveLength(2);
      await expect(h.wallet.releaseHold({ holdId: uid(), actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    });

    it('is idempotent on its key and can hold the whole balance', async () => {
      const userId = uid();
      await fundPlay(h, userId, 7_500);
      const key = `hold-${uid()}`;
      const input = { userId, currency: 'PLAY' as const, amountCents: 'all' as const, reason: 'freeze everything', actor: admin(), idempotencyKey: key };
      const hold = await h.wallet.placeHold(input);
      expect(hold.amountCents).toBe(7_500);
      const retry = await h.wallet.placeHold(input);
      expect(retry.id).toBe(hold.id);
      expect((await h.wallet.getBalance(userId)).play).toMatchObject({ availableCents: 0, heldCents: 7_500 });
      expect(await countRows(db, 'wallet_hold', 'user_id = $1', [userId])).toBe(1);
      await expect(h.wallet.placeHold({ ...input, amountCents: 100 })).rejects.toBeInstanceOf(DuplicateError);
      await expect(h.wallet.placeHold({ ...input, currency: 'USD' })).rejects.toBeInstanceOf(DuplicateError);
      // Nothing left to hold.
      await expect(h.wallet.placeHold({ ...input, idempotencyKey: uid() })).rejects.toBeInstanceOf(InvalidStateError);
    });

    it('refuses a hold larger than the balance, a non-admin, or a missing reason', async () => {
      const userId = uid();
      await fundUsd(h, userId, 5_000);
      const base = { userId, currency: 'USD' as const, amountCents: 1_000, reason: 'r', actor: admin(), idempotencyKey: uid() };
      await expect(h.wallet.placeHold({ ...base, amountCents: 5_001 })).rejects.toBeInstanceOf(InsufficientFundsError);
      await expect(h.wallet.placeHold({ ...base, actor: { type: 'user', id: userId } })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.placeHold({ ...base, reason: '   ' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.placeHold({ ...base, amountCents: 0 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.placeHold({ ...base, amountCents: -5 })).rejects.toBeInstanceOf(ValidationError);
      expect(await h.wallet.listHolds(userId)).toEqual([]);
      expect(await h.wallet.listAuditLog({ subjectUserId: userId })).toEqual([]);
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 5_000, heldCents: 0 });
    });

    it('several holds on one wallet are tracked separately', async () => {
      const userId = uid();
      await fundUsd(h, userId, 10_000);
      const a = await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 3_000, reason: 'a', actor: admin(), idempotencyKey: uid() });
      h.clock.advanceMinutes(1); // listHolds is oldest first
      const b = await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 4_000, reason: 'b', actor: admin(), idempotencyKey: uid() });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 3_000, heldCents: 7_000 });
      await h.wallet.releaseHold({ holdId: a.id, actor: admin(), reason: 'done' });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 6_000, heldCents: 4_000 });
      expect((await h.wallet.listHolds(userId)).map((x) => [x.id, x.status])).toEqual([
        [a.id, 'released'],
        [b.id, 'active'],
      ]);
    });
  });

  describe('manual adjustments', () => {
    const adjustments = (currency: 'USD' | 'PLAY'): Promise<number> => accountBalance(db, 'system', 'system', 'adjustments', currency);

    it('needs a second admin: the request changes nothing until someone else approves', async () => {
      const userId = uid();
      await fundUsd(h, userId, 10_000);
      const requester = admin();
      const approver = admin();
      const before = await adjustments('USD');
      const adj = await h.wallet.requestAdjustment({
        userId,
        currency: 'USD',
        amountCents: 2_500,
        reason: 'pot awarded to the wrong seat in hand 1234',
        actor: requester,
        idempotencyKey: `adj-${uid()}`,
      });
      expect(adj).toMatchObject({ status: 'pending_approval', amountCents: 2_500, counterAccount: 'adjustments', requestedBy: requester.id, decidedBy: null, transferId: null });
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);

      // The requester cannot approve their own request; neither can the player it benefits.
      await expect(h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: requester, reason: 'self' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: { type: 'admin', id: userId }, reason: 'mine' })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: { type: 'user', id: uid() }, reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(10_000);

      const posted = await h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: approver, reason: 'checked the hand history' });
      expect(posted).toMatchObject({ status: 'posted', decidedBy: approver.id });
      expect(posted.transferId).not.toBeNull();
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(12_500);
      expect((await adjustments('USD')) - before).toBe(-2_500);
      expect((await h.wallet.listTransactions({ userId })).items[0]).toMatchObject({ kind: 'adjustment', amountCents: 2_500, causeType: 'adjustment', causeId: adj.id });

      // Approving again posts nothing more.
      await h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'again' });
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(12_500);

      const audit = await h.wallet.listAuditLog({ objectType: 'ledger_adjustment', objectId: adj.id });
      expect(audit.map((a) => [a.action, a.actorId, a.reason])).toEqual([
        ['ledger.adjust.approve', approver.id, 'checked the hand history'],
        ['ledger.adjust.request', requester.id, 'pot awarded to the wrong seat in hand 1234'],
      ]);
      expect(await h.wallet.getAdjustment(adj.id)).toEqual(posted);
      // The reason travels with the ledger transfer.
      const memo = await db.query<{ memo: string; actor_type: string; actor_id: string }>('SELECT memo, actor_type, actor_id FROM ledger_transfer WHERE id = $1', [posted.transferId]);
      expect(memo.rows[0]).toEqual({ memo: 'pot awarded to the wrong seat in hand 1234', actor_type: 'admin', actor_id: approver.id });
    });

    it('a debit is a new entry too, and cannot overdraw the player', async () => {
      const userId = uid();
      await fundUsd(h, userId, 10_000);
      const debit = await h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: -4_000, reason: 'credited twice in error', actor: admin(), idempotencyKey: uid() });
      await h.wallet.approveAdjustment({ adjustmentId: debit.id, actor: admin(), reason: 'confirmed' });
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(6_000);

      const tooMuch = await h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: -6_001, reason: 'too much', actor: admin(), idempotencyKey: uid() });
      await expect(h.wallet.approveAdjustment({ adjustmentId: tooMuch.id, actor: admin(), reason: 'ok' })).rejects.toBeInstanceOf(InsufficientFundsError);
      expect((await h.wallet.getAdjustment(tooMuch.id))?.status).toBe('pending_approval');
      expect((await h.wallet.getBalance(userId)).usd.availableCents).toBe(6_000);
      // Nothing was edited or deleted: the history only grew.
      expect((await h.wallet.listTransactions({ userId })).items.map((i) => [i.kind, i.amountCents])).toEqual([
        ['adjustment', -4_000],
        ['deposit', 10_000],
      ]);
    });

    it('reject: nothing is posted, and it can no longer be approved', async () => {
      const userId = uid();
      const adj = await h.wallet.requestAdjustment({ userId, currency: 'PLAY', amountCents: 5_000, reason: 'goodwill', actor: admin(), idempotencyKey: uid() });
      const decider = admin();
      const rejected = await h.wallet.rejectAdjustment({ adjustmentId: adj.id, actor: decider, reason: 'not justified' });
      expect(rejected).toMatchObject({ status: 'rejected', decidedBy: decider.id, transferId: null });
      expect((await h.wallet.rejectAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'again' })).status).toBe('rejected');
      await expect(h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'late' })).rejects.toBeInstanceOf(InvalidStateError);
      expect((await h.wallet.getBalance(userId)).play.availableCents).toBe(0);
      expect((await h.wallet.listAuditLog({ objectType: 'ledger_adjustment', objectId: adj.id })).map((a) => a.action)).toEqual([
        'ledger.adjust.reject',
        'ledger.adjust.request',
      ]);
      await expect(h.wallet.rejectAdjustment({ adjustmentId: uid(), actor: admin(), reason: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    });

    it('is idempotent on its key and validates its input', async () => {
      const userId = uid();
      const key = `adj-${uid()}`;
      const input = { userId, currency: 'PLAY' as const, amountCents: 1_000, reason: 'test', actor: admin(), idempotencyKey: key };
      const first = await h.wallet.requestAdjustment(input);
      const retry = await h.wallet.requestAdjustment({ ...input, actor: admin() });
      expect(retry.id).toBe(first.id);
      expect(await countRows(db, 'ledger_adjustment', 'idempotency_key = $1', [key])).toBe(1);
      await expect(h.wallet.requestAdjustment({ ...input, amountCents: 2_000 })).rejects.toBeInstanceOf(DuplicateError);

      const fresh = { ...input, idempotencyKey: uid() };
      await expect(h.wallet.requestAdjustment({ ...fresh, amountCents: 0 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.requestAdjustment({ ...fresh, amountCents: 10.5 })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.requestAdjustment({ ...fresh, reason: '' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.requestAdjustment({ ...fresh, actor: { type: 'user', id: userId } })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.requestAdjustment({ ...fresh, actor: { type: 'system' } })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(h.wallet.requestAdjustment({ ...fresh, counterAccount: 'fee_revenue' as 'suspense' })).rejects.toBeInstanceOf(ValidationError);
      await expect(h.wallet.requestAdjustment({ ...fresh, counterAccount: 'promo_funding', amountCents: -100 })).rejects.toBeInstanceOf(ValidationError);
    });

    it('a promotional credit comes from promo funding and is labelled as such', async () => {
      const userId = uid();
      const before = await accountBalance(db, 'system', 'system', 'promo_funding', 'USD');
      const adj = await h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 1_000, counterAccount: 'promo_funding', reason: 'welcome credit', actor: admin(), idempotencyKey: uid() });
      await h.wallet.approveAdjustment({ adjustmentId: adj.id, actor: admin(), reason: 'campaign approved' });
      expect((await accountBalance(db, 'system', 'system', 'promo_funding', 'USD')) - before).toBe(-1_000);
      expect((await h.wallet.listTransactions({ userId })).items[0]).toMatchObject({ kind: 'promo_credit', amountCents: 1_000 });
    });

    it('secondApprovalAboveCents lets small corrections post at once, still audited', async () => {
      const small = realMoneyWallet(db, { config: { adjustments: { secondApprovalAboveCents: 1_000 } } });
      const userId = uid();
      const staff = admin();
      const posted = await small.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 1_000, reason: 'rounding correction', actor: staff, idempotencyKey: uid() });
      expect(posted).toMatchObject({ status: 'posted', decidedBy: null });
      expect((await small.wallet.getBalance(userId)).usd.availableCents).toBe(1_000);
      expect((await small.wallet.listAuditLog({ objectType: 'ledger_adjustment', objectId: posted.id })).map((a) => a.action)).toEqual([
        'ledger.adjust.post',
        'ledger.adjust.request',
      ]);
      const large = await small.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: -1_001, reason: 'larger', actor: staff, idempotencyKey: uid() });
      expect(large.status).toBe('pending_approval');
    });
  });

  describe('freeze', () => {
    it('a frozen wallet receives money but nothing can leave it', async () => {
      const userId = uid();
      await fundUsd(h, userId, 10_000);
      const staff = admin();
      expect(await h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: true, actor: staff, reason: 'chargeback pattern' })).toEqual({ userId, currency: 'USD', frozen: true });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 10_000, frozen: true, withdrawableCents: 0 });
      expect((await h.wallet.getBalance(userId)).play.frozen).toBe(false);

      await expect(h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' })).rejects.toBeInstanceOf(WalletFrozenError);
      // Deposits still arrive, and an operator hold can still be placed on frozen money.
      await fundUsd(h, userId, 2_000);
      await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 5_000, reason: 'pending dispute', actor: admin(), idempotencyKey: uid() });
      expect((await h.wallet.getBalance(userId)).usd).toMatchObject({ availableCents: 7_000, heldCents: 5_000 });

      await h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: false, actor: staff, reason: 'resolved' });
      await h.wallet.buyIn({ userId, tableId: uid(), seatSessionId: uid(), amountCents: 1_000, currency: 'USD' });
      const audit = await h.wallet.listAuditLog({ subjectUserId: userId, objectType: 'wallet_account' });
      expect(audit.map((a) => [a.action, a.reason])).toEqual([
        ['wallet.unfreeze', 'resolved'],
        ['wallet.freeze', 'chargeback pattern'],
      ]);
      await expect(h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: true, actor: { type: 'user', id: userId }, reason: 'x' })).rejects.toBeInstanceOf(ForbiddenError);
    });
  });

  describe('audit log', () => {
    it('every admin operation leaves exactly one row naming the admin and the reason', async () => {
      const userId = uid();
      await fundUsd(h, userId, 30_000);
      const staff = admin();
      const before = await countRows(db, 'audit_log', 'actor_id = $1', [staff.id]);
      expect(before).toBe(0);

      const hold = await h.wallet.placeHold({ userId, currency: 'USD', amountCents: 1_000, reason: 'hold reason', actor: staff, idempotencyKey: uid() });
      await h.wallet.releaseHold({ holdId: hold.id, actor: staff, reason: 'release reason' });
      const adj = await h.wallet.requestAdjustment({ userId, currency: 'USD', amountCents: 500, reason: 'adjust reason', actor: staff, idempotencyKey: uid() });
      await h.wallet.rejectAdjustment({ adjustmentId: adj.id, actor: staff, reason: 'reject reason' });
      await h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: true, actor: staff, reason: 'freeze reason' });
      await h.wallet.setWalletFrozen({ userId, currency: 'USD', frozen: false, actor: staff, reason: 'unfreeze reason' });
      await h.wallet.setWithdrawalReviewRequired({ userId, required: true, actor: staff, reason: 'flag reason' });
      const reviewHarness = realMoneyWallet(db, { adapters: h.adapters });
      const { withdrawal: w1 } = await reviewHarness.wallet.startWithdrawal({ userId, amountCents: 2_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await reviewHarness.wallet.confirmWithdrawal({ withdrawalId: w1.id, userId, quoteVersion: 1 });
      await reviewHarness.wallet.approveWithdrawal({ withdrawalId: w1.id, actor: staff, reason: 'approve reason' });
      const { withdrawal: w2 } = await reviewHarness.wallet.startWithdrawal({ userId, amountCents: 2_000, speed: 'standard', methodRef: 'tok_card_1', idempotencyKey: uid() });
      await reviewHarness.wallet.confirmWithdrawal({ withdrawalId: w2.id, userId, quoteVersion: 1 });
      await reviewHarness.wallet.rejectWithdrawal({ withdrawalId: w2.id, actor: staff, reason: 'reject wd reason' });
      await h.wallet.setSuspended({ userId, suspended: true, actor: staff, reason: 'suspend reason' });

      const rows = await db.query<{ action: string; reason: string; actor_type: string; subject_user_id: string }>(
        'SELECT action, reason, actor_type, subject_user_id FROM audit_log WHERE actor_id = $1 ORDER BY id',
        [staff.id],
      );
      expect(rows.rows.map((r) => [r.action, r.reason])).toEqual([
        ['wallet.hold.place', 'hold reason'],
        ['wallet.hold.release', 'release reason'],
        ['ledger.adjust.request', 'adjust reason'],
        ['ledger.adjust.reject', 'reject reason'],
        ['wallet.freeze', 'freeze reason'],
        ['wallet.unfreeze', 'unfreeze reason'],
        ['wallet.review_flag.set', 'flag reason'],
        ['withdrawal.approve', 'approve reason'],
        ['withdrawal.reject', 'reject wd reason'],
        ['account.suspend', 'suspend reason'],
      ]);
      for (const r of rows.rows) {
        expect(r.actor_type).toBe('admin');
        expect(r.subject_user_id).toBe(userId);
      }
      // A refused operation writes no audit row.
      await expect(h.wallet.placeHold({ userId, currency: 'USD', amountCents: 10_000_000, reason: 'too big', actor: staff, idempotencyKey: uid() })).rejects.toBeInstanceOf(InsufficientFundsError);
      expect(await countRows(db, 'audit_log', 'actor_id = $1', [staff.id])).toBe(10);

      const listed = await h.wallet.listAuditLog({ subjectUserId: userId, limit: 3 });
      expect(listed).toHaveLength(3);
      expect(listed[0]?.action).toBe('account.suspend');
    });
  });
});
