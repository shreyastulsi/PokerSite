import type { Queryable } from '../db/types';
import { DuplicateError, InvalidStateError, NotFoundError } from './errors';
import {
  currencyOf,
  idempotencyKey,
  iso,
  lockUser,
  newId,
  operatorActor,
  positiveCents,
  reasonText,
  uuid,
  writeAudit,
  type Ctx,
} from './internal';
import { toInt } from './ledger';
import type { Actor, Cents, Currency, Hold, Id, PlaceHoldInput } from './types';

/**
 * Operator holds. A hold moves money from the player's cash account to the
 * player's held account (a real ledger transfer), so held money cannot be
 * played or withdrawn and never needs a separate "available" calculation.
 */

export interface HoldRow {
  id: Id;
  idempotency_key: string;
  user_id: Id;
  currency: Currency;
  amount_cents: number | bigint;
  reason_code: string;
  reason: string;
  status: 'active' | 'released' | 'forfeited';
  deposit_id: Id | null;
  created_at: Date;
  closed_at: Date | null;
}

const HOLD_COLUMNS =
  'id, idempotency_key, user_id, currency, amount_cents, reason_code, reason, status, deposit_id, created_at, closed_at';

export function mapHold(row: HoldRow): Hold {
  return {
    id: row.id,
    userId: row.user_id,
    currency: row.currency,
    amountCents: toInt(row.amount_cents),
    reasonCode: row.reason_code,
    reason: row.reason,
    status: row.status,
    depositId: row.deposit_id,
    createdAt: row.created_at,
    closedAt: row.closed_at,
  };
}

export async function findHold(q: Queryable, holdId: Id, forUpdate = false): Promise<HoldRow | null> {
  const res = await q.query<HoldRow>(
    `SELECT ${HOLD_COLUMNS} FROM wallet_hold WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [holdId],
  );
  return res.rows[0] ?? null;
}

export interface PlaceHoldTxInput {
  userId: Id;
  currency: Currency;
  amountCents: Cents;
  reasonCode: string;
  reason: string;
  actor: Actor;
  idempotencyKey: string;
  depositId?: Id | null;
  now: Date;
}

/** Move `amountCents` from cash to held and record the hold. Caller holds the user lock. */
export async function placeHoldTx(ctx: Ctx, tx: Queryable, input: PlaceHoldTxInput): Promise<HoldRow> {
  const holdId = newId();
  const cashId = await ctx.ledger.ensureUserAccount(tx, input.userId, 'player_cash', input.currency, input.now);
  const heldId = await ctx.ledger.ensureUserAccount(tx, input.userId, 'player_held', input.currency, input.now);
  const posted = await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `hold:${holdId}:place`,
    kind: 'hold',
    currency: input.currency,
    legs: [
      { accountId: cashId, amountCents: -input.amountCents },
      { accountId: heldId, amountCents: input.amountCents },
    ],
    fingerprint: { holdId, userId: input.userId, amountCents: input.amountCents },
    causeType: 'hold',
    causeId: holdId,
    actor: input.actor,
    memo: input.reasonCode,
    now: input.now,
    allowFrozenDebit: true,
  });
  await tx.query(
    `INSERT INTO wallet_hold
       (id, idempotency_key, user_id, currency, amount_cents, reason_code, reason, status, deposit_id,
        placed_by_type, placed_by_id, hold_transfer_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', $8, $9, $10, $11, $12)`,
    [
      holdId,
      input.idempotencyKey,
      input.userId,
      input.currency,
      input.amountCents,
      input.reasonCode,
      input.reason,
      input.depositId ?? null,
      input.actor.type,
      input.actor.id ?? null,
      posted.transferId,
      iso(input.now),
    ],
  );
  return (await findHold(tx, holdId)) as HoldRow;
}

/** Return an active hold to cash. Caller holds the user lock and the hold row lock. */
export async function releaseHoldTx(
  ctx: Ctx,
  tx: Queryable,
  hold: HoldRow,
  actor: Actor,
  reason: string,
  now: Date,
): Promise<void> {
  const amountCents = toInt(hold.amount_cents);
  const cashId = await ctx.ledger.ensureUserAccount(tx, hold.user_id, 'player_cash', hold.currency, now);
  const heldId = await ctx.ledger.ensureUserAccount(tx, hold.user_id, 'player_held', hold.currency, now);
  const posted = await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `hold:${hold.id}:release`,
    kind: 'hold_release',
    currency: hold.currency,
    legs: [
      { accountId: heldId, amountCents: -amountCents },
      { accountId: cashId, amountCents },
    ],
    fingerprint: { holdId: hold.id, amountCents },
    causeType: 'hold',
    causeId: hold.id,
    actor,
    now,
  });
  await tx.query(
    `UPDATE wallet_hold
        SET status = 'released', closed_by_type = $2, closed_by_id = $3, close_reason = $4, close_transfer_id = $5, closed_at = $6
      WHERE id = $1`,
    [hold.id, actor.type, actor.id ?? null, reason, posted.transferId, iso(now)],
  );
}

/** Mark a hold as applied against a lost chargeback. The ledger movement is posted by the caller. */
export async function forfeitHoldTx(
  tx: Queryable,
  hold: HoldRow,
  transferId: Id,
  reason: string,
  now: Date,
): Promise<void> {
  await tx.query(
    `UPDATE wallet_hold
        SET status = 'forfeited', closed_by_type = 'system', close_reason = $2, close_transfer_id = $3, closed_at = $4
      WHERE id = $1`,
    [hold.id, reason, transferId, iso(now)],
  );
}

// ---------------------------------------------------------------------------
// Admin operations
// ---------------------------------------------------------------------------

export async function placeHold(ctx: Ctx, input: PlaceHoldInput): Promise<Hold> {
  const userId = uuid(input.userId, 'userId');
  const currency = currencyOf(input.currency);
  const requested = input.amountCents === 'all' ? 'all' : positiveCents(input.amountCents, 'amountCents');
  const reason = reasonText(input.reason);
  const reasonCode = input.reasonCode === undefined ? 'manual' : idempotencyKey(input.reasonCode, 'reasonCode');
  const actor = operatorActor(input.actor);
  const key = idempotencyKey(input.idempotencyKey);
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);

    const existing = await tx.query<HoldRow>(`SELECT ${HOLD_COLUMNS} FROM wallet_hold WHERE idempotency_key = $1`, [key]);
    const prior = existing.rows[0];
    if (prior !== undefined) {
      const sameAmount = requested === 'all' || toInt(prior.amount_cents) === requested;
      if (prior.user_id !== userId || prior.currency !== currency || !sameAmount) {
        throw new DuplicateError('idempotency key was already used for a different hold', { idempotencyKey: key });
      }
      return mapHold(prior);
    }

    let amountCents: Cents;
    if (requested === 'all') {
      const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', currency, now);
      amountCents = (await ctx.ledger.lockedBalance(tx, cashId)).balanceCents;
      if (amountCents <= 0) throw new InvalidStateError('the wallet has no balance to hold');
    } else {
      amountCents = requested;
    }

    const hold = await placeHoldTx(ctx, tx, { userId, currency, amountCents, reasonCode, reason, actor, idempotencyKey: key, now });
    await writeAudit(tx, {
      actor,
      action: 'wallet.hold.place',
      objectType: 'wallet_hold',
      objectId: hold.id,
      subjectUserId: userId,
      after: { currency, amountCents, reasonCode },
      reason,
      now,
    });
    return mapHold(hold);
  });
}

export async function releaseHold(ctx: Ctx, input: { holdId: Id; actor: Actor; reason: string }): Promise<Hold> {
  const holdId = uuid(input.holdId, 'holdId');
  const reason = reasonText(input.reason);
  const actor = operatorActor(input.actor);
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const peek = await findHold(tx, holdId);
    if (peek === null) throw new NotFoundError('hold not found', { holdId });
    await lockUser(tx, peek.user_id, now);
    const hold = (await findHold(tx, holdId, true)) as HoldRow;
    if (hold.status === 'released') return mapHold(hold);
    if (hold.status !== 'active') {
      throw new InvalidStateError('hold was applied against a chargeback and cannot be released', { status: hold.status });
    }
    await releaseHoldTx(ctx, tx, hold, actor, reason, now);
    await writeAudit(tx, {
      actor,
      action: 'wallet.hold.release',
      objectType: 'wallet_hold',
      objectId: hold.id,
      subjectUserId: hold.user_id,
      before: { status: 'active', amountCents: toInt(hold.amount_cents) },
      after: { status: 'released' },
      reason,
      now,
    });
    return mapHold((await findHold(tx, holdId)) as HoldRow);
  });
}

export async function listHolds(ctx: Ctx, userIdInput: Id): Promise<Hold[]> {
  const userId = uuid(userIdInput, 'userId');
  const res = await ctx.db.query<HoldRow>(
    `SELECT ${HOLD_COLUMNS} FROM wallet_hold WHERE user_id = $1 ORDER BY created_at, id`,
    [userId],
  );
  return res.rows.map(mapHold);
}
