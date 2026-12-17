import { formatCents, type TableSummary } from '@poker/protocol';
import { stakeKey, stakeLabel } from './lobby';

export function buyIn(t: TableSummary) {
  return formatCents(t.config.minBuyIn) + '–' + formatCents(t.config.maxBuyIn);
}

export function availability(table: TableSummary) {
  const size = table.config.seats;
  const open = Math.max(0, size - table.seated);
  return open === 0
    ? 'Table full'
    : open === size
      ? 'All ' + size + ' seats open'
      : open + ' of ' + size + ' seats open';
}

export function gameName(table: TableSummary) {
  return table.config.game === 'PLO4' ? 'Pot-Limit Omaha' : 'No-Limit Hold’em';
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

// Keep each page homogeneous so the shared buy-in plaque always applies
// to every table above it. No range can spill into the next blind level.
export function floorPages(group: FloorGroup) {
  return group.ranges.flatMap((range) => {
    const pages = [];
    for (let start = 0; start < range.games.length; start += 4) {
      pages.push({ key: range.key + '/' + start, range: range.label, games: range.games.slice(start, start + 4) });
    }
    return pages;
  });
}

export function floorDimensions(
  width: number,
  height: number,
  count: number,
  fontScale: number,
  multiple: boolean,
) {
  const compact = height < 430 || width < 355;
  const scale = Math.min(1.3, Math.max(1, fontScale));
  const controls = (compact ? 82 : 102) + (multiple ? 34 : 0);
  const space = Math.max(0, height - controls);
  const rows = count > 2 ? 2 : 1;
  const row = space / rows;
  const column = Math.min(count === 1 ? width - 36 : (width - 32) / 2, count === 1 ? 330 : 266);
  const label = Math.ceil((compact ? 62 : 73) * scale);
  const art = Math.max(0, Math.min(column, (row - label - 6) / 0.68));
  // Put the back row on the shoreline without adding a landscape header.
  const topInset = Math.min(56, row * 0.23);
  const farArt = Math.min(art * 0.92, Math.max(0, (row - topInset * 0.5 - label - 3) / 0.68));
  return { compact, controls, space, row, column, art, label, farArt, topInset };
}
