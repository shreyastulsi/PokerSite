import type { Db } from '../db/types';
import type { PaymentAdapter } from './adapters';
import * as admin from './admin';
import * as cashier from './cashier';
import { systemClock, type Clock } from './clock';
import { resolveWalletConfig, type DeepPartial, type WalletConfig } from './config';
import { ValidationError } from './errors';
import * as holds from './holds';
import type { Ctx } from './internal';
import { Ledger } from './ledger';
import { reconcile } from './reconcile';
import * as responsiblePlay from './responsiblePlay';
import * as tables from './tables';
import type {
  Actor,
  Adjustment,
  AuditEntry,
  BuyInInput,
  CashOutInput,
  CashOutResult,
  ConfirmDepositInput,
  ConfirmDepositResult,
  ConfirmWithdrawalInput,
  CoolOffDuration,
  Currency,
  Deposit,
  DepositLimitView,
  EligibilityGate,
  FeeQuote,
  GrantPlayMoneyInput,
  GrantPlayMoneyResult,
  Hold,
  Id,
  LimitWindow,
  ListTransactionsInput,
  OpenSeat,
  PlaceHoldInput,
  ProcessorEvent,
  ProcessorEventResult,
  QuoteInput,
  ReconcileInput,
  ReconcilePendingReport,
  ReconcileReport,
  RequestAdjustmentInput,
  ResponsiblePlayStatus,
  Restriction,
  SeatFundingResult,
  SelfExclusionPeriod,
  SetDepositLimitInput,
  SetDepositLimitResult,
  SettleHandInput,
  SettleHandResult,
  StartDepositInput,
  StartDepositResult,
  StartWithdrawalInput,
  StartWithdrawalResult,
  TableEscrow,
  TopUpInput,
  TransactionPage,
  WalletBalance,
  Withdrawal,
} from './types';
import * as views from './views';

export interface WalletDeps {
  /** An opened, migrated database (`openDb` + `runMigrations`). */
  db: Db;
  /** Overrides merged onto `DEFAULT_WALLET_CONFIG`. Real money is off unless switched on here. */
  config?: DeepPartial<WalletConfig>;
  /** Payment processors in fail-over order. May be empty while real money is off. */
  adapters?: readonly PaymentAdapter[];
  /** Default: the system clock. Tests inject a `ManualClock`. */
  clock?: Clock;
  /**
   * Identity / age / location / state-eligibility checks for real money.
   * Required when `realMoneyEnabled` is true: the wallet will not move real
   * money without something answering "may this user do this?".
   */
  gate?: EligibilityGate;
}

/** The wallet's public API. See README.md for the contract of each method. */
export interface WalletService {
  readonly config: Readonly<WalletConfig>;

  // ---- viewing (never blocked) ----
  getBalance(userId: Id): Promise<WalletBalance>;
  listTransactions(input: ListTransactionsInput): Promise<TransactionPage>;
  getDeposit(depositId: Id): Promise<Deposit | null>;
  getWithdrawal(withdrawalId: Id): Promise<Withdrawal | null>;
  getStatusHistory(
    objectType: 'deposit' | 'withdrawal',
    objectId: Id,
  ): Promise<{ from: string | null; to: string; reason: string | null; at: Date }[]>;
  getResponsiblePlayStatus(userId: Id): Promise<ResponsiblePlayStatus>;
  getTableEscrow(tableId: Id): Promise<TableEscrow | null>;
  listOpenSeats(userId: Id): Promise<OpenSeat[]>;

  // ---- fees ----
  quote(input: QuoteInput): FeeQuote;

  // ---- play money ----
  grantPlayMoney(input: GrantPlayMoneyInput): Promise<GrantPlayMoneyResult>;

  // ---- deposits (real money) ----
  startDeposit(input: StartDepositInput): Promise<StartDepositResult>;
  confirmDeposit(input: ConfirmDepositInput): Promise<ConfirmDepositResult>;

  // ---- withdrawals (real money) ----
  startWithdrawal(input: StartWithdrawalInput): Promise<StartWithdrawalResult>;
  confirmWithdrawal(input: ConfirmWithdrawalInput): Promise<Withdrawal>;
  cancelWithdrawal(input: { withdrawalId: Id; userId: Id }): Promise<Withdrawal>;

  // ---- processors ----
  handleProcessorEvent(event: ProcessorEvent): Promise<ProcessorEventResult>;
  reconcilePending(): Promise<ReconcilePendingReport>;

  // ---- tables ----
  buyIn(input: BuyInInput): Promise<SeatFundingResult>;
  topUp(input: TopUpInput): Promise<SeatFundingResult>;
  settleHand(input: SettleHandInput): Promise<SettleHandResult>;
  cashOut(input: CashOutInput): Promise<CashOutResult>;

  // ---- responsible play ----
  setDepositLimit(input: SetDepositLimitInput): Promise<SetDepositLimitResult>;
  confirmDepositLimitIncrease(input: { userId: Id; window: LimitWindow }): Promise<DepositLimitView>;
  cancelDepositLimitIncrease(input: { userId: Id; window: LimitWindow }): Promise<DepositLimitView>;
  startCoolOff(input: { userId: Id; duration: CoolOffDuration; actor?: Actor; reason?: string }): Promise<Restriction>;
  selfExclude(input: { userId: Id; period: SelfExclusionPeriod; actor?: Actor; reason?: string }): Promise<Restriction>;
  acknowledgeExclusionEnd(input: { userId: Id }): Promise<ResponsiblePlayStatus>;

  // ---- admin (each writes an audit-log row) ----
  placeHold(input: PlaceHoldInput): Promise<Hold>;
  releaseHold(input: { holdId: Id; actor: Actor; reason: string }): Promise<Hold>;
  listHolds(userId: Id): Promise<Hold[]>;
  requestAdjustment(input: RequestAdjustmentInput): Promise<Adjustment>;
  approveAdjustment(input: { adjustmentId: Id; actor: Actor; reason: string }): Promise<Adjustment>;
  rejectAdjustment(input: { adjustmentId: Id; actor: Actor; reason: string }): Promise<Adjustment>;
  getAdjustment(adjustmentId: Id): Promise<Adjustment | null>;
  listWithdrawalsInReview(): Promise<Withdrawal[]>;
  approveWithdrawal(input: { withdrawalId: Id; actor: Actor; reason: string }): Promise<Withdrawal>;
  rejectWithdrawal(input: { withdrawalId: Id; actor: Actor; reason: string; holdFunds?: boolean }): Promise<Withdrawal>;
  refundDeposit(input: { depositId: Id; actor: Actor; reason: string }): Promise<Deposit>;
  setSuspended(input: { userId: Id; suspended: boolean; actor: Actor; reason: string }): Promise<{ userId: Id; suspended: boolean }>;
  setWalletFrozen(input: {
    userId: Id;
    currency: Currency;
    frozen: boolean;
    actor: Actor;
    reason: string;
  }): Promise<{ userId: Id; currency: Currency; frozen: boolean }>;
  setWithdrawalReviewRequired(input: {
    userId: Id;
    required: boolean;
    actor: Actor;
    reason: string;
  }): Promise<{ userId: Id; required: boolean }>;
  listAuditLog(filter?: { subjectUserId?: Id; objectType?: string; objectId?: string; limit?: number }): Promise<AuditEntry[]>;

  // ---- reconciliation ----
  reconcile(input?: ReconcileInput): Promise<ReconcileReport>;
}

/**
 * Build the wallet. Throws `ValidationError` when the configuration is unsafe:
 * real money enabled without an eligibility gate, with no adapter, with a mock
 * adapter (unless `allowMockAdapters`), or with two adapters sharing a name.
 */
export function createWalletService(deps: WalletDeps): WalletService {
  const config = resolveWalletConfig(deps.config);
  const adapters = [...(deps.adapters ?? [])];

  const names = new Set<string>();
  for (const adapter of adapters) {
    if (typeof adapter.name !== 'string' || adapter.name.length === 0) {
      throw new ValidationError('every payment adapter needs a non-empty name');
    }
    if (names.has(adapter.name)) throw new ValidationError(`two payment adapters are named "${adapter.name}"`);
    names.add(adapter.name);
  }
  if (config.realMoneyEnabled) {
    if (deps.gate === undefined) {
      throw new ValidationError('realMoneyEnabled needs an eligibility gate (identity, age and location checks)');
    }
    if (adapters.length === 0) throw new ValidationError('realMoneyEnabled needs at least one payment adapter');
    if (!config.allowMockAdapters) {
      const mock = adapters.find((a) => a.mode === 'mock');
      if (mock !== undefined) {
        throw new ValidationError(`payment adapter "${mock.name}" is a mock; it cannot run with real money enabled`);
      }
    }
  }

  const ctx: Ctx = {
    db: deps.db,
    config,
    clock: deps.clock ?? systemClock,
    adapters,
    gate: deps.gate ?? null,
    ledger: new Ledger(),
  };

  return {
    config,

    getBalance: (userId) => views.getBalance(ctx, userId),
    listTransactions: (input) => views.listTransactions(ctx, input),
    getDeposit: (depositId) => cashier.getDeposit(ctx, depositId),
    getWithdrawal: (withdrawalId) => cashier.getWithdrawal(ctx, withdrawalId),
    getStatusHistory: (objectType, objectId) => cashier.getStatusHistory(ctx, objectType, objectId),
    getResponsiblePlayStatus: (userId) => responsiblePlay.getResponsiblePlayStatus(ctx, userId),
    getTableEscrow: (tableId) => tables.getTableEscrow(ctx, tableId),
    listOpenSeats: (userId) => tables.listOpenSeats(ctx, userId),

    quote: (input) => cashier.quote(ctx, input),

    grantPlayMoney: (input) => tables.grantPlayMoney(ctx, input),

    startDeposit: (input) => cashier.startDeposit(ctx, input),
    confirmDeposit: (input) => cashier.confirmDeposit(ctx, input),

    startWithdrawal: (input) => cashier.startWithdrawal(ctx, input),
    confirmWithdrawal: (input) => cashier.confirmWithdrawal(ctx, input),
    cancelWithdrawal: (input) => cashier.cancelWithdrawal(ctx, input),

    handleProcessorEvent: (event) => cashier.handleProcessorEvent(ctx, event),
    reconcilePending: () => cashier.reconcilePending(ctx),

    buyIn: (input) => tables.buyIn(ctx, input),
    topUp: (input) => tables.topUp(ctx, input),
    settleHand: (input) => tables.settleHand(ctx, input),
    cashOut: (input) => tables.cashOut(ctx, input),

    setDepositLimit: (input) => responsiblePlay.setDepositLimit(ctx, input),
    confirmDepositLimitIncrease: (input) => responsiblePlay.confirmDepositLimitIncrease(ctx, input),
    cancelDepositLimitIncrease: (input) => responsiblePlay.cancelDepositLimitIncrease(ctx, input),
    startCoolOff: (input) => responsiblePlay.startCoolOff(ctx, input),
    selfExclude: (input) => responsiblePlay.selfExclude(ctx, input),
    acknowledgeExclusionEnd: (input) => responsiblePlay.acknowledgeExclusionEnd(ctx, input),

    placeHold: (input) => holds.placeHold(ctx, input),
    releaseHold: (input) => holds.releaseHold(ctx, input),
    listHolds: (userId) => holds.listHolds(ctx, userId),
    requestAdjustment: (input) => admin.requestAdjustment(ctx, input),
    approveAdjustment: (input) => admin.approveAdjustment(ctx, input),
    rejectAdjustment: (input) => admin.rejectAdjustment(ctx, input),
    getAdjustment: (adjustmentId) => admin.getAdjustment(ctx, adjustmentId),
    listWithdrawalsInReview: () => cashier.listWithdrawalsInReview(ctx),
    approveWithdrawal: (input) => cashier.adminApproveWithdrawal(ctx, input),
    rejectWithdrawal: (input) => cashier.adminRejectWithdrawal(ctx, input),
    refundDeposit: (input) => cashier.adminRefundDeposit(ctx, input),
    setSuspended: (input) => admin.setSuspended(ctx, input),
    setWalletFrozen: (input) => admin.setWalletFrozen(ctx, input),
    setWithdrawalReviewRequired: (input) => admin.setWithdrawalReviewRequired(ctx, input),
    listAuditLog: (filter) => admin.listAuditLog(ctx, filter),

    reconcile: (input) => reconcile(ctx, input),
  };
}

/**
 * An eligibility gate that allows everything. For tests and sandboxes only:
 * never pass it to a service that moves real money.
 */
export const ALLOW_ALL_GATE_FOR_TESTS: EligibilityGate = {
  check: async () => ({ allowed: true }),
};
