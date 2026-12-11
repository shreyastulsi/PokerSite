import type { Queryable } from '../db/types';
import { InvalidStateError, LimitExceededError, ValidationError } from './errors';
import {
  activeRestrictions,
  assertNotSuspended,
  excludedError,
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
import {
  LIMIT_WINDOWS,
  type Actor,
  type Cents,
  type CoolOffDuration,
  type DepositLimitView,
  type Id,
  type LimitWindow,
  type ResponsiblePlayStatus,
  type Restriction,
  type SelfExclusionPeriod,
  type SetDepositLimitInput,
  type SetDepositLimitResult,
} from './types';

/**
 * Responsible-play controls: deposit limits, time-outs and self-exclusion.
 * Nothing here can shorten or remove a restriction once it is set.
 */

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

/** Rolling window lengths. */
export const WINDOW_MS: Record<LimitWindow, number> = {
  daily: DAY_MS,
  weekly: 7 * DAY_MS,
  monthly: 30 * DAY_MS,
};

const COOL_OFF_MS: Record<CoolOffDuration, number> = {
  '1h': HOUR_MS,
  '4h': 4 * HOUR_MS,
  '24h': DAY_MS,
};

/**
 * Self-exclusion lengths. The month-based periods are fixed day counts that
 * are never shorter than the calendar period they are named after.
 */
const SELF_EXCLUSION_MS: Record<Exclude<SelfExclusionPeriod, 'permanent'>, number> = {
  '24h': DAY_MS,
  '1w': 7 * DAY_MS,
  '1m': 31 * DAY_MS,
  '6m': 184 * DAY_MS,
  '1y': 366 * DAY_MS,
};

function limitWindow(value: unknown): LimitWindow {
  if (value !== 'daily' && value !== 'weekly' && value !== 'monthly') {
    throw new ValidationError('window must be daily, weekly or monthly');
  }
  return value;
}

// ---------------------------------------------------------------------------
// Deposit limits
// ---------------------------------------------------------------------------

interface LimitRow {
  window_kind: LimitWindow;
  amount_cents: number | bigint;
}

interface PendingRow {
  id: Id;
  window_kind: LimitWindow;
  new_amount_cents: number | bigint | null;
  requested_at: Date;
  effective_at: Date;
}

/**
 * What counts against a deposit limit in the window ending at `now`:
 * deposits that were sent to a processor and not failed, returned or
 * refunded, minus (when configured) withdrawals confirmed paid. Never below 0.
 */
export async function depositUsage(ctx: Ctx, q: Queryable, userId: Id, window: LimitWindow, now: Date): Promise<Cents> {
  const since = iso(new Date(now.getTime() - WINDOW_MS[window]));
  const deposits = await q.query<{ total: string | number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM deposit
      WHERE user_id = $1 AND submitted_at > $2
        AND status IN ('submitted', 'authorized', 'credited', 'credited_held', 'disputed')`,
    [userId, since],
  );
  let used = toInt(deposits.rows[0]?.total ?? 0);
  if (ctx.config.responsiblePlay.depositLimitNetOfWithdrawals) {
    const withdrawals = await q.query<{ total: string | number }>(
      `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM withdrawal
        WHERE user_id = $1 AND status = 'paid' AND confirmed_at > $2`,
      [userId, since],
    );
    used -= toInt(withdrawals.rows[0]?.total ?? 0);
  }
  return Math.max(0, used);
}

async function limitRows(q: Queryable, userId: Id): Promise<Map<LimitWindow, Cents>> {
  const res = await q.query<LimitRow>('SELECT window_kind, amount_cents FROM deposit_limit WHERE user_id = $1', [userId]);
  const map = new Map<LimitWindow, Cents>();
  for (const row of res.rows) map.set(row.window_kind, toInt(row.amount_cents));
  return map;
}

/**
 * The error to raise if depositing `amountCents` now would exceed any of the
 * user's limits, or null. Call inside the confirm transaction, under the user lock.
 */
export async function depositLimitViolation(
  ctx: Ctx,
  tx: Queryable,
  userId: Id,
  amountCents: Cents,
  now: Date,
): Promise<LimitExceededError | null> {
  const limits = await limitRows(tx, userId);
  for (const window of LIMIT_WINDOWS) {
    const limitCents = limits.get(window);
    if (limitCents === undefined) continue;
    const usedCents = await depositUsage(ctx, tx, userId, window, now);
    if (usedCents + amountCents > limitCents) {
      return new LimitExceededError(`${window} deposit limit would be exceeded`, {
        limit: 'deposit',
        window,
        limitCents,
        usedCents,
        remainingCents: Math.max(0, limitCents - usedCents),
      });
    }
  }
  return null;
}

async function pendingChange(q: Queryable, userId: Id, window: LimitWindow, forUpdate = false): Promise<PendingRow | null> {
  const res = await q.query<PendingRow>(
    `SELECT id, window_kind, new_amount_cents, requested_at, effective_at
       FROM deposit_limit_change
      WHERE user_id = $1 AND window_kind = $2 AND status = 'pending'${forUpdate ? ' FOR UPDATE' : ''}`,
    [userId, window],
  );
  return res.rows[0] ?? null;
}

async function limitView(ctx: Ctx, q: Queryable, userId: Id, window: LimitWindow, now: Date): Promise<DepositLimitView> {
  const amountCents = (await limitRows(q, userId)).get(window) ?? null;
  const usedCents = await depositUsage(ctx, q, userId, window, now);
  const pending = await pendingChange(q, userId, window);
  return {
    window,
    amountCents,
    usedCents,
    remainingCents: amountCents === null ? null : Math.max(0, amountCents - usedCents),
    pending:
      pending === null
        ? null
        : {
            newAmountCents: pending.new_amount_cents === null ? null : toInt(pending.new_amount_cents),
            requestedAt: pending.requested_at,
            effectiveAt: pending.effective_at,
            confirmable: pending.effective_at <= now,
          },
  };
}

async function applyLimit(tx: Queryable, userId: Id, window: LimitWindow, amountCents: Cents | null, now: Date): Promise<void> {
  if (amountCents === null) {
    await tx.query('DELETE FROM deposit_limit WHERE user_id = $1 AND window_kind = $2', [userId, window]);
    return;
  }
  await tx.query(
    `INSERT INTO deposit_limit (user_id, window_kind, amount_cents, set_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, window_kind) DO UPDATE SET amount_cents = EXCLUDED.amount_cents, set_at = EXCLUDED.set_at`,
    [userId, window, amountCents, iso(now)],
  );
}

async function recordChange(
  tx: Queryable,
  userId: Id,
  window: LimitWindow,
  oldAmount: Cents | null,
  newAmount: Cents | null,
  status: 'applied' | 'pending',
  effectiveAt: Date,
  now: Date,
): Promise<void> {
  await tx.query(
    `INSERT INTO deposit_limit_change
       (id, user_id, window_kind, old_amount_cents, new_amount_cents, status, requested_at, effective_at, resolved_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [newId(), userId, window, oldAmount, newAmount, status, iso(now), iso(effectiveAt), status === 'applied' ? iso(now) : null],
  );
}

/**
 * Set, lower, raise or remove a deposit limit.
 * - A first limit or a lower one applies at once (and cancels a pending increase).
 * - A higher limit or a removal becomes 'pending': the old limit stays in
 *   force, and the player must call `confirmDepositLimitIncrease` after the
 *   cooling period (`limitIncreaseDelayHours`).
 */
export async function setDepositLimit(ctx: Ctx, input: SetDepositLimitInput): Promise<SetDepositLimitResult> {
  const userId = uuid(input.userId, 'userId');
  const window = limitWindow(input.window);
  const rp = ctx.config.responsiblePlay;
  let requested: Cents | null = null;
  if (input.amountCents !== null) {
    requested = positiveCents(input.amountCents, 'amountCents');
    if (requested < rp.depositLimitMinCents || requested > rp.depositLimitMaxCents) {
      throw new ValidationError('deposit limit is outside the allowed range', {
        minCents: rp.depositLimitMinCents,
        maxCents: rp.depositLimitMaxCents,
      });
    }
  }
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const current = (await limitRows(tx, userId)).get(window) ?? null;

    const tightening = requested !== null && (current === null || requested <= current);
    if (tightening) {
      const unchanged = requested === current && (await pendingChange(tx, userId, window)) === null;
      if (unchanged) {
        return { outcome: 'unchanged' as const, effectiveAt: null, limit: await limitView(ctx, tx, userId, window, now) };
      }
      // Restrictive changes are always allowed, even for a suspended or excluded account.
      await tx.query(
        `UPDATE deposit_limit_change SET status = 'cancelled', resolved_at = $3
          WHERE user_id = $1 AND window_kind = $2 AND status = 'pending'`,
        [userId, window, iso(now)],
      );
      await applyLimit(tx, userId, window, requested, now);
      await recordChange(tx, userId, window, current, requested, 'applied', now, now);
      return { outcome: 'applied' as const, effectiveAt: now, limit: await limitView(ctx, tx, userId, window, now) };
    }

    if (current === null) {
      // No limit and none requested: nothing to do.
      return { outcome: 'unchanged' as const, effectiveAt: null, limit: await limitView(ctx, tx, userId, window, now) };
    }

    // Loosening: a raise or a removal.
    assertNotSuspended(user);
    const restrictions = await activeRestrictions(tx, userId, now);
    if (restrictions.length > 0) throw excludedError(restrictions, now);

    await tx.query(
      `UPDATE deposit_limit_change SET status = 'cancelled', resolved_at = $3
        WHERE user_id = $1 AND window_kind = $2 AND status = 'pending'`,
      [userId, window, iso(now)],
    );
    const effectiveAt = new Date(now.getTime() + rp.limitIncreaseDelayHours * HOUR_MS);
    await recordChange(tx, userId, window, current, requested, 'pending', effectiveAt, now);
    return { outcome: 'pending' as const, effectiveAt, limit: await limitView(ctx, tx, userId, window, now) };
  });
}

/** Apply a pending increase or removal once its cooling period is over. */
export async function confirmDepositLimitIncrease(
  ctx: Ctx,
  input: { userId: Id; window: LimitWindow },
): Promise<DepositLimitView> {
  const userId = uuid(input.userId, 'userId');
  const window = limitWindow(input.window);
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    assertNotSuspended(user);
    const restrictions = await activeRestrictions(tx, userId, now);
    if (restrictions.length > 0) throw excludedError(restrictions, now);

    const pending = await pendingChange(tx, userId, window, true);
    if (pending === null) throw new InvalidStateError('there is no pending limit change to confirm', { window });
    if (pending.effective_at > now) {
      throw new InvalidStateError('the cooling period for this limit change is not over yet', {
        window,
        effectiveAt: pending.effective_at.toISOString(),
      });
    }
    const newAmount = pending.new_amount_cents === null ? null : toInt(pending.new_amount_cents);
    await applyLimit(tx, userId, window, newAmount, now);
    await tx.query(`UPDATE deposit_limit_change SET status = 'applied', resolved_at = $2 WHERE id = $1`, [pending.id, iso(now)]);
    return limitView(ctx, tx, userId, window, now);
  });
}

/** Withdraw a pending increase or removal. Always allowed. */
export async function cancelDepositLimitIncrease(
  ctx: Ctx,
  input: { userId: Id; window: LimitWindow },
): Promise<DepositLimitView> {
  const userId = uuid(input.userId, 'userId');
  const window = limitWindow(input.window);
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    await tx.query(
      `UPDATE deposit_limit_change SET status = 'cancelled', resolved_at = $3
        WHERE user_id = $1 AND window_kind = $2 AND status = 'pending'`,
      [userId, window, iso(now)],
    );
    return limitView(ctx, tx, userId, window, now);
  });
}

// ---------------------------------------------------------------------------
// Time-outs and self-exclusion
// ---------------------------------------------------------------------------

async function insertRestriction(
  tx: Queryable,
  p: {
    userId: Id;
    type: 'self_exclusion' | 'cool_off';
    origin: 'player' | 'operator' | 'system';
    reasonCode: string;
    reasonShown: string;
    params: Record<string, string>;
    endsAt: Date | null;
    actor: Actor;
    now: Date;
  },
): Promise<Restriction> {
  const id = newId();
  await tx.query(
    `INSERT INTO account_restriction
       (id, user_id, type, origin, reason_code, reason_shown, params, starts_at, ends_at, created_by_type, created_by_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $8)`,
    [
      id,
      p.userId,
      p.type,
      p.origin,
      p.reasonCode,
      p.reasonShown,
      JSON.stringify(p.params),
      iso(p.now),
      p.endsAt === null ? null : iso(p.endsAt),
      p.actor.type,
      p.actor.id ?? null,
    ],
  );
  return { id, userId: p.userId, type: p.type, origin: p.origin, startsAt: p.now, endsAt: p.endsAt };
}

function restrictionActor(userId: Id, actor: Actor | undefined): { actor: Actor; origin: 'player' | 'operator' | 'system' } {
  if (actor === undefined || actor.type === 'user') {
    if (actor !== undefined && uuid(actor.id, 'actor.id') !== userId) {
      throw new ValidationError('a user can only restrict their own account');
    }
    return { actor: { type: 'user', id: userId }, origin: 'player' };
  }
  const operator = operatorActor(actor);
  return { actor: operator, origin: operator.type === 'admin' ? 'operator' : 'system' };
}

/**
 * Start a short time-out. Blocks deposits and buy-ins until it ends; cannot be
 * cancelled. The caller must stand the player up at the next hand boundary.
 */
export async function startCoolOff(
  ctx: Ctx,
  input: { userId: Id; duration: CoolOffDuration; actor?: Actor; reason?: string },
): Promise<Restriction> {
  const userId = uuid(input.userId, 'userId');
  if (!ctx.config.responsiblePlay.coolOffOptions.includes(input.duration)) {
    throw new ValidationError('unsupported time-out duration', { duration: String(input.duration) });
  }
  const { actor, origin } = restrictionActor(userId, input.actor);
  const reason = origin === 'player' ? null : reasonText(input.reason);
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    const restriction = await insertRestriction(tx, {
      userId,
      type: 'cool_off',
      origin,
      reasonCode: origin === 'player' ? 'player_request' : 'operator_applied',
      reasonShown: origin === 'player' ? 'Time-out you started' : 'Time-out applied to your account',
      params: { duration: input.duration },
      endsAt: new Date(now.getTime() + COOL_OFF_MS[input.duration]),
      actor,
      now,
    });
    await writeAudit(tx, {
      actor,
      action: 'responsible_play.cool_off.start',
      objectType: 'account_restriction',
      objectId: restriction.id,
      subjectUserId: userId,
      after: { duration: input.duration, endsAt: restriction.endsAt === null ? null : iso(restriction.endsAt) },
      reason,
      now,
    });
    return restriction;
  });
}

/**
 * Self-exclude. Blocks deposits and buy-ins for the period; cannot be
 * shortened or cancelled. Withdrawing an existing balance stays possible
 * (`withdrawalDuringExclusion`). Staff may apply one on a player's request
 * (pass an admin `actor` and a `reason`).
 */
export async function selfExclude(
  ctx: Ctx,
  input: { userId: Id; period: SelfExclusionPeriod; actor?: Actor; reason?: string },
): Promise<Restriction> {
  const userId = uuid(input.userId, 'userId');
  if (!ctx.config.responsiblePlay.selfExclusionPeriods.includes(input.period)) {
    throw new ValidationError('unsupported self-exclusion period', { period: String(input.period) });
  }
  const { actor, origin } = restrictionActor(userId, input.actor);
  const reason = origin === 'player' ? null : reasonText(input.reason);
  const now = ctx.clock.now();
  const endsAt = input.period === 'permanent' ? null : new Date(now.getTime() + SELF_EXCLUSION_MS[input.period]);
  return ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    const restriction = await insertRestriction(tx, {
      userId,
      type: 'self_exclusion',
      origin,
      reasonCode: origin === 'player' ? 'player_request' : 'operator_applied',
      reasonShown: origin === 'player' ? 'Self-exclusion you started' : 'Self-exclusion applied at your request',
      params: { period: input.period },
      endsAt,
      actor,
      now,
    });
    // A pending limit increase does not survive a self-exclusion.
    await tx.query(
      `UPDATE deposit_limit_change SET status = 'cancelled', resolved_at = $2 WHERE user_id = $1 AND status = 'pending'`,
      [userId, iso(now)],
    );
    await writeAudit(tx, {
      actor,
      action: 'responsible_play.self_exclusion.start',
      objectType: 'account_restriction',
      objectId: restriction.id,
      subjectUserId: userId,
      after: { period: input.period, endsAt: endsAt === null ? null : iso(endsAt) },
      reason,
      now,
    });
    return restriction;
  });
}

/**
 * After a timed self-exclusion has run its full length, the player signs in
 * and acknowledges; only then does access return. Throws `InvalidStateError`
 * while any exclusion is still running, and for a permanent one.
 */
export async function acknowledgeExclusionEnd(ctx: Ctx, input: { userId: Id }): Promise<ResponsiblePlayStatus> {
  const userId = uuid(input.userId, 'userId');
  const now = ctx.clock.now();
  await ctx.db.tx(async (tx) => {
    await lockUser(tx, userId, now);
    const active = (await activeRestrictions(tx, userId, now)).filter((r) => r.type === 'self_exclusion');
    if (active.length === 0) return;
    const running = active.filter((r) => r.ends_at === null || r.ends_at > now);
    if (running.length > 0) {
      throw new InvalidStateError('self-exclusion is still running and cannot be ended early', {
        permanent: running.some((r) => r.ends_at === null),
      });
    }
    await tx.query(
      `UPDATE account_restriction SET acknowledged_at = $2
        WHERE user_id = $1 AND type = 'self_exclusion' AND lifted_at IS NULL
          AND acknowledged_at IS NULL AND ends_at IS NOT NULL AND ends_at <= $2`,
      [userId, iso(now)],
    );
    await writeAudit(tx, {
      actor: { type: 'user', id: userId },
      action: 'responsible_play.self_exclusion.acknowledge_end',
      objectType: 'wallet_user',
      objectId: userId,
      subjectUserId: userId,
      now,
    });
  });
  return getResponsiblePlayStatus(ctx, userId);
}

export async function getResponsiblePlayStatus(ctx: Ctx, userIdInput: Id): Promise<ResponsiblePlayStatus> {
  const userId = uuid(userIdInput, 'userId');
  const now = ctx.clock.now();
  const q = ctx.db;
  const limits = {
    daily: await limitView(ctx, q, userId, 'daily', now),
    weekly: await limitView(ctx, q, userId, 'weekly', now),
    monthly: await limitView(ctx, q, userId, 'monthly', now),
  };
  const restrictions = await activeRestrictions(q, userId, now);
  let coolOffEndsAt: Date | null = null;
  let exclusionEndsAt: Date | null = null;
  let permanent = false;
  let selfExcluded = false;
  for (const r of restrictions) {
    if (r.type === 'cool_off') {
      if (r.ends_at !== null && (coolOffEndsAt === null || r.ends_at > coolOffEndsAt)) coolOffEndsAt = r.ends_at;
    } else {
      selfExcluded = true;
      if (r.ends_at === null) permanent = true;
      else if (exclusionEndsAt === null || r.ends_at > exclusionEndsAt) exclusionEndsAt = r.ends_at;
    }
  }
  const endsAt = permanent ? null : exclusionEndsAt;
  return {
    userId,
    limits,
    coolOffEndsAt,
    selfExclusion: {
      active: selfExcluded,
      permanent,
      endsAt,
      awaitingAcknowledgement: selfExcluded && !permanent && endsAt !== null && endsAt <= now,
    },
    blocked: restrictions.length > 0,
  };
}
