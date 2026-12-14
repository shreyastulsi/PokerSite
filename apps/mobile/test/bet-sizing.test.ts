import { describe, expect, it } from 'vitest';
import { PRESETS, clampRaise, potRaise, typedRaise } from '../src/lib/betSizing';

// Facing a bet of $0.20 with $0.75 in the pot once called; the smallest raise is to $0.40 and the stack allows $9.80.
const bounds = { minRaiseTo: 40, maxRaiseTo: 980, potAfterCall: 75 };

describe('bet sizes offered at the table', () => {
  it('never leaves the bounds the server sent', () => {
    expect(clampRaise(bounds, 10)).toBe(40);
    expect(clampRaise(bounds, 5000)).toBe(980);
    expect(clampRaise(bounds, 123.4)).toBe(123);
    expect(clampRaise(bounds, Number.NaN)).toBe(40);
    expect(clampRaise(bounds, Number.POSITIVE_INFINITY)).toBe(40);
  });

  it('works the pot shortcuts out from the pot after calling', () => {
    expect(potRaise(bounds, 20, 1)).toBe(95);      // call 20, then raise by the 75 pot
    expect(potRaise(bounds, 20, 0.5)).toBe(58);    // 20 + 37.5, to the cent
    expect(potRaise(bounds, 20, 0.75)).toBe(76);
    expect(PRESETS.map((p) => p.fraction)).toEqual([0.5, 0.75, 1]);
  });

  it('holds a shortcut to the minimum raise and to the stack', () => {
    expect(potRaise({ ...bounds, potAfterCall: 10 }, 20, 0.5)).toBe(40);
    expect(potRaise({ ...bounds, maxRaiseTo: 60 }, 20, 1)).toBe(60);
    // When the only raise is all-in, every shortcut is that.
    expect(potRaise({ minRaiseTo: 300, maxRaiseTo: 300, potAfterCall: 75 }, 20, 0.5)).toBe(300);
  });

  it('reads a typed dollar amount, and refuses nonsense', () => {
    expect(typedRaise(bounds, '0.60')).toBe(60);
    expect(typedRaise(bounds, '$1.25')).toBe(125);
    expect(typedRaise(bounds, '1,000')).toBe(980);
    expect(typedRaise(bounds, '0.01')).toBe(40);
    expect(typedRaise(bounds, '')).toBeNull();
    expect(typedRaise(bounds, 'abc')).toBeNull();
  });
});
