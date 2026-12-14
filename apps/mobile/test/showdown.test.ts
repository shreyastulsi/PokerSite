import { describe, expect, it } from 'vitest';
import type { Card, HandSeatView, HandView, TableView, WinnerView } from '@poker/protocol';
import { evaluateHand } from '../../../packages/engine/src/evaluate';
import { createDeck } from '../../../packages/engine/src/cards';
import { REVEAL_AT, bestFive, revealOf, revealStep } from '../src/lib/showdown';

function dealer(seed: number) {
  let state = seed;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  return () => {
    const deck = [...createDeck()];
    for (let i = deck.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
    return deck;
  };
}
const ranks = (cards: readonly Card[]) => cards.map((card) => card[0]).sort().join('');
const c = (text: string) => text.split(' ') as Card[];

describe('the five cards that make a hand', () => {
  it('picks the same five ranks as the game engine, hold\'em and omaha', () => {
    const deal = dealer(7);
    for (const [game, holeCount] of [['NLH', 2], ['PLO4', 4]] as const) {
      for (let round = 0; round < 500; round += 1) {
        const deck = deal();
        const board = deck.slice(0, 5);
        const hole = deck.slice(5, 5 + holeCount);
        const five = bestFive(game, hole, board);
        expect(five, `${game} ${hole} on ${board}`).not.toBeNull();
        expect(five).toHaveLength(5);
        expect(new Set(five).size).toBe(5);
        // Every card comes from the hand or the board.
        expect(five!.every((card) => (hole as string[]).includes(card) || (board as string[]).includes(card))).toBe(true);
        expect(ranks(five!), `${game} ${hole} on ${board}`).toBe(ranks(evaluateHand(game, hole, board).cards));
      }
    }
  });

  it('uses exactly two cards from the hand in omaha', () => {
    const deal = dealer(3);
    for (let round = 0; round < 300; round += 1) {
      const deck = deal();
      const hole = deck.slice(5, 9);
      const five = bestFive('PLO4', hole, deck.slice(0, 5))!;
      expect(five.filter((card) => (hole as string[]).includes(card))).toHaveLength(2);
    }
    // Four spades in the hand and three on the board is still only a flush with two of them.
    const five = bestFive('PLO4', c('As Ks Qs Js'), c('2s 3s 4s 9d 9c'))!;
    expect(five.filter((card) => c('As Ks Qs Js').includes(card))).toHaveLength(2);
  });

  it('uses the board alone when the board is the best hand', () => {
    expect(bestFive('NLH', c('2c 3d'), c('As Ks Qs Js Ts'))!.sort()).toEqual(c('As Ks Qs Js Ts').sort());
  });

  it('prefers the player\'s own card when two choices are equally strong', () => {
    // Fives full of kings either way: the king in the hand is the one shown as playing.
    const five = bestFive('NLH', c('Kh 2c'), c('Ks 5d 5c 5h Qd'))!;
    expect(five).toContain('Kh');
  });

  it('gives nothing without enough cards', () => {
    expect(bestFive('NLH', c('Kh 2c'), c('Ks 5d'))).toBeNull();
    expect(bestFive('PLO4', c('Kh 2c 3c 4c'), c('Ks 5d'))).toBeNull();
  });
});

const inHand = (seat: number, over: Partial<HandSeatView> = {}): HandSeatView =>
  ({ seat, inHand: true, folded: false, allIn: false, bet: 0, committed: 100, cards: null, hiddenCards: 2, lastAction: null, handDescription: null, ...over });
const win = (seat: number, board = 0): WinnerView => ({ seat, amount: 100, potIndex: 0, board, handDescription: 'x' });
function view(hand: Partial<HandView>): TableView {
  return {
    id: 't', groupId: 'g', status: 'open', seats: [], handsPlayed: 1, serverTime: 0, version: 1, config: {} as TableView['config'], me: null,
    hand: {
      handId: 'h', handNumber: 1, game: 'NLH', street: 'river', boards: [c('7h Tc 4s 7d As')], pots: [], totalPot: 200, currentBet: 0, buttonSeat: 0, actingSeat: null,
      actionDeadline: null, usingTimeBank: false, isBombPot: false, runItTwice: null, winners: null, deckCommitment: 'x', seats: [], ...hand,
    } as HandView,
  };
}

describe('what a showdown reveals', () => {
  it('picks out the winner\'s five: the board cards that play and the cards from their hand', () => {
    const reveal = revealOf(view({
      seats: [inHand(0, { cards: c('6h 7c') }), inHand(1, { cards: c('9s 8c') })], winners: [win(0)],
    }))!;
    expect(reveal.winners).toEqual([0]);
    // Three sevens, ace and ten: the six does not play.
    expect(reveal.hole[0]).toEqual(['7c']);
    expect([...reveal.board[0]!].sort()).toEqual(c('7h Tc 7d As').sort());
  });

  it('reveals nothing before the hand is over, or when it was won without a showdown', () => {
    expect(revealOf(null)).toBeNull();
    expect(revealOf(view({ seats: [inHand(0, { cards: c('6h 7c') }), inHand(1)] }))).toBeNull();
    // Everyone else folded: the winner's cards may be known to them, but there was no showdown.
    expect(revealOf(view({ seats: [inHand(0, { cards: c('6h 7c') }), inHand(1, { folded: true })], winners: [win(0)] }))).toBeNull();
    // The winner's cards were not shown to this viewer.
    expect(revealOf(view({ seats: [inHand(0), inHand(1, { cards: c('9s 8c') })], winners: [win(0)] }))).toBeNull();
  });

  it('lights up every winner of a split pot', () => {
    const reveal = revealOf(view({
      seats: [inHand(0, { cards: c('Ah 2c') }), inHand(1, { cards: c('Ad 3c') })], winners: [win(0), win(1)],
    }))!;
    expect(reveal.winners.sort()).toEqual([0, 1]);
    expect(reveal.hole[0]).toEqual(['Ah']);
    expect(reveal.hole[1]).toEqual(['Ad']);
  });

  it('keeps two boards apart when the hand was run twice', () => {
    const reveal = revealOf(view({
      boards: [c('7h Tc 4s 7d As'), c('7h Tc 4s 9d 9h')],
      seats: [inHand(0, { cards: c('6h 7c') }), inHand(1, { cards: c('9s 8c') })], winners: [win(0, 0), win(1, 1)],
    }))!;
    expect(reveal.board[0]).toContain('7d');
    expect(reveal.board[1]).toContain('9d');
    expect(reveal.board[1]).not.toContain('7d');
    expect(reveal.hole[1]).toContain('9s');
  });
});

describe('the steps of the reveal', () => {
  it('goes dark, then the winner, then the five, then the win, then the lights come up', () => {
    expect(revealStep(0, 1)).toBe(1);
    expect(revealStep(REVEAL_AT.winner, 1)).toBe(2);
    expect(revealStep(REVEAL_AT.five, 1)).toBe(3);
    expect(revealStep(REVEAL_AT.win, 1)).toBe(4);
    expect(revealStep(REVEAL_AT.lift, 1)).toBe(5);
  });

  it('runs faster at the fast setting and is over at once with motion off', () => {
    expect(revealStep(REVEAL_AT.five * 0.55, 0.55)).toBe(3);
    expect(revealStep(0, 0)).toBe(5);
  });

  it('is done before the next hand is dealt', () => {
    expect(REVEAL_AT.lift).toBeLessThan(4000);
  });
});
