import { clockwiseAfter } from './seats';
import { findSeat, isBettingPhase, potTotal } from './state';
import type { BetRange, Cents, HandState, LegalActions, SeatNo, SeatState } from './types';

/** The most any other live player has in, or could still put in, on this round. */
function maxOtherCommitment(state: HandState, actor: SeatState): Cents {
  let max = 0;
  for (const other of state.seats) {
    if (other.seat !== actor.seat && !other.folded) max = Math.max(max, other.streetBet + other.stack);
  }
  return max;
}

/**
 * Chips `actor` must add to call. It is capped by the actor's stack, and by
 * what the opponents can actually match: when the only opponents are all-in
 * for less than the nominal bet (a short big blind, say) the actor is asked
 * for the smaller amount instead of calling and getting chips back.
 */
export function callAmount(state: HandState, actor: SeatState): Cents {
  const callTo = Math.min(state.currentBet, maxOtherCommitment(state, actor));
  return Math.max(0, Math.min(callTo - actor.streetBet, actor.stack));
}

function someoneElseCanBet(state: HandState, actor: SeatState): boolean {
  return state.seats.some((other) => other.seat !== actor.seat && !other.folded && other.stack > 0);
}

/** True while the betting round cannot end without this seat acting. */
export function needsToAct(state: HandState, seat: SeatState): boolean {
  if (seat.folded || seat.stack === 0) return false;
  if (callAmount(state, seat) > 0) return true;
  return seat.actedAtBet === null && someoneElseCanBet(state, seat);
}

/** The next seat clockwise after `after` that still has to act, or null when the round is over. */
export function nextToAct(state: HandState, after: SeatNo): SeatNo | null {
  const order = clockwiseAfter(state.seats.map((seat) => seat.seat), after);
  for (const seatNo of order) {
    if (needsToAct(state, findSeat(state, seatNo))) return seatNo;
  }
  return null;
}

/**
 * Whether betting is open to this seat (spec 5.2 rules 1 to 3). A seat that
 * has not acted on this round may always raise. A seat that has acted may
 * raise again only if the bet has since gone up by at least one full raise,
 * whether through one raise or several short all-ins added together.
 */
function bettingIsOpenTo(state: HandState, seat: SeatState): boolean {
  return seat.actedAtBet === null || state.currentBet - seat.actedAtBet >= state.lastFullRaise;
}

export function legalActionsFor(state: HandState, actor: SeatState): LegalActions {
  const call = callAmount(state, actor);
  const pot = potTotal(state);
  const allInTo = actor.streetBet + actor.stack;
  const potLimit = state.rules.game === 'PLO4';
  const mayRaise = bettingIsOpenTo(state, actor) && someoneElseCanBet(state, actor) && allInTo > state.currentBet;

  let bet: BetRange | null = null;
  let raise: BetRange | null = null;
  if (mayRaise && state.currentBet === 0) {
    // Opening bet: at least one big blind, or the whole stack if smaller (5.1 rules 1 and 4).
    const min = Math.min(state.rules.bigBlind, allInTo);
    const limit = potLimit ? Math.max(pot, min) : allInTo;
    bet = { min, max: Math.min(limit, allInTo) };
  } else if (mayRaise) {
    // Raise: currentBet + last full raise, or all-in for less (5.1 rules 3 and 4).
    const min = Math.min(state.currentBet + state.lastFullRaise, allInTo);
    // Pot limit (5.8): call first, then raise by the size of the pot.
    const potLimitTo = state.currentBet + pot + (state.currentBet - actor.streetBet);
    const limit = potLimit ? Math.max(potLimitTo, min) : allInTo;
    raise = { min, max: Math.min(limit, allInTo) };
  }

  let allIn: LegalActions['allIn'] = null;
  if (call > 0 && call === actor.stack) {
    allIn = { as: 'call', amount: actor.stack, to: allInTo };
  } else if (bet !== null && bet.max === allInTo) {
    allIn = { as: 'bet', amount: actor.stack, to: allInTo };
  } else if (raise !== null && raise.max === allInTo) {
    allIn = { as: 'raise', amount: actor.stack, to: allInTo };
  }

  return {
    seat: actor.seat,
    fold: true,
    check: call === 0,
    call: call > 0 ? call : null,
    callIsAllIn: call > 0 && call === actor.stack,
    bet,
    raise,
    allIn,
    pot,
    currentBet: state.currentBet,
    streetBet: actor.streetBet,
  };
}

/**
 * What the seat to act may do, with amounts. Null when nobody is to act (the
 * hand is at the run-it-twice prompt, complete or voided).
 */
export function legalActions(state: HandState): LegalActions | null {
  if (!isBettingPhase(state) || state.toAct === null) return null;
  return legalActionsFor(state, findSeat(state, state.toAct));
}
