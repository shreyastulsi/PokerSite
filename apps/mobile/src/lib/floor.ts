import { formatCents, type TableSummary } from '@poker/protocol';
import { stakeKey, stakeLabel } from './lobby';

export function buyIn(t: TableSummary) {
  return formatCents(t.config.minBuyIn) + '–' + formatCents(t.config.maxBuyIn);
}

// Group by actual blinds, including club tables. Changes in seat count or
// friend activity must never move a game out from under the user's finger.
export function floorGroups(tables: TableSummary[]) {
  const buckets = new Map<string, TableSummary[]>();
  for (const t of tables) {
    if (t.status !== 'open') continue;
    const key = stakeKey(t.config);
    const games = buckets.get(key) ?? [];
    games.push(t);
    buckets.set(key, games);
  }
  return [...buckets.entries()]
    .map(([key, games]) => {
      games.sort((a, b) => a.config.name.localeCompare(b.config.name) || a.id.localeCompare(b.id));
      const first = games[0];
      const range = buyIn(first);
      return {
        key,
        games,
        title: stakeLabel(first.config),
        blinds: first.config,
        range: games.every((t) => buyIn(t) === range) ? range : null,
      };
    })
    .sort((a, b) => a.blinds.bigBlind - b.blinds.bigBlind || a.blinds.smallBlind - b.blinds.smallBlind);
}
export type FloorGroup = ReturnType<typeof floorGroups>[number];

// The entire floor scrolls along one axis. Busy stakes grow sideways in
// columns rather than pushing games off the bottom or starting a new page.
export function planFloor(groups: FloorGroup[], width: number, height: number, scale: number) {
  const caption = Math.ceil(32 + 27 * scale) + (groups.some((g) => !g.range) ? Math.ceil(14 * scale) : 0);
  const band = Math.ceil(25 + 32 * scale);
  const horizon = Math.min(10, height * 0.02);
  const space = height - horizon - band;
  const rows = space >= 2 * (caption + 85) ? 2 : 1;
  const column = Math.max(166 * scale, Math.min(width * 0.48, 238));
  const unit = space / rows;
  let total = 0;
  const zones = groups.map((group) => {
    const columns = Math.ceil(group.games.length / rows);
    const span = columns * column + 12;
    const x = total;
    total += span;
    return {
      group,
      span,
      x,
      points: group.games.map((t, i) => {
        const row = i % rows;
        const single = rows === 2 && i === group.games.length - 1 && !row;
        const art =
          Math.max(48, Math.min(column - 12, (unit - caption) / 0.68)) * (row || single || rows === 1 ? 1 : 0.96);
        // Place the far row at the waterline. On tall phones this keeps
        // the space between the two rows from growing into an empty lane.
        const slack = Math.max(0, unit - caption - art * 0.68);
        const center = single ? space * 0.51 : unit * (row + 0.5) + (rows === 2 && !row ? slack * 0.4 : 0);
        return {
          t,
          art,
          left: 6 + Math.floor(i / rows) * column,
          top: Math.max(0, center - (caption + art * 0.68) / 2),
        };
      }),
    };
  });
  const padding = Math.max(0, (width - total) / 2);
  return { column, band, horizon, rows, zones, total, padding };
}

// Pin each blind level to its own stretch of the same panorama even when
// other stakes disappear on search. Interpolate continuously between them.
export function shoreline(zones: ReturnType<typeof planFloor>['zones'], width: number, height: number) {
  const imageWidth = Math.max(width, Math.min(3.6 * height, Math.max(width * 2, 3 * height)));
  const stops: number[] = [];
  const offsets: number[] = [];
  const landmarks: Record<number, number> = {
    10: 0.066,
    20: 0.196,
    50: 0.318,
    100: 0.447,
    200: 0.607,
    500: 0.768,
    1000: 0.932,
  };
  for (const { group, x, span } of zones) {
    const center = x + span / 2;
    const target = landmarks[group.blinds.bigBlind] ?? 0.96;
    stops.push(center - width / 2);
    offsets.push(Math.min(0, Math.max(width - imageWidth, width / 2 - target * imageWidth)));
  }
  // At the edges of the scroll range even a narrow first/last group
  // must be able to reach its own landmark. Keep intermediate stops ordered.
  const last = zones[zones.length - 1];
  if (last && zones.length > 1) {
    const travel = last.x + last.span - width;
    if (travel <= 0) return { imageWidth, stops: [0], offsets: [(offsets[0] + offsets[offsets.length - 1]) / 2] };
    const start = stops[0],
      extent = stops[stops.length - 1] - start;
    for (let i = 0; i < stops.length; i++) stops[i] = (travel * (stops[i] - start)) / extent;
  }
  return { imageWidth, stops, offsets };
}

// Include a small lead in either direction to cover the rounding of the
// viewport and start following games just before they slide on screen.
export function nearViewport(left: number, column: number, viewport: number, width: number) {
  return left + column > viewport - column * 0.35 && left < viewport + width + column * 0.35;
}
