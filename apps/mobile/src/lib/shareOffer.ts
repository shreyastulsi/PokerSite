/** The last hand I was dealt into at a table, as the phone remembers it. `net` is null when I had no stake in it. */
export interface PlayedHand { handId: string; net: number | null }
/** The hand drawn on the table right now, or null between hands. `over` is true once its winners are showing. */
export interface ShownHand { handId: string; over: boolean }

/**
 * The hand that can be shared from the table menu: the last one I played, once the table on
 * screen shows it has ended. The result reaches the phone before an all-in board has finished
 * being shown, so the hand still being dealt out is never offered.
 */
export function shareableHand(last: PlayedHand | null, shown: ShownHand | null): PlayedHand | null {
  if (!last || last.net === null) return null;
  if (shown && shown.handId === last.handId && !shown.over) return null;
  return last;
}

/**
 * The hand to offer under my cards: the one that has just ended, and only until the next deal.
 * Nothing is offered during a hand, and nothing at all when the player has turned the asking off.
 */
export function offeredHand(ask: boolean, last: PlayedHand | null, shown: ShownHand | null): PlayedHand | null {
  if (!ask) return null;
  if (shown && shown.handId !== last?.handId) return null;
  return shareableHand(last, shown);
}
