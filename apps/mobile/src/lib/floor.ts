import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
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

// Each column belongs to one buy-in. The two columns on screen may
// straddle a boundary, so they keep their own range labels.
export function floorColumns(group: FloorGroup, rows = 3) {
  return group.ranges.flatMap((range) => {
    const columns = [];
    for (let i = 0; i < range.games.length; i += rows * 2) {
      // Read each spread across, then down. A short final column can
      // share the screen with the first column of the next buy-in.
      const spread = range.games.slice(i, i + rows * 2);
      const pair = spread.length > rows || (group.ranges.length === 1 && i === 0 && spread.length > 1);
      for (let side = 0; side < (pair ? 2 : 1); side++) {
        const games = pair ? spread.filter((_, n) => n % 2 === side) : spread;
        columns.push({ key: range.key + '/' + (i + side), range: range.label, games });
      }
    }
    return columns;
  });
}

const mountains: Record<string, string> = {
  '5/10': 'Creek',
  '10/20': 'Pines',
  '25/50': 'Village',
  '50/100': 'Lodge',
  '100/200': 'Tree line',
  '200/500': 'Glacier',
  '500/1000': 'Summit',
};
export function mountainName(key: string) {
  return mountains[key] ?? 'Custom blinds';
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
  return height < 300 ? 1 : height < 445 ? 2 : 3;
}

export function floorLayout(width: number, height: number, columns: number, rows: number, mixed: boolean) {
  const controls = columns > 2 ? 36 : 0;
  const space = Math.max(0, height - controls);
  const inset = Math.min(10, width * 0.02);
  const column = (width - inset * 2) / (columns === 1 ? 1 : 2);
  const label = mixed ? 21 : 0;
  const row = Math.max(0, (space - label) / rows);
  const art = Math.max(0, Math.min(column - 12, 295, (row - 44) / 0.46));
  const artHeight = Math.max(0, Math.min(art * 0.65, row - 56));
  return { controls, space, column, inset, label, row, art, artHeight };
}
