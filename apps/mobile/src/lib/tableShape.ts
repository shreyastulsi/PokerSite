/**
 * The outline of the table: a rectangle with fully rounded ends. This walks round it, so that
 * things can be placed along the rail (the cuts between blocks of ice, a row of lights) and
 * pointed outward from it (crystals). Pure geometry, no drawing.
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface RimPoint { x: number; y: number; /** Unit vector pointing out of the table. */ nx: number; ny: number }

export interface Outline {
  /** How far it is all the way round. */
  length: number;
  /** The point `distance` along the outline, clockwise from the top of the table. */
  at(distance: number): RimPoint;
}

export function outline(box: Box, inset = 0): Outline {
  const x = box.x + inset;
  const y = box.y + inset;
  const w = Math.max(0, box.w - 2 * inset);
  const h = Math.max(0, box.h - 2 * inset);
  const r = Math.min(w, h) / 2;
  const flatW = w - 2 * r;
  const flatH = h - 2 * r;
  const arc = (Math.PI * r) / 2;
  // Clockwise from the middle of the top: half the top edge, a corner, the right side, and so on round.
  const parts = [flatW / 2, arc, flatH, arc, flatW, arc, flatH, arc, flatW / 2];
  const length = parts.reduce((sum, part) => sum + part, 0);
  const corner = (cx: number, cy: number, from: number, d: number): RimPoint => {
    const angle = from + (r === 0 ? 0 : d / r);
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle), nx: Math.cos(angle), ny: Math.sin(angle) };
  };
  return {
    length,
    at(distance) {
      let d = length === 0 ? 0 : ((distance % length) + length) % length;
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i]!;
        if (d > part && i < parts.length - 1) { d -= part; continue; }
        switch (i) {
          case 0: return { x: x + w / 2 + d, y, nx: 0, ny: -1 };
          case 1: return corner(x + w - r, y + r, -Math.PI / 2, d);
          case 2: return { x: x + w, y: y + r + d, nx: 1, ny: 0 };
          case 3: return corner(x + w - r, y + h - r, 0, d);
          case 4: return { x: x + w - r - d, y: y + h, nx: 0, ny: 1 };
          case 5: return corner(x + r, y + h - r, Math.PI / 2, d);
          case 6: return { x, y: y + h - r - d, nx: -1, ny: 0 };
          case 7: return corner(x + r, y + r, Math.PI, d);
          default: return { x: x + r + d, y, nx: 0, ny: -1 };
        }
      }
      return { x: x + w / 2, y, nx: 0, ny: -1 };
    },
  };
}

/** Evenly spaced points all the way round, about `gap` apart. */
export function around(shape: Outline, gap: number): RimPoint[] {
  const count = Math.max(1, Math.round(shape.length / gap));
  return Array.from({ length: count }, (_, i) => shape.at((i / count) * shape.length));
}

/**
 * A six-armed snow crystal as an SVG path: six spokes, each with two pairs of side branches and a
 * small hexagon at the heart. `turn` rotates it, in radians.
 */
export function crystalPath(cx: number, cy: number, radius: number, turn = 0): string {
  const point = (angle: number, distance: number, from = { x: cx, y: cy }) =>
    `${(from.x + Math.cos(angle) * distance).toFixed(1)} ${(from.y + Math.sin(angle) * distance).toFixed(1)}`;
  const parts: string[] = [];
  for (let arm = 0; arm < 6; arm += 1) {
    const angle = turn + (arm * Math.PI) / 3;
    parts.push(`M${point(angle, radius * 0.14)} L${point(angle, radius)}`);
    for (const [along, reach] of [[0.46, 0.3], [0.72, 0.2]] as const) {
      const root = { x: cx + Math.cos(angle) * radius * along, y: cy + Math.sin(angle) * radius * along };
      parts.push(`M${point(angle + Math.PI / 3, radius * reach, root)} L${root.x.toFixed(1)} ${root.y.toFixed(1)} L${point(angle - Math.PI / 3, radius * reach, root)}`);
    }
    // One side of the hexagon at the heart.
    parts.push(`M${point(angle, radius * 0.14)} L${point(angle + Math.PI / 3, radius * 0.14)}`);
  }
  return parts.join(' ');
}

/** The seven stars of the Big Dipper, part of the Great Bear, in a box one unit wide: handle first, then round the bowl.
 * The last two are the pointers: the line from the sixth through the seventh leads to the North Star. */
export const DIPPER: readonly (readonly [number, number])[] = [
  [0, 0.3], [0.2, 0.14], [0.37, 0.2], [0.53, 0.3], [0.57, 0.56], [0.84, 0.6], [0.87, 0.3],
];

/**
 * The places on the outline with the most room: the `count` points furthest from every point in
 * `taken` (the seats), and well apart from each other. This is where the crystals grow, so that
 * they stand in the gaps between players whatever the size of the table.
 */
export function openRim(shape: Outline, taken: readonly { x: number; y: number }[], count: number, samples = 96): RimPoint[] {
  if (shape.length === 0 || count <= 0) return [];
  const spots = Array.from({ length: samples }, (_, i) => {
    const point = shape.at((i / samples) * shape.length);
    const room = taken.reduce((least, t) => Math.min(least, Math.hypot(t.x - point.x, t.y - point.y)), Number.MAX_VALUE);
    return { i, point, room };
  }).sort((a, b) => b.room - a.room || a.i - b.i);
  const apart = Math.floor(samples / (count * 2));
  const chosen: typeof spots = [];
  for (const spot of spots) {
    if (chosen.length === count) break;
    const gap = (other: number) => Math.min(Math.abs(other - spot.i), samples - Math.abs(other - spot.i));
    if (chosen.every((c) => gap(c.i) >= apart)) chosen.push(spot);
  }
  return chosen.sort((a, b) => a.i - b.i).map((c) => c.point);
}
