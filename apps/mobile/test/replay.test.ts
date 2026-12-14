import { describe, expect, it } from 'vitest';
import type { HandHistory, HandHistoryEvent } from '@poker/protocol';
import { chancesAt, heroSeat, leadChanges, moments, potCurve, replayTable, streetStarts } from '../src/lib/replay';
import { byDay, filterHands, runningTotal, streetsSeen, totals } from '../src/lib/handList';

const user = (id: string) => ({ id, username: id, displayName: id.toUpperCase(), avatar: 0, verified: true, look: '' });
const at = 0;
const ev = (e: Omit<HandHistoryEvent, 'at'>): HandHistoryEvent => ({ at, ...e });

/**
 * Three players, seats 1, 4 and 7. Blinds 5/10. Seat 1 (button) raises to 30, seat 4 folds,
 * seat 7 calls. Flop: seat 7 checks, seat 1 bets 40, seat 7 goes all in for 170, seat 1 calls.
 * Turn and river run out, both show, seat 7 wins 405.
 */
function sample(): HandHistory {
  const events: HandHistoryEvent[] = [
    ev({ kind: 'post', seat: 4, action: 'smallBlind', amount: 5 }),
    ev({ kind: 'post', seat: 7, action: 'bigBlind', amount: 10 }),
    ev({ kind: 'deal', text: '2 cards each' }),
    ev({ kind: 'action', seat: 1, action: 'raise', amount: 30 }),
    ev({ kind: 'action', seat: 4, action: 'fold', amount: 0 }),
    ev({ kind: 'action', seat: 7, action: 'call', amount: 20 }),
    ev({ kind: 'street', street: 'flop', cards: ['Kh', '8h', '2c'], board: 0 }),
    ev({ kind: 'action', seat: 7, action: 'check', amount: 0 }),
    ev({ kind: 'action', seat: 1, action: 'bet', amount: 40 }),
    ev({ kind: 'action', seat: 7, action: 'allIn', amount: 170 }),
    ev({ kind: 'action', seat: 1, action: 'call', amount: 130 }),
    ev({ kind: 'street', street: 'turn', cards: ['3s'], board: 0 }),
    ev({ kind: 'street', street: 'river', cards: ['9h'], board: 0 }),
    ev({ kind: 'show', seat: 7, cards: ['Ah', '5h'], text: 'Flush, Ace high' }),
    ev({ kind: 'show', seat: 1, cards: ['Kc', 'Qd'], text: 'Pair of Kings' }),
    ev({ kind: 'award', seat: 7, amount: 405, board: 0 }),
  ];
  return {
    handId: 'h1', handNumber: 12, tableId: 't1', tableName: 'Test', game: 'NLH', stakes: { smallBlind: 5, bigBlind: 10 }, playedAt: 1_000,
    myCards: ['Ah', '5h'], boards: [['Kh', '8h', '2c', '3s', '9h']], myNet: 205, totalPot: 405, buttonSeat: 1,
    players: [
      { seat: 1, user: user('bo'), startStack: 500, net: -200, cards: ['Kc', 'Qd'] },
      { seat: 4, user: user('cy'), startStack: 300, net: -5, cards: null },
      { seat: 7, user: user('ash'), startStack: 200, net: 205, cards: ['Ah', '5h'] },
    ],
    events,
    winners: [{ seat: 7, amount: 405, potIndex: 0, board: 0, handDescription: 'Flush, Ace high' }],
    fairness: { deckCommitment: 'abc', deckReveal: null },
  };
}

describe('the moments of a hand', () => {
  const hand = sample();
  const list = moments(hand);

  it('are the deal, each action, each street, the showdown and the result', () => {
    expect(list.map((m) => m.kind)).toEqual(['deal', 'action', 'action', 'action', 'street', 'action', 'action', 'action', 'action', 'street', 'street', 'showdown', 'result']);
    expect(list[list.length - 1]!.end).toBe(hand.events.length);
    expect(list.map((m) => m.end)).toEqual([...list.map((m) => m.end)].sort((a, b) => a - b));
  });

  it('carry the pot as it grew', () => {
    expect(list.map((m) => m.pot)).toEqual([15, 45, 45, 65, 65, 65, 105, 275, 405, 405, 405, 405, 405]);
    expect(list[1]!.added).toBe(30);
    expect(potCurve(list)[0]).toBeCloseTo(15 / 405);
    expect(potCurve(list).at(-1)).toBe(1);
  });

  it('say what happened in a line, and where each street starts', () => {
    expect(list[1]!.label).toBe('BO raises to $0.30');
    expect(list[2]!.label).toBe('CY folds');
    expect(list.at(-1)!.label).toBe('ASH wins $4.05');
    expect(streetStarts(list).map((s) => s.street)).toEqual(['preflop', 'flop', 'turn', 'river', 'showdown']);
    expect(list[4]!.cards).toEqual(['Kh', '8h', '2c']);
  });
});

describe('the table at a moment of the replay', () => {
  const hand = sample();
  const list = moments(hand);
  const tableAt = (i: number) => replayTable(hand, list[i]!.end, list[i + 1]?.kind === 'action' ? list[i + 1]!.seat : null);

  it('seats only the players in the hand, in order, with the hand\'s owner as "me"', () => {
    const table = tableAt(0);
    expect(table.seats.map((s) => s.user?.id)).toEqual(['bo', 'cy', 'ash']);
    expect(heroSeat(hand)).toBe(7);
    expect(table.me?.seat).toBe(2);
    expect(table.me?.holeCards).toEqual(['Ah', '5h']);
    expect(table.hand?.buttonSeat).toBe(0);
    expect(table.hand?.actingSeat).toBe(0); // Bo is about to raise.
  });

  it('keeps chips straight at every moment: stacks plus the pot is what the players started with', () => {
    const start = hand.players.reduce((sum, p) => sum + p.startStack, 0);
    list.slice(0, -1).forEach((_, i) => {
      const table = tableAt(i);
      expect(table.seats.reduce((sum, s) => sum + s.stack, 0) + table.hand!.totalPot, `moment ${i}`).toBe(start);
      for (const seat of table.hand!.seats) expect(seat.bet).toBeGreaterThanOrEqual(0);
    });
  });

  it('shows bets in front of players and sweeps them in on the next street', () => {
    const raised = tableAt(1).hand!;
    expect(raised.seats[0]!.bet).toBe(30);
    expect(raised.seats[0]!.lastAction).toEqual({ type: 'raise', amount: 30 });
    const flop = tableAt(4).hand!;
    expect(flop.boards[0]).toEqual(['Kh', '8h', '2c']);
    expect(flop.seats.every((s) => s.bet === 0)).toBe(true);
    expect(flop.seats[1]!.folded).toBe(true);
    expect(flop.seats[1]!.lastAction?.type).toBe('fold');
    const shove = tableAt(7).hand!;
    expect(shove.seats[2]!.allIn).toBe(true);
    expect(tableAt(7).seats[2]!.stack).toBe(0);
  });

  it('ends with the stacks the hand left and the winners the server recorded', () => {
    const table = tableAt(list.length - 1);
    expect(table.hand!.winners).toEqual([{ seat: 2, amount: 405, potIndex: 0, board: 0, handDescription: 'Flush, Ace high' }]);
    hand.players.forEach((p, i) => expect(table.seats[i]!.stack).toBe(p.startStack + p.net));
    expect(table.hand!.actingSeat).toBeNull();
  });

  it('never holds a card the history did not give this viewer', () => {
    list.forEach((_, i) => {
      const table = tableAt(i);
      expect(table.hand!.seats[1]!.cards).toBeNull(); // Cy folded and showed nothing.
      const hidden = { ...hand, players: hand.players.map((p) => (p.seat === 1 ? { ...p, cards: null } : p)) };
      expect(replayTable(hidden, list[i]!.end).hand!.seats[0]!.cards).toBeNull();
    });
  });

  it('calls hands turned up before the last cards an all-in, and keeps what they are worth up to date', () => {
    const base = sample();
    // The same hand, but the cards go face up straight after the call on the flop.
    const events = [...base.events.slice(0, 11), ...base.events.slice(13, 15), ...base.events.slice(11, 13), base.events[15]!];
    const early: HandHistory = { ...base, events };
    const list2 = moments(early);
    expect(list2.map((m) => m.label).slice(-4)).toEqual(['All in: hands face up', 'Turn', 'River', 'ASH wins $4.05']);
    expect(list2.map((m) => m.street).slice(-4)).toEqual(['flop', 'turn', 'river', 'river']);
    const faceUp = replayTable(early, list2[list2.length - 4]!.end).hand!;
    expect(faceUp.seats[2]!.handDescription).toBe('High card');
    const river = replayTable(early, list2[list2.length - 2]!.end).hand!;
    expect(river.seats[2]!.handDescription).toBe('Flush');
    expect(river.seats[0]!.handDescription).toBe('Pair');
  });

  it('puts an uncalled bet back', () => {
    const base = sample();
    const events = [...base.events.slice(0, 9), ev({ kind: 'action', seat: 7, action: 'fold', amount: 0 }), ev({ kind: 'return', seat: 1, amount: 40 }), ev({ kind: 'award', seat: 1, amount: 65, board: 0 })];
    const folded: HandHistory = { ...base, events, winners: [{ seat: 1, amount: 65, potIndex: 0, board: 0, handDescription: null }], totalPot: 65 };
    const list2 = moments(folded);
    expect(list2.at(-1)!.kind).toBe('result');
    const end = replayTable(folded, folded.events.length);
    expect(end.seats[0]!.stack).toBe(500 + 35);
    expect(end.seats[2]!.stack).toBe(200 - 30);
  });
});

describe('chances during a replay', () => {
  const hand = sample();
  const list = moments(hand);
  it('compare the shown hands still in, and count the rest as hidden', () => {
    const preflop = chancesAt(hand, list[0]!.end)!;
    expect(preflop.chances.map((c) => c.seat)).toEqual([1, 7]);
    expect(preflop.hidden).toBe(1); // Cy is still in with cards we cannot see.
    const flop = chancesAt(hand, list[4]!.end)!;
    expect(flop.hidden).toBe(0);
    expect(flop.chances[0]!.share + flop.chances[1]!.share).toBeCloseTo(1);
    const river = chancesAt(hand, list[10]!.end)!;
    expect(river.chances.find((c) => c.seat === 7)!.share).toBe(1);
  });
  it('mark where the hand turned', () => {
    // Ace-five suited is ahead before the flop, the king pairs on the flop, and the river brings the flush.
    expect(leadChanges(hand, list)).toEqual([4, 10]);
  });
  it('are left out when only one hand is known, and before the deal', () => {
    const alone = { ...hand, players: hand.players.map((p) => (p.seat === 1 ? { ...p, cards: null } : p)) };
    expect(chancesAt(alone, list[4]!.end)).toBeNull();
    expect(chancesAt(hand, 0)).toBeNull();
  });
});

describe('the hand history list', () => {
  const day = 86_400_000;
  const now = 10 * day + day / 2;
  const row = (id: string, myNet: number, totalPot: number, playedAt: number, board = 5) => ({
    handId: id, handNumber: 1, tableId: 't', tableName: 'T', game: 'NLH' as const, stakes: { smallBlind: 5, bigBlind: 10 }, playedAt,
    myCards: ['Ah', 'Kh'], boards: [['2c', '3c', '4c', '5c', '6c'].slice(0, board)], myNet, totalPot,
  });
  const hands = [row('d', 300, 900, now - 1000), row('c', -100, 250, now - 2000, 3), row('b', 0, 15, now - day, 0), row('a', -50, 120, now - day - 1000, 4)];

  it('adds up, oldest first', () => {
    expect(runningTotal(hands)).toEqual([0, -50, -50, -150, 150]);
    expect(totals(hands)).toMatchObject({ hands: 4, won: 1, lost: 2, net: 150, biggestPot: 900, best: 300, worst: -100 });
  });
  it('narrows to wins, losses and big pots', () => {
    expect(filterHands(hands, 'won').map((h) => h.handId)).toEqual(['d']);
    expect(filterHands(hands, 'lost').map((h) => h.handId)).toEqual(['c', 'a']);
    expect(filterHands(hands, 'big').map((h) => h.handId)).toEqual(['d']);
    expect(filterHands(hands, 'all')).toHaveLength(4);
  });
  it('knows how far a hand went and which day it was', () => {
    expect(hands.map(streetsSeen)).toEqual([3, 1, 0, 2]);
    const days = byDay(hands, now);
    expect(days.map((d) => [d.label, d.hands.length, d.net])).toEqual([['Today', 2, 200], ['Yesterday', 2, -50]]);
  });
});
