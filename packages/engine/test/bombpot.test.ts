import { describe, expect, it } from 'vitest';
import { createDeck, legalActions, startHand } from '../src/index';
import type { HandConfig } from '../src/index';
import { NLH, eventsOf, netOf, play, riggedDeck, stacks, start } from './helpers';

const BOMB: HandConfig = { ...NLH, bombPot: { anteBb: 5, boards: 1, game: 'table' }, straddle: { mode: 'utg_optional', mandatory: true } };
const DOUBLE: HandConfig = { ...NLH, bombPot: { anteBb: 5, boards: 2 }, runItTwice: { mode: 'prompt' } };

describe('bomb pots (spec 5.5)', () => {
  it('everyone posts the same ante, there are no blinds or straddles, and the flop is dealt straight away', () => {
    const deck = createDeck();
    const state = start({ config: BOMB, seats: stacks(1000, 1000, 1000, 1000), button: 0, bombPot: true, deck });
    expect(state.isBombPot).toBe(true);
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount, e.live])).toEqual([
      [1, 'bomb_ante', 50, false],
      [2, 'bomb_ante', 50, false],
      [3, 'bomb_ante', 50, false],
      [0, 'bomb_ante', 50, false],
    ]);
    expect(state.smallBlindSeat).toBeNull();
    expect(state.bigBlindSeat).toBeNull();
    expect(state.straddleSeat).toBeNull();
    // No betting before the flop: the hand is already on the flop.
    expect(state.phase).toBe('flop');
    expect(eventsOf(state, 'action')).toEqual([]);
    expect(state.boards).toEqual([[deck[8], deck[9], deck[10]]]);
    expect(eventsOf(state, 'pots')[0]?.pots).toEqual([{ index: 0, amount: 200, eligible: [0, 1, 2, 3] }]);
    // Betting starts left of the button; the minimum bet is one big blind.
    expect(state.toAct).toBe(1);
    expect(legalActions(state)).toMatchObject({ check: true, bet: { min: 10, max: 950 }, pot: 200 });
  });

  it('then plays like any other hand', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc 8s');
    const state = play(
      start({ config: BOMB, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true, deck }),
      '1 bet 100', '2 fold', '0 call', '1 check', '0 check', '1 check', '0 check',
    );
    expect(state.phase).toBe('complete');
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([200, -150, -50]);
  });

  it('returning-player posts are ignored: nobody owes a blind in a bomb pot', () => {
    const seats = [{ seat: 0, stack: 1000 }, { seat: 1, stack: 1000, postLiveBigBlind: true, postDeadSmallBlind: true }];
    const state = start({ config: BOMB, seats, button: 0, bombPot: true });
    expect(eventsOf(state, 'posted').map((e) => e.kind)).toEqual(['bomb_ante', 'bomb_ante']);
  });

  it('heads-up: the seat left of the button acts first on the flop', () => {
    const state = start({ config: BOMB, seats: stacks(1000, 1000), button: 0, bombPot: true });
    expect(state.toAct).toBe(1);
  });

  it('pot-limit bomb pot: the pot is the sum of the antes', () => {
    const config: HandConfig = { game: 'PLO4', blinds: { sbCents: 5, bbCents: 10 }, bombPot: { anteBb: 5 } };
    const state = start({ config, seats: stacks(1000, 1000, 1000, 1000), button: 0, bombPot: true });
    expect(legalActions(state)).toMatchObject({ bet: { min: 10, max: 200 }, allIn: null });
    const bet = play(state, '1 bet 200');
    expect(legalActions(bet)).toMatchObject({ call: 200, raise: { min: 400, max: 800 } });
  });

  it("the bomb pot can be a different game from the table's", () => {
    const config: HandConfig = { ...NLH, bombPot: { game: 'PLO4' } };
    const bomb = start({ config, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true });
    expect(bomb.rules.game).toBe('PLO4');
    expect(bomb.seats.every((seat) => seat.holeCards.length === 4)).toBe(true);
    const normal = start({ config, seats: stacks(1000, 1000, 1000), button: 0 });
    expect(normal.rules.game).toBe('NLH');
  });

  it('a player who cannot cover the ante is all-in for less and side pots follow', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc 8s');
    const state = start({ config: BOMB, seats: stacks(20, 1000, 1000), button: 0, bombPot: true, deck });
    expect(eventsOf(state, 'posted').find((e) => e.seat === 0)).toMatchObject({ amount: 20, allIn: true });
    expect(state.toAct).toBe(1);
    const done = play(state, '1 check', '2 check', '1 check', '2 check', '1 check', '2 check');
    expect(done.result?.pots).toEqual([
      { index: 0, amount: 60, eligible: [0, 1, 2] },
      { index: 1, amount: 60, eligible: [1, 2] },
    ]);
    expect([netOf(done, 0), netOf(done, 1), netOf(done, 2)]).toEqual([40, 10, -50]);
  });

  it('all but one all-in after the antes: uncalled ante returned, hands face up, board run out with no betting', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d Jc 8s');
    const { state } = startHand({
      handId: 'bomb',
      config: BOMB,
      seats: stacks(30, 1000, 20),
      button: 0,
      bombPot: true,
      deck,
    });
    expect(state.phase).toBe('complete');
    expect(eventsOf(state, 'action')).toEqual([]);
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 1, amount: 20 }]);
    expect(eventsOf(state, 'show').filter((e) => e.reason === 'all_in').map((e) => e.seat)).toEqual([1, 2, 0]);
    expect(state.result?.pots).toEqual([
      { index: 0, amount: 60, eligible: [0, 1, 2] },
      { index: 1, amount: 20, eligible: [0, 1] },
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([50, -30, -20]);
  });
});

describe('double-board bomb pots (spec 5.5 rules 7 to 9)', () => {
  it('deals two flops, then one turn and one river per board, with one betting round per street', () => {
    const deck = createDeck();
    const state = start({ config: DOUBLE, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true, deck });
    expect(state.boards).toEqual([
      [deck[6], deck[7], deck[8]],
      [deck[9], deck[10], deck[11]],
    ]);
    expect(eventsOf(state, 'street').map((e) => [e.street, e.board])).toEqual([
      ['flop', 0],
      ['flop', 1],
    ]);
    const turn = play(state, '1 check', '2 check', '0 check');
    expect(turn.phase).toBe('turn');
    expect(turn.boards[0]?.[3]).toBe(deck[12]);
    expect(turn.boards[1]?.[3]).toBe(deck[13]);
    const river = play(turn, '1 check', '2 check', '0 check');
    expect(river.boards[0]?.[4]).toBe(deck[14]);
    expect(river.boards[1]?.[4]).toBe(deck[15]);
    expect(river.toAct).toBe(1);
  });

  it('each pot is halved: one half per board; winning both boards takes it all', () => {
    // Board 1 pairs nobody (aces win). Board 2 gives seat 1 a set of kings.
    const community = '3s 4h 9d  Ks 5h 6d  Jc Js  8s 2s';
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, community);
    const flop = start({ config: DOUBLE, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true, deck });
    expect(flop.boards).toEqual([['3s', '4h', '9d'], ['Ks', '5h', '6d']]);
    const state = play(flop, '1 check', '2 check', '0 check', '1 check', '2 check', '0 check', '1 check', '2 check', '0 check');
    expect(state.boards).toEqual([
      ['3s', '4h', '9d', 'Jc', '8s'],
      ['Ks', '5h', '6d', 'Js', '2s'],
    ]);
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 0, amount: 75, oddCents: 0 },
      { pot: 0, board: 1, seat: 1, amount: 75, oddCents: 0 },
    ]);
    expect(state.result?.shown.find((hand) => hand.seat === 1)?.hands.map((hand) => hand.description)).toEqual([
      'Pair of Kings',
      'Three of a Kind, Kings',
    ]);

    // Same cards but seat 0 holds the kings and seat 1 the aces... seat 0 with aces wins both when board 2 is a blank.
    const blank = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d  Td 5h 6d  Jc Js  8s 2s');
    const both = play(
      start({ config: DOUBLE, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true, deck: blank }),
      '1 check', '2 check', '0 check', '1 check', '2 check', '0 check', '1 check', '2 check', '0 check',
    );
    expect(both.result?.awards.map((award) => [award.board, award.seat, award.amount])).toEqual([
      [0, 0, 75],
      [1, 0, 75],
    ]);
    expect(netOf(both, 0)).toBe(100);
  });

  it('an odd cent goes to the first board', () => {
    const config: HandConfig = { game: 'NLH', blinds: { sbCents: 1, bbCents: 1 }, bombPot: { anteBb: 5, boards: 2 } };
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: '7d 2c' }, '3s 4h 9d  Ks 5h 6d  Jc Js  8s 2s');
    const state = play(
      start({ config, seats: stacks(1000, 1000, 1000), button: 0, bombPot: true, deck }),
      '1 check', '2 check', '0 check', '1 check', '2 check', '0 check', '1 check', '2 check', '0 check',
    );
    // Pot 15: board 1 gets 8, board 2 gets 7.
    expect(state.result?.awards.map((award) => [award.board, award.seat, award.amount])).toEqual([
      [0, 0, 8],
      [1, 1, 7],
    ]);
  });

  it('run-it-twice is not offered, even when the table has it on', () => {
    const { state } = startHand({
      handId: 'double',
      config: DOUBLE,
      seats: stacks(50, 50, 1000),
      button: 0,
      bombPot: true,
      deck: createDeck(),
    });
    expect(state.phase).toBe('complete');
    expect(eventsOf(state, 'rit_prompt')).toEqual([]);
    expect(eventsOf(state, 'rit_result')).toEqual([]);
    expect(state.boards.map((board) => board.length)).toEqual([5, 5]);
    expect(state.runs).toBe(1);
  });
});
