import type { Card, GameType } from '@poker/protocol';

/**
 * Hand strength and chances, worked out on the phone for the hand replayer. It only ever sees
 * cards the server already let this viewer see, and it decides nothing: who won a hand is the
 * server's record. This is for showing how a hand stood at each moment.
 */
const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
const UNIT = 13 ** 5;

export const HAND_NAMES = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'] as const;

/** A card as a number 0 to 51: rank times four plus suit. Minus one for anything that is not a card. */
export function cardNumber(card: Card): number {
  const rank = RANKS.indexOf(card[0] ?? '');
  const suit = SUITS.indexOf(card[1] ?? '');
  return rank < 0 || suit < 0 || card.length !== 2 ? -1 : rank * 4 + suit;
}

const counts = new Int8Array(13);

/** How strong five cards are: a higher number wins, equal numbers tie. Its whole part over 13^5 is the category. */
export function scoreFive(a: number, b: number, c: number, d: number, e: number): number {
  const ranks = [a >> 2, b >> 2, c >> 2, d >> 2, e >> 2];
  const flush = (a & 3) === (b & 3) && (a & 3) === (c & 3) && (a & 3) === (d & 3) && (a & 3) === (e & 3);
  counts.fill(0);
  for (const rank of ranks) counts[rank]! += 1;
  // Most of a kind first, then the higher rank.
  ranks.sort((x, y) => (counts[y]! - counts[x]!) || (y - x));
  const top = counts[ranks[0]!]!;
  const second = counts[ranks[4]!]! === top ? top : counts[ranks[top]!]!;
  let straightHigh = -1;
  if (top === 1) {
    if (ranks[0]! - ranks[4]! === 4) straightHigh = ranks[0]!;
    else if (ranks[0] === 12 && ranks[1] === 3) straightHigh = 3; // The wheel: ace plays low.
  }
  const category = straightHigh >= 0 ? (flush ? 8 : 4)
    : top === 4 ? 7
      : top === 3 ? (second === 2 ? 6 : 3)
        : flush ? 5
          : top === 2 ? (second === 2 ? 2 : 1)
            : 0;
  if (straightHigh >= 0) return category * UNIT + straightHigh * 13 ** 4;
  return category * UNIT + (((ranks[0]! * 13 + ranks[1]!) * 13 + ranks[2]!) * 13 + ranks[3]!) * 13 + ranks[4]!;
}

/** The best five-card score a player can make. Hold'em: any five of the seven. Omaha: exactly two from the hand and three from the board. */
export function bestScore(game: GameType, hole: readonly number[], board: readonly number[]): number {
  let best = -1;
  if (game === 'PLO4') {
    for (let i = 0; i < hole.length - 1; i += 1) for (let j = i + 1; j < hole.length; j += 1) {
      for (let x = 0; x < board.length - 2; x += 1) for (let y = x + 1; y < board.length - 1; y += 1) for (let z = y + 1; z < board.length; z += 1) {
        const score = scoreFive(hole[i]!, hole[j]!, board[x]!, board[y]!, board[z]!);
        if (score > best) best = score;
      }
    }
    return best;
  }
  const all = [...hole, ...board];
  const n = all.length;
  for (let i = 0; i < n - 4; i += 1) for (let j = i + 1; j < n - 3; j += 1) for (let k = j + 1; k < n - 2; k += 1) {
    for (let l = k + 1; l < n - 1; l += 1) for (let m = l + 1; m < n; m += 1) {
      const score = scoreFive(all[i]!, all[j]!, all[k]!, all[l]!, all[m]!);
      if (score > best) best = score;
    }
  }
  return best;
}

/** What a player holds right now, in a word or two ("Two pair"), or null before the flop. */
export function handName(game: GameType, hole: readonly Card[], board: readonly Card[]): string | null {
  const mine = hole.map(cardNumber);
  const shared = board.map(cardNumber);
  if (shared.length < 3 || mine.length < 2 || [...mine, ...shared].some((c) => c < 0)) return null;
  return HAND_NAMES[Math.floor(bestScore(game, mine, shared) / UNIT)] ?? null;
}

/** A small repeatable random number generator, so the same hand always shows the same figures. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How many made-up run-outs stand in for every possible one when there are too many to count. */
const SAMPLES = 1500;

/**
 * Each hand's share of the pot on average, over every way the rest of the board can come, as
 * fractions that add up to one. A tie counts as an equal share. With one or two cards to come
 * every run-out is counted; with more, a fixed set of random run-outs is used, so the figure is
 * close rather than exact. Null when the cards do not make sense (too few hands, a card twice).
 */
export function winChances(game: GameType, hands: readonly (readonly Card[])[], board: readonly Card[]): number[] | null {
  const holes = hands.map((hand) => hand.map(cardNumber));
  const shared = board.map(cardNumber);
  const known = [...holes.flat(), ...shared];
  const holeCount = game === 'PLO4' ? 4 : 2;
  if (hands.length < 2 || shared.length > 5 || holes.some((h) => h.length !== holeCount)) return null;
  if (known.some((c) => c < 0) || new Set(known).size !== known.length) return null;

  const deck: number[] = [];
  for (let card = 0; card < 52; card += 1) if (!known.includes(card)) deck.push(card);
  const wins = new Array<number>(hands.length).fill(0);
  let total = 0;
  const full = [...shared, 0, 0, 0, 0, 0].slice(0, 5);
  const settle = () => {
    let best = -1; let winners = 0;
    const scores = holes.map((hole) => bestScore(game, hole, full));
    for (const score of scores) { if (score > best) { best = score; winners = 1; } else if (score === best) winners += 1; }
    scores.forEach((score, i) => { if (score === best) wins[i]! += 1 / winners; });
    total += 1;
  };

  const need = 5 - shared.length;
  if (need === 0) settle();
  else if (need === 1) for (const card of deck) { full[4] = card; settle(); }
  else if (need === 2) {
    for (let i = 0; i < deck.length - 1; i += 1) for (let j = i + 1; j < deck.length; j += 1) { full[3] = deck[i]!; full[4] = deck[j]!; settle(); }
  } else {
    const random = generator(known.reduce((seed, card) => (seed * 53 + card + 1) >>> 0, 7));
    for (let run = 0; run < SAMPLES; run += 1) {
      // Draw the cards to come from the top of a partly shuffled deck.
      for (let i = 0; i < need; i += 1) {
        const j = i + Math.floor(random() * (deck.length - i));
        const swap = deck[i]!; deck[i] = deck[j]!; deck[j] = swap;
        full[shared.length + i] = deck[i]!;
      }
      settle();
    }
  }
  return wins.map((won) => won / total);
}
