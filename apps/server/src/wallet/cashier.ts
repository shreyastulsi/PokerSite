import type { Queryable } from '../db/types';
import type { DepositOutcome, LookupOutcome, PaymentAdapter, PayoutOutcome, RefundOutcome } from './adapters';
import { computeFee } from './config';
import {
  DuplicateError,
  ForbiddenError,
  InsufficientFundsError,
  InvalidStateError,
  LimitExceededError,
  NotFoundError,
  SuspendedError,
  ValidationError,
  WalletError,
  WalletFrozenError,
} from './errors';
import { findHold, forfeitHoldTx, placeHoldTx, releaseHoldTx } from './holds';
import {
  activeRestrictions,
  adapterByName,
  adminId,
  assertNotSuspended,
  assertRealMoney,
  checkGate,
  excludedError,
  idempotencyKey,
  iso,
  lockUser,
  newId,
  notEligible,
  opaqueToken,
  positiveCents,
  reasonText,
  setColumns,
  transition,
  uuid,
  writeAudit,
  type Ctx,
  type WalletUserRow,
} from './internal';
import { toInt } from './ledger';
import { depositLimitViolation } from './responsiblePlay';
import {
  RAILS,
  SYSTEM_ACTOR,
  WITHDRAWAL_SPEEDS,
  type Actor,
  type Cents,
  type ConfirmDepositInput,
  type ConfirmDepositResult,
  type ConfirmWithdrawalInput,
  type Deposit,
  type DepositStatus,
  type FeeQuote,
  type GateDecision,
  type Id,
  type ProcessorEvent,
  type ProcessorEventResult,
  type ProcessorEventType,
  type QuoteInput,
  type Rail,
  type ReconcilePendingReport,
  type ReviewReason,
  type StartDepositInput,
  type StartDepositResult,
  type StartWithdrawalInput,
  type StartWithdrawalResult,
  type Withdrawal,
  type WithdrawalSpeed,
  type WithdrawalStatus,
} from './types';

/**
 * The cashier: fee quotes, the deposit and withdrawal state machines, the
 * calls to payment processors (with fail-over), processor events, and refunds.
 *
 * Rules that hold throughout:
 *  - A processor is never called inside a database transaction. The intent
 *    (a `payment_attempt` row with status 'started') is committed first, the
 *    call is made, and the outcome is applied in a second transaction.
 *  - A deposit is never shown as failed, and a withdrawal never as paid,
 *    while the processor's answer is unknown.
 *  - Payment method tokens are stored but never returned, logged or audited.
 */

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

interface DepositRow {
  id: Id;
  user_id: Id;
  idempotency_key: string;
  rail: Rail;
  method_ref: string;
  amount_cents: number | bigint;
  fee_cents: number | bigint;
  fee_schedule_version: number;
  status: DepositStatus;
  failure_code: string | null;
  processor: string | null;
  processor_ref: string | null;
  refund_status: 'pending' | 'accepted' | 'unknown' | null;
  chargeback_hold_id: Id | null;
  created_at: Date;
  submitted_at: Date | null;
  credited_at: Date | null;
  cleared_at: Date | null;
  updated_at: Date;
}

const DEPOSIT_COLUMNS =
  'id, user_id, idempotency_key, rail, method_ref, amount_cents, fee_cents, fee_schedule_version, status, failure_code, ' +
  'processor, processor_ref, refund_status, chargeback_hold_id, created_at, submitted_at, credited_at, cleared_at, updated_at';

interface WithdrawalRow {
  id: Id;
  user_id: Id;
  idempotency_key: string;
  speed: WithdrawalSpeed;
  method_ref: string;
  amount_cents: number | bigint;
  fee_cents: number | bigint;
  fee_schedule_version: number;
  status: WithdrawalStatus;
  failure_code: string | null;
  review_reasons: ReviewReason[];
  review_decision: 'approved' | 'rejected' | null;
  reviewed_by: Id | null;
  processor: string | null;
  processor_ref: string | null;
  created_at: Date;
  requested_at: Date | null;
  sent_at: Date | null;
  confirmed_at: Date | null;
  failed_at: Date | null;
  updated_at: Date;
}

const WITHDRAWAL_COLUMNS =
  'id, user_id, idempotency_key, speed, method_ref, amount_cents, fee_cents, fee_schedule_version, status, failure_code, ' +
  'review_reasons, review_decision, reviewed_by, processor, processor_ref, created_at, requested_at, sent_at, ' +
  'confirmed_at, failed_at, updated_at';

interface AttemptRow {
  id: number | bigint;
  attempt_no: number;
  processor: string;
  status: 'started' | 'authorized' | 'accepted' | 'paid' | 'declined' | 'rejected' | 'unavailable' | 'unknown';
}

function mapDeposit(row: DepositRow): Deposit {
  return {
    id: row.id,
    userId: row.user_id,
    rail: row.rail,
    currency: 'USD',
    amountCents: toInt(row.amount_cents),
    feeCents: toInt(row.fee_cents),
    feeScheduleVersion: row.fee_schedule_version,
    status: row.status,
    failureCode: row.failure_code,
    processor: row.processor,
    processorRef: row.processor_ref,
    refundStatus: row.refund_status,
    createdAt: row.created_at,
    submittedAt: row.submitted_at,
    creditedAt: row.credited_at,
    clearedAt: row.cleared_at,
    updatedAt: row.updated_at,
  };
}

function mapWithdrawal(row: WithdrawalRow): Withdrawal {
  return {
    id: row.id,
    userId: row.user_id,
    speed: row.speed,
    currency: 'USD',
    amountCents: toInt(row.amount_cents),
    feeCents: toInt(row.fee_cents),
    feeScheduleVersion: row.fee_schedule_version,
    status: row.status,
    failureCode: row.failure_code,
    reviewReasons: [...row.review_reasons],
    reviewDecision: row.review_decision,
    reviewedBy: row.reviewed_by,
    processor: row.processor,
    processorRef: row.processor_ref,
    createdAt: row.created_at,
    requestedAt: row.requested_at,
    sentAt: row.sent_at,
    confirmedAt: row.confirmed_at,
    failedAt: row.failed_at,
    updatedAt: row.updated_at,
  };
}

async function findDeposit(q: Queryable, id: Id, forUpdate = false): Promise<DepositRow | null> {
  const res = await q.query<DepositRow>(
    `SELECT ${DEPOSIT_COLUMNS} FROM deposit WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return res.rows[0] ?? null;
}

async function findWithdrawal(q: Queryable, id: Id, forUpdate = false): Promise<WithdrawalRow | null> {
  const res = await q.query<WithdrawalRow>(
    `SELECT ${WITHDRAWAL_COLUMNS} FROM withdrawal WHERE id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [id],
  );
  return res.rows[0] ?? null;
}

async function latestAttempt(q: Queryable, objectType: 'deposit' | 'withdrawal', objectId: Id): Promise<AttemptRow | null> {
  const res = await q.query<AttemptRow>(
    `SELECT id, attempt_no, processor, status FROM payment_attempt
      WHERE object_type = $1 AND object_id = $2 ORDER BY attempt_no DESC LIMIT 1`,
    [objectType, objectId],
  );
  return res.rows[0] ?? null;
}

async function insertAttempt(
  tx: Queryable,
  objectType: 'deposit' | 'withdrawal' | 'refund',
  objectId: Id,
  attemptNo: number,
  processor: string,
  now: Date,
): Promise<void> {
  await tx.query(
    `INSERT INTO payment_attempt (object_type, object_id, attempt_no, processor, status, started_at)
     VALUES ($1, $2, $3, $4, 'started', $5)`,
    [objectType, objectId, attemptNo, processor, iso(now)],
  );
}

async function finishAttempt(
  tx: Queryable,
  attemptId: number | bigint,
  status: AttemptRow['status'],
  processorRef: string | null,
  resultCode: string | null,
  now: Date,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempt SET status = $2, processor_ref = COALESCE($3, processor_ref), result_code = $4, finished_at = $5
      WHERE id = $1`,
    [toInt(attemptId), status, processorRef, resultCode, iso(now)],
  );
}

/** Close the open attempt (if any) of a processor once its result is known by another route. */
async function closeOpenAttempts(
  tx: Queryable,
  objectType: 'deposit' | 'withdrawal',
  objectId: Id,
  processor: string,
  status: AttemptRow['status'],
  now: Date,
): Promise<void> {
  await tx.query(
    `UPDATE payment_attempt SET status = $4, finished_at = $5
      WHERE object_type = $1 AND object_id = $2 AND processor = $3 AND status IN ('started', 'unknown', 'accepted')`,
    [objectType, objectId, processor, status, iso(now)],
  );
}

async function recordCreated(tx: Queryable, table: 'deposit' | 'withdrawal', id: Id, userId: Id, now: Date): Promise<void> {
  await tx.query(
    `INSERT INTO payment_status_event (object_type, object_id, from_status, to_status, reason, actor_type, actor_id, created_at)
     VALUES ($1, $2, NULL, 'draft', NULL, 'user', $3, $4)`,
    [table, id, userId, iso(now)],
  );
}

function depositAdapters(ctx: Ctx, rail: Rail): PaymentAdapter[] {
  return ctx.adapters.filter((a) => a.supportsDeposit(rail));
}

function payoutAdapters(ctx: Ctx, speed: WithdrawalSpeed): PaymentAdapter[] {
  return ctx.adapters.filter((a) => a.supportsPayout(speed));
}

function nextAdapter(list: readonly PaymentAdapter[], currentName: string): PaymentAdapter | null {
  const index = list.findIndex((a) => a.name === currentName);
  return index === -1 ? null : (list[index + 1] ?? null);
}

function safeCode(code: string | undefined, fallback: string): string {
  if (code === undefined) return fallback;
  // Processor reason codes only: short, and nothing that could carry payment details.
  return /^[A-Za-z0-9_.:-]{1,64}$/.test(code) ? code : fallback;
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

function quoteDeposit(ctx: Ctx, rail: Rail, amountCents: Cents): FeeQuote {
  const feeCents = computeFee(ctx.config.fees.deposit[rail], amountCents);
  return {
    direction: 'deposit',
    method: rail,
    amountCents,
    feeCents,
    totalCents: amountCents + feeCents,
    netCents: amountCents,
    feeScheduleVersion: ctx.config.fees.version,
    expectedArrival: ctx.config.arrival.deposit[rail],
  };
}

function quoteWithdrawal(ctx: Ctx, speed: WithdrawalSpeed, amountCents: Cents): FeeQuote {
  const feeCents = computeFee(ctx.config.fees.withdrawal[speed], amountCents);
  return {
    direction: 'withdrawal',
    method: speed,
    amountCents,
    feeCents,
    totalCents: amountCents,
    netCents: amountCents - feeCents,
    feeScheduleVersion: ctx.config.fees.version,
    expectedArrival: ctx.config.arrival.withdrawal[speed],
  };
}

function railOf(value: unknown): Rail {
  if (!RAILS.includes(value as Rail)) throw new ValidationError('rail must be pay_by_bank, card or apple_pay');
  return value as Rail;
}

function speedOf(value: unknown): WithdrawalSpeed {
  if (!WITHDRAWAL_SPEEDS.includes(value as WithdrawalSpeed)) throw new ValidationError('speed must be instant or standard');
  return value as WithdrawalSpeed;
}

/** The fee and totals for a deposit or withdrawal, to show before the player confirms. Moves nothing. */
export function quote(ctx: Ctx, input: QuoteInput): FeeQuote {
  const amountCents = positiveCents(input.amountCents, 'amountCents');
  if (input.direction === 'deposit') return quoteDeposit(ctx, railOf(input.rail), amountCents);
  if (input.direction === 'withdrawal') return quoteWithdrawal(ctx, speedOf(input.speed), amountCents);
  throw new ValidationError('direction must be deposit or withdrawal');
}

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

export async function startDeposit(ctx: Ctx, input: StartDepositInput): Promise<StartDepositResult> {
  assertRealMoney(ctx);
  const userId = uuid(input.userId, 'userId');
  const amountCents = positiveCents(input.amountCents, 'amountCents');
  const rail = railOf(input.rail);
  const methodRef = opaqueToken(input.methodRef, 'methodRef');
  const key = idempotencyKey(input.idempotencyKey);
  const { cashier } = ctx.config;
  if (!cashier.depositRails.includes(rail)) throw new ValidationError('this deposit method is not offered', { rail });
  if (amountCents < cashier.minDepositCents) {
    throw new ValidationError('amount is below the minimum deposit', { minCents: cashier.minDepositCents });
  }
  if (cashier.maxDepositCents !== null && amountCents > cashier.maxDepositCents) {
    throw new LimitExceededError('amount is above the maximum deposit', {
      limit: 'max_deposit',
      limitCents: cashier.maxDepositCents,
    });
  }
  const now = ctx.clock.now();
  const feeQuote = quoteDeposit(ctx, rail, amountCents);

  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const existing = await tx.query<DepositRow>(`SELECT ${DEPOSIT_COLUMNS} FROM deposit WHERE idempotency_key = $1`, [key]);
    const prior = existing.rows[0];
    if (prior !== undefined) {
      if (prior.user_id !== userId || toInt(prior.amount_cents) !== amountCents || prior.rail !== rail) {
        throw new DuplicateError('idempotency key was already used for a different deposit', { idempotencyKey: key });
      }
      return { deposit: mapDeposit(prior), quote: { ...feeQuote, feeCents: toInt(prior.fee_cents), totalCents: amountCents + toInt(prior.fee_cents), feeScheduleVersion: prior.fee_schedule_version } };
    }
    assertNotSuspended(user);

    const id = newId();
    await tx.query(
      `INSERT INTO deposit
         (id, user_id, idempotency_key, rail, method_ref, amount_cents, fee_cents, fee_schedule_version, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, $9)`,
      [id, userId, key, rail, methodRef, amountCents, feeQuote.feeCents, feeQuote.feeScheduleVersion, iso(now)],
    );
    await recordCreated(tx, 'deposit', id, userId, now);
    return { deposit: mapDeposit((await findDeposit(tx, id)) as DepositRow), quote: feeQuote };
  });
}

interface Refusal {
  failureCode: string;
  error: WalletError;
}

async function depositRefusal(
  ctx: Ctx,
  tx: Queryable,
  user: WalletUserRow,
  dep: DepositRow,
  quoteVersion: number,
  decision: GateDecision,
  now: Date,
): Promise<Refusal | null> {
  const amountCents = toInt(dep.amount_cents);
  const { cashier } = ctx.config;
  if (user.suspended) return { failureCode: 'suspended', error: new SuspendedError() };
  if (quoteVersion !== dep.fee_schedule_version || dep.fee_schedule_version !== ctx.config.fees.version) {
    return {
      failureCode: 'quote_expired',
      error: new InvalidStateError('the fee schedule changed since this quote; start again', {
        reason: 'quote_expired',
        currentVersion: ctx.config.fees.version,
      }),
    };
  }
  if (!decision.allowed) return { failureCode: `not_eligible:${decision.reasonCode}`.slice(0, 100), error: notEligible(decision) };
  const restrictions = await activeRestrictions(tx, dep.user_id, now);
  if (restrictions.length > 0) return { failureCode: 'excluded', error: excludedError(restrictions, now) };
  if (amountCents < cashier.minDepositCents) {
    return {
      failureCode: 'below_minimum',
      error: new ValidationError('amount is below the minimum deposit', { minCents: cashier.minDepositCents }),
    };
  }
  if (cashier.maxDepositCents !== null && amountCents > cashier.maxDepositCents) {
    return {
      failureCode: 'above_maximum',
      error: new LimitExceededError('amount is above the maximum deposit', {
        limit: 'max_deposit',
        limitCents: cashier.maxDepositCents,
      }),
    };
  }
  if (depositAdapters(ctx, dep.rail).length === 0) {
    return { failureCode: 'no_processor', error: new InvalidStateError('no payment processor is available for this method') };
  }
  const violation = await depositLimitViolation(ctx, tx, dep.user_id, amountCents, now);
  if (violation !== null) return { failureCode: 'limit_exceeded', error: violation };
  return null;
}

function withObject(error: WalletError, key: 'depositId' | 'withdrawalId', id: Id): WalletError {
  const Constructor = error.constructor as new (message: string, details: WalletError['details']) => WalletError;
  return new Constructor(error.message, { ...error.details, [key]: id });
}

/**
 * Confirm a draft deposit: run every guard, then charge through the
 * processors in fail-over order and credit the wallet.
 *
 * A guard failure stores the deposit as `blocked` (with `failureCode`) and
 * then throws the matching typed error; nothing is charged. Otherwise the
 * returned deposit is `credited` / `credited_held`, `failed` (declined), or
 * still `submitted` when the processor's answer is not yet known.
 * Calling again for the same deposit never charges twice.
 */
export async function confirmDeposit(ctx: Ctx, input: ConfirmDepositInput): Promise<ConfirmDepositResult> {
  assertRealMoney(ctx);
  const depositId = uuid(input.depositId, 'depositId');
  const userId = uuid(input.userId, 'userId');
  const peek = await findDeposit(ctx.db, depositId);
  if (peek === null || peek.user_id !== userId) throw new NotFoundError('deposit not found', { depositId });

  if (peek.status === 'draft') {
    const decision = await checkGate(ctx, userId, 'deposit', toInt(peek.amount_cents));
    const now = ctx.clock.now();
    const refused = await ctx.db.tx(async (tx): Promise<WalletError | null> => {
      const user = await lockUser(tx, userId, now);
      const dep = (await findDeposit(tx, depositId, true)) as DepositRow;
      if (dep.status !== 'draft') return null;
      const refusal = await depositRefusal(ctx, tx, user, dep, input.quoteVersion, decision, now);
      if (refusal !== null) {
        await transition(tx, {
          table: 'deposit',
          id: depositId,
          from: 'draft',
          to: 'blocked',
          set: { failure_code: refusal.failureCode, closed_at: iso(now) },
          actor: { type: 'user', id: userId },
          reason: refusal.failureCode,
          now,
        });
        return withObject(refusal.error, 'depositId', depositId);
      }
      await transition(tx, {
        table: 'deposit',
        id: depositId,
        from: 'draft',
        to: 'submitted',
        set: { submitted_at: iso(now) },
        actor: { type: 'user', id: userId },
        now,
      });
      const first = depositAdapters(ctx, dep.rail)[0] as PaymentAdapter;
      await insertAttempt(tx, 'deposit', depositId, 1, first.name, now);
      return null;
    });
    if (refused !== null) throw refused;
  }

  await driveDeposit(ctx, depositId);

  const final = (await findDeposit(ctx.db, depositId)) as DepositRow;
  let coolOffOffered = false;
  if (peek.status === 'draft' && (final.status === 'credited' || final.status === 'credited_held')) {
    const { count, windowMinutes } = ctx.config.responsiblePlay.rapidDeposit;
    const since = new Date(ctx.clock.now().getTime() - windowMinutes * 60_000);
    const recent = await ctx.db.query<{ n: number | bigint }>(
      `SELECT COUNT(*) AS n FROM deposit WHERE user_id = $1 AND credited_at > $2`,
      [userId, iso(since)],
    );
    coolOffOffered = toInt(recent.rows[0]?.n ?? 0) >= count;
  }
  return { deposit: mapDeposit(final), coolOffOffered };
}

/** Post the ledger entries for an authorised deposit and move it to credited / credited_held. */
async function creditDeposit(
  ctx: Ctx,
  tx: Queryable,
  dep: DepositRow,
  processor: string,
  processorRef: string | null,
  reason: string | null,
  now: Date,
): Promise<DepositStatus> {
  const amountCents = toInt(dep.amount_cents);
  const feeCents = toInt(dep.fee_cents);
  const totalCents = amountCents + feeCents;

  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: dep.status,
    to: 'authorized',
    set: { processor, processor_ref: processorRef, authorized_at: iso(now), failure_code: null, closed_at: null },
    actor: SYSTEM_ACTOR,
    reason,
    now,
  });

  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, processor, now);
  const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', now);
  await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `deposit:${dep.id}:credit`,
    kind: 'deposit',
    currency: 'USD',
    legs: [
      { accountId: clearingId, amountCents: -totalCents },
      { accountId: cashId, amountCents: totalCents },
    ],
    fingerprint: { depositId: dep.id, amountCents, feeCents, processor },
    causeType: 'deposit',
    causeId: dep.id,
    actor: SYSTEM_ACTOR,
    now,
  });
  if (feeCents > 0) {
    // The fee is its own transfer, never netted silently into the deposit.
    const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
    await ctx.ledger.postTransfer(tx, {
      expectNew: true,
      idempotencyKey: `deposit:${dep.id}:fee`,
      kind: 'deposit_fee',
      currency: 'USD',
      legs: [
        { accountId: cashId, amountCents: -feeCents },
        { accountId: feeRevenueId, amountCents: feeCents },
      ],
      fingerprint: { depositId: dep.id, feeCents },
      causeType: 'deposit',
      causeId: dep.id,
      actor: SYSTEM_ACTOR,
      now,
      allowFrozenDebit: true,
    });
  }

  const held = dep.rail === 'pay_by_bank' && ctx.config.cashier.holdBankDepositsUntilCleared;
  const to: DepositStatus = held ? 'credited_held' : 'credited';
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: 'authorized',
    to,
    set: { credited_at: iso(now), cleared_at: held ? null : iso(now) },
    actor: SYSTEM_ACTOR,
    now,
  });
  return to;
}

async function failDeposit(tx: Queryable, dep: DepositRow, failureCode: string, now: Date): Promise<void> {
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: dep.status,
    to: 'failed',
    set: { failure_code: failureCode, closed_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason: failureCode,
    now,
  });
}

/**
 * Call processors for a submitted deposit until one gives a final answer.
 * Resumable: it acts only on an attempt that is committed as 'started'.
 */
async function driveDeposit(ctx: Ctx, depositId: Id): Promise<void> {
  for (let round = 0; round <= ctx.adapters.length; round += 1) {
    const dep = await findDeposit(ctx.db, depositId);
    const attempt = await latestAttempt(ctx.db, 'deposit', depositId);
    if (dep === null || dep.status !== 'submitted' || attempt === null || attempt.status !== 'started') return;
    const adapter = adapterByName(ctx, attempt.processor);
    if (adapter === null) return;
    assertRealMoney(ctx);

    let outcome: DepositOutcome;
    try {
      outcome = await adapter.createDeposit({
        idempotencyKey: depositId,
        userId: dep.user_id,
        methodRef: dep.method_ref,
        rail: dep.rail,
        amountCents: toInt(dep.amount_cents) + toInt(dep.fee_cents),
      });
    } catch {
      // A thrown call may or may not have charged. Treat as unknown; never retry elsewhere.
      outcome = { status: 'unknown' };
    }

    const now = ctx.clock.now();
    const tryNext = await ctx.db.tx(async (tx) => {
      await lockUser(tx, dep.user_id, now);
      const current = (await findDeposit(tx, depositId, true)) as DepositRow;
      const ref = 'processorRef' in outcome ? (outcome.processorRef ?? null) : null;
      const code = 'code' in outcome ? safeCode(outcome.code, outcome.status) : null;
      await finishAttempt(tx, attempt.id, outcome.status, ref, code, now);
      if (current.status !== 'submitted') return false;

      switch (outcome.status) {
        case 'authorized':
          await creditDeposit(ctx, tx, current, adapter.name, outcome.processorRef, null, now);
          return false;
        case 'declined':
          await setColumns(tx, 'deposit', depositId, { processor: adapter.name, processor_ref: ref }, now);
          await failDeposit(tx, current, safeCode(outcome.code, 'declined'), now);
          return false;
        case 'unavailable': {
          const next = nextAdapter(depositAdapters(ctx, current.rail), adapter.name);
          if (next === null) {
            await failDeposit(tx, current, 'processor_unavailable', now);
            return false;
          }
          await insertAttempt(tx, 'deposit', depositId, attempt.attempt_no + 1, next.name, now);
          return true;
        }
        case 'unknown':
          // Stay 'submitted'. reconcilePending() or a processor event settles it.
          return false;
      }
    });
    if (!tryNext) return;
  }
}

/** Bank transfer bounced after credit: take back what the wallet still holds, book the rest as owed. */
async function returnDeposit(ctx: Ctx, tx: Queryable, dep: DepositRow, now: Date): Promise<{ shortfallCents: Cents }> {
  const amountCents = toInt(dep.amount_cents);
  const feeCents = toInt(dep.fee_cents);
  const processor = dep.processor as string;
  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, processor, now);
  const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', now);
  const receivableId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'chargebacks_receivable', 'USD', now);
  const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
  const cash = await ctx.ledger.lockedBalance(tx, cashId);
  const recovered = Math.min(cash.balanceCents, amountCents);
  const shortfallCents = amountCents - recovered;

  await ctx.ledger.postTransfer(tx, {

    expectNew: true,
    idempotencyKey: `deposit:${dep.id}:return`,
    kind: 'deposit_return',
    currency: 'USD',
    legs: [
      { accountId: clearingId, amountCents: amountCents + feeCents },
      { accountId: feeRevenueId, amountCents: -feeCents },
      { accountId: cashId, amountCents: -recovered },
      { accountId: receivableId, amountCents: -shortfallCents },
    ],
    fingerprint: { depositId: dep.id, amountCents, feeCents },
    causeType: 'deposit',
    causeId: dep.id,
    actor: SYSTEM_ACTOR,
    now,
    allowFrozenDebit: true,
  });
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: dep.status,
    to: 'returned',
    set: { closed_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason: shortfallCents > 0 ? 'returned_with_shortfall' : 'returned',
    now,
  });
  if (shortfallCents > 0) await freezeForShortfall(ctx, tx, dep.user_id, cashId, dep.id, shortfallCents, now);
  return { shortfallCents };
}

async function freezeForShortfall(
  ctx: Ctx,
  tx: Queryable,
  userId: Id,
  cashId: Id,
  depositId: Id,
  shortfallCents: Cents,
  now: Date,
): Promise<void> {
  await ctx.ledger.setAccountStatus(tx, cashId, 'frozen');
  await writeAudit(tx, {
    actor: SYSTEM_ACTOR,
    action: 'wallet.freeze',
    objectType: 'wallet_account',
    objectId: cashId,
    subjectUserId: userId,
    after: { status: 'frozen', depositId, shortfallCents },
    reason: 'a returned or charged-back deposit left the wallet short',
    now,
  });
}

async function disputeCount(tx: Queryable, depositId: Id): Promise<number> {
  const res = await tx.query<{ n: number | bigint }>(
    `SELECT COUNT(*) AS n FROM payment_status_event WHERE object_type = 'deposit' AND object_id = $1 AND to_status = 'disputed'`,
    [depositId],
  );
  return toInt(res.rows[0]?.n ?? 0);
}

/** Chargeback opened: the processor claws the money back pending the dispute; hold what the player still has. */
async function openChargeback(ctx: Ctx, tx: Queryable, dep: DepositRow, now: Date): Promise<void> {
  const amountCents = toInt(dep.amount_cents);
  const totalCents = amountCents + toInt(dep.fee_cents);
  const sequence = (await disputeCount(tx, dep.id)) + 1;
  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, dep.processor as string, now);
  const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', now);
  const receivableId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'chargebacks_receivable', 'USD', now);

  await ctx.ledger.postTransfer(tx, {

    expectNew: true,
    idempotencyKey: `deposit:${dep.id}:chargeback:${sequence}`,
    kind: 'chargeback',
    currency: 'USD',
    legs: [
      { accountId: clearingId, amountCents: totalCents },
      { accountId: receivableId, amountCents: -totalCents },
    ],
    fingerprint: { depositId: dep.id, totalCents, sequence },
    causeType: 'deposit',
    causeId: dep.id,
    actor: SYSTEM_ACTOR,
    now,
  });

  const cash = await ctx.ledger.lockedBalance(tx, cashId);
  const holdCents = Math.min(cash.balanceCents, amountCents);
  let holdId: Id | null = null;
  if (holdCents > 0) {
    const hold = await placeHoldTx(ctx, tx, {
      userId: dep.user_id,
      currency: 'USD',
      amountCents: holdCents,
      reasonCode: 'chargeback',
      reason: 'Chargeback opened on a deposit',
      actor: SYSTEM_ACTOR,
      idempotencyKey: `chargeback:${dep.id}:${sequence}`,
      depositId: dep.id,
      now,
    });
    holdId = hold.id;
  }
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: dep.status,
    to: 'disputed',
    set: { chargeback_hold_id: holdId },
    actor: SYSTEM_ACTOR,
    reason: 'chargeback_opened',
    now,
  });
  await writeAudit(tx, {
    actor: SYSTEM_ACTOR,
    action: 'deposit.chargeback_opened',
    objectType: 'deposit',
    objectId: dep.id,
    subjectUserId: dep.user_id,
    after: { amountCents, heldCents: holdCents },
    reason: 'processor reported a chargeback',
    now,
  });
}

async function chargebackWon(ctx: Ctx, tx: Queryable, dep: DepositRow, now: Date): Promise<void> {
  const totalCents = toInt(dep.amount_cents) + toInt(dep.fee_cents);
  const sequence = await disputeCount(tx, dep.id);
  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, dep.processor as string, now);
  const receivableId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'chargebacks_receivable', 'USD', now);
  await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `deposit:${dep.id}:chargeback_won:${sequence}`,
    kind: 'chargeback_reversal',
    currency: 'USD',
    legs: [
      { accountId: clearingId, amountCents: -totalCents },
      { accountId: receivableId, amountCents: totalCents },
    ],
    fingerprint: { depositId: dep.id, totalCents, sequence },
    causeType: 'deposit',
    causeId: dep.id,
    actor: SYSTEM_ACTOR,
    now,
  });
  if (dep.chargeback_hold_id !== null) {
    const hold = await findHold(tx, dep.chargeback_hold_id, true);
    if (hold !== null && hold.status === 'active') {
      await releaseHoldTx(ctx, tx, hold, SYSTEM_ACTOR, 'chargeback won', now);
    }
  }
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: 'disputed',
    to: 'credited',
    set: { chargeback_hold_id: null, cleared_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason: 'chargeback_won',
    now,
  });
}

/** Chargeback lost: apply the held funds and any remaining cash; what is still missing stays owed. */
async function chargebackLost(ctx: Ctx, tx: Queryable, dep: DepositRow, now: Date): Promise<{ shortfallCents: Cents }> {
  const amountCents = toInt(dep.amount_cents);
  const feeCents = toInt(dep.fee_cents);
  const sequence = await disputeCount(tx, dep.id);
  const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', now);
  const heldId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_held', 'USD', now);
  const receivableId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'chargebacks_receivable', 'USD', now);
  const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');

  const hold = dep.chargeback_hold_id === null ? null : await findHold(tx, dep.chargeback_hold_id, true);
  const fromHold = hold !== null && hold.status === 'active' ? toInt(hold.amount_cents) : 0;
  const cash = await ctx.ledger.lockedBalance(tx, cashId);
  const fromCash = Math.min(cash.balanceCents, amountCents - fromHold);
  const shortfallCents = amountCents - fromHold - fromCash;

  const posted = await ctx.ledger.postTransfer(tx, {

    expectNew: true,
    idempotencyKey: `deposit:${dep.id}:chargeback_lost:${sequence}`,
    kind: 'chargeback_loss',
    currency: 'USD',
    legs: [
      { accountId: heldId, amountCents: -fromHold },
      { accountId: cashId, amountCents: -fromCash },
      { accountId: feeRevenueId, amountCents: -feeCents },
      { accountId: receivableId, amountCents: fromHold + fromCash + feeCents },
    ],
    fingerprint: { depositId: dep.id, amountCents, feeCents, sequence },
    causeType: 'deposit',
    causeId: dep.id,
    actor: SYSTEM_ACTOR,
    now,
    allowFrozenDebit: true,
    allowEmpty: true,
  });
  if (hold !== null && hold.status === 'active') {
    await forfeitHoldTx(tx, hold, posted.transferId, 'chargeback lost', now);
  }
  await transition(tx, {
    table: 'deposit',
    id: dep.id,
    from: 'disputed',
    to: 'refunded',
    set: { closed_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason: shortfallCents > 0 ? 'chargeback_lost_with_shortfall' : 'chargeback_lost',
    now,
  });
  if (shortfallCents > 0) await freezeForShortfall(ctx, tx, dep.user_id, cashId, dep.id, shortfallCents, now);
  return { shortfallCents };
}

interface EventEffect {
  outcome: 'applied' | 'noop';
  review: boolean;
}

function invalidEvent(type: ProcessorEventType, status: string): InvalidStateError {
  return new InvalidStateError(`processor event ${type} does not apply in status ${status}`, { eventType: type, status });
}

async function applyDepositEvent(
  ctx: Ctx,
  tx: Queryable,
  dep: DepositRow,
  event: ProcessorEvent,
  now: Date,
): Promise<EventEffect> {
  const noop: EventEffect = { outcome: 'noop', review: false };
  switch (event.type) {
    case 'deposit.authorized':
      if (dep.status === 'submitted' || dep.status === 'failed') {
        // 'failed' here means we concluded nothing was taken and the processor now says otherwise:
        // the player was charged, so the wallet is credited.
        await closeOpenAttempts(tx, 'deposit', dep.id, event.processor, 'authorized', now);
        await creditDeposit(
          ctx,
          tx,
          dep,
          event.processor,
          event.processorRef ?? dep.processor_ref,
          dep.status === 'failed' ? 'late_authorization' : 'processor_event',
          now,
        );
        return { outcome: 'applied', review: false };
      }
      if (dep.status === 'draft' || dep.status === 'blocked') throw invalidEvent(event.type, dep.status);
      return noop;
    case 'deposit.declined':
      if (dep.status === 'submitted') {
        await closeOpenAttempts(tx, 'deposit', dep.id, event.processor, 'declined', now);
        await setColumns(tx, 'deposit', dep.id, { processor: event.processor }, now);
        await failDeposit(tx, dep, safeCode(event.code, 'declined'), now);
        return { outcome: 'applied', review: false };
      }
      if (dep.status === 'failed') return noop;
      throw invalidEvent(event.type, dep.status);
    case 'deposit.cleared':
      if (dep.status === 'credited_held') {
        await transition(tx, {
          table: 'deposit',
          id: dep.id,
          from: 'credited_held',
          to: 'credited',
          set: { cleared_at: iso(now) },
          actor: SYSTEM_ACTOR,
          reason: 'cleared',
          now,
        });
        return { outcome: 'applied', review: false };
      }
      if (dep.status === 'credited' || dep.status === 'disputed' || dep.status === 'refunded') return noop;
      throw invalidEvent(event.type, dep.status);
    case 'deposit.returned':
      if (dep.status === 'credited' || dep.status === 'credited_held') {
        const { shortfallCents } = await returnDeposit(ctx, tx, dep, now);
        return { outcome: 'applied', review: shortfallCents > 0 };
      }
      if (dep.status === 'returned') return noop;
      throw invalidEvent(event.type, dep.status);
    case 'deposit.chargeback_opened':
      if (dep.status === 'credited' || dep.status === 'credited_held') {
        await openChargeback(ctx, tx, dep, now);
        return { outcome: 'applied', review: true };
      }
      if (dep.status === 'disputed') return noop;
      throw invalidEvent(event.type, dep.status);
    case 'deposit.chargeback_won':
      if (dep.status === 'disputed') {
        await chargebackWon(ctx, tx, dep, now);
        return { outcome: 'applied', review: false };
      }
      if (dep.status === 'credited' && (await disputeCount(tx, dep.id)) > 0) return noop;
      throw invalidEvent(event.type, dep.status);
    case 'deposit.chargeback_lost':
      if (dep.status === 'disputed') {
        const { shortfallCents } = await chargebackLost(ctx, tx, dep, now);
        return { outcome: 'applied', review: shortfallCents > 0 };
      }
      if (dep.status === 'refunded') return noop;
      throw invalidEvent(event.type, dep.status);
    default:
      throw new ValidationError('not a deposit event');
  }
}

/**
 * Refund a credited deposit to its source (support-approved, or a duplicate).
 * The wallet is debited first, then the processor is asked; if the processor
 * definitively rejects the refund the debit is reversed. An unknown outcome
 * leaves `refundStatus: 'unknown'` for `reconcilePending()` to report.
 */
export async function adminRefundDeposit(
  ctx: Ctx,
  input: { depositId: Id; actor: Actor; reason: string },
): Promise<Deposit> {
  assertRealMoney(ctx);
  const depositId = uuid(input.depositId, 'depositId');
  const actor: Actor = { type: 'admin', id: adminId(input.actor) };
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();

  const peek = await findDeposit(ctx.db, depositId);
  if (peek === null) throw new NotFoundError('deposit not found', { depositId });
  const adapter = adapterByName(ctx, peek.processor);

  // 0 = nothing started by this call; otherwise the number of this refund attempt.
  const sequence = await ctx.db.tx(async (tx): Promise<number> => {
    await lockUser(tx, peek.user_id, now);
    const dep = (await findDeposit(tx, depositId, true)) as DepositRow;
    if (dep.status === 'refunded' && dep.refund_status !== null) return 0;
    if (dep.status !== 'credited') {
      throw new InvalidStateError('only a credited deposit can be refunded', { status: dep.status });
    }
    if (adapter === null || dep.processor_ref === null) {
      throw new InvalidStateError('the processor of this deposit is not configured');
    }
    // A refund the processor rejected was reversed; a new try gets a new number and new keys.
    const earlier = await tx.query<{ n: number | bigint }>(
      `SELECT COUNT(*) AS n FROM payment_attempt WHERE object_type = 'refund' AND object_id = $1`,
      [depositId],
    );
    const seq = toInt(earlier.rows[0]?.n ?? 0) + 1;
    const amountCents = toInt(dep.amount_cents);
    const feeCents = toInt(dep.fee_cents);
    const clearingId = await ctx.ledger.ensureProcessorClearing(tx, adapter.name, now);
    const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', now);
    const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
    await ctx.ledger.postTransfer(tx, {
      expectNew: true,
      idempotencyKey: `deposit:${depositId}:refund:${seq}`,
      kind: 'refund',
      currency: 'USD',
      legs: [
        { accountId: clearingId, amountCents: amountCents + feeCents },
        { accountId: feeRevenueId, amountCents: -feeCents },
        { accountId: cashId, amountCents: -amountCents },
      ],
      fingerprint: { depositId, amountCents, feeCents, seq },
      causeType: 'deposit',
      causeId: depositId,
      actor,
      now,
      allowFrozenDebit: true,
    });
    await transition(tx, {
      table: 'deposit',
      id: depositId,
      from: 'credited',
      to: 'refunded',
      set: { refund_status: 'pending', closed_at: iso(now) },
      actor,
      reason: 'refund',
      now,
    });
    await insertAttempt(tx, 'refund', depositId, seq, adapter.name, now);
    await writeAudit(tx, {
      actor,
      action: 'deposit.refund',
      objectType: 'deposit',
      objectId: depositId,
      subjectUserId: dep.user_id,
      before: { status: 'credited' },
      after: { status: 'refunded', amountCents, feeCents },
      reason,
      now,
    });
    return seq;
  });

  if (sequence > 0 && adapter !== null) {
    let outcome: RefundOutcome;
    try {
      outcome = await adapter.refund({
        idempotencyKey: `refund:${depositId}:${sequence}`,
        depositProcessorRef: peek.processor_ref as string,
        amountCents: toInt(peek.amount_cents) + toInt(peek.fee_cents),
      });
    } catch {
      outcome = { status: 'unknown' };
    }
    const after = ctx.clock.now();
    await ctx.db.tx(async (tx) => {
      await lockUser(tx, peek.user_id, after);
      const dep = (await findDeposit(tx, depositId, true)) as DepositRow;
      const attemptStatus = outcome.status === 'accepted' ? 'accepted' : outcome.status === 'rejected' ? 'rejected' : 'unknown';
      await tx.query(
        `UPDATE payment_attempt SET status = $2, finished_at = $3 WHERE object_type = 'refund' AND object_id = $1 AND status = 'started'`,
        [depositId, attemptStatus, iso(after)],
      );
      if (dep.status !== 'refunded' || dep.refund_status !== 'pending') return;
      if (outcome.status === 'accepted') {
        await setColumns(tx, 'deposit', depositId, { refund_status: 'accepted' }, after);
      } else if (outcome.status === 'unknown') {
        await setColumns(tx, 'deposit', depositId, { refund_status: 'unknown' }, after);
      } else {
        // Definitively not refunded: give the money back to the wallet.
        const amountCents = toInt(dep.amount_cents);
        const feeCents = toInt(dep.fee_cents);
        const clearingId = await ctx.ledger.ensureProcessorClearing(tx, adapter.name, after);
        const cashId = await ctx.ledger.ensureUserAccount(tx, dep.user_id, 'player_cash', 'USD', after);
        const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
        await ctx.ledger.postTransfer(tx, {
          expectNew: true,
          idempotencyKey: `deposit:${depositId}:refund_reversal:${sequence}`,
          kind: 'refund_reversal',
          currency: 'USD',
          legs: [
            { accountId: clearingId, amountCents: -(amountCents + feeCents) },
            { accountId: feeRevenueId, amountCents: feeCents },
            { accountId: cashId, amountCents },
          ],
          fingerprint: { depositId, amountCents, feeCents, sequence },
          causeType: 'deposit',
          causeId: depositId,
          actor: SYSTEM_ACTOR,
          now: after,
        });
        await transition(tx, {
          table: 'deposit',
          id: depositId,
          from: 'refunded',
          to: 'credited',
          set: { refund_status: null, closed_at: null },
          actor: SYSTEM_ACTOR,
          reason: 'refund_rejected_by_processor',
          now: after,
        });
        await writeAudit(tx, {
          actor: SYSTEM_ACTOR,
          action: 'deposit.refund_reversed',
          objectType: 'deposit',
          objectId: depositId,
          subjectUserId: dep.user_id,
          after: { status: 'credited', code: safeCode(outcome.code, 'rejected') },
          reason: 'processor rejected the refund',
          now: after,
        });
      }
    });
  }
  return mapDeposit((await findDeposit(ctx.db, depositId)) as DepositRow);
}

// ---------------------------------------------------------------------------
// Withdrawals
// ---------------------------------------------------------------------------

export async function startWithdrawal(ctx: Ctx, input: StartWithdrawalInput): Promise<StartWithdrawalResult> {
  assertRealMoney(ctx);
  const userId = uuid(input.userId, 'userId');
  const amountCents = positiveCents(input.amountCents, 'amountCents');
  const speed = speedOf(input.speed);
  const methodRef = opaqueToken(input.methodRef, 'methodRef');
  const key = idempotencyKey(input.idempotencyKey);
  const { cashier } = ctx.config;
  if (!cashier.withdrawalSpeeds.includes(speed)) throw new ValidationError('this withdrawal speed is not offered', { speed });
  if (amountCents < cashier.minWithdrawalCents) {
    throw new ValidationError('amount is below the minimum withdrawal', { minCents: cashier.minWithdrawalCents });
  }
  const now = ctx.clock.now();
  const feeQuote = quoteWithdrawal(ctx, speed, amountCents);

  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const existing = await tx.query<WithdrawalRow>(`SELECT ${WITHDRAWAL_COLUMNS} FROM withdrawal WHERE idempotency_key = $1`, [key]);
    const prior = existing.rows[0];
    if (prior !== undefined) {
      if (prior.user_id !== userId || toInt(prior.amount_cents) !== amountCents || prior.speed !== speed) {
        throw new DuplicateError('idempotency key was already used for a different withdrawal', { idempotencyKey: key });
      }
      const fee = toInt(prior.fee_cents);
      return {
        withdrawal: mapWithdrawal(prior),
        quote: { ...feeQuote, feeCents: fee, netCents: amountCents - fee, feeScheduleVersion: prior.fee_schedule_version },
      };
    }
    assertNotSuspended(user);

    const id = newId();
    await tx.query(
      `INSERT INTO withdrawal
         (id, user_id, idempotency_key, speed, method_ref, amount_cents, fee_cents, fee_schedule_version, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'draft', $9, $9)`,
      [id, userId, key, speed, methodRef, amountCents, feeQuote.feeCents, feeQuote.feeScheduleVersion, iso(now)],
    );
    await recordCreated(tx, 'withdrawal', id, userId, now);
    return { withdrawal: mapWithdrawal((await findWithdrawal(tx, id)) as WithdrawalRow), quote: feeQuote };
  });
}

/** Sum of bank deposits credited but not yet cleared: playable, not withdrawable. */
export async function unclearedCents(q: Queryable, userId: Id): Promise<Cents> {
  const res = await q.query<{ total: string | number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS total FROM deposit WHERE user_id = $1 AND status = 'credited_held'`,
    [userId],
  );
  return toInt(res.rows[0]?.total ?? 0);
}

async function withdrawalRefusal(
  ctx: Ctx,
  tx: Queryable,
  user: WalletUserRow,
  wd: WithdrawalRow,
  quoteVersion: number,
  decision: GateDecision,
  cashId: Id,
  now: Date,
): Promise<Refusal | null> {
  const amountCents = toInt(wd.amount_cents);
  const feeCents = toInt(wd.fee_cents);
  if (user.suspended) return { failureCode: 'suspended', error: new SuspendedError() };
  if (quoteVersion !== wd.fee_schedule_version || wd.fee_schedule_version !== ctx.config.fees.version) {
    return {
      failureCode: 'quote_expired',
      error: new InvalidStateError('the fee schedule changed since this quote; start again', {
        reason: 'quote_expired',
        currentVersion: ctx.config.fees.version,
      }),
    };
  }
  if (!decision.allowed) return { failureCode: `not_eligible:${decision.reasonCode}`.slice(0, 100), error: notEligible(decision) };
  if (!ctx.config.responsiblePlay.withdrawalDuringExclusion) {
    const restrictions = await activeRestrictions(tx, wd.user_id, now);
    if (restrictions.length > 0) return { failureCode: 'excluded', error: excludedError(restrictions, now) };
  }
  if (amountCents < ctx.config.cashier.minWithdrawalCents) {
    return {
      failureCode: 'below_minimum',
      error: new ValidationError('amount is below the minimum withdrawal', { minCents: ctx.config.cashier.minWithdrawalCents }),
    };
  }
  if (feeCents >= amountCents) {
    return { failureCode: 'amount_not_above_fee', error: new ValidationError('amount does not exceed the fee', { feeCents }) };
  }
  if (payoutAdapters(ctx, wd.speed).length === 0) {
    return { failureCode: 'no_processor', error: new InvalidStateError('no payment processor is available for this speed') };
  }
  const cash = await ctx.ledger.lockedBalance(tx, cashId);
  if (cash.status === 'frozen') return { failureCode: 'wallet_frozen', error: new WalletFrozenError() };
  const uncleared = await unclearedCents(tx, wd.user_id);
  const withdrawable = Math.max(0, cash.balanceCents - uncleared);
  if (amountCents > withdrawable) {
    return {
      failureCode: 'insufficient_funds',
      error: new InsufficientFundsError('amount exceeds the withdrawable balance', {
        availableCents: cash.balanceCents,
        unclearedCents: uncleared,
        withdrawableCents: withdrawable,
        requiredCents: amountCents,
      }),
    };
  }
  return null;
}

async function reviewReasonsFor(ctx: Ctx, tx: Queryable, user: WalletUserRow, wd: WithdrawalRow, now: Date): Promise<ReviewReason[]> {
  const rules = ctx.config.cashier.reviewRules;
  const reasons: ReviewReason[] = [];
  const exists = async (sql: string, params: (string | number)[]): Promise<boolean> =>
    (await tx.query(sql, params)).rows.length > 0;

  if (rules.includes('first_withdrawal')) {
    const paidBefore = await exists(`SELECT 1 FROM withdrawal WHERE user_id = $1 AND status = 'paid' LIMIT 1`, [wd.user_id]);
    if (!paidBefore) reasons.push('first_withdrawal');
  }
  if (rules.includes('integrity_hold')) {
    const activeHold = await exists(`SELECT 1 FROM wallet_hold WHERE user_id = $1 AND status = 'active' LIMIT 1`, [wd.user_id]);
    if (user.withdrawal_review_required || activeHold) reasons.push('integrity_hold');
  }
  if (rules.includes('method_mismatch')) {
    const fundedFromIt = await exists(
      `SELECT 1 FROM deposit WHERE user_id = $1 AND method_ref = $2 AND status IN ('credited', 'credited_held') LIMIT 1`,
      [wd.user_id, wd.method_ref],
    );
    if (!fundedFromIt) reasons.push('method_mismatch');
  }
  if (rules.includes('velocity')) {
    const { maxWithdrawals, windowHours } = ctx.config.cashier.velocity;
    const since = new Date(now.getTime() - windowHours * 3_600_000);
    const recent = await tx.query<{ n: number | bigint }>(
      `SELECT COUNT(*) AS n FROM withdrawal
        WHERE user_id = $1 AND id <> $2 AND requested_at > $3 AND status NOT IN ('draft', 'blocked')`,
      [wd.user_id, wd.id, iso(since)],
    );
    if (toInt(recent.rows[0]?.n ?? 0) >= maxWithdrawals) reasons.push('velocity');
  }
  return reasons;
}

/**
 * Confirm a draft withdrawal: run every guard, reserve the funds (cash ->
 * pending withdrawals), then either queue it for review or send it to a
 * processor.
 *
 * A guard failure stores the withdrawal as `blocked` and throws the matching
 * typed error; no funds are reserved. Otherwise the returned withdrawal is
 * `in_review`, `sent_to_processor`, `paid` (processor confirmed at once) or
 * `failed_returned` (processor refused; funds are back in the wallet).
 */
export async function confirmWithdrawal(ctx: Ctx, input: ConfirmWithdrawalInput): Promise<Withdrawal> {
  assertRealMoney(ctx);
  const withdrawalId = uuid(input.withdrawalId, 'withdrawalId');
  const userId = uuid(input.userId, 'userId');
  const peek = await findWithdrawal(ctx.db, withdrawalId);
  if (peek === null || peek.user_id !== userId) throw new NotFoundError('withdrawal not found', { withdrawalId });

  if (peek.status === 'draft') {
    const amountCents = toInt(peek.amount_cents);
    const decision = await checkGate(ctx, userId, 'withdraw', amountCents);
    const now = ctx.clock.now();
    const refused = await ctx.db.tx(async (tx): Promise<WalletError | null> => {
      const user = await lockUser(tx, userId, now);
      const wd = (await findWithdrawal(tx, withdrawalId, true)) as WithdrawalRow;
      if (wd.status !== 'draft') return null;
      const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', 'USD', now);
      const refusal = await withdrawalRefusal(ctx, tx, user, wd, input.quoteVersion, decision, cashId, now);
      if (refusal !== null) {
        await transition(tx, {
          table: 'withdrawal',
          id: withdrawalId,
          from: 'draft',
          to: 'blocked',
          set: { failure_code: refusal.failureCode, closed_at: iso(now) },
          actor: { type: 'user', id: userId },
          reason: refusal.failureCode,
          now,
        });
        return withObject(refusal.error, 'withdrawalId', withdrawalId);
      }

      const pendingId = await ctx.ledger.ensureUserAccount(tx, userId, 'pending_withdrawals', 'USD', now);
      await ctx.ledger.postTransfer(tx, {
        expectNew: true,
        idempotencyKey: `withdrawal:${withdrawalId}:request`,
        kind: 'withdrawal_request',
        currency: 'USD',
        legs: [
          { accountId: cashId, amountCents: -amountCents },
          { accountId: pendingId, amountCents },
        ],
        fingerprint: { withdrawalId, amountCents },
        causeType: 'withdrawal',
        causeId: withdrawalId,
        actor: { type: 'user', id: userId },
        now,
      });
      await transition(tx, {
        table: 'withdrawal',
        id: withdrawalId,
        from: 'draft',
        to: 'requested',
        set: { requested_at: iso(now) },
        actor: { type: 'user', id: userId },
        now,
      });

      const reasons = await reviewReasonsFor(ctx, tx, user, wd, now);
      if (reasons.length > 0) {
        await transition(tx, {
          table: 'withdrawal',
          id: withdrawalId,
          from: 'requested',
          to: 'in_review',
          set: { review_reasons: reasons },
          actor: SYSTEM_ACTOR,
          reason: reasons.join(','),
          now,
        });
      } else {
        const first = payoutAdapters(ctx, wd.speed)[0] as PaymentAdapter;
        await insertAttempt(tx, 'withdrawal', withdrawalId, 1, first.name, now);
      }
      return null;
    });
    if (refused !== null) throw refused;
  }

  await driveWithdrawal(ctx, withdrawalId);
  return mapWithdrawal((await findWithdrawal(ctx.db, withdrawalId)) as WithdrawalRow);
}

/** Return the reserved funds to cash and close the withdrawal in `to`. */
async function returnWithdrawal(
  ctx: Ctx,
  tx: Queryable,
  wd: WithdrawalRow,
  to: 'cancelled' | 'rejected' | 'failed_returned',
  set: Record<string, string | null>,
  actor: Actor,
  reason: string,
  now: Date,
): Promise<void> {
  const amountCents = toInt(wd.amount_cents);
  const cashId = await ctx.ledger.ensureUserAccount(tx, wd.user_id, 'player_cash', 'USD', now);
  const pendingId = await ctx.ledger.ensureUserAccount(tx, wd.user_id, 'pending_withdrawals', 'USD', now);
  await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `withdrawal:${wd.id}:return`,
    kind: 'withdrawal_return',
    currency: 'USD',
    legs: [
      { accountId: pendingId, amountCents: -amountCents },
      { accountId: cashId, amountCents },
    ],
    fingerprint: { withdrawalId: wd.id, amountCents },
    causeType: 'withdrawal',
    causeId: wd.id,
    actor,
    now,
  });
  await transition(tx, {
    table: 'withdrawal',
    id: wd.id,
    from: wd.status,
    to,
    set: { ...set, closed_at: iso(now) },
    actor,
    reason,
    now,
  });
}

/** Processor confirmed the payout: release the reservation to clearing and charge the fee. */
async function payWithdrawal(ctx: Ctx, tx: Queryable, wd: WithdrawalRow, processor: string, now: Date): Promise<void> {
  const amountCents = toInt(wd.amount_cents);
  const feeCents = toInt(wd.fee_cents);
  const payoutCents = amountCents - feeCents;
  const pendingId = await ctx.ledger.ensureUserAccount(tx, wd.user_id, 'pending_withdrawals', 'USD', now);
  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, processor, now);
  await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `withdrawal:${wd.id}:paid`,
    kind: 'withdrawal_paid',
    currency: 'USD',
    legs: [
      { accountId: pendingId, amountCents: -payoutCents },
      { accountId: clearingId, amountCents: payoutCents },
    ],
    fingerprint: { withdrawalId: wd.id, payoutCents, processor },
    causeType: 'withdrawal',
    causeId: wd.id,
    actor: SYSTEM_ACTOR,
    now,
  });
  if (feeCents > 0) {
    const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
    await ctx.ledger.postTransfer(tx, {
      expectNew: true,
      idempotencyKey: `withdrawal:${wd.id}:fee`,
      kind: 'withdrawal_fee',
      currency: 'USD',
      legs: [
        { accountId: pendingId, amountCents: -feeCents },
        { accountId: feeRevenueId, amountCents: feeCents },
      ],
      fingerprint: { withdrawalId: wd.id, feeCents },
      causeType: 'withdrawal',
      causeId: wd.id,
      actor: SYSTEM_ACTOR,
      now,
    });
  }
  await transition(tx, {
    table: 'withdrawal',
    id: wd.id,
    from: 'sent_to_processor',
    to: 'paid',
    set: { confirmed_at: iso(now), closed_at: iso(now) },
    actor: SYSTEM_ACTOR,
    now,
  });
}

/** A payout bounced after it was confirmed: put the whole amount (fee included) back in the wallet. */
async function lateReturnWithdrawal(ctx: Ctx, tx: Queryable, wd: WithdrawalRow, code: string, now: Date): Promise<void> {
  const amountCents = toInt(wd.amount_cents);
  const feeCents = toInt(wd.fee_cents);
  const cashId = await ctx.ledger.ensureUserAccount(tx, wd.user_id, 'player_cash', 'USD', now);
  const clearingId = await ctx.ledger.ensureProcessorClearing(tx, wd.processor as string, now);
  const feeRevenueId = await ctx.ledger.systemAccountId(tx, 'fee_revenue', 'USD');
  await ctx.ledger.postTransfer(tx, {
    expectNew: true,
    idempotencyKey: `withdrawal:${wd.id}:late_return`,
    kind: 'withdrawal_return',
    currency: 'USD',
    legs: [
      { accountId: clearingId, amountCents: -(amountCents - feeCents) },
      { accountId: feeRevenueId, amountCents: -feeCents },
      { accountId: cashId, amountCents },
    ],
    fingerprint: { withdrawalId: wd.id, amountCents, feeCents, late: true },
    causeType: 'withdrawal',
    causeId: wd.id,
    actor: SYSTEM_ACTOR,
    now,
  });
  await transition(tx, {
    table: 'withdrawal',
    id: wd.id,
    from: 'paid',
    to: 'failed_returned',
    set: { failure_code: code, failed_at: iso(now), closed_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason: 'late_return',
    now,
  });
}

/** Cleared to go to a processor: no review needed, or review approved. */
function dispatchable(wd: WithdrawalRow): boolean {
  return wd.status === 'requested' || (wd.status === 'in_review' && wd.review_decision === 'approved');
}

async function markSent(
  tx: Queryable,
  wd: WithdrawalRow,
  processor: string,
  processorRef: string | null,
  reason: string | null,
  now: Date,
): Promise<WithdrawalRow> {
  await transition(tx, {
    table: 'withdrawal',
    id: wd.id,
    from: wd.status,
    to: 'sent_to_processor',
    set: { processor, processor_ref: processorRef, sent_at: iso(now) },
    actor: SYSTEM_ACTOR,
    reason,
    now,
  });
  return { ...wd, status: 'sent_to_processor', processor, processor_ref: processorRef };
}

async function driveWithdrawal(ctx: Ctx, withdrawalId: Id): Promise<void> {
  for (let round = 0; round <= ctx.adapters.length; round += 1) {
    const wd = await findWithdrawal(ctx.db, withdrawalId);
    const attempt = await latestAttempt(ctx.db, 'withdrawal', withdrawalId);
    if (wd === null || !dispatchable(wd) || attempt === null || attempt.status !== 'started') return;
    const adapter = adapterByName(ctx, attempt.processor);
    if (adapter === null) return;
    assertRealMoney(ctx);

    let outcome: PayoutOutcome;
    try {
      outcome = await adapter.createPayout({
        idempotencyKey: withdrawalId,
        userId: wd.user_id,
        methodRef: wd.method_ref,
        speed: wd.speed,
        amountCents: toInt(wd.amount_cents) - toInt(wd.fee_cents),
      });
    } catch {
      outcome = { status: 'unknown' };
    }

    const now = ctx.clock.now();
    const tryNext = await ctx.db.tx(async (tx) => {
      await lockUser(tx, wd.user_id, now);
      const current = (await findWithdrawal(tx, withdrawalId, true)) as WithdrawalRow;
      const ref = 'processorRef' in outcome ? (outcome.processorRef ?? null) : null;
      const code = 'code' in outcome ? safeCode(outcome.code, outcome.status) : null;
      await finishAttempt(tx, attempt.id, outcome.status, ref, code, now);
      if (!dispatchable(current)) return false;

      switch (outcome.status) {
        case 'accepted':
          await markSent(tx, current, adapter.name, outcome.processorRef, null, now);
          return false;
        case 'paid': {
          const sent = await markSent(tx, current, adapter.name, outcome.processorRef, null, now);
          await payWithdrawal(ctx, tx, sent, adapter.name, now);
          return false;
        }
        case 'rejected':
          await returnWithdrawal(
            ctx,
            tx,
            current,
            'failed_returned',
            { failure_code: safeCode(outcome.code, 'rejected'), failed_at: iso(now), processor: adapter.name },
            SYSTEM_ACTOR,
            'processor_rejected',
            now,
          );
          return false;
        case 'unavailable': {
          const next = nextAdapter(payoutAdapters(ctx, current.speed), adapter.name);
          if (next === null) {
            await returnWithdrawal(
              ctx,
              tx,
              current,
              'failed_returned',
              { failure_code: 'processor_unavailable', failed_at: iso(now) },
              SYSTEM_ACTOR,
              'processor_unavailable',
              now,
            );
            return false;
          }
          await insertAttempt(tx, 'withdrawal', withdrawalId, attempt.attempt_no + 1, next.name, now);
          return true;
        }
        case 'unknown':
          // It may have been sent. Show "sent, awaiting confirmation"; funds stay reserved.
          await markSent(tx, current, adapter.name, ref, 'outcome_unknown', now);
          return false;
      }
    });
    if (!tryNext) return;
  }
}

/** The player cancels before anything was sent. Funds return to cash. */
export async function cancelWithdrawal(ctx: Ctx, input: { withdrawalId: Id; userId: Id }): Promise<Withdrawal> {
  const withdrawalId = uuid(input.withdrawalId, 'withdrawalId');
  const userId = uuid(input.userId, 'userId');
  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const wd = await findWithdrawal(tx, withdrawalId, true);
    if (wd === null || wd.user_id !== userId) throw new NotFoundError('withdrawal not found', { withdrawalId });
    if (wd.status === 'cancelled') return mapWithdrawal(wd);
    assertNotSuspended(user);
    const started = await latestAttempt(tx, 'withdrawal', withdrawalId);
    const cancellable = (wd.status === 'requested' || wd.status === 'in_review') && wd.review_decision === null && started === null;
    if (!cancellable) {
      throw new InvalidStateError('this withdrawal can no longer be cancelled', { status: wd.status });
    }
    await returnWithdrawal(ctx, tx, wd, 'cancelled', {}, { type: 'user', id: userId }, 'cancelled_by_player', now);
    return mapWithdrawal((await findWithdrawal(tx, withdrawalId)) as WithdrawalRow);
  });
}

/** Approve a withdrawal in review and send it. The approver must be an admin other than the requester. */
export async function adminApproveWithdrawal(
  ctx: Ctx,
  input: { withdrawalId: Id; actor: Actor; reason: string },
): Promise<Withdrawal> {
  assertRealMoney(ctx);
  const withdrawalId = uuid(input.withdrawalId, 'withdrawalId');
  const approver = adminId(input.actor);
  const actor: Actor = { type: 'admin', id: approver };
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();

  const peek = await findWithdrawal(ctx.db, withdrawalId);
  if (peek === null) throw new NotFoundError('withdrawal not found', { withdrawalId });
  if (peek.user_id === approver) throw new ForbiddenError('an admin cannot approve their own withdrawal');

  await ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, peek.user_id, now);
    const wd = (await findWithdrawal(tx, withdrawalId, true)) as WithdrawalRow;
    if (wd.review_decision === 'approved') return;
    if (wd.status !== 'in_review') {
      throw new InvalidStateError('only a withdrawal in review can be approved', { status: wd.status });
    }
    assertNotSuspended(user);
    const first = payoutAdapters(ctx, wd.speed)[0];
    if (first === undefined) throw new InvalidStateError('no payment processor is available for this speed');
    await setColumns(
      tx,
      'withdrawal',
      withdrawalId,
      { review_decision: 'approved', reviewed_by: approver, reviewed_at: iso(now), review_note: reason },
      now,
    );
    await insertAttempt(tx, 'withdrawal', withdrawalId, 1, first.name, now);
    await writeAudit(tx, {
      actor,
      action: 'withdrawal.approve',
      objectType: 'withdrawal',
      objectId: withdrawalId,
      subjectUserId: wd.user_id,
      before: { status: 'in_review', reviewReasons: [...wd.review_reasons] },
      after: { reviewDecision: 'approved', amountCents: toInt(wd.amount_cents) },
      reason,
      now,
    });
  });

  await driveWithdrawal(ctx, withdrawalId);
  return mapWithdrawal((await findWithdrawal(ctx.db, withdrawalId)) as WithdrawalRow);
}

/**
 * Reject a withdrawal in review. Funds return to the player's cash; with
 * `holdFunds` they are placed under an operator hold in the same transaction.
 */
export async function adminRejectWithdrawal(
  ctx: Ctx,
  input: { withdrawalId: Id; actor: Actor; reason: string; holdFunds?: boolean },
): Promise<Withdrawal> {
  const withdrawalId = uuid(input.withdrawalId, 'withdrawalId');
  const reviewer = adminId(input.actor);
  const actor: Actor = { type: 'admin', id: reviewer };
  const reason = reasonText(input.reason);
  const now = ctx.clock.now();

  const peek = await findWithdrawal(ctx.db, withdrawalId);
  if (peek === null) throw new NotFoundError('withdrawal not found', { withdrawalId });
  if (peek.user_id === reviewer) throw new ForbiddenError('an admin cannot review their own withdrawal');

  return ctx.db.tx(async (tx) => {
    await lockUser(tx, peek.user_id, now);
    const wd = (await findWithdrawal(tx, withdrawalId, true)) as WithdrawalRow;
    if (wd.status === 'rejected') return mapWithdrawal(wd);
    if (wd.status !== 'in_review' || wd.review_decision !== null) {
      throw new InvalidStateError('only a withdrawal awaiting review can be rejected', { status: wd.status });
    }
    await returnWithdrawal(
      ctx,
      tx,
      wd,
      'rejected',
      { review_decision: 'rejected', reviewed_by: reviewer, reviewed_at: iso(now), review_note: reason, failure_code: 'rejected_in_review' },
      actor,
      'rejected_in_review',
      now,
    );
    let holdId: Id | null = null;
    if (input.holdFunds === true) {
      const hold = await placeHoldTx(ctx, tx, {
        userId: wd.user_id,
        currency: 'USD',
        amountCents: toInt(wd.amount_cents),
        reasonCode: 'withdrawal_rejected',
        reason,
        actor,
        idempotencyKey: `withdrawal:${withdrawalId}:reject_hold`,
        now,
      });
      holdId = hold.id;
    }
    await writeAudit(tx, {
      actor,
      action: 'withdrawal.reject',
      objectType: 'withdrawal',
      objectId: withdrawalId,
      subjectUserId: wd.user_id,
      before: { status: 'in_review', reviewReasons: [...wd.review_reasons] },
      after: { status: 'rejected', amountCents: toInt(wd.amount_cents), holdId },
      reason,
      now,
    });
    return mapWithdrawal((await findWithdrawal(tx, withdrawalId)) as WithdrawalRow);
  });
}

async function processorHandled(tx: Queryable, objectType: 'deposit' | 'withdrawal', objectId: Id, processor: string): Promise<boolean> {
  const res = await tx.query(
    `SELECT 1 FROM payment_attempt WHERE object_type = $1 AND object_id = $2 AND processor = $3 LIMIT 1`,
    [objectType, objectId, processor],
  );
  return res.rows.length > 0;
}

async function applyPayoutEvent(
  ctx: Ctx,
  tx: Queryable,
  wdIn: WithdrawalRow,
  event: ProcessorEvent,
  now: Date,
): Promise<EventEffect> {
  const noop: EventEffect = { outcome: 'noop', review: false };
  let wd = wdIn;
  // The processor reports on a payout whose send outcome we never learned.
  if (dispatchable(wd) && (await processorHandled(tx, 'withdrawal', wd.id, event.processor))) {
    wd = await markSent(tx, wd, event.processor, event.processorRef ?? null, 'processor_event', now);
  }
  switch (event.type) {
    case 'payout.paid':
      if (wd.status === 'sent_to_processor') {
        await closeOpenAttempts(tx, 'withdrawal', wd.id, event.processor, 'paid', now);
        await payWithdrawal(ctx, tx, wd, event.processor, now);
        return { outcome: 'applied', review: false };
      }
      if (wd.status === 'paid') return noop;
      throw invalidEvent(event.type, wd.status);
    case 'payout.failed':
    case 'payout.returned':
      if (wd.status === 'sent_to_processor') {
        await closeOpenAttempts(tx, 'withdrawal', wd.id, event.processor, 'rejected', now);
        await returnWithdrawal(
          ctx,
          tx,
          wd,
          'failed_returned',
          { failure_code: safeCode(event.code, event.type === 'payout.failed' ? 'payout_failed' : 'payout_returned'), failed_at: iso(now) },
          SYSTEM_ACTOR,
          event.type,
          now,
        );
        return { outcome: 'applied', review: false };
      }
      if (wd.status === 'paid') {
        await lateReturnWithdrawal(ctx, tx, wd, safeCode(event.code, 'payout_returned'), now);
        return { outcome: 'applied', review: false };
      }
      if (wd.status === 'failed_returned') return noop;
      throw invalidEvent(event.type, wd.status);
    default:
      throw new ValidationError('not a payout event');
  }
}

// ---------------------------------------------------------------------------
// Processor events
// ---------------------------------------------------------------------------

const EVENT_TYPES: readonly ProcessorEventType[] = [
  'deposit.authorized',
  'deposit.declined',
  'deposit.cleared',
  'deposit.returned',
  'deposit.chargeback_opened',
  'deposit.chargeback_won',
  'deposit.chargeback_lost',
  'payout.paid',
  'payout.failed',
  'payout.returned',
];

/**
 * Apply one verified processor event (a webhook the adapter has already
 * authenticated and parsed).
 *
 * - Applied at most once per (processor, eventId); a redelivery returns 'duplicate'.
 * - An event that reports a state already reached returns 'noop'.
 * - An event that does not fit the current state throws `InvalidStateError`
 *   and is NOT recorded, so a later redelivery (after the events it depends
 *   on) is applied normally. Events may therefore arrive out of order.
 * - Works whatever `realMoneyEnabled` says: it records what a processor has
 *   already done and never calls one.
 */
export async function handleProcessorEvent(ctx: Ctx, event: ProcessorEvent): Promise<ProcessorEventResult> {
  const processor = opaqueToken(event.processor, 'processor');
  const eventId = opaqueToken(event.eventId, 'eventId');
  if (!EVENT_TYPES.includes(event.type)) throw new ValidationError('unknown processor event type');
  const objectType: 'deposit' | 'withdrawal' = event.type.startsWith('deposit.') ? 'deposit' : 'withdrawal';
  const objectIdInput = event.objectId === undefined ? null : uuid(event.objectId, 'objectId');
  const processorRef = event.processorRef === undefined ? null : opaqueToken(event.processorRef, 'processorRef');
  if (objectIdInput === null && processorRef === null) throw new ValidationError('objectId or processorRef is required');
  const clean: ProcessorEvent = { ...event, processor, eventId, ...(processorRef !== null ? { processorRef } : {}) };
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const located = await tx.query<{ id: Id; user_id: Id }>(
      objectIdInput !== null
        ? `SELECT id, user_id FROM ${objectType} WHERE id = $1`
        : `SELECT id, user_id FROM ${objectType} WHERE processor = $1 AND processor_ref = $2`,
      objectIdInput !== null ? [objectIdInput] : [processor, processorRef],
    );
    const target = located.rows[0];
    if (target === undefined) throw new NotFoundError(`${objectType} for this processor event was not found`);
    const objectId = target.id;

    await lockUser(tx, target.user_id, now);

    const seen = await tx.query('SELECT 1 FROM processor_event WHERE processor = $1 AND event_id = $2', [processor, eventId]);
    if (seen.rows.length > 0) {
      const status =
        objectType === 'deposit'
          ? ((await findDeposit(tx, objectId)) as DepositRow).status
          : ((await findWithdrawal(tx, objectId)) as WithdrawalRow).status;
      return { outcome: 'duplicate' as const, objectType, objectId, status, accountReviewRecommended: false };
    }

    let effect: EventEffect;
    let status: DepositStatus | WithdrawalStatus;
    if (objectType === 'deposit') {
      const dep = (await findDeposit(tx, objectId, true)) as DepositRow;
      const known = dep.processor !== null ? dep.processor === processor : await processorHandled(tx, 'deposit', objectId, processor);
      if (!known) throw new InvalidStateError('this processor did not handle this deposit');
      effect = await applyDepositEvent(ctx, tx, dep, clean, now);
      status = ((await findDeposit(tx, objectId)) as DepositRow).status;
    } else {
      const wd = (await findWithdrawal(tx, objectId, true)) as WithdrawalRow;
      const known = wd.processor !== null ? wd.processor === processor : await processorHandled(tx, 'withdrawal', objectId, processor);
      if (!known) throw new InvalidStateError('this processor did not handle this withdrawal');
      effect = await applyPayoutEvent(ctx, tx, wd, clean, now);
      status = ((await findWithdrawal(tx, objectId)) as WithdrawalRow).status;
    }

    await tx.query(
      `INSERT INTO processor_event (processor, event_id, event_type, processor_ref, object_type, object_id, outcome, received_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [processor, eventId, event.type, processorRef ?? '', objectType, objectId, effect.outcome, iso(now)],
    );
    return { outcome: effect.outcome, objectType, objectId, status, accountReviewRecommended: effect.review };
  });
}

// ---------------------------------------------------------------------------
// Reconciling unknown outcomes with the processors
// ---------------------------------------------------------------------------

async function safeLookup(adapter: PaymentAdapter, kind: 'deposit' | 'payout', key: string): Promise<LookupOutcome> {
  try {
    return await adapter.lookup({ kind, idempotencyKey: key });
  } catch {
    return { status: 'unknown' };
  }
}

/**
 * Ask the processors about every deposit and withdrawal whose outcome is not
 * known (a timeout, or a crash between "about to call" and "result stored"),
 * and apply what they say. Run it on a schedule and at start-up.
 * Does nothing, and calls no processor, while real money is disabled.
 */
export async function reconcilePending(ctx: Ctx): Promise<ReconcilePendingReport> {
  const report: ReconcilePendingReport = { resolved: [], stillPending: [], needsAttention: [] };
  if (!ctx.config.realMoneyEnabled) return report;

  const deposits = await ctx.db.query<{ id: Id }>(`SELECT id FROM deposit WHERE status = 'submitted' ORDER BY submitted_at, id`);
  for (const { id } of deposits.rows) {
    const attempt = await latestAttempt(ctx.db, 'deposit', id);
    const adapter = attempt === null ? null : adapterByName(ctx, attempt.processor);
    if (attempt === null || adapter === null) {
      report.needsAttention.push({ objectType: 'deposit', objectId: id, issue: 'submitted with no known processor attempt' });
      continue;
    }
    const found = await safeLookup(adapter, 'deposit', id);
    const now = ctx.clock.now();
    if (found.status === 'authorized' || found.status === 'declined' || (found.status === 'not_found' && attempt.status === 'unknown')) {
      await ctx.db.tx(async (tx) => {
        const peek = (await findDeposit(tx, id)) as DepositRow;
        await lockUser(tx, peek.user_id, now);
        const dep = (await findDeposit(tx, id, true)) as DepositRow;
        if (dep.status !== 'submitted') return;
        if (found.status === 'authorized') {
          await closeOpenAttempts(tx, 'deposit', id, adapter.name, 'authorized', now);
          await creditDeposit(ctx, tx, dep, adapter.name, found.processorRef ?? null, 'reconciled', now);
        } else {
          await closeOpenAttempts(tx, 'deposit', id, adapter.name, 'declined', now);
          await setColumns(tx, 'deposit', id, { processor: adapter.name }, now);
          await failDeposit(tx, dep, found.status === 'declined' ? safeCode(found.code, 'declined') : 'not_taken', now);
        }
      });
    } else if (found.status === 'not_found' && attempt.status === 'started') {
      // The call never reached the processor (crash before sending): send it now.
      await driveDeposit(ctx, id);
    }
    const after = (await findDeposit(ctx.db, id)) as DepositRow;
    (after.status === 'submitted' ? report.stillPending : report.resolved).push({
      objectType: 'deposit',
      objectId: id,
      status: after.status,
    });
  }

  const withdrawals = await ctx.db.query<{ id: Id }>(
    `SELECT w.id FROM withdrawal w
      WHERE w.status = 'sent_to_processor'
         OR (w.status IN ('requested', 'in_review')
             AND EXISTS (SELECT 1 FROM payment_attempt a WHERE a.object_type = 'withdrawal' AND a.object_id = w.id))
      ORDER BY w.requested_at, w.id`,
  );
  for (const { id } of withdrawals.rows) {
    const before = (await findWithdrawal(ctx.db, id)) as WithdrawalRow;
    const attempt = await latestAttempt(ctx.db, 'withdrawal', id);
    const adapter = attempt === null ? null : adapterByName(ctx, attempt.processor);
    if (attempt === null || adapter === null) {
      report.needsAttention.push({ objectType: 'withdrawal', objectId: id, issue: 'in flight with no known processor attempt' });
      continue;
    }
    const found = await safeLookup(adapter, 'payout', id);
    const now = ctx.clock.now();
    if (found.status === 'not_found' && attempt.status === 'started') {
      await driveWithdrawal(ctx, id);
    } else if (found.status === 'not_found' && attempt.status === 'accepted') {
      report.needsAttention.push({ objectType: 'withdrawal', objectId: id, issue: 'processor has no record of an accepted payout' });
    } else if (found.status === 'paid' || found.status === 'failed' || found.status === 'pending' || found.status === 'not_found') {
      await ctx.db.tx(async (tx) => {
        await lockUser(tx, before.user_id, now);
        let wd = (await findWithdrawal(tx, id, true)) as WithdrawalRow;
        if (dispatchable(wd)) {
          if (found.status === 'not_found') return;
          const ref = 'processorRef' in found ? (found.processorRef ?? null) : null;
          wd = await markSent(tx, wd, adapter.name, ref, 'reconciled', now);
          await closeOpenAttempts(tx, 'withdrawal', id, adapter.name, 'accepted', now);
        }
        if (wd.status !== 'sent_to_processor') return;
        if (found.status === 'paid') {
          await closeOpenAttempts(tx, 'withdrawal', id, adapter.name, 'paid', now);
          await payWithdrawal(ctx, tx, wd, adapter.name, now);
        } else if (found.status === 'failed' || found.status === 'not_found') {
          // 'not_found' with an unknown send outcome: the processor never received it.
          await closeOpenAttempts(tx, 'withdrawal', id, adapter.name, 'rejected', now);
          await returnWithdrawal(
            ctx,
            tx,
            wd,
            'failed_returned',
            { failure_code: found.status === 'failed' ? safeCode(found.code, 'payout_failed') : 'not_sent', failed_at: iso(now) },
            SYSTEM_ACTOR,
            'reconciled',
            now,
          );
        }
      });
    }
    const after = (await findWithdrawal(ctx.db, id)) as WithdrawalRow;
    const final = after.status === 'paid' || after.status === 'failed_returned';
    (final ? report.resolved : report.stillPending).push({ objectType: 'withdrawal', objectId: id, status: after.status });
  }

  const refunds = await ctx.db.query<{ id: Id; refund_status: string }>(
    `SELECT id, refund_status FROM deposit WHERE refund_status IN ('pending', 'unknown') ORDER BY updated_at, id`,
  );
  for (const row of refunds.rows) {
    report.needsAttention.push({
      objectType: 'deposit',
      objectId: row.id,
      issue: `refund outcome is ${row.refund_status}; confirm with the processor`,
    });
  }
  return report;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function getDeposit(ctx: Ctx, depositIdInput: Id): Promise<Deposit | null> {
  const row = await findDeposit(ctx.db, uuid(depositIdInput, 'depositId'));
  return row === null ? null : mapDeposit(row);
}

export async function getWithdrawal(ctx: Ctx, withdrawalIdInput: Id): Promise<Withdrawal | null> {
  const row = await findWithdrawal(ctx.db, uuid(withdrawalIdInput, 'withdrawalId'));
  return row === null ? null : mapWithdrawal(row);
}

/** The review queue, oldest first. */
export async function listWithdrawalsInReview(ctx: Ctx): Promise<Withdrawal[]> {
  const res = await ctx.db.query<WithdrawalRow>(
    `SELECT ${WITHDRAWAL_COLUMNS} FROM withdrawal
      WHERE status = 'in_review' AND review_decision IS NULL ORDER BY requested_at, id`,
  );
  return res.rows.map(mapWithdrawal);
}

/** Every status a deposit or withdrawal has been through, in order. */
export async function getStatusHistory(
  ctx: Ctx,
  objectType: 'deposit' | 'withdrawal',
  objectIdInput: Id,
): Promise<{ from: string | null; to: string; reason: string | null; at: Date }[]> {
  const objectId = uuid(objectIdInput, 'objectId');
  const res = await ctx.db.query<{ from_status: string | null; to_status: string; reason: string | null; created_at: Date }>(
    `SELECT from_status, to_status, reason, created_at FROM payment_status_event
      WHERE object_type = $1 AND object_id = $2 ORDER BY id`,
    [objectType, objectId],
  );
  return res.rows.map((r) => ({ from: r.from_status, to: r.to_status, reason: r.reason, at: r.created_at }));
}
