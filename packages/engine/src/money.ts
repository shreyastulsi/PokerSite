import { EngineError, type EngineErrorCode } from './errors';
import type { Cents } from './types';

/** True for a non-negative safe integer, the only shape money may take. */
export function isCents(value: unknown): value is Cents {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function assertCents(value: unknown, label: string, code: EngineErrorCode = 'invalid_params'): Cents {
  if (!isCents(value)) {
    throw new EngineError(code, `${label} must be a non-negative whole number of cents`);
  }
  return value;
}

export function assertPositiveCents(value: unknown, label: string, code: EngineErrorCode = 'invalid_params'): Cents {
  const cents = assertCents(value, label, code);
  if (cents === 0) throw new EngineError(code, `${label} must be greater than zero`);
  return cents;
}

/** Array access that fails loudly instead of returning undefined. */
export function must<T>(value: T | undefined | null, what: string): T {
  if (value === undefined || value === null) {
    throw new EngineError('invariant', `missing ${what}`);
  }
  return value;
}
