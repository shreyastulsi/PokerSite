import type { Cents, Id, Rail, WithdrawalSpeed } from './types';

/**
 * The boundary to payment processors. The wallet never imports a vendor SDK:
 * each processor is wrapped in a `PaymentAdapter`. Adapters are given to
 * `createWalletService` as an ordered list; the wallet fails over down the
 * list (see README.md, "Processor fail-over").
 *
 * Contract for implementers:
 *  - Every call is idempotent on `idempotencyKey`: the same key returns the
 *    same outcome and never charges or pays twice.
 *  - Return 'unavailable' ONLY when it is certain the processor took no
 *    action (connection refused, circuit open). The wallet then tries the
 *    next adapter.
 *  - If the outcome is not known (timeout after sending, ambiguous response),
 *    return 'unknown' or throw. The wallet then waits and reconciles through
 *    `lookup`; it never retries elsewhere, so nothing can be taken twice.
 *  - Never log or return card numbers, bank credentials or the method token.
 */

/** 'mock': in-memory fake. 'sandbox': a processor's test environment. 'live': moves real money. */
export type PaymentAdapterMode = 'mock' | 'sandbox' | 'live';

export interface DepositRequest {
  /** The deposit id. */
  idempotencyKey: string;
  userId: Id;
  /** Opaque processor token for the payment method. */
  methodRef: string;
  rail: Rail;
  /** Total to charge: deposit amount plus fee. */
  amountCents: Cents;
}

export type DepositOutcome =
  | { status: 'authorized'; processorRef: string }
  | { status: 'declined'; processorRef?: string; code?: string }
  | { status: 'unavailable'; code?: string }
  | { status: 'unknown'; processorRef?: string };

export interface PayoutRequest {
  /** The withdrawal id. */
  idempotencyKey: string;
  userId: Id;
  methodRef: string;
  speed: WithdrawalSpeed;
  /** Net amount to pay out: withdrawal amount minus fee. */
  amountCents: Cents;
}

export type PayoutOutcome =
  /** Instruction accepted; confirmation follows by webhook or `lookup`. */
  | { status: 'accepted'; processorRef: string }
  /** Paid and confirmed in the same call. */
  | { status: 'paid'; processorRef: string }
  | { status: 'rejected'; processorRef?: string; code?: string }
  | { status: 'unavailable'; code?: string }
  | { status: 'unknown'; processorRef?: string };

export interface RefundRequest {
  /** `refund:<depositId>:<attempt number>`. */
  idempotencyKey: string;
  /** The processor's reference of the deposit being refunded. */
  depositProcessorRef: string;
  /** Total to return to the source: deposit amount plus fee. */
  amountCents: Cents;
}

export type RefundOutcome = { status: 'accepted' } | { status: 'rejected'; code?: string } | { status: 'unknown' };

export interface LookupRequest {
  kind: 'deposit' | 'payout';
  /** The key the original call was made with. */
  idempotencyKey: string;
}

export type LookupOutcome =
  /** deposit: 'authorized' | 'declined'. payout: 'paid' | 'failed'. */
  | { status: 'authorized' | 'declined' | 'paid' | 'failed'; processorRef?: string; code?: string }
  /** The processor has the request but no final result yet. */
  | { status: 'pending'; processorRef?: string }
  /** The processor has never seen this key: nothing was taken, nothing was sent. */
  | { status: 'not_found' }
  /** Could not get an answer. */
  | { status: 'unknown' };

export interface PaymentAdapter {
  /** Stable processor name. Used as the clearing-account owner and in processor events. */
  readonly name: string;
  readonly mode: PaymentAdapterMode;
  supportsDeposit(rail: Rail): boolean;
  supportsPayout(speed: WithdrawalSpeed): boolean;
  createDeposit(request: DepositRequest): Promise<DepositOutcome>;
  createPayout(request: PayoutRequest): Promise<PayoutOutcome>;
  refund(request: RefundRequest): Promise<RefundOutcome>;
  lookup(request: LookupRequest): Promise<LookupOutcome>;
}

// ---------------------------------------------------------------------------
// Mock
// ---------------------------------------------------------------------------

export type MockDepositBehaviour =
  | 'authorize'
  | 'decline'
  /** Certain that nothing happened: the wallet fails over to the next adapter. */
  | 'unavailable'
  /** Returns 'unknown' although the charge went through; `lookup` later says 'authorized'. */
  | 'unknown_taken'
  /** Returns 'unknown' and nothing was charged; `lookup` later says 'not_found'. */
  | 'unknown_not_taken'
  /** Throws, as a network timeout would. Nothing was charged. */
  | 'throw';

export type MockPayoutBehaviour =
  /** Accepted; stays pending until `settlePayout` is called. */
  | 'accept'
  /** Paid and confirmed in the same call. */
  | 'pay'
  | 'reject'
  | 'unavailable'
  /** Returns 'unknown' although the payout was accepted. */
  | 'unknown_sent'
  /** Returns 'unknown' and nothing was sent. */
  | 'unknown_not_sent'
  | 'throw';

export type MockRefundBehaviour = 'accept' | 'reject' | 'throw';

export interface MockPaymentAdapterOptions {
  /** Default 'mock'. Give each adapter in a fail-over list a different name. */
  name?: string;
  /** Default 'mock'. */
  mode?: PaymentAdapterMode;
  /** Rails this processor accepts deposits on. Default: all. */
  rails?: readonly Rail[];
  /** Payout speeds this processor supports. Default: both. */
  speeds?: readonly WithdrawalSpeed[];
  deposit?: MockDepositBehaviour;
  payout?: MockPayoutBehaviour;
  refund?: MockRefundBehaviour;
  /** Artificial latency per call, in milliseconds. Default 0. */
  delayMs?: number;
}

/** A recorded call. Deliberately without the method token. */
export interface MockCall {
  op: 'createDeposit' | 'createPayout' | 'refund' | 'lookup';
  idempotencyKey: string;
  amountCents: Cents | null;
}

type StoredDeposit = { status: 'authorized' | 'declined'; processorRef: string };
type StoredPayout = { status: 'accepted' | 'paid' | 'failed'; processorRef: string };

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/**
 * In-memory processor for tests and play-money environments.
 * Behaviour is set through the public fields and can be changed between
 * calls; `enqueueDeposit` / `enqueuePayout` script the next calls one by one.
 * Like a real processor it is idempotent on the idempotency key.
 */
export class MockPaymentAdapter implements PaymentAdapter {
  readonly name: string;
  readonly mode: PaymentAdapterMode;
  deposit: MockDepositBehaviour;
  payout: MockPayoutBehaviour;
  refundBehaviour: MockRefundBehaviour;
  delayMs: number;
  /** Every call received, in order. */
  readonly calls: MockCall[] = [];

  private readonly rails: ReadonlySet<Rail>;
  private readonly speeds: ReadonlySet<WithdrawalSpeed>;
  private readonly depositQueue: MockDepositBehaviour[] = [];
  private readonly payoutQueue: MockPayoutBehaviour[] = [];
  private readonly deposits = new Map<string, StoredDeposit>();
  private readonly payouts = new Map<string, StoredPayout>();
  private readonly refunds = new Map<string, RefundOutcome>();
  private sequence = 0;

  constructor(options: MockPaymentAdapterOptions = {}) {
    this.name = options.name ?? 'mock';
    this.mode = options.mode ?? 'mock';
    this.rails = new Set(options.rails ?? ['pay_by_bank', 'card', 'apple_pay']);
    this.speeds = new Set(options.speeds ?? ['instant', 'standard']);
    this.deposit = options.deposit ?? 'authorize';
    this.payout = options.payout ?? 'accept';
    this.refundBehaviour = options.refund ?? 'accept';
    this.delayMs = options.delayMs ?? 0;
  }

  /** Script the next deposit calls; when the queue is empty `deposit` applies again. */
  enqueueDeposit(...behaviours: MockDepositBehaviour[]): void {
    this.depositQueue.push(...behaviours);
  }

  enqueuePayout(...behaviours: MockPayoutBehaviour[]): void {
    this.payoutQueue.push(...behaviours);
  }

  /** Decide the final result of an accepted payout; `lookup` reports it from then on. */
  settlePayout(idempotencyKey: string, result: 'paid' | 'failed'): void {
    const stored = this.payouts.get(idempotencyKey);
    if (stored === undefined) throw new Error('mock: no such payout');
    stored.status = result;
  }

  /** The processor reference issued for a key, if any. */
  refFor(idempotencyKey: string): string | undefined {
    return this.deposits.get(idempotencyKey)?.processorRef ?? this.payouts.get(idempotencyKey)?.processorRef;
  }

  callCount(op: MockCall['op']): number {
    return this.calls.filter((c) => c.op === op).length;
  }

  supportsDeposit(rail: Rail): boolean {
    return this.rails.has(rail);
  }

  supportsPayout(speed: WithdrawalSpeed): boolean {
    return this.speeds.has(speed);
  }

  async createDeposit(request: DepositRequest): Promise<DepositOutcome> {
    this.calls.push({ op: 'createDeposit', idempotencyKey: request.idempotencyKey, amountCents: request.amountCents });
    await sleep(this.delayMs);
    const known = this.deposits.get(request.idempotencyKey);
    if (known !== undefined) return { status: known.status, processorRef: known.processorRef };

    const behaviour = this.depositQueue.shift() ?? this.deposit;
    switch (behaviour) {
      case 'authorize': {
        const stored: StoredDeposit = { status: 'authorized', processorRef: this.nextRef('dep') };
        this.deposits.set(request.idempotencyKey, stored);
        return { status: 'authorized', processorRef: stored.processorRef };
      }
      case 'decline': {
        const stored: StoredDeposit = { status: 'declined', processorRef: this.nextRef('dep') };
        this.deposits.set(request.idempotencyKey, stored);
        return { status: 'declined', processorRef: stored.processorRef, code: 'mock_declined' };
      }
      case 'unavailable':
        return { status: 'unavailable', code: 'mock_unavailable' };
      case 'unknown_taken':
        this.deposits.set(request.idempotencyKey, { status: 'authorized', processorRef: this.nextRef('dep') });
        return { status: 'unknown' };
      case 'unknown_not_taken':
        return { status: 'unknown' };
      case 'throw':
        throw new Error('mock processor: request timed out');
    }
  }

  async createPayout(request: PayoutRequest): Promise<PayoutOutcome> {
    this.calls.push({ op: 'createPayout', idempotencyKey: request.idempotencyKey, amountCents: request.amountCents });
    await sleep(this.delayMs);
    const known = this.payouts.get(request.idempotencyKey);
    if (known !== undefined) {
      if (known.status === 'failed') return { status: 'rejected', processorRef: known.processorRef, code: 'mock_failed' };
      return { status: known.status, processorRef: known.processorRef };
    }

    const behaviour = this.payoutQueue.shift() ?? this.payout;
    switch (behaviour) {
      case 'accept': {
        const stored: StoredPayout = { status: 'accepted', processorRef: this.nextRef('pay') };
        this.payouts.set(request.idempotencyKey, stored);
        return { status: 'accepted', processorRef: stored.processorRef };
      }
      case 'pay': {
        const stored: StoredPayout = { status: 'paid', processorRef: this.nextRef('pay') };
        this.payouts.set(request.idempotencyKey, stored);
        return { status: 'paid', processorRef: stored.processorRef };
      }
      case 'reject':
        return { status: 'rejected', code: 'mock_rejected' };
      case 'unavailable':
        return { status: 'unavailable', code: 'mock_unavailable' };
      case 'unknown_sent':
        this.payouts.set(request.idempotencyKey, { status: 'accepted', processorRef: this.nextRef('pay') });
        return { status: 'unknown' };
      case 'unknown_not_sent':
        return { status: 'unknown' };
      case 'throw':
        throw new Error('mock processor: request timed out');
    }
  }

  async refund(request: RefundRequest): Promise<RefundOutcome> {
    this.calls.push({ op: 'refund', idempotencyKey: request.idempotencyKey, amountCents: request.amountCents });
    await sleep(this.delayMs);
    const known = this.refunds.get(request.idempotencyKey);
    if (known !== undefined) return known;
    if (this.refundBehaviour === 'throw') throw new Error('mock processor: request timed out');
    const outcome: RefundOutcome =
      this.refundBehaviour === 'accept' ? { status: 'accepted' } : { status: 'rejected', code: 'mock_rejected' };
    this.refunds.set(request.idempotencyKey, outcome);
    return outcome;
  }

  async lookup(request: LookupRequest): Promise<LookupOutcome> {
    this.calls.push({ op: 'lookup', idempotencyKey: request.idempotencyKey, amountCents: null });
    await sleep(this.delayMs);
    if (request.kind === 'deposit') {
      const stored = this.deposits.get(request.idempotencyKey);
      if (stored === undefined) return { status: 'not_found' };
      return { status: stored.status, processorRef: stored.processorRef };
    }
    const stored = this.payouts.get(request.idempotencyKey);
    if (stored === undefined) return { status: 'not_found' };
    if (stored.status === 'accepted') return { status: 'pending', processorRef: stored.processorRef };
    return { status: stored.status, processorRef: stored.processorRef };
  }

  private nextRef(prefix: string): string {
    this.sequence += 1;
    return `${this.name}_${prefix}_${this.sequence}`;
  }
}
