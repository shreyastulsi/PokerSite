import type { HandView, Me, Stake, TableSummary, TableView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { stakeKey, stakeLabel } from './lobby';

export type Places = Record<string, number>;
export interface Destination {
  id: string;
  title: string;
  club: boolean;
  rank: number;
  tables: TableSummary[];
}

export const destinationOf = (t: TableSummary, main: string) =>
  t.groupId === main ? stakeKey(t.config) : 'club-' + t.groupId;

// Allocate against the full inventory, before filters. A gap can be reused but
// closing one table never reorders another, even when the list changes order.
export function placeTables(tables: TableSummary[], main: string, prev: Places): Places {
  const occupied = new Map<string, Set<number>>();
  const places: Places = {};
  for (const t of tables) {
    const home = destinationOf(t, main);
    const used = occupied.get(home) ?? new Set<number>();
    occupied.set(home, used);
    const n = prev[t.id];
    if (Number.isSafeInteger(n) && n >= 0 && !used.has(n)) {
      places[t.id] = n;
      used.add(n);
    }
  }
  for (const t of tables) {
    if (places[t.id] !== undefined) continue;
    const used = occupied.get(destinationOf(t, main))!;
    let slot = 0;
    while (used.has(slot)) slot++;
    used.add(slot);
    places[t.id] = slot;
  }
  return places;
}

export function destinations(tables: TableSummary[], main: string, stakes: Stake[], places: Places) {
  const homes = new Map<string, Destination>();
  for (const t of tables) {
    const id = destinationOf(t, main);
    const club = t.groupId !== main;
    const rank = club ? stakes.length : stakes.findIndex((s) => stakeKey(s) === id);
    const home = homes.get(id) ?? { id, title: club ? t.groupName : stakeLabel(t.config), club, rank, tables: [] as TableSummary[] };
    home.tables.push(t);
    homes.set(id, home);
  }
  for (const home of homes.values()) home.tables.sort((a, b) => places[a.id] - places[b.id]);
  return [...homes.values()].sort((a, b) => a.rank - b.rank || a.title.localeCompare(b.title));
}

export function startingHome(homes: Destination[], preferred?: string) {
  return homes.find((h) => h.id === preferred)
    ?? homes.find((h) => h.tables.some((t) => t.seated < t.config.seats))
    ?? homes[0];
}

// Allow-list only information drawn on the lake. A TableView may also belong
// to a seated player, or include exposed showdown cards. Neither is rendered.
function sharedHand(hand: HandView) {
  return {
    id: hand.handId, street: hand.street, boards: hand.boards, pot: hand.totalPot, acting: hand.actingSeat,
    winners: hand.winners?.map(({ seat, amount }) => ({ seat, amount })),
    seats: hand.seats.map(({ seat, inHand, folded, allIn, bet, lastAction }) =>
      ({ seat, inHand, folded, allIn, bet, lastAction })),
  };
}
export function spectator(view: TableView) {
  return {
    seats: view.seats.map(({ seat, user, stack, status }) => ({ seat, user, stack, status })),
    hand: view.hand ? sharedHand(view.hand) : null,
  };
}
export type PublicTable = ReturnType<typeof spectator>;

export function seatIssue(me: Me, minimum: number) {
  if (me.restrictions.suspended) return { text: me.restrictions.suspensionReason || 'Account suspended', route: null };
  if (!me.eligibility.canPlay) return { text: me.eligibility.reason ?? 'Confirm your location to sit', route: '/location' as const };
  if (me.balance < minimum) return { text: formatCents(minimum - me.balance) + ' more needed to sit', route: '/wallet' as const };
  return null;
}
