import type { Card, Cents, PublicUser, TableView } from '@poker/protocol';

/**
 * A table drawn small, for the lobby: who is sitting where, their chips, the board, the pot and
 * the last thing each player did. It is built from the same view a watcher gets, and it never
 * carries anyone's face-down cards, the viewer's own included.
 */
export interface MiniSeat {
  seat: number;
  /** The middle of the seat, as fractions of the drawing's width and height. */
  x: number; y: number;
  user: PublicUser | null;
  stack: Cents;
  /** Out of this hand, or not playing: drawn faded. */
  faded: boolean;
  acting: boolean;
  /** A short label under the seat: "CALL", "RAISE $0.40", "+$4.20". */
  tag: string | null;
  tagKind: 'bet' | 'quiet' | 'win' | null;
}
export interface MiniTable {
  seats: MiniSeat[];
  board: Card[];
  pot: Cents;
  /** A hand is being played right now. */
  live: boolean;
}

/** Money with nothing wasted: "$12", "$0.40", "$1.2k". There is very little room on a small table. */
export function shortMoney(cents: Cents): string {
  const abs = Math.abs(cents);
  const sign = cents < 0 ? '-' : '';
  if (abs >= 1_000_00) return `${sign}$${(abs / 1_000_00).toFixed(abs >= 10_000_00 ? 0 : 1).replace(/\.0$/, '')}k`;
  if (abs % 100 === 0) return `${sign}$${abs / 100}`;
  return `${sign}$${(abs / 100).toFixed(2)}`;
}

/**
 * Where each seat goes round the oval. `anchor` is drawn at the bottom: the viewer's own seat
 * when they have one, seat 0 otherwise. The top and bottom are flattened a little so seats on
 * the long sides do not crowd the middle.
 */
export function seatSpot(seat: number, count: number, anchor: number): { x: number; y: number } {
  const slot = (((seat - anchor) % count) + count) % count;
  const angle = Math.PI / 2 + (2 * Math.PI * slot) / count;
  const up = Math.sin(angle);
  const reach = count > 6 ? 0.4 : 0.37;
  return { x: 0.5 + reach * Math.cos(angle), y: 0.5 + 0.33 * Math.sign(up) * Math.abs(up) ** 0.7 };
}

const WORD: Record<string, string | null> = {
  check: 'CHECK', call: 'CALL', bet: 'BET', raise: 'RAISE', allIn: 'ALL IN', straddle: 'STRADDLE',
  fold: null, smallBlind: null, bigBlind: null, ante: null,
};

export function miniTable(view: TableView): MiniTable {
  const hand = view.hand;
  const anchor = view.me?.seat ?? 0;
  const count = view.seats.length;
  const won = new Map<number, Cents>();
  hand?.winners?.forEach((w) => won.set(w.seat, (won.get(w.seat) ?? 0) + w.amount));
  const seats = view.seats.map((seat): MiniSeat => {
    const inHand = hand?.seats.find((s) => s.seat === seat.seat) ?? null;
    const prize = won.get(seat.seat) ?? 0;
    const last = inHand?.lastAction ?? null;
    const word = last && !inHand?.folded ? WORD[last.type] ?? null : null;
    const sized = !!last && (last.type === 'bet' || last.type === 'raise' || last.type === 'allIn') && last.amount > 0;
    return {
      seat: seat.seat, ...seatSpot(seat.seat, count, anchor), user: seat.user, stack: seat.stack,
      faded: !!seat.user && (seat.status !== 'seated' || (!!hand && !hand.winners && (!inHand || inHand.folded))),
      acting: !!hand && hand.actingSeat === seat.seat,
      tag: prize > 0 ? `+${shortMoney(prize)}` : !word ? null : sized ? `${word} ${shortMoney(last!.amount)}` : word,
      tagKind: prize > 0 ? 'win' : !word ? null : sized ? 'bet' : 'quiet',
    };
  });
  return { seats, board: hand?.boards[0] ?? [], pot: hand?.totalPot ?? 0, live: !!hand && !hand.winners };
}

/** The empty outline drawn before a table's live view has arrived, or when it may not be watched. */
export function emptyMiniTable(seats: number): MiniTable {
  return {
    seats: Array.from({ length: seats }, (_, seat): MiniSeat => ({
      seat, ...seatSpot(seat, seats, 0), user: null, stack: 0, faded: false, acting: false, tag: null, tagKind: null,
    })),
    board: [], pot: 0, live: false,
  };
}
