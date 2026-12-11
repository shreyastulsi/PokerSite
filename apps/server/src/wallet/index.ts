export { createWalletService, ALLOW_ALL_GATE_FOR_TESTS } from './service';
export type { WalletDeps, WalletService } from './service';

export { DEFAULT_WALLET_CONFIG, resolveWalletConfig, computeFee } from './config';
export type { WalletConfig, FeeRule, FeeSchedule, DeepPartial } from './config';

export { systemClock, ManualClock } from './clock';
export type { Clock } from './clock';

export { MockPaymentAdapter } from './adapters';
export type {
  PaymentAdapter,
  PaymentAdapterMode,
  DepositRequest,
  DepositOutcome,
  PayoutRequest,
  PayoutOutcome,
  RefundRequest,
  RefundOutcome,
  LookupRequest,
  LookupOutcome,
  MockPaymentAdapterOptions,
  MockDepositBehaviour,
  MockPayoutBehaviour,
  MockRefundBehaviour,
  MockCall,
} from './adapters';

export {
  WalletError,
  InsufficientFundsError,
  LimitExceededError,
  ExcludedError,
  SuspendedError,
  WalletFrozenError,
  DuplicateError,
  InvalidStateError,
  ValidationError,
  NotFoundError,
  ForbiddenError,
  RealMoneyDisabledError,
  NotEligibleError,
  EscrowMismatchError,
  isWalletError,
} from './errors';
export type { WalletErrorCode, ErrorDetails } from './errors';

export { CURRENCIES, RAILS, WITHDRAWAL_SPEEDS, LIMIT_WINDOWS, SYSTEM_ACTOR } from './types';
export type * from './types';
