import { assertDistinctCards, cardFromIndex, cardIndex } from './cards';
import { EngineError } from './errors';
import type { Card, Game, HandCategory } from './types';

/** Categories from weakest to strongest. A royal flush is the best straight flush. */
export const HAND_CATEGORIES: readonly HandCategory[] = [
  'high_card',
  'pair',
  'two_pair',
  'three_of_a_kind',
  'straight',
  'flush',
  'full_house',
  'four_of_a_kind',
  'straight_flush',
];

export interface HandValue {
  /**
   * Total ordering: a higher number beats a lower one and equal numbers tie.
   * `category index * 13^5 + five tie-break ranks in base 13`. Suits never
   * matter. Only compare hands made from the same number of cards.
   */
  rank: number;
  category: HandCategory;
  /** The cards that make the hand, most significant first (five once a flop is out). */
  cards: Card[];
  /** Plain English: "Pair of Kings", "Flush, Ace high". */
  description: string;
}

const CATEGORY_UNIT = 13 ** 5;

function pack(category: number, a: number, b: number, c: number, d: number, e: number): number {
  return category * CATEGORY_UNIT + (((a * 13 + b) * 13 + c) * 13 + d) * 13 + e;
}

/**
 * Strength of exactly five cards given as indices 0..51 (`cardIndex`).
 * Allocation-free; this is the core every other evaluation goes through.
 */
export function scoreFive(c0: number, c1: number, c2: number, c3: number, c4: number): number {
  let r0 = c0 >> 2;
  let r1 = c1 >> 2;
  let r2 = c2 >> 2;
  let r3 = c3 >> 2;
  let r4 = c4 >> 2;
  let t: number;
  // Sorting network: nine compare-and-swap steps put r0 >= r1 >= r2 >= r3 >= r4.
  if (r0 < r1) { t = r0; r0 = r1; r1 = t; }
  if (r3 < r4) { t = r3; r3 = r4; r4 = t; }
  if (r2 < r4) { t = r2; r2 = r4; r4 = t; }
  if (r2 < r3) { t = r2; r2 = r3; r3 = t; }
  if (r1 < r4) { t = r1; r1 = r4; r4 = t; }
  if (r0 < r3) { t = r0; r0 = r3; r3 = t; }
  if (r0 < r2) { t = r0; r0 = r2; r2 = t; }
  if (r1 < r3) { t = r1; r1 = r3; r3 = t; }
  if (r1 < r2) { t = r1; r1 = r2; r2 = t; }

  const s = c0 & 3;
  const flush = (c1 & 3) === s && (c2 & 3) === s && (c3 & 3) === s && (c4 & 3) === s;
  const equalPairs =
    (r0 === r1 ? 8 : 0) | (r1 === r2 ? 4 : 0) | (r2 === r3 ? 2 : 0) | (r3 === r4 ? 1 : 0);

  switch (equalPairs) {
    case 0b0000: {
      if (r0 - r4 === 4) return pack(flush ? 8 : 4, r0, 0, 0, 0, 0);
      // The wheel: A-5-4-3-2 plays as a five-high straight.
      if (r0 === 12 && r1 === 3) return pack(flush ? 8 : 4, 3, 0, 0, 0, 0);
      return pack(flush ? 5 : 0, r0, r1, r2, r3, r4);
    }
    case 0b1110: return pack(7, r0, r4, 0, 0, 0);
    case 0b0111: return pack(7, r1, r0, 0, 0, 0);
    case 0b1101: return pack(6, r0, r3, 0, 0, 0);
    case 0b1011: return pack(6, r2, r0, 0, 0, 0);
    case 0b1100: return pack(3, r0, r3, r4, 0, 0);
    case 0b0110: return pack(3, r1, r0, r4, 0, 0);
    case 0b0011: return pack(3, r2, r0, r1, 0, 0);
    case 0b1010: return pack(2, r0, r2, r4, 0, 0);
    case 0b1001: return pack(2, r0, r3, r2, 0, 0);
    case 0b0101: return pack(2, r1, r3, r0, 0, 0);
    case 0b1000: return pack(1, r0, r2, r3, r4, 0);
    case 0b0100: return pack(1, r1, r0, r3, r4, 0);
    case 0b0010: return pack(1, r2, r0, r1, r4, 0);
    case 0b0001: return pack(1, r3, r0, r1, r2, 0);
    default:
      throw new EngineError('invalid_card', 'five cards of one rank: the cards are not from a single deck');
  }
}

/** Rank groups ordered by (count desc, rank desc): [[count, rank], ...]. */
function rankGroups(indices: readonly number[]): [number, number][] {
  const counts = new Array<number>(13).fill(0);
  for (const index of indices) counts[index >> 2] = (counts[index >> 2] ?? 0) + 1;
  const groups: [number, number][] = [];
  for (let rank = 12; rank >= 0; rank--) {
    const count = counts[rank] ?? 0;
    if (count > 0) groups.push([count, rank]);
  }
  groups.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  return groups;
}

/** Strength of one to four cards: the "made hand so far" before there are five. */
function scorePartial(indices: readonly number[]): number {
  const groups = rankGroups(indices);
  const counts = groups.map((group) => group[0]);
  let category = 0;
  if (counts[0] === 4) category = 7;
  else if (counts[0] === 3) category = 3;
  else if (counts[0] === 2 && counts[1] === 2) category = 2;
  else if (counts[0] === 2) category = 1;
  const tie = [0, 0, 0, 0, 0];
  groups.forEach((group, i) => {
    if (i < 5) tie[i] = group[1];
  });
  return pack(category, tie[0] ?? 0, tie[1] ?? 0, tie[2] ?? 0, tie[3] ?? 0, tie[4] ?? 0);
}

function scoreIndices(indices: readonly number[]): number {
  if (indices.length === 5) {
    return scoreFive(
      indices[0] as number,
      indices[1] as number,
      indices[2] as number,
      indices[3] as number,
      indices[4] as number,
    );
  }
  if (indices.length >= 1 && indices.length <= 4) return scorePartial(indices);
  throw new EngineError('invalid_card', `cannot score ${indices.length} cards`);
}

const RANK_NAMES = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Jack', 'Queen', 'King', 'Ace'];
const RANK_PLURALS = ['Twos', 'Threes', 'Fours', 'Fives', 'Sixes', 'Sevens', 'Eights', 'Nines', 'Tens', 'Jacks', 'Queens', 'Kings', 'Aces'];

function decode(rank: number): { category: number; tie: number[] } {
  const category = Math.floor(rank / CATEGORY_UNIT);
  let rest = rank % CATEGORY_UNIT;
  const tie = [0, 0, 0, 0, 0];
  for (let i = 4; i >= 0; i--) {
    tie[i] = rest % 13;
    rest = Math.floor(rest / 13);
  }
  return { category, tie };
}

function describe(category: number, tie: readonly number[]): string {
  const name = (i: number): string => RANK_NAMES[tie[i] ?? 0] ?? '?';
  const plural = (i: number): string => RANK_PLURALS[tie[i] ?? 0] ?? '?';
  switch (category) {
    case 0: return `${name(0)} high`;
    case 1: return `Pair of ${plural(0)}`;
    case 2: return `Two Pair, ${plural(0)} and ${plural(1)}`;
    case 3: return `Three of a Kind, ${plural(0)}`;
    case 4: return `Straight, ${name(0)} high`;
    case 5: return `Flush, ${name(0)} high`;
    case 6: return `Full House, ${plural(0)} full of ${plural(1)}`;
    case 7: return `Four of a Kind, ${plural(0)}`;
    case 8: return tie[0] === 12 ? 'Royal Flush' : `Straight Flush, ${name(0)} high`;
    default: throw new EngineError('invariant', `unknown hand category ${category}`);
  }
}

/** Orders the used cards most significant first (pairs before kickers; the ace last in a wheel). */
function orderUsed(indices: readonly number[], category: number, tie: readonly number[]): Card[] {
  const counts = new Array<number>(13).fill(0);
  for (const index of indices) counts[index >> 2] = (counts[index >> 2] ?? 0) + 1;
  const isWheel = (category === 4 || category === 8) && tie[0] === 3;
  const weight = (index: number): number => {
    const rank = index >> 2;
    const effectiveRank = isWheel && rank === 12 ? -1 : rank;
    return (counts[rank] ?? 0) * 1000 + effectiveRank * 10 + (index & 3);
  };
  return [...indices].sort((a, b) => weight(b) - weight(a)).map(cardFromIndex);
}

function toValue(indices: readonly number[], rank: number): HandValue {
  const { category, tie } = decode(rank);
  return {
    rank,
    category: HAND_CATEGORIES[category] as HandCategory,
    cards: orderUsed(indices, category, tie),
    description: describe(category, tie),
  };
}

/** Calls `visit` with every k-card subset of `items`, in index order. */
function forEachCombination(items: readonly number[], k: number, visit: (combo: number[]) => void): void {
  const combo: number[] = [];
  const walk = (start: number): void => {
    if (combo.length === k) {
      visit(combo);
      return;
    }
    for (let i = start; i <= items.length - (k - combo.length); i++) {
      combo.push(items[i] as number);
      walk(i + 1);
      combo.pop();
    }
  };
  walk(0);
}

function toIndices(cards: readonly Card[]): number[] {
  return cards.map(cardIndex);
}

/** Evaluates exactly five cards. */
export function evaluateFive(cards: readonly Card[]): HandValue {
  if (cards.length !== 5) throw new EngineError('invalid_card', 'evaluateFive needs exactly five cards');
  assertDistinctCards(cards, 'evaluateFive');
  const indices = toIndices(cards);
  return toValue(indices, scoreIndices(indices));
}

/** Best five-card hand from any five or more cards (Hold'em rule: any five). */
export function evaluateBest(cards: readonly Card[]): HandValue {
  if (cards.length < 5) throw new EngineError('invalid_card', 'evaluateBest needs at least five cards');
  assertDistinctCards(cards, 'evaluateBest');
  const indices = toIndices(cards);
  let bestRank = -1;
  let best: number[] = [];
  forEachCombination(indices, 5, (combo) => {
    const rank = scoreIndices(combo);
    if (rank > bestRank) {
      bestRank = rank;
      best = [...combo];
    }
  });
  return toValue(best, bestRank);
}

function assertBoardLength(board: readonly Card[]): void {
  if (board.length !== 0 && (board.length < 3 || board.length > 5)) {
    throw new EngineError('invalid_card', 'a board has 0, 3, 4 or 5 cards');
  }
}

/**
 * Hold'em: the best five of the two hole cards and the board, using two, one
 * or none of the hole cards. Before the flop it is the made hand of the two
 * hole cards (a pair or high card).
 */
export function evaluateHoldem(hole: readonly Card[], board: readonly Card[]): HandValue {
  if (hole.length !== 2) throw new EngineError('invalid_card', "Hold'em needs exactly two hole cards");
  assertBoardLength(board);
  const all = [...hole, ...board];
  assertDistinctCards(all, 'evaluateHoldem');
  if (all.length < 5) {
    const indices = toIndices(all);
    return toValue(indices, scoreIndices(indices));
  }
  return evaluateBest(all);
}

/**
 * Four-card Omaha: exactly two of the four hole cards plus exactly three board
 * cards. Before the flop it is the best two-card hand among the hole cards.
 */
export function evaluateOmaha(hole: readonly Card[], board: readonly Card[]): HandValue {
  if (hole.length !== 4) throw new EngineError('invalid_card', 'Omaha needs exactly four hole cards');
  assertBoardLength(board);
  assertDistinctCards([...hole, ...board], 'evaluateOmaha');
  const holeIndices = toIndices(hole);
  const boardIndices = toIndices(board);
  let bestRank = -1;
  let best: number[] = [];
  forEachCombination(holeIndices, 2, (two) => {
    if (boardIndices.length === 0) {
      const rank = scoreIndices(two);
      if (rank > bestRank) {
        bestRank = rank;
        best = [...two];
      }
      return;
    }
    forEachCombination(boardIndices, 3, (three) => {
      const five = [...two, ...three];
      const rank = scoreIndices(five);
      if (rank > bestRank) {
        bestRank = rank;
        best = five;
      }
    });
  });
  return toValue(best, bestRank);
}

/** Evaluates a hand under the rules of `game`. Works on a partial board (0, 3, 4 or 5 cards). */
export function evaluateHand(game: Game, hole: readonly Card[], board: readonly Card[]): HandValue {
  return game === 'PLO4' ? evaluateOmaha(hole, board) : evaluateHoldem(hole, board);
}

/** Positive when `a` beats `b`, negative when it loses, zero for a tie. */
export function compareHands(a: HandValue, b: HandValue): number {
  return a.rank - b.rank;
}

/** The "hand strength" label for a player's own cards and the visible board. */
export function handStrength(game: Game, hole: readonly Card[], board: readonly Card[]): string {
  return evaluateHand(game, hole, board).description;
}
