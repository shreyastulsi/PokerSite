import { describe, expect, it } from 'vitest';
import { DIPPER, around, crystalPath, openRim, outline } from '../src/lib/tableShape';

const box = { x: 40, y: 50, w: 300, h: 440 };

describe('the outline of the table', () => {
  it('measures a rounded-end table: two straight sides and two half circles', () => {
    expect(outline(box).length).toBeCloseTo(2 * (440 - 300) + Math.PI * 300, 6);
  });

  it('starts at the top, goes clockwise, and points outward all the way round', () => {
    const shape = outline(box);
    expect(shape.at(0)).toMatchObject({ x: 190, y: 50, nx: 0, ny: -1 });
    const quarter = shape.at(shape.length / 4);
    expect(quarter.x).toBeCloseTo(340, 6);
    expect(quarter.y).toBeCloseTo(270, 6);
    expect(quarter.nx).toBeCloseTo(1, 6);
    const half = shape.at(shape.length / 2);
    expect(half.x).toBeCloseTo(190, 6);
    expect(half.y).toBeCloseTo(490, 6);
    expect(half.ny).toBeCloseTo(1, 6);
    for (const p of around(shape, 9)) {
      expect(Math.hypot(p.nx, p.ny)).toBeCloseTo(1, 6);
      // A step outward moves away from the middle of the table.
      expect(Math.hypot(p.x + p.nx - 190, p.y + p.ny - 270)).toBeGreaterThan(Math.hypot(p.x - 190, p.y - 270));
    }
  });

  it('keeps every point on the table edge, inset or not, for tall and wide tables alike', () => {
    for (const shape of [box, { x: 0, y: 0, w: 500, h: 200 }, { x: 10, y: 10, w: 200, h: 200 }]) {
      for (const inset of [0, 12]) {
        const points = around(outline(shape, inset), 7);
        expect(points.length).toBeGreaterThan(20);
        for (const p of points) {
          expect(p.x).toBeGreaterThanOrEqual(shape.x + inset - 1e-6);
          expect(p.x).toBeLessThanOrEqual(shape.x + shape.w - inset + 1e-6);
          expect(p.y).toBeGreaterThanOrEqual(shape.y + inset - 1e-6);
          expect(p.y).toBeLessThanOrEqual(shape.y + shape.h - inset + 1e-6);
        }
      }
    }
  });

  it('wraps round: a distance past the end is the same point as one lap earlier', () => {
    const shape = outline(box);
    const a = shape.at(123);
    const b = shape.at(123 + shape.length);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.y).toBeCloseTo(a.y, 6);
  });
});

describe('the engravings', () => {
  it('draws a snow crystal with six arms that stays inside its radius', () => {
    const path = crystalPath(100, 100, 40);
    const numbers = path.match(/-?\d+(\.\d+)?/g)!.map(Number);
    for (let i = 0; i < numbers.length; i += 2) {
      expect(Math.hypot(numbers[i]! - 100, numbers[i + 1]! - 100)).toBeLessThanOrEqual(40.1);
    }
    // Six spokes reach the full radius.
    let tips = 0;
    for (let i = 0; i < numbers.length; i += 2) if (Math.abs(Math.hypot(numbers[i]! - 100, numbers[i + 1]! - 100) - 40) < 0.1) tips += 1;
    expect(tips).toBe(6);
  });

  it('has the seven stars of the Big Dipper inside its box', () => {
    expect(DIPPER).toHaveLength(7);
    expect(DIPPER.every(([x, y]) => x >= 0 && x <= 1 && y >= 0 && y <= 1)).toBe(true);
  });
});

describe('where the crystals grow', () => {
  const rim = outline(box);
  // Six seats: one at each end and two down each side.
  const seats = [[190, 50], [190, 490], [40, 180], [40, 360], [340, 180], [340, 360]].map(([x, y]) => ({ x: x!, y: y! }));

  it('picks the gaps between the seats, never a spot beside one', () => {
    const spots = openRim(rim, seats, 4);
    expect(spots).toHaveLength(4);
    for (const spot of spots) {
      const nearest = Math.min(...seats.map((s) => Math.hypot(s.x - spot.x, s.y - spot.y)));
      expect(nearest).toBeGreaterThan(60);
    }
  });

  it('keeps them apart from each other', () => {
    const spots = openRim(rim, seats, 4);
    for (const a of spots) for (const b of spots) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(40);
  });

  it('gives the same answer every time, and none for an empty table shape', () => {
    expect(openRim(rim, seats, 4)).toEqual(openRim(rim, seats, 4));
    expect(openRim(outline({ x: 0, y: 0, w: 0, h: 0 }), seats, 4)).toEqual([]);
  });
});
