import { describe, expect, it } from 'vitest';
import { loadConfig } from '@poker/server';
import { FLOOR_TABLES, LOUNGERS, TABLES, botPhone, botUsername } from '../src/tables';

/** The phone number each robot signs in with, worked out the way the crew does it. */
function phones(): Map<string, number> {
  const out = new Map<string, number>();
  let index = 0;
  for (const table of TABLES) {
    for (const bot of table.bots) {
      if (bot.phone === undefined) index += 1;
      out.set(bot.name, bot.phone ?? index);
    }
  }
  for (const lounger of LOUNGERS) { index += 1; out.set(lounger.name, index); }
  return out;
}

describe('the ready-made tables', () => {
  it('gives every robot its own name, handle and phone number', () => {
    const names = [...TABLES.flatMap((table) => table.bots.map((bot) => bot.name)), ...LOUNGERS.map((l) => l.name)];
    expect(new Set(names).size).toBe(names.length);
    expect(new Set(names.map(botUsername)).size).toBe(names.length);
    const numbers = [...phones().values()];
    expect(new Set(numbers).size).toBe(numbers.length);
    // botPhone writes two digits, inside the range set aside for fiction.
    for (const n of numbers) { expect(n).toBeGreaterThan(0); expect(n).toBeLessThan(100); expect(botPhone(n)).toMatch(/^20255501\d\d$/); }
  });

  it('adds playable games across the floor without reusing a development account', () => {
    expect(new Set(FLOOR_TABLES.map(t => t.name)).size).toBe(37);
    const original = phones();
    const numbers = new Set([...original.values()].map(botPhone));
    const handles = new Set([...original.keys()].map(botUsername));
    for (const table of FLOOR_TABLES) {
      expect(table.bots.length).toBeGreaterThanOrEqual(2);
      for (const bot of table.bots) {
        expect(bot.phone).toBeLessThan(100);
        const phone = '303' + botPhone(bot.phone!).slice(3);
        expect(numbers.has(phone)).toBe(false);
        expect(handles.has(botUsername(bot.name))).toBe(false);
        numbers.add(phone);
        handles.add(botUsername(bot.name));
      }
    }
    expect(new Set(FLOOR_TABLES.map(t => t.stake)).size).toBe(loadConfig({}).stakes.length);
  });

  it('keeps different buy-in limits together at the same $1/$2 blinds', () => {
    const config = loadConfig({});
    const games = FLOOR_TABLES.filter(t => config.stakes[t.stake!]?.bigBlind === 200);
    const limits = games.map(t => t.buyInBB ?? [config.buyIn.minBigBlinds, config.buyIn.maxBigBlinds]);
    expect(limits.filter(([lo, hi]) => lo === 20 && hi === 50)).toHaveLength(4);
    expect(limits.filter(([lo, hi]) => lo === 40 && hi === 200)).toHaveLength(4);
    expect(limits.filter(([lo, hi]) => lo === 100 && hi === 300)).toHaveLength(4);
  });

  it('leaves the numbers of robots that already exist alone', () => {
    const all = phones();
    // Signed up long before the $5/$10 tables were added: a changed number would be a different account.
    expect(all.get('ada')).toBe(1);
    expect(all.get('jan')).toBe(36);
    expect(LOUNGERS.map((l) => all.get(l.name))).toEqual([37, 38, 39, 40]);
  });

  it('has a $5/$10 Hold\'em game and a $5/$10 Omaha game in the main room, with seats left for people', () => {
    const stakes = loadConfig({}).stakes;
    const big = TABLES.filter((table) => {
      const stake = stakes[Math.min(table.stake ?? 0, stakes.length - 1)]!;
      return stake.smallBlind === 500 && stake.bigBlind === 1000;
    });
    expect(big.map((table) => table.settings.game).sort()).toEqual(['NLH', 'PLO4']);
    for (const table of big) {
      expect(table.group).toBeUndefined();
      expect(table.bots.length).toBeGreaterThanOrEqual(3);
      expect(table.bots.length).toBeLessThan(table.settings.seats ?? 6);
      expect(table.bots.some((bot) => bot.friend)).toBe(true);
      expect(table.bots.every((bot) => bot.phone !== undefined && !bot.checkOnly)).toBe(true);
    }
  });

  it('never points a table at a stake the server does not offer', () => {
    const stakes = loadConfig({}).stakes;
    for (const table of TABLES) expect(table.stake ?? 0).toBeLessThan(stakes.length);
  });
});
