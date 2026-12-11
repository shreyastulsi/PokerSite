import { describe, expect, it } from 'vitest';
import {
  EngineError,
  HAND_CATEGORIES,
  cardFromIndex,
  compareHands,
  createDeck,
  evaluateBest,
  evaluateFive,
  evaluateHand,
  evaluateHoldem,
  evaluateOmaha,
  handStrength,
  shuffleDeck,
} from '../src/index';
import { scoreFive } from '../src/evaluate';
import { cards, seededRandomInt } from './helpers';
import { compareKeys, referenceBest, referenceFive, referenceOmaha } from './reference-evaluator';

const five = (text: string) => evaluateFive(cards(text));

describe('five-card evaluation: known hands', () => {
  it.each([
    ['As Ks Qs Js Ts', 'straight_flush', 'Royal Flush'],
    ['9h 8h 7h 6h 5h', 'straight_flush', 'Straight Flush, Nine high'],
    ['5d 4d 3d 2d Ad', 'straight_flush', 'Straight Flush, Five high'],
    ['Kc Kd Kh Ks 2c', 'four_of_a_kind', 'Four of a Kind, Kings'],
    ['Kc Kd Kh 7s 7c', 'full_house', 'Full House, Kings full of Sevens'],
    ['7c 7d 7h Ks Kc', 'full_house', 'Full House, Sevens full of Kings'],
    ['Ah Jh 9h 6h 2h', 'flush', 'Flush, Ace high'],
    ['Ts 9d 8h 7c 6s', 'straight', 'Straight, Ten high'],
    ['Ac Kd Qh Js Tc', 'straight', 'Straight, Ace high'],
    ['5c 4d 3h 2s Ac', 'straight', 'Straight, Five high'],
    ['6c 6d 6h Ks 2c', 'three_of_a_kind', 'Three of a Kind, Sixes'],
    ['Kc Kd 7h 7s 2c', 'two_pair', 'Two Pair, Kings and Sevens'],
    ['Kc Kd 7h 5s 2c', 'pair', 'Pair of Kings'],
    ['2c 2d 7h 5s Ac', 'pair', 'Pair of Twos'],
    ['Ac Jd 9h 5s 2c', 'high_card', 'Ace high'],
    ['7c 5d 4h 3s 2c', 'high_card', 'Seven high'],
  ])('%s is %s (%s)', (hand, category, description) => {
    const value = five(hand);
    expect(value.category).toBe(category);
    expect(value.description).toBe(description);
    expect(value.cards).toHaveLength(5);
  });

  it('orders the categories correctly', () => {
    const ladder = [
      '7c 5d 4h 3s 2c',
      'Kc Kd 7h 5s 2c',
      'Kc Kd 7h 7s 2c',
      '6c 6d 6h Ks 2c',
      '5c 4d 3h 2s Ac',
      'Ah Jh 9h 6h 2h',
      '7c 7d 7h Ks Kc',
      'Kc Kd Kh Ks 2c',
      '5d 4d 3d 2d Ad',
      'As Ks Qs Js Ts',
    ].map(five);
    for (let i = 1; i < ladder.length; i++) {
      expect(compareHands(ladder[i] as never, ladder[i - 1] as never)).toBeGreaterThan(0);
    }
  });

  it('breaks ties inside a category by the right cards', () => {
    const beats = (a: string, b: string) => expect(compareHands(five(a), five(b))).toBeGreaterThan(0);
    const ties = (a: string, b: string) => expect(compareHands(five(a), five(b))).toBe(0);
    beats('Ac Kd 9h 5s 3c', 'Ac Qd Jh Ts 8c'); // high card: second card decides
    beats('Ac Kd 9h 5s 3c', 'Ad Kc 9s 5h 2c'); // high card: fifth card decides
    beats('8c 8d 3h 4s 2c', '7c 7d Ah Ks Qc'); // pair rank before kickers
    beats('8c 8d Ah 4s 2c', '8h 8s Kh Qs Jc'); // pair: first kicker
    beats('8c 8d Ah 4s 3c', '8h 8s Ad 4c 2c'); // pair: third kicker
    beats('Ac Ad 3h 3s 2c', 'Kc Kd Qh Qs Jc'); // two pair: top pair first
    beats('Kc Kd 5h 5s 2c', 'Kh Ks 4h 4s Ac'); // two pair: second pair before kicker
    beats('Kc Kd 5h 5s 3c', 'Kh Ks 5d 5c 2c'); // two pair: kicker
    beats('9c 9d 9h 3s 2c', '8c 8d 8h As Kc'); // trips
    beats('6c 5d 4h 3s 2c', '5c 4d 3h 2s Ad'); // six-high straight beats the wheel
    beats('Ah Jh 9h 6h 3h', 'Ad Jd 9d 6d 2d'); // flush: fifth card
    beats('3c 3d 3h 2s 2c', '2h 2d 2s Ac Ad'); // full house: trips first
    beats('3c 3d 3h As Ac', '3s 3d 3h Ks Kc'); // full house: pair second (as a value comparison)
    beats('9c 9d 9h 9s 2c', '8c 8d 8h 8s Ac'); // quads
    beats('9c 9d 9h 9s Ac', '9c 9d 9h 9s Kc'); // quads: kicker
    beats('6d 5d 4d 3d 2d', '5c 4c 3c 2c Ac'); // straight flush
    ties('As Kd 9h 5s 3c', 'Ah Kc 9d 5c 3s'); // suits never break ties
    ties('Ts 9s 8s 7s 6s', 'Th 9h 8h 7h 6h');
  });

  it('puts the cards that make the hand first', () => {
    expect(five('2c Kd 7h Ks 7c').cards).toEqual(['Ks', 'Kd', '7h', '7c', '2c']);
    expect(five('Ac 2d 3h 4s 5c').cards).toEqual(['5c', '4s', '3h', '2d', 'Ac']);
    expect(five('2c 9d 2h 9s 9c').cards).toEqual(['9s', '9d', '9c', '2h', '2c']);
  });

  it('rejects the wrong number of cards and duplicates', () => {
    expect(() => evaluateFive(cards('As Ks Qs Js'))).toThrow(EngineError);
    expect(() => evaluateFive(cards('As As Qs Js Ts'))).toThrow(EngineError);
    expect(() => evaluateHoldem(cards('As Ks'), cards('As 2c 3c'))).toThrow(EngineError);
    expect(() => evaluateHoldem(cards('As Ks'), cards('2c 3c'))).toThrow(EngineError);
    expect(() => evaluateOmaha(cards('As Ks Qs'), cards('2c 3c 4c'))).toThrow(EngineError);
  });
});

describe('five-card evaluation: every hand', () => {
  it('counts each category correctly over all 2,598,960 hands and agrees with the reference evaluator', () => {
    const counts = new Array<number>(9).fill(0);
    // One entry per distinct strength: engine rank -> reference key.
    const classes = new Map<number, number[]>();
    const names: string[] = Array.from({ length: 52 }, (_, i) => cardFromIndex(i));
    let total = 0;
    for (let a = 0; a < 48; a++) {
      for (let b = a + 1; b < 49; b++) {
        for (let c = b + 1; c < 50; c++) {
          for (let d = c + 1; d < 51; d++) {
            for (let e = d + 1; e < 52; e++) {
              const rank = scoreFive(a, b, c, d, e);
              const category = Math.floor(rank / 13 ** 5);
              counts[category] = (counts[category] ?? 0) + 1;
              total += 1;
              const reference = referenceFive([names[a], names[b], names[c], names[d], names[e]] as string[]);
              if (reference.category !== category) {
                throw new Error(`category mismatch for ${names[a]} ${names[b]} ${names[c]} ${names[d]} ${names[e]}`);
              }
              const known = classes.get(rank);
              if (known === undefined) classes.set(rank, reference.key);
              else if (compareKeys(known, reference.key) !== 0) {
                throw new Error(`hands the engine ties are not tied in the reference: rank ${rank}`);
              }
            }
          }
        }
      }
    }
    expect(total).toBe(2598960);
    expect(counts).toEqual([1302540, 1098240, 123552, 54912, 10200, 5108, 3744, 624, 40]);
    // There are exactly 7,462 distinct five-card hand strengths.
    expect(classes.size).toBe(7462);
    // The two evaluators must put those 7,462 strengths in the same strict order.
    const ordered = [...classes.entries()].sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < ordered.length; i++) {
      const previous = ordered[i - 1] as [number, number[]];
      const current = ordered[i] as [number, number[]];
      expect(compareKeys(current[1], previous[1])).toBeGreaterThan(0);
    }
  }, 120000);

  it('the scrambled order of the five cards never matters', () => {
    const randomInt = seededRandomInt(7);
    for (let i = 0; i < 2000; i++) {
      const hand = shuffleDeck(randomInt).slice(0, 5);
      const base = evaluateFive(hand).rank;
      const rotated = [hand[3], hand[0], hand[4], hand[2], hand[1]] as typeof hand;
      expect(evaluateFive(rotated).rank).toBe(base);
      expect(evaluateFive([...hand].reverse()).rank).toBe(base);
    }
  });
});

describe("Hold'em: best five of seven", () => {
  it('uses two, one or none of the hole cards', () => {
    // Both hole cards.
    expect(evaluateHoldem(cards('Ah Kh'), cards('Qh Jh Th 2c 3d')).description).toBe('Royal Flush');
    // One hole card.
    expect(evaluateHoldem(cards('Ah 2c'), cards('Kh Qh Jh Th 3d')).description).toBe('Royal Flush');
    // Playing the board.
    const board = cards('As Ks Qs Js Ts');
    expect(evaluateHoldem(cards('2c 3d'), board).rank).toBe(evaluateHoldem(cards('7h 7d'), board).rank);
  });

  it('picks the best of several made hands', () => {
    expect(evaluateHoldem(cards('9c 9d'), cards('9h Kc Kd 2s 3s')).description).toBe('Full House, Nines full of Kings');
    expect(evaluateHoldem(cards('Ac 2d'), cards('3h 4c 5d 6s 9s')).description).toBe('Straight, Six high');
    expect(evaluateHoldem(cards('Kc Kd'), cards('Ah As 7c 7d 2s')).description).toBe('Two Pair, Aces and Kings');
    expect(evaluateHoldem(cards('2h 7h'), cards('Ah Kh 3h 4h 5h')).description).toBe('Straight Flush, Five high');
  });

  it('kickers decide and equal hands tie', () => {
    const board = cards('Ac 7d 7h 3s 2c');
    const aceKing = evaluateHoldem(cards('As Kd'), board);
    const aceQueen = evaluateHoldem(cards('Ah Qd'), board);
    expect(compareHands(aceKing, aceQueen)).toBeGreaterThan(0);
    const board2 = cards('Ac Kd Qh Js 9c');
    expect(compareHands(evaluateHoldem(cards('Ts 2d'), board2), evaluateHoldem(cards('Th 3d'), board2))).toBe(0);
  });

  it('agrees with brute force over the reference evaluator on random seven-card deals', () => {
    const randomInt = seededRandomInt(99);
    const seen: { rank: number; key: number[] }[] = [];
    for (let i = 0; i < 4000; i++) {
      const deck = shuffleDeck(randomInt);
      const hole = deck.slice(0, 2);
      const board = deck.slice(2, 7);
      const value = evaluateHoldem(hole, board);
      const reference = referenceBest([...hole, ...board]);
      expect(HAND_CATEGORIES.indexOf(value.category)).toBe(reference.category);
      expect(compareKeys(referenceFive(value.cards).key, reference.key)).toBe(0);
      seen.push({ rank: value.rank, key: reference.key });
    }
    // Same ordering between any two deals.
    for (let i = 1; i < seen.length; i++) {
      const a = seen[i - 1] as { rank: number; key: number[] };
      const b = seen[i] as { rank: number; key: number[] };
      expect(Math.sign(a.rank - b.rank)).toBe(Math.sign(compareKeys(a.key, b.key)));
    }
  });

  it('evaluateBest handles six cards (the turn)', () => {
    expect(evaluateBest(cards('Ah Kh Qh Jh 2c 2d')).description).toBe('Pair of Twos');
    expect(evaluateHoldem(cards('Ah Kh'), cards('Qh Jh 2c 2d')).description).toBe('Pair of Twos');
  });
});

describe('Omaha: exactly two hole cards and exactly three board cards', () => {
  it('four to a flush on the board needs two of the suit in hand', () => {
    const board = cards('Kh Qh 7h 2h 9c');
    // One heart in hand: no flush in Omaha (it would be in Hold'em).
    const oneHeart = evaluateOmaha(cards('Ah Ks Qd 3c'), board);
    expect(oneHeart.category).toBe('two_pair');
    expect(oneHeart.description).toBe('Two Pair, Kings and Queens');
    // Two hearts in hand: flush.
    expect(evaluateOmaha(cards('Ah 3h Ks Qd'), board).description).toBe('Flush, Ace high');
  });

  it('cannot play the board', () => {
    const board = cards('As Ks Qs Js Ts');
    // A royal flush on the board is not a royal flush for a hand with no spades.
    const value = evaluateOmaha(cards('2c 2d 3h 4h'), board);
    expect(value.category).toBe('pair');
    expect(value.description).toBe('Pair of Twos');
  });

  it('four of a kind in the hand is only a pair', () => {
    const value = evaluateOmaha(cards('Ac Ad Ah As'), cards('Kc Qd 7h 3s 2c'));
    expect(value.description).toBe('Pair of Aces');
  });

  it('three of a kind in the hand cannot make a full house with one board pair card', () => {
    // 9-9-9 in hand with K-K on board: two nines + K K x = two pair, not nines full.
    const value = evaluateOmaha(cards('9c 9d 9h 2s'), cards('Kc Kd 5h 4s 3c'));
    expect(value.description).toBe('Two Pair, Kings and Nines');
  });

  it('a straight needs exactly two from the hand', () => {
    // Board 5-6-7-8 with one nine in hand is not a straight unless a second hole card fits.
    expect(evaluateOmaha(cards('9c Kd Kh 2s'), cards('5c 6d 7h 8s Qc')).category).toBe('pair');
    // 4 and 9 in hand cannot use four board cards for 4-5-6-7-8 or 5-6-7-8-9 (Hold'em would allow the latter).
    expect(evaluateOmaha(cards('9c 4d Kh 2s'), cards('5c 6d 7h 8s Qc')).description).toBe('King high');
    expect(evaluateHoldem(cards('9c 4d'), cards('5c 6d 7h 8s Qc')).description).toBe('Straight, Nine high');
    expect(evaluateOmaha(cards('9c Td Kh 2s'), cards('5c 6d 7h 8s Qc')).description).toBe('Straight, Ten high');
  });

  it('returns two hole cards and three board cards', () => {
    const hole = cards('Ah 3h Ks Qd');
    const board = cards('Kh Qh 7h 2h 9c');
    const value = evaluateOmaha(hole, board);
    expect(value.cards.filter((card) => hole.includes(card))).toHaveLength(2);
    expect(value.cards.filter((card) => board.includes(card))).toHaveLength(3);
  });

  it('agrees with brute force over the reference evaluator on random nine-card deals', () => {
    const randomInt = seededRandomInt(4242);
    for (let i = 0; i < 3000; i++) {
      const deck = shuffleDeck(randomInt);
      const hole = deck.slice(0, 4);
      const board = deck.slice(4, 9);
      const value = evaluateOmaha(hole, board);
      const reference = referenceOmaha(hole, board);
      expect(HAND_CATEGORIES.indexOf(value.category)).toBe(reference.category);
      expect(compareKeys(referenceFive(value.cards).key, reference.key)).toBe(0);
      expect(value.cards.filter((card) => hole.includes(card))).toHaveLength(2);
    }
  });
});

describe('hand strength label on partial boards', () => {
  it("Hold'em before the flop", () => {
    expect(handStrength('NLH', cards('Ks Kd'), [])).toBe('Pair of Kings');
    expect(handStrength('NLH', cards('As 7d'), [])).toBe('Ace high');
  });

  it("Hold'em on the flop, turn and river", () => {
    expect(handStrength('NLH', cards('As 7d'), cards('7c 2h 2d'))).toBe('Two Pair, Sevens and Twos');
    expect(handStrength('NLH', cards('As 7d'), cards('7c 2h 2d 7s'))).toBe('Full House, Sevens full of Twos');
    expect(handStrength('NLH', cards('Ah 9h'), cards('Kh 5h 2h 3c Ts'))).toBe('Flush, Ace high');
  });

  it('Omaha before the flop uses the best two hole cards', () => {
    expect(handStrength('PLO4', cards('Ks Kd 7c 2h'), [])).toBe('Pair of Kings');
    expect(handStrength('PLO4', cards('As Kd 7c 2h'), [])).toBe('Ace high');
    expect(evaluateOmaha(cards('As Kd 7c 2h'), []).cards).toEqual(['As', 'Kd']);
  });

  it('Omaha on the flop and turn uses two plus three', () => {
    expect(handStrength('PLO4', cards('As Ad Ac 2h'), cards('Ah Kc Kd'))).toBe('Full House, Aces full of Kings');
    expect(handStrength('PLO4', cards('9c 9d 9h 2s'), cards('Kc Kd 5h'))).toBe('Two Pair, Kings and Nines');
    expect(handStrength('PLO4', cards('9c 9d 9h 2s'), cards('Kc Kd 5h 9s'))).toBe('Full House, Nines full of Kings');
  });

  it('evaluateHand dispatches on the game', () => {
    const board = cards('Kh Qh 7h 2h 9c');
    expect(evaluateHand('NLH', cards('Ah 3c'), board).category).toBe('flush');
    expect(evaluateHand('PLO4', cards('Ah 3c 4d 5s'), board).category).toBe('high_card');
  });

  it('a full deck holds no duplicate card names', () => {
    expect(new Set(createDeck()).size).toBe(52);
  });
});
