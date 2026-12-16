import { useId, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, G, LinearGradient, Polygon, Polyline, RadialGradient, Rect, Stop } from 'react-native-svg';
import { caveLook } from '@/iceLooks';

/**
 * MOCKS ONLY, not for merging. An ice cave round the edge of a screen: crystals of blue ice growing in
 * from the sides, with the middle left as bright snow haze so the page stays readable. Three strengths:
 *   d  corners: crystals in the four corners only
 *   e  walls: a wall of ice down both sides
 *   f  cave: thicker walls and ice hanging from the top
 * It is drawn from numbers, the same on every run, and never takes a touch.
 */
type P = [number, number];
interface Shard { kind: 'shard'; id: number; depth: number; from: P; to: P; lit: string[]; dark: string[]; ridge: string }
interface Wall { kind: 'wall'; side: number; points: string; x0: number; x1: number }

function rand(i: number, salt: number): number { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); }
const pt = (p: P) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`;

/** One crystal: a prism with a pointed end, split along a ridge into a lit side and a shaded side. */
function shard(out: (Shard | Wall)[], id: number, bx: number, by: number, angle: number, len: number, wid: number, lit: number, depth: number) {
  const dx = Math.cos(angle), dy = Math.sin(angle), px = -dy, py = dx;
  const t = 0.66 + rand(id, 1) * 0.16, r = (0.32 + rand(id, 2) * 0.36 - 0.5) * wid, skew = (rand(id, 3) - 0.5) * wid * 0.5;
  const at = (along: number, across: number): P => [bx + dx * along + px * across, by + dy * along + py * across];
  const BL = at(0, wid / 2), BR = at(0, -wid / 2), SL = at(len * t, wid * 0.46), SR = at(len * t, -wid * 0.46);
  const T = at(len, skew), R0 = at(0, r), R1 = at(len * t * 0.96, r * 0.9);
  const A = [[BL, SL, R1, R0], [SL, T, R1]], B = [[R0, R1, SR, BR], [R1, T, SR]];
  const litFaces = lit > 0 ? A : B, darkFaces = lit > 0 ? B : A;
  out.push({ kind: 'shard', id, depth, from: [bx, by], to: T, lit: litFaces.map((f) => f.map(pt).join(' ')), dark: darkFaces.map((f) => f.map(pt).join(' ')), ridge: [R0, R1, T].map(pt).join(' ') });
}

/** level: 1 corners, 2 walls, 3 cave. */
function cave(width: number, height: number, level: number): (Shard | Wall)[] {
  const out: (Shard | Wall)[] = [];
  const reach = width * (level === 3 ? 0.2 : level === 2 ? 0.135 : 0.2);
  let id = 0;
  for (const side of [0, 1]) {
    const X = (x: number) => (side === 0 ? x : width - x);
    const flip = (a: number) => (side === 0 ? a : Math.PI - a);
    const lit = side === 0 ? -1 : 1;
    if (level >= 2) {
      // The wall itself: a jagged strip against the edge.
      const pts: P[] = [[X(-2), -2]];
      const n = 14;
      for (let i = 0; i <= n; i += 1) {
        const y = (height * i) / n, edge = Math.abs((2 * i) / n - 1);
        const w = reach * (0.28 + 0.34 * edge * edge + rand(i + side * 40, 7) * 0.2);
        pts.push([X(w), y + (rand(i + side * 40, 8) - 0.5) * 20]);
      }
      pts.push([X(-2), height + 2]);
      out.push({ kind: 'wall', side, points: pts.map(pt).join(' '), x0: X(0), x1: X(reach * 0.8) });
    }
    // Crystals growing in from the edge, at two depths.
    for (const depth of [0, 1]) {
      const step = depth === 0 ? 62 : 46;
      for (let y = -20; y < height + 60; y += step) {
        id += 1;
        const yy = y + (rand(id, 11) - 0.5) * step * 0.8;
        const edge = Math.min(1, Math.abs((2 * yy) / height - 1)); // 0 halfway down the side, 1 at a corner
        let size: number;
        if (level === 1) { if (edge < 0.62) continue; size = ((edge - 0.55) / 0.45) * 1.15; } else size = 0.55 + 0.75 * edge * edge;
        if (level === 3) size *= 1.12;
        const up = yy > height * 0.5 || rand(id, 12) > 0.35; // most grow upward; near the top some hang
        const steep = 0.35 + rand(id, 13) * 0.8; // radians off the vertical
        const a = up ? -Math.PI / 2 + steep : Math.PI / 2 - steep * 1.1;
        const len = (reach * (depth === 0 ? 1.5 : 1.05) * size * (0.7 + rand(id, 14) * 0.6)) / Math.max(0.45, Math.sin(steep) + 0.25);
        const wid = len * (0.3 + rand(id, 15) * 0.2);
        const bx = -6 - rand(id, 16) * 6 + (depth === 0 ? 0 : -2);
        shard(out, id, X(bx), yy + (up ? len * 0.25 : -len * 0.2), flip(a), Math.min(len, height * 0.2), Math.min(wid, 58), lit, depth);
      }
    }
  }
  if (level === 3) {
    // The roof: ice hanging from the top edge, longest by the corners.
    for (let i = 0; i < 11; i += 1) {
      id += 1;
      const x = (width * (i + rand(id, 21))) / 11, edge = Math.abs((2 * x) / width - 1);
      const len = 16 + edge * edge * 60 + rand(id, 22) * 18;
      shard(out, id, x, -8, Math.PI / 2 + (rand(id, 23) - 0.5) * 0.5 + (x < width / 2 ? -0.25 : 0.25) * edge, len, len * 0.4 + 8, x < width / 2 ? -1 : 1, i % 2);
    }
  }
  out.sort((a, b) => (a.kind === 'wall' ? -1 : b.kind === 'wall' ? 1 : a.depth - b.depth));
  return out;
}

export function IceCave() {
  const look = caveLook();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const level = look === 'd' ? 1 : look === 'e' ? 2 : 3;
  const shapes = useMemo(() => (look && size.width > 0 ? cave(size.width, size.height, level) : []), [look, level, size.width, size.height]);
  if (!look) return null;
  const { width, height } = size;
  return (
    <View pointerEvents="none" testID="ice-cave" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]}
      accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      onLayout={(e) => setSize({ width: Math.round(e.nativeEvent.layout.width), height: Math.round(e.nativeEvent.layout.height) })}>
      {width > 0 && height > 0 ? (
        <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
          <Defs>
            <RadialGradient id={`haze${uid}`} cx="0.5" cy="0.45" rx="0.6" ry="0.6">
              <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
              <Stop offset="0.7" stopColor="#FFFFFF" stopOpacity={0.75} />
              <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
            </RadialGradient>
            {shapes.map((s) => (s.kind === 'wall' ? (
              <LinearGradient key={`w${s.side}`} id={`w${uid}${s.side}`} gradientUnits="userSpaceOnUse" x1={s.x0} y1={0} x2={s.x1} y2={0}>
                <Stop offset="0" stopColor="#1F7FD0" stopOpacity={1} />
                <Stop offset="0.55" stopColor="#6CC6EE" stopOpacity={0.85} />
                <Stop offset="1" stopColor="#C9ECFA" stopOpacity={0.5} />
              </LinearGradient>
            ) : (
              <G key={`g${s.id}`}>
                <LinearGradient id={`l${uid}${s.id}`} gradientUnits="userSpaceOnUse" x1={s.from[0]} y1={s.from[1]} x2={s.to[0]} y2={s.to[1]}>
                  <Stop offset="0" stopColor={s.depth === 0 ? '#8ED3F2' : '#6CC8F0'} /><Stop offset="1" stopColor={s.depth === 0 ? '#F4FBFF' : '#FFFFFF'} />
                </LinearGradient>
                <LinearGradient id={`d${uid}${s.id}`} gradientUnits="userSpaceOnUse" x1={s.from[0]} y1={s.from[1]} x2={s.to[0]} y2={s.to[1]}>
                  <Stop offset="0" stopColor={s.depth === 0 ? '#4BA9E2' : '#1670C8'} /><Stop offset="1" stopColor={s.depth === 0 ? '#C5E9F9' : '#8FD6F5'} />
                </LinearGradient>
              </G>
            )))}
          </Defs>
          <Rect x={0} y={0} width={width} height={height} fill={`url(#haze${uid})`} />
          {shapes.map((s) => (s.kind === 'wall' ? (
            <Polygon key={`w${s.side}`} points={s.points} fill={`url(#w${uid}${s.side})`} />
          ) : (
            <G key={`s${s.id}`} opacity={s.depth === 0 ? 0.7 : 1}>
              <Polygon points={s.lit[0]} fill={`url(#l${uid}${s.id})`} />
              <Polygon points={s.lit[1]} fill={`url(#l${uid}${s.id})`} />
              <Polygon points={s.lit[1]} fill="#FFFFFF" opacity={0.35} />
              <Polygon points={s.dark[0]} fill={`url(#d${uid}${s.id})`} />
              <Polygon points={s.dark[1]} fill={`url(#d${uid}${s.id})`} />
              <Polygon points={s.dark[1]} fill="#0B4FA8" opacity={0.12} />
              <Polyline points={s.ridge} fill="none" stroke="#FFFFFF" strokeWidth={0.9} opacity={0.8} />
            </G>
          )))}
        </Svg>
      ) : null}
    </View>
  );
}
