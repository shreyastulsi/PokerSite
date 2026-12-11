import { describe, expect, it } from 'vitest';
import { EngineError, applyAction, legalActions } from '../src/index';
import type { HandConfig } from '../src/index';
import { PLO, play, stacks, start } from './helpers';

describe('pot-limit bet calculation for Omaha (spec 5.8)', () => {
  it('deals four hole cards', () => {
    const state = start({ config: PLO, seats: stacks(100000, 100000, 100000, 100000), button: 0 });
    expect(state.seats.every((seat) => seat.holeCards.length === 4)).toBe(true);
    expect(state.deckPos).toBe(16);
  });

  it('worked example 1: first to act before the flop may raise to 7 (blinds 1/2)', () => {
    const state = start({ config: PLO, seats: stacks(100000, 100000, 100000, 100000), button: 0 });
    expect(legalActions(state)).toMatchObject({ seat: 3, call: 200, raise: { min: 400, max: 700 }, pot: 300 });
  });

  it('worked example 2: after a raise to 7 the next player may raise to 24', () => {
    const state = play(start({ config: PLO, seats: stacks(100000, 100000, 100000, 100000), button: 0 }), '3 raise 700');
    expect(legalActions(state)).toMatchObject({ seat: 0, call: 700, raise: { min: 1200, max: 2400 }, pot: 1000 });
  });

  it('worked examples 3 and 4: pot 20 on the flop, bet 20, then raise to 80', () => {
    const pre = start({ config: PLO, seats: stacks(100000, 100000, 100000, 100000), button: 0 });
    const flop = play(pre, '3 raise 500', '0 call', '1 call', '2 call');
    expect(flop.phase).toBe('flop');
    expect(legalActions(flop)).toMatchObject({ seat: 1, bet: { min: 200, max: 2000 }, pot: 2000 });
    const bet = play(flop, '1 bet 2000');
    expect(legalActions(bet)).toMatchObject({ seat: 2, call: 2000, raise: { min: 4000, max: 8000 }, pot: 4000 });
  });

  it('the small blind counts at its real value (true pot)', () => {
    const state = play(start({ config: PLO, seats: stacks(100000, 100000, 100000), button: 0 }), '0 fold');
    // Pot 300, call 100: maximum raise to 200 + 300 + 100 = 600.
    expect(legalActions(state)).toMatchObject({ seat: 1, call: 100, raise: { min: 400, max: 600 } });
  });

  it('nobody may bet more than the pot, even all-in', () => {
    const state = start({ config: PLO, seats: stacks(100000, 100000, 100000, 100000), button: 0 });
    expect(legalActions(state)?.allIn).toBeNull();
    expect(() => applyAction(state, { type: 'allIn', seat: 3 })).toThrow(EngineError);
    expect(() => applyAction(state, { type: 'raise', seat: 3, amount: 701 })).toThrow(/outside/);
    expect(applyAction(state, { type: 'raise', seat: 3, amount: 700 }).state.currentBet).toBe(700);
  });

  it('a stack smaller than the pot caps the maximum, and all-in is then allowed', () => {
    const state = start({ config: PLO, seats: stacks(100000, 100000, 100000, 500), button: 0 });
    expect(legalActions(state)).toMatchObject({ seat: 3, raise: { min: 400, max: 500 }, allIn: { as: 'raise', to: 500 } });
  });

  it('a player may always go all-in for less than the minimum raise', () => {
    const state = start({ config: PLO, seats: stacks(100000, 100000, 100000, 350), button: 0 });
    expect(legalActions(state)).toMatchObject({ seat: 3, call: 200, raise: { min: 350, max: 350 }, allIn: { as: 'raise', to: 350 } });
    const shoved = play(state, '3 allIn');
    // The short all-in does not change the raise size: next raise is to at least 350 + 200.
    // Pot is 650 and the call is 350, so the maximum is 350 + 650 + 350.
    expect(legalActions(shoved)).toMatchObject({ seat: 0, call: 350, raise: { min: 550, max: 1350 } });
  });

  it('the pot includes antes and bets already made on this round', () => {
    const config: HandConfig = { ...PLO, ante: { type: 'per_player', cents: 50 } };
    const state = start({ config, seats: stacks(100000, 100000, 100000), button: 0 });
    // Antes 150 + blinds 300 = 450; call 200: maximum raise to 200 + 450 + 200 = 850.
    expect(legalActions(state)).toMatchObject({ seat: 0, call: 200, raise: { min: 400, max: 850 }, pot: 450 });
  });

  it("no-limit Hold'em has no such ceiling", () => {
    const state = start({ seats: stacks(100000, 100000, 100000), button: 0 });
    expect(legalActions(state)?.raise).toEqual({ min: 20, max: 100000 });
    expect(legalActions(state)?.allIn).toEqual({ as: 'raise', amount: 100000, to: 100000 });
  });
});
