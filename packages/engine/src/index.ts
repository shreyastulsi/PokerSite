/**
 * @poker/engine: the pure hand engine. No I/O, no clocks, no randomness of its
 * own. See README.md for the API contract and how a table server drives it.
 */
export type * from './types';

export { EngineError, isEngineError } from './errors';
export type { EngineErrorCode } from './errors';

export {
  RANKS,
  SUITS,
  DECK_SIZE,
  createDeck,
  shuffleDeck,
  deckFromTop,
  assertValidDeck,
  isCard,
  cardIndex,
  cardFromIndex,
} from './cards';

export {
  HAND_CATEGORIES,
  evaluateFive,
  evaluateBest,
  evaluateHoldem,
  evaluateOmaha,
  evaluateHand,
  compareHands,
  handStrength,
} from './evaluate';
export type { HandValue } from './evaluate';

export { resolveConfig } from './config';
export { buildPots, splitByBoards, splitAmongWinners } from './pots';
export type { PotContribution, Share } from './pots';

export { startHand } from './start';
export { legalActions } from './betting';
export { applyAction, timeoutAction, awaiting, voidHand } from './actions';
export { viewFor, redactEvent, redactEvents } from './view';

export { nextButton, planNextHand, planBombPotHand, canStartHand } from './table';
export type { TableSeat, BlindPositions, NextHandInput, NextHandPlan, DealtInSeat, BombPotPlan } from './table';
