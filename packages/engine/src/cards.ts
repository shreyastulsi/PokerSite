import { EngineError } from './errors';
import type { Card, Rank, Suit } from './types';

export const RANKS: readonly Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
export const SUITS: readonly Suit[] = ['c', 'd', 'h', 's'];
export const DECK_SIZE = 52;

const RANK_CHARS = '23456789TJQKA';
const SUIT_CHARS = 'cdhs';

/** The 52 cards in a fixed order: 2c 2d 2h 2s 3c ... As. Not shuffled. */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const rank of RANKS) {
    for (const suit of SUITS) deck.push(`${rank}${suit}`);
  }
  return deck;
}

export function isCard(value: unknown): value is Card {
  return (
    typeof value === 'string' &&
    value.length === 2 &&
    RANK_CHARS.includes(value.charAt(0)) &&
    SUIT_CHARS.includes(value.charAt(1))
  );
}

/** 0 for a deuce up to 12 for an ace. */
export function rankIndex(card: Card): number {
  return RANK_CHARS.indexOf(card.charAt(0));
}

/** 0..3 for clubs, diamonds, hearts, spades. Suits never rank against each other. */
export function suitIndex(card: Card): number {
  return SUIT_CHARS.indexOf(card.charAt(1));
}

/** A number 0..51: `rankIndex * 4 + suitIndex`. */
export function cardIndex(card: Card): number {
  if (!isCard(card)) throw new EngineError('invalid_card', `not a card: ${String(card)}`);
  return rankIndex(card) * 4 + suitIndex(card);
}

export function cardFromIndex(index: number): Card {
  if (!Number.isInteger(index) || index < 0 || index >= DECK_SIZE) {
    throw new EngineError('invalid_card', `not a card index: ${index}`);
  }
  return `${RANK_CHARS.charAt(index >> 2)}${SUIT_CHARS.charAt(index & 3)}` as Card;
}

/** Throws unless `cards` are all valid and all different. */
export function assertDistinctCards(cards: readonly Card[], label: string): void {
  const seen = new Set<string>();
  for (const card of cards) {
    if (!isCard(card)) throw new EngineError('invalid_card', `${label}: not a card: ${String(card)}`);
    if (seen.has(card)) throw new EngineError('invalid_card', `${label}: duplicate card ${card}`);
    seen.add(card);
  }
}

/** Throws unless `deck` is exactly the 52 different cards. */
export function assertValidDeck(deck: readonly Card[]): void {
  if (!Array.isArray(deck) || deck.length !== DECK_SIZE) {
    throw new EngineError('invalid_deck', `a deck must hold exactly ${DECK_SIZE} cards`);
  }
  const seen = new Set<string>();
  for (const card of deck) {
    if (!isCard(card)) throw new EngineError('invalid_deck', `not a card: ${String(card)}`);
    if (seen.has(card)) throw new EngineError('invalid_deck', `duplicate card in deck: ${card}`);
    seen.add(card);
  }
}

/**
 * Returns a uniformly shuffled 52-card deck.
 *
 * `randomInt(n)` must return a uniform integer in [0, n). The engine never
 * creates randomness itself; the server passes a cryptographic source that
 * uses rejection sampling (for example Node's `crypto.randomInt`). This is a
 * Fisher-Yates shuffle: position i is swapped only with itself or an earlier
 * position, and exactly 51 draws are made (n = 52, 51, ... 2), so every one of
 * the 52! orders is equally likely when `randomInt` is uniform.
 */
export function shuffleDeck(randomInt: (n: number) => number): Card[] {
  const deck = createDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    if (!Number.isInteger(j) || j < 0 || j > i) {
      throw new EngineError('invalid_deck', `randomInt(${i + 1}) returned ${String(j)}, outside [0, ${i + 1})`);
    }
    const a = deck[i] as Card;
    deck[i] = deck[j] as Card;
    deck[j] = a;
  }
  return deck;
}

/**
 * A full deck that starts with `top` (in that order) followed by every other
 * card in `createDeck()` order. For tests and replays that need known cards.
 */
export function deckFromTop(top: readonly Card[]): Card[] {
  assertDistinctCards(top, 'deckFromTop');
  const used = new Set<string>(top);
  return [...top, ...createDeck().filter((card) => !used.has(card))];
}
