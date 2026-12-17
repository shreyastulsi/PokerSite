import { floorGroups, nearViewport, planFloor, shoreline } from '../src/lib/floor';
import { describe, expect, it } from 'vitest';
import type { Friend, FriendTable, TableSummary } from '@poker/protocol';
import { NO_FILTERS, activeFilterCount, activeFriends, filterTables, friendStatus, friendTables, friendsByTable, sortFriends, stakeKey, friendGrid, friendsShown } from '../src/lib/lobby';

const user = (name: string) => ({ id: name, username: name, displayName: name, avatar: 0, look: '', verified: false });
function table(id: string, over: { game?: 'NLH' | 'PLO4'; sb?: number; bb?: number; seats?: number; seated?: number; group?: string } = {}): TableSummary {
  return {
    id, groupId: 'g', groupName: over.group ?? 'Main Room', seated: over.seated ?? 0, createdBy: user('host'), handsPlayed: 0, status: 'open',
    config: {
      name: id, game: over.game ?? 'NLH', smallBlind: over.sb ?? 5, bigBlind: over.bb ?? 10, ante: 0, minBuyIn: 400, maxBuyIn: 2000, seats: over.seats ?? 6,
      straddle: false, bombPot: { enabled: false, everyHands: 10, anteBigBlinds: 5 }, runItTwice: 'off', actionSeconds: 20, timeBankSeconds: 30,
    },
  };
}
function spot(at: TableSummary): FriendTable {
  return { tableId: at.id, name: at.config.name, game: at.config.game, smallBlind: at.config.smallBlind, bigBlind: at.config.bigBlind, seats: at.config.seats, seated: at.seated, groupId: at.groupId, groupName: at.groupName, member: true };
}
function friend(name: string, at: TableSummary | null, online = true, state: Friend['state'] = 'friends'): Friend {
  const playing = at ? spot(at) : null;
  return { user: user(name), state, online, playingTableId: at?.id ?? null, playing, tables: playing ? [playing] : [] };
}

const micro = table('micro', { seated: 3 });
const omaha = table('omaha', { game: 'PLO4', sb: 25, bb: 50, seated: 4 });
const duel = table('duel', { seats: 2, seated: 2, sb: 50, bb: 100 });
const empty = table('empty', { sb: 10, bb: 20, group: 'Night Owls' });
const all = [empty, duel, omaha, micro];
const ids = (tables: TableSummary[]): string[] => tables.map((t) => t.id);

describe('lobby filters', () => {
  it('with no filters shows every table: busiest open tables first, full tables last', () => {
    expect(ids(filterTables(all, NO_FILTERS))).toEqual(['omaha', 'micro', 'empty', 'duel']);
  });

  it('filters by game, blinds, table size and open seats', () => {
    expect(ids(filterTables(all, { ...NO_FILTERS, game: 'PLO4' }))).toEqual(['omaha']);
    expect(ids(filterTables(all, { ...NO_FILTERS, stakes: [stakeKey(micro.config), stakeKey(empty.config)] }))).toEqual(['micro', 'empty']);
    expect(ids(filterTables(all, { ...NO_FILTERS, seats: 2 }))).toEqual(['duel']);
    expect(ids(filterTables(all, { ...NO_FILTERS, openOnly: true }))).toEqual(['omaha', 'micro', 'empty']);
    expect(ids(filterTables(all, { ...NO_FILTERS, game: 'NLH', seats: 6, stakes: [stakeKey(micro.config)] }))).toEqual(['micro']);
    expect(filterTables(all, { ...NO_FILTERS, game: 'PLO4', seats: 2 })).toEqual([]);
  });

  it('searches table and group names, ignoring case and spaces at the ends', () => {
    expect(ids(filterTables(all, { ...NO_FILTERS, query: '  OMA ' }))).toEqual(['omaha']);
    expect(ids(filterTables(all, { ...NO_FILTERS, query: 'night' }))).toEqual(['empty']);
    expect(filterTables(all, { ...NO_FILTERS, query: 'zzz' })).toEqual([]);
  });

  it('puts tables with friends first and can show only those', () => {
    const friends = [friend('ada', empty), friend('bo', empty), friend('cy', micro), friend('pending', omaha, true, 'outgoing')];
    const at = friendsByTable(friends);
    expect(at.get('empty')?.map((f) => f.user.username)).toEqual(['ada', 'bo']);
    expect(at.has('omaha')).toBe(false);     // not a friend yet
    expect(ids(filterTables(all, NO_FILTERS, at))).toEqual(['empty', 'micro', 'omaha', 'duel']);
    expect(ids(filterTables(all, { ...NO_FILTERS, friendsOnly: true }, at))).toEqual(['empty', 'micro']);
  });

  it('counts the filters behind the Filters button', () => {
    expect(activeFilterCount(NO_FILTERS)).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, game: 'NLH', query: 'x' })).toBe(0);
    expect(activeFilterCount({ ...NO_FILTERS, stakes: ['5/10', '10/20'], seats: 6, openOnly: true, friendsOnly: true })).toBe(5);
  });
});

describe('friends list order', () => {
  it('lists friends at a table first, then online, then offline, and leaves out requests', () => {
    const friends = [friend('zoe', null, false), friend('yan', null, true), friend('xia', micro), friend('amy', null, false), friend('req', null, true, 'incoming')];
    expect(sortFriends(friends).map((f) => f.user.username)).toEqual(['xia', 'yan', 'amy', 'zoe']);
  });

  it('shows only friends who are at a table or online on the home screen, players first', () => {
    const friends = [friend('zoe', null, false), friend('yan', null, true), friend('xia', micro), friend('req', omaha, true, 'incoming')];
    expect(activeFriends(friends).map((f) => f.user.username)).toEqual(['xia', 'yan']);
  });

  it('counts a friend at two tables at both of them', () => {
    const both: Friend = { ...friend('ada', micro), tables: [spot(micro), spot(omaha)] };
    expect(friendTables(both).map((t) => t.tableId)).toEqual(['micro', 'omaha']);
    const at = friendsByTable([both, friend('bo', omaha)]);
    expect(at.get('micro')?.map((f) => f.user.username)).toEqual(['ada']);
    expect(at.get('omaha')?.map((f) => f.user.username)).toEqual(['ada', 'bo']);
  });

  it('describes what a friend is doing', () => {
    expect(friendStatus(friend('a', omaha))).toBe('PLO4 $0.25/$0.50');
    expect(friendStatus(friend('a', null, true))).toBe('Online');
    expect(friendStatus(friend('a', null, false))).toBe('Offline');
  });
});

describe('the friends grid on the home screen', () => {
  it('fits five faces across a phone and runs the row edge to edge', () => {
    const grid = friendGrid(358, 58);
    expect(grid.columns).toBe(5);
    expect(grid.columns * 58 + (grid.columns - 1) * grid.gap).toBeLessThanOrEqual(358);
    expect(friendGrid(200, 58).columns).toBe(4);
    expect(friendGrid(1000, 58).columns).toBeGreaterThan(10);
  });

  it('shows one row with its last place kept for the more tile, and everyone once opened out', () => {
    const fourteen = Array.from({ length: 14 }, (_, i) => i);
    expect(friendsShown(fourteen, 5, false)).toEqual({ shown: fourteen.slice(0, 4), hidden: 10 });
    expect(friendsShown(fourteen, 5, true)).toEqual({ shown: fourteen, hidden: 10 });
  });

  it('has nothing to open out when everyone fits in one row', () => {
    const five = Array.from({ length: 5 }, (_, i) => i);
    expect(friendsShown(five, 5, false)).toEqual({ shown: five, hidden: 0 });
    expect(friendsShown(five, 5, true)).toEqual({ shown: five, hidden: 0 });
    expect(friendsShown([], 5, false)).toEqual({ shown: [], hidden: 0 });
  });
});

describe('panoramic floor and list', () => {
  it('groups public and club games by actual blinds and holds their order as seats fill', () => {
    const low = table('A', { group: 'Club' });
    const games = [duel, micro, omaha, low, empty, { ...micro, id: 'gone', status: 'closed' as const }];
    const groups = floorGroups(games);
    expect(groups.map((g) => g.key)).toEqual(['5/10', '10/20', '25/50', '50/100']);
    expect(ids(groups.flatMap((g) => g.games))).toEqual(['A', 'micro', 'empty', 'omaha', 'duel']);
    low.seated = 6;
    expect(ids(floorGroups(games)[0].games)).toEqual(['A', 'micro']);
    expect(games[0]).toBe(duel);
  });

  it('shares a buy-in only when all games at the stake agree', () => {
    const other = table('Other');
    expect(floorGroups([micro, other])[0].range).toBe('$4–$20');
    other.config.maxBuyIn = 3000;
    expect(floorGroups([micro, other])[0].range).toBeNull();
  });

  it('keeps blinds directly below the controls even on tall phones', () => {
    for (const height of [336, 604, 810]) {
      const plan = planFloor(floorGroups(all), 390, height, 1);
      expect(plan.horizon).toBeLessThanOrEqual(10);
      expect(plan.horizon).toBeGreaterThanOrEqual(0);
    }
  });

  it('follows visible games across the whole pan without subscribing to the whole floor', () => {
    const games = Array.from({ length: 41 }, (_, i) => table('Game ' + i));
    const width = 390;
    const { zones, total, column } = planFloor(floorGroups(games), width, 604, 1);
    const points = zones[0].points;
    for (let offset = 0; offset < total - width; offset += 41) {
      const viewport = Math.round(offset * 2 / column) * column / 2;
      const followed = points.filter(p => nearViewport(p.left, column, viewport, width));
      expect(followed.length).toBeLessThanOrEqual(8);
      for (const p of points) {
        if (p.left < offset + width && p.left + column > offset) expect(followed).toContain(p);
      }
    }
  });

  it('expands horizontally without dropping games or clipping the bottom row', () => {
    const games = Array.from({ length: 41 }, (_, i) => table('Game ' + i));
    for (const [width, height, rows] of [[390, 590, 2], [320, 336, 1]]) {
      const plan = planFloor(floorGroups(games), width, height, 1);
      expect(plan.rows).toBe(rows);
      const points = plan.zones[0].points;
      expect(new Set(points.map((p) => p.t.id)).size).toBe(games.length);
      for (const p of points) {
        expect(p.left + plan.column).toBeLessThanOrEqual(plan.total);
        expect(p.top + p.art * .68 + 59 + plan.horizon + plan.band).toBeLessThanOrEqual(height);
      }
    }
  });

  it('reaches the two ends of the shore and keeps a single filtered game centered', () => {
    const high = table('High', { sb: 500, bb: 1000 });
    const plan = planFloor(floorGroups([high, ...all]), 390, 595, 1);
    const coast = shoreline(plan.zones, 390, 595);
    expect(coast.stops[0]).toBe(0);
    expect(coast.stops.at(-1)).toBeCloseTo(plan.total - 390);
    expect(coast.offsets[0]).toBe(0);
    expect(coast.offsets.at(-1)).toBe(390 - coast.imageWidth);
    for (let i = 1; i < coast.stops.length; i++) {
      expect(coast.stops[i]).toBeGreaterThan(coast.stops[i - 1]);
      expect(coast.offsets[i]).toBeLessThanOrEqual(coast.offsets[i - 1]);
    }
    const solo = planFloor(floorGroups([high]), 390, 595, 1);
    expect(solo.padding * 2 + solo.total).toBeCloseTo(390);
    expect(shoreline(solo.zones, 390, 595).offsets).toEqual([390 - coast.imageWidth]);
  });
});
