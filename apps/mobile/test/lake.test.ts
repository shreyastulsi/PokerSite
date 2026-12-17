import { describe, expect, it } from 'vitest';
import type { Me, TableSummary, TableView } from '@poker/protocol';
import { neighbor, destinationInfo, destinations, lakeSpots, sceneSlots, placeTables, seatIssue, spectator, startingHome } from '../src/lib/lake';

const stakes = [5, 10, 25, 50, 100, 200, 500].map((smallBlind) => ({
  smallBlind, bigBlind: smallBlind === 200 ? 500 : 2 * smallBlind,
}));
function table(id: string, level = 0, groupId = 'main', seated = 3) {
  return { id, groupId, groupName: groupId, seated, config: { ...stakes[level], seats: 6 } } as TableSummary;
}

describe('lake geography', () => {
  it('steps over unavailable blinds without wrapping or entering a club', () => {
    const games=[table('two',4), table('one',0),table('three',3,'Cabin')];
    const homes=destinations(games,'main',stakes,placeTables(games,'main',{}));
    expect(neighbor(homes,homes[0],1)).toBe(homes[1]);
    expect(neighbor(homes,homes[1],-1)).toBe(homes[0]);
    expect(neighbor(homes,homes[0],-1)).toBeUndefined();
    expect(neighbor(homes,homes[1],1)).toBeUndefined();
    expect(neighbor(homes,homes[2],-1)).toBeUndefined();
  });
  it('reports available seats and avoids suggesting a single buy-in for mixed ranges', () => {
    const games=[table('one',0,'main',6), table('two',0,'main',4)];
    for(const t of games) Object.assign(t.config,{minBuyIn:400,maxBuyIn:2000});
    const [home]=destinations(games,'main',stakes,placeTables(games,'main',{}));
    expect(destinationInfo(home)).toEqual({buyIn:'$4–$20 buy-in',games:'2 tables',open:2});
    Object.assign(games[1].config,{maxBuyIn:3000});
    expect(destinationInfo(home).buyIn).toBe('Buy-ins vary');
  });

  it('keeps surviving tables in place when a table closes and another opens', () => {
    const games = ['a','b','c','d'].map((id) => table(id));
    const before = placeTables(games, 'main', {});
    const after = placeTables([games[3], games[0], games[2]], 'main', before);
    expect(after).toEqual({ a: 0, c: 2, d: 3 });
    expect(placeTables([table('e'), games[2], games[3], games[0]], 'main', after)).toEqual({ ...after, e: 1 });
  });

  it('has one home per game, omits empty coves and sorts by fixed stake rank', () => {
    const games = [table('a', 4), table('b', 0, 'Pines'), table('c'), table('d', 2, 'Pines')];
    const homes = destinations(games, 'main', stakes, placeTables(games, 'main', {}));
    expect(homes.map((h) => h.rank)).toEqual([0, 4, 7]);
    expect(homes.map((h) => h.tables.map((t) => t.id))).toEqual([['c'], ['a'], ['b','d']]);
  });

  it('starts at the lowest blinds with space and respects a remembered cove', () => {
    const games = [table('a', 0, 'main', 6), table('b', 4), table('c', 2)];
    const homes = destinations(games, 'main', stakes, placeTables(games, 'main', {}));
    expect(startingHome(homes)?.rank).toBe(2);
    expect(startingHome(homes, '100/200')?.rank).toBe(4);
    expect(startingHome(homes, 'missing')?.rank).toBe(2);
    expect(startingHome([])).toBeUndefined();
  });

  it('does not move any of forty games if ranking or occupancy changes', () => {
    const games = Array.from({ length: 40 }, (_,index) => table('game-' + index));
    const before = placeTables(games, 'main', {});
    expect(new Set(Object.values(before)).size).toBe(40);
    const after = placeTables(games.reverse().map((g) => ({ ...g, seated: 6 })), 'main', before);
    expect(after).toEqual(before);
    expect(destinations([games[0]], 'main', stakes, after)[0].tables[0].id).toBe('game-39');
    expect(after['game-39']).toBe(39);
  });
});

describe('watching from Home', () => {
  it('retains both public boards, stacks, bets and turn but never personal or revealed cards', () => {
    const view = {
      seats: [{ seat: 0, stack: 5100, user: null, status: 'seated' }],
      me: { holeCards: ['Ah','Ad','As','Ac'] },
      hand: {
        handId: 'h', street: 'turn', actingSeat: 0, boards: [['2s','3c','4c','8d'],['2s','3c','4c','Td']],
        totalPot: 375, deckCommitment: 'private-test', seats: [
          { seat: 0, inHand: true, bet: 100, cards: ['Ah','Ad','As','Ac'], handDescription: 'aces' },
          { seat: 1, inHand: true, bet: 50, cards: ['Kh','Kd','Ks','Kc'] },
        ],
      },
    } as unknown as TableView;
    const visible = spectator(view);
    expect(visible.hand?.boards).toEqual(view.hand?.boards);
    expect(visible.hand?.acting).toBe(0);
    expect(visible.hand?.pot).toBe(375);
    expect(visible.seats[0].stack).toBe(5100);
    expect(visible.hand?.seats[0].bet).toBe(100);
    expect(JSON.stringify(visible)).not.toMatch(/holeCards|cards|deckCommitment|handDescription|Ah|Kh/);
    expect(view.me?.holeCards).toHaveLength(4);
    expect(spectator({ ...view, hand: null }).hand).toBeNull();
  });

  it('keeps the spectator path separate from requirements to sit', () => {
    const me = { restrictions: {}, eligibility: { canPlay: true }, balance: 1200 } as Me;
    expect(seatIssue(me, 2000)).toEqual({ route: '/wallet', text: '$8 more needed to sit' });
    expect(seatIssue(me, 1200)).toBeNull();
    expect(seatIssue({ ...me, eligibility: { ...me.eligibility, canPlay: false } }, 2000)?.route).toBe('/location');
    expect(seatIssue({ ...me, restrictions: { ...me.restrictions, suspended: true } }, 2000)?.route).toBeNull();
  });
});

describe('quiet lake layout', () => {
  it('uses all three anchors for a filtered group and never shifts a neighbour mid-visit', () => {
    const initial = sceneSlots(['b', 'c', 'd'], {});
    const before = lakeSpots(initial, 390, 630, 1, 3);
    expect(before.spots[0].x).toBeLessThan(195);
    expect(before.spots[1].x).toBeGreaterThan(195);
    const closing = sceneSlots(['d', 'b'], initial);
    const opening = sceneSlots(['b', 'new', 'd', 'another'], closing);
    for (const slots of [closing, opening]) {
      const { spots } = lakeSpots(slots, 390, 630, 1, 3);
      for (const id of ['b', 'd']) {
        expect(spots.find(s => s.id === id)).toEqual(before.spots.find(s => s.id === id));
      }
    }
    expect(opening.new).toBe(initial.c);
  });

  it('keeps the tap targets apart on compact, standard and large-text screens', () => {
    for (const [width, height, scale] of [[320, 397, 1], [390, 680, 1], [430, 730, 1.4], [560, 410, 1.6]]) {
      for (const count of [1, 2, 3, 4]) {
        const slots = sceneSlots(['a','b','c','d'].slice(0, count), {});
        const { stage, spots } = lakeSpots(slots, width, height, scale, count);
        for (const [i, a] of spots.entries()) {
          const bottom = a.top + a.w*120/220 + 12 + 47*scale;
          expect(a.x - a.w/2).toBeGreaterThanOrEqual(0);
          expect(a.x + a.w/2).toBeLessThanOrEqual(width);
          expect(bottom).toBeLessThanOrEqual(stage);
          for (const b of spots.slice(i+1)) {
            expect(Math.abs(a.x-b.x) >= (a.w+b.w)/2 || bottom <= b.top).toBe(true);
          }
        }
      }
    }
  });
});
