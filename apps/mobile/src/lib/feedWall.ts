import type { Friend, FriendTable, Id } from '@poker/protocol';
import { friendTables } from './lobby';

/** The feed is a wall of tiles: this many across, this far apart, each this much taller than it is wide. */
export const WALL_COLUMNS = 3;
export const WALL_GAP = 2;
export const WALL_SHAPE = 1.4;

export interface WallShape { columns: number; gap: number; tileWidth: number; tileHeight: number }

/**
 * The size of one tile for a screen this wide. The wall runs edge to edge, so the tiles and the gaps
 * between them never add up to more than the width. Nothing is drawn (0 by 0) until the width is known.
 */
export function wallShape(width: number): WallShape {
  const room = Math.floor(width) - WALL_GAP * (WALL_COLUMNS - 1);
  const tileWidth = room > 0 ? Math.floor(room / WALL_COLUMNS) : 0;
  return { columns: WALL_COLUMNS, gap: WALL_GAP, tileWidth, tileHeight: Math.round(tileWidth * WALL_SHAPE) };
}

/** How many tiles fit on a screen this tall: the ones that move before the list says which are in view. */
export function wallFirstScreen(shape: WallShape, height: number): number {
  if (shape.tileHeight <= 0 || height <= 0) return shape.columns * 3;
  return Math.ceil(height / (shape.tileHeight + shape.gap)) * shape.columns;
}

/** A game on the wall: one table, and the friends of mine seated at it. */
export interface FriendGame { table: FriendTable; friends: Friend[] }

/**
 * The games the feed shows: every table a friend is seated at, once each, however many friends are
 * there. Tables I am seated at myself are left out (they are on the home screen, and my own cards
 * have no place in a feed). Tables I may watch come first, then the ones with most friends, then by name.
 */
export function friendGames(friends: readonly Friend[], myTables: readonly Id[]): FriendGame[] {
  const mine = new Set(myTables);
  const games = new Map<Id, FriendGame>();
  for (const friend of friends) {
    if (friend.state !== 'friends') continue;
    for (const table of friendTables(friend)) {
      if (mine.has(table.tableId)) continue;
      const game = games.get(table.tableId);
      if (!game) games.set(table.tableId, { table, friends: [friend] });
      else if (!game.friends.some((f) => f.user.id === friend.user.id)) game.friends.push(friend);
    }
  }
  return [...games.values()].sort((a, b) =>
    Number(b.table.member) - Number(a.table.member) || b.friends.length - a.friends.length || a.table.name.localeCompare(b.table.name));
}
