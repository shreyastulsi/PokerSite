import type { Card, HandHistory, HandHistoryEvent, HandSeatView, SeatView, Street, TableView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { handName, winChances } from './handOdds';

/**
 * The hand replayer's model. A finished hand is a list of events; this turns it into the moments
 * worth stopping at, and into the table as it stood at any one of them, in the same shape the
 * live table is drawn from. So a replay is the real table, playing a hand that has already
 * happened. It only ever holds cards the server let this viewer see.
 */
export type ReplayStreet = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
export const REPLAY_STREETS: readonly ReplayStreet[] = ['preflop', 'flop', 'turn', 'river', 'showdown'];
export const STREET_LABEL: Record<ReplayStreet, string> = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };

export type MomentKind = 'deal' | 'action' | 'street' | 'showdown' | 'result';

export interface Moment {
  /** How many of the hand's events have happened once this moment is over. */
  end: number;
  kind: MomentKind;
  street: ReplayStreet;
  /** Who did it, for an action. The seat number at the table the hand was played on. */
  seat: number | null;
  action: HandHistoryEvent['action'] | null;
  /** Chips this moment put in the pot. */
  added: number;
  /** The pot once the moment is over, bets in front of players included. */
  pot: number;
  /** The cards this moment turned over on the board. */
  cards: Card[];
  /** One short line for the moment: "Bo raises to $0.40". */
  label: string;
}

const VERB: Record<string, string> = {
  fold: 'folds', check: 'checks', call: 'calls', bet: 'bets', raise: 'raises to', allIn: 'is all in for',
};
const asStreet = (street: Street | undefined, fallback: ReplayStreet): ReplayStreet =>
  (street === 'flop' || street === 'turn' || street === 'river' ? street : fallback);

interface Seat {
  stack: number; bet: number; committed: number; folded: boolean; allIn: boolean;
  lastAction: HandSeatView['lastAction']; description: string | null; won: number;
}
interface Position {
  seats: Map<number, Seat>;
  boards: Card[][];
  street: ReplayStreet;
  pot: number;
  dealt: boolean;
  runTwice: boolean;
  awarded: boolean;
}

/** Play the first `end` events of a hand and say how everything stands. */
function positionAt(hand: HandHistory, end: number): Position {
  const seats = new Map<number, Seat>(hand.players.map((p) => [p.seat, {
    stack: p.startStack, bet: 0, committed: 0, folded: false, allIn: false, lastAction: null, description: null, won: 0,
  }]));
  const position: Position = { seats, boards: [[]], street: 'preflop', pot: 0, dealt: false, runTwice: false, awarded: false };
  // Cards already out when the players agreed to run it twice: both boards start with them.
  let shared: Card[] = [];
  const pay = (seat: Seat, amount: number, onStreet: boolean) => {
    seat.stack -= amount; seat.committed += amount; position.pot += amount;
    if (onStreet) seat.bet += amount;
    if (seat.stack <= 0 && amount > 0) seat.allIn = true;
  };
  for (const event of hand.events.slice(0, Math.max(0, end))) {
    const seat = event.seat === undefined ? undefined : seats.get(event.seat);
    switch (event.kind) {
      case 'post':
        if (seat) {
          // An ante goes straight to the middle; a blind or straddle is a bet.
          pay(seat, event.amount ?? 0, event.action !== 'ante');
          seat.lastAction = { type: event.action ?? 'ante', amount: event.amount ?? 0 };
        }
        break;
      case 'deal': position.dealt = true; break;
      case 'action':
        if (seat && event.action) {
          if (event.action === 'fold') seat.folded = true;
          // A call records the chips added; a bet, raise or all-in records the total the bet becomes.
          else if (event.action === 'call') pay(seat, event.amount ?? 0, true);
          else if (event.action !== 'check') pay(seat, Math.max(0, (event.amount ?? 0) - seat.bet), true);
          if (event.action === 'allIn') seat.allIn = true;
          seat.lastAction = { type: event.action, amount: seat.bet };
        }
        break;
      case 'street': {
        const board = event.board ?? 0;
        while (position.boards.length <= board) position.boards.push([...shared]);
        position.boards[board] = [...(position.boards[board] ?? []), ...(event.cards ?? [])];
        position.street = asStreet(event.street, position.street);
        // A new betting round: the bets are swept in and only a fold or an all-in stays on the plate.
        seats.forEach((s) => { s.bet = 0; if (s.lastAction?.type !== 'fold' && s.lastAction?.type !== 'allIn') s.lastAction = null; });
        break;
      }
      case 'runItTwice':
        if (/twice/i.test(event.text ?? '')) { position.runTwice = true; shared = [...(position.boards[0] ?? [])]; }
        break;
      case 'return':
        if (seat) {
          const amount = event.amount ?? 0;
          seat.stack += amount; seat.committed -= amount; seat.bet = Math.max(0, seat.bet - amount); position.pot -= amount;
          if (seat.stack > 0) seat.allIn = false;
        }
        break;
      case 'show':
        if (seat) seat.description = event.text ?? null;
        break;
      case 'muck': break;
      case 'award':
        position.awarded = true;
        seats.forEach((s) => { s.bet = 0; });
        if (seat) { seat.stack += event.amount ?? 0; seat.won += event.amount ?? 0; }
        break;
    }
  }
  return position;
}

/**
 * The moments of a hand, in order: the deal, every action, every street, the showdown, the result.
 * `money` writes an amount; a hand posted in big blinds passes its own.
 */
export function moments(hand: HandHistory, money: (amount: number) => string = formatCents): Moment[] {
  const name = (seat?: number) => hand.players.find((p) => p.seat === seat)?.user.displayName ?? 'A player';
  const list: Moment[] = [];
  const events = hand.events;
  let street: ReplayStreet = 'preflop';
  let i = 0;
  const push = (end: number, kind: MomentKind, rest: Partial<Moment> & { label: string }) => {
    const before = list.length > 0 ? list[list.length - 1]!.pot : 0;
    const pot = positionAt(hand, end).pot;
    list.push({ end, kind, street, seat: null, action: null, cards: [], ...rest, added: Math.max(0, pot - before), pot });
  };
  while (i < events.length) {
    const event = events[i]!;
    if (event.kind === 'post' || event.kind === 'deal') {
      while (i < events.length && (events[i]!.kind === 'post' || events[i]!.kind === 'deal')) i += 1;
      push(i, 'deal', { label: 'Blinds in, cards dealt' });
    } else if (event.kind === 'action') {
      i += 1;
      const action = event.action ?? 'check';
      const amount = action === 'fold' || action === 'check' ? '' : ` ${money(event.amount ?? 0)}`;
      push(i, 'action', { seat: event.seat ?? null, action, label: `${name(event.seat)} ${VERB[action] ?? action}${amount}` });
    } else if (event.kind === 'street') {
      const which = event.street;
      const cards: Card[] = [];
      // The same street on a second board (run twice) is the same moment.
      while (i < events.length && events[i]!.kind === 'street' && events[i]!.street === which) { cards.push(...(events[i]!.cards ?? [])); i += 1; }
      street = asStreet(which, street);
      push(i, 'street', { cards, label: STREET_LABEL[street] });
    } else if (event.kind === 'show' || event.kind === 'muck') {
      while (i < events.length && (events[i]!.kind === 'show' || events[i]!.kind === 'muck')) i += 1;
      // When everyone is all in the hands are turned up first and the rest of the board follows.
      if (events.slice(i).some((later) => later.kind === 'street')) push(i, 'showdown', { label: 'All in: hands face up' });
      else { street = 'showdown'; push(i, 'showdown', { label: 'Showdown' }); }
    } else if (event.kind === 'award') {
      const winners = new Set<number>();
      while (i < events.length && (events[i]!.kind === 'award' || events[i]!.kind === 'return')) { if (events[i]!.kind === 'award') winners.add(events[i]!.seat ?? -1); i += 1; }
      const total = hand.winners.reduce((sum, w) => sum + w.amount, 0);
      push(i, 'result', { seat: winners.size === 1 ? [...winners][0]! : null, label: winners.size === 1 ? `${name([...winners][0])} wins ${money(total)}` : 'Split pot' });
      // The pot has been paid out, but the picture of the hand keeps its final size.
      list[list.length - 1]!.pot = list.length > 1 ? list[list.length - 2]!.pot : total;
      list[list.length - 1]!.added = 0;
    } else {
      // "Run it twice" and an uncalled bet coming back are part of whatever happens next.
      i += 1;
    }
  }
  if (list.length > 0) list[list.length - 1]!.end = events.length;
  return list;
}

/** The first moment of each street the hand reached, for jumping straight to it. */
export function streetStarts(list: readonly Moment[]): { street: ReplayStreet; index: number }[] {
  const out: { street: ReplayStreet; index: number }[] = [];
  list.forEach((moment, index) => { if (!out.some((s) => s.street === moment.street)) out.push({ street: moment.street, index }); });
  return out;
}

/** The player the hand is told from: the one whose cards the hand's owner holds. Null for a hand with none. */
export function heroSeat(hand: HandHistory): number | null {
  if (hand.myCards.length === 0) return null;
  const key = [...hand.myCards].sort().join();
  return hand.players.find((p) => p.cards && [...p.cards].sort().join() === key)?.seat ?? null;
}

/**
 * The table as it stood after the first `end` events, in the shape the live table is drawn from.
 * Only the players in the hand are seated, evenly round the table, in their original order.
 * Every hand this viewer may see is face up from the deal. `next` is who is about to act.
 */
export function replayTable(hand: HandHistory, end: number, next: number | null = null): TableView {
  const position = positionAt(hand, end);
  const players = [...hand.players].sort((a, b) => a.seat - b.seat);
  const index = new Map(players.map((p, i) => [p.seat, i]));
  const hero = heroSeat(hand);
  const holeCount = hand.game === 'PLO4' ? 4 : 2;
  // A button on a seat nobody was dealt at sits with the last player before it.
  const button = index.get(hand.buttonSeat) ?? Math.max(0, players.filter((p) => p.seat < hand.buttonSeat).length - 1);

  const seats: SeatView[] = players.map((p, i) => ({
    seat: i, status: 'seated', user: p.user, stack: Math.max(0, position.seats.get(p.seat)!.stack), disconnected: false, waiting: false, waitingForBigBlind: false,
  }));
  const handSeats: HandSeatView[] = players.map((p, i) => {
    const seat = position.seats.get(p.seat)!;
    return {
      seat: i, inHand: true, folded: seat.folded, allIn: seat.allIn && !position.awarded, bet: seat.bet, committed: seat.committed,
      cards: position.dealt && p.cards ? p.cards : null, hiddenCards: position.dealt ? holeCount : 0,
      // What a shown hand is worth now. The recorded wording dates from when it was turned up, which can be before the last cards.
      lastAction: seat.lastAction,
      handDescription: seat.description === null || !p.cards ? null
        : position.boards.length > 1 ? seat.description : handName(hand.game, p.cards, position.boards[0] ?? []) ?? 'Shown',
    };
  });
  const live = players.filter((p) => !position.seats.get(p.seat)!.folded).map((p) => index.get(p.seat)!);
  return {
    id: `replay:${hand.handId}`, groupId: '', status: 'open', handsPlayed: hand.handNumber, serverTime: 0, version: end,
    config: {
      name: hand.tableName, game: hand.game, smallBlind: hand.stakes.smallBlind, bigBlind: hand.stakes.bigBlind, ante: 0,
      minBuyIn: 0, maxBuyIn: 0, seats: players.length, straddle: false, bombPot: { enabled: false, everyHands: 0, anteBigBlinds: 0 },
      runItTwice: 'off', actionSeconds: 0, timeBankSeconds: 0,
    },
    seats,
    hand: {
      handId: hand.handId, handNumber: hand.handNumber, game: hand.game,
      street: position.awarded ? 'complete' : position.street,
      boards: position.boards, pots: [{ amount: position.pot, eligibleSeats: live }], totalPot: position.awarded ? hand.totalPot : position.pot,
      currentBet: Math.max(0, ...handSeats.map((s) => s.bet)), buttonSeat: button, seats: handSeats,
      actingSeat: next === null || position.awarded ? null : index.get(next) ?? null, actionDeadline: null, usingTimeBank: false,
      isBombPot: false, runItTwice: null,
      winners: position.awarded ? hand.winners.map((w) => ({ ...w, seat: index.get(w.seat) ?? 0 })) : null,
      deckCommitment: hand.fairness.deckCommitment,
    },
    me: hero === null ? null : {
      seat: index.get(hero)!, holeCards: position.dealt ? hand.myCards : [], legal: null, handStrength: null,
      timeBankMs: 0, sittingOutNextHand: false, straddleNextHand: false,
    },
  };
}

export interface Chance { seat: number; share: number }

/**
 * Each shown hand's chance to win as things stood after `end` events, among the players still
 * in. `hidden` is how many players were still in with cards this viewer cannot see: the figures
 * leave them out. Null when there is nothing to compare (fewer than two hands, or two boards).
 */
export function chancesAt(hand: HandHistory, end: number): { chances: Chance[]; hidden: number } | null {
  const position = positionAt(hand, end);
  if (!position.dealt || position.runTwice) return null;
  const live = hand.players.filter((p) => !position.seats.get(p.seat)!.folded);
  const shown = live.filter((p) => p.cards && p.cards.length > 0);
  if (shown.length < 2) return null;
  const shares = winChances(hand.game, shown.map((p) => p.cards!), position.boards[0] ?? []);
  if (!shares) return null;
  return { chances: shown.map((p, i) => ({ seat: p.seat, share: shares[i]! })), hidden: live.length - shown.length };
}

/**
 * The moments where the hand turned: a different shown hand became the one most likely to win.
 * Worked out only where it can change, when a card comes or a shown hand folds.
 */
export function leadChanges(hand: HandHistory, list: readonly Moment[]): number[] {
  const out: number[] = [];
  let leader: number | null = null;
  list.forEach((moment, index) => {
    if (moment.kind !== 'deal' && moment.kind !== 'street' && moment.action !== 'fold') return;
    const odds = chancesAt(hand, moment.end);
    if (!odds) return;
    const best = Math.max(...odds.chances.map((c) => c.share));
    const ahead = odds.chances.filter((c) => c.share >= best - 0.005);
    // A dead heat leaves the lead where it was.
    if (ahead.length !== 1) return;
    if (leader !== null && ahead[0]!.seat !== leader) out.push(index);
    leader = ahead[0]!.seat;
  });
  return out;
}

/** The pot after each moment as a fraction of the final pot, for drawing the hand as one picture. */
export function potCurve(list: readonly Moment[]): number[] {
  const top = Math.max(1, ...list.map((m) => m.pot));
  return list.map((m) => m.pot / top);
}
