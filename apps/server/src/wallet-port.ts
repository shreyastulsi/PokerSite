import { randomUUID } from 'node:crypto';
import type {
  DepositLimits, ExclusionPeriod, FeeSchedule, Id, MoneyStatus, PaymentMethod, Quote, TransactionKind, WalletTransaction,
  WithdrawalSpeed,
} from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { AppError } from './errors';
import type { TableStacks, WalletPort } from './ports';
import {
  createWalletService, isWalletError,
  type Actor, type Currency, type Deposit, type DepositStatus, type Discrepancy, type EligibilityGate, type FeeRule as LedgerFeeRule,
  type GateAction, type PaymentAdapter, type Rail, type SelfExclusionPeriod, type TransferKind, type WalletError, type WalletService,
  type Withdrawal, type WithdrawalStatus,
} from './wallet';
import { writeAudit } from './wallet/internal';

/**
 * Adapts the ledger (src/wallet) to the narrow interface the rest of the server uses.
 * It chooses the currency (play money unless real money is switched on), turns the
 * ledger's typed errors into messages a player can read, and maps between the
 * protocol's names and the ledger's.
 */

/** Stands in for "an operator using the admin token" where the ledger needs an admin id. */
export const CONSOLE_ADMIN_ID = '00000000-0000-4000-a000-000000000001';

const RAIL: Record<Exclude<PaymentMethod, 'playMoney'>, Rail> = { applePay: 'apple_pay', card: 'card', bank: 'pay_by_bank' };
const SPEED: Record<WithdrawalSpeed, 'instant' | 'standard'> = { instant: 'instant', bank: 'standard' };
const SPEED_BACK: Record<'instant' | 'standard', WithdrawalSpeed> = { instant: 'instant', standard: 'bank' };
const EXCLUSION: Record<ExclusionPeriod, SelfExclusionPeriod> = { '24h': '24h', '7d': '1w', '30d': '1m', '6m': '6m', '1y': '1y', permanent: 'permanent' };

/**
 * Chips moving between a player's wallet and a table. The ledger records every one, but the player's wallet history
 * leaves them out: it lists money coming into the app and going out of it. What happened at a table is in the hand history.
 */
const TABLE_MOVES: readonly TransferKind[] = ['buy_in', 'top_up', 'cash_out'];

const KIND: Partial<Record<TransferKind, [TransactionKind, string]>> = {
  deposit: ['deposit', 'Deposit'], deposit_fee: ['fee', 'Deposit fee'], deposit_return: ['adjustment', 'Deposit returned by the bank'],
  refund: ['adjustment', 'Deposit refunded'], refund_reversal: ['adjustment', 'Refund reversed'],
  chargeback: ['adjustment', 'Card dispute'], chargeback_reversal: ['adjustment', 'Card dispute resolved'],
  withdrawal_request: ['withdrawal', 'Withdrawal'], withdrawal_return: ['withdrawalReversal', 'Withdrawal returned'],
  withdrawal_fee: ['fee', 'Withdrawal fee'], buy_in: ['buyIn', 'Sat down at a table'], top_up: ['topUp', 'Added chips at a table'],
  cash_out: ['cashOut', 'Left a table'], hold: ['hold', 'Funds placed on hold'], hold_release: ['release', 'Hold released'],
  adjustment: ['adjustment', 'Adjustment by support'], promo_credit: ['grant', 'Bonus'], play_grant: ['grant', 'Play money'],
};

const DEPOSIT_STATUS: Record<DepositStatus, MoneyStatus> = {
  draft: 'pending', blocked: 'failed', submitted: 'pending', authorized: 'pending', credited: 'completed', credited_held: 'completed',
  failed: 'failed', refunded: 'reversed', returned: 'reversed', disputed: 'review',
};
const WITHDRAWAL_STATUS: Record<WithdrawalStatus, MoneyStatus> = {
  draft: 'pending', blocked: 'failed', requested: 'pending', in_review: 'review', sent_to_processor: 'pending', paid: 'completed',
  failed_returned: 'failed', cancelled: 'cancelled', rejected: 'failed',
};

const NOT_ELIGIBLE: Record<string, [AppError['code'], string]> = {
  identity_required: ['identityRequired', 'Verify your identity first.'],
  location_required: ['notEligible', 'Confirm your location first.'],
  state_closed: ['notEligible', 'This is not available in your state yet.'],
  suspended: ['suspended', 'Your account is suspended.'],
};

/** Turn a ledger error into one that is safe and useful to show a player. Anything else is passed through as it is. */
export function toAppError(error: unknown): unknown {
  if (!isWalletError(error)) return error;
  const e: WalletError = error;
  switch (e.code) {
    case 'insufficient_funds': return new AppError('insufficientFunds', 'You do not have enough in your wallet for that.');
    case 'limit_exceeded':
      if (e.details.limit === 'play_money_daily') return new AppError('limitExceeded', "You have had today's play money. More is available tomorrow.");
      return new AppError('limitExceeded', typeof e.details.remainingCents === 'number'
        ? `That is over your deposit limit. You can add up to ${formatCents(e.details.remainingCents)} right now.`
        : 'That is over your deposit limit.');
    case 'excluded': return new AppError('excluded', 'You are on a break, so deposits and tables are blocked. You can still withdraw.');
    case 'suspended': return new AppError('suspended', 'Your account is suspended.');
    case 'wallet_frozen': return new AppError('forbidden', 'Your wallet is frozen while we look into something. Contact support.');
    case 'duplicate': return new AppError('conflict', 'That request was already sent with different details.');
    case 'invalid_state': return new AppError('conflict', 'That cannot be done right now.');
    case 'validation': return new AppError('invalid', 'Check the amount and try again.');
    case 'not_found': return new AppError('notFound', 'Not found.');
    case 'forbidden': return new AppError('forbidden', 'You cannot do that.');
    case 'real_money_disabled': return new AppError('forbidden', 'This build runs on play money. Deposits and withdrawals are switched off.');
    case 'not_eligible': {
      const [code, message] = NOT_ELIGIBLE[String(e.details.reasonCode)] ?? ['notEligible', 'You cannot do that right now.'];
      return new AppError(code, message);
    }
    default: return error;
  }
}

function describe(d: Discrepancy): string {
  switch (d.type) {
    case 'table_escrow_mismatch': return `Table ${d.tableId}: the ledger holds ${formatCents(d.escrowCents)} but the table reports ${formatCents(d.reportedCents)}.`;
    case 'seat_stack_mismatch': return `Seat ${d.seatSessionId}: the ledger holds ${formatCents(d.escrowCents)} but the table reports ${formatCents(d.reportedCents)}.`;
    case 'unreported_table_with_funds': return `Table ${d.tableId} is not running but still holds ${formatCents(d.escrowCents)}.`;
    case 'seat_not_reported': return `Seat ${d.seatSessionId} holds ${formatCents(d.escrowCents)} in the ledger but nobody is sitting there.`;
    default: return JSON.stringify(d);
  }
}

export interface LedgerWalletOptions {
  db: Db;
  config: ServerConfig;
  /** Payment processors, in fail-over order. None are needed for play money. */
  adapters?: readonly PaymentAdapter[];
  /** Allow a mock processor with real money on. For sandboxes and tests only. */
  allowMockAdapters?: boolean;
  /**
   * Answers "may this player move real money right now?" (identity, age, location, state).
   * Returns null to allow, or a reason code. Required for real money; the ledger refuses without it.
   */
  eligibility?: (userId: Id, action: GateAction) => Promise<string | null>;
}

export interface LedgerWallet extends WalletPort {
  /** The underlying ledger, for processor webhooks and for tests. */
  readonly service: WalletService;
  readonly fees: FeeSchedule;
}

export function createLedgerWallet(options: LedgerWalletOptions): LedgerWallet {
  const { db, config } = options;
  const currency: Currency = config.realMoney ? 'USD' : 'PLAY';
  const gate: EligibilityGate | undefined = options.eligibility && {
    async check({ userId, action }) {
      const reason = await options.eligibility!(userId, action);
      return reason === null ? { allowed: true } : { allowed: false, reasonCode: reason };
    },
  };
  const service = createWalletService({
    db,
    adapters: options.adapters ?? [],
    ...(gate ? { gate } : {}),
    config: {
      realMoneyEnabled: config.realMoney,
      allowMockAdapters: options.allowMockAdapters === true,
      playMoney: { grantCents: config.playMoneyGrant, dailyCapCents: config.playMoneyGrant * 5 },
    },
  });

  const rule = (r: LedgerFeeRule) => ({ percentBps: r.bps, minimum: Math.max(r.minCents, r.flatCents) });
  const zero = { percentBps: 0, minimum: 0 };
  const fees: FeeSchedule = {
    deposit: {
      applePay: rule(service.config.fees.deposit.apple_pay), card: rule(service.config.fees.deposit.card),
      bank: rule(service.config.fees.deposit.pay_by_bank), playMoney: zero,
    },
    withdrawal: { instant: rule(service.config.fees.withdrawal.instant), bank: rule(service.config.fees.withdrawal.standard) },
  };

  /** Run a ledger call, translating its errors. */
  async function call<T>(fn: () => Promise<T>): Promise<T> {
    try { return await fn(); } catch (error) { throw toAppError(error); }
  }
  const actorOf = (label: string): Actor => {
    const id = label.startsWith('admin:') ? label.slice(6) : '';
    return { type: 'admin', id: /^[0-9a-f-]{36}$/i.test(id) ? id : CONSOLE_ADMIN_ID };
  };
  const rail = (method: PaymentMethod): Rail => {
    if (method === 'playMoney' || !(method in RAIL)) throw new AppError('invalid', 'Choose a payment method.');
    return RAIL[method];
  };
  const speedOf = (speed: WithdrawalSpeed): 'instant' | 'standard' => {
    if (!(speed in SPEED)) throw new AppError('invalid', 'Choose how you want to be paid.');
    return SPEED[speed];
  };

  const depositTx = (d: Deposit): WalletTransaction => ({
    id: d.id, kind: 'deposit', amount: d.amountCents, fee: d.feeCents, status: DEPOSIT_STATUS[d.status], description: 'Deposit',
    createdAt: d.createdAt.getTime(),
  });
  const withdrawalTx = (w: Withdrawal): WalletTransaction => ({
    id: w.id, kind: 'withdrawal', amount: -w.amountCents, fee: w.feeCents, status: WITHDRAWAL_STATUS[w.status],
    description: w.status === 'in_review' ? 'Withdrawal (being reviewed)' : 'Withdrawal', createdAt: w.createdAt.getTime(),
  });
  /** A request the ledger recorded as refused comes back as a row, not an error; turn it into a message. */
  function refused(code: string | null): AppError {
    const c = code ?? '';
    if (c === 'limit_exceeded') return new AppError('limitExceeded', 'That is over your deposit limit.');
    if (c === 'excluded') return new AppError('excluded', 'You are on a break, so deposits are blocked.');
    if (c === 'suspended') return new AppError('suspended', 'Your account is suspended.');
    if (c === 'insufficient_funds') return new AppError('insufficientFunds', 'You do not have that much available to withdraw.');
    if (c === 'below_minimum') return new AppError('invalid', 'That is below the minimum amount.');
    if (c === 'above_maximum') return new AppError('invalid', 'That is above the maximum amount.');
    if (c === 'wallet_frozen') return new AppError('forbidden', 'Your wallet is frozen while we look into something. Contact support.');
    if (c === 'no_processor') return new AppError('conflict', 'That payment method is not available right now.');
    if (c.startsWith('not_eligible:')) {
      const [errorCode, message] = NOT_ELIGIBLE[c.slice(13)] ?? ['notEligible', 'You cannot do that right now.'];
      return new AppError(errorCode, message);
    }
    return new AppError('conflict', 'The payment did not go through. You have not been charged.');
  }

  return {
    service,
    fees,

    async ensureUser() { /* the ledger creates its rows the first time money moves */ },

    async balances(userId) {
      const all = await call(() => service.getBalance(userId));
      const b = currency === 'USD' ? all.usd : all.play;
      return { balance: b.availableCents, inPlay: b.atTablesCents, held: b.heldCents + b.pendingWithdrawalCents, withdrawable: b.withdrawableCents };
    },

    async limits(userId): Promise<DepositLimits> {
      const { limits } = await call(() => service.getResponsiblePlayStatus(userId));
      const waiting = [limits.daily.pending, limits.weekly.pending, limits.monthly.pending].filter((p) => p !== null);
      return {
        daily: limits.daily.amountCents, weekly: limits.weekly.amountCents, monthly: limits.monthly.amountCents,
        pending: waiting.length === 0 ? null : {
          daily: limits.daily.pending?.newAmountCents ?? null, weekly: limits.weekly.pending?.newAmountCents ?? null,
          monthly: limits.monthly.pending?.newAmountCents ?? null,
          effectiveAt: Math.max(...waiting.map((p) => p.effectiveAt.getTime())),
          confirmable: waiting.some((p) => p.confirmable),
        },
      };
    },

    async setLimits(userId, request) {
      for (const window of ['daily', 'weekly', 'monthly'] as const) {
        await call(() => service.setDepositLimit({ userId, window, amountCents: request[window] }));
      }
    },

    async confirmLimits(userId) {
      const { limits } = await call(() => service.getResponsiblePlayStatus(userId));
      for (const window of ['daily', 'weekly', 'monthly'] as const) {
        if (limits[window].pending?.confirmable) await call(() => service.confirmDepositLimitIncrease({ userId, window }));
      }
    },

    async restrictions(userId) {
      const status = await call(() => service.getResponsiblePlayStatus(userId));
      const ex = status.selfExclusion;
      const until = Math.max(status.coolOffEndsAt?.getTime() ?? 0, ex.active && !ex.awaitingAcknowledgement ? ex.endsAt?.getTime() ?? 0 : 0);
      return { excludedUntil: until > 0 ? until : null, excludedPermanently: ex.permanent, awaitingReturn: ex.awaitingAcknowledgement };
    },

    async exclude(userId, period) {
      await call(() => service.selfExclude({ userId, period: EXCLUSION[period] }));
    },

    async endExclusion(userId) {
      await call(() => service.acknowledgeExclusionEnd({ userId }));
    },

    async setSuspended(userId, suspended, reason, actor) {
      await call(() => service.setSuspended({ userId, suspended, actor: actorOf(actor), reason: reason || (suspended ? 'suspended' : 'reinstated') }));
    },

    async transactions(userId, limit) {
      const page = await call(() => service.listTransactions({ userId, currency, limit: Math.min(Math.max(limit, 1), 200), excludeKinds: TABLE_MOVES }));
      return page.items.map((item): WalletTransaction => {
        const [kind, description] = KIND[item.kind] ?? ['adjustment', 'Adjustment'];
        return { id: item.id, kind, amount: item.amountCents, fee: 0, status: 'completed', description, createdAt: item.createdAt.getTime() };
      });
    },

    async grantPlayMoney(userId) {
      if (config.realMoney) throw new AppError('forbidden', 'Play money is not available when real money is on.');
      await call(() => service.grantPlayMoney({ userId, idempotencyKey: `play_grant:${randomUUID()}` }));
    },

    quoteDeposit(amount, method): Quote {
      if (method === 'playMoney') return { amount, fee: 0, total: amount, youReceive: amount };
      try {
        const q = service.quote({ direction: 'deposit', rail: rail(method), amountCents: amount });
        return { amount: q.amountCents, fee: q.feeCents, total: q.totalCents, youReceive: q.netCents };
      } catch (error) { throw toAppError(error); }
    },

    quoteWithdrawal(amount, speed): Quote {
      try {
        const q = service.quote({ direction: 'withdrawal', speed: speedOf(speed), amountCents: amount });
        return { amount: q.amountCents, fee: q.feeCents, total: q.totalCents, youReceive: q.netCents };
      } catch (error) { throw toAppError(error); }
    },

    async deposit(userId, amount, method, idempotencyKey) {
      // The payment method token comes from the processor's own client kit; this build has none, so a placeholder is sent.
      const started = await call(() => service.startDeposit({ userId, amountCents: amount, rail: rail(method), methodRef: 'app-default-method', idempotencyKey }));
      const confirmed = await call(() => service.confirmDeposit({ depositId: started.deposit.id, userId, quoteVersion: started.quote.feeScheduleVersion }));
      const status = confirmed.deposit.status;
      if (status === 'blocked' || status === 'failed') throw refused(confirmed.deposit.failureCode);
      return depositTx(confirmed.deposit);
    },

    async withdraw(userId, amount, speed, idempotencyKey) {
      try {
        const started = await call(() => service.startWithdrawal({ userId, amountCents: amount, speed: speedOf(speed), methodRef: 'app-default-method', idempotencyKey }));
        const confirmed = await call(() => service.confirmWithdrawal({ withdrawalId: started.withdrawal.id, userId, quoteVersion: started.quote.feeScheduleVersion }));
        if (confirmed.status === 'blocked') throw refused(confirmed.failureCode);
        return withdrawalTx(confirmed);
      } catch (error) {
        if (error instanceof AppError && error.code === 'insufficientFunds') {
          throw new AppError('insufficientFunds', 'You do not have that much available to withdraw. Money added from a bank account can be withdrawn once the bank payment clears.');
        }
        throw error;
      }
    },

    async buyIn(userId, tableId, sessionId, amount) {
      await call(() => service.buyIn({ userId, tableId, seatSessionId: sessionId, amountCents: amount, currency }));
    },

    async topUp(userId, sessionId, amount, key) {
      await call(() => service.topUp({ userId, seatSessionId: sessionId, amountCents: amount, idempotencyKey: key }));
    },

    async settleHand(tableId, handId, deltas) {
      // Deliberately not translated: a failed settlement is never the player's mistake.
      await service.settleHand({ tableId, handId, deltas: deltas.map((d) => ({ seatSessionId: d.sessionId, deltaCents: d.delta })) });
    },

    async cashOut(sessionId, expected) {
      try {
        return (await service.cashOut({ seatSessionId: sessionId, amountCents: expected })).amountCents;
      } catch (error) {
        // The ledger is the record of who owns what. If the table's count differs, pay what the ledger holds;
        // the caller reports the difference.
        if (isWalletError(error) && error.code === 'escrow_mismatch' && typeof error.details.escrowCents === 'number') {
          return (await service.cashOut({ seatSessionId: sessionId, amountCents: error.details.escrowCents })).amountCents;
        }
        throw error;
      }
    },

    async recoverSeats() {
      const open = await db.query<{ seat_session_id: Id; balance_cents: number }>(
        `SELECT s.seat_session_id, a.balance_cents FROM seat_escrow s JOIN wallet_account a ON a.id = s.account_id WHERE s.status = 'open'`);
      for (const row of open.rows) {
        await service.cashOut({ seatSessionId: row.seat_session_id, amountCents: Number(row.balance_cents) });
      }
      if (open.rows.length > 0) {
        await writeAudit(db, {
          actor: { type: 'system' }, action: 'table.recover_seats', objectType: 'server', objectId: 'startup',
          after: { seats: open.rows.length }, reason: 'chips on seats left open by the previous run were returned', now: new Date(),
        });
      }
      return open.rows.length;
    },

    async adminWithdrawals() {
      const rows = await call(() => service.listWithdrawalsInReview());
      return rows.map((w) => ({
        id: w.id, userId: w.userId, amount: w.amountCents, fee: w.feeCents, speed: SPEED_BACK[w.speed], status: WITHDRAWAL_STATUS[w.status],
        requestedAt: (w.requestedAt ?? w.createdAt).getTime(), reviewReason: w.reviewReasons.join(', ') || null,
      }));
    },

    async adminDecideWithdrawal(id, approve, actor, reason) {
      const input = { withdrawalId: id, actor: actorOf(actor), reason: reason.trim() || (approve ? 'approved' : 'rejected') };
      await call(() => (approve ? service.approveWithdrawal(input) : service.rejectWithdrawal(input)));
    },

    async adminHold(userId, amount, reason, actor) {
      await call(() => service.placeHold({ userId, currency, amountCents: amount, reason, actor: actorOf(actor), idempotencyKey: `hold:${randomUUID()}` }));
    },

    async adminReleaseHolds(userId, actor) {
      const holds = await call(() => service.listHolds(userId));
      for (const hold of holds.filter((h) => h.status === 'active')) {
        await call(() => service.releaseHold({ holdId: hold.id, actor: actorOf(actor), reason: 'released from the admin console' }));
      }
    },

    async adminAudit(limit) {
      const rows = await call(() => service.listAuditLog({ limit }));
      return rows.map((r) => ({
        id: r.id, at: r.createdAt.getTime(), actor: r.actorType === 'system' ? 'system' : `${r.actorType}:${r.actorId === CONSOLE_ADMIN_ID ? 'console' : r.actorId ?? ''}`,
        action: r.action, target: `${r.objectType}:${r.objectId}`, detail: r.reason ?? '',
      }));
    },

    async audit(actor, action, target, detail) {
      const cut = target.indexOf(':');
      const who: Actor = actor.startsWith('admin:') ? actorOf(actor)
        : actor.startsWith('user:') && /^[0-9a-f-]{36}$/i.test(actor.slice(5)) ? { type: 'user', id: actor.slice(5) } : { type: 'system' };
      await writeAudit(db, {
        actor: who, action, objectType: cut > 0 ? target.slice(0, cut) : 'object', objectId: cut > 0 ? target.slice(cut + 1) : target,
        // The audit table refuses an admin row without a reason.
        reason: detail.trim() || `${action} from the admin console`, now: new Date(),
      });
    },

    async reconcile(tableStacks: TableStacks[]) {
      const report = await service.reconcile({
        complete: true,
        tables: tableStacks.map((t) => ({ tableId: t.tableId, totalCents: t.total, seats: t.seats.map((s) => ({ seatSessionId: s.sessionId, stackCents: s.stack })) })),
      });
      return { ok: report.ok, problems: report.discrepancies.map(describe) };
    },
  };
}
