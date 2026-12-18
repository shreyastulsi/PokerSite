import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { outline } from './tableShape';
import { friendTables, sortFriends, stakeKey, stakeLabel } from './lobby';

export function buyIn(t: TableSummary) {
  return formatCents(t.config.minBuyIn) + '–' + formatCents(t.config.maxBuyIn);
}

export function availability(table: TableSummary, compact = false) {
  const size = table.config.seats;
  const open = Math.max(0, size - table.seated);
  if (!open) return 'Table full';
  if (compact) return open + ' of ' + size + ' open';
  return open === size ? 'All ' + size + ' seats open' : open + ' of ' + size + ' seats open';
}

export function gameName(table: TableSummary) {
  return table.config.game === 'PLO4' ? 'Pot-Limit Omaha' : 'No-Limit Hold’em';
}

// Keep a short reference across both layouts. Number the entire blind level
// before filtering so a search for a friend never renumbers their game.
export function floorNumbers(tables: TableSummary[]) {
  const numbers = new Map<string, string>();
  for (const group of floorGroups(tables)) {
    group.games.forEach((t, i) => numbers.set(t.id, '#' + String(i + 1).padStart(2, '0')));
  }
  return numbers;
}

export function formatLabel(table: TableSummary) {
  const c = table.config;
  const game = c.game === 'PLO4' ? 'PLO' : 'NL Hold’em';
  const short = c.game === 'PLO4' ? 'PLO' : 'NLH';
  if (c.bombPot.enabled) return short + ' · Bomb pots';
  if (c.straddle) return short + ' · Straddle';
  if (c.ante) return short + ' · ' + formatCents(c.ante) + ' ante';
  if (c.seats === 2) return short + ' · Heads-up';
  return game;
}

// A saved lobby filter must not hide a friend's other games. Only include
// games that are still open and that the viewer has permission to watch.
export function playingFriends(friends: Friend[], tables: TableSummary[]) {
  const visible = new Map(tables.filter((t) => t.status === 'open').map((t) => [t.id, t]));
  return sortFriends(friends).flatMap((friend) => {
    const games = friendTables(friend).flatMap((at) => {
      const game = at.member && visible.get(at.tableId);
      return game ? [game] : [];
    });
    return games.length ? [{ friend, games }] : [];
  });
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
      games.sort(
        (a, b) =>
          a.config.minBuyIn - b.config.minBuyIn ||
          a.config.maxBuyIn - b.config.maxBuyIn ||
          a.config.game.localeCompare(b.config.game) ||
          a.config.seats - b.config.seats ||
          a.config.name.localeCompare(b.config.name) ||
          a.id.localeCompare(b.id),
      );
      const ranges: { key: string; label: string; games: TableSummary[] }[] = [];
      for (const t of games) {
        const id = key + '/' + t.config.minBuyIn + '/' + t.config.maxBuyIn;
        if (ranges.at(-1)?.key !== id) ranges.push({ key: id, label: buyIn(t), games: [] });
        ranges[ranges.length - 1].games.push(t);
      }
      const first = games[0];

      return {
        key,
        games,
        title: stakeLabel(first.config),
        blinds: first.config,
        ranges,
      };
    })
    .sort((a, b) => a.blinds.bigBlind - b.blinds.bigBlind || a.blinds.smallBlind - b.blinds.smallBlind);
}
export type FloorGroup = ReturnType<typeof floorGroups>[number];

// Each page has one buy-in, so its header always describes every visible game.
// Deal out a pair from each format before repeating a group on the same page.
export function floorPages(group: FloorGroup, capacity = 3) {
  return group.ranges.flatMap((range) => {
    const buckets = new Map<string, TableSummary[]>();
    for (const t of range.games) {
      const key = t.config.game;
      const games = buckets.get(key) ?? [];
      games.push(t);
      buckets.set(key, games);
    }
    const pairs = [];
    for (const [key, tables] of buckets) {
      for (let i = 0; i < tables.length; i += 2) {
        pairs.push({ key, index: i, games: tables.slice(i, i + 2) });
      }
    }
    // Keep singleton rows for the end where possible. Never sort by live occupancy.
    pairs.sort((a, b) => b.games.length - a.games.length || a.index - b.index);
    // Two odd groups can otherwise push one table onto a page by itself.
    // Give the last pair separate column headings when sharing that row.
    const left = pairs.at(-2);
    const right = pairs.at(-1);
    if (left?.games.length === 1 && right?.games.length === 1 && (pairs.length - 1) % capacity === 0) {
      pairs.splice(-2, 2, { key: 'split', index: left.index, games: [...left.games, ...right.games] });
    }
    const pages = [];
    for (let i = 0; i < pairs.length; i += capacity) {
      const rows = pairs.slice(i, i + capacity).sort((a, b) => a.key.localeCompare(b.key));
      // With three of each, keep each format in its own column throughout.
      if (rows.length === 3 && rows[2].key === 'split' && rows[0].key !== rows[1].key) {
        const [a, b] = rows;
        rows[0] = { ...a, key: 'split', games: [a.games[0], b.games[0]] };
        rows[1] = { ...b, key: 'split', games: [a.games[1], b.games[1]] };
      }
      pages.push({ key: range.key + '/' + i, range: range.label, rows });
    }
    return pages;
  });
}

// Spectator orientation, as in Felt: seat zero at the bottom, then clockwise.
// Anchor markers by seat number, including the gaps between occupied seats.
export function floorSeats(width: number, height: number, count: number) {
  // Use the art's aspect ratio even when a short screen compresses it.
  const rim = outline({ x: 10, y: 6, w: 156, h: 101 });
  const dense = count >= 7;
  const plateWidth = Math.min(dense ? 46 : 54, width * (dense ? 0.24 : 0.3));
  const plateHeight = dense || height < 100 ? 24 : 28;
  // Reserve a gutter between tables even if both outside seats fill up.
  const edge = plateWidth / 2 - 4;
  return Array.from({ length: count }, (_, i) => {
    const point = rim.at((0.5 + i / count) * rim.length);
    // The four upper labels at a nine-handed table need equal spacing.
    const top = count === 9 && i >= 3 && i <= 6;
    const anchor = top ? (i - 2.5) / 4 : point.x / 176;
    const x = Math.max(edge, Math.min(width - edge, anchor * width));
    return { x, y: (point.y * height) / 113, width: plateWidth, height: plateHeight };
  });
}

export function occupancy(seated: number, capacity: number) {
  return Math.max(0, Math.min(seated, capacity)) + '/' + capacity + ' full';
}

export function startingStake(groups: FloorGroup[], previous?: string | null) {
  return (
    groups.find((g) => g.key === previous) ??
    groups.find((g) => g.games.some((t) => t.seated < t.config.seats)) ??
    groups[0]
  );
}

export function nearestStake(groups: FloorGroup[], key: string) {
  const bb = Number(key.split('/')[1]);
  return groups.reduce<FloorGroup | undefined>(
    (best, g) => (!best || Math.abs(g.blinds.bigBlind - bb) < Math.abs(best.blinds.bigBlind - bb) ? g : best),
    undefined,
  );
}

export function dragAxis(dx: number, dy: number) {
  const x = Math.abs(dx),
    y = Math.abs(dy);
  if (Math.max(x, y) < 9) return null;
  // Require a deliberate climb. A shallow diagonal belongs to the current price.
  return y > x * 1.3 ? 'vertical' : 'horizontal';
}

export function floorRows(height: number) {
  return height < 312 ? 1 : height < 450 ? 2 : 3;
}

export function floorLayout(width: number, height: number, pages: number, rows: number) {
  const controls = pages > 1 ? 36 : 0;
  const space = Math.max(0, height - controls);
  const row = Math.min(space / rows, 240);
  const inset = Math.min(16, width * 0.04);
  const gap = Math.min(18, width * 0.045);
  const art = Math.min(212, (width - 2 * inset - gap) / 2);
  const artHeight = Math.max(0, Math.min(Math.round(art * 0.64), row - 42));
  return { controls, space, row, inset, gap, art, artHeight };
}
