import { describe, expect, it, vi } from 'vitest';

// The switch half of the file needs the phone; only the arithmetic is tested here.
vi.mock('react-native', () => ({ AccessibilityInfo: {} }));
vi.mock('expo-router', () => ({ useFocusEffect: () => undefined }));
vi.mock('../src/lib/storage', () => ({ getItem: async () => null, setItem: async () => undefined }));

import { curtain, flakes, scatter, twinklers } from '../src/lib/weather';

describe('the weather', () => {
  it('scatters the same way every time, always between 0 and 1', () => {
    const values = Array.from({ length: 200 }, (_, i) => scatter(i, 3));
    expect(values).toEqual(Array.from({ length: 200 }, (_, i) => scatter(i, 3)));
    expect(values.every((v) => v >= 0 && v < 1)).toBe(true);
  });

  it('spreads the snow across the whole width, small and faint enough to read cards through', () => {
    const snow = flakes(22);
    expect(snow).toHaveLength(22);
    expect(snow.every((f) => f.x >= 0 && f.x <= 1)).toBe(true);
    // One flake in each strip of the width, so there is never a bare side or a clump.
    expect(new Set(snow.map((f) => Math.floor(f.x * 22))).size).toBe(22);
    expect(snow.every((f) => f.size >= 3 && f.size <= 8)).toBe(true);
    expect(snow.every((f) => f.fallMs >= 7000)).toBe(true);
    expect(snow.every((f) => f.start >= 0 && f.start < 1)).toBe(true);
  });

  it('keeps the stars at a table to the edges, clear of the cards', () => {
    const stars = twinklers(40, true);
    expect(stars.every((s) => s.y <= 0.12 || s.x <= 0.14 || s.x >= 0.86)).toBe(true);
    expect(twinklers(40).some((s) => s.x > 0.3 && s.x < 0.7 && s.y > 0.3)).toBe(true);
  });

  it('draws two curtains of the lights with their folds in different places', () => {
    const one = curtain(0);
    const two = curtain(23);
    expect(one).toHaveLength(64);
    expect(one.every((ray) => ray.strength >= 0.12 && ray.strength <= 1 && ray.height > 0 && ray.lower - ray.height >= -12)).toBe(true);
    expect(one.map((ray) => ray.lower.toFixed(2))).not.toEqual(two.map((ray) => ray.lower.toFixed(2)));
  });
});
