import { describe, expect, it } from 'vitest';
import type { Card, TableView } from '@poker/protocol';
import { Monitor } from '../src/monitor';

/**
 * The monitor is the part of the robot check that decides "this should never happen".
 * These tests hand it views with a fault planted in them, to show it would notice.
 */

interface Plant {
  acting?: number | null;
  /** What the viewer (seat 0) is shown of seat 1's cards. */
  otherCards?: Card[] | null;
  myCards?: Card[];
  boards?: Card[][];
  winners?: { seat: number; amount: number }[] | null;
  totalPot?: number;
  game?: 'NLH' | 'PLO4';
}

function view(plant: Plant = {}): TableView {
  const myCards = plant.myCards ?? (['As', 'Kd'] as Card[]);
  const seat = (n: number, cards: Card[] | null) => ({
    seat: n, inHand: true, folded: false, allIn: false, bet: 0, committed: 50, cards, hiddenCards: cards ? 0 : 2, lastAction: null, handDescription: null,
  });
  const winners = plant.winners === undefined ? null : plant.winners;
  return {
    id: 'table-1', version: 1, status: 'open',
    config: { name: 'Test table' },
    seats: [],
    me: { seat: 0, holeCards: myCards, legal: null, handStrength: null },
    hand: {
      handId: 'hand-1', handNumber: 7, game: plant.game ?? 'NLH', street: 'flop',
      boards: plant.boards ?? [['2c', '7d', 'Jh'] as Card[]],
      pots: [{ amount: plant.totalPot ?? 100, eligibleSeats: [0, 1] }], totalPot: plant.totalPot ?? 100, currentBet: 0,
      seats: [seat(0, myCards), seat(1, plant.otherCards ?? null)],
      actingSeat: plant.acting === undefined ? 1 : plant.acting,
      isBombPot: false, runItTwice: null,
      winners: winners === null ? null : winners.map((w) => ({ ...w, handDescription: 'Pair of Aces' })),
    },
  } as unknown as TableView;
}

function problemsFor(...views: TableView[]): string[] {
  const monitor = new Monitor();
  for (const v of views) monitor.observe(v, 'bot_test');
  return monitor.problems;
}

describe('what the robot check would notice', () => {
  it('says nothing about an ordinary hand', () => {
    expect(problemsFor(view(), view({ acting: null, otherCards: ['Qs', 'Qh'], winners: [{ seat: 0, amount: 100 }] }))).toEqual([]);
  });

  it('notices another player\'s cards arriving while the betting is still going on', () => {
    const problems = problemsFor(view({ acting: 1, otherCards: ['Qs', 'Qh'] }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("seat 1's cards while the betting was still going on");
  });

  it('allows cards to be shown once nobody has a decision left', () => {
    expect(problemsFor(view({ acting: null, otherCards: ['Qs', 'Qh'] }))).toEqual([]);
  });

  it('notices a pot that pays out more or less than went in', () => {
    expect(problemsFor(view({ acting: null, winners: [{ seat: 0, amount: 97 }] }))[0]).toContain('the pot was 100 cents but 97 cents were paid out');
    expect(problemsFor(view({ acting: null, winners: [{ seat: 0, amount: 60 }, { seat: 1, amount: 60 }] }))[0]).toContain('120 cents were paid out');
  });

  it('notices the wrong number of cards in a hand', () => {
    expect(problemsFor(view({ myCards: ['As', 'Kd', 'Qc'] }))[0]).toContain('holds 3 cards; expected 2');
    expect(problemsFor(view({ game: 'PLO4' }))[0]).toContain('holds 2 cards; expected 4');
  });

  it('accepts a newcomer in a seat that was dealt into the finished hand still on screen, as long as they see none of its cards', () => {
    expect(problemsFor(view({ acting: null, myCards: [], winners: [{ seat: 1, amount: 100 }] }))).toEqual([]);
    expect(problemsFor(view({ acting: null, myCards: ['As'], winners: [{ seat: 1, amount: 100 }] }))[0]).toContain('was shown 1 cards of a finished hand');
    // During a live hand an empty hand is still a fault.
    expect(problemsFor(view({ myCards: [] }))[0]).toContain('holds 0 cards; expected 2');
  });

  it('notices a card that is both in a hand and on the board', () => {
    const problems = problemsFor(view({ acting: null, boards: [['As', '7d', 'Jh', '2c', '9s']], winners: [{ seat: 0, amount: 100 }] }));
    expect(problems.some((p) => p.includes('the As in seat 0\'s hand also appears elsewhere'))).toBe(true);
  });

  it('notices a board with a repeated card or too many cards', () => {
    expect(problemsFor(view({ boards: [['2c', '2c', 'Jh']] }))[0]).toContain('the same card appears twice on a board');
    expect(problemsFor(view({ boards: [['2c', '3c', '4c', '5c', '6c', '7c']] }))[0]).toContain('a board has 6 cards');
  });

  it('accepts two boards that share the cards dealt before an all-in', () => {
    const boards: Card[][] = [['2c', '7d', 'Jh', '9s', '3h'], ['2c', '7d', 'Jh', 'Tc', '4d']];
    const monitor = new Monitor();
    monitor.observe(view({ acting: null, boards, winners: [{ seat: 0, amount: 50 }, { seat: 1, amount: 50 }] }), 'bot_test');
    expect(monitor.problems).toEqual([]);
    expect(monitor.stats.twoBoardHands).toBe(1);
    expect(monitor.stats.hands).toBe(1);
  });

  it('counts a hand once however many robots report it', () => {
    const monitor = new Monitor();
    const done = view({ acting: null, winners: [{ seat: 0, amount: 100 }] });
    monitor.observe(done, 'bot_a');
    monitor.observe(done, 'bot_b');
    expect(monitor.stats.hands).toBe(1);
  });
});
