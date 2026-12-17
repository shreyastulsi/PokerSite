import { describe, expect, it } from 'vitest';
import { finishFor, seating } from '../src/lib/tableIllustration';
import { compose } from '../src/components/lake/world/projection';

describe('lake table layers', () => {
  it.each([2, 6, 9])('keeps %i chairs stable as players arrive', (seats) => {
    const full = seating('stable', seats, seats);
    expect(full.length).toBe(seats);
    expect(new Set(full.map((c) => c.row + c.x)).size).toBe(seats);
    for (let n = 0; n <= seats; n++) {
      const chairs = seating('stable', seats, n);
      expect(chairs.filter((c) => c.filled)).toEqual(full.slice(0, n));
      expect(chairs.filter((c) => c.art === c.row)).toHaveLength(seats - n);
      expect(chairs.map((c) => c.x)).toEqual(full.map((c) => c.x));
    }
  });
  it('reserves the fan inlay for the highest stakes', () => {
    expect([10, 50, 100, 200, 500, 1000].map(finishFor)).toEqual([
      'walnut',
      'walnut',
      'sapphire',
      'sapphire',
      'sapphire',
      'summit',
    ]);
  });
  it.each([
    [320, 420],
    [375, 520],
    [390, 685],
    [398, 620],
    [560, 710],
  ])('keeps resting controls clear at %i by %i', (w, h) => {
    for (let n = 1; n <= 4; n++) {
      const marks = compose(w, h, n);
      expect(marks.length).toBe(n);
      const labelWidth = Math.min(n === 4 ? w * 0.44 : w * 0.54, 218);
      const boxes = marks.map(({ x, y, size }) => ({
        x,
        top: y - size * 0.255,
        bottom: y + size * 0.335 + 44,
      }));
      boxes.forEach((b, i) => {
        expect(b.top).toBeGreaterThan(0);
        expect(b.bottom).toBeLessThan(h);
        for (const a of boxes.slice(0, i)) {
          expect(Math.abs(a.x - b.x) >= labelWidth || a.bottom < b.top).toBe(true);
        }
      });
    }
  });
});
