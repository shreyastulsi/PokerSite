/**
 * Public types of the wallet module. All money is integer cents (`Cents`).
 * All ids are uuid strings unless stated otherwise.
 */

/** Integer minor units. Never fractional. */
export type Cents = number;
export type Id = string;

/** USD is real money. PLAY is play money on the same ledger; the two never mix. */
export type Currency = 'USD' | 'PLAY';
export const CURRENCIES: readonly Currency[] = ['USD', 'PLAY'];

export type Rail = 'pay_by_bank' | 'card' | 'apple_pay';
export const RAILS: readonly Rail[] = ['pay_by_bank', 'card', 'apple_pay'];

export type WithdrawalSpeed = 'instant' | 'standard';
export const WITHDRAWAL_SPEEDS: readonly WithdrawalSpeed[] = ['instant', 'standard'];

/** Who performed an action. Admin actions always need an id and a reason. */
export type Actor =
  | { type: 'admin'; id: Id }
  | { type: 'user'; id: Id }
  | { type: 'system'; id?: undefined };

export const SYSTEM_ACTOR: Actor = { type: 'system' };

// ---------------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------------

export type AccountKind =
  | 'player_cash'
  | 'player_held'
  | 'pending_withdrawals'
  | 'chargebacks_receivable'
  | 'table_escrow'
  | 'processor_clearing'
  | 'fee_revenue'
  | 'promo_funding'
  | 'play_money_faucet'
  | 'adjustments'
  | 'suspense';

export type SystemAccountKind = 'fee_revenue' | 'promo_funding' | 'play_money_faucet' | 'adjustments' | 'suspense';

export type TransferKind =
  | 'deposit'
  | 'deposit_fee'
  | 'deposit_return'
  | 'refund'
  | 'refund_reversal'
  | 'chargeback'
  | 'chargeback_reversal'
  | 'chargeback_loss'
  | 'withdrawal_request'
  | 'withdrawal_paid'
  | 'withdrawal_fee'
  | 'withdrawal_return'
  | 'buy_in'
  | 'top_up'
  | 'hand_settlement'
  | 'cash_out'
  | 'hold'
  | 'hold_release'
  | 'adjustment'
  | 'promo_credit'
  | 'play_grant';

// ---------------------------------------------------------------------------
// Balance and history
// ---------------------------------------------------------------------------

export interface CurrencyBalance {
  currency: Currency;
  /** Spendable now: the cash account balance. */
  availableCents: Cents;
  /** Chips at tables (sum of the user's open seat escrow accounts). */
  atTablesCents: Cents;
  /** Reserved for withdrawals that are requested, in review or sent. */
  pendingWithdrawalCents: Cents;
  /** Under an operator hold. */
  heldCents: Cents;
  /** Part of `availableCents` that came from bank deposits not yet cleared: playable, not withdrawable. */
  unclearedCents: Cents;
  /** max(0, availableCents - unclearedCents). */
  withdrawableCents: Cents;
  /** Owed to the operator after a chargeback or bank return (0 for almost everyone). */
  owedCents: Cents;
  /** True when the cash account is frozen: money cannot leave it. */
  frozen: boolean;
}

export interface WalletBalance {
  userId: Id;
  usd: CurrencyBalance;
  play: CurrencyBalance;
  suspended: boolean;
}

export interface TransactionItem {
  /** Ledger entry id (decimal string). Also the pagination cursor. */
  id: string;
  transferId: Id;
  kind: TransferKind;
  currency: Currency;
  /** Signed change to the cash balance: positive = money in. */
  amountCents: Cents;
  balanceAfterCents: Cents;
  /** What caused it: 'deposit', 'withdrawal', 'seat_session', 'hold', 'adjustment', 'play_grant'. */
  causeType: string;
  causeId: string;
  createdAt: Date;
}

export interface ListTransactionsInput {
  userId: Id;
  /** Default 'USD'. */
  currency?: Currency;
  /** 1 to 200. Default 50. */
  limit?: number;
  /** `nextCursor` from the previous page; returns items older than it. */
  before?: string;
  /** Only these transfer kinds. */
  kinds?: readonly TransferKind[];
  /** Leave these transfer kinds out. Applied before the limit, so a page is never short because of it. */
  excludeKinds?: readonly TransferKind[];
}

export interface TransactionPage {
  /** Newest first. */
  items: TransactionItem[];
  /** Pass as `before` to get the next page; null when there are no more. */
  nextCursor: string | null;
}

// ---------------------------------------------------------------------------
// Fees
// ---------------------------------------------------------------------------

export type QuoteInput =
  | { direction: 'deposit'; rail: Rail; amountCents: Cents }
  | { direction: 'withdrawal'; speed: WithdrawalSpeed; amountCents: Cents };

export interface FeeQuote {
  direction: 'deposit' | 'withdrawal';
  /** The rail (deposit) or speed (withdrawal) the fee was looked up under. */
  method: Rail | WithdrawalSpeed;
  /** Deposit: credited to the wallet. Withdrawal: taken from the wallet. */
  amountCents: Cents;
  feeCents: Cents;
  /** Deposit: charged to the payment method (amount + fee). Withdrawal: equals amountCents. */
  totalCents: Cents;
  /** Deposit: equals amountCents. Withdrawal: paid out (amount - fee). */
  netCents: Cents;
  /** Must be passed back to `confirmDeposit` / `confirmWithdrawal`. */
  feeScheduleVersion: number;
  /** Human-readable expected arrival, from config. */
  expectedArrival: string;
}

// ---------------------------------------------------------------------------
// Deposits
// ---------------------------------------------------------------------------

export type DepositStatus =
  | 'draft'
  | 'blocked'
  | 'submitted'
  | 'authorized'
  | 'credited'
  | 'credited_held'
  | 'failed'
  | 'refunded'
  | 'returned'
  | 'disputed';

export interface Deposit {
  id: Id;
  userId: Id;
  rail: Rail;
  currency: 'USD';
  /** Credited to the wallet. */
  amountCents: Cents;
  /** Charged on top of the amount. */
  feeCents: Cents;
  feeScheduleVersion: number;
  status: DepositStatus;
  /** Set for `blocked` and `failed`: a stable reason code. */
  failureCode: string | null;
  processor: string | null;
  processorRef: string | null;
  /** Set once a refund was started: 'pending' | 'accepted' | 'unknown'. */
  refundStatus: 'pending' | 'accepted' | 'unknown' | null;
  createdAt: Date;
  submittedAt: Date | null;
  creditedAt: Date | null;
  clearedAt: Date | null;
  updatedAt: Date;
}

export interface StartDepositInput {
  userId: Id;
  amountCents: Cents;
  rail: Rail;
  /** Opaque processor token for the payment method. Never a card or account number. */
  methodRef: string;
  /** Client-generated; a retry with the same key returns the same draft. */
  idempotencyKey: string;
}

export interface StartDepositResult {
  deposit: Deposit;
  quote: FeeQuote;
}

export interface ConfirmDepositInput {
  depositId: Id;
  userId: Id;
  /** `quote.feeScheduleVersion` the player saw. */
  quoteVersion: number;
}

export interface ConfirmDepositResult {
  deposit: Deposit;
  /** True when the rapid-repeat threshold was reached: offer the player a time-out. */
  coolOffOffered: boolean;
}

// ---------------------------------------------------------------------------
// Withdrawals
// ---------------------------------------------------------------------------

export type WithdrawalStatus =
  | 'draft'
  | 'blocked'
  | 'requested'
  | 'in_review'
  | 'sent_to_processor'
  | 'paid'
  | 'failed_returned'
  | 'cancelled'
  | 'rejected';

export type ReviewReason = 'first_withdrawal' | 'integrity_hold' | 'method_mismatch' | 'velocity';

export interface Withdrawal {
  id: Id;
  userId: Id;
  speed: WithdrawalSpeed;
  currency: 'USD';
  /** Taken from the wallet. */
  amountCents: Cents;
  /** Deducted from the amount; charged only when the payout is confirmed. */
  feeCents: Cents;
  feeScheduleVersion: number;
  status: WithdrawalStatus;
  failureCode: string | null;
  reviewReasons: ReviewReason[];
  reviewDecision: 'approved' | 'rejected' | null;
  reviewedBy: Id | null;
  processor: string | null;
  processorRef: string | null;
  createdAt: Date;
  requestedAt: Date | null;
  sentAt: Date | null;
  confirmedAt: Date | null;
  failedAt: Date | null;
  updatedAt: Date;
}

export interface StartWithdrawalInput {
  userId: Id;
  amountCents: Cents;
  speed: WithdrawalSpeed;
  /** Opaque processor token for the destination. */
  methodRef: string;
  idempotencyKey: string;
}

export interface StartWithdrawalResult {
  withdrawal: Withdrawal;
  quote: FeeQuote;
}

export interface ConfirmWithdrawalInput {
  withdrawalId: Id;
  userId: Id;
  quoteVersion: number;
}

// ---------------------------------------------------------------------------
// Processor events (webhooks, after the adapter verified and parsed them)
// ---------------------------------------------------------------------------

export type ProcessorEventType =
  | 'deposit.authorized'
  | 'deposit.declined'
  | 'deposit.cleared'
  | 'deposit.returned'
  | 'deposit.chargeback_opened'
  | 'deposit.chargeback_won'
  | 'deposit.chargeback_lost'
  | 'payout.paid'
  | 'payout.failed'
  | 'payout.returned';

export interface ProcessorEvent {
  /** `PaymentAdapter.name` of the processor that sent it. */
  processor: string;
  /** The processor's own event id; the event is applied at most once per (processor, eventId). */
  eventId: string;
  type: ProcessorEventType;
  /**
   * Our deposit or withdrawal id (the idempotency key we sent the processor).
   * Give this or `processorRef`; if both are given `objectId` is used.
   */
  objectId?: Id;
  /** The processor's reference for the payment. */
  processorRef?: string;
  /** Optional processor reason code, stored as `failureCode`. Must not contain payment details. */
  code?: string;
}

export interface ProcessorEventResult {
  /** 'applied': state changed. 'noop': the reported state was already reached. 'duplicate': this eventId was seen before. */
  outcome: 'applied' | 'noop' | 'duplicate';
  objectType: 'deposit' | 'withdrawal';
  objectId: Id;
  /** Status after handling. */
  status: DepositStatus | WithdrawalStatus;
  /** True when the accounts area should open an account review (chargeback, or a return that left the wallet short). */
  accountReviewRecommended: boolean;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

export interface BuyInInput {
  userId: Id;
  tableId: Id;
  /** One per sit-down. Identifies the seat's escrow account. */
  seatSessionId: Id;
  amountCents: Cents;
  currency: Currency;
  /** Default `buy_in:<seatSessionId>`. */
  idempotencyKey?: string;
}

export interface TopUpInput {
  userId: Id;
  seatSessionId: Id;
  amountCents: Cents;
  /** Required. Use `top_up:<seatSessionId>:<sequence>`. */
  idempotencyKey: string;
}

export interface SeatFundingResult {
  transferId: Id;
  /** True when this call was a retry and nothing new was posted. */
  replayed: boolean;
  seatSessionId: Id;
  tableId: Id;
  currency: Currency;
  /** Escrow balance of the seat after the transfer. On a replay: the current balance. */
  seatEscrowCents: Cents;
}

export interface SeatDelta {
  seatSessionId: Id;
  /** Signed change to the seat's stack for this hand. */
  deltaCents: Cents;
}

export interface SettleHandInput {
  tableId: Id;
  handId: Id;
  /** Net result of the hand per seat. Must sum to exactly zero. Seats with no change may be omitted or sent as 0. */
  deltas: readonly SeatDelta[];
}

export interface SettleHandResult {
  transferId: Id;
  replayed: boolean;
  handId: Id;
  tableId: Id;
}

export interface CashOutInput {
  seatSessionId: Id;
  /** The player's final stack as the table knows it. Must equal the seat's escrow exactly. */
  amountCents: Cents;
}

export interface CashOutResult {
  /** Null when the final stack was 0 (nothing to move). */
  transferId: Id | null;
  replayed: boolean;
  seatSessionId: Id;
  userId: Id;
  amountCents: Cents;
}

export interface SeatEscrow {
  seatSessionId: Id;
  userId: Id;
  status: 'open' | 'closed';
  balanceCents: Cents;
  /** Buy-in plus top-ups so far. */
  boughtInCents: Cents;
  cashedOutCents: Cents | null;
}

export interface TableEscrow {
  tableId: Id;
  currency: Currency;
  /** Sum of the seat balances. */
  totalCents: Cents;
  seats: SeatEscrow[];
  lastSettledHandId: Id | null;
  handsSettled: number;
}

export interface OpenSeat {
  seatSessionId: Id;
  tableId: Id;
  currency: Currency;
  balanceCents: Cents;
}

// ---------------------------------------------------------------------------
// Play money
// ---------------------------------------------------------------------------

export interface GrantPlayMoneyInput {
  userId: Id;
  /** Default `config.playMoney.grantCents`. */
  amountCents?: Cents;
  idempotencyKey: string;
}

export interface GrantPlayMoneyResult {
  transferId: Id;
  replayed: boolean;
  amountCents: Cents;
  /** PLAY cash balance after the grant. */
  balanceCents: Cents;
  /** What is left of the cap in the current rolling 24 hours. */
  remainingTodayCents: Cents;
}

// ---------------------------------------------------------------------------
// Responsible play
// ---------------------------------------------------------------------------

/** Rolling windows: daily = 24 hours, weekly = 7 days, monthly = 30 days. */
export type LimitWindow = 'daily' | 'weekly' | 'monthly';
export const LIMIT_WINDOWS: readonly LimitWindow[] = ['daily', 'weekly', 'monthly'];

export type SelfExclusionPeriod = '24h' | '1w' | '1m' | '6m' | '1y' | 'permanent';
export type CoolOffDuration = '1h' | '4h' | '24h';

export interface DepositLimitView {
  window: LimitWindow;
  /** The limit in force, or null when none is set. */
  amountCents: Cents | null;
  /** Deposits (net of paid withdrawals when so configured) counted in the current window. */
  usedCents: Cents;
  /** null when no limit is set. */
  remainingCents: Cents | null;
  /** An increase or removal waiting out the cooling period. */
  pending: { newAmountCents: Cents | null; requestedAt: Date; effectiveAt: Date; confirmable: boolean } | null;
}

export interface ResponsiblePlayStatus {
  userId: Id;
  limits: Record<LimitWindow, DepositLimitView>;
  /** End of the active time-out, or null. */
  coolOffEndsAt: Date | null;
  selfExclusion: {
    active: boolean;
    permanent: boolean;
    /** Latest end among active timed exclusions; null when none or permanent. */
    endsAt: Date | null;
    /** The period is over but the player has not yet acknowledged; still blocked. */
    awaitingAcknowledgement: boolean;
  };
  /** True when deposits and buy-ins are blocked by a time-out or self-exclusion. */
  blocked: boolean;
}

export interface SetDepositLimitInput {
  userId: Id;
  window: LimitWindow;
  /** null asks to remove the limit (subject to the cooling period). */
  amountCents: Cents | null;
}

export interface SetDepositLimitResult {
  /** 'applied': in force now. 'pending': an increase or removal; confirm after `effectiveAt`. 'unchanged': nothing to do. */
  outcome: 'applied' | 'pending' | 'unchanged';
  effectiveAt: Date | null;
  limit: DepositLimitView;
}

export interface Restriction {
  id: Id;
  userId: Id;
  type: 'self_exclusion' | 'cool_off';
  origin: 'player' | 'operator' | 'system';
  startsAt: Date;
  /** null = permanent. */
  endsAt: Date | null;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export interface PlaceHoldInput {
  userId: Id;
  currency: Currency;
  /** A positive amount, or 'all' for the whole cash balance at the moment of the hold. */
  amountCents: Cents | 'all';
  /** Short machine code, for example 'integrity_review'. Default 'manual'. */
  reasonCode?: string;
  /** Shown in the audit log. Required. */
  reason: string;
  actor: Actor;
  idempotencyKey: string;
}

export interface Hold {
  id: Id;
  userId: Id;
  currency: Currency;
  amountCents: Cents;
  reasonCode: string;
  reason: string;
  status: 'active' | 'released' | 'forfeited';
  depositId: Id | null;
  createdAt: Date;
  closedAt: Date | null;
}

export type AdjustmentCounterAccount = 'adjustments' | 'promo_funding' | 'suspense';

export interface RequestAdjustmentInput {
  userId: Id;
  currency: Currency;
  /** Signed: positive credits the player's cash, negative debits it. */
  amountCents: Cents;
  /** Default 'adjustments'. 'promo_funding' posts a `promo_credit` (credits only). */
  counterAccount?: AdjustmentCounterAccount;
  reason: string;
  /** Must be an admin. */
  actor: Actor;
  idempotencyKey: string;
}

export interface Adjustment {
  id: Id;
  userId: Id;
  currency: Currency;
  amountCents: Cents;
  counterAccount: AdjustmentCounterAccount;
  reason: string;
  status: 'pending_approval' | 'posted' | 'rejected';
  requestedBy: Id;
  decidedBy: Id | null;
  transferId: Id | null;
  createdAt: Date;
  decidedAt: Date | null;
}

export interface AuditEntry {
  id: string;
  actorType: 'admin' | 'system' | 'user';
  actorId: Id | null;
  action: string;
  objectType: string;
  objectId: string;
  subjectUserId: Id | null;
  before: unknown;
  after: unknown;
  reason: string | null;
  createdAt: Date;
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export interface TableStacksReport {
  tableId: Id;
  /** Per-seat stacks as the table server holds them (preferred), ... */
  seats?: readonly { seatSessionId: Id; stackCents: Cents }[];
  /** ... or just the table total. If both are given, both are checked. */
  totalCents?: Cents;
}

export interface ReconcileInput {
  /** What the table server says the stacks are. */
  tables?: readonly TableStacksReport[];
  /**
   * True when `tables` lists every live table. Escrow found on any other
   * table is then reported as a discrepancy (funds at a table with no live process).
   */
  complete?: boolean;
}

export type Discrepancy =
  | { type: 'accounts_not_zero_sum'; currency: Currency; sumCents: Cents }
  | { type: 'entries_not_zero_sum'; currency: Currency; sumCents: Cents }
  | { type: 'unbalanced_transfer'; transferId: Id; sumCents: Cents }
  | { type: 'account_balance_mismatch'; accountId: Id; kind: AccountKind; balanceCents: Cents; entriesSumCents: Cents }
  | { type: 'negative_player_balance'; accountId: Id; kind: AccountKind; balanceCents: Cents }
  | { type: 'table_escrow_mismatch'; tableId: Id; escrowCents: Cents; reportedCents: Cents }
  | { type: 'seat_stack_mismatch'; tableId: Id; seatSessionId: Id; escrowCents: Cents; reportedCents: Cents }
  | { type: 'seat_not_in_escrow'; tableId: Id; seatSessionId: Id; reportedCents: Cents }
  | { type: 'seat_not_reported'; tableId: Id; seatSessionId: Id; escrowCents: Cents }
  | { type: 'unknown_table'; tableId: Id; reportedCents: Cents }
  | { type: 'unreported_table_with_funds'; tableId: Id; escrowCents: Cents }
  | { type: 'closed_seat_with_funds'; tableId: Id; seatSessionId: Id; escrowCents: Cents };

export interface ReconcileReport {
  /** True when there is no discrepancy of any kind. */
  ok: boolean;
  checkedAt: Date;
  /** Every currency's account balances sum to zero, every transfer balances, and every balance equals the sum of its entries. */
  ledgerBalanced: boolean;
  /** Sum of all account balances per currency. Must be 0. */
  sumByCurrency: Record<Currency, Cents>;
  /** One row per table that has escrow or was reported. */
  tables: {
    tableId: Id;
    currency: Currency | null;
    escrowCents: Cents;
    /** null when the caller did not report this table. */
    reportedCents: Cents | null;
    matches: boolean | null;
  }[];
  /** Every table whose escrow matched what the caller reported (true when nothing was reported). */
  tablesMatch: boolean;
  discrepancies: Discrepancy[];
}

export interface ReconcilePendingReport {
  /** Deposits and withdrawals whose outcome was learned and applied. */
  resolved: { objectType: 'deposit' | 'withdrawal'; objectId: Id; status: DepositStatus | WithdrawalStatus }[];
  /** Still awaiting the processor. */
  stillPending: { objectType: 'deposit' | 'withdrawal'; objectId: Id; status: DepositStatus | WithdrawalStatus }[];
  /** Needs a human: for example a refund whose outcome is unknown. */
  needsAttention: { objectType: 'deposit' | 'withdrawal'; objectId: Id; issue: string }[];
}

// ---------------------------------------------------------------------------
// Eligibility gate (identity, age, location, state rules): owned by other modules
// ---------------------------------------------------------------------------

export type GateAction = 'deposit' | 'withdraw' | 'buy_in';

export type GateDecision = { allowed: true } | { allowed: false; reasonCode: string };

/**
 * Answers "may this user do this with real money right now?". Implemented by
 * the accounts / identity / location modules. Consulted for USD only. If it
 * throws, the action is refused (fail closed).
 */
export interface EligibilityGate {
  check(input: { userId: Id; action: GateAction; amountCents: Cents }): Promise<GateDecision>;
}
