import type { HandHistory, HandHistorySummary, StoryBody } from '@poker/protocol';
import { BB_UNITS, formatCents } from '@poker/protocol';
import { bigBlinds } from './storyPlay';

/**
 * What the composer works out by itself before anything is sent: which hands to offer first, how a
 * hand will look once it is posted, and what a recap of the day will say. The server decides what is
 * really stored; this only draws the preview.
 */

/** Cents as hundredths of a big blind. */
export function toBb(cents: number, bigBlind: number): number {
  return bigBlind > 0 ? Math.round((cents * BB_UNITS) / bigBlind) : 0;
}

/** How amounts are written in a preview: dollars, or big blinds of this hand's stakes. */
export function previewMoney(amounts: 'exact' | 'bb', bigBlind: number): (amount: number, options?: { sign?: boolean }) => string {
  return amounts === 'bb' ? (amount, options) => bigBlinds(toBb(amount, bigBlind), options) : (amount, options) => formatCents(amount, options);
}

export interface HandPick { hand: HandHistorySummary; tag: 'Top pot' | 'Best win' | null }

/**
 * The latest hands, newest first, with the two worth posting moved to the front: your best win and
 * the biggest pot you were in.
 */
export function handPicks(hands: readonly HandHistorySummary[], limit = 20): HandPick[] {
  const recent = [...hands].sort((a, b) => b.playedAt - a.playedAt).slice(0, limit);
  if (recent.length === 0) return [];
  const topPot = recent.reduce((best, h) => (h.totalPot > best.totalPot ? h : best));
  const bestWin = recent.reduce((best, h) => (h.myNet > best.myNet ? h : best));
  const front: HandPick[] = [];
  if (bestWin.myNet > 0) front.push({ hand: bestWin, tag: 'Best win' });
  if (topPot.handId !== bestWin.handId || bestWin.myNet <= 0) front.push({ hand: topPot, tag: 'Top pot' });
  const used = new Set(front.map((p) => p.hand.handId));
  return [...front, ...recent.filter((h) => !used.has(h.handId)).map((hand) => ({ hand, tag: null }))];
}

/** The hand as others will see it when names are hidden: everybody but the poster is "Player N". */
export function maskNames(hand: HandHistory, myUserId: string): HandHistory {
  let n = 0;
  return {
    ...hand,
    players: hand.players.map((p) => (p.user.id === myUserId ? p : { ...p, user: { ...p.user, id: '', username: '', displayName: `Player ${(n += 1)}`, look: '' } })),
  };
}

/** A recap of the hands played in the last day, in big blinds, for the preview. Null when there are none. */
export function recapOf(hands: readonly HandHistorySummary[], now: number, showResult: boolean): Extract<StoryBody, { kind: 'recap' }> | null {
  const day = hands.filter((h) => now - h.playedAt <= 24 * 3_600_000);
  if (day.length === 0) return null;
  const first = Math.min(...day.map((h) => h.playedAt));
  const last = Math.max(...day.map((h) => h.playedAt));
  const nets = day.map((h) => toBb(h.myNet, h.stakes.bigBlind));
  return {
    kind: 'recap',
    hours: Math.max(1, Math.ceil((last - first) / 3_600_000)),
    hands: day.length,
    biggestPotBb: Math.max(...day.map((h) => toBb(h.totalPot, h.stakes.bigBlind))),
    result: showResult ? { netBb: nets.reduce((a, b) => a + b, 0), bestBb: Math.max(0, ...nets) } : null,
  };
}
