import type { Queryable } from '../db/types';
import { DuplicateError, ForbiddenError, InvalidStateError, NotFoundError, ValidationError } from './errors';
import {
  adminId,
  assertCurrencyEnabled,
  currencyOf,
  idempotencyKey,
  iso,
  lockUser,
  newId,
  operatorActor,
  reasonText,
  signedCents,
  uuid,
  writeAudit,
  type Ctx,
} from './internal';
import { toInt } from './ledger';
import type {
  Actor,
  Adjustment,
  AdjustmentCounterAccount,
  AuditEntry,
  Currency,
  Id,
  RequestAdjustmentInput,
} from './types';

/**
 * Admin operations other than holds and withdrawal review: manual
 * adjustments (two-person), suspension, wallet freeze, and the integrity
 * review flag. Every one writes an audit-log row in the same transaction.
 */

interface AdjustmentRow {
  id: Id;
  idempotency_key: string;
  user_id: Id;
  currency: Currency;
  amount_cents: number | bigint;
  counter_account: AdjustmentCounterAccount;
  reason: string;
  status: 'pending_approval' | 'posted' | 'rejected';
  requested_by: Id;
  decided_by: Id | null;
  transfer_id: Id | null;
  created_at: Date;
  decided_at: Date | null;
}

const ADJUSTMENT_COLUMNS =
  'id, idempotency_key, user_id, currency, amount_cents, counter_account, reason, status, requested_by, decided_by, ' +
  'transfer_id, created_at, decided_at';

function mapAdjustment(row: AdjustmentRow): Adjustment {
  return {
    id: row.id,
    userId: row.user_id,
    currency: row.currency,
    amountCents: toInt(row.amount_cents),
    counterAccount: row.counter_account,
    reason: row.reason,
    status: row.status,
    requestedBy: row.requested_by,
    decidedBy: row.decided_by,
    transferId: row.transfer_id,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
  };
}

async function findAdjustment(q: Queryable, id: Id, forUpdate = false): Promise<AdjustmentRow | null> {
  const res = await q.query<AdjustmentRow>(
    `SELECT ${ADJUSTMENT_COLUMNS} FROM ledger_adjustment WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return res.rows[0] ?? null;
}

/** Post the ledger transfer of an adjustment and mark it posted. Caller holds the user lock. */
async function postAdjustment(ctx: Ctx, tx: Queryable, adj: AdjustmentRow, decidedBy: Id | null, actor: Actor, now: Date): Promise<void> {
  const amountCents = toInt(adj.amount_cents);
  const cashId = await ctx.ledger.ensureUserAccount(tx, adj.user_id, 'player_cash', adj.currency, now);
  const counterId = await ctx.ledger.systemAccountId(tx, adj.counter_account, adj.currency);
  const posted = await ctx.ledger.postTransfer(tx, {
    idempotencyKey: `adjustment:${adj.id}`,
    kind: adj.counter_account === 'promo_funding' ? 'promo_credit' : 'adjustment',
    currency: adj.currency,
    legs: [
      { accountId: cashId, amountCents },
      { accountId: counterId, amountCents: -amountCents },
    ],
    fingerprint: { adjustmentId: adj.id, userId: adj.user_id, amountCents },
    causeType: 'adjustment',
    causeId: adj.id,
    actor,
    memo: adj.reason,
    now,
    allowFrozenDebit: true,
    expectNew: true,
  });
  await tx.query(
    `UPDATE ledger_adjustment SET status = 'posted', transfer_id = $2, decided_by = $3, decided_at = $4 WHERE id = $1`,
    [adj.id, posted.transferId, decidedBy, iso(now)],
  );
}

/**
 * Ask for a manual correction to a player's cash balance. It is posted at
 * once only when its size is at or below `adjustments.secondApprovalAboveCents`
 * (default 0, so never); otherwise it waits for `approveAdjustment` by a
 * different admin. Either way it becomes a new ledger transfer, never an edit.
 */
export async function requestAdjustment(ctx: Ctx, input: RequestAdjustmentInput): Promise<Adjustment> {
  const userId = uuid(input.userId, 'userId');
  const currency = currencyOf(input.currency);
  const amountCents = signedCents(input.amountCents, 'amountCents');
  if (amountCents === 0) throw new ValidationError('amountCents must not be zero');
  const counterAccount = input.counterAccount ?? 'adjustments';
  if (counterAccount !== 'adjustments' && counterAccount !== 'promo_funding' && counterAccount !== 'suspense') {
    throw new ValidationError('counterAccount must be adjustments, promo_funding or suspense');
  }
  if (counterAccount === 'promo_funding' && amountCents < 0) {
    throw new ValidationError('a promotional credit must be positive');
  }
  const reason = reasonText(input.reason);
  const requestedBy = adminId(input.actor);
  const actor: Actor = { type: 'admin', id: requestedBy };
  const key = idempotencyKey(input.idempotencyKey);
  // A USD credit would fund a wallet with real money; refuse while the switch is off.
  assertCurrencyEnabled(ctx, currency);
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    const existing = await tx.query<AdjustmentRow>(
      `SELECT ${ADJUSTMENT_COLUMNS} FROM ledger_adjustment WHERE idempotency_key = $1`,
      [key],
    );
    const prior = existing.rows[0];
    if (prior !== undefined) {
      if (prior.user_id !== userId || prior.currency !== currency || toInt(prior.amount_cents) !== amountCents) {
        throw new DuplicateError('idempotency key was already used for a different adjustment', { idempotencyKey: key });
      }
      return mapAdjustment(prior);
    }

    const id = newId();
    await tx.query(
      `INSERT INTO ledger_adjustment
         (id, idempotency_key, user_id, currency, amount_cents, counter_account, reason, status, requested_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending_approval', $8, $9)`,
      [id, key, userId, currency, amountCents, counterAccount, reason, requestedBy, iso(now)],
    );
    await writeAudit(tx, {
      actor,
      action: 'ledger.adjust.request',
      objectType: 'ledger_adjustment',
      objectId: id,
      subjectUserId: userId,
      after: { currency, amountCents, counterAccount },
      reason,
      now,
    });

    if (Math.abs(amountCents) <= ctx.config.adjustments.secondApprovalAboveCents) {
      const adj = (await findAdjustment(tx, id, true)) as AdjustmentRow;
      await postAdjustment(ctx, tx, adj, null, actor, now);
      await writeAudit(tx, {
        actor,
        action: 'ledger.adjust.post',
        objectType: 'ledger_adjustment',
        objectId: id,
        subjectUserId: userId,
        after: { currency, amountCents, counterAccount, secondApproval: false },
        reason,
        now,
      });
    }
    return mapAdjustment((await findAdjustment(tx, id)) as AdjustmentRow);
  });
}

/** Second-person approval: posts the adjustment. The approver must differ from the requester. */
export async function approveAdjustment(
  ctx: Ctx,
  input: { adjustmentId: Id; actor: Actor; reason: string },
): Promise<Adjustment> {
  const adjustmentId = uuid(input.adjustmentId, 'adjustmentId');
  const approver = adminId(input.actor);
  const actor: Actor = { type: 'admin', id: approver };
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();

  const peek = await findAdjustment(ctx.db, adjustmentId);
  if (peek === null) throw new NotFoundError('adjustment not found', { adjustmentId });
  if (peek.requested_by === approver) {
    throw new ForbiddenError('an adjustment must be approved by a different admin than the one who requested it');
  }
  if (peek.user_id === approver) throw new ForbiddenError('an admin cannot approve an adjustment to their own wallet');
  assertCurrencyEnabled(ctx, peek.currency);

  return ctx.db.tx(async (tx) => {
    await lockUser(tx, peek.user_id, now);
    const adj = (await findAdjustment(tx, adjustmentId, true)) as AdjustmentRow;
    if (adj.status === 'posted') return mapAdjustment(adj);
    if (adj.status !== 'pending_approval') {
      throw new InvalidStateError('adjustment is not awaiting approval', { status: adj.status });
    }
    await postAdjustment(ctx, tx, adj, approver, actor, now);
    await writeAudit(tx, {
      actor,
      action: 'ledger.adjust.approve',
      objectType: 'ledger_adjustment',
      objectId: adjustmentId,
      subjectUserId: adj.user_id,
      before: { status: 'pending_approval' },
      after: { status: 'posted', currency: adj.currency, amountCents: toInt(adj.amount_cents) },
      reason,
      now,
    });
    return mapAdjustment((await findAdjustment(tx, adjustmentId)) as AdjustmentRow);
  });
}

export async function rejectAdjustment(
  ctx: Ctx,
  input: { adjustmentId: Id; actor: Actor; reason: string },
): Promise<Adjustment> {
  const adjustmentId = uuid(input.adjustmentId, 'adjustmentId');
  const decider = adminId(input.actor);
  const actor: Actor = { type: 'admin', id: decider };
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const adj = await findAdjustment(tx, adjustmentId, true);
    if (adj === null) throw new NotFoundError('adjustment not found', { adjustmentId });
    if (adj.status === 'rejected') return mapAdjustment(adj);
    if (adj.status !== 'pending_approval') {
      throw new InvalidStateError('adjustment is not awaiting approval', { status: adj.status });
    }
    await tx.query(
      `UPDATE ledger_adjustment SET status = 'rejected', decided_by = $2, decision_reason = $3, decided_at = $4 WHERE id = $1`,
      [adjustmentId, decider, reason, iso(now)],
    );
    await writeAudit(tx, {
      actor,
      action: 'ledger.adjust.reject',
      objectType: 'ledger_adjustment',
      objectId: adjustmentId,
      subjectUserId: adj.user_id,
      before: { status: 'pending_approval' },
      after: { status: 'rejected' },
      reason,
      now,
    });
    return mapAdjustment((await findAdjustment(tx, adjustmentId)) as AdjustmentRow);
  });
}

export async function getAdjustment(ctx: Ctx, adjustmentIdInput: Id): Promise<Adjustment | null> {
  const row = await findAdjustment(ctx.db, uuid(adjustmentIdInput, 'adjustmentId'));
  return row === null ? null : mapAdjustment(row);
}

/**
 * Set or clear the suspension flag. While set, the user can do nothing but
 * view: deposits, withdrawals, buy-ins, top-ups, play-money grants and limit
 * increases all throw `SuspendedError`. Hand settlement and cash-out of chips
 * already at a table still complete, so the books stay whole.
 */
export async function setSuspended(
  ctx: Ctx,
  input: { userId: Id; suspended: boolean; actor: Actor; reason: string },
): Promise<{ userId: Id; suspended: boolean }> {
  const userId = uuid(input.userId, 'userId');
  if (typeof input.suspended !== 'boolean') throw new ValidationError('suspended must be a boolean');
  const actor = operatorActor(input.actor);
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    if (user.suspended !== input.suspended) {
      await tx.query(
        `UPDATE wallet_user SET suspended = $2, suspended_reason = $3, suspended_at = $4, updated_at = $5 WHERE user_id = $1`,
        [userId, input.suspended, input.suspended ? reason : null, input.suspended ? iso(now) : null, iso(now)],
      );
    }
    await writeAudit(tx, {
      actor,
      action: input.suspended ? 'account.suspend' : 'account.unsuspend',
      objectType: 'wallet_user',
      objectId: userId,
      subjectUserId: userId,
      before: { suspended: user.suspended },
      after: { suspended: input.suspended },
      reason,
      now,
    });
    return { userId, suspended: input.suspended };
  });
}

/**
 * Freeze or unfreeze a player's cash account in one currency. Frozen means
 * money cannot leave it (buy-in, top-up, withdrawal); credits still arrive.
 */
export async function setWalletFrozen(
  ctx: Ctx,
  input: { userId: Id; currency: Currency; frozen: boolean; actor: Actor; reason: string },
): Promise<{ userId: Id; currency: Currency; frozen: boolean }> {
  const userId = uuid(input.userId, 'userId');
  const currency = currencyOf(input.currency);
  if (typeof input.frozen !== 'boolean') throw new ValidationError('frozen must be a boolean');
  const actor = operatorActor(input.actor);
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', currency, now);
    const before = await ctx.ledger.lockedBalance(tx, cashId);
    await ctx.ledger.setAccountStatus(tx, cashId, input.frozen ? 'frozen' : 'open');
    await writeAudit(tx, {
      actor,
      action: input.frozen ? 'wallet.freeze' : 'wallet.unfreeze',
      objectType: 'wallet_account',
      objectId: cashId,
      subjectUserId: userId,
      before: { status: before.status },
      after: { status: input.frozen ? 'frozen' : 'open', currency },
      reason,
      now,
    });
    return { userId, currency, frozen: input.frozen };
  });
}

/** Integrity flag: while set, every withdrawal by this user goes to manual review. */
export async function setWithdrawalReviewRequired(
  ctx: Ctx,
  input: { userId: Id; required: boolean; actor: Actor; reason: string },
): Promise<{ userId: Id; required: boolean }> {
  const userId = uuid(input.userId, 'userId');
  if (typeof input.required !== 'boolean') throw new ValidationError('required must be a boolean');
  const actor = operatorActor(input.actor);
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    await tx.query('UPDATE wallet_user SET withdrawal_review_required = $2, updated_at = $3 WHERE user_id = $1', [
      userId,
      input.required,
      iso(now),
    ]);
    await writeAudit(tx, {
      actor,
      action: input.required ? 'wallet.review_flag.set' : 'wallet.review_flag.clear',
      objectType: 'wallet_user',
      objectId: userId,
      subjectUserId: userId,
      before: { withdrawalReviewRequired: user.withdrawal_review_required },
      after: { withdrawalReviewRequired: input.required },
      reason,
      now,
    });
    return { userId, required: input.required };
  });
}

interface AuditRow {
  id: number | bigint;
  actor_type: 'admin' | 'system' | 'user';
  actor_id: Id | null;
  action: string;
  object_type: string;
  object_id: string;
  subject_user_id: Id | null;
  before_state: unknown;
  after_state: unknown;
  reason: string | null;
  created_at: Date;
}

/** Read the audit log, newest first. Filter by subject user and/or object. */
export async function listAuditLog(
  ctx: Ctx,
  filter: { subjectUserId?: Id; objectType?: string; objectId?: string; limit?: number } = {},
): Promise<AuditEntry[]> {
  const where: string[] = [];
  const params: (string | number)[] = [];
  if (filter.subjectUserId !== undefined) {
    params.push(uuid(filter.subjectUserId, 'subjectUserId'));
    where.push(`subject_user_id = $${params.length}`);
  }
  if (filter.objectType !== undefined) {
    params.push(filter.objectType);
    where.push(`object_type = $${params.length}`);
  }
  if (filter.objectId !== undefined) {
    params.push(filter.objectId);
    where.push(`object_id = $${params.length}`);
  }
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 100), 1), 500);
  params.push(limit);
  const res = await ctx.db.query<AuditRow>(
    `SELECT id, actor_type, actor_id, action, object_type, object_id, subject_user_id, before_state, after_state, reason, created_at
       FROM audit_log ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY id DESC LIMIT $${params.length}`,
    params,
  );
  return res.rows.map((r) => ({
    id: String(toInt(r.id)),
    actorType: r.actor_type,
    actorId: r.actor_id,
    action: r.action,
    objectType: r.object_type,
    objectId: r.object_id,
    subjectUserId: r.subject_user_id,
    before: r.before_state,
    after: r.after_state,
    reason: r.reason,
    createdAt: r.created_at,
  }));
}
