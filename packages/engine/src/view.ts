import { legalActionsFor } from './betting';
import { EngineError } from './errors';
import { boardHands } from './showdown';
import { collectedPots, isAllIn, isBettingPhase, potTotal } from './state';
import type { HandEvent, HandState, HandView, SeatState, Viewer } from './types';

function assertViewer(viewer: Viewer): void {
  if (viewer !== 'spectator' && !(Number.isInteger(viewer) && viewer >= 0)) {
    throw new EngineError('invalid_params', "viewer must be a seat number or 'spectator'");
  }
}

function youView(state: HandState, me: SeatState): NonNullable<HandView['you']> {
  let ritChoice: 'pending' | 'once' | 'twice' | null = null;
  if (state.phase === 'rit_prompt' && state.rit !== null && state.rit.asked.includes(me.seat)) {
    const answer = state.rit.answers.find((candidate) => candidate.seat === me.seat);
    ritChoice = answer === undefined ? 'pending' : answer.twice ? 'twice' : 'once';
  }
  return {
    seat: me.seat,
    holeCards: [...me.holeCards],
    legalActions: isBettingPhase(state) && state.toAct === me.seat ? legalActionsFor(state, me) : null,
    // Computed from this seat's own cards and the visible board only (spec 6.12 row 6).
    handStrength: me.folded || me.mucked ? null : boardHands(state, me).map((hand) => hand.description),
    ritChoice,
  };
}

/**
 * What one viewer is allowed to see: "only what a human in that seat could
 * see" (spec 6.12). It never contains another player's hole cards unless they
 * were legitimately shown, never the deck or any undealt card, and never
 * another player's run-it-twice answer or private preferences. A spectator, or
 * a seat that was not dealt in, gets the public view with `you: null`.
 */
export function viewFor(state: HandState, viewer: Viewer): HandView {
  assertViewer(viewer);
  const me = viewer === 'spectator' ? undefined : state.seats.find((seat) => seat.seat === viewer);
  return {
    handId: state.handId,
    viewer,
    game: state.rules.game,
    isBombPot: state.isBombPot,
    seq: state.seq,
    phase: state.phase,
    street: state.street,
    button: state.button,
    smallBlindSeat: state.smallBlindSeat,
    bigBlindSeat: state.bigBlindSeat,
    straddleSeat: state.straddleSeat,
    boards: state.boards.map((board) => [...board]),
    pots: state.result !== null ? state.result.pots : state.phase === 'voided' ? [] : collectedPots(state),
    potTotal: state.phase === 'complete' || state.phase === 'voided' ? 0 : potTotal(state),
    currentBet: state.currentBet,
    toAct: isBettingPhase(state) ? state.toAct : null,
    seats: state.seats.map((seat) => ({
      seat: seat.seat,
      stack: seat.stack,
      streetBet: seat.streetBet,
      folded: seat.folded,
      allIn: isAllIn(seat) && state.phase !== 'complete' && state.phase !== 'voided',
      hasCards: !seat.folded && !seat.mucked,
      shownCards: seat.shown ? [...seat.holeCards] : null,
    })),
    ritPrompt: state.phase === 'rit_prompt' && state.rit !== null ? { seats: [...state.rit.asked] } : null,
    runs: state.runs,
    you: me === undefined ? null : youView(state, me),
    result: state.result,
  };
}

/**
 * One event as `viewer` may see it, or null if the viewer may not see it at
 * all. Hole cards and mucked cards are blanked for everyone but their owner; a
 * run-it-twice answer goes only to the seat that gave it.
 */
export function redactEvent(event: HandEvent, viewer: Viewer): HandEvent | null {
  switch (event.type) {
    case 'hole_cards':
    case 'muck':
      return event.seat === viewer ? event : { ...event, cards: null };
    case 'rit_choice':
      return event.seat === viewer ? event : null;
    default:
      return event;
  }
}

/** The events `viewer` may see, in order. Use it for live messages and for the player's hand history. */
export function redactEvents(events: readonly HandEvent[], viewer: Viewer): HandEvent[] {
  assertViewer(viewer);
  const visible: HandEvent[] = [];
  for (const event of events) {
    const redacted = redactEvent(event, viewer);
    if (redacted !== null) visible.push(redacted);
  }
  return visible;
}
