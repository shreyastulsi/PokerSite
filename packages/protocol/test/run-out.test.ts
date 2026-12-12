import { describe, expect, it } from 'vitest';
import { DEFAULT_RUN_OUT, runOutDurationMs, runOutSteps, type Card } from '../src/index';

const cards = (text: string): Card[] => (text === '' ? [] : (text.split(' ') as Card[]));

describe('pacing an all-in board', () => {
  it('shows flop, turn and river one at a time after a pre-flop all-in', () => {
    const steps = runOutSteps([[]], [cards('Ah Kd 7c 2s 9h')]);
    expect(steps).toEqual([
      [[]],
      [cards('Ah Kd 7c')],
      [cards('Ah Kd 7c 2s')],
      [cards('Ah Kd 7c 2s 9h')],
    ]);
  });

  it('treats a hand with no board yet the same as an empty board', () => {
    expect(runOutSteps([], [cards('Ah Kd 7c 2s 9h')])).toHaveLength(4);
  });

  it('shows only the streets still to come after an all-in on the flop or turn', () => {
    expect(runOutSteps([cards('Ah Kd 7c')], [cards('Ah Kd 7c 2s 9h')])).toEqual([
      [cards('Ah Kd 7c')], [cards('Ah Kd 7c 2s')], [cards('Ah Kd 7c 2s 9h')],
    ]);
    expect(runOutSteps([cards('Ah Kd 7c 2s')], [cards('Ah Kd 7c 2s 9h')])).toEqual([
      [cards('Ah Kd 7c 2s')], [cards('Ah Kd 7c 2s 9h')],
    ]);
  });

  it('fills two boards one after the other, both starting from the cards they share', () => {
    const steps = runOutSteps([cards('Ah Kd 7c')], [cards('Ah Kd 7c 2s 9h'), cards('Ah Kd 7c Tc 4d')]);
    expect(steps).toEqual([
      [cards('Ah Kd 7c'), cards('Ah Kd 7c')],
      [cards('Ah Kd 7c 2s'), cards('Ah Kd 7c')],
      [cards('Ah Kd 7c 2s 9h'), cards('Ah Kd 7c')],
      [cards('Ah Kd 7c 2s 9h'), cards('Ah Kd 7c Tc')],
      [cards('Ah Kd 7c 2s 9h'), cards('Ah Kd 7c Tc 4d')],
    ]);
  });

  it('always ends on the finished boards and never repeats or skips a card', () => {
    const after = [cards('Ah Kd 7c 2s 9h'), cards('Qh Jd 6c 3s 8h')];
    const steps = runOutSteps([[]], after);
    expect(steps.at(-1)).toEqual(after);
    expect(steps).toHaveLength(1 + 6);
    for (let i = 1; i < steps.length; i += 1) {
      const grew = steps[i]!.flat().length - steps[i - 1]!.flat().length;
      expect([1, 3]).toContain(grew);
    }
  });

  it('paces nothing when no cards were dealt after the betting ended', () => {
    expect(runOutSteps([cards('Ah Kd 7c 2s 9h')], [cards('Ah Kd 7c 2s 9h')])).toEqual([]);
    expect(runOutSteps([[]], [[]])).toEqual([]);
    expect(runOutSteps([[]], [])).toEqual([]);
  });

  it('paces nothing when the finished board does not continue from what was showing', () => {
    expect(runOutSteps([cards('Ah Kd 7c')], [cards('Qh Kd 7c 2s 9h')])).toEqual([]);
    expect(runOutSteps([cards('Ah Kd 7c'), cards('Ah Kd 7c')], [cards('Ah Kd 7c 2s 9h')])).toEqual([]);
  });

  it('takes the reveal time plus one street time per street, and no time for no streets', () => {
    expect(runOutDurationMs(0, DEFAULT_RUN_OUT)).toBe(0);
    expect(runOutDurationMs(3, { revealMs: 1000, streetMs: 1100 })).toBe(4300);
    expect(runOutDurationMs(6, { revealMs: 0, streetMs: 0 })).toBe(0);
    // The number of streets is the number of steps after the starting position.
    expect(runOutSteps([[]], [cards('Ah Kd 7c 2s 9h')]).length - 1).toBe(3);
  });
});
