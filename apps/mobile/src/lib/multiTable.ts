import type { TableView } from '@poker/protocol';

/**
 * Playing more than one table. These are the rules the tabs and the all-tables view share: what
 * to call the state a table is in, how long is left on a turn, and which table to bring forward
 * when a turn comes up somewhere else.
 */
export type SeatState = 'turn' | 'choose' | 'hand' | 'folded' | 'between' | 'next' | 'waiting' | 'sittingOut' | 'watching';

export const STATE_LABEL: Record<SeatState, string> = {
  turn: 'Your turn', choose: 'Once or twice?', hand: 'In the hand', folded: 'Folded', between: 'Between hands',
  next: 'In the next hand', waiting: 'Waiting for the big blind', sittingOut: 'Sitting out', watching: 'Watching',
};

/** What the viewer is doing at this table. A table whose view has not arrived yet counts as between hands. */
export function seatState(view: TableView | null | undefined): SeatState {
  if (!view) return 'between';
  const me = view.me;
  if (!me) return 'watching';
  if (me.legal) return 'turn';
  const hand = view.hand;
  const rit = hand?.runItTwice;
  if (rit && rit.seats.includes(me.seat) && rit.votes[me.seat] === null) return 'choose';
  const seat = view.seats.find((s) => s.seat === me.seat);
  if (seat?.status === 'sittingOut' && me.holeCards.length === 0) return 'sittingOut';
  if (hand && !hand.winners) {
    const mine = hand.seats.find((s) => s.seat === me.seat);
    if (mine) return mine.folded ? 'folded' : 'hand';
  }
  // Sat down while a hand was on: in the next one. Only a player back from sitting out with missed blinds waits for the big blind.
  if (seat?.waiting) return seat.waitingForBigBlind ? 'waiting' : 'next';
  return 'between';
}

/** True when the table is waiting on the viewer: a move to make, or the once-or-twice question. */
export const needsMe = (view: TableView | null | undefined): boolean => { const state = seatState(view); return state === 'turn' || state === 'choose'; };

/** Whole seconds left to act, by the server's clock. Null when it is not the viewer's turn. */
export function secondsLeft(view: TableView | null | undefined, now: number): number | null {
  const deadline = view?.me?.legal ? view.hand?.actionDeadline : null;
  return deadline == null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** Names one decision: this table, this hand, this street, this bet to answer. Null when nothing is being asked of the viewer. */
export function turnKey(view: TableView | null | undefined): string | null {
  if (!view?.hand || !needsMe(view)) return null;
  return seatState(view) === 'choose' ? `${view.id}:${view.hand.handId}:choose` : `${view.id}:${view.hand.handId}:${view.hand.street}:${view.hand.currentBet}`;
}

/**
 * The table to bring forward. Only when nothing is being asked of the viewer at the table in
 * front: a decision in progress is never swapped out from under a thumb. Of the tables waiting
 * on the viewer, the one whose clock runs out first. A decision the viewer has looked away from
 * on purpose (`skip`, a turnKey) does not pull them back; the next one at that table does.
 */
export function tableToJumpTo(currentId: string, myTableIds: string[], views: Record<string, TableView | undefined>, skip: string | null = null): string | null {
  if (needsMe(views[currentId])) return null;
  const waiting = myTableIds
    .filter((id) => id !== currentId && needsMe(views[id]) && (skip === null || turnKey(views[id]) !== skip))
    .map((id) => ({ id, deadline: views[id]?.hand?.actionDeadline ?? views[id]?.hand?.runItTwice?.deadline ?? Number.MAX_SAFE_INTEGER }));
  waiting.sort((a, b) => a.deadline - b.deadline || a.id.localeCompare(b.id));
  return waiting[0]?.id ?? null;
}

/** The tables along the top: every table the viewer sits at, and the one in front if they are only watching it. */
export function tabIds(myTableIds: string[], currentId: string): string[] {
  return myTableIds.includes(currentId) || !currentId ? myTableIds : [...myTableIds, currentId];
}

/** The width the table is drawn for: a phone held upright. */
export const FELT_WIDTH = 390;

/**
 * How to draw the real table inside a smaller box: the size to lay it out at, and how far to
 * shrink that picture so it fits. The table is always laid out at a phone's width, and between
 * 470 and 600 tall, so the seats, cards and chips keep the places they have in the game.
 */
export function fitFelt(boxWidth: number, boxHeight: number): { width: number; height: number; scale: number } {
  if (boxWidth <= 0 || boxHeight <= 0) return { width: FELT_WIDTH, height: 500, scale: 0 };
  const height = Math.round(Math.min(600, Math.max(470, (FELT_WIDTH * boxHeight) / boxWidth)));
  return { width: FELT_WIDTH, height, scale: Math.min(boxWidth / FELT_WIDTH, boxHeight / height) };
}
