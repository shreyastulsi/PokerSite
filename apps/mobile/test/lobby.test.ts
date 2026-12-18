import { availability, formatLabel, playingFriends, floorNumbers, floorGroups, floorColumns, floorLayout, floorRows, startingStake, nearestStake, dragAxis } from '../src/lib/floor';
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
  it('matches PLO and Omaha searches without needing the words in a table name', () => {
    const game = table('Glacier', { game: 'PLO4' });
    for (const query of ['plo', 'PLO4', ' Omaha ', 'pot-limit omaha']) {
      expect(filterTables([micro, game], { ...NO_FILTERS, query })).toEqual([game]);
    }
  });

  it('lists a seated friend once with every game the viewer can actually preview', () => {
    const ada = friend('ada', micro);
    ada.tables = [spot(micro), spot(omaha), { ...spot(duel), member: false }, spot(empty)];
    const people = [ada, friend('pending', micro, true, 'outgoing'), friend('offline', null, false)];
    expect(playingFriends(people, [micro, omaha, duel, { ...empty, status: 'closed' }])).toEqual([
      { friend: ada, games: [micro, omaha] },
    ]);
    expect(playingFriends(people, [duel])).toEqual([]);
    expect(playingFriends(people, [])).toEqual([]);
  });

  it('finds accepted friends by display name or handle at every visible game', () => {
    const f = friend('ada_07', micro);
    f.user.displayName = 'Ada Snow';
    f.tables = [spot(micro), spot(omaha)];
    const at = friendsByTable([f, friend('requester', empty, true, 'incoming')]);
    const find = (query: string) => ids(filterTables(all, { ...NO_FILTERS, query }, at));
    expect(find('  ADA sNow ')).toEqual(['omaha', 'micro']);
    expect(find('@ada_07')).toEqual(['omaha', 'micro']);
    expect(find('requester')).toEqual([]);
    expect(ids(filterTables(all, { ...NO_FILTERS, query: 'Ada', game: 'NLH' }, at))).toEqual(['micro']);
  });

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

  it('groups equal blind levels by numeric minimum and maximum and never mixes them in a column', () => {
    const game = (id: string, minBuyIn: number, maxBuyIn: number) => {
      const t = table(id, { sb: 100, bb: 200 });
      return { ...t, config: { ...t.config, minBuyIn, maxBuyIn } };
    };
    const games = [game('Deep', 20000, 60000), game('Standard', 8000, 40000), game('B', 4000, 10000),
      game('Mid', 8000, 20000), game('A', 4000, 10000)];
    const groups = floorGroups(games);
    expect(groups).toHaveLength(1);
    expect(groups[0].title).toBe('$1/$2');
    expect(groups[0].ranges.map(r => r.label)).toEqual(['$40–$100', '$80–$200', '$80–$400', '$200–$600']);
    expect(floorColumns(groups[0]).map(page => ids(page.games))).toEqual([['A', 'B'], ['Mid'], ['Standard'], ['Deep']]);
    expect(floorGroups(games.slice(0,1))[0].ranges[0].label).toBe('$200–$600');
  });

  it('uses per-stake numbers from all open games, independent of the friends filter', () => {
    const tables = [micro, table('A'), omaha, { ...micro, id: 'closed', status: 'closed' as const }];
    const numbers = floorNumbers(tables);
    const filtered = filterTables(tables, { ...NO_FILTERS, friendsOnly: true }, friendsByTable([friend('ada', micro)]));
    expect(filtered.map(t => numbers.get(t.id))).toEqual(['#02']);
    expect(numbers.get(omaha.id)).toBe('#01');
    expect(numbers.has('closed')).toBe(false);
  });

  it('shows actual rule differences on the floor', () => {
    expect(formatLabel(micro)).toBe('NL Hold’em');
    expect(formatLabel(omaha)).toBe('PLO');
    expect(formatLabel(duel)).toBe('NLH · Heads-up');
    expect(formatLabel({ ...micro, config: { ...micro.config, straddle: true } })).toBe('NLH · Straddle');
  });

  it('describes availability relative to the actual seat count', () => {
    expect(availability(micro)).toBe('3 of 6 seats open');
    expect(availability(empty)).toBe('All 6 seats open');
    expect(availability(table('Solo', { seated: 1, seats: 2 }))).toBe('1 of 2 seats open');
    expect(availability(duel)).toBe('Table full');
    expect(availability(micro, true)).toBe('3 of 6 open');
    expect(availability(duel, true)).toBe('Table full');
  });

  it('keeps overflow at the same stake without duplicating or dropping a game', () => {
    for (const count of [1, 2, 3, 4, 5, 6, 8, 9, 41]) {
      const tables = Array.from({ length: count }, (_, i) => table('Game ' + i));
      const [group, higher] = floorGroups([...tables, omaha]);
      const columns = floorColumns(group);
      expect(columns).toHaveLength(count === 2 || count === 3 ? 2 : Math.ceil(count / 3));
      expect(columns.every(p => p.games.length <= 3 && p.games.length > 0)).toBe(true);
      expect(ids(columns.flatMap(p => p.games)).sort()).toEqual(ids(group.games).sort());
      expect(new Set(columns.map(p => p.key)).size).toBe(columns.length);
      expect(floorColumns(higher)[0].games).toEqual([omaha]);
    }
  });

  it('keeps the shared label correct when one range spans multiple columns', () => {
    const games = Array.from({ length: 7 }, (_, i) => table('Game ' + i));
    games[5].config.minBuyIn = games[6].config.minBuyIn = 500;
    const columns = floorColumns(floorGroups(games)[0]);
    expect(columns.map(p => [p.range, p.games.length])).toEqual([['$4–$20', 3], ['$4–$20', 2], ['$5–$20', 2]]);
  });

  it('pairs similar games across the room before starting a new row', () => {
    const games = [table('A',{game:'PLO4'}), table('B',{seats:9}), table('C'),
      table('D',{game:'PLO4'}), table('E'), table('F',{seats:9})];
    expect(floorColumns(floorGroups(games)[0]).map(c => ids(c.games))).toEqual([['C','B','A'],['E','F','D']]);
  });

  it('reserves space for actions and fits the rows on common phones', () => {
    for (const [width,height] of [[320,330],[375,455],[390,604],[430,735]]) {
      for (const count of [1,2,3,4]) {
        const plan = floorLayout(width,height,count,floorRows(height),true);
        expect(plan.artHeight + 44).toBeLessThanOrEqual(plan.row);
        expect(plan.space + plan.controls).toBe(height);
        expect(plan.column * (count === 1 ? 1 : 2)).toBeLessThanOrEqual(width);
      }
    }
  });

  it('restores a played level and starts newcomers at the lowest open game', () => {
    const groups = floorGroups([{...micro, seated:6},omaha,empty]);
    expect(startingStake(groups)?.key).toBe('10/20');
    expect(startingStake(groups,'25/50')?.key).toBe('25/50');
    expect(startingStake([])).toBeUndefined();
    expect(nearestStake(groups,'15/30')?.key).toBe('10/20');
    expect(nearestStake([],'15/30')).toBeUndefined();
  });
  it('reserves diagonal drags for browsing and ignores tap jitter', () => {
    expect(dragAxis(5,7)).toBeNull();
    expect(dragAxis(-50,52)).toBe('horizontal');
    expect(dragAxis(6,-100)).toBe('vertical');
  });
});
