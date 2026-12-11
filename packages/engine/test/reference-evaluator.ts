/**
 * An independent hand evaluator used only to cross-check the engine's.
 * It shares no code with src/evaluate.ts and works a different way: it builds
 * a rank histogram and compares hands as arrays, where the engine uses a
 * sorting network and a packed number.
 */

const RANK_ORDER = '23456789TJQKA';

export interface ReferenceValue {
  category: number;
  /** Category first, then tie-breakers; compare element by element. */
  key: number[];
}

export function referenceFive(cards: readonly string[]): ReferenceValue {
  if (cards.length !== 5) throw new Error('referenceFive needs five cards');
  const ranks = cards.map((card) => RANK_ORDER.indexOf(card.charAt(0)));
  const suits = new Set(cards.map((card) => card.charAt(1)));
  const histogram = new Map<number, number>();
  for (const rank of ranks) histogram.set(rank, (histogram.get(rank) ?? 0) + 1);
  const groups = [...histogram.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const shape = groups.map((group) => group[1]).join('');
  const byGroup = groups.map((group) => group[0]);
  const flush = suits.size === 1;
  const distinct = [...histogram.keys()].sort((a, b) => b - a);
  let straightHigh = -1;
  if (distinct.length === 5) {
    if ((distinct[0] as number) - (distinct[4] as number) === 4) straightHigh = distinct[0] as number;
    else if (distinct.join(',') === '12,3,2,1,0') straightHigh = 3;
  }
  if (straightHigh >= 0 && flush) return { category: 8, key: [8, straightHigh] };
  if (shape === '41') return { category: 7, key: [7, ...byGroup] };
  if (shape === '32') return { category: 6, key: [6, ...byGroup] };
  if (flush) return { category: 5, key: [5, ...byGroup] };
  if (straightHigh >= 0) return { category: 4, key: [4, straightHigh] };
  if (shape === '311') return { category: 3, key: [3, ...byGroup] };
  if (shape === '221') return { category: 2, key: [2, ...byGroup] };
  if (shape === '2111') return { category: 1, key: [1, ...byGroup] };
  return { category: 0, key: [0, ...byGroup] };
}

export function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? -1) - (b[i] ?? -1);
    if (difference !== 0) return difference;
  }
  return 0;
}

function combinations<T>(items: readonly T[], size: number): T[][] {
  if (size === 0) return [[]];
  if (items.length < size) return [];
  const [first, ...rest] = items;
  const withFirst = combinations(rest, size - 1).map((combo) => [first as T, ...combo]);
  return [...withFirst, ...combinations(rest, size)];
}

/** Best five of any number of cards, by brute force. */
export function referenceBest(cards: readonly string[]): ReferenceValue {
  let best: ReferenceValue | null = null;
  for (const five of combinations(cards, 5)) {
    const value = referenceFive(five);
    if (best === null || compareKeys(value.key, best.key) > 0) best = value;
  }
  if (best === null) throw new Error('referenceBest needs at least five cards');
  return best;
}

/** Omaha by brute force: exactly two hole cards and exactly three board cards. */
export function referenceOmaha(hole: readonly string[], board: readonly string[]): ReferenceValue {
  let best: ReferenceValue | null = null;
  for (const two of combinations(hole, 2)) {
    for (const three of combinations(board, 3)) {
      const value = referenceFive([...two, ...three]);
      if (best === null || compareKeys(value.key, best.key) > 0) best = value;
    }
  }
  if (best === null) throw new Error('referenceOmaha needs four hole cards and three or more board cards');
  return best;
}
