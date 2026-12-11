import { describe, expect, it } from 'vitest';
import { EngineError, createDeck, redactEvents, viewFor } from '../src/index';
import type { HandConfig } from '../src/index';
import { NLH, play, riggedDeck, stacks, start } from './helpers';
import { findAllLeaks, findLeaks, visibleCards } from './leaks';

const RIT: HandConfig = { ...NLH, runItTwice: { mode: 'prompt' } };

describe('viewFor', () => {
  it("shows a player their own cards, legal actions and hand strength, and nobody else's cards", () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc 8s');
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0, deck });
    const mine = viewFor(state, 0);
    expect(mine.you).toMatchObject({ seat: 0, holeCards: ['As', 'Ah'], handStrength: ['Pair of Aces'], ritChoice: null });
    expect(mine.you?.legalActions).toMatchObject({ seat: 0, call: 10 });
    expect(mine.toAct).toBe(0);
    expect(mine.seats).toEqual([
      { seat: 0, stack: 1000, streetBet: 0, folded: false, allIn: false, hasCards: true, shownCards: null },
      { seat: 1, stack: 995, streetBet: 5, folded: false, allIn: false, hasCards: true, shownCards: null },
      { seat: 2, stack: 990, streetBet: 10, folded: false, allIn: false, hasCards: true, shownCards: null },
    ]);
    expect(mine.potTotal).toBe(15);
    expect(mine.pots).toEqual([]);

    const other = viewFor(state, 1);
    expect(other.you?.holeCards).toEqual(['Kd', 'Kc']);
    // Not this seat's turn: no legal actions.
    expect(other.you?.legalActions).toBeNull();
    const text = JSON.stringify(other);
    expect(text).not.toContain('"As"');
    expect(text).not.toContain('"7d"');
    // The undealt flop is nowhere in any view.
    expect(text).not.toContain('"3s"');
  });

  it('a spectator and a seat not in the hand get the public view only', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    for (const viewer of ['spectator', 7] as const) {
      const view = viewFor(state, viewer);
      expect(view.you).toBeNull();
      expect(JSON.stringify(view)).not.toMatch(/"[2-9TJQKA][cdhs]"/);
    }
    expect(() => viewFor(state, -1)).toThrow(EngineError);
    expect(() => viewFor(state, 'admin' as 'spectator')).toThrow(EngineError);
  });

  it('never contains the deck, in any phase', () => {
    const deck = createDeck();
    let state = start({ seats: stacks(1000, 1000, 1000), button: 0, deck });
    const steps = ['0 call', '1 call', '2 check', '1 check', '2 check', '0 check', '1 check', '2 check', '0 check', '1 check', '2 check', '0 check'];
    expect(findAllLeaks(state)).toEqual([]);
    for (const step of steps) {
      state = play(state, step);
      expect(findAllLeaks(state)).toEqual([]);
      const view = viewFor(state, 1);
      expect(Object.keys(view)).not.toContain('deck');
      expect(Object.keys(view)).not.toContain('events');
    }
    expect(state.phase).toBe('complete');
  });

  it('hand strength follows the visible board and disappears on a fold', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, 'Ad 4h 9d Jc 8s');
    const flop = play(start({ seats: stacks(1000, 1000, 1000), button: 0, deck }), '0 call', '1 call', '2 check');
    expect(viewFor(flop, 0).you?.handStrength).toEqual(['Three of a Kind, Aces']);
    expect(viewFor(flop, 2).you?.handStrength).toEqual(['Ace high']);
    const folded = play(flop, '1 bet 50', '2 fold');
    expect(viewFor(folded, 2).you).toMatchObject({ holeCards: ['7d', '2c'], handStrength: null });
    expect(viewFor(folded, 0).seats.find((seat) => seat.seat === 2)).toMatchObject({ folded: true, hasCards: false, shownCards: null });
  });

  it('folded cards are never revealed, even after a showdown between the others', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc 8s');
    const state = play(
      start({ seats: stacks(1000, 1000, 1000), button: 0, deck }),
      '0 call', '1 call', '2 check', '1 bet 50', '2 fold', '0 call', '1 check', '0 check', '1 check', '0 check',
    );
    expect(state.phase).toBe('complete');
    expect(findAllLeaks(state)).toEqual([]);
    expect(JSON.stringify([viewFor(state, 0), redactEvents(state.events, 0)])).not.toContain('"7d"');
    // Seat 1 showed first and seat 0 won, so both are public now.
    expect(visibleCards(state, 'spectator')).toEqual(new Set(['3s', '4h', '9d', 'Jc', '8s', 'As', 'Ah', 'Kd', 'Kc']));
    expect(viewFor(state, 'spectator').seats.map((seat) => seat.shownCards)).toEqual([['As', 'Ah'], ['Kd', 'Kc'], null]);
  });

  it('second-run cards are not visible before they are dealt', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, '3s 4h 9d Jc 8s Kh 2d');
    const prompt = play(start({ config: RIT, seats: stacks(500, 500), button: 0, deck }), '0 call', '1 check', '1 allIn', '0 call');
    expect(prompt.phase).toBe('rit_prompt');
    expect(findAllLeaks(prompt)).toEqual([]);
    const text = JSON.stringify([viewFor(prompt, 0), redactEvents(prompt.events, 0)]);
    for (const hidden of ['Jc', '8s', 'Kh', '2d']) expect(text).not.toContain(`"${hidden}"`);
    // Both hands are face up to everyone at this point.
    expect(viewFor(prompt, 'spectator').seats.map((seat) => seat.shownCards)).toEqual([['As', 'Ah'], ['Kd', 'Kc']]);
    expect(findAllLeaks(play(prompt, '0 twice', '1 twice'))).toEqual([]);
  });

  it('a finished hand shows the result and no legal actions', () => {
    const state = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 fold', '1 fold');
    const view = viewFor(state, 2);
    expect(view.phase).toBe('complete');
    expect(view.toAct).toBeNull();
    expect(view.you?.legalActions).toBeNull();
    expect(view.result).toEqual(state.result);
    expect(view.potTotal).toBe(0);
    expect(view.seats.find((seat) => seat.seat === 2)?.stack).toBe(1005);
  });

  it('the leak detector itself catches a leak', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    // Sanity check of the test tool: looking at the raw private state as seat 0 would be a leak.
    const raw = JSON.stringify(state);
    const allowed = visibleCards(state, 0);
    const leaked = [...raw.matchAll(/"([2-9TJQKA][cdhs])"/g)].filter((match) => !allowed.has(match[1] as never));
    expect(leaked.length).toBeGreaterThan(0);
    expect(findLeaks(state, 0)).toEqual([]);
  });
});

describe('redactEvents', () => {
  it("blanks other players' hole cards and keeps the event so the client can draw card backs", () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    const mine = redactEvents(state.events, 1).filter((event) => event.type === 'hole_cards');
    expect(mine).toHaveLength(3);
    expect(mine.map((event) => (event.type === 'hole_cards' ? [event.seat, event.count, event.cards !== null] : null))).toEqual([
      [1, 2, true],
      [2, 2, false],
      [0, 2, false],
    ]);
    const spectator = redactEvents(state.events, 'spectator').filter((event) => event.type === 'hole_cards');
    expect(spectator.every((event) => event.type === 'hole_cards' && event.cards === null)).toBe(true);
  });

  it('does not change the stored events', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    const before = JSON.stringify(state.events);
    redactEvents(state.events, 'spectator');
    expect(JSON.stringify(state.events)).toBe(before);
  });
});
