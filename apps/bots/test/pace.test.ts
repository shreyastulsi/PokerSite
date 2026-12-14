import { describe, expect, it } from 'vitest';
import type { LegalActions, PlayerAction, Street } from '@poker/protocol';
import { chooseAction } from '../src/brain';
import { CLOCK_MARGIN_MS, LONG_THINK_MS, LONG_THINK_ONE_IN, PACE_MS, RUN_IT_TWICE_MS, decisionOf, humanThinkMs, runItTwiceMs, type Moment } from '../src/pace';
import { seeded } from '../src/soak';

const BB = 100;
const CLOCK = 20_000;

/** Facing nothing: a check is free, a bet may be made. */
const free: LegalActions = { canFold: true, canCheck: true, callAmount: 0, canCall: false, canRaise: true, minRaiseTo: 100, maxRaiseTo: 10_000, isBet: true, potAfterCall: 600 };
/** Facing the big blind before the flop. */
const limp: LegalActions = { canFold: true, canCheck: false, callAmount: 100, canCall: true, canRaise: true, minRaiseTo: 200, maxRaiseTo: 10_000, isBet: false, potAfterCall: 250 };
/** Facing a pot-sized bet of twelve big blinds. */
const bigBet: LegalActions = { canFold: true, canCheck: false, callAmount: 1200, canCall: true, canRaise: true, minRaiseTo: 2400, maxRaiseTo: 10_000, isBet: false, potAfterCall: 3600 };

const at = (action: PlayerAction, legal: LegalActions, street: Street = 'flop', clockMs = CLOCK): Moment => ({ action, legal, street, bigBlind: BB, clockMs });

describe('what kind of decision a move is', () => {
  it('tells a quick fold before the flop from a fold later or to a raise', () => {
    expect(decisionOf(at({ type: 'fold' }, limp, 'preflop'))).toBe('foldEarly');
    expect(decisionOf(at({ type: 'fold' }, limp, 'turn'))).toBe('fold');
    expect(decisionOf(at({ type: 'fold' }, bigBet, 'preflop'))).toBe('fold');
  });

  it('names checks, calls, bets and raises', () => {
    expect(decisionOf(at({ type: 'check' }, free))).toBe('check');
    expect(decisionOf(at({ type: 'call' }, limp, 'preflop'))).toBe('call');
    expect(decisionOf(at({ type: 'bet', amount: 300 }, free))).toBe('raise');
    expect(decisionOf(at({ type: 'raise', amount: 300 }, limp, 'preflop'))).toBe('raise');
  });

  it('treats everything going in, or calling a large bet, as a big decision', () => {
    expect(decisionOf(at({ type: 'allIn' }, free))).toBe('big');
    expect(decisionOf(at({ type: 'bet', amount: 10_000 }, free))).toBe('big');
    expect(decisionOf(at({ type: 'call' }, bigBet))).toBe('big');
    expect(decisionOf(at({ type: 'raise', amount: 2400 }, bigBet))).toBe('big');
  });

  it('does not count calling the big blind, or a small bet into a large pot, as big', () => {
    expect(decisionOf(at({ type: 'call' }, limp, 'preflop'))).toBe('call');
    expect(decisionOf(at({ type: 'call' }, { ...bigBet, callAmount: 600, potAfterCall: 6000 }))).toBe('call');
  });

  it('does not make folding to a big bet a long think', () => {
    expect(decisionOf(at({ type: 'fold' }, bigBet))).toBe('fold');
  });

  it('does not call the only raise there is a shove when it is just the minimum', () => {
    const oneSize = { ...free, minRaiseTo: 300, maxRaiseTo: 300 };
    expect(decisionOf(at({ type: 'bet', amount: 300 }, oneSize))).toBe('raise');
  });
});

describe('how long a robot takes over a move', () => {
  const cases: Array<[string, Moment]> = [
    ['foldEarly', at({ type: 'fold' }, limp, 'preflop')],
    ['fold', at({ type: 'fold' }, limp, 'river')],
    ['check', at({ type: 'check' }, free)],
    ['call', at({ type: 'call' }, limp, 'preflop')],
    ['raise', at({ type: 'bet', amount: 300 }, free)],
    ['big', at({ type: 'call' }, bigBet)],
  ];

  it.each(cases)('keeps a %s inside its range, or inside the long-think range', (kind, moment) => {
    const rng = seeded(5);
    const [lo, hi] = PACE_MS[kind as keyof typeof PACE_MS];
    let long = 0;
    for (let i = 0; i < 5000; i += 1) {
      const ms = humanThinkMs(moment, rng);
      const ordinary = ms >= lo && ms <= hi;
      const tank = ms >= LONG_THINK_MS[0] && ms <= Math.min(LONG_THINK_MS[1], CLOCK - CLOCK_MARGIN_MS);
      expect(ordinary || tank).toBe(true);
      if (!ordinary) long += 1;
    }
    // About one in twenty; a big decision's own range overlaps the long think, so it shows none.
    if (kind !== 'big') {
      expect(long).toBeGreaterThan(5000 / LONG_THINK_ONE_IN / 2);
      expect(long).toBeLessThan((5000 / LONG_THINK_ONE_IN) * 2);
    }
  });

  it('leans towards the short end: the typical move is quicker than the middle of its range', () => {
    const rng = seeded(9);
    for (const [kind, moment] of cases) {
      const [lo, hi] = PACE_MS[kind as keyof typeof PACE_MS];
      const times = Array.from({ length: 2001 }, () => humanThinkMs(moment, rng)).sort((a, b) => a - b);
      expect(times[1000]!).toBeLessThan((lo + hi) / 2);
    }
  });

  it('takes longer over bigger decisions', () => {
    const rng = seeded(3);
    const average = (moment: Moment): number => {
      let total = 0;
      for (let i = 0; i < 4000; i += 1) total += humanThinkMs(moment, rng);
      return total / 4000;
    };
    const [foldEarly, , check, call, raise, big] = cases.map(([, moment]) => average(moment));
    expect(foldEarly!).toBeLessThan(check!);
    expect(check!).toBeLessThan(call!);
    expect(call!).toBeLessThan(raise!);
    expect(raise!).toBeLessThan(big!);
  });

  it('never runs the clock out, whatever the clock', () => {
    const rng = seeded(21);
    for (const clockMs of [10_000, 15_000, 20_000, 30_000, 45_000]) {
      for (const [, moment] of cases) {
        for (let i = 0; i < 2000; i += 1) {
          expect(humanThinkMs({ ...moment, clockMs }, rng)).toBeLessThanOrEqual(clockMs - CLOCK_MARGIN_MS);
        }
      }
    }
  });

  it('still moves on a clock shorter than the margin', () => {
    expect(humanThinkMs(at({ type: 'call' }, bigBet, 'river', 2000), seeded(1))).toBe(500);
  });

  it('gives every move the robots can pick a sensible time', () => {
    const rng = seeded(31);
    for (let i = 0; i < 20_000; i += 1) {
      const legal = [free, limp, bigBet][i % 3]!;
      const action = chooseAction(legal, (['caller', 'mixed', 'shover'] as const)[i % 3]!, i % 2 ? 'NLH' : 'PLO4', rng);
      const ms = humanThinkMs(at(action, legal, i % 4 ? 'flop' : 'preflop'), rng);
      expect(ms).toBeGreaterThanOrEqual(1000);
      expect(ms).toBeLessThanOrEqual(CLOCK - CLOCK_MARGIN_MS);
    }
  });

  it('answers "run it twice?" in a few seconds', () => {
    const rng = seeded(2);
    for (let i = 0; i < 2000; i += 1) {
      const ms = runItTwiceMs(rng);
      expect(ms).toBeGreaterThanOrEqual(RUN_IT_TWICE_MS[0]);
      expect(ms).toBeLessThanOrEqual(RUN_IT_TWICE_MS[1]);
    }
  });
});
