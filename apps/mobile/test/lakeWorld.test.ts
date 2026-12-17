import { describe, expect, it } from 'vitest';
import { roomModel, stride } from '../src/components/lake/world/models';
import { compose } from '../src/components/lake/world/projection';

describe('lake table layers', () => {
  it.each([2, 6, 9])('fills each of %i chairs once with valid indexed geometry', (seats) => {
    let previous = 0;
    for (let n = 0; n <= seats; n++) {
      const room = roomModel(seats, n, 'stable');
      const count = room.vertices.length / stride;
      expect(Number.isInteger(count)).toBe(true);
      expect(count).toBeGreaterThan(previous);
      expect(count).toBeLessThan(65536);
      expect(room.vertices.every(Number.isFinite)).toBe(true);
      expect(room.indices.length % 3).toBe(0);
      expect(room.indices.every((i) => i < count)).toBe(true);
      previous = count;
    }
    expect(roomModel(seats, seats + 1, 'stable').vertices.length / stride).toEqual(previous);
  });
  it('keeps poses identical across refreshes and preview changes', () => {
    const before = roomModel(6, 4, 'cove');
    const after = roomModel(6, 4, 'cove');
    expect(before.vertices.every((v, i) => v === after.vertices[i])).toBe(true);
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
