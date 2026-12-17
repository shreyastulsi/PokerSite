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

// Arrange a fresh view for the number of matching games. Keep the positions
// of survivors across live updates within that view, including newly full seats.
export function sceneSlots(ids: string[], previous: Places): Places {
  const next: Places = {};
  const used = new Set<number>();
  for (const id of ids) {
    if (previous[id] !== undefined) {
      used.add(previous[id]);
      next[id] = previous[id];
    }
  }
  for (const id of ids) {
    if (next[id] !== undefined) continue;
    let i = 0;
    while (used.has(i)) ++i;
    used.add(i);
    next[id] = i;
  }
  return next;
}

// x is the table centre. y is a fraction of the available vertical travel
// after reserving the full height of the table and its nameplate.
const layouts = [
  [[.5, .39]],
  [[.35, .12], [.65, .72]],
  [[.305, .02], [.695, .384], [.305, .75]],
  [[.26, .055], [.74, .255], [.26, .595], [.74, .81]],
];
export function lakeSpots(slots: Places, width: number, height: number, fontScale: number, capacity: number) {
  const count = Math.max(1, capacity);
  const layout = layouts[count - 1];
  const plaque = 12 + 47 * Math.max(1, fontScale);
  const scale = [.79,.625,.565,.477][count - 1];
  const w = Math.min(width * scale, count < 3 ? 305 : 244);
  const box = w*120/220 + plaque;
  const initial = Math.max(height, (box + 7) * [1.1, 2.68, 3.76, 2.88][count - 1]);
  let stage = initial;
  const spots = Object.entries(slots).map(([id, index]) => {
    // An extra game opened while looking at this page. Extend the cove
    // below the last row until the next visit instead of moving live seats.
    const [x, y] = layout[index] ?? [index % 2 ? .68 : .32, 0];
    const top = index < count ? y * (initial - box) : initial - (initial-box)*.15 + (index-count)*(box+10);
    stage = Math.max(stage, top + box + 6);
    const center = Math.max(w/2+4, Math.min(width-w/2-4, x*width));
    return { id, x: center, y: top + w*60/220, top, w };
  });
  return { spots, stage };
}

// A public cove can have more than one buy-in range even at the same blinds.
export function destinationInfo(home: Destination) {
  const { tables } = home;
  const first = tables[0]?.config;
  const common = first && tables.every(({ config }) =>
    config.minBuyIn === first.minBuyIn && config.maxBuyIn === first.maxBuyIn);
  return {
    buyIn: common ? formatCents(first.minBuyIn) + '–' + formatCents(first.maxBuyIn) + ' buy-in' : 'Buy-ins vary',
    games: tables.length + ' table' + (tables.length === 1 ? '' : 's'),
    open: tables.reduce((n, t) => n + Math.max(0, t.config.seats - t.seated), 0),
  };
}

// Private clubs have their own sequence. A swipe past the highest public
// stake should never jump into an unrelated group or wrap to the lowest.
export function neighbor(homes: Destination[], home: Destination, by: number) {
  const index = homes.findIndex((h) => h.id === home.id);
  if (index < 0) return;
  const next = homes[index + by];
  return next?.club === home.club ? next : undefined;
}
