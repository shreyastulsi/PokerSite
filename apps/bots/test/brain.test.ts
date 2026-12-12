import { describe, expect, it } from 'vitest';
import type { GameType, LegalActions } from '@poker/protocol';
import { chooseAction, type Style } from '../src/brain';
import { seeded } from '../src/soak';

const STYLES: Style[] = ['caller', 'mixed', 'shover'];
const GAMES: GameType[] = ['NLH', 'PLO4'];

/** A random but self-consistent set of offered moves. */
function randomOffer(rng: () => number): LegalActions {
  const canCheck = rng() < 0.5;
  const callAmount = canCheck ? 0 : 1 + Math.floor(rng() * 500);
  const canRaise = rng() < 0.7;
  const minRaiseTo = canRaise ? callAmount + 1 + Math.floor(rng() * 200) : 0;
  const maxRaiseTo = canRaise ? minRaiseTo + Math.floor(rng() * 2000) : 0;
  return {
    canFold: !canCheck || rng() < 0.5, canCheck, callAmount, canCall: !canCheck, canRaise,
    minRaiseTo, maxRaiseTo, isBet: canCheck && rng() < 0.8, potAfterCall: Math.floor(rng() * 3000),
  };
}

describe('how a robot picks its move', () => {
  it('only ever picks a move that was offered, with a whole-cent amount inside the offered range', () => {
    const rng = seeded(11);
    for (let i = 0; i < 20_000; i += 1) {
      const legal = randomOffer(rng);
      const style = STYLES[i % STYLES.length]!;
      const game = GAMES[i % GAMES.length]!;
      const action = chooseAction(legal, style, game, rng);
      switch (action.type) {
        case 'fold': expect(legal.canFold).toBe(true); break;
        case 'check': expect(legal.canCheck).toBe(true); break;
        case 'call': expect(legal.canCall).toBe(true); break;
        case 'allIn':
          expect(legal.canRaise).toBe(true);
          expect(game).toBe('NLH');
          break;
        case 'bet': case 'raise':
          expect(legal.canRaise).toBe(true);
          expect(action.type).toBe(legal.isBet ? 'bet' : 'raise');
          expect(Number.isInteger(action.amount)).toBe(true);
          expect(action.amount).toBeGreaterThanOrEqual(legal.minRaiseTo);
          expect(action.amount).toBeLessThanOrEqual(legal.maxRaiseTo);
          break;
      }
    }
  });

  it('never folds when checking is free and never raises when raising is not offered', () => {
    const rng = seeded(3);
    const free: LegalActions = { canFold: true, canCheck: true, callAmount: 0, canCall: false, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0, isBet: true, potAfterCall: 40 };
    for (let i = 0; i < 2000; i += 1) {
      expect(chooseAction(free, STYLES[i % 3]!, 'NLH', rng)).toEqual({ type: 'check' });
    }
  });

  it('uses every kind of move, so the check really covers them', () => {
    const rng = seeded(5);
    const facing: LegalActions = { canFold: true, canCheck: false, callAmount: 20, canCall: true, canRaise: true, minRaiseTo: 40, maxRaiseTo: 1000, isBet: false, potAfterCall: 70 };
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i += 1) seen.add(chooseAction(facing, STYLES[i % 3]!, 'NLH', rng).type);
    expect([...seen].sort()).toEqual(['allIn', 'call', 'fold', 'raise']);
  });
});
