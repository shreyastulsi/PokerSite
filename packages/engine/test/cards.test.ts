import { describe, expect, it } from 'vitest';
import { EngineError, assertValidDeck, createDeck, deckFromTop, shuffleDeck } from '../src/index';
import { seededRandomInt } from './helpers';

describe('deck', () => {
  it('has 52 different cards', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(52);
    expect(new Set(deck).size).toBe(52);
    expect(deck[0]).toBe('2c');
    expect(deck[51]).toBe('As');
    expect(() => assertValidDeck(deck)).not.toThrow();
  });

  it('rejects a short deck, a duplicate and a non-card', () => {
    expect(() => assertValidDeck(createDeck().slice(1))).toThrow(EngineError);
    const duplicate = createDeck();
    duplicate[1] = duplicate[0] as (typeof duplicate)[number];
    expect(() => assertValidDeck(duplicate)).toThrow(/duplicate/);
    const bad = createDeck() as string[];
    bad[5] = '1x';
    expect(() => assertValidDeck(bad as ReturnType<typeof createDeck>)).toThrow(/not a card/);
  });

  it('deckFromTop puts the given cards first and keeps the deck complete', () => {
    const deck = deckFromTop(['As', 'Kd', '2c']);
    expect(deck.slice(0, 3)).toEqual(['As', 'Kd', '2c']);
    expect(() => assertValidDeck(deck)).not.toThrow();
    expect(() => deckFromTop(['As', 'As'])).toThrow(EngineError);
  });
});

describe('shuffleDeck', () => {
  it('returns a permutation of the deck and is deterministic for a given source', () => {
    const a = shuffleDeck(seededRandomInt(1));
    const b = shuffleDeck(seededRandomInt(1));
    const c = shuffleDeck(seededRandomInt(2));
    expect(() => assertValidDeck(a)).not.toThrow();
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
  });

  it('asks for exactly 51 draws with bounds 52 down to 2 (Fisher-Yates)', () => {
    const bounds: number[] = [];
    shuffleDeck((n) => {
      bounds.push(n);
      return 0;
    });
    expect(bounds).toEqual(Array.from({ length: 51 }, (_, i) => 52 - i));
  });

  it('leaves the deck in order when every draw picks the last position', () => {
    expect(shuffleDeck((n) => n - 1)).toEqual(createDeck());
  });

  it('rejects a random source that goes out of range or returns a fraction', () => {
    expect(() => shuffleDeck((n) => n)).toThrow(EngineError);
    expect(() => shuffleDeck(() => -1)).toThrow(EngineError);
    expect(() => shuffleDeck(() => 0.5)).toThrow(EngineError);
    expect(() => shuffleDeck(() => Number.NaN)).toThrow(EngineError);
  });

  it('reaches every arrangement of a small deck equally often (exhaustive check of the algorithm)', () => {
    // Fisher-Yates on n items makes n-1 draws with bounds n, n-1, ... 2. Enumerating every possible
    // sequence of draws for the last four positions must give each of the 4! = 24 orders exactly once.
    // shuffleDeck always shuffles 52 cards, so fix the first 48 draws to "no swap" and enumerate the rest.
    const seen = new Map<string, number>();
    for (let a = 0; a < 4; a++) {
      for (let b = 0; b < 3; b++) {
        for (let c = 0; c < 2; c++) {
          const draws = [a, b, c];
          const deck = shuffleDeck((n) => (n > 4 ? n - 1 : (draws[4 - n] as number)));
          const key = deck.slice(0, 4).join(' ');
          seen.set(key, (seen.get(key) ?? 0) + 1);
          expect(deck.slice(4)).toEqual(createDeck().slice(4));
        }
      }
    }
    expect(seen.size).toBe(24);
    expect([...seen.values()].every((count) => count === 1)).toBe(true);
  });

  it('puts each card in each position about equally often', () => {
    const randomInt = seededRandomInt(20261211);
    const trials = 20000;
    const firstPosition = new Map<string, number>();
    const lastPosition = new Map<string, number>();
    for (let i = 0; i < trials; i++) {
      const deck = shuffleDeck(randomInt);
      firstPosition.set(deck[0] as string, (firstPosition.get(deck[0] as string) ?? 0) + 1);
      lastPosition.set(deck[51] as string, (lastPosition.get(deck[51] as string) ?? 0) + 1);
    }
    const expected = trials / 52;
    for (const counts of [firstPosition, lastPosition]) {
      expect(counts.size).toBe(52);
      let chiSquare = 0;
      for (const count of counts.values()) chiSquare += (count - expected) ** 2 / expected;
      // 51 degrees of freedom: the 99.9th percentile is about 87.
      expect(chiSquare).toBeLessThan(87);
    }
  });
});
