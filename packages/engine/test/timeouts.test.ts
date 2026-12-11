import { describe, expect, it } from 'vitest';
import { applyAction, awaiting, timeoutAction, voidHand } from '../src/index';
import { eventsOf, play, stacks, start } from './helpers';

describe('timeouts (spec 5.10): check if legal, otherwise fold', () => {
  it('folds when there is a bet to call', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    expect(awaiting(state)).toEqual({ type: 'action', seat: 0 });
    const action = timeoutAction(state);
    expect(action).toEqual({ type: 'fold', seat: 0, by: 'platform', reason: 'timeout' });
    const next = applyAction(state, action as NonNullable<typeof action>);
    expect(next.events[0]).toMatchObject({ type: 'action', seat: 0, action: 'fold', by: 'platform', reason: 'timeout' });
  });

  it('checks when checking is free', () => {
    const option = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 call', '1 call');
    expect(timeoutAction(option)).toEqual({ type: 'check', seat: 2, by: 'platform', reason: 'timeout' });
    const flop = play(option, '2 check');
    expect(timeoutAction(flop)).toEqual({ type: 'check', seat: 1, by: 'platform', reason: 'timeout' });
    const bet = play(flop, '1 bet 50');
    expect(timeoutAction(bet)).toMatchObject({ type: 'fold', seat: 2 });
  });

  it('a hand timed out all the way still finishes', () => {
    let state = start({ seats: stacks(1000, 1000, 1000, 1000), button: 0 });
    let steps = 0;
    for (let action = timeoutAction(state); action !== null; action = timeoutAction(state)) {
      state = applyAction(state, action).state;
      steps += 1;
      expect(steps).toBeLessThan(50);
    }
    expect(state.phase).toBe('complete');
    // Everyone folded to the big blind.
    expect(state.result?.endedBy).toBe('fold');
    expect(eventsOf(state, 'action').every((event) => event.by === 'platform')).toBe(true);
  });

  it('returns null when the hand is not waiting for anyone', () => {
    const done = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 fold', '1 fold');
    expect(timeoutAction(done)).toBeNull();
    expect(awaiting(done)).toBeNull();
  });
});

describe('voiding a hand', () => {
  it('restores every stack to its value at the start of the hand', () => {
    const state = play(start({ seats: stacks(1000, 800, 600), button: 0 }), '0 raise 100', '1 call', '2 call', '1 bet 200');
    const { state: voided, events } = voidHand(state, 'table process lost');
    expect(voided.phase).toBe('voided');
    expect(voided.seats.map((seat) => seat.stack)).toEqual([1000, 800, 600]);
    expect(events).toEqual([
      {
        type: 'hand_voided',
        reason: 'table process lost',
        stacks: [
          { seat: 0, stack: 1000 },
          { seat: 1, stack: 800 },
          { seat: 2, stack: 600 },
        ],
      },
    ]);
    expect(timeoutAction(voided)).toBeNull();
    expect(() => applyAction(voided, { type: 'fold', seat: 2 })).toThrow(/voided/);
    expect(() => voidHand(voided, 'again')).toThrow();
    // The original state is untouched.
    expect(state.phase).toBe('flop');
  });
});
