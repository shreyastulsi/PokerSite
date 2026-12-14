import type { TableView } from '@poker/protocol';

/**
 * What moves on the table, worked out by comparing one table view with the next. Nothing here draws:
 * it only says "a card travels from here to there, starting after this long". The drawing is in
 * components/table/Motion.tsx. All of it is decoration: the table is correct with motion switched off.
 */
export type MotionSpeed = 'normal' | 'fast' | 'off';
export const MOTION_FACTOR: Record<MotionSpeed, number> = { normal: 1, fast: 0.55, off: 0 };

export interface Point { x: number; y: number }

export interface Flight {
  id: string;
  /** A face-down card, one player's bet, or the pot on its way to a winner. */
  kind: 'card' | 'chips' | 'pot';
  from: Point;
  to: Point;
  delay: number;
  duration: number;
  /** Fades away as it lands (a folded hand going into the muck). */
  fadeOut?: boolean;
}

/** Where things are on the table, in pixels, for the current screen size and the viewer's seat. */
export interface Geometry {
  plate(seat: number): Point;
  seatCards(seat: number): Point;
  bet(seat: number): Point;
  pot: Point;
  deck: Point;
}

let counter = 0;
const nextId = (): string => { counter += 1; return `f${counter}`; };

/** The seats dealt into the hand, starting with the seat after the button, as cards are dealt at a table. */
export function dealOrder(table: TableView): number[] {
  const hand = table.hand;
  if (!hand) return [];
  const count = table.seats.length;
  return hand.seats
    .filter((seat) => seat.inHand)
    .map((seat) => seat.seat)
    .sort((a, b) => ((a - hand.buttonSeat - 1 + count) % count) - ((b - hand.buttonSeat - 1 + count) % count));
}

export interface DealPlan {
  flights: Flight[];
  /** For each seat, how long after the hand starts its cards have all arrived. */
  arrive: Map<number, number>;
}

/** Cards going round the table at the start of a hand: one card to each player, then a second. */
export function dealPlan(table: TableView, geometry: Geometry, factor: number): DealPlan | null {
  const hand = table.hand;
  if (!hand || hand.winners || factor === 0 || hand.boards.some((board) => board.length > 0)) return null;
  const order = dealOrder(table);
  if (order.length < 2) return null;
  // Omaha deals four cards each; two rounds of movement is enough to read as a deal.
  const rounds = 2;
  const gap = Math.max(25, (520 * factor) / (order.length * rounds));
  const duration = 240 * factor;
  const flights: Flight[] = [];
  const arrive = new Map<number, number>();
  for (let round = 0; round < rounds; round += 1) {
    order.forEach((seat, i) => {
      const delay = (round * order.length + i) * gap;
      flights.push({ id: nextId(), kind: 'card', from: geometry.deck, to: geometry.seatCards(seat), delay, duration });
      arrive.set(seat, delay + duration);
    });
  }
  return { flights, arrive };
}

/** Everything that moves between two views of the same hand: bets going in, bets collected, folds, the pot paid. */
export function changeFlights(before: TableView, after: TableView, geometry: Geometry, factor: number, payoutDelay = 0): Flight[] {
  const was = before.hand;
  const now = after.hand;
  if (!was || !now || was.handId !== now.handId || factor === 0) return [];
  const mySeat = after.me?.seat ?? null;
  const flights: Flight[] = [];
  let collected = false;
  for (const seat of now.seats) {
    const prior = was.seats.find((s) => s.seat === seat.seat);
    if (!prior) continue;
    if (seat.bet > prior.bet) {
      flights.push({ id: nextId(), kind: 'chips', from: geometry.plate(seat.seat), to: geometry.bet(seat.seat), delay: 0, duration: 190 * factor });
    } else if (prior.bet > 0 && seat.bet === 0) {
      collected = true;
      flights.push({ id: nextId(), kind: 'chips', from: geometry.bet(seat.seat), to: geometry.pot, delay: 0, duration: 280 * factor, fadeOut: true });
    }
    if (!prior.folded && seat.folded && seat.seat !== mySeat) {
      flights.push({ id: nextId(), kind: 'card', from: geometry.seatCards(seat.seat), to: geometry.deck, delay: 0, duration: 260 * factor, fadeOut: true });
    }
  }
  if (!was.winners && now.winners) {
    const winners = [...new Set(now.winners.map((winner) => winner.seat))];
    winners.forEach((seat) => {
      flights.push({
        id: nextId(), kind: 'pot', from: geometry.pot, to: geometry.plate(seat),
        // At a showdown the pot waits until the winning hand has been shown.
        delay: payoutDelay + (collected ? 300 : 80) * factor, duration: 520 * factor, fadeOut: true,
      });
    });
  }
  return flights;
}
