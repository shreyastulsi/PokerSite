import { EngineError } from './errors';
import { evaluateHand } from './evaluate';
import { splitAmongWinners, splitByBoards } from './pots';
import { clockwiseAfter } from './seats';
import { allPots, emit, findSeat, liveSeats, potTotal } from './state';
import type { Award, BoardHand, HandResult, HandState, PotInfo, SeatNo, SeatState, ShownHand } from './types';

/** The seat's made hand on each board, from its own hole cards and the cards dealt so far. */
export function boardHands(state: HandState, seat: SeatState): BoardHand[] {
  return state.boards.map((board, index) => {
    const value = evaluateHand(state.rules.game, seat.holeCards, board);
    return {
      board: index,
      category: value.category,
      rank: value.rank,
      description: value.description,
      cards: value.cards,
    };
  });
}

/**
 * Showdown order (spec 5.9 rules 1 and 2): the last player to bet or raise on
 * the final betting round shows first; if that round was checked through, or
 * the hands were already face up because betting closed early, it starts with
 * the first live seat to the left of the button. Then clockwise.
 */
function showdownOrder(state: HandState): SeatNo[] {
  const live = liveSeats(state).map((seat) => seat.seat);
  const aggressor = state.lastAggressor;
  if (!state.handsRevealed && aggressor !== null && live.includes(aggressor)) {
    return [aggressor, ...clockwiseAfter(live, aggressor).filter((seat) => seat !== aggressor)];
  }
  return clockwiseAfter(live, state.button);
}

function finish(
  draft: HandState,
  endedBy: 'fold' | 'showdown',
  pots: PotInfo[],
  awards: Award[],
  shown: ShownHand[],
  mucked: SeatNo[],
): void {
  const inTheMiddle = potTotal(draft);
  const awarded = awards.reduce((sum, award) => sum + award.amount, 0);
  const potSum = pots.reduce((sum, pot) => sum + pot.amount, 0);
  if (awarded !== inTheMiddle || potSum !== inTheMiddle) {
    throw new EngineError('invariant', `awards ${awarded} and pots ${potSum} must both equal the chips in play ${inTheMiddle}`);
  }
  for (const award of awards) {
    const seat = findSeat(draft, award.seat);
    seat.won += award.amount;
    seat.stack += award.amount;
  }
  let before = 0;
  let after = 0;
  for (const seat of draft.seats) {
    if (!Number.isSafeInteger(seat.stack) || seat.stack < 0) {
      throw new EngineError('invariant', `seat ${seat.seat} ended with an impossible stack`);
    }
    before += seat.startingStack;
    after += seat.stack;
  }
  if (before !== after) throw new EngineError('invariant', `chips not conserved: ${before} before, ${after} after`);

  const result: HandResult = {
    handId: draft.handId,
    endedBy,
    runs: draft.runs,
    boards: draft.boards.map((board) => [...board]),
    pots,
    awards,
    shown,
    mucked,
    seats: draft.seats.map((seat) => ({
      seat: seat.seat,
      startingStack: seat.startingStack,
      finalStack: seat.stack,
      net: seat.stack - seat.startingStack,
      invested: seat.contributed + seat.dead,
      returned: seat.returned,
      won: seat.won,
    })),
    rakeCents: 0,
  };
  emit(draft, { type: 'awards', awards });
  emit(draft, { type: 'hand_complete', result });
  draft.phase = 'complete';
  draft.toAct = null;
  draft.rit = null;
  draft.result = result;
}

/** Everyone else folded: the last player takes every pot and shows nothing. */
export function awardWithoutShowdown(draft: HandState): void {
  const live = liveSeats(draft);
  const winner = live[0];
  if (live.length !== 1 || !winner) throw new EngineError('invariant', 'awardWithoutShowdown needs exactly one live seat');
  const pots = allPots(draft);
  const awards: Award[] = pots.map((pot) => ({
    pot: pot.index,
    board: null,
    seat: winner.seat,
    amount: pot.amount,
    oddCents: 0,
  }));
  finish(draft, 'fold', pots, awards, [], []);
}

/** Shows or mucks each live hand in order, then awards every pot on every board. */
export function runShowdown(draft: HandState): void {
  const pots = allPots(draft);
  const contested = pots.filter((pot) => pot.eligible.length > 1);
  const hands = new Map<SeatNo, BoardHand[]>();
  for (const seat of liveSeats(draft)) hands.set(seat.seat, boardHands(draft, seat));
  const rankOf = (seat: SeatNo, board: number): number => {
    const hand = hands.get(seat)?.[board];
    if (!hand) throw new EngineError('invariant', `no hand for seat ${seat} on board ${board}`);
    return hand.rank;
  };

  const shown: ShownHand[] = [];
  const mucked: SeatNo[] = [];
  for (const seatNo of showdownOrder(draft)) {
    const seat = findSeat(draft, seatNo);
    // A hand that can still win part of a pot it is eligible for must be shown (5.9 rules 3 and 4).
    const canWin = contested.some(
      (pot) =>
        pot.eligible.includes(seatNo) &&
        draft.boards.some((_, board) =>
          shown.every((other) => !pot.eligible.includes(other.seat) || rankOf(other.seat, board) <= rankOf(seatNo, board)),
        ),
    );
    if (seat.shown || canWin || !seat.autoMuck) {
      seat.shown = true;
      const seatHands = hands.get(seatNo) ?? [];
      shown.push({ seat: seatNo, cards: [...seat.holeCards], hands: seatHands });
      emit(draft, { type: 'show', seat: seatNo, cards: [...seat.holeCards], reason: 'showdown', hands: seatHands });
    } else {
      seat.mucked = true;
      mucked.push(seatNo);
      emit(draft, { type: 'muck', seat: seatNo, cards: [...seat.holeCards] });
    }
  }

  const awards: Award[] = [];
  for (const pot of pots) {
    const only = pot.eligible[0];
    if (pot.eligible.length === 1 && only !== undefined) {
      awards.push({ pot: pot.index, board: null, seat: only, amount: pot.amount, oddCents: 0 });
      continue;
    }
    splitByBoards(pot.amount, draft.boards.length).forEach((share, board) => {
      if (share === 0) return;
      const best = Math.max(...pot.eligible.map((seat) => rankOf(seat, board)));
      const winners = pot.eligible.filter((seat) => rankOf(seat, board) === best);
      for (const winner of winners) {
        if (!findSeat(draft, winner).shown) {
          throw new EngineError('invariant', `seat ${winner} won a pot without showing`);
        }
      }
      for (const part of splitAmongWinners(share, winners, draft.button)) {
        if (part.amount > 0) {
          awards.push({ pot: pot.index, board, seat: part.seat, amount: part.amount, oddCents: part.oddCents });
        }
      }
    });
  }
  finish(draft, 'showdown', pots, awards, shown, mucked);
}
