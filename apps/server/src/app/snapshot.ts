import type { Card, GameType, HandAmounts, HandHistoryEvent, Id, PublicUser, SharedHand, Stake, Street, WinnerView } from '@poker/protocol';
import { BB_UNITS } from '@poker/protocol';
import { forbidden, invalid } from '../errors';

/**
 * The frozen copy of a hand that a player posted or shared.
 *
 * SECURITY (hole cards). Everything a reader of a story or a shared hand is ever sent about the hand
 * comes out of buildSnapshot. It is an allow-list: every output field is written by name, from a
 * source that never held the deck order. Do not spread the source or copy objects whole; a field
 * added to the hand record later must not reach readers by accident.
 *
 * The rule, as at a real table: a seat's hole cards are copied only if they were shown at the table
 * (showdown, an all-in run-out, a voluntary show) or the seat is the poster's own. A player who
 * folded, mucked, or won without having to show stays face down.
 */

/** What the builder is given: the finished hand without the shuffle. Built by history.source. */
export interface SnapshotSource {
  handId: Id; tableId: Id; groupId: Id; tableName: string; handNumber: number; game: GameType;
  smallBlind: number; bigBlind: number; buttonSeat: number; totalPot: number; boards: Card[][]; playedAt: number;
  players: { seat: number; userId: Id; startStack: number; net: number; cards: Card[]; shown: boolean }[];
  events: HandHistoryEvent[]; winners: WinnerView[]; deckCommitment: string;
}

/** A hand with nobody's identity in it, as stored in hand_snapshot.payload and payload_exact. */
export interface StoredHand {
  amounts: HandAmounts; game: GameType; stakes: Stake; handNumber: number; tableName: string; playedAt: number;
  boards: Card[][]; totalPot: number; buttonSeat: number; posterSeat: number;
  players: { seat: number; startStack: number; net: number; cards: Card[] | null }[];
  events: HandHistoryEvent[]; winners: WinnerView[]; deckCommitment: string;
}

export interface BuiltSnapshot {
  /** In hundredths of a big blind, with no table name or hand number. Safe for any reader of the copy. */
  bb: StoredHand;
  /** In cents, with the table name. Only for readers who are shown real names. */
  exact: StoredHand;
  /** Which account sat where. Stays on the server. */
  seats: { seat: number; userId: Id }[];
}

const CARD = /^[2-9TJQKA][cdhs]$/;
const EVENT_KINDS: readonly HandHistoryEvent['kind'][] = ['post', 'deal', 'action', 'street', 'runItTwice', 'show', 'muck', 'award', 'return'];
const ACTIONS: readonly NonNullable<HandHistoryEvent['action']>[] = ['fold', 'check', 'call', 'bet', 'raise', 'allIn', 'smallBlind', 'bigBlind', 'straddle', 'ante'];
const STREETS: readonly Street[] = ['preflop', 'flop', 'turn', 'river', 'showdown', 'complete'];
/** Event kinds whose wording is copied: none of them can describe a hidden hand. */
const TEXT_KINDS: readonly HandHistoryEvent['kind'][] = ['deal', 'action', 'runItTwice'];
const HOUR = 3_600_000;

const cardsOf = (cards: unknown): Card[] => (Array.isArray(cards) ? cards.filter((c): c is Card => typeof c === 'string' && CARD.test(c)) : []);
const whole = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : 0);

export function buildSnapshot(source: SnapshotSource, posterId: Id): BuiltSnapshot {
  const poster = source.players.find((p) => p.userId === posterId);
  if (!poster) throw forbidden('You can share only hands you played.');
  const bigBlind = whole(source.bigBlind);
  if (bigBlind <= 0) throw invalid('This hand cannot be shared.');

  /** Seats whose cards may be seen: shown at the table, or the poster's own. */
  const open = new Set(source.players.filter((p) => p.shown === true || p.userId === posterId).map((p) => p.seat));
  const holeCards = new Map(source.players.map((p) => [p.seat, cardsOf(p.cards)]));
  const boards = (Array.isArray(source.boards) ? source.boards : []).map((board) => cardsOf(board));
  const onBoard = new Set(boards.flat());
  const started = source.events.reduce((first, e) => Math.min(first, whole(e.at)), Number.POSITIVE_INFINITY);

  function event(e: HandHistoryEvent, scale: (n: number) => number): HandHistoryEvent | null {
    if (!EVENT_KINDS.includes(e.kind)) return null;
    // Times are counted from the start of the hand, so two copies cannot be matched to a hand by the clock.
    const out: HandHistoryEvent = { at: Math.max(0, whole(e.at) - started), kind: e.kind };
    if (typeof e.seat === 'number') out.seat = e.seat;
    if (e.action !== undefined && ACTIONS.includes(e.action)) out.action = e.action;
    if (typeof e.amount === 'number') out.amount = scale(e.amount);
    if (e.street !== undefined && STREETS.includes(e.street)) out.street = e.street;
    if (typeof e.board === 'number') out.board = e.board;
    if (typeof e.text === 'string' && TEXT_KINDS.includes(e.kind)) out.text = e.text.slice(0, 80);
    // Cards ride on two kinds of event only. A new street carries board cards, which the whole table saw.
    if (e.kind === 'street') out.cards = cardsOf(e.cards).filter((card) => onBoard.has(card));
    // A shown hand carries that seat's cards and what they made, and only for a seat that may be seen.
    if (e.kind === 'show') {
      if (typeof e.seat !== 'number' || !open.has(e.seat)) return null;
      out.cards = [...(holeCards.get(e.seat) ?? [])];
      if (typeof e.text === 'string') out.text = e.text.slice(0, 80);
    }
    return out;
  }

  function hand(amounts: HandAmounts): StoredHand {
    const exact = amounts === 'exact';
    const scale = exact ? whole : (n: number): number => Math.round((whole(n) * BB_UNITS) / bigBlind);
    return {
      amounts,
      game: source.game === 'PLO4' ? 'PLO4' : 'NLH',
      stakes: { smallBlind: scale(source.smallBlind), bigBlind: scale(bigBlind) },
      // The hand number and table name would tie the copy to one hand at one table. They go only with exact amounts,
      // which are shown to nobody outside the hand and its group.
      handNumber: exact ? whole(source.handNumber) : 0,
      tableName: exact ? String(source.tableName ?? '').slice(0, 60) : '',
      playedAt: Math.floor(whole(source.playedAt) / HOUR) * HOUR,
      boards: boards.map((board) => [...board]),
      totalPot: scale(source.totalPot),
      buttonSeat: whole(source.buttonSeat),
      posterSeat: poster!.seat,
      players: source.players.map((p) => ({
        seat: p.seat, startStack: scale(p.startStack), net: scale(p.net),
        cards: open.has(p.seat) ? [...(holeCards.get(p.seat) ?? [])] : null,
      })),
      events: source.events.map((e) => event(e, scale)).filter((e): e is HandHistoryEvent => e !== null),
      winners: (Array.isArray(source.winners) ? source.winners : []).map((w) => ({
        seat: w.seat, amount: scale(w.amount), potIndex: whole(w.potIndex), board: whole(w.board),
        handDescription: open.has(w.seat) && typeof w.handDescription === 'string' ? w.handDescription.slice(0, 80) : null,
      })),
      // The fingerprint of the shuffle (a salted hash), never the shuffle.
      deckCommitment: /^[0-9a-f]{64}$/.test(source.deckCommitment) ? source.deckCommitment : '',
    };
  }

  return { bb: hand('bb'), exact: hand('exact'), seats: source.players.map((p) => ({ seat: p.seat, userId: p.userId })) };
}

/** How a seat is shown to someone who may not know who sat there. */
export function anonymousUser(n: number): PublicUser {
  return { id: '', username: '', displayName: `Player ${n}`, avatar: 0, look: '', verified: false };
}

/**
 * Turn a stored hand into what one reader is sent. `names` holds the seats this reader may see by
 * name; every other seat is "Player N". Written out field by field, like the builder.
 */
export function presentSnapshot(stored: StoredHand, names: Map<number, PublicUser>, anonymous: boolean): SharedHand {
  const poster = stored.players.find((p) => p.seat === stored.posterSeat);
  return {
    handId: '', tableId: '', handNumber: stored.handNumber, tableName: stored.tableName, game: stored.game,
    stakes: { smallBlind: stored.stakes.smallBlind, bigBlind: stored.stakes.bigBlind }, playedAt: stored.playedAt,
    myCards: poster?.cards ?? [], boards: stored.boards, myNet: poster?.net ?? 0, totalPot: stored.totalPot, buttonSeat: stored.buttonSeat,
    players: stored.players.map((p, i) => ({
      seat: p.seat, user: names.get(p.seat) ?? anonymousUser(i + 1), startStack: p.startStack, net: p.net, cards: p.cards,
    })),
    events: stored.events, winners: stored.winners, fairness: { deckCommitment: stored.deckCommitment },
    amounts: stored.amounts, anonymous,
  };
}
