import type { HandHistorySummary } from '@poker/protocol';

/** The hand history list: what to show above it, how to narrow it, and how to group it by day. */
export type HandFilter = 'all' | 'won' | 'lost' | 'big';
export const HAND_FILTERS: readonly { key: HandFilter; label: string }[] = [
  { key: 'all', label: 'All' }, { key: 'won', label: 'Won' }, { key: 'lost', label: 'Lost' }, { key: 'big', label: 'Big pots' },
];

/** A pot counts as big when it is among the largest quarter of the hands listed, and at least 20 big blinds. */
export function bigPotFloor(hands: readonly HandHistorySummary[]): number {
  if (hands.length === 0) return Infinity;
  const pots = hands.map((h) => h.totalPot).sort((a, b) => b - a);
  return pots[Math.max(0, Math.ceil(pots.length / 4) - 1)]!;
}

export function filterHands(hands: readonly HandHistorySummary[], filter: HandFilter): HandHistorySummary[] {
  if (filter === 'won') return hands.filter((h) => h.myNet > 0);
  if (filter === 'lost') return hands.filter((h) => h.myNet < 0);
  if (filter === 'big') { const floor = bigPotFloor(hands); return hands.filter((h) => h.totalPot >= floor && h.totalPot >= h.stakes.bigBlind * 20); }
  return [...hands];
}

/** Where the player stood after each hand, oldest first, starting from nothing. One more entry than there are hands. */
export function runningTotal(hands: readonly HandHistorySummary[]): number[] {
  const oldestFirst = [...hands].sort((a, b) => a.playedAt - b.playedAt);
  const out = [0];
  for (const hand of oldestFirst) out.push(out[out.length - 1]! + hand.myNet);
  return out;
}

export interface HandTotals { hands: number; won: number; lost: number; net: number; biggestPot: number; best: number; worst: number }
export function totals(hands: readonly HandHistorySummary[]): HandTotals {
  return {
    hands: hands.length,
    won: hands.filter((h) => h.myNet > 0).length,
    lost: hands.filter((h) => h.myNet < 0).length,
    net: hands.reduce((sum, h) => sum + h.myNet, 0),
    biggestPot: Math.max(0, ...hands.map((h) => h.totalPot)),
    best: Math.max(0, ...hands.map((h) => h.myNet)),
    worst: Math.min(0, ...hands.map((h) => h.myNet)),
  };
}

/** How far a hand went, from its board: 0 ended before the flop, 1 flop, 2 turn, 3 river. */
export const streetsSeen = (hand: Pick<HandHistorySummary, 'boards'>): number => Math.max(0, Math.min(3, (hand.boards[0]?.length ?? 0) - 2));

const dayStart = (at: number) => { const d = new Date(at); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** "Today", "Yesterday", or the date. */
export function dayLabel(at: number, now = Date.now()): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return new Date(at).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** The hands in the order given, split where the day changes, each day with its total. */
export function byDay(hands: readonly HandHistorySummary[], now = Date.now()): { label: string; net: number; hands: HandHistorySummary[] }[] {
  const out: { label: string; net: number; hands: HandHistorySummary[] }[] = [];
  for (const hand of hands) {
    const label = dayLabel(hand.playedAt, now);
    const last = out[out.length - 1];
    if (last && last.label === label) { last.hands.push(hand); last.net += hand.myNet; }
    else out.push({ label, net: hand.myNet, hands: [hand] });
  }
  return out;
}
