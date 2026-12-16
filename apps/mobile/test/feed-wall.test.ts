import { describe, expect, it } from 'vitest';
import { WALL_COLUMNS, WALL_GAP, wallFirstScreen, wallShape } from '../src/lib/feedWall';

describe('the feed wall', () => {
  it('fits three tiles and their gaps inside the screen, at any width', () => {
    for (const width of [320, 360, 375, 390, 393, 414, 430, 768, 1024]) {
      const shape = wallShape(width);
      expect(shape.columns).toBe(WALL_COLUMNS);
      const used = shape.tileWidth * shape.columns + shape.gap * (shape.columns - 1);
      expect(used).toBeLessThanOrEqual(width);
      // Never more than a couple of pixels left over at the right edge.
      expect(width - used).toBeLessThan(WALL_COLUMNS);
      expect(shape.tileHeight).toBeGreaterThan(shape.tileWidth);
    }
  });

  it('gives whole numbers, so tiles sit on the pixel grid', () => {
    const shape = wallShape(392.7);
    expect(Number.isInteger(shape.tileWidth)).toBe(true);
    expect(Number.isInteger(shape.tileHeight)).toBe(true);
  });

  it('draws nothing until the width is known', () => {
    expect(wallShape(0)).toMatchObject({ tileWidth: 0, tileHeight: 0 });
    expect(wallShape(WALL_GAP)).toMatchObject({ tileWidth: 0, tileHeight: 0 });
    expect(wallShape(-10).tileWidth).toBe(0);
  });

  it('counts a screenful in whole rows', () => {
    const shape = wallShape(390);
    const count = wallFirstScreen(shape, 700);
    expect(count % WALL_COLUMNS).toBe(0);
    expect(count * (shape.tileHeight + shape.gap) / WALL_COLUMNS).toBeGreaterThanOrEqual(700);
    // Before the screen has a size, three rows.
    expect(wallFirstScreen(shape, 0)).toBe(WALL_COLUMNS * 3);
    expect(wallFirstScreen(wallShape(0), 700)).toBe(WALL_COLUMNS * 3);
  });
});
