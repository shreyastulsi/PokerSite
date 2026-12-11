import { redactEvents, viewFor } from '../src/index';
import type { Card, HandState, Viewer } from '../src/index';

const CARD_TOKEN = /"([2-9TJQKA][cdhs])"/g;

/** Every card `viewer` is entitled to know right now: own hole cards, dealt board cards, legitimately shown hands. */
export function visibleCards(state: HandState, viewer: Viewer): Set<Card> {
  const allowed = new Set<Card>();
  for (const board of state.boards) for (const card of board) allowed.add(card);
  for (const seat of state.seats) {
    if (seat.seat === viewer || seat.shown) for (const card of seat.holeCards) allowed.add(card);
  }
  return allowed;
}

/**
 * Serialises everything the server would send `viewer` (the view and the
 * redacted event log) and returns every problem found: a card the viewer may
 * not know, or a field that must never leave the server.
 */
export function findLeaks(state: HandState, viewer: Viewer): string[] {
  const problems: string[] = [];
  const json = JSON.stringify({ view: viewFor(state, viewer), events: redactEvents(state.events, viewer) });
  const allowed = visibleCards(state, viewer);
  for (const match of json.matchAll(CARD_TOKEN)) {
    const card = match[1] as Card;
    if (!allowed.has(card)) problems.push(`card ${card} leaked to ${String(viewer)}`);
  }
  for (const forbidden of ['"deck"', '"deckPos"', '"answers"', '"autoMuck"', '"runItTwice"', '"wantsStraddle"']) {
    if (json.includes(forbidden)) problems.push(`field ${forbidden} leaked to ${String(viewer)}`);
  }
  return problems;
}

/** Checks every seat at the table plus a spectator and a seat that is not in the hand. */
export function findAllLeaks(state: HandState): string[] {
  const viewers: Viewer[] = [...state.seats.map((seat) => seat.seat), 'spectator', 99];
  return viewers.flatMap((viewer) => findLeaks(state, viewer));
}
