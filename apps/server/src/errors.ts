import type { ErrorCode } from '@poker/protocol';

const HTTP_STATUS: Record<ErrorCode, number> = {
  unauthenticated: 401, forbidden: 403, notFound: 404, invalid: 400, conflict: 409,
  insufficientFunds: 402, limitExceeded: 403, excluded: 403, suspended: 403,
  notEligible: 403, identityRequired: 403, tableFull: 409, seatTaken: 409, tableLimit: 409,
  notYourTurn: 409, illegalAction: 400, rateLimited: 429, internal: 500,
};

/** An error that is safe to show to the user. Anything else is reported as "internal". */
export class AppError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string) {
    super(message);
    this.code = code;
    this.name = 'AppError';
  }
  get httpStatus(): number { return HTTP_STATUS[this.code]; }
}

export function invalid(message: string): AppError { return new AppError('invalid', message); }
export function notFound(what: string): AppError { return new AppError('notFound', `${what} not found.`); }
export function forbidden(message: string): AppError { return new AppError('forbidden', message); }
