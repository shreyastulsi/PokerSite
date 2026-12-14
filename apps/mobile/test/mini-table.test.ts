import { describe, expect, it } from 'vitest';
import type { HandSeatView, HandView, SeatView, TableView } from '@poker/protocol';
import { emptyMiniTable, miniTable, seatSpot, shortMoney } from '../src/lib/miniTable';

const user = (name: string) => ({ id: name, username: name, displayName: name, avatar: 0, look: '', verified: false });
const seat = (index: number, name: string | null, stack = 1000, status: SeatView['status'] = 'seated'): SeatView =>
  ({ seat: index, status: name ? status : 'empty', user: name ? user(name) : null, stack: name ? stack : 0, disconnected: false, waiting: false });
const inHand = (index: number, over: Partial<HandSeatView> = {}): HandSeatView =>
  ({ seat: index, inHand: true, folded: false, allIn: false, bet: 0, committed: 0, cards: null, hiddenCards: 2, lastAction: null, handDescription: null, ...over });

function view(over: { hand?: Partial<HandView> | null; me?: number | null; seats?: SeatView[] } = {}): TableView {
  const seats = over.seats ?? [seat(0, 'ada'), seat(1, 'bo'), seat(2, null), seat(3, 'cy'), seat(4, 'dee', 500, 'sittingOut'), seat(5, null)];
  const hand: HandView | null = over.hand === null ? null : {
    handId: 'h1', handNumber: 7, game: 'NLH', street: 'flop', boards: [['Ah', '7d', '2c']], pots: [{ amount: 135, eligibleSeats: [0, 1, 3] }], totalPot: 135,
    currentBet: 40, buttonSeat: 0, actingSeat: 3, actionDeadline: 0, usingTimeBank: false, isBombPot: false, runItTwice: null, winners: null, deckCommitment: 'x',
    seats: [
      inHand(0, { lastAction: { type: 'call', amount: 40 } }),
      inHand(1, { folded: true, lastAction: { type: 'fold', amount: 0 } }),
      inHand(3, { lastAction: { type: 'raise', amount: 40 } }),
    ],
    ...over.hand,
  };
  return {
    id: 't1', groupId: 'g', status: 'open', seats, hand, handsPlayed: 7, serverTime: 0, version: 1,
    config: {} as TableView['config'],
    me: over.me == null ? null : { seat: over.me, holeCards: ['Ks', 'Kd'], legal: null, handStrength: 'Pair of Kings', timeBankMs: 0, sittingOutNextHand: false, straddleNextHand: false },
  };
}

describe('the small live table in the lobby', () => {
  it('shows who is acting, what each player last did, the board and the pot', () => {
    const mini = miniTable(view());
    expect(mini.live).toBe(true);
    expect(mini.board).toEqual(['Ah', '7d', '2c']);
    expect(mini.pot).toBe(135);
    const by = new Map(mini.seats.map((s) => [s.seat, s]));
    expect(by.get(0)).toMatchObject({ tag: 'CALL', tagKind: 'quiet', acting: false, faded: false });
    expect(by.get(1)).toMatchObject({ tag: null, faded: true });                     // folded
    expect(by.get(3)).toMatchObject({ tag: 'RAISE $0.40', tagKind: 'bet', acting: true, faded: false });
    expect(by.get(4)).toMatchObject({ tag: null, faded: true });                     // sitting out
    expect(by.get(2)).toMatchObject({ user: null, faded: false });
  });

  it('marks the winners when the hand is over, and nobody is faded for having folded', () => {
    const mini = miniTable(view({ hand: { actingSeat: null, winners: [{ seat: 3, amount: 100, potIndex: 0, board: 0, handDescription: null }, { seat: 3, amount: 35, potIndex: 1, board: 0, handDescription: null }] } }));
    expect(mini.live).toBe(false);
    expect(mini.seats.find((s) => s.seat === 3)).toMatchObject({ tag: '+$1.35', tagKind: 'win' });
    expect(mini.seats.find((s) => s.seat === 1)?.faded).toBe(false);
  });

  it('is empty between hands', () => {
    const mini = miniTable(view({ hand: null }));
    expect(mini).toMatchObject({ live: false, board: [], pot: 0 });
    expect(mini.seats.every((s) => s.tag === null && !s.acting)).toBe(true);
  });

  it('never carries face-down cards, the viewer\'s own included', () => {
    const text = JSON.stringify(miniTable(view({ me: 0 })));
    expect(text).not.toContain('Ks');
    expect(text).not.toContain('Kd');
    expect(text).not.toContain('Pair of Kings');
  });

  it('draws the viewer\'s own seat at the bottom, and seat 0 there for a watcher', () => {
    const bottom = (mini: ReturnType<typeof miniTable>) => mini.seats.reduce((a, b) => (b.y > a.y ? b : a)).seat;
    expect(bottom(miniTable(view()))).toBe(0);
    expect(bottom(miniTable(view({ me: 3 })))).toBe(3);
  });

  it('spreads the seats round the oval without stacking any two', () => {
    for (const count of [2, 6, 9]) {
      const spots = Array.from({ length: count }, (_, i) => seatSpot(i, count, 0));
      spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.2)));
      spots.forEach((s) => { expect(s.x).toBeGreaterThan(0.05); expect(s.x).toBeLessThan(0.95); expect(s.y).toBeGreaterThan(0.1); expect(s.y).toBeLessThan(0.9); });
    }
    expect(emptyMiniTable(9).seats).toHaveLength(9);
  });

  it('writes money short', () => {
    expect(shortMoney(40)).toBe('$0.40');
    expect(shortMoney(1200)).toBe('$12');
    expect(shortMoney(2148)).toBe('$21.48');
    expect(shortMoney(120000)).toBe('$1.2k');
    expect(shortMoney(2500000)).toBe('$25k');
  });
});
