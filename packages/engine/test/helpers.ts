import { applyAction, clockwiseAfterForTests, createDeck, startHand } from './internal';
import type { Action, Card, HandConfig, HandEvent, HandState, SeatInput, SeatNo, StartHandParams } from '../src/index';

/** Small deterministic PRNG for tests only (mulberry32). The engine itself never makes randomness. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seededRandomInt(seed: number): (n: number) => number {
  const random = seededRandom(seed);
  return (n: number) => Math.floor(random() * n);
}

/** Parses 'As Kd 7c' into cards. */
export function cards(text: string): Card[] {
  return text.trim().split(/\s+/).filter((part) => part.length > 0) as Card[];
}

/**
 * A full deck arranged so that each seat gets the hole cards given and the
 * community cards come out in the order given. Hole cards are dealt one at a
 * time clockwise from the first seat left of the button.
 */
export function riggedDeck(button: SeatNo, holes: Record<number, string>, community = ''): Card[] {
  const seats = Object.keys(holes).map(Number);
  const order = clockwiseAfterForTests(seats, button);
  const parsed = new Map<number, Card[]>(seats.map((seat) => [seat, cards(holes[seat] ?? '')]));
  const perSeat = parsed.get(order[0] as number)?.length ?? 0;
  const top: Card[] = [];
  for (let round = 0; round < perSeat; round++) {
    for (const seat of order) top.push((parsed.get(seat) as Card[])[round] as Card);
  }
  top.push(...cards(community));
  const used = new Set<string>(top);
  if (used.size !== top.length) throw new Error('riggedDeck: duplicate card');
  return [...top, ...createDeck().filter((card) => !used.has(card))];
}

export function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

export const NLH: HandConfig = { game: 'NLH', blinds: { sbCents: 5, bbCents: 10 } };
export const PLO: HandConfig = { game: 'PLO4', blinds: { sbCents: 100, bbCents: 200 } };

export function stacks(...amounts: number[]): SeatInput[] {
  return amounts.map((stack, seat) => ({ seat, stack }));
}

export function start(overrides: Partial<StartHandParams> & { seats: SeatInput[] }): HandState {
  const params: StartHandParams = {
    handId: 'h1',
    config: NLH,
    button: 0,
    deck: createDeck(),
    ...overrides,
  };
  return deepFreeze(startHand(params).state);
}

/**
 * Applies actions written as short strings: '3 fold', '0 check', '1 call',
 * '2 bet 40', '2 raise 120', '4 allIn', '1 twice', '1 once', '2 show'.
 * Every intermediate state is frozen, so any mutation of an input would throw.
 */
export function play(state: HandState, ...steps: string[]): HandState {
  let current = state;
  for (const step of steps) {
    current = deepFreeze(applyAction(current, parseStep(step)).state);
  }
  return current;
}

export function parseStep(step: string): Action {
  const [seatText, verb, amountText] = step.trim().split(/\s+/);
  const seat = Number(seatText);
  switch (verb) {
    case 'fold':
    case 'check':
    case 'call':
    case 'allIn':
    case 'show':
      return { type: verb, seat };
    case 'bet':
    case 'raise':
      return { type: verb, seat, amount: Number(amountText) };
    case 'twice':
      return { type: 'ritChoice', seat, twice: true };
    case 'once':
      return { type: 'ritChoice', seat, twice: false };
    default:
      throw new Error(`bad step: ${step}`);
  }
}

export function eventsOf<T extends HandEvent['type']>(state: HandState, type: T): Extract<HandEvent, { type: T }>[] {
  return state.events.filter((event): event is Extract<HandEvent, { type: T }> => event.type === type);
}

export function stackOf(state: HandState, seat: SeatNo): number {
  const found = state.seats.find((candidate) => candidate.seat === seat);
  if (!found) throw new Error(`no seat ${seat}`);
  return found.stack;
}

export function netOf(state: HandState, seat: SeatNo): number {
  const found = state.result?.seats.find((candidate) => candidate.seat === seat);
  if (!found) throw new Error(`no result for seat ${seat}`);
  return found.net;
}

export function totalChips(state: HandState): number {
  return state.seats.reduce((sum, seat) => sum + seat.stack + seat.contributed + seat.dead, 0);
}
