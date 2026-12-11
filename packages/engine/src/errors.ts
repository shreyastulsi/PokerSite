/** Machine-readable reason attached to every error the engine throws. */
export type EngineErrorCode =
  | 'invalid_config'
  | 'invalid_params'
  | 'invalid_deck'
  | 'invalid_card'
  | 'invalid_action'
  | 'unknown_seat'
  | 'wrong_phase'
  | 'not_your_turn'
  | 'illegal_action'
  | 'invalid_amount'
  | 'not_enough_players'
  | 'invariant';

/**
 * The only error type the engine throws on purpose.
 *
 * `invariant` means the engine found its own books out of balance. It should
 * never happen; if it does the server must void the hand (see `voidHand`).
 */
export class EngineError extends Error {
  readonly code: EngineErrorCode;

  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

export function isEngineError(value: unknown): value is EngineError {
  return value instanceof EngineError;
}
