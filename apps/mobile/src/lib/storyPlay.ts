import type { Moment } from './replay';

/**
 * How a hand plays by itself inside a story. The replayer gives every moment the same time; a story
 * should feel like a highlight, so folds go by quickly, a big bet and the showdown are held, and a
 * long hand is squeezed until the whole thing fits in about twenty seconds.
 */
export const STORY_HAND_MS = 20_000;
/** No moment is squeezed below this, or the eye cannot follow the chips. */
const SHORTEST_MS = 280;

function naturalMs(moment: Moment): number {
  if (moment.kind === 'deal') return 900;
  if (moment.kind === 'street') return 1000;
  if (moment.kind === 'showdown') return 1700;
  if (moment.kind === 'result') return 2400;
  switch (moment.action) {
    case 'fold': return 450;
    case 'check': return 550;
    case 'call': return 800;
    case 'allIn': return 1400;
    default: return 1100;
  }
}

/** How long each moment stays up, in order. The showdown and the result are never hurried. */
export function storyPace(list: readonly Moment[], cap = STORY_HAND_MS): number[] {
  const natural = list.map(naturalMs);
  const held = (m: Moment) => m.kind === 'showdown' || m.kind === 'result';
  const fixed = list.reduce((sum, m, i) => sum + (held(m) ? natural[i]! : 0), 0);
  const loose = natural.reduce((sum, ms) => sum + ms, 0) - fixed;
  if (fixed + loose <= cap || loose === 0) return natural;
  const squeeze = Math.max(0, cap - fixed) / loose;
  return list.map((m, i) => (held(m) ? natural[i]! : Math.max(SHORTEST_MS, Math.round(natural[i]! * squeeze))));
}

/** How far through the hand each moment's end is, from 0 to 1. The last is always 1. */
export function storyShares(pace: readonly number[]): number[] {
  const total = pace.reduce((sum, ms) => sum + ms, 0);
  let run = 0;
  return pace.map((ms) => { run += ms; return total > 0 ? run / total : 1; });
}

/**
 * Amounts in a posted hand come either as money or in big blinds, where one big blind is 100.
 * Big blinds are written the way players say them: "3 BB", "12.5 BB".
 */
export function bigBlinds(units: number, options: { sign?: boolean } = {}): string {
  const value = Math.round(Math.abs(units)) / 100;
  const text = value >= 100 ? String(Math.round(value)) : String(Math.round(value * 10) / 10);
  const sign = units < 0 ? '-' : options.sign && units > 0 ? '+' : '';
  return `${sign}${text} BB`;
}
