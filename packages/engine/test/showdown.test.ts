import { describe, expect, it } from 'vitest';
import { EngineError, applyAction, redactEvents, viewFor } from '../src/index';
import type { HandConfig, HandState } from '../src/index';
import { NLH, eventsOf, play, riggedDeck, stacks, start } from './helpers';

const BOARD = '3s 4h 9d Jc 8s';

/** Three players check to the river. Hands: seat 0 aces, seat 1 kings, seat 2 queens unless overridden. */
function toRiver(holes: Record<number, string>, seats = stacks(1000, 1000, 1000)): HandState {
  const deck = riggedDeck(0, holes, BOARD);
  return play(
    start({ seats, button: 0, deck }),
    '0 call', '1 call', '2 check',
    '1 check', '2 check', '0 check',
    '1 check', '2 check', '0 check',
  );
}

describe('showdown order and which hands are shown (spec 5.9)', () => {
  it('checked through: first live seat left of the button shows first; a later loser mucks', () => {
    const river = toRiver({ 0: '7d 2c', 1: 'As Ah', 2: 'Kd Kc' });
    const state = play(river, '1 check', '2 check', '0 check');
    const sequence = state.events.filter((e) => e.type === 'show' || e.type === 'muck').map((e) => [e.type, e.seat]);
    expect(sequence).toEqual([
      ['show', 1],
      ['muck', 2],
      ['muck', 0],
    ]);
    expect(state.result?.shown.map((hand) => hand.seat)).toEqual([1]);
    expect(state.result?.mucked).toEqual([2, 0]);
    expect(state.result?.shown[0]).toMatchObject({
      seat: 1,
      cards: ['As', 'Ah'],
      hands: [{ board: 0, category: 'pair', description: 'Pair of Aces' }],
    });
  });

  it('checked through: a later hand that beats what was shown must show, so the first player shows a loser', () => {
    const river = toRiver({ 0: 'As Ah', 1: '7d 2c', 2: 'Kd Kc' });
    const state = play(river, '1 check', '2 check', '0 check');
    const sequence = state.events.filter((e) => e.type === 'show' || e.type === 'muck').map((e) => [e.type, e.seat]);
    expect(sequence).toEqual([
      ['show', 1],
      ['show', 2],
      ['show', 0],
    ]);
    expect(state.result?.awards).toEqual([{ pot: 0, board: 0, seat: 0, amount: 30, oddCents: 0 }]);
  });

  it('a bet on the river: the last player to bet or raise shows first, then clockwise', () => {
    const river = toRiver({ 0: 'As Ah', 1: '7d 2c', 2: 'Kd Kc' });
    // Seat 1 checks, seat 2 bets, seat 0 raises, seat 1 folds, seat 2 calls.
    const state = play(river, '1 check', '2 bet 50', '0 raise 150', '1 fold', '2 call');
    expect(state.lastAggressor).toBe(0);
    const sequence = state.events.filter((e) => e.type === 'show' || e.type === 'muck').map((e) => [e.type, e.seat]);
    expect(sequence).toEqual([
      ['show', 0],
      ['muck', 2],
    ]);
  });

  it('the last aggressor shows first even with the worst hand, and the caller then shows the winner', () => {
    const river = toRiver({ 0: '7d 2c', 1: 'Kd Kc', 2: 'As Ah' });
    const state = play(river, '1 check', '2 check', '0 bet 50', '1 call', '2 call');
    const sequence = state.events.filter((e) => e.type === 'show' || e.type === 'muck').map((e) => [e.type, e.seat]);
    expect(sequence).toEqual([
      ['show', 0],
      ['show', 1],
      ['show', 2],
    ]);
    expect(state.result?.awards[0]).toMatchObject({ seat: 2, amount: 180 });
  });

  it('a tied hand is shown and the pot is split', () => {
    const river = toRiver({ 0: 'Ad Kc', 1: 'As Kh', 2: '7d 2c' });
    const state = play(river, '1 check', '2 check', '0 check');
    expect(state.result?.shown.map((hand) => hand.seat)).toEqual([1, 0]);
    expect(state.result?.mucked).toEqual([2]);
    expect(state.result?.awards.map((award) => [award.seat, award.amount])).toEqual([
      [1, 15],
      [0, 15],
    ]);
  });

  it('with auto-muck off a losing hand is shown', () => {
    const seats = [{ seat: 0, stack: 1000, autoMuck: false }, { seat: 1, stack: 1000 }, { seat: 2, stack: 1000 }];
    const river = toRiver({ 0: '7d 2c', 1: 'As Ah', 2: 'Kd Kc' }, seats);
    const state = play(river, '1 check', '2 check', '0 check');
    expect(state.result?.shown.map((hand) => hand.seat)).toEqual([1, 0]);
    expect(state.result?.mucked).toEqual([2]);
  });

  it('a hand that wins only a side pot must still be shown', () => {
    // Seat 2 is all-in short with the best hand; seat 1 beats seat 0 for the side pot.
    const deck = riggedDeck(0, { 0: '7d 2c', 1: 'Kd Kc', 2: 'As Ah' }, BOARD);
    const flop = play(start({ seats: stacks(1000, 1000, 40), button: 0, deck }), '0 call', '1 call', '2 check');
    const state = play(flop, '1 bet 100', '2 allIn', '0 call', '1 check', '0 check', '1 check', '0 check');
    const sequence = state.events.filter((e) => e.type === 'show' || e.type === 'muck').map((e) => [e.type, e.seat]);
    // River checked through: order is 1, 2, 0. Seat 2 beats seat 1 for the main pot; seat 0 can win nothing.
    expect(sequence).toEqual([
      ['show', 1],
      ['show', 2],
      ['muck', 0],
    ]);
    expect(state.result?.awards.map((award) => [award.pot, award.seat, award.amount])).toEqual([
      [0, 2, 120],
      [1, 1, 140],
    ]);
  });

  it('mucked cards go to nobody but their owner', () => {
    const river = toRiver({ 0: '7d 2c', 1: 'As Ah', 2: 'Kd Kc' });
    const state = play(river, '1 check', '2 check', '0 check');
    for (const viewer of [0, 1, 'spectator'] as const) {
      const json = JSON.stringify([viewFor(state, viewer), redactEvents(state.events, viewer)]);
      expect(json).not.toContain('"Kd"');
      expect(json).not.toContain('"Kc"');
    }
    const own = redactEvents(state.events, 2).find((event) => event.type === 'muck' && event.seat === 2);
    expect(own).toEqual({ type: 'muck', seat: 2, cards: ['Kd', 'Kc'] });
    expect(viewFor(state, 2).you?.holeCards).toEqual(['Kd', 'Kc']);
    expect(viewFor(state, 1).seats.find((seat) => seat.seat === 2)).toMatchObject({ hasCards: false, shownCards: null });
  });

  it('all-in before the river: every live hand is turned face up before the rest of the board, and none may muck', () => {
    const deck = riggedDeck(0, { 0: '7d 2c', 1: 'As Ah', 2: 'Kd Kc' }, BOARD);
    const state = play(start({ seats: stacks(500, 500, 500), button: 0, deck }), '0 allIn', '1 call', '2 call');
    expect(state.phase).toBe('complete');
    const kinds = state.events.map((event) => event.type);
    const firstShow = kinds.indexOf('show');
    expect(firstShow).toBeGreaterThan(-1);
    expect(firstShow).toBeLessThan(kinds.indexOf('street'));
    const allIn = eventsOf(state, 'show').filter((event) => event.reason === 'all_in');
    expect(allIn.map((event) => event.seat)).toEqual([1, 2, 0]);
    expect(eventsOf(state, 'muck')).toEqual([]);
    expect(state.result?.shown.map((hand) => hand.seat)).toEqual([1, 2, 0]);
    expect(state.result?.mucked).toEqual([]);
  });

  it('all-in on the river is an ordinary showdown: the loser may muck', () => {
    const river = toRiver({ 0: 'As Ah', 1: '7d 2c', 2: 'Kd Kc' }, stacks(200, 200, 200));
    const state = play(river, '1 check', '2 check', '0 allIn', '1 fold', '2 call');
    expect(eventsOf(state, 'show').map((event) => [event.seat, event.reason])).toEqual([[0, 'showdown']]);
    expect(state.result?.mucked).toEqual([2]);
  });
});

describe('showing voluntarily after the hand (spec 5.9 rule 6)', () => {
  const walk = (config: HandConfig = NLH): HandState =>
    play(start({ config, seats: stacks(1000, 1000, 1000), button: 0 }), '0 fold', '1 fold');

  it('a hand that ends without showdown shows no cards unless a player chooses to', () => {
    const state = walk();
    expect(JSON.stringify(viewFor(state, 0))).not.toContain(JSON.stringify(state.seats[2]?.holeCards[0]));
    const shown = play(state, '2 show');
    expect(shown.events.at(-1)).toMatchObject({ type: 'show', seat: 2, reason: 'voluntary' });
    expect(viewFor(shown, 0).seats.find((seat) => seat.seat === 2)?.shownCards).toEqual(state.seats[2]?.holeCards);
    expect(shown.result?.shown.map((hand) => hand.seat)).toEqual([2]);
    // Stacks and awards are untouched.
    expect(shown.result?.awards).toEqual(state.result?.awards);
    expect(() => applyAction(shown, { type: 'show', seat: 2 })).toThrow(EngineError);
  });

  it('can be switched off', () => {
    const state = walk({ ...NLH, showdown: { voluntaryShow: false } });
    expect(() => applyAction(state, { type: 'show', seat: 2 })).toThrow(/switched off/);
  });
});
