import { describe, expect, it } from 'vitest';
import { legalActions } from '../src/index';
import type { HandConfig, SeatInput } from '../src/index';
import { NLH, eventsOf, play, stacks, start } from './helpers';

const STRADDLE: HandConfig = { ...NLH, straddle: { mode: 'utg_optional' } };

function armed(seat: number, count = 4, stack = 1000): SeatInput[] {
  return stacks(...new Array<number>(count).fill(stack)).map((input) =>
    input.seat === seat ? { ...input, wantsStraddle: true } : input,
  );
}

describe('straddle (spec 5.4)', () => {
  it('the seat left of the big blind posts two big blinds after the blinds, and acts last before the flop', () => {
    const state = start({ config: STRADDLE, seats: armed(3), button: 0 });
    expect(eventsOf(state, 'posted').map((e) => [e.seat, e.kind, e.amount, e.live])).toEqual([
      [1, 'sb', 5, true],
      [2, 'bb', 10, true],
      [3, 'straddle', 20, true],
    ]);
    expect(state.straddleSeat).toBe(3);
    // Action starts to the left of the straddle.
    expect(state.toAct).toBe(0);
    // The straddle is the opening bet: call 20, minimum raise to 40.
    expect(legalActions(state)).toMatchObject({ call: 20, raise: { min: 40, max: 1000 }, pot: 35 });
    const around = play(state, '0 call', '1 call', '2 call');
    // The straddler has the option and may raise.
    expect(around.toAct).toBe(3);
    expect(legalActions(around)).toMatchObject({ check: true, call: null, raise: { min: 40, max: 1000 } });
    const flop = play(around, '3 check');
    expect(flop.phase).toBe('flop');
    expect(flop.toAct).toBe(1);
    // After the flop the minimum bet is one big blind again.
    expect(legalActions(flop)?.bet).toEqual({ min: 10, max: 980 });
  });

  it('the straddler can raise the option and reopens the betting', () => {
    const state = play(start({ config: STRADDLE, seats: armed(3), button: 0 }), '0 call', '1 fold', '2 call', '3 raise 60');
    expect(state.toAct).toBe(0);
    expect(legalActions(state)).toMatchObject({ call: 40, raise: { min: 100, max: 1000 } });
  });

  it('is not posted unless armed before the hand, allowed by the table, and three or more are dealt in', () => {
    const notArmed = start({ config: STRADDLE, seats: stacks(1000, 1000, 1000, 1000), button: 0 });
    expect(notArmed.straddleSeat).toBeNull();
    expect(notArmed.toAct).toBe(3);

    const tableOff = start({ config: NLH, seats: armed(3), button: 0 });
    expect(tableOff.straddleSeat).toBeNull();

    const headsUp = start({ config: STRADDLE, seats: armed(0, 2), button: 0 });
    expect(headsUp.straddleSeat).toBeNull();
    expect(eventsOf(headsUp, 'posted')).toHaveLength(2);

    // Only the seat left of the big blind may straddle: arming the button does nothing.
    const wrongSeat = start({ config: STRADDLE, seats: armed(0), button: 0 });
    expect(wrongSeat.straddleSeat).toBeNull();
  });

  it('three-handed the button is the seat left of the big blind', () => {
    const state = start({ config: STRADDLE, seats: armed(0, 3), button: 0 });
    expect(state.straddleSeat).toBe(0);
    expect(state.toAct).toBe(1);
    expect(legalActions(state)).toMatchObject({ call: 15, raise: { min: 40, max: 1000 } });
  });

  it('a seat that cannot cover the full straddle does not post one', () => {
    const seats = armed(3).map((input) => (input.seat === 3 ? { ...input, stack: 19 } : input));
    expect(start({ config: STRADDLE, seats, button: 0 }).straddleSeat).toBeNull();
    const exact = armed(3).map((input) => (input.seat === 3 ? { ...input, stack: 20 } : input));
    const state = start({ config: STRADDLE, seats: exact, button: 0 });
    expect(state.straddleSeat).toBe(3);
    expect(eventsOf(state, 'posted').at(-1)).toMatchObject({ kind: 'straddle', amount: 20, allIn: true });
  });

  it('a mandatory straddle is posted without arming, and the size is configurable', () => {
    const config: HandConfig = { ...NLH, straddle: { mode: 'utg_optional', mandatory: true, amountBb: 3 } };
    const state = start({ config, seats: stacks(1000, 1000, 1000, 1000), button: 0 });
    expect(state.straddleSeat).toBe(3);
    expect(eventsOf(state, 'posted').at(-1)).toMatchObject({ kind: 'straddle', amount: 30 });
    expect(legalActions(state)).toMatchObject({ call: 30, raise: { min: 60, max: 1000 } });
  });

  it('everyone folds to the straddle: the straddler wins the blinds', () => {
    const state = play(start({ config: STRADDLE, seats: armed(3), button: 0 }), '0 fold', '1 fold', '2 fold');
    expect(state.phase).toBe('complete');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 3, amount: 10 }]);
    expect(state.result?.seats.map((seat) => seat.net)).toEqual([0, -5, -10, 15]);
  });

  it('pot-limit: the straddle counts in the pot and as the bet to match', () => {
    const config: HandConfig = { game: 'PLO4', blinds: { sbCents: 5, bbCents: 10 }, straddle: { mode: 'utg_optional' } };
    const state = start({ config, seats: armed(3), button: 0 });
    // Pot 35, call 20: maximum raise to 20 + 35 + 20 = 75.
    expect(legalActions(state)).toMatchObject({ call: 20, raise: { min: 40, max: 75 } });
  });
});
