/**
 * Typed wallet errors. Every error thrown on purpose by the wallet extends
 * `WalletError` and carries a stable machine-readable `code`. `details` holds
 * numbers and identifiers only: never payment tokens or personal data.
 */

export type WalletErrorCode =
  | 'insufficient_funds'
  | 'limit_exceeded'
  | 'excluded'
  | 'suspended'
  | 'wallet_frozen'
  | 'duplicate'
  | 'invalid_state'
  | 'validation'
  | 'not_found'
  | 'forbidden'
  | 'real_money_disabled'
  | 'not_eligible'
  | 'escrow_mismatch';

export type ErrorDetails = Readonly<Record<string, string | number | boolean | null | readonly string[]>>;

export class WalletError extends Error {
  readonly code: WalletErrorCode;
  readonly details: ErrorDetails;

  constructor(code: WalletErrorCode, message: string, details: ErrorDetails = {}) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.details = details;
  }
}

/** A player-facing account does not hold enough to cover the debit. */
export class InsufficientFundsError extends WalletError {
  constructor(message = 'insufficient funds', details: ErrorDetails = {}) {
    super('insufficient_funds', message, details);
  }
}

/** A deposit limit, the play-money daily cap, or a platform amount cap would be exceeded. */
export class LimitExceededError extends WalletError {
  constructor(message = 'limit exceeded', details: ErrorDetails = {}) {
    super('limit_exceeded', message, details);
  }
}

/** A self-exclusion or time-out is in force. */
export class ExcludedError extends WalletError {
  constructor(message = 'a self-exclusion or time-out is in force', details: ErrorDetails = {}) {
    super('excluded', message, details);
  }
}

/** The account is suspended: only viewing is allowed. */
export class SuspendedError extends WalletError {
  constructor(message = 'account is suspended', details: ErrorDetails = {}) {
    super('suspended', message, details);
  }
}

/** The player's cash account is frozen: money cannot leave it. */
export class WalletFrozenError extends WalletError {
  constructor(message = 'wallet is frozen', details: ErrorDetails = {}) {
    super('wallet_frozen', message, details);
  }
}

/** An idempotency key was reused for a different request. (A true retry is NOT an error: it returns the original result.) */
export class DuplicateError extends WalletError {
  constructor(message = 'idempotency key was already used for a different request', details: ErrorDetails = {}) {
    super('duplicate', message, details);
  }
}

/** The object is not in a state that allows the requested transition. */
export class InvalidStateError extends WalletError {
  constructor(message = 'invalid state for this operation', details: ErrorDetails = {}) {
    super('invalid_state', message, details);
  }
}

/** Malformed input: bad id, non-integer or non-positive amount, deltas that do not sum to zero, and so on. */
export class ValidationError extends WalletError {
  constructor(message: string, details: ErrorDetails = {}) {
    super('validation', message, details);
  }
}

export class NotFoundError extends WalletError {
  constructor(message = 'not found', details: ErrorDetails = {}) {
    super('not_found', message, details);
  }
}

/** The actor may not perform this action (wrong actor type, or approving their own request). */
export class ForbiddenError extends WalletError {
  constructor(message = 'not allowed for this actor', details: ErrorDetails = {}) {
    super('forbidden', message, details);
  }
}

/** A real-money operation was attempted while `realMoneyEnabled` is false. */
export class RealMoneyDisabledError extends WalletError {
  constructor(message = 'real money is not enabled', details: ErrorDetails = {}) {
    super('real_money_disabled', message, details);
  }
}

/** The injected eligibility gate (identity, location, age) refused the action. */
export class NotEligibleError extends WalletError {
  constructor(message = 'not eligible for this action', details: ErrorDetails = {}) {
    super('not_eligible', message, details);
  }
}

/** The stack the table reported differs from the escrow the ledger holds. Nothing was paid. */
export class EscrowMismatchError extends WalletError {
  constructor(message = 'reported stack does not match escrow', details: ErrorDetails = {}) {
    super('escrow_mismatch', message, details);
  }
}

export function isWalletError(err: unknown): err is WalletError {
  return err instanceof WalletError;
}
