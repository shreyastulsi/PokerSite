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

/** How tall the table is laid out when it is drawn wider than a phone: enough for the seats, the pot and two rows of board. */
export const WIDE_FELT_HEIGHT = 400;
const WIDE_FELT_MAX = 700;

/**
 * How to draw the real table so it fills a box of any shape, for two tables sharing a page. A box
 * wider than the upright table is given a wider table (the seats spread along the long sides)
 * instead of an upright one with empty space either side. A narrow box gets the upright table.
 */
export function fitWideFelt(boxWidth: number, boxHeight: number): { width: number; height: number; scale: number } {
  if (boxWidth <= 0 || boxHeight <= 0) return { width: FELT_WIDTH, height: WIDE_FELT_HEIGHT, scale: 0 };
  const shape = boxWidth / boxHeight;
  const width = Math.round(Math.min(WIDE_FELT_MAX, Math.max(FELT_WIDTH, WIDE_FELT_HEIGHT * shape)));
  const height = Math.round(Math.min(600, Math.max(WIDE_FELT_HEIGHT, FELT_WIDTH / shape)));
  return { width, height, scale: Math.min(boxWidth / width, boxHeight / height) };
}

/** How many tables share the page. A third waits in a strip above them and is swapped in. */
export const HALVES = 2;

/** How much a table needs to stay on screen: 2 while it waits on the viewer, 1 while they hold cards in a live hand, 0 otherwise. */
function hold(view: TableView | null | undefined): number {
  const state = seatState(view);
  return state === 'turn' || state === 'choose' ? 2 : state === 'hand' ? 1 : 0;
}
const deadlineOf = (view: TableView | null | undefined): number => view?.hand?.actionDeadline ?? view?.hand?.runItTwice?.deadline ?? Number.MAX_SAFE_INTEGER;

/**
 * Puts a table on the page in place of one that is there. The place given up is the one that
 * needs the viewer least: a table between hands before one they hold cards at, and that before
 * one waiting on them (of two of those, the one with more time left). On a tie the lower place.
 * The other table keeps its place, so nothing moves under a thumb that was not asked to.
 */
export function swapIn(shown: string[], incoming: string, views: Record<string, TableView | undefined>): string[] {
  if (shown.includes(incoming)) return shown;
  if (shown.length < HALVES) return [...shown, incoming];
  let out = 0;
  shown.forEach((id, i) => {
    const a = hold(views[id]); const b = hold(views[shown[out]!]);
    if (a < b || (a === b && (a < 2 || deadlineOf(views[id]) >= deadlineOf(views[shown[out]!])))) out = i;
  });
  return shown.map((id, i) => (i === out ? incoming : id));
}

/**
 * The tables on the page: the ones already there that the viewer still sits at, in the places
 * they had; then the table in front; then the rest of their tables, until the page is full.
 */
export function halvesShown(myTableIds: string[], previous: string[], currentId: string, views: Record<string, TableView | undefined>): string[] {
  let shown = previous.filter((id, i) => myTableIds.includes(id) && previous.indexOf(id) === i).slice(0, HALVES);
  if (myTableIds.includes(currentId)) shown = swapIn(shown, currentId, views);
  for (const id of myTableIds) if (shown.length < HALVES && !shown.includes(id)) shown.push(id);
  return shown;
}

/**
 * A table off the page to bring on by itself: one that is waiting on the viewer (and that no kept
 * move is about to answer), when a table on the page is not. The one whose clock runs out first.
 * Null when every table on the page is waiting on the viewer too: nothing is swapped out from
 * under a decision.
 */
export function tableToSwapIn(shown: string[], myTableIds: string[], views: Record<string, TableView | undefined>, answered: (id: string) => boolean = () => false): string | null {
  if (shown.length < HALVES || shown.every((id) => needsMe(views[id]) && !answered(id))) return null;
  const waiting = myTableIds.filter((id) => !shown.includes(id) && needsMe(views[id]) && !answered(id));
  waiting.sort((a, b) => deadlineOf(views[a]) - deadlineOf(views[b]) || a.localeCompare(b));
  return waiting[0] ?? null;
}
