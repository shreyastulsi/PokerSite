import { randomUUID } from 'node:crypto';
import type { Db, Queryable, SqlParam } from '../db/types';
import type { PaymentAdapter } from './adapters';
import type { Clock } from './clock';
import type { WalletConfig } from './config';
import {
  ExcludedError,
  ForbiddenError,
  NotEligibleError,
  RealMoneyDisabledError,
  SuspendedError,
  ValidationError,
} from './errors';
import { Ledger, MAX_AMOUNT_CENTS } from './ledger';
import type { Actor, Cents, Currency, EligibilityGate, GateAction, GateDecision, Id } from './types';

/** Internal: shared context and helpers for the wallet's operation modules. Not part of the public API. */

export interface Ctx {
  db: Db;
  config: WalletConfig;
  clock: Clock;
  adapters: readonly PaymentAdapter[];
  gate: EligibilityGate | null;
  ledger: Ledger;
}

export function newId(): Id {
  return randomUUID();
}

export function iso(date: Date): string {
  return date.toISOString();
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Validate a uuid and return it lower-cased (the form Postgres stores). */
export function uuid(value: unknown, name: string): Id {
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) {
    throw new ValidationError(`${name} must be a uuid`);
  }
  return value.toLowerCase();
}

/** A strictly positive integer amount of cents within range. */
export function positiveCents(value: unknown, name: string): Cents {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0 || value > MAX_AMOUNT_CENTS) {
    throw new ValidationError(`${name} must be a positive integer number of cents`);
  }
  return value;
}

/** An integer amount of cents that may be zero. */
export function nonNegativeCents(value: unknown, name: string): Cents {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX_AMOUNT_CENTS) {
    throw new ValidationError(`${name} must be a non-negative integer number of cents`);
  }
  return value;
}

export function signedCents(value: unknown, name: string): Cents {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || Math.abs(value) > MAX_AMOUNT_CENTS) {
    throw new ValidationError(`${name} must be an integer number of cents`);
  }
  return value;
}

export function idempotencyKey(value: unknown, name = 'idempotencyKey'): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 200) {
    throw new ValidationError(`${name} must be a non-empty string of at most 200 characters`);
  }
  return value;
}

export function currencyOf(value: unknown): Currency {
  if (value !== 'USD' && value !== 'PLAY') throw new ValidationError('currency must be USD or PLAY');
  return value;
}

export function reasonText(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ValidationError('a reason is required');
  }
  if (value.length > 1000) throw new ValidationError('reason is too long');
  return value.trim();
}

export function opaqueToken(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 500) {
    throw new ValidationError(`${name} must be a non-empty string`);
  }
  return value;
}

/** Actor must be an admin with an id. Returns the admin id. */
export function adminId(actor: Actor): Id {
  if (actor === undefined || actor === null || actor.type !== 'admin') {
    throw new ForbiddenError('this action needs an admin actor');
  }
  return uuid(actor.id, 'actor.id');
}

/** Actor must be an admin (with id) or the system. */
export function operatorActor(actor: Actor): Actor {
  if (actor !== undefined && actor !== null && actor.type === 'system') return { type: 'system' };
  return { type: 'admin', id: adminId(actor) };
}

// ---------------------------------------------------------------------------
// Real-money switch and eligibility gate
// ---------------------------------------------------------------------------

export function assertRealMoney(ctx: Ctx): void {
  if (!ctx.config.realMoneyEnabled) throw new RealMoneyDisabledError();
}

/** USD is real money; every USD movement into or out of a wallet needs the switch on. */
export function assertCurrencyEnabled(ctx: Ctx, currency: Currency): void {
  if (currency === 'USD') assertRealMoney(ctx);
}

/**
 * Ask the eligibility gate. A missing gate or a gate that throws refuses the
 * action: fail closed.
 */
export async function checkGate(ctx: Ctx, userId: Id, action: GateAction, amountCents: Cents): Promise<GateDecision> {
  if (ctx.gate === null) return { allowed: false, reasonCode: 'no_eligibility_gate' };
  try {
    const decision = await ctx.gate.check({ userId, action, amountCents });
    if (decision.allowed === true) return { allowed: true };
    return { allowed: false, reasonCode: typeof decision.reasonCode === 'string' ? decision.reasonCode : 'refused' };
  } catch {
    return { allowed: false, reasonCode: 'eligibility_check_failed' };
  }
}

export function notEligible(decision: { allowed: false; reasonCode: string }): NotEligibleError {
  return new NotEligibleError('not eligible for this action', { reasonCode: decision.reasonCode });
}

/** The adapters that may run, in fail-over order. Empty while real money is off. */
export function adapterByName(ctx: Ctx, name: string | null): PaymentAdapter | null {
  if (name === null) return null;
  return ctx.adapters.find((a) => a.name === name) ?? null;
}

// ---------------------------------------------------------------------------
// Per-user state
// ---------------------------------------------------------------------------

export interface WalletUserRow {
  user_id: Id;
  suspended: boolean;
  suspended_reason: string | null;
  withdrawal_review_required: boolean;
}

/**
 * Create the user's wallet row if needed and lock it for the rest of the
 * transaction. Every user-initiated operation starts here, so operations of
 * one user run one at a time. Lock order: user row, then table, seat, payment
 * rows, then accounts in id order.
 */
export async function lockUser(tx: Queryable, userId: Id, now: Date): Promise<WalletUserRow> {
  await tx.query(
    `INSERT INTO wallet_user (user_id, created_at, updated_at) VALUES ($1, $2, $2) ON CONFLICT (user_id) DO NOTHING`,
    [userId, iso(now)],
  );
  const res = await tx.query<WalletUserRow>(
    `SELECT user_id, suspended, suspended_reason, withdrawal_review_required
       FROM wallet_user WHERE user_id = $1 FOR UPDATE`,
    [userId],
  );
  const row = res.rows[0];
  if (row === undefined) throw new Error('wallet: user row could not be created');
  return row;
}

export async function readUser(q: Queryable, userId: Id): Promise<WalletUserRow | null> {
  const res = await q.query<WalletUserRow>(
    'SELECT user_id, suspended, suspended_reason, withdrawal_review_required FROM wallet_user WHERE user_id = $1',
    [userId],
  );
  return res.rows[0] ?? null;
}

export function assertNotSuspended(user: WalletUserRow): void {
  if (user.suspended) throw new SuspendedError();
}

export interface RestrictionRow {
  id: Id;
  user_id: Id;
  type: 'self_exclusion' | 'cool_off';
  origin: 'player' | 'operator' | 'system';
  starts_at: Date;
  ends_at: Date | null;
  acknowledged_at: Date | null;
}

/**
 * Time-outs and self-exclusions in force at `now`.
 * A time-out ends by itself. A timed self-exclusion keeps blocking after its
 * end until the player acknowledges it; a permanent one never ends.
 */
export async function activeRestrictions(q: Queryable, userId: Id, now: Date): Promise<RestrictionRow[]> {
  const res = await q.query<RestrictionRow>(
    `SELECT id, user_id, type, origin, starts_at, ends_at, acknowledged_at
       FROM account_restriction
      WHERE user_id = $1
        AND lifted_at IS NULL
        AND starts_at <= $2
        AND (   (type = 'cool_off' AND ends_at > $2)
             OR (type = 'self_exclusion' AND (ends_at IS NULL OR ends_at > $2 OR acknowledged_at IS NULL)))
      ORDER BY starts_at`,
    [userId, iso(now)],
  );
  return res.rows;
}

export function excludedError(restrictions: readonly RestrictionRow[], now: Date): ExcludedError {
  const selfExcluded = restrictions.some((r) => r.type === 'self_exclusion');
  const permanent = restrictions.some((r) => r.type === 'self_exclusion' && r.ends_at === null);
  let latest: Date | null = null;
  for (const r of restrictions) {
    if (r.ends_at !== null && (latest === null || r.ends_at > latest)) latest = r.ends_at;
  }
  const awaitingAck = selfExcluded && !permanent && latest !== null && latest <= now;
  return new ExcludedError(selfExcluded ? 'self-exclusion is in force' : 'a time-out is in force', {
    restriction: selfExcluded ? 'self_exclusion' : 'cool_off',
    permanent,
    endsAt: permanent || latest === null ? null : latest.toISOString(),
    awaitingAcknowledgement: awaitingAck,
  });
}

// ---------------------------------------------------------------------------
// Audit log and status history
// ---------------------------------------------------------------------------

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export interface AuditInput {
  actor: Actor;
  action: string;
  objectType: string;
  objectId: string;
  subjectUserId?: Id | null;
  /** Never put payment tokens, card data or identity documents here. */
  before?: JsonValue;
  after?: JsonValue;
  reason?: string | null;
  now: Date;
}

export async function writeAudit(tx: Queryable, input: AuditInput): Promise<void> {
  await tx.query(
    `INSERT INTO audit_log
       (actor_type, actor_id, action, object_type, object_id, subject_user_id, before_state, after_state, reason, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10)`,
    [
      input.actor.type,
      input.actor.id ?? null,
      input.action,
      input.objectType,
      input.objectId,
      input.subjectUserId ?? null,
      input.before === undefined ? null : JSON.stringify(input.before),
      input.after === undefined ? null : JSON.stringify(input.after),
      input.reason ?? null,
      iso(input.now),
    ],
  );
}

/** Columns a status transition may set, per table. Names are code constants, never user input. */
const SETTABLE: Record<'deposit' | 'withdrawal', ReadonlySet<string>> = {
  deposit: new Set([
    'failure_code',
    'processor',
    'processor_ref',
    'refund_status',
    'chargeback_hold_id',
    'submitted_at',
    'authorized_at',
    'credited_at',
    'cleared_at',
    'closed_at',
  ]),
  withdrawal: new Set([
    'failure_code',
    'review_reasons',
    'review_decision',
    'reviewed_by',
    'reviewed_at',
    'review_note',
    'processor',
    'processor_ref',
    'requested_at',
    'sent_at',
    'confirmed_at',
    'failed_at',
    'closed_at',
  ]),
};

export interface TransitionInput {
  table: 'deposit' | 'withdrawal';
  id: Id;
  from: string;
  to: string;
  set?: Readonly<Record<string, SqlParam>>;
  actor: Actor;
  reason?: string | null;
  now: Date;
}

/**
 * Move a deposit or withdrawal to a new status, set the given columns, and
 * append the change to `payment_status_event`. The row must already be locked
 * by the caller and be in status `from`.
 */
export async function transition(tx: Queryable, input: TransitionInput): Promise<void> {
  const allowed = SETTABLE[input.table];
  const assignments = ['status = $2', 'updated_at = $3'];
  const params: SqlParam[] = [input.id, input.to, iso(input.now), input.from];
  for (const [column, value] of Object.entries(input.set ?? {})) {
    if (!allowed.has(column)) throw new Error(`wallet: column ${column} is not settable on ${input.table}`);
    params.push(value);
    const cast = column === 'review_reasons' ? '::text[]' : '';
    assignments.push(`${column} = $${params.length}${cast}`);
  }
  const res = await tx.query(
    `UPDATE ${input.table} SET ${assignments.join(', ')} WHERE id = $1 AND status = $4`,
    params,
  );
  if (res.rowCount !== 1) {
    throw new Error(`wallet: ${input.table} ${input.id} was not in status ${input.from}`);
  }
  await tx.query(
    `INSERT INTO payment_status_event (object_type, object_id, from_status, to_status, reason, actor_type, actor_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [input.table, input.id, input.from, input.to, input.reason ?? null, input.actor.type, input.actor.id ?? null, iso(input.now)],
  );
}

/** Update columns of a deposit or withdrawal without changing its status. */
export async function setColumns(
  tx: Queryable,
  table: 'deposit' | 'withdrawal',
  id: Id,
  set: Readonly<Record<string, SqlParam>>,
  now: Date,
): Promise<void> {
  const allowed = SETTABLE[table];
  const assignments = ['updated_at = $2'];
  const params: SqlParam[] = [id, iso(now)];
  for (const [column, value] of Object.entries(set)) {
    if (!allowed.has(column)) throw new Error(`wallet: column ${column} is not settable on ${table}`);
    params.push(value);
    assignments.push(`${column} = $${params.length}`);
  }
  await tx.query(`UPDATE ${table} SET ${assignments.join(', ')} WHERE id = $1`, params);
}
