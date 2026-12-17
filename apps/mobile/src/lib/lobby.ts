import type { Cents, Friend, FriendTable, GameType, Id, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';

/** What the player has asked the lobby to show. Plain data, so it can be saved and tested. */
export interface LobbyFilters {
  game: GameType | null;
  /** Blind levels to show, as stake keys. Empty means every level. */
  stakes: string[];
  /** Table size (seats), or null for any. */
  seats: number | null;
  /** Hide full tables. */
  openOnly: boolean;
  /** Only tables with a friend seated. */
  friendsOnly: boolean;
  /** Matches a table, group or seated friend's name. */
  query: string;
}
export const NO_FILTERS: LobbyFilters = { game: null, stakes: [], seats: null, openOnly: false, friendsOnly: false, query: '' };

export const stakeKey = (stake: { smallBlind: Cents; bigBlind: Cents }): string => `${stake.smallBlind}/${stake.bigBlind}`;
export const stakeLabel = (stake: { smallBlind: Cents; bigBlind: Cents }): string => `${formatCents(stake.smallBlind)}/${formatCents(stake.bigBlind)}`;
export const seatsLabel = (seats: number): string => (seats === 2 ? 'Heads-up' : `${seats}-max`);

/** How many of the filters behind the "Filters" button are switched on (game and search have their own controls). */
export function activeFilterCount(f: LobbyFilters): number {
  return f.stakes.length + (f.seats === null ? 0 : 1) + (f.openOnly ? 1 : 0) + (f.friendsOnly ? 1 : 0);
}

/** Every table a friend is at that the viewer may know about. */
export function friendTables(friend: Friend): FriendTable[] {
  return friend.tables ?? (friend.playing ? [friend.playing] : []);
}

/** Friends seated at each table, from the friends list. A friend at two tables is counted at both. */
export function friendsByTable(friends: Friend[]): Map<Id, Friend[]> {
  const out = new Map<Id, Friend[]>();
  for (const friend of friends) {
    if (friend.state !== 'friends') continue;
    for (const table of friendTables(friend)) out.set(table.tableId, [...(out.get(table.tableId) ?? []), friend]);
  }
  return out;
}

/** The friends shown first on the home screen: at a table, then online. Friends who are offline are left to the full list. */
export function activeFriends(friends: Friend[]): Friend[] {
  return sortFriends(friends).filter((f) => f.playing !== null || f.online);
}

/**
 * The lobby list: tables that pass the filters, with the ones a player most likely wants first.
 * Tables with friends lead, then tables with an open seat and people already playing, then by blinds.
 */
export function filterTables(tables: TableSummary[], f: LobbyFilters, friendsAt: Map<Id, Friend[]> = new Map()): TableSummary[] {
  const query = f.query.trim().toLowerCase();
  const friendCount = (t: TableSummary): number => friendsAt.get(t.id)?.length ?? 0;
  const isFull = (t: TableSummary): boolean => t.seated >= t.config.seats;
  return tables
    .filter((t) => f.game === null || t.config.game === f.game)
    .filter((t) => f.stakes.length === 0 || f.stakes.includes(stakeKey(t.config)))
    .filter((t) => f.seats === null || t.config.seats === f.seats)
    .filter((t) => !f.openOnly || !isFull(t))
    .filter((t) => !f.friendsOnly || friendCount(t) > 0)
    .filter((t) =>
      query === '' || (t.config.game === 'PLO4' && ['plo', 'plo4', 'omaha', 'pot-limit omaha'].includes(query))
      || t.config.name.toLowerCase().includes(query) || t.groupName.toLowerCase().includes(query)
      || friendsAt.get(t.id)?.some(({ user }) =>
        user.displayName.toLowerCase().includes(query) || ('@' + user.username.toLowerCase()).includes(query)))
    .sort((a, b) =>
      friendCount(b) - friendCount(a)
      || Number(isFull(a)) - Number(isFull(b))
      || b.seated - a.seated
      || a.config.bigBlind - b.config.bigBlind
      || a.config.name.localeCompare(b.config.name));
}

/** Accepted friends, most reachable first: at a table, then online, then everyone else, by name within each. */
export function sortFriends(friends: Friend[]): Friend[] {
  const rank = (f: Friend): number => (f.playing ? 0 : f.online ? 1 : 2);
  return friends.filter((f) => f.state === 'friends').sort((a, b) => rank(a) - rank(b) || a.user.displayName.localeCompare(b.user.displayName));
}

/** One line on what a friend is doing. */
export function friendStatus(f: Friend): string {
  if (f.playing) return `${f.playing.game} ${stakeLabel(f.playing)}`;
  return f.online ? 'Online' : 'Offline';
}

/**
 * The friends grid: how many faces fit across a row of this width, and the space between them so
 * a row runs edge to edge. Never fewer than four across.
 */
export function friendGrid(width: number, tile: number, minGap = 12): { columns: number; gap: number } {
  const columns = Math.max(4, Math.floor((width + minGap) / (tile + minGap)));
  return { columns, gap: Math.max(4, Math.floor((width - columns * tile) / (columns - 1))) };
}

/**
 * The faces to draw: one row when the grid is folded, everyone when it is opened out. When there are
 * more friends than one row holds, the last place in the row is kept for the "more" tile, so
 * `hidden` is how many that tile stands for; zero means everyone fits and there is no tile.
 */
export function friendsShown<T>(sorted: T[], columns: number, open: boolean): { shown: T[]; hidden: number } {
  if (sorted.length <= columns) return { shown: sorted, hidden: 0 };
  const room = Math.max(1, columns - 1);
  return { shown: open ? sorted : sorted.slice(0, room), hidden: sorted.length - room };
}
