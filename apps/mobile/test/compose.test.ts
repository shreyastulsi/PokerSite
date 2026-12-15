import { describe, expect, it } from 'vitest';
import type { HandHistory, HandHistorySummary } from '@poker/protocol';
import { handPicks, maskNames, previewMoney, recapOf, toBb } from '../src/lib/compose';

const hand = (id: string, minutesAgo: number, myNet: number, totalPot: number, bigBlind = 20): HandHistorySummary => ({
  handId: id, handNumber: 1, tableId: 't', tableName: 'T', game: 'nlhe' as HandHistorySummary['game'], stakes: { smallBlind: bigBlind / 2, bigBlind },
  playedAt: 1_000_000_000 - minutesAgo * 60_000, myCards: [], boards: [], myNet, totalPot,
});
const NOW = 1_000_000_000;

describe('amounts in a preview', () => {
  it('turns cents into hundredths of a big blind', () => {
    expect(toBb(50, 20)).toBe(250);
    expect(toBb(-20, 20)).toBe(-100);
    expect(toBb(10, 0)).toBe(0);
  });
  it('writes big blinds or dollars', () => {
    expect(previewMoney('bb', 20)(50)).toBe('2.5 BB');
    expect(previewMoney('bb', 20)(40, { sign: true })).toBe('+2 BB');
    expect(previewMoney('exact', 20)(50)).toBe('$0.50');
  });
});

describe('which hands the composer offers', () => {
  it('puts the best win and the biggest pot first, then the rest newest first', () => {
    const picks = handPicks([hand('a', 30, -40, 80), hand('b', 20, 300, 500), hand('c', 10, -200, 900), hand('d', 5, 10, 30)]);
    expect(picks.map((p) => [p.hand.handId, p.tag])).toEqual([['b', 'Best win'], ['c', 'Top pot'], ['d', null], ['a', null]]);
  });
  it('tags one hand once when it is both', () => {
    const picks = handPicks([hand('a', 30, 400, 900), hand('b', 20, 10, 40)]);
    expect(picks.map((p) => [p.hand.handId, p.tag])).toEqual([['a', 'Best win'], ['b', null]]);
  });
  it('offers the biggest pot alone when nothing was won', () => {
    const picks = handPicks([hand('a', 30, -40, 80), hand('b', 20, -10, 500)]);
    expect(picks.map((p) => [p.hand.handId, p.tag])).toEqual([['b', 'Top pot'], ['a', null]]);
  });
  it('offers nothing when there are no hands', () => { expect(handPicks([])).toEqual([]); });
});

describe('hiding names', () => {
  it('leaves the poster and renames everybody else, without their identity', () => {
    const full = { players: [
      { seat: 0, user: { id: 'me', username: 'me', displayName: 'Me' }, startStack: 1, net: 0, cards: null },
      { seat: 1, user: { id: 'x', username: 'xx', displayName: 'Xavier', look: 'abc' }, startStack: 1, net: 0, cards: null },
      { seat: 2, user: { id: 'y', username: 'yy', displayName: 'Yara' }, startStack: 1, net: 0, cards: null },
    ] } as unknown as HandHistory;
    const masked = maskNames(full, 'me');
    expect(masked.players.map((p) => p.user.displayName)).toEqual(['Me', 'Player 1', 'Player 2']);
    expect(masked.players[1]!.user).toMatchObject({ id: '', username: '' });
    expect(JSON.stringify(masked)).not.toContain('Xavier');
    expect(full.players[1]!.user.displayName).toBe('Xavier');
  });
});

describe('the recap preview', () => {
  it('counts the last day only, in big blinds', () => {
    const recap = recapOf([hand('a', 130, -40, 80), hand('b', 20, 300, 500), hand('old', 60 * 30, 9999, 99999)], NOW, true)!;
    expect(recap).toEqual({ kind: 'recap', hours: 2, hands: 2, biggestPotBb: 2500, result: { netBb: 1300, bestBb: 1500 } });
  });
  it('keeps the result out unless asked', () => { expect(recapOf([hand('a', 10, -40, 80)], NOW, false)!.result).toBeNull(); });
  it('is nothing when no hand was played today', () => { expect(recapOf([hand('old', 60 * 30, 1, 2)], NOW, true)).toBeNull(); });
});
