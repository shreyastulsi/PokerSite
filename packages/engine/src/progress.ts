import { EngineError } from './errors';
import { nextToAct } from './betting';
import { clockwiseAfter } from './seats';
import { awardWithoutShowdown, boardHands, runShowdown } from './showdown';
import { collectedPots, emit, findSeat, liveSeats, seatsAbleToBet } from './state';
import type { Card, HandState, Street } from './types';

/** Internal: what happens between player decisions. Every function here changes a private draft. */

/**
 * Returns the part of a bet nobody could match (spec 5.2 rule 4): the amount
 * by which the biggest live contribution exceeds every other player's,
 * folded players included.
 */
function returnUncalled(draft: HandState): void {
  const live = liveSeats(draft);
  let top = live[0];
  if (!top) throw new EngineError('invariant', 'no live seat');
  for (const seat of live) {
    if (seat.contributed > top.contributed) top = seat;
  }
  const topSeat = top.seat;
  let nextHighest = 0;
  for (const seat of draft.seats) {
    if (seat.seat !== topSeat) nextHighest = Math.max(nextHighest, seat.contributed);
  }
  const excess = top.contributed - nextHighest;
  if (excess <= 0) return;
  top.contributed -= excess;
  top.stack += excess;
  top.returned += excess;
  top.streetBet = Math.max(0, top.streetBet - excess);
  emit(draft, { type: 'uncalled_returned', seat: topSeat, amount: excess });
}

/** Moves this round's bets into the pots and resets the round. */
function collectBets(draft: HandState): void {
  for (const seat of draft.seats) {
    seat.streetBet = 0;
    seat.actedAtBet = null;
  }
  draft.currentBet = 0;
  draft.lastFullRaise = draft.rules.bigBlind;
  draft.toAct = null;
  emit(draft, { type: 'pots', pots: collectedPots(draft) });
}

/** Deals the next street to one board: three cards if it is empty, otherwise one. No burn cards. */
function dealStreetToBoard(draft: HandState, boardIndex: number): void {
  const board = draft.boards[boardIndex];
  if (!board || board.length >= 5) throw new EngineError('invariant', `cannot deal to board ${boardIndex}`);
  const count = board.length === 0 ? 3 : 1;
  const cards: Card[] = draft.deck.slice(draft.deckPos, draft.deckPos + count);
  if (cards.length !== count) throw new EngineError('invariant', 'the deck ran out');
  draft.deckPos += count;
  board.push(...cards);
  const street = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river';
  emit(draft, { type: 'street', street, board: boardIndex, cards, boardCards: [...board] });
}

const NEXT_STREET: Record<Street, Street | null> = { preflop: 'flop', flop: 'turn', turn: 'river', river: null };

/** Opens the next betting round: one street per board, action starts left of the button. */
function openNextStreet(draft: HandState): void {
  const next = NEXT_STREET[draft.street];
  if (next === null) throw new EngineError('invariant', 'there is no street after the river');
  draft.boards.forEach((_, index) => dealStreetToBoard(draft, index));
  draft.street = next;
  draft.phase = next;
  draft.lastAggressor = null;
  const first = nextToAct(draft, draft.button);
  if (first === null) throw new EngineError('invariant', 'a betting round opened with nobody to act');
  draft.toAct = first;
}

/** Deals whatever is left with no betting, then goes to showdown. */
function runOut(draft: HandState): void {
  const first = draft.boards[0];
  if (!first) throw new EngineError('invariant', 'no board');
  if (draft.runs === 2) {
    // Run-it-twice (5.6 rule 5): the first run takes the next cards, the second run the cards after those.
    draft.boards.forEach((board, index) => {
      while (board.length < 5) dealStreetToBoard(draft, index);
    });
  } else {
    // One board, or a double-board bomb pot dealt street by street.
    while (first.length < 5) draft.boards.forEach((_, index) => dealStreetToBoard(draft, index));
  }
  draft.street = 'river';
  runShowdown(draft);
}

/** Applies the outcome of the run-it-twice question and deals the rest. */
export function resolveRunItTwice(draft: HandState, runs: 1 | 2): void {
  draft.rit = null;
  emit(draft, { type: 'rit_result', runs });
  if (runs === 2) {
    const shared = draft.boards[0];
    if (!shared || draft.boards.length !== 1) throw new EngineError('invariant', 'run-it-twice needs a single board');
    draft.runs = 2;
    draft.boards = [shared, [...shared]];
  }
  runOut(draft);
}

/**
 * Betting is closed with cards to come: at most one live player has chips
 * behind. Live hands go face up (5.9 rule 5), then run-it-twice is settled
 * (5.6) and the board is run out.
 */
function closeBetting(draft: HandState): void {
  const live = liveSeats(draft);
  for (const seatNo of clockwiseAfter(live.map((seat) => seat.seat), draft.button)) {
    const seat = findSeat(draft, seatNo);
    seat.shown = true;
    emit(draft, { type: 'show', seat: seatNo, cards: [...seat.holeCards], reason: 'all_in', hands: boardHands(draft, seat) });
  }
  draft.handsRevealed = true;

  // Not offered when run-it-twice is off or in a double-board bomb pot (5.5 rule 9).
  if (draft.rules.runItTwice !== 'prompt' || draft.boards.length !== 1) {
    runOut(draft);
    return;
  }
  if (live.some((seat) => seat.runItTwice === 'never')) {
    resolveRunItTwice(draft, 1);
    return;
  }
  const asked = live.filter((seat) => seat.runItTwice === 'ask').map((seat) => seat.seat);
  if (asked.length === 0) {
    resolveRunItTwice(draft, 2);
    return;
  }
  draft.phase = 'rit_prompt';
  draft.rit = { asked, answers: [] };
  emit(draft, { type: 'rit_prompt', seats: asked });
}

/** A betting round is over (or there was none): settle it and move the hand on. */
export function completeBettingRound(draft: HandState): void {
  returnUncalled(draft);
  collectBets(draft);
  if (liveSeats(draft).length === 1) {
    awardWithoutShowdown(draft);
  } else if (draft.street === 'river') {
    runShowdown(draft);
  } else if (seatsAbleToBet(draft).length <= 1) {
    closeBetting(draft);
  } else {
    openNextStreet(draft);
  }
}

/** Called after every fold, check, call, bet or raise. */
export function afterBettingAction(draft: HandState, actor: number): void {
  if (liveSeats(draft).length === 1) {
    completeBettingRound(draft);
    return;
  }
  const next = nextToAct(draft, actor);
  if (next !== null) {
    draft.toAct = next;
    return;
  }
  completeBettingRound(draft);
}

/** Called once by `startHand` after the posts and the deal. */
export function openHand(draft: HandState): void {
  if (draft.isBombPot) {
    // No betting before the flop (5.5 rule 5).
    completeBettingRound(draft);
    return;
  }
  const lastBlind = draft.straddleSeat ?? draft.bigBlindSeat;
  if (lastBlind === null) throw new EngineError('invariant', 'no big blind seat');
  const first = nextToAct(draft, lastBlind);
  if (first === null) {
    completeBettingRound(draft);
    return;
  }
  draft.toAct = first;
}
