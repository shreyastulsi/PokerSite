import type { GameType, LegalActions, PlayerAction } from '@poker/protocol';

/**
 * How a robot leans. None of them looks at its cards: the point is to wander
 * through as many situations as possible, not to play well.
 *  - caller: mostly checks and calls, so hands reach showdown.
 *  - mixed:  folds, calls and raises in ordinary proportions.
 *  - shover: raises a lot and often puts everything in, so there are all-ins, side pots and busts.
 */
export type Style = 'caller' | 'mixed' | 'shover';

/** Returns a number in [0, 1). */
export type Rng = () => number;

interface Weights { fold: number; passive: number; raise: number; shove: number }

const WHEN_FREE: Record<Style, Weights> = {
  caller: { fold: 0, passive: 0.85, raise: 0.15, shove: 0 },
  mixed: { fold: 0, passive: 0.6, raise: 0.37, shove: 0.03 },
  shover: { fold: 0, passive: 0.3, raise: 0.4, shove: 0.3 },
};
const WHEN_FACING_A_BET: Record<Style, Weights> = {
  caller: { fold: 0.12, passive: 0.8, raise: 0.08, shove: 0 },
  mixed: { fold: 0.3, passive: 0.45, raise: 0.22, shove: 0.03 },
  shover: { fold: 0.15, passive: 0.35, raise: 0.2, shove: 0.3 },
};

const whole = (rng: Rng, lo: number, hi: number): number => lo + Math.floor(rng() * (hi - lo + 1));

/** Pick a move from the ones the server says are legal. Every move returned here must be accepted by the server. */
export function chooseAction(legal: LegalActions, style: Style, game: GameType, rng: Rng): PlayerAction {
  const weights = { ...(legal.canCheck ? WHEN_FREE : WHEN_FACING_A_BET)[style] };
  if (!legal.canRaise) { weights.passive += weights.raise + weights.shove; weights.raise = 0; weights.shove = 0; }
  if (!legal.canFold) { weights.passive += weights.fold; weights.fold = 0; }

  const passive: PlayerAction = legal.canCheck ? { type: 'check' } : legal.canCall ? { type: 'call' } : { type: 'fold' };
  const total = weights.fold + weights.passive + weights.raise + weights.shove;
  let roll = rng() * total;
  if ((roll -= weights.fold) < 0) return { type: 'fold' };
  if ((roll -= weights.passive) < 0) return passive;

  const raiseType = legal.isBet ? 'bet' : 'raise';
  if ((roll -= weights.raise) < 0) {
    // Anywhere from the minimum up to about a pot-sized raise, in whole cents.
    const top = Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, legal.minRaiseTo + legal.potAfterCall));
    return { type: raiseType, amount: whole(rng, legal.minRaiseTo, top) };
  }
  // Everything the rules allow. In No-Limit that is the whole stack, sent half the time as the
  // dedicated all-in move; in Pot-Limit the largest raise is the size of the pot.
  if (game === 'NLH' && rng() < 0.5) return { type: 'allIn' };
  return { type: raiseType, amount: legal.maxRaiseTo };
}
