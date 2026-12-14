import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { getItem, setItem } from './storage';
import { setState, useStore } from './store';

/**
 * The "weather": snow falling in the light theme, the northern lights shifting in the dark one.
 * Decoration only, and one switch turns all of it off. This file holds the switch and the numbers
 * that place the flakes and stars; the drawing is in components/Weather.tsx.
 */
let loaded = false;

/** Whether the weather should be moving on this screen right now: switched on, and the screen is in front. */
export function useWeather(): boolean {
  const on = useStore((s) => s.weather);
  const [focused, setFocused] = useState(true);
  useFocusEffect(useCallback(() => { setFocused(true); return () => setFocused(false); }, []));
  // The saved choice wins. With none saved, follow the phone's "reduce motion" setting.
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    void (async () => {
      const saved = await getItem('weather');
      if (saved === 'on' || saved === 'off') setState({ weather: saved === 'on' });
      else if (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)) setState({ weather: false });
    })();
  }, []);
  return on && focused;
}

export function setWeather(on: boolean): void {
  setState({ weather: on });
  void setItem('weather', on ? 'on' : 'off');
}

/** A repeatable "random" number from 0 to 1 for item `i`: the same flakes in the same places every time, with no pattern the eye can pick out. */
export function scatter(i: number, salt = 0): number {
  const value = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

export interface Flake {
  /** Where it falls, as a share of the width (0 to 1). */
  x: number;
  size: number;
  opacity: number;
  /** How long one fall takes, in milliseconds: big flakes are nearer and fall faster. */
  fallMs: number;
  /** How far it drifts from side to side, in pixels. */
  sway: number;
  /** How far down it already is when the snow starts (0 to 1), so the sky is full from the first moment. */
  start: number;
}

/** The flakes of one snowfall. Mostly small and faint, a few large and near. */
export function flakes(count: number): Flake[] {
  return Array.from({ length: count }, (_, i) => {
    const near = scatter(i, 1);
    const size = 3 + near * near * 5;
    return {
      x: (i + 0.15 + scatter(i, 2) * 0.7) / count,
      size,
      opacity: 0.55 + near * 0.4,
      fallMs: 15000 - near * 7000 + scatter(i, 3) * 2500,
      sway: 6 + scatter(i, 4) * 14,
      start: scatter(i, 5),
    };
  });
}

export interface Twinkler { x: number; y: number; size: number; periodMs: number; delayMs: number }

/** Stars that brighten and dim. `x` and `y` are shares of the area (0 to 1); `rim` keeps them out of the middle, where a table stands. */
export function twinklers(count: number, rim = false): Twinkler[] {
  return Array.from({ length: count }, (_, i) => {
    let x = scatter(i, 6);
    const y = scatter(i, 7);
    // Push a star that would sit behind the table out towards the nearer side.
    if (rim && x > 0.14 && x < 0.86 && y > 0.12) x = x < 0.5 ? x * 0.2 : 1 - (1 - x) * 0.2;
    return { x, y, size: 1.5 + scatter(i, 8) * 1.8, periodMs: 1800 + scatter(i, 9) * 2600, delayMs: scatter(i, 10) * 2400 };
  });
}

/** Where each ray of the northern lights stands: left edge, width, lower edge, height and strength, on a 100 by 100 sheet. */
export interface Ray { x: number; width: number; lower: number; height: number; strength: number }

/** One curtain of the lights. A different `phase` gives a curtain with its folds in different places. */
export function curtain(phase = 0, count = 64): Ray[] {
  return Array.from({ length: count }, (_, n) => {
    const i = n + phase;
    return {
      x: n * (100 / count),
      width: 100 / count + 0.2,
      // The lower edge wanders like the hem of a curtain.
      lower: 27 + 5 * Math.sin(i * 0.21 + 0.6) + 2.5 * Math.sin(i * 0.57),
      height: 25 + 6 * Math.sin(i * 0.45 + 2) + 3 * Math.sin(i * 1.15),
      strength: Math.max(0.12, 0.5 + 0.3 * Math.sin(i * 0.26 + 0.4) + 0.2 * Math.sin(i * 0.95 + 1)),
    };
  });
}
