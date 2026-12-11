import { EngineError } from './errors';
import { clockwiseAfter } from './seats';
import type { Cents, PotInfo, SeatNo } from './types';

export interface PotContribution {
  seat: SeatNo;
  /** Live chips this seat has in the middle (antes, blinds and bets), after any uncalled bet was returned. */
  contributed: Cents;
  folded: boolean;
}

/**
 * Builds the main pot and side pots from contribution levels (spec 5.2).
 *
 * One pot per distinct contribution level among the players still in. Chips
 * from folded players stay in the pots they reached. `deadMoney` (dead small
 * blinds, a big-blind ante) goes into the main pot. The amounts always add up
 * to every contribution plus the dead money.
 */
export function buildPots(contributions: readonly PotContribution[], deadMoney: Cents): PotInfo[] {
  const live = contributions.filter((c) => !c.folded);
  const levels = [...new Set(live.map((c) => c.contributed).filter((amount) => amount > 0))].sort((a, b) => a - b);
  const pots: PotInfo[] = [];
  let previous = 0;
  levels.forEach((level, i) => {
    // The top level also sweeps up anything a folded player put in above it.
    const cap = i === levels.length - 1 ? Number.MAX_SAFE_INTEGER : level;
    let amount = 0;
    for (const c of contributions) {
      amount += Math.min(c.contributed, cap) - Math.min(c.contributed, previous);
    }
    const eligible = live
      .filter((c) => c.contributed >= level)
      .map((c) => c.seat)
      .sort((a, b) => a - b);
    pots.push({ index: pots.length, amount, eligible });
    previous = level;
  });

  if (pots.length === 0) {
    const stray = contributions.reduce((sum, c) => sum + c.contributed, 0) + deadMoney;
    if (stray === 0) return [];
    // Nobody still in has live chips in the middle (only possible mid-hand, before they act).
    return [{ index: 0, amount: stray, eligible: live.map((c) => c.seat).sort((a, b) => a - b) }];
  }
  const main = pots[0] as PotInfo;
  main.amount += deadMoney;
  return pots;
}

/**
 * Splits one pot between its boards (spec 5.3 rule 2). With two boards the pot
 * is halved and an odd cent goes to the first board.
 */
export function splitByBoards(amount: Cents, boards: number): Cents[] {
  if (boards === 1) return [amount];
  if (boards === 2) {
    const second = Math.floor(amount / 2);
    return [amount - second, second];
  }
  throw new EngineError('invariant', `unsupported number of boards: ${boards}`);
}

export interface Share {
  seat: SeatNo;
  amount: Cents;
  oddCents: Cents;
}

/**
 * Divides `amount` among `winners` (spec 5.3 rule 1). Each gets
 * `floor(amount / n)`; the leftover cents go one each to the winners in
 * clockwise order starting with the first winner to the left of the button.
 */
export function splitAmongWinners(amount: Cents, winners: readonly SeatNo[], button: SeatNo): Share[] {
  if (winners.length === 0) throw new EngineError('invariant', 'a pot has no winner');
  const order = clockwiseAfter(winners, button);
  const base = Math.floor(amount / order.length);
  const leftover = amount - base * order.length;
  return order.map((seat, i) => {
    const oddCents = i < leftover ? 1 : 0;
    return { seat, amount: base + oddCents, oddCents };
  });
}
