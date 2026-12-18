import { availability, formatLabel, playingFriends, floorNumbers, floorGroups, floorPages, floorSeats, floorButtons, occupancy, floorLayout, floorRows, startingStake, nearestStake, dragAxis } from '../src/lib/floor';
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

  it('groups equal blind levels by numeric minimum and maximum and never mixes them on a page', () => {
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
    expect(floorPages(groups[0]).map(page => ids(page.rows.flatMap(r => r.games)))).toEqual([['A', 'B'], ['Mid'], ['Standard'], ['Deep']]);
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

  it('paginates a room without dropping or duplicating games', () => {
    for (const count of [1, 2, 3, 4, 5, 6, 8, 9, 41]) {
      const tables = Array.from({ length: count }, (_, i) => table('Game ' + i));
      const [group, higher] = floorGroups([...tables, omaha]);
      for (const capacity of [1, 2, 3]) {
        const pages = floorPages(group, capacity);
        expect(pages).toHaveLength(Math.ceil(count / (capacity * 2)));
        expect(pages.every(p => p.rows.length <= capacity && p.rows.length > 0)).toBe(true);
        expect(ids(pages.flatMap(p => p.rows.flatMap(r => r.games))).sort()).toEqual(ids(group.games).sort());
        expect(new Set(pages.map(p => p.key)).size).toBe(pages.length);
      }
      expect(floorPages(higher)[0].rows[0].games).toEqual([omaha]);
    }
  });

  it('only puts games matching the header buy-in on each page', () => {
    const games = Array.from({ length: 7 }, (_, i) => table('Game ' + i));
    games[5].config.minBuyIn = games[6].config.minBuyIn = 500;
    const pages = floorPages(floorGroups(games)[0]);
    expect(pages.map(p => [p.range, p.rows.flatMap(r => r.games).length])).toEqual([['$4–$20', 5], ['$5–$20', 2]]);
  });

  it('groups by game alone and shows the actual capacity on each felt', () => {
    const games = [table('A',{game:'PLO4'}), table('B',{seats:9}), table('C'),
      table('D',{game:'PLO4'}), table('E',{seats:7}), table('F',{seats:8})];
    const [page] = floorPages(floorGroups(games)[0]);
    expect(page.rows.map(r => r.key)).toEqual(['NLH', 'NLH', 'PLO4']);
    expect(page.rows.map(r => ids(r.games))).toEqual([['C','E'],['F','B'],['A','D']]);
    expect(occupancy(6, 7)).toBe('6/7');
    expect(occupancy(8, 8)).toBe('8/8');
    expect(occupancy(0, 2)).toBe('0/2');
  });

  it('fits odd groups on the same page and keeps three of each format in columns', () => {
    for (const n of [1, 3, 5]) {
      const games = Array.from({ length: 6 }, (_, i) => table('Table ' + i, {game: i < n ? 'NLH' : 'PLO4'}));
      const pages = floorPages(floorGroups(games)[0]);
      expect(pages).toHaveLength(1);
      const { rows } = pages[0];
      expect(ids(rows.flatMap(row => row.games)).sort()).toEqual(ids(games));
      expect(rows.at(-1)?.key).toBe('split');
      if (n === 3) {
        expect(rows.map(row => ids(row.games))).toEqual([
          ['Table 0', 'Table 3'], ['Table 1', 'Table 4'], ['Table 2', 'Table 5'],
        ]);
      }
    }
  });

  it('keeps larger seat circles clear of Preview, Join and neighboring seats', () => {
    for (const [width, height] of [[140,90], [165,95], [176,96], [176,113], [228,125], [295,162]]) {
      const buttons = floorButtons(width);
      const actionWidth = 2 * buttons.offset + buttons.icon;
      expect(buttons.target).toBeGreaterThanOrEqual(44);
      expect(buttons.offset * 2).toBeGreaterThan(buttons.target);
      for (const count of [2,6,7,8,9]) {
        const seats = floorSeats(width, height, count);
        expect(seats).toHaveLength(count);
        expect(seats[0].x).toBeCloseTo(width / 2);
        expect(seats[0].y).toBeGreaterThan(height * 0.9);
        if (count > 2) expect(seats[1].x).toBeLessThan(width / 2);
        for (const [i, a] of seats.entries()) {
          expect(a.diameter).toBeGreaterThanOrEqual(20);
          expect(a.x - a.diameter / 2).toBeGreaterThanOrEqual(-4);
          expect(a.x + a.diameter / 2).toBeLessThanOrEqual(width + 4);
          const dx = Math.max(0, Math.abs(a.x - width / 2) - actionWidth / 2);
          const dy = Math.max(0, Math.abs(a.y - height / 2) - buttons.icon / 2);
          expect(Math.hypot(dx, dy) - a.diameter / 2).toBeGreaterThan(1);
          for (const b of seats.slice(i + 1)) {
            expect(Math.hypot(a.x - b.x, a.y - b.y) - a.diameter).toBeGreaterThan(4);
          }
        }
      }
    }
  });

  it('fits grouped tables and their actions on common phones', () => {
    for (const [width,height] of [[320,330],[375,455],[390,604],[430,735]]) {
      for (const count of [1,2,3,4]) {
        const plan = floorLayout(width,height,count,floorRows(height));
        expect(plan.artHeight + 42).toBeLessThanOrEqual(plan.row);
        expect(plan.artHeight).toBeGreaterThanOrEqual(90);
        expect(plan.space + plan.controls).toBe(height);
        expect(plan.art*2 + plan.gap + 2*plan.inset).toBeLessThanOrEqual(width);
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
