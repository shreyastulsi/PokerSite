import type { Cents, LegalActions, PlayerAction, Street } from '@poker/protocol';
import type { Rng } from './brain';

/**
 * How long a person would take over a move.
 *
 * These are estimates of ordinary online play, not measurements: junk is
 * thrown away quickly, a check or a small call takes a few seconds, sizing a
 * bet takes a little longer, and a big decision gets a real think. Most moves
 * sit near the short end of their range, and now and then somebody takes
 * their time for no reason the table can see.
 */
export type Decision = 'foldEarly' | 'fold' | 'check' | 'call' | 'raise' | 'big';

/** Shortest and longest time for each kind of decision, in milliseconds. */
export const PACE_MS: Record<Decision, [number, number]> = {
  foldEarly: [1000, 3000],
  fold: [2000, 5000],
  check: [1500, 4000],
  call: [2000, 6000],
  raise: [3000, 8000],
  big: [6000, 15000],
};
/** One move in this many is a long think whatever the decision. */
export const LONG_THINK_ONE_IN = 20;
export const LONG_THINK_MS: [number, number] = [12000, 18000];
/** A move is always sent at least this long before the clock runs out. */
export const CLOCK_MARGIN_MS = 3000;
/** Answering "run it twice?" is a quick yes or no. */
export const RUN_IT_TWICE_MS: [number, number] = [1500, 4000];

export interface Moment {
  /** The move the robot has settled on. */
  action: PlayerAction;
  /** What it was offered. */
  legal: LegalActions;
  street: Street;
  bigBlind: Cents;
  /** The table's action clock. */
  clockMs: number;
}

/**
 * A big decision: putting everything in, or facing a bet that is large both
 * against the pot and against the blinds (so calling the big blind before the
 * flop does not count). Giving up is never one: people who fold to a big bet
 * mostly do it without a long think.
 */
function isBig({ action, legal, bigBlind }: Moment): boolean {
  if (action.type === 'fold') return false;
  if (action.type === 'allIn') return true;
  if ((action.type === 'bet' || action.type === 'raise') && (action.amount ?? 0) >= legal.maxRaiseTo && legal.maxRaiseTo > legal.minRaiseTo) return true;
  // The pot before calling already holds the bet itself, so 0.4 of it is a bet of two thirds of the pot.
  const potBefore = legal.potAfterCall - legal.callAmount;
  return legal.callAmount >= 5 * bigBlind && legal.callAmount >= 0.4 * potBefore;
}

export function decisionOf(moment: Moment): Decision {
  if (isBig(moment)) return 'big';
  switch (moment.action.type) {
    // Throwing a hand away before the flop is quick unless there has been a raise to think about.
    case 'fold': return moment.street === 'preflop' && moment.legal.callAmount <= 4 * moment.bigBlind ? 'foldEarly' : 'fold';
    case 'check': return 'check';
    case 'call': return 'call';
    default: return 'raise';
  }
}

/** A time inside the range, leaning towards the short end as people do. */
const within = ([lo, hi]: [number, number], rng: Rng): number => lo + (hi - lo) * rng() ** 1.7;

/** Milliseconds to wait before sending the move. Never runs the clock out. */
export function humanThinkMs(moment: Moment, rng: Rng): number {
  const long = rng() < 1 / LONG_THINK_ONE_IN;
  const wanted = within(long ? LONG_THINK_MS : PACE_MS[decisionOf(moment)], rng);
  const latest = Math.max(500, moment.clockMs - CLOCK_MARGIN_MS);
  return Math.round(Math.min(wanted, latest));
}

export function runItTwiceMs(rng: Rng): number {
  return Math.round(within(RUN_IT_TWICE_MS, rng));
}
