import { EngineError } from './errors';
import { buildPots } from './pots';
import type { Cents, HandEvent, HandState, PotInfo, SeatNo, SeatState } from './types';

/**
 * Internal helpers shared by the reducer modules. Functions that take a
 * "draft" change it in place; drafts are always private copies made by
 * `cloneState`, never a state object the caller handed in.
 */

/** Copies everything that a step may change. Rules, deck and past events are never mutated, so they are shared. */
export function cloneState(state: HandState): HandState {
  return {
    ...state,
    seats: state.seats.map((seat) => ({ ...seat, holeCards: [...seat.holeCards] })),
    boards: state.boards.map((board) => [...board]),
    rit: state.rit === null ? null : { asked: [...state.rit.asked], answers: state.rit.answers.map((a) => ({ ...a })) },
    events: [...state.events],
  };
}

export function findSeat(state: HandState, seat: SeatNo): SeatState {
  const found = state.seats.find((s) => s.seat === seat);
  if (!found) throw new EngineError('unknown_seat', `seat ${String(seat)} is not in this hand`);
  return found;
}

export function emit(draft: HandState, event: HandEvent): void {
  draft.events.push(event);
}

/** Seats that have not folded. */
export function liveSeats(state: HandState): SeatState[] {
  return state.seats.filter((seat) => !seat.folded);
}

/** Live seats with chips behind. */
export function seatsAbleToBet(state: HandState): SeatState[] {
  return state.seats.filter((seat) => !seat.folded && seat.stack > 0);
}

export function isAllIn(seat: SeatState): boolean {
  return !seat.folded && seat.stack === 0;
}

export function deadMoney(state: HandState): Cents {
  return state.seats.reduce((sum, seat) => sum + seat.dead, 0);
}

/** Every cent in the middle, including bets made on the current round. */
export function potTotal(state: HandState): Cents {
  return state.seats.reduce((sum, seat) => sum + seat.contributed + seat.dead, 0);
}

/** Pots from everything in the middle, current-round bets included. */
export function allPots(state: HandState): PotInfo[] {
  return buildPots(
    state.seats.map((seat) => ({ seat: seat.seat, contributed: seat.contributed, folded: seat.folded })),
    deadMoney(state),
  );
}

/** Pots from finished betting rounds only (what sits in the middle while a round is in progress). */
export function collectedPots(state: HandState): PotInfo[] {
  return buildPots(
    state.seats.map((seat) => ({
      seat: seat.seat,
      contributed: seat.contributed - seat.streetBet,
      folded: seat.folded,
    })),
    deadMoney(state),
  );
}

export function isBettingPhase(state: HandState): boolean {
  return state.phase === 'preflop' || state.phase === 'flop' || state.phase === 'turn' || state.phase === 'river';
}
