import { describe, expect, it } from 'vitest';
import { evaluateHand } from '../../../packages/engine/src/evaluate';
import { createDeck } from '../../../packages/engine/src/cards';
import { HAND_NAMES, bestScore, cardNumber, handName, winChances } from '../src/lib/handOdds';

/** A repeatable shuffle for the tests. */
function dealer(seed: number) {
  let state = seed;
  const random = () => { state = (state * 1664525 + 1013904223) >>> 0; return state / 4294967296; };
  return () => {
    const deck = [...createDeck()];
    for (let i = deck.length - 1; i > 0; i -= 1) { const j = Math.floor(random() * (i + 1)); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
    return deck;
  };
}

describe('hand strength on the phone', () => {
  it('ranks hands in the same order as the game engine, hold\'em and omaha', () => {
    const deal = dealer(11);
    for (const [game, holeCount] of [['NLH', 2], ['PLO4', 4]] as const) {
      for (let round = 0; round < 400; round += 1) {
        const deck = deal();
        const board = deck.slice(0, 5);
        const a = deck.slice(5, 5 + holeCount);
        const b = deck.slice(9, 9 + holeCount);
        const mine = Math.sign(bestScore(game, a.map(cardNumber), board.map(cardNumber)) - bestScore(game, b.map(cardNumber), board.map(cardNumber)));
        const engineA = evaluateHand(game, a, board);
        const engineB = evaluateHand(game, b, board);
        expect(mine, `${game} ${a} vs ${b} on ${board}`).toBe(Math.sign(engineA.rank - engineB.rank));
        // The category name agrees too.
        expect(handName(game, a, board)!.toLowerCase().replace(/ /g, '_')).toBe(engineA.category);
      }
    }
  });

  it('names what a player holds, and nothing before the flop', () => {
    expect(handName('NLH', ['Ah', 'Kd'], [])).toBeNull();
    expect(handName('NLH', ['Ah', 'Kd'], ['As', '7c', '2d'])).toBe('Pair');
    expect(handName('NLH', ['5h', '4d'], ['As', '3c', '2d'])).toBe('Straight');
    expect(handName('PLO4', ['Ah', 'Kh', '2c', '3d'], ['Qh', 'Jh', 'Th', '9h', '4s'])).toBe('Straight flush');
    // Omaha needs two from the hand: one heart with four on the board is no flush.
    expect(handName('PLO4', ['Ah', 'Kd', '2c', '3d'], ['Qh', 'Jh', '8h', '9h', '4s'])).not.toBe('Flush');
    expect(HAND_NAMES).toHaveLength(9);
  });
});

describe('chances to win', () => {
  const close = (value: number, target: number, margin: number) => expect(Math.abs(value - target)).toBeLessThan(margin);

  it('add up to one and match well-known figures', () => {
    const [aces, kings] = winChances('NLH', [['As', 'Ah'], ['Ks', 'Kh']], [])!;
    close(aces! + kings!, 1, 1e-9);
    close(aces!, 0.82, 0.035);
    const [pair, overs] = winChances('NLH', [['Qs', 'Qh'], ['Ac', 'Kd']], [])!;
    close(pair!, 0.565, 0.035); close(overs!, 0.435, 0.035);
  });

  it('count every card to come once the flop is out', () => {
    // A flush draw against top pair on the flop: nine outs twice, less the board pairing tricks.
    const [draw, made] = winChances('NLH', [['Ah', '5h'], ['Kc', 'Qd']], ['Kh', '8h', '2c'])!;
    close(draw! + made!, 1, 1e-9);
    close(draw!, 0.45, 0.03);
    // One card to come: 9 hearts, 3 aces and 3 more fours (a wheel) in the 44 left.
    const [turnDraw] = winChances('NLH', [['Ah', '5h'], ['Kc', 'Qd']], ['Kh', '8h', '2c', '3s'])!;
    close(turnDraw!, 15 / 44, 1e-9);
  });

  it('are certain on the river, and split a tie', () => {
    expect(winChances('NLH', [['Ah', '5h'], ['Kc', 'Qd']], ['Kh', '8h', '2c', '3s', '9h'])).toEqual([1, 0]);
    expect(winChances('NLH', [['Ah', '5d'], ['Ac', '5s']], ['Kh', '8h', '2c', '3s', '9d'])).toEqual([0.5, 0.5]);
  });

  it('give the same figures every time, and refuse cards that make no sense', () => {
    const hands = [['Js', 'Td'], ['9c', '9d'], ['Ah', '2h']];
    expect(winChances('NLH', hands, [])).toEqual(winChances('NLH', hands, []));
    expect(winChances('NLH', [['As', 'Ah']], [])).toBeNull();
    expect(winChances('NLH', [['As', 'Ah'], ['As', 'Kh']], [])).toBeNull();
    expect(winChances('NLH', [['As', 'Ah'], ['Zz', 'Kh']], [])).toBeNull();
    expect(winChances('PLO4', [['As', 'Ah'], ['Ks', 'Kh']], [])).toBeNull();
  });

  it('work for omaha', () => {
    const chances = winChances('PLO4', [['As', 'Ah', 'Kd', 'Qd'], ['9c', '8c', '7d', '6d']], ['Ac', '5c', '2h'])!;
    close(chances[0]! + chances[1]!, 1, 1e-9);
    expect(chances[0]!).toBeGreaterThan(0.6);
  });
});
