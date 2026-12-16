import { describe, expect, it } from 'vitest';
import type { Friend, FriendTable } from '@poker/protocol';
import { WALL_COLUMNS, WALL_GAP, friendGames, wallFirstScreen, wallShape } from '../src/lib/feedWall';

describe('the feed wall', () => {
  it('fits three tiles and their gaps inside the screen, at any width', () => {
    for (const width of [320, 360, 375, 390, 393, 414, 430, 768, 1024]) {
      const shape = wallShape(width);
      expect(shape.columns).toBe(WALL_COLUMNS);
      const used = shape.tileWidth * shape.columns + shape.gap * (shape.columns - 1);
      expect(used).toBeLessThanOrEqual(width);
      // Never more than a couple of pixels left over at the right edge.
      expect(width - used).toBeLessThan(WALL_COLUMNS);
      expect(shape.tileHeight).toBeGreaterThan(shape.tileWidth);
    }
  });

  it('gives whole numbers, so tiles sit on the pixel grid', () => {
    const shape = wallShape(392.7);
    expect(Number.isInteger(shape.tileWidth)).toBe(true);
    expect(Number.isInteger(shape.tileHeight)).toBe(true);
  });

  it('draws nothing until the width is known', () => {
    expect(wallShape(0)).toMatchObject({ tileWidth: 0, tileHeight: 0 });
    expect(wallShape(WALL_GAP)).toMatchObject({ tileWidth: 0, tileHeight: 0 });
    expect(wallShape(-10).tileWidth).toBe(0);
  });

  it('counts a screenful in whole rows', () => {
    const shape = wallShape(390);
    const count = wallFirstScreen(shape, 700);
    expect(count % WALL_COLUMNS).toBe(0);
    expect(count * (shape.tileHeight + shape.gap) / WALL_COLUMNS).toBeGreaterThanOrEqual(700);
    // Before the screen has a size, three rows.
    expect(wallFirstScreen(shape, 0)).toBe(WALL_COLUMNS * 3);
    expect(wallFirstScreen(wallShape(0), 700)).toBe(WALL_COLUMNS * 3);
  });
});

const table = (tableId: string, name: string, member = true): FriendTable =>
  ({ tableId, name, game: 'NLH', smallBlind: 100, bigBlind: 200, seats: 6, seated: 3, groupId: 'g1', groupName: 'Main Room', member });
const friend = (id: string, tables: FriendTable[], state: Friend['state'] = 'friends'): Friend =>
  ({ user: { id, username: id, displayName: id }, state, online: true, playingTableId: tables[0]?.tableId ?? null, playing: tables[0] ?? null, tables } as Friend);

describe('the games on the feed', () => {
  it('shows each table once, with every friend who is there', () => {
    const a = table('t1', 'Alpha');
    const games = friendGames([friend('ada', [a]), friend('bo', [a]), friend('cy', [])], []);
    expect(games).toHaveLength(1);
    expect(games[0]!.table.tableId).toBe('t1');
    expect(games[0]!.friends.map((f) => f.user.id)).toEqual(['ada', 'bo']);
  });

  it('shows a friend at two tables on both', () => {
    const games = friendGames([friend('ada', [table('t1', 'Alpha'), table('t2', 'Beta')])], []);
    expect(games.map((g) => g.table.tableId)).toEqual(['t1', 't2']);
  });

  it('never shows a table I am sitting at, so my own cards are never in the feed', () => {
    const games = friendGames([friend('ada', [table('t1', 'Alpha'), table('t2', 'Beta')]), friend('bo', [table('t1', 'Alpha')])], ['t1']);
    expect(games.map((g) => g.table.tableId)).toEqual(['t2']);
  });

  it('leaves out people who are not friends yet', () => {
    const t = table('t1', 'Alpha');
    expect(friendGames([friend('ada', [t], 'incoming'), friend('bo', [t], 'outgoing')], [])).toEqual([]);
  });

  it('puts tables I may watch first, then the ones with most friends, then by name', () => {
    const closed = table('t0', 'Aardvark', false);
    const busy = table('t3', 'Zulu');
    const games = friendGames([
      friend('ada', [closed, busy]), friend('bo', [closed, busy]), friend('cy', [closed]),
      friend('di', [table('t2', 'Mike')]), friend('ed', [table('t1', 'Bravo')]),
    ], []);
    expect(games.map((g) => g.table.name)).toEqual(['Zulu', 'Bravo', 'Mike', 'Aardvark']);
  });

  it('is empty when nobody is playing', () => {
    expect(friendGames([friend('ada', []), friend('bo', [])], [])).toEqual([]);
    expect(friendGames([], [])).toEqual([]);
  });
});
