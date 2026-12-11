import { describe, expect, it } from 'vitest';
import { EngineError, createDeck, legalActions, startHand } from '../src/index';
import type { HandConfig } from '../src/index';
import { NLH, eventsOf, netOf, play, riggedDeck, stackOf, stacks, start } from './helpers';

describe('blinds and first to act', () => {
  it('three-handed: seat left of the button is the small blind, next is the big blind, button acts first', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    expect(eventsOf(state, 'posted')).toEqual([
      { type: 'posted', seat: 1, kind: 'sb', amount: 5, live: true, allIn: false },
      { type: 'posted', seat: 2, kind: 'bb', amount: 10, live: true, allIn: false },
    ]);
    expect(state.smallBlindSeat).toBe(1);
    expect(state.bigBlindSeat).toBe(2);
    expect(state.phase).toBe('preflop');
    expect(state.toAct).toBe(0);
    expect(legalActions(state)).toMatchObject({ seat: 0, check: false, call: 10, raise: { min: 20, max: 1000 }, pot: 15 });
  });

  it('after the flop the first live seat left of the button acts first', () => {
    const state = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 call', '1 call', '2 check');
    expect(state.phase).toBe('flop');
    expect(state.boards[0]).toHaveLength(3);
    expect(state.toAct).toBe(1);
    expect(play(state, '1 check').toAct).toBe(2);
    expect(play(state, '1 check', '2 check').toAct).toBe(0);
  });

  it('heads-up: the button posts the small blind, acts first before the flop and last after it', () => {
    const state = start({ seats: stacks(1000, 1000), button: 0 });
    expect(state.smallBlindSeat).toBe(0);
    expect(state.bigBlindSeat).toBe(1);
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount])).toEqual([
      [0, 'sb', 5],
      [1, 'bb', 10],
    ]);
    expect(state.toAct).toBe(0);
    expect(legalActions(state)).toMatchObject({ call: 5, raise: { min: 20, max: 1000 } });

    const afterCall = play(state, '0 call');
    // The big blind has the option.
    expect(afterCall.toAct).toBe(1);
    expect(legalActions(afterCall)).toMatchObject({ check: true, call: null, raise: { min: 20, max: 1000 } });

    const flop = play(afterCall, '1 check');
    expect(flop.phase).toBe('flop');
    expect(flop.toAct).toBe(1);
    expect(play(flop, '1 check').toAct).toBe(0);
  });

  it('heads-up with the button on the other seat', () => {
    const state = start({ seats: stacks(1000, 1000), button: 1 });
    expect(state.smallBlindSeat).toBe(1);
    expect(state.bigBlindSeat).toBe(0);
    expect(state.toAct).toBe(1);
  });

  it('deals hole cards one at a time clockwise from the left of the button', () => {
    const deck = createDeck();
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0, deck });
    // Order of dealing is seat 1, seat 2, seat 0.
    expect(state.seats.find((s) => s.seat === 1)?.holeCards).toEqual([deck[0], deck[3]]);
    expect(state.seats.find((s) => s.seat === 2)?.holeCards).toEqual([deck[1], deck[4]]);
    expect(state.seats.find((s) => s.seat === 0)?.holeCards).toEqual([deck[2], deck[5]]);
    expect(state.deckPos).toBe(6);
    const flop = play(state, '0 call', '1 call', '2 check');
    // No burn cards: the flop is the next three cards.
    expect(flop.boards[0]).toEqual([deck[6], deck[7], deck[8]]);
    const turn = play(flop, '1 check', '2 check', '0 check');
    expect(turn.boards[0]?.[3]).toBe(deck[9]);
  });

  it('a walk: everyone folds to the big blind, who gets the uncalled part back and wins the small blind', () => {
    const state = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 fold', '1 fold');
    expect(state.phase).toBe('complete');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 2, amount: 5 }]);
    expect(state.result?.endedBy).toBe('fold');
    expect(state.result?.pots).toEqual([{ index: 0, amount: 10, eligible: [2] }]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([0, -5, 5]);
    expect(state.result?.shown).toEqual([]);
  });

  it('a short big blind is all-in for less, but others still call and raise against the full big blind', () => {
    const state = start({ seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 1000 }, { seat: 2, stack: 6 }], button: 0 });
    expect(eventsOf(state, 'posted')[1]).toEqual({ type: 'posted', seat: 2, kind: 'bb', amount: 6, live: true, allIn: true });
    expect(legalActions(state)).toMatchObject({ seat: 0, call: 10, raise: { min: 20, max: 1000 } });
    const done = play(state, '0 call', '1 fold');
    // Seat 0 put in 10 against an all-in of 6: 4 comes back, and the board is run out.
    expect(eventsOf(done, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 4 }]);
    expect(done.phase).toBe('complete');
    expect(done.result?.pots).toEqual([{ index: 0, amount: 17, eligible: [0, 2] }]);
    expect(done.boards[0]).toHaveLength(5);
  });

  it('heads-up against a short big blind the small blind is asked only for what can be matched', () => {
    const state = start({ seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 6 }], button: 0 });
    expect(state.toAct).toBe(0);
    expect(legalActions(state)).toMatchObject({ call: 1, raise: null, allIn: null, check: false });
    const done = play(state, '0 call');
    expect(done.phase).toBe('complete');
    expect(done.result?.pots).toEqual([{ index: 0, amount: 12, eligible: [0, 1] }]);
    expect(eventsOf(done, 'uncalled_returned')).toEqual([]);
  });

  it('heads-up, big blind all-in for less than the small blind: no decision, the excess is returned, cards are run out', () => {
    const { state, events } = startHand({
      handId: 'h',
      config: NLH,
      seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 3 }],
      button: 0,
      deck: createDeck(),
    });
    expect(state.phase).toBe('complete');
    expect(events.filter((e) => e.type === 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 2 }]);
    expect(state.result?.pots).toEqual([{ index: 0, amount: 6, eligible: [0, 1] }]);
    expect(state.result?.endedBy).toBe('showdown');
    expect(stackOf(state, 0) + stackOf(state, 1)).toBe(1003);
  });

  it('a short small blind is all-in for less', () => {
    const state = start({ seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 3 }, { seat: 2, stack: 1000 }], button: 0 });
    expect(eventsOf(state, 'posted')[0]).toEqual({ type: 'posted', seat: 1, kind: 'sb', amount: 3, live: true, allIn: true });
    const done = play(state, '0 fold');
    // Big blind and the all-in small blind: 7 of the big blind's 10 is uncalled.
    expect(eventsOf(done, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 2, amount: 7 }]);
    expect(done.result?.pots).toEqual([{ index: 0, amount: 6, eligible: [1, 2] }]);
  });

  it('a dead small blind: nobody posts it and the hand plays on', () => {
    const state = start({
      seats: [{ seat: 0, stack: 1000 }, { seat: 2, stack: 1000 }, { seat: 3, stack: 1000 }],
      button: 0,
      smallBlindSeat: 1,
      bigBlindSeat: 2,
    });
    expect(state.smallBlindSeat).toBeNull();
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind])).toEqual([[2, 'bb']]);
    expect(state.toAct).toBe(3);
    const flop = play(state, '3 call', '0 call', '2 check');
    expect(flop.toAct).toBe(2);
  });

  it('a dead button: the button may sit on an empty seat', () => {
    const state = start({
      seats: [{ seat: 1, stack: 1000 }, { seat: 2, stack: 1000 }, { seat: 3, stack: 1000 }],
      button: 0,
      smallBlindSeat: 1,
      bigBlindSeat: 2,
    });
    expect(state.toAct).toBe(3);
    const flop = play(state, '3 call', '1 call', '2 check');
    expect(flop.toAct).toBe(1);
    expect(play(flop, '1 check', '2 check').toAct).toBe(3);
  });

  it('rejects giving only one of the blind seats', () => {
    expect(() => start({ seats: stacks(100, 100, 100), bigBlindSeat: 2 })).toThrow(EngineError);
    expect(() => start({ seats: stacks(100, 100, 100), smallBlindSeat: 1 })).toThrow(EngineError);
    expect(() => start({ seats: stacks(100, 100, 100), smallBlindSeat: 1, bigBlindSeat: 7 })).toThrow(EngineError);
  });
});

describe('antes', () => {
  const withAnte: HandConfig = { ...NLH, ante: { type: 'per_player', cents: 2 } };

  it('every player antes before the blinds; the ante is in the pot but is not part of the bet', () => {
    const state = start({ config: withAnte, seats: stacks(1000, 1000, 1000), button: 0 });
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount, e.live])).toEqual([
      [1, 'ante', 2, false],
      [2, 'ante', 2, false],
      [0, 'ante', 2, false],
      [1, 'sb', 5, true],
      [2, 'bb', 10, true],
    ]);
    expect(legalActions(state)).toMatchObject({ call: 10, raise: { min: 20, max: 998 }, pot: 21 });
    const walk = play(state, '0 fold', '1 fold');
    expect(eventsOf(walk, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 2, amount: 5 }]);
    expect([netOf(walk, 0), netOf(walk, 1), netOf(walk, 2)]).toEqual([-2, -7, 9]);
  });

  it('a player all-in on the ante can win only that much from each player', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc Qs');
    const state = start({
      config: withAnte,
      seats: [{ seat: 0, stack: 1 }, { seat: 1, stack: 1000 }, { seat: 2, stack: 1000 }],
      button: 0,
      deck,
    });
    expect(eventsOf(state, 'posted').find((e) => e.seat === 0)).toMatchObject({ kind: 'ante', amount: 1, allIn: true });
    expect(state.toAct).toBe(1);
    const done = play(state, '1 call', '2 check', '1 check', '2 check', '1 check', '2 check', '1 check', '2 check');
    expect(done.result?.pots).toEqual([
      { index: 0, amount: 3, eligible: [0, 1, 2] },
      { index: 1, amount: 22, eligible: [1, 2] },
    ]);
    expect([netOf(done, 0), netOf(done, 1), netOf(done, 2)]).toEqual([2, 10, -12]);
  });

  it('big-blind ante: the big blind posts the blind first, then the ante as dead money in the main pot', () => {
    const config: HandConfig = { ...NLH, ante: { type: 'big_blind', cents: 10 } };
    const state = start({ config, seats: stacks(1000, 1000, 1000), button: 0 });
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount, e.live])).toEqual([
      [1, 'sb', 5, true],
      [2, 'bb', 10, true],
      [2, 'bb_ante', 10, false],
    ]);
    expect(legalActions(state)).toMatchObject({ call: 10, raise: { min: 20, max: 1000 }, pot: 25 });
    const walk = play(state, '0 fold', '1 fold');
    expect(walk.result?.pots).toEqual([{ index: 0, amount: 20, eligible: [2] }]);
    expect([netOf(walk, 0), netOf(walk, 1), netOf(walk, 2)]).toEqual([0, -5, 5]);

    // A short big blind posts the blind before the ante.
    const short = start({ config, seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 1000 }, { seat: 2, stack: 14 }], button: 0 });
    expect(eventsOf(short, 'posted').slice(1).map((e) => [e.kind, e.amount, e.allIn])).toEqual([
      ['bb', 10, false],
      ['bb_ante', 4, true],
    ]);
  });
});

describe('posts by new and returning players', () => {
  const seats = [
    { seat: 0, stack: 1000 },
    { seat: 1, stack: 1000 },
    { seat: 2, stack: 1000 },
    { seat: 3, stack: 1000, postLiveBigBlind: true, postDeadSmallBlind: true },
  ];

  it('the big blind is live and gives an option; the small blind is dead and does not count toward the bet', () => {
    const state = start({ seats, button: 0 });
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount, e.live])).toEqual([
      [1, 'sb', 5, true],
      [2, 'bb', 10, true],
      [3, 'live_bb', 10, true],
      [3, 'dead_sb', 5, false],
    ]);
    expect(state.toAct).toBe(3);
    expect(legalActions(state)).toMatchObject({ check: true, call: null, raise: { min: 20, max: 995 }, pot: 30, streetBet: 10 });
    const flop = play(state, '3 check', '0 call', '1 call', '2 check');
    expect(flop.phase).toBe('flop');
    expect(eventsOf(flop, 'pots').at(-1)?.pots).toEqual([{ index: 0, amount: 45, eligible: [0, 1, 2, 3] }]);
  });

  it('dead money is never returned as an uncalled bet and goes to whoever wins the main pot', () => {
    const state = play(start({ seats, button: 0 }), '3 raise 30', '0 fold', '1 fold', '2 fold');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 3, amount: 20 }]);
    expect(state.result?.pots).toEqual([{ index: 0, amount: 30, eligible: [3] }]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2), netOf(state, 3)]).toEqual([0, -5, -10, 15]);

    const lost = play(start({ seats, button: 0 }), '3 fold', '0 fold', '1 fold');
    expect([netOf(lost, 1), netOf(lost, 2), netOf(lost, 3)]).toEqual([-5, 20, -15]);
  });

  it('the flags are ignored on the big blind seat', () => {
    const state = start({
      seats: [{ seat: 0, stack: 1000 }, { seat: 1, stack: 1000 }, { seat: 2, stack: 1000, postLiveBigBlind: true, postDeadSmallBlind: true }],
      button: 0,
    });
    expect(eventsOf(state, 'posted')).toHaveLength(2);
  });
});

describe('startHand validation', () => {
  it('rejects bad input with a typed error', () => {
    const code = (fn: () => unknown): string => {
      try {
        fn();
      } catch (error) {
        return error instanceof EngineError ? error.code : 'not-engine-error';
      }
      return 'no-error';
    };
    expect(code(() => start({ seats: stacks(100) }))).toBe('invalid_params');
    expect(code(() => start({ seats: stacks(1, 1, 1, 1, 1, 1, 1, 1, 1, 1) }))).toBe('invalid_params');
    expect(code(() => start({ seats: [{ seat: 0, stack: 100 }, { seat: 0, stack: 100 }] }))).toBe('invalid_params');
    expect(code(() => start({ seats: [{ seat: 0, stack: 0 }, { seat: 1, stack: 100 }] }))).toBe('invalid_params');
    expect(code(() => start({ seats: [{ seat: 0, stack: 10.5 }, { seat: 1, stack: 100 }] }))).toBe('invalid_params');
    expect(code(() => start({ seats: [{ seat: 0, stack: 2 ** 60 }, { seat: 1, stack: 100 }] }))).toBe('invalid_params');
    expect(code(() => start({ seats: stacks(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER) }))).toBe('invalid_params');
    expect(code(() => start({ seats: stacks(100, 100), deck: createDeck().slice(2) }))).toBe('invalid_deck');
    expect(code(() => start({ seats: stacks(100, 100), handId: '' }))).toBe('invalid_params');
    expect(code(() => start({ seats: stacks(100, 100), config: { game: 'NLH', blinds: { sbCents: 10, bbCents: 5 } } }))).toBe('invalid_config');
    expect(code(() => start({ seats: stacks(100, 100), config: { game: 'NLH', blinds: { sbCents: 0.5, bbCents: 1 } } }))).toBe('invalid_config');
    expect(code(() => start({ seats: stacks(100, 100), config: { ...NLH, game: 'STUD' as 'NLH' } }))).toBe('invalid_config');
    expect(code(() => start({ seats: stacks(100, 100), config: { ...NLH, straddle: { mode: 'utg_optional', amountBb: 1 } } }))).toBe('invalid_config');
  });

  it('ignores seats that are not sitting in and supports nine players', () => {
    const state = start({ seats: [...stacks(100, 100, 100), { seat: 5, stack: 100, sittingIn: false }], button: 0 });
    expect(state.seats.map((s) => s.seat)).toEqual([0, 1, 2]);
    const nine = start({ seats: stacks(100, 100, 100, 100, 100, 100, 100, 100, 100), button: 8 });
    expect(nine.seats).toHaveLength(9);
    expect(nine.toAct).toBe(2);
  });

  it('is deterministic: the same params give the same state', () => {
    const params = { handId: 'h', config: NLH, seats: stacks(500, 500, 500), button: 1, deck: createDeck() };
    expect(startHand(params)).toEqual(startHand(params));
    expect(JSON.parse(JSON.stringify(startHand(params).state))).toEqual(startHand(params).state);
  });
});
