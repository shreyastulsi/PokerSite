import { describe, expect, it } from 'vitest';
import type { Moment } from '../src/lib/replay';
import { STORY_HAND_MS, bigBlinds, storyPace, storyShares } from '../src/lib/storyPlay';

const moment = (kind: Moment['kind'], action: Moment['action'] = null): Moment =>
  ({ end: 0, kind, street: 'preflop', seat: null, action, added: 0, pot: 0, cards: [], label: '' });
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);

describe('a hand playing by itself in a story', () => {
  it('lets a short hand run at its natural pace, folds quicker than raises', () => {
    const pace = storyPace([moment('deal'), moment('action', 'raise'), moment('action', 'fold'), moment('result')]);
    expect(pace[2]!).toBeLessThan(pace[1]!);
    expect(pace[3]!).toBeGreaterThan(pace[1]!);
    expect(sum(pace)).toBeLessThan(STORY_HAND_MS);
  });

  it('squeezes a long hand to about twenty seconds without hurrying the showdown or the result', () => {
    const long = [moment('deal'), ...Array.from({ length: 30 }, (_, i) => moment('action', i % 3 === 0 ? 'raise' : 'call')),
      moment('street'), moment('street'), moment('street'), moment('showdown'), moment('result')];
    const natural = storyPace(long, Infinity);
    const pace = storyPace(long);
    expect(sum(natural)).toBeGreaterThan(STORY_HAND_MS);
    expect(sum(pace)).toBeLessThanOrEqual(STORY_HAND_MS + 50);
    expect(pace.at(-1)).toBe(natural.at(-1));
    expect(pace.at(-2)).toBe(natural.at(-2));
    for (const ms of pace) expect(ms).toBeGreaterThanOrEqual(280);
  });

  it('never squeezes a moment below what the eye can follow, even in an absurdly long hand', () => {
    const endless = Array.from({ length: 200 }, () => moment('action', 'call'));
    for (const ms of storyPace(endless)) expect(ms).toBe(280);
  });

  it('reports how far through the hand each moment ends, finishing at exactly one', () => {
    const shares = storyShares([1000, 1000, 2000]);
    expect(shares).toEqual([0.25, 0.5, 1]);
    expect(storyShares([])).toEqual([]);
  });

  it('writes big blinds the way players say them', () => {
    expect(bigBlinds(300)).toBe('3 BB');
    expect(bigBlinds(1250)).toBe('12.5 BB');
    expect(bigBlinds(50)).toBe('0.5 BB');
    expect(bigBlinds(-420, { sign: true })).toBe('-4.2 BB');
    expect(bigBlinds(420, { sign: true })).toBe('+4.2 BB');
    expect(bigBlinds(15_049)).toBe('150 BB');
  });
});
