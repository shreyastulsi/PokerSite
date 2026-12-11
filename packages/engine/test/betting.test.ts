import { describe, expect, it } from 'vitest';
import { EngineError, applyAction, legalActions } from '../src/index';
import type { Action, HandConfig, HandState } from '../src/index';
import { eventsOf, netOf, play, stacks, start } from './helpers';

function errorCode(state: HandState, action: Action): string {
  try {
    applyAction(state, action);
  } catch (error) {
    return error instanceof EngineError ? error.code : 'not-engine-error';
  }
  return 'no-error';
}

/** Four players see a flop for one big blind each. Seat 1 acts first after the flop, then 2, 3, 0. */
function fourHandedFlop(stackList = [1000, 1000, 1000, 1000]): HandState {
  return play(start({ seats: stacks(...stackList), button: 0 }), '3 call', '0 call', '1 call', '2 check');
}

describe('minimum bet and minimum raise (spec 5.1)', () => {
  it('before the flop the minimum raise is to two big blinds', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    expect(legalActions(state)?.raise).toEqual({ min: 20, max: 1000 });
    expect(errorCode(state, { type: 'raise', seat: 0, amount: 19 })).toBe('invalid_amount');
    expect(errorCode(state, { type: 'raise', seat: 0, amount: 1001 })).toBe('invalid_amount');
    expect(errorCode(state, { type: 'raise', seat: 0, amount: 20.5 })).toBe('invalid_amount');
    expect(play(state, '0 raise 20').currentBet).toBe(20);
  });

  it('the minimum opening bet after the flop is one big blind', () => {
    const flop = fourHandedFlop();
    expect(legalActions(flop)).toMatchObject({ seat: 1, check: true, call: null, bet: { min: 10, max: 990 }, raise: null });
    expect(errorCode(flop, { type: 'bet', seat: 1, amount: 9 })).toBe('invalid_amount');
    expect(errorCode(flop, { type: 'raise', seat: 1, amount: 20 })).toBe('illegal_action');
    expect(play(flop, '1 bet 10').currentBet).toBe(10);
  });

  it('worked example: A bets 30, B raises to 100, so C must make it at least 170', () => {
    const state = play(fourHandedFlop(), '1 bet 30', '2 raise 100');
    expect(state.toAct).toBe(3);
    expect(legalActions(state)).toMatchObject({ call: 100, raise: { min: 170, max: 990 } });
    expect(errorCode(state, { type: 'raise', seat: 3, amount: 169 })).toBe('invalid_amount');
    const reraised = play(state, '3 raise 170');
    // Seat 0 has not acted: minimum is 170 + 70.
    expect(legalActions(reraised)).toMatchObject({ seat: 0, call: 170, raise: { min: 240, max: 990 } });
  });

  it('a raise must be at least the size of the last raise, however big', () => {
    const state = play(fourHandedFlop(), '1 bet 50', '2 raise 300');
    expect(legalActions(state)?.raise?.min).toBe(550);
    // Seat 1 bet 50 and now faces a full raise: betting is open to it again.
    const back = play(state, '3 fold', '0 fold');
    expect(legalActions(back)).toMatchObject({ seat: 1, call: 250, raise: { min: 550, max: 990 } });
  });

  it('any whole-cent amount between the minimum and the stack is legal, and there is no cap on raises', () => {
    let state = play(start({ seats: stacks(100000, 100000), button: 0 }), '0 raise 155');
    expect(state.currentBet).toBe(155);
    expect(legalActions(state)?.raise?.min).toBe(155 + 145);
    let to = 155;
    let increment = 145;
    for (let i = 0; i < 12; i++) {
      const actor = state.toAct as number;
      increment += 1;
      to += increment;
      state = play(state, `${actor} raise ${to}`);
      expect(state.lastFullRaise).toBe(increment);
    }
    expect(state.phase).toBe('preflop');
  });

  it('a player may always go all-in for less than the minimum bet', () => {
    // Seat 1 has 4 left after calling the big blind.
    const flop = fourHandedFlop([1000, 14, 1000, 1000]);
    expect(legalActions(flop)).toMatchObject({ seat: 1, bet: { min: 4, max: 4 }, allIn: { as: 'bet', amount: 4, to: 4 } });
    const state = play(flop, '1 allIn');
    expect(state.events.at(-1)).toMatchObject({ type: 'action', seat: 1, action: 'bet', amount: 4, to: 4, allIn: true });
    // A short opening bet does not lower the raise size: the next raise is to at least 4 + 10.
    expect(legalActions(state)).toMatchObject({ seat: 2, call: 4, raise: { min: 14, max: 990 } });
  });

  it('the big blind may raise when everyone just calls', () => {
    const state = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 call', '1 call');
    expect(legalActions(state)).toMatchObject({ seat: 2, check: true, raise: { min: 20, max: 1000 } });
    const raised = play(state, '2 raise 40');
    expect(raised.toAct).toBe(0);
    expect(legalActions(raised)).toMatchObject({ call: 30, raise: { min: 70, max: 1000 } });
  });
});

describe('short all-in and reopening the betting (spec 5.2 rules 1 to 3)', () => {
  it('an all-in raise smaller than a full raise does not reopen betting for players who already acted', () => {
    // Seat 0 (button) has 150 left on the flop.
    const flop = fourHandedFlop([160, 1000, 1000, 1000]);
    const state = play(flop, '1 bet 100', '2 call', '3 fold', '0 allIn');
    expect(state.events.at(-1)).toMatchObject({ type: 'action', seat: 0, action: 'raise', to: 150, allIn: true });
    expect(state.currentBet).toBe(150);
    expect(state.lastFullRaise).toBe(100);
    // The bettor may only call the extra 50 or fold.
    expect(legalActions(state)).toMatchObject({ seat: 1, check: false, call: 50, raise: null, bet: null, allIn: null });
    expect(errorCode(state, { type: 'raise', seat: 1, amount: 250 })).toBe('illegal_action');
    expect(errorCode(state, { type: 'allIn', seat: 1 })).toBe('illegal_action');
    // So may the caller.
    const next = play(state, '1 call');
    expect(legalActions(next)).toMatchObject({ seat: 2, call: 50, raise: null, allIn: null });
    const flopDone = play(next, '2 call');
    expect(flopDone.phase).toBe('turn');
  });

  it('a player who has not yet acted may raise, and the minimum counts from the short all-in', () => {
    // Seat 2 has 150 left on the flop and shoves over a bet of 100; seats 3 and 0 have not acted.
    const flop = fourHandedFlop([1000, 1000, 160, 1000]);
    const state = play(flop, '1 bet 100', '2 allIn');
    expect(state.currentBet).toBe(150);
    expect(legalActions(state)).toMatchObject({ seat: 3, call: 150, raise: { min: 250, max: 990 } });
    const raised = play(state, '3 raise 250');
    // A full raise reopens the betting for the original bettor.
    const back = play(raised, '0 fold');
    expect(legalActions(back)).toMatchObject({ seat: 1, call: 150, raise: { min: 350, max: 990 } });
  });

  it('several short all-ins that add up to a full raise reopen the betting (blinds 50/100 example)', () => {
    const config: HandConfig = { game: 'NLH', blinds: { sbCents: 50, bbCents: 100 } };
    // Button on seat 4, so after the flop the order is 0 (A), 1 (B), 2 (C), 3 (D), 4 (E).
    const pre = start({ config, seats: stacks(10000, 225, 10000, 300, 10000), button: 4 });
    const flop = play(pre, '2 call', '3 call', '4 call', '0 call', '1 check');
    expect(flop.phase).toBe('flop');
    const state = play(flop, '0 bet 100', '1 allIn', '2 call', '3 allIn', '4 call');
    expect(state.currentBet).toBe(200);
    expect(state.lastFullRaise).toBe(100);
    // A bet 100 and now faces 200: a full raise in total, so A may raise, to at least 300.
    expect(legalActions(state)).toMatchObject({ seat: 0, call: 100, raise: { min: 300, max: 9900 } });
    // If A just calls, C (who called 125) faces only 75 more and may not raise.
    const aCalls = play(state, '0 call');
    expect(legalActions(aCalls)).toMatchObject({ seat: 2, call: 75, raise: null });
    // If A raises, C may re-raise.
    const aRaises = play(state, '0 raise 300');
    expect(legalActions(aRaises)).toMatchObject({ seat: 2, call: 175, raise: { min: 400, max: 9900 } });
  });

  it('a player who checked and then faces a short all-in bet may only call or fold', () => {
    const flop = fourHandedFlop([1000, 1000, 14, 1000]);
    const state = play(flop, '1 check', '2 allIn');
    expect(state.currentBet).toBe(4);
    expect(legalActions(play(state, '3 call', '0 call'))).toMatchObject({ seat: 1, call: 4, raise: null });
  });

  it('nobody may raise when every opponent is all-in', () => {
    const state = play(start({ seats: stacks(1000, 300), button: 0 }), '0 raise 30', '1 allIn');
    expect(legalActions(state)).toMatchObject({ seat: 0, call: 270, raise: null, allIn: null, fold: true });
  });
});

describe('applyAction: legality and purity', () => {
  it('rejects actions out of turn, in the wrong phase, or from unknown seats', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    expect(errorCode(state, { type: 'fold', seat: 1 })).toBe('not_your_turn');
    expect(errorCode(state, { type: 'fold', seat: 7 })).toBe('unknown_seat');
    expect(errorCode(state, { type: 'check', seat: 0 })).toBe('illegal_action');
    expect(errorCode(state, { type: 'bet', seat: 0, amount: 50 })).toBe('illegal_action');
    expect(errorCode(state, { type: 'ritChoice', seat: 0, twice: true })).toBe('wrong_phase');
    expect(errorCode(state, { type: 'show', seat: 0 })).toBe('wrong_phase');
    expect(errorCode(state, { type: 'dance', seat: 0 } as unknown as Action)).toBe('invalid_action');
    expect(errorCode(state, { type: 'fold', seat: 0, by: 'dealer' } as unknown as Action)).toBe('invalid_action');
    const flop = play(state, '0 call', '1 call', '2 check');
    expect(errorCode(flop, { type: 'call', seat: 1 })).toBe('illegal_action');
    const done = play(state, '0 fold', '1 fold');
    expect(errorCode(done, { type: 'fold', seat: 2 })).toBe('wrong_phase');
  });

  it('never changes the state it was given, on success or on failure', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    const snapshot = JSON.stringify(state);
    // `start` deep-freezes the state, so a write would throw; the JSON comparison is the direct check.
    applyAction(state, { type: 'raise', seat: 0, amount: 50 });
    expect(errorCode(state, { type: 'raise', seat: 0, amount: 5 })).toBe('invalid_amount');
    expect(JSON.stringify(state)).toBe(snapshot);
    const next = applyAction(state, { type: 'call', seat: 0 });
    expect(next.state).not.toBe(state);
    expect(next.state.seq).toBe(state.seq + 1);
    expect(next.events).toEqual(next.state.events.slice(state.events.length));
    expect(JSON.stringify(state)).toBe(snapshot);
  });

  it('folding is allowed even when a check is free', () => {
    const state = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 call', '1 call');
    expect(legalActions(state)).toMatchObject({ seat: 2, fold: true, check: true });
    const folded = play(state, '2 fold');
    expect(folded.phase).toBe('flop');
    expect(folded.seats.find((s) => s.seat === 2)?.folded).toBe(true);
  });

  it('all-in is recorded as the call, bet or raise it amounts to', () => {
    const shove = play(start({ seats: stacks(1000, 1000, 1000), button: 0 }), '0 allIn');
    expect(shove.events.at(-1)).toMatchObject({ type: 'action', action: 'raise', amount: 1000, to: 1000, allIn: true });
    const call = play(start({ seats: stacks(1000, 1000, 300), button: 0 }), '0 raise 500', '1 fold', '2 allIn');
    expect(eventsOf(call, 'action').at(-1)).toMatchObject({ action: 'call', amount: 290, to: 300, allIn: true });
    expect(eventsOf(call, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 200 }]);
  });

  it('records who made the action', () => {
    const state = start({ seats: stacks(1000, 1000, 1000), button: 0 });
    const byPlayer = applyAction(state, { type: 'fold', seat: 0 });
    expect(byPlayer.events[0]).toMatchObject({ type: 'action', by: 'player', reason: null });
    const byPlatform = applyAction(state, { type: 'fold', seat: 0, by: 'platform', reason: 'disconnected' });
    expect(byPlatform.events[0]).toMatchObject({ type: 'action', by: 'platform', reason: 'disconnected' });
  });

  it('a bet everyone folds to is returned and the bettor shows nothing', () => {
    const state = play(fourHandedFlop(), '1 bet 100', '2 fold', '3 fold', '0 fold');
    expect(state.phase).toBe('complete');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 1, amount: 100 }]);
    expect(netOf(state, 1)).toBe(30);
    expect(eventsOf(state, 'show')).toEqual([]);
    expect(state.result).toMatchObject({ endedBy: 'fold', shown: [], mucked: [] });
  });
});
