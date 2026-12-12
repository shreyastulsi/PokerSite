import { useEffect, useReducer, useRef } from 'react';
import { DEFAULT_RUN_OUT, runOutSteps, type Card, type Id, type RunOutTiming, type TableView } from '@poker/protocol';

interface Show {
  handId: Id;
  /** The boards to show at each moment. The first is the board as it stood when the betting ended. */
  steps: Card[][][];
  startedAt: number;
  /** The hand-strength line as it read before the new cards, so it does not give the ending away. */
  handStrength: string | null;
  /**
   * Each seat's chips behind once the betting ended and before anything was paid out. Held for the whole
   * show: a player who has lost may rebuy while it is still playing, and that must not give the ending away.
   */
  stacks: Map<number, number>;
  /** Seats with cards and no chips behind. */
  allIn: Set<number>;
}

/**
 * Paces an all-in board. The server settles such a hand in one step and sends the finished result; shown
 * as it arrives, all the cards and the winner would appear at once. This returns the table to draw instead:
 * first the hands face up with the board as it was, then one more street at a time, then the real result.
 *
 * Nothing here decides anything. It only delays what the player is shown, and it stops the moment the
 * server moves on to another hand.
 */
export function useRunOut(table: TableView | undefined, timing: RunOutTiming = DEFAULT_RUN_OUT): TableView | undefined {
  const previous = useRef<TableView | undefined>(undefined);
  const show = useRef<Show | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  if (table !== previous.current) {
    const before = previous.current;
    const hand = table?.hand ?? null;
    const sameShow = hand !== null && hand.winners !== null && show.current?.handId === hand.handId;
    if (!sameShow) {
      show.current = null;
      // Only a result that follows a view of the same hand still in progress is paced. Opening a table
      // on a hand that has already finished shows the result as it is.
      if (table && hand?.winners && before?.id === table.id && before.hand?.handId === hand.handId && !before.hand.winners) {
        const steps = runOutSteps(before.hand.boards, hand.boards);
        if (steps.length > 1 && timing.revealMs + timing.streetMs > 0) {
          const won = new Map<number, number>();
          hand.winners.forEach((winner) => won.set(winner.seat, (won.get(winner.seat) ?? 0) + winner.amount));
          const stacks = new Map(table.seats.map((seat) => [seat.seat, Math.max(0, seat.stack - (won.get(seat.seat) ?? 0))]));
          const allIn = new Set(hand.seats.filter((seat) => seat.inHand && !seat.folded && stacks.get(seat.seat) === 0).map((seat) => seat.seat));
          show.current = { handId: hand.handId, steps, startedAt: Date.now(), handStrength: before.me?.handStrength ?? null, stacks, allIn };
        }
      }
    }
    previous.current = table;
  }

  let boards: Card[][] | null = null;
  const active = show.current;
  if (active) {
    const elapsed = Date.now() - active.startedAt;
    const index = elapsed < timing.revealMs ? 0 : 1 + Math.floor((elapsed - timing.revealMs) / Math.max(1, timing.streetMs));
    if (index < active.steps.length) boards = active.steps[index]!;
    else show.current = null;
  }

  const showing = show.current?.handId ?? null;
  useEffect(() => {
    if (showing === null) return undefined;
    const timer = setInterval(redraw, 80);
    return () => clearInterval(timer);
  }, [showing]);

  if (!table || !table.hand || !boards || !active) return table;
  const hand = table.hand;
  // Until the last card is down: no winners, no made-hand labels, and stacks as they were before the payout.
  return {
    ...table,
    seats: table.seats.map((seat) => (seat.user && active.stacks.has(seat.seat) ? { ...seat, stack: active.stacks.get(seat.seat)! } : seat)),
    me: table.me ? { ...table.me, handStrength: active.handStrength } : null,
    hand: {
      ...hand, boards, winners: null,
      seats: hand.seats.map((seat) => ({ ...seat, handDescription: null, allIn: seat.allIn || active.allIn.has(seat.seat) })),
    },
  };
}
