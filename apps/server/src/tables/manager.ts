import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import {
  applyAction, awaiting, canStartHand, isEngineError, legalActions, planBombPotHand, planNextHand, shuffleDeck, startHand,
  timeoutAction, viewFor, voidHand,
  type Action, type BlindPositions, type Card as EngineCard, type HandConfig, type HandEvent, type HandState, type LegalActions as EngineLegal,
  type SeatInput, type StepResult, type TableSeat,
} from '@poker/engine';
import {
  EMOTES, THROWS, runOutDurationMs,
  type Card, type Cents, type ClientCommand, type GameType, type HandHistoryEvent, type HandSeatView, type HandView, type Id,
  type LegalActions, type PlayerAction, type PublicUser, type SeatView, type TableConfig, type TableSummary, type TableView,
  type WinnerView,
} from '@poker/protocol';
import type { Accounts } from '../app/accounts';
import type { Groups } from '../app/groups';
import type { History } from '../app/history';
import { RateLimiter, publicUserFrom, sha256, userCols } from '../app/util';
import type { ServerConfig } from '../config';
import type { Db } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import type { WalletPort } from '../ports';
import type { Subscriber, TableManager } from './types';

type TableCommand = Extract<ClientCommand, { type: `table.${string}` }>;
type LastAction = HandSeatView['lastAction'];

/** One occupied seat. `stack` is the ledger's view: it changes only at buy-in, top-up and hand settlement. */
interface Seat {
  seat: number;
  /** Names this sit-down's chips in the ledger. */
  sessionId: Id;
  user: PublicUser;
  stack: Cents;
  sittingOut: boolean;
  sitOutNext: boolean;
  sitOutSince: number | null;
  straddleNext: boolean;
  isNew: boolean;
  owesBigBlind: boolean;
  owesSmallBlind: boolean;
  timeBankMs: number;
  handsSinceRefill: number;
  connected: boolean;
  disconnectedAt: number | null;
  bustedAt: number | null;
  /** Set when the seat is to be given up as soon as the current hand ends. The text is shown to the player. */
  leaving: string | null;
  pendingTopUp: Cents;
}

interface LiveHand {
  state: HandState;
  handNumber: number;
  startedAt: number;
  commitment: string;
  reveal: string;
  /** Who was dealt in, by seat. A seat may change hands before the hand is shown as over. */
  users: Map<number, PublicUser>;
  /** The ledger session of each dealt-in seat. */
  sessions: Map<number, Id>;
  lastAction: Map<number, LastAction>;
  log: HandHistoryEvent[];
  deadline: number | null;
  usingTimeBank: boolean;
  bankStartedAt: number;
  ritDeadline: number | null;
  timer: NodeJS.Timeout | null;
}

interface Table {
  id: Id;
  groupId: Id;
  groupName: string;
  config: TableConfig;
  createdBy: PublicUser;
  status: 'open' | 'closed';
  handsPlayed: number;
  seats: (Seat | null)[];
  hand: LiveHand | null;
  positions: BlindPositions | null;
  handsSinceBomb: number;
  subs: Set<Subscriber>;
  version: number;
  queue: Promise<unknown>;
  nextHandTimer: NodeJS.Timeout | null;
  emptySince: number | null;
}

export interface TableManagerDeps {
  db: Db;
  config: ServerConfig;
  wallet: WalletPort;
  accounts: Pick<Accounts, 'assertCanPlay' | 'getPublicUser'>;
  groups: Pick<Groups, 'assertMember' | 'name'>;
  history: Pick<History, 'save'>;
  gateway: { sendToUser(userId: Id, event: import('@poker/protocol').ServerEvent): void; pushMe(userId: Id): Promise<void> };
  now: () => number;
  log: (message: string, error?: unknown) => void;
  /** Test hook: supply the deck for the next hand at a table instead of shuffling. */
  deckFor?: (tableId: Id, handNumber: number) => Card[] | null;
  /** Told whenever a player gives up a seat, for whatever reason. Ends their "I'm at this table" story. */
  onSeatLeft?: (userId: Id, tableId: Id) => void;
}

const HOLE_CARDS: Record<GameType, number> = { NLH: 2, PLO4: 4 };
const EMPTY_TABLE_CLOSE_MS = 30 * 60 * 1000;
const POST_LABEL = {
  sb: 'smallBlind', dead_sb: 'smallBlind', bb: 'bigBlind', live_bb: 'bigBlind', straddle: 'straddle',
  ante: 'ante', bomb_ante: 'ante', bb_ante: 'ante',
} as const;

function isWholeCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function handConfigOf(config: TableConfig): HandConfig {
  const hand: HandConfig = {
    game: config.game,
    blinds: { sbCents: config.smallBlind, bbCents: config.bigBlind },
    straddle: { mode: config.straddle ? 'utg_optional' : 'off' },
    bombPot: { anteBb: config.bombPot.anteBigBlinds, boards: 1, game: 'table' },
    runItTwice: { mode: config.runItTwice === 'ask' ? 'prompt' : 'off' },
  };
  if (config.ante > 0) hand.ante = { type: 'per_player', cents: config.ante };
  return hand;
}

function toLegal(legal: EngineLegal | null | undefined): LegalActions | null {
  if (!legal) return null;
  const range = legal.bet ?? legal.raise;
  const call = legal.call ?? 0;
  return {
    canFold: legal.fold, canCheck: legal.check, callAmount: call, canCall: legal.call !== null,
    canRaise: range !== null, minRaiseTo: range?.min ?? 0, maxRaiseTo: range?.max ?? 0,
    isBet: legal.bet !== null, potAfterCall: legal.pot + call,
  };
}

export async function createTableManager(deps: TableManagerDeps): Promise<TableManager> {
  const { db, config, wallet, accounts, groups, history, gateway, now, log } = deps;
  const tables = new Map<Id, Table>();
  /** Users with a sit-down in flight, so the tables-per-player cap cannot be raced across tables. */
  const sittingDown = new Set<Id>();
  const emoteLimiter = new RateLimiter(6, 10_000);

  // ------------------------------------------------------------------ helpers

  /** Run `fn` alone on this table: everything that changes a table goes through here, in order. */
  function run<T>(table: Table, fn: () => Promise<T>): Promise<T> {
    const result = table.queue.then(fn);
    table.queue = result.catch(() => undefined);
    return result;
  }

  function background(table: Table, what: string, fn: () => Promise<void>): void {
    run(table, fn).catch((error) => log(`table ${table.id}: ${what} failed`, error));
  }

  function must(tableId: Id): Table {
    const table = tables.get(tableId);
    if (!table) throw notFound('Table');
    return table;
  }

  const occupied = (table: Table): Seat[] => table.seats.filter((s): s is Seat => s !== null);
  const seatOf = (table: Table, userId: Id): Seat | null => occupied(table).find((s) => s.user.id === userId) ?? null;
  const isLive = (hand: LiveHand | null): hand is LiveHand => hand !== null && hand.state.phase !== 'complete' && hand.state.phase !== 'voided';
  /** True when this seat's occupant holds cards (or folded cards) in a hand that is still being played. */
  const inLiveHand = (table: Table, seat: Seat): boolean => isLive(table.hand) && table.hand.users.get(seat.seat)?.id === seat.user.id;
  const tablesOf = (userId: Id): Table[] => [...tables.values()].filter((t) => t.status === 'open' && seatOf(t, userId) !== null);

  function summary(table: Table): TableSummary {
    return {
      id: table.id, groupId: table.groupId, groupName: table.groupName, config: table.config, seated: occupied(table).length,
      createdBy: table.createdBy, handsPlayed: table.handsPlayed, status: table.status,
    };
  }

  // -------------------------------------------------------------------- views

  function handView(table: Table, hand: LiveHand, viewerSeat: number | null): { hand: HandView; holeCards: Card[]; legal: LegalActions | null; strength: string | null } {
    const state = hand.state;
    const view = viewFor(state, viewerSeat ?? 'spectator');
    const result = state.result;
    const described = new Map<number, string>();
    result?.shown.forEach((shown) => described.set(shown.seat, shown.hands.map((h) => h.description).join(' / ')));

    const seats: HandSeatView[] = view.seats.map((sv) => {
      const full = state.seats.find((s) => s.seat === sv.seat)!;
      const cards = view.you?.seat === sv.seat ? view.you.holeCards : sv.shownCards;
      return {
        seat: sv.seat, inHand: true, folded: sv.folded, allIn: sv.allIn, bet: sv.streetBet, committed: full.contributed + full.dead,
        cards, hiddenCards: cards === null && sv.hasCards ? HOLE_CARDS[view.game] : 0,
        lastAction: hand.lastAction.get(sv.seat) ?? null, handDescription: described.get(sv.seat) ?? null,
      };
    });

    const winners: WinnerView[] | null = result === null ? null : result.awards.map((award) => ({
      seat: award.seat, amount: award.amount, potIndex: award.pot, board: award.board ?? 0,
      handDescription: result.shown.find((s) => s.seat === award.seat)?.hands.find((h) => h.board === (award.board ?? 0))?.description ?? null,
    }));

    let runItTwice: HandView['runItTwice'] = null;
    if (view.ritPrompt) {
      const votes: Record<number, boolean | null> = {};
      // Each player sees only their own answer until the result is announced.
      view.ritPrompt.seats.forEach((seat) => { votes[seat] = null; });
      if (view.you && view.you.ritChoice && view.you.ritChoice !== 'pending') votes[view.you.seat] = view.you.ritChoice === 'twice';
      runItTwice = { seats: view.ritPrompt.seats, votes, deadline: hand.ritDeadline ?? now() };
    }

    const done = state.phase === 'complete' || state.phase === 'voided';
    return {
      hand: {
        handId: state.handId, handNumber: hand.handNumber, game: view.game, street: done ? 'complete' : view.street,
        boards: view.boards, pots: view.pots.map((p) => ({ amount: p.amount, eligibleSeats: p.eligible })),
        totalPot: result ? result.pots.reduce((sum, p) => sum + p.amount, 0) : view.potTotal,
        currentBet: view.currentBet, buttonSeat: view.button, seats, actingSeat: view.toAct,
        actionDeadline: view.toAct === null ? null : hand.deadline, usingTimeBank: hand.usingTimeBank,
        isBombPot: view.isBombPot, runItTwice, winners, deckCommitment: hand.commitment,
      },
      holeCards: view.you?.holeCards ?? [],
      legal: toLegal(view.you?.legalActions),
      strength: view.you?.handStrength?.join(' / ') ?? null,
    };
  }

  function buildView(table: Table, userId: Id): TableView {
    const mine = seatOf(table, userId);
    const hand = table.hand;
    const live = isLive(hand);
    // The viewer sees private cards only for a seat they were dealt in at.
    const viewerSeat = mine && hand && hand.users.get(mine.seat)?.id === userId ? mine.seat : null;
    const built = hand ? handView(table, hand, viewerSeat) : null;

    const seats: SeatView[] = table.seats.map((seat, index) => {
      if (!seat) return { seat: index, status: 'empty', user: null, stack: 0, disconnected: false, waiting: false, waitingForBigBlind: false };
      const dealt = hand !== null && hand.users.get(index)?.id === seat.user.id;
      const liveStack = dealt && live ? hand.state.seats.find((s) => s.seat === index)?.stack : undefined;
      const waiting = live && !dealt && !seat.sittingOut;
      return {
        seat: index, status: seat.sittingOut ? 'sittingOut' : 'seated', user: seat.user, stack: liveStack ?? seat.stack,
        disconnected: !seat.connected, waiting,
        // Only a returning player who missed blinds waits for the big blind. Someone who has just sat down is in the next hand.
        waitingForBigBlind: waiting && (seat.owesBigBlind || seat.owesSmallBlind),
      };
    });

    return {
      id: table.id, groupId: table.groupId, config: table.config, status: table.status, seats,
      hand: built?.hand ?? null,
      me: mine ? {
        seat: mine.seat, holeCards: built?.holeCards ?? [], legal: built?.legal ?? null, handStrength: built?.strength ?? null,
        timeBankMs: mine.timeBankMs, sittingOutNextHand: mine.sittingOut || mine.sitOutNext, straddleNextHand: mine.straddleNext,
      } : null,
      handsPlayed: table.handsPlayed, serverTime: now(), version: table.version,
    };
  }

  function broadcast(table: Table): void {
    table.version += 1;
    table.subs.forEach((sub) => {
      try { sub.send({ type: 'table.view', table: buildView(table, sub.userId) }); }
      catch (error) { log(`table ${table.id}: could not send a view`, error); }
    });
  }

  function notice(userId: Id, text: string, level: 'info' | 'warning' = 'info'): void {
    gateway.sendToUser(userId, { type: 'notice', level, text });
  }

  // --------------------------------------------------------------- hand loop

  function record(hand: LiveHand, events: readonly HandEvent[]): void {
    const at = now();
    for (const event of events) {
      switch (event.type) {
        case 'posted': {
          const action = POST_LABEL[event.kind];
          hand.log.push({ at, kind: 'post', seat: event.seat, action, amount: event.amount });
          hand.lastAction.set(event.seat, { type: action, amount: event.amount });
          break;
        }
        case 'hole_cards':
          // One line for the whole deal, not one per player.
          if (hand.log[hand.log.length - 1]?.kind !== 'deal') hand.log.push({ at, kind: 'deal', text: `${event.count} cards each` });
          break;
        case 'action': {
          const type = event.allIn && event.action !== 'fold' && event.action !== 'check' ? 'allIn' : event.action;
          const amount = event.action === 'call' ? event.amount : event.action === 'bet' || event.action === 'raise' ? event.to : 0;
          const entry: HandHistoryEvent = { at, kind: 'action', seat: event.seat, action: type, amount: type === 'allIn' ? event.to : amount };
          if (event.reason === 'timeout') entry.text = 'timed out';
          if (event.reason === 'disconnected') entry.text = 'left the table';
          hand.log.push(entry);
          hand.lastAction.set(event.seat, { type, amount: event.to });
          break;
        }
        case 'street':
          hand.log.push({ at, kind: 'street', street: event.street, cards: event.cards, board: event.board });
          // A new betting round: only a fold stays on the seat plate.
          hand.lastAction.forEach((last, seat) => { if (last?.type !== 'fold' && last?.type !== 'allIn') hand.lastAction.delete(seat); });
          break;
        case 'uncalled_returned':
          hand.log.push({ at, kind: 'return', seat: event.seat, amount: event.amount });
          break;
        case 'show':
          hand.log.push({ at, kind: 'show', seat: event.seat, cards: event.cards, text: event.hands.map((h) => h.description).join(' / ') });
          break;
        case 'muck':
          hand.log.push({ at, kind: 'muck', seat: event.seat });
          break;
        case 'rit_result':
          hand.log.push({ at, kind: 'runItTwice', text: event.runs === 2 ? 'The board is run twice' : 'The board is run once' });
          break;
        case 'awards':
          event.awards.forEach((award) => hand.log.push({ at, kind: 'award', seat: award.seat, amount: award.amount, board: award.board ?? 0 }));
          break;
        default:
          break;
      }
    }
  }

  function stopClock(hand: LiveHand): void {
    if (hand.timer) clearTimeout(hand.timer);
    hand.timer = null;
  }

  /** Start whichever clock the hand is now waiting on. */
  function armClock(table: Table): void {
    const hand = table.hand;
    if (!isLive(hand)) return;
    stopClock(hand);
    const wait = awaiting(hand.state);
    hand.usingTimeBank = false;
    hand.deadline = null;
    if (wait === null) return;
    const handId = hand.state.handId;
    const seq = hand.state.seq;

    if (wait.type === 'rit') {
      hand.ritDeadline ??= now() + config.runItTwiceMs;
      hand.timer = setTimeout(() => background(table, 'run-it-twice timeout', () => onRitTimeout(table, handId)), Math.max(0, hand.ritDeadline - now()));
      return;
    }

    const seat = table.seats[wait.seat];
    const gone = !seat || seat.leaving !== null || seat.user.id !== hand.users.get(wait.seat)?.id;
    const wait_ms = gone ? 0 : table.config.actionSeconds * 1000;
    hand.deadline = now() + wait_ms;
    hand.timer = setTimeout(() => background(table, 'action clock', () => onClock(table, handId, seq)), wait_ms);
  }

  async function onClock(table: Table, handId: Id, seq: number): Promise<void> {
    const hand = table.hand;
    if (!isLive(hand) || hand.state.handId !== handId || hand.state.seq !== seq) return;
    const wait = awaiting(hand.state);
    if (wait === null || wait.type !== 'action') return;
    const seat = table.seats[wait.seat];
    const present = seat && seat.leaving === null && seat.user.id === hand.users.get(wait.seat)?.id ? seat : null;

    // The free time bank is used automatically, but only for a player who is still connected.
    if (present && !hand.usingTimeBank && present.connected && present.timeBankMs >= 1000) {
      hand.usingTimeBank = true;
      hand.bankStartedAt = now();
      hand.deadline = now() + present.timeBankMs;
      hand.timer = setTimeout(() => background(table, 'time bank', () => onClock(table, handId, seq)), present.timeBankMs);
      broadcast(table);
      return;
    }
    if (present && hand.usingTimeBank) present.timeBankMs = 0;

    const action = timeoutAction(hand.state);
    if (action === null) return;
    if (!present) action.reason = 'disconnected';
    if (present) {
      present.sitOutNext = true;
      notice(present.user.id, 'You ran out of time, so you will sit out after this hand. Tap "Sit in" to keep playing.', 'warning');
    }
    await advance(table, applyAction(hand.state, action));
  }

  async function onRitTimeout(table: Table, handId: Id): Promise<void> {
    const hand = table.hand;
    if (!isLive(hand) || hand.state.handId !== handId) return;
    let step: StepResult | null = null;
    // An unanswered prompt means "once". One answer settles it; the loop is a guard.
    for (let guard = 0; guard < 10 && hand.state.phase === 'rit_prompt'; guard += 1) {
      const action = timeoutAction(step?.state ?? hand.state);
      if (action === null) break;
      step = applyAction(step?.state ?? hand.state, action);
      record(hand, step.events);
      hand.state = step.state;
    }
    if (step) await afterStep(table);
  }

  async function advance(table: Table, step: StepResult): Promise<void> {
    const hand = table.hand;
    if (!hand) return;
    hand.state = step.state;
    record(hand, step.events);
    await afterStep(table);
  }

  async function afterStep(table: Table): Promise<void> {
    const hand = table.hand;
    if (!hand) return;
    if (hand.state.phase === 'complete') await finishHand(table, hand);
    else armClock(table);
    broadcast(table);
  }

  async function finishHand(table: Table, hand: LiveHand): Promise<void> {
    stopClock(hand);
    hand.deadline = null;
    const state = hand.state;
    const result = state.result;
    if (!result) return;

    const deltas = result.seats.map((s) => ({ sessionId: hand.sessions.get(s.seat)!, delta: s.net }));
    try {
      await wallet.settleHand(table.id, state.handId, deltas);
    } catch (error) {
      // The ledger did not move, so every seat still holds what it started the hand with.
      log(`table ${table.id}: settling hand ${state.handId} failed; closing the table`, error);
      await closeTable(table, 'Something went wrong with this hand. It was cancelled and your chips were returned.', false);
      return;
    }

    for (const s of result.seats) {
      const seat = table.seats[s.seat];
      if (!seat || seat.user.id !== hand.users.get(s.seat)?.id) continue;
      seat.stack = s.finalStack;
      seat.handsSinceRefill += 1;
      if (seat.handsSinceRefill >= config.timeBank.refillEveryHands) {
        seat.handsSinceRefill = 0;
        seat.timeBankMs = Math.min(config.timeBank.maxSeconds * 1000, seat.timeBankMs + config.timeBank.refillSeconds * 1000);
      }
    }
    table.handsPlayed += 1;
    table.handsSinceBomb = state.isBombPot ? 0 : table.handsSinceBomb + 1;

    const winners: WinnerView[] = result.awards.map((award) => ({
      seat: award.seat, amount: award.amount, potIndex: award.pot, board: award.board ?? 0,
      handDescription: result.shown.find((s) => s.seat === award.seat)?.hands.find((h) => h.board === (award.board ?? 0))?.description ?? null,
    }));
    // "Rake saved": what a typical raked site would have taken from this pot (no flop, no charge), split among the winners.
    const totalPot = result.pots.reduce((sum, p) => sum + p.amount, 0);
    const sawFlop = (result.boards[0]?.length ?? 0) >= 3;
    const comparisonRake = sawFlop ? Math.min(Math.round((totalPot * config.rakeComparison.percentBps) / 10_000), config.rakeComparison.capCents) : 0;
    const totalWon = result.seats.reduce((sum, s) => sum + s.won, 0);
    try {
      await history.save({
        handId: state.handId, tableId: table.id, tableName: table.config.name, groupId: table.groupId, handNumber: hand.handNumber,
        game: state.rules.game, smallBlind: table.config.smallBlind, bigBlind: table.config.bigBlind, buttonSeat: state.button,
        totalPot, boards: result.boards,
        players: result.seats.map((s) => {
          const full = state.seats.find((x) => x.seat === s.seat)!;
          return {
            seat: s.seat, user: hand.users.get(s.seat)!, startStack: s.startingStack, net: s.net, cards: full.holeCards, shown: full.shown,
            rakeSaved: totalWon > 0 ? Math.floor((comparisonRake * s.won) / totalWon) : 0,
          };
        }),
        events: hand.log, winners, deckCommitment: hand.commitment, deckReveal: hand.reveal, playedAt: now(),
      });
    } catch (error) {
      log(`table ${table.id}: saving hand ${state.handId} failed`, error);
    }

    const nets = new Map(result.seats.map((s) => [hand.users.get(s.seat)!.id, s.net]));
    table.subs.forEach((sub) => sub.send({ type: 'hand.finished', tableId: table.id, handId: state.handId, myNet: nets.get(sub.userId) ?? null }));

    // Players who asked to leave during the hand get their chips now.
    for (const seat of occupied(table)) {
      if (seat.leaving !== null) await giveUpSeat(table, seat).catch((error) => log(`table ${table.id}: cash-out failed`, error));
    }
    const pause = config.betweenHandsMs
      + (result.endedBy === 'showdown' ? Math.min(config.betweenHandsMs, 1500) * result.boards.length : 0)
      + runOutDurationMs(streetsRunOut(hand.log), config.runOut);
    scheduleNext(table, pause);
  }

  /**
   * Streets dealt after the last decision of the hand: the part of the board that was run out with players
   * all-in. Clients show those one at a time, so the next hand waits for them.
   */
  function streetsRunOut(events: HandHistoryEvent[]): number {
    let streets = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i]!;
      if (event.kind === 'action') break;
      if (event.kind === 'street') streets += 1;
    }
    return streets;
  }

  function scheduleNext(table: Table, delayMs: number): void {
    if (table.nextHandTimer || table.status !== 'open') return;
    table.nextHandTimer = setTimeout(() => {
      table.nextHandTimer = null;
      background(table, 'next hand', () => betweenHands(table));
    }, delayMs);
  }

  /** Called whenever seats change: start dealing if nothing is in progress and two players are ready. */
  function maybeStart(table: Table): void {
    if (table.status !== 'open' || table.hand !== null || table.nextHandTimer) return;
    if (occupied(table).filter((s) => !s.sittingOut && s.stack > 0 && s.leaving === null).length < 2) return;
    scheduleNext(table, Math.min(config.betweenHandsMs, 1500));
  }

  async function betweenHands(table: Table): Promise<void> {
    if (table.status !== 'open' || isLive(table.hand)) return;
    table.hand = null;
    const at = now();
    for (const seat of occupied(table)) {
      if (seat.leaving !== null) { await giveUpSeat(table, seat).catch((error) => log(`table ${table.id}: cash-out failed`, error)); continue; }
      if (seat.pendingTopUp > 0) await applyTopUp(table, seat);
      if (seat.sitOutNext) { seat.sitOutNext = false; seat.sittingOut = true; seat.sitOutSince = at; }
      if (seat.stack === 0) {
        if (seat.bustedAt === null) notice(seat.user.id, 'You are out of chips. Add chips to keep your seat.');
        seat.bustedAt ??= at;
        seat.sittingOut = true;
        seat.sitOutSince ??= at;
      }
    }
    dealNextHand(table);
    broadcast(table);
  }

  function dealNextHand(table: Table): void {
    const players = occupied(table);
    const tableSeats: TableSeat[] = players.map((s) => ({
      seat: s.seat, sittingIn: !s.sittingOut && s.stack > 0, isNew: s.isNew, owesBigBlind: s.owesBigBlind, owesSmallBlind: s.owesSmallBlind,
      postToEnter: false,
    }));
    if (!canStartHand(tableSeats)) return;

    try {
      const bomb = table.config.bombPot.enabled && table.handsSinceBomb >= table.config.bombPot.everyHands - 1;
      let button: number;
      let blinds: { smallBlindSeat: number | null; bigBlindSeat: number } | null = null;
      let dealt: { seat: number; postLiveBigBlind?: boolean; postDeadSmallBlind?: boolean }[];
      if (bomb) {
        const plan = planBombPotHand({ seats: tableSeats, previous: table.positions });
        button = plan.button;
        dealt = plan.dealtIn.map((seat) => ({ seat }));
      } else {
        const plan = planNextHand({ seats: tableSeats, previous: table.positions });
        table.positions = plan.positions;
        button = plan.button;
        blinds = { smallBlindSeat: plan.smallBlindSeat, bigBlindSeat: plan.bigBlindSeat };
        dealt = plan.dealtIn;
        for (const flags of plan.seats) {
          const seat = table.seats[flags.seat];
          if (seat) { seat.isNew = flags.isNew; seat.owesBigBlind = flags.owesBigBlind; seat.owesSmallBlind = flags.owesSmallBlind; }
        }
      }

      const handNumber = table.handsPlayed + 1;
      const deck = (deps.deckFor?.(table.id, handNumber) as EngineCard[] | null | undefined) ?? shuffleDeck((n) => randomInt(n));
      // The order of the deck is fixed and its fingerprint published before any card is dealt. The order itself is kept
      // with the hand record on the server and never sent: it would give away every folded hand.
      const reveal = `${randomBytes(16).toString('hex')}:${deck.join('')}`;
      const users = new Map<number, PublicUser>();
      const sessions = new Map<number, Id>();
      const inputs: SeatInput[] = dealt.map((d) => {
        const seat = table.seats[d.seat]!;
        users.set(d.seat, seat.user);
        sessions.set(d.seat, seat.sessionId);
        const input: SeatInput = { seat: d.seat, stack: seat.stack, wantsStraddle: seat.straddleNext, runItTwice: 'ask' };
        if (d.postLiveBigBlind) input.postLiveBigBlind = true;
        if (d.postDeadSmallBlind) input.postDeadSmallBlind = true;
        return input;
      });

      const step = startHand({
        handId: randomUUID(), config: handConfigOf(table.config), seats: inputs, button, deck, bombPot: bomb,
        ...(blinds ? { smallBlindSeat: blinds.smallBlindSeat, bigBlindSeat: blinds.bigBlindSeat } : {}),
      });
      const hand: LiveHand = {
        state: step.state, handNumber, startedAt: now(), commitment: sha256(reveal), reveal, users, sessions, lastAction: new Map(), log: [],
        deadline: null, usingTimeBank: false, bankStartedAt: 0, ritDeadline: null, timer: null,
      };
      record(hand, step.events);
      table.hand = hand;
      // Blinds alone can end a hand (everyone all-in), so the usual "after a step" handling applies from the start.
      if (hand.state.phase === 'complete') background(table, 'finish hand', async () => { await finishHand(table, hand); broadcast(table); });
      else armClock(table);
    } catch (error) {
      log(`table ${table.id}: could not start a hand`, error);
      table.hand = null;
    }
  }

  // ------------------------------------------------------------ seat actions

  async function giveUpSeat(table: Table, seat: Seat): Promise<void> {
    if (table.seats[seat.seat] !== seat) return;
    const amount = await wallet.cashOut(seat.sessionId, seat.stack);
    if (amount !== seat.stack) log(`table ${table.id}: seat ${seat.seat} held ${seat.stack} here but the ledger paid ${amount}`);
    table.seats[seat.seat] = null;
    if (occupied(table).length === 0) table.emptySince = now();
    if (seat.leaving) notice(seat.user.id, seat.leaving);
    void gateway.pushMe(seat.user.id);
    deps.onSeatLeft?.(seat.user.id, table.id);
  }

  async function applyTopUp(table: Table, seat: Seat): Promise<void> {
    const amount = Math.min(seat.pendingTopUp, table.config.maxBuyIn - seat.stack);
    seat.pendingTopUp = 0;
    if (amount <= 0) return;
    try {
      await wallet.topUp(seat.user.id, seat.sessionId, amount, `top_up:${seat.sessionId}:${randomUUID()}`);
      seat.stack += amount;
      if (seat.bustedAt !== null) { seat.bustedAt = null; seat.sittingOut = false; seat.sitOutSince = null; }
      void gateway.pushMe(seat.user.id);
    } catch (error) {
      if (!(error instanceof AppError)) log(`table ${table.id}: top-up failed`, error);
      notice(seat.user.id, error instanceof AppError ? error.message : 'Your chips could not be added. Try again.', 'warning');
    }
  }

  async function sit(table: Table, userId: Id, seatNo: number, buyIn: Cents): Promise<void> {
    if (table.status !== 'open') throw new AppError('conflict', 'This table is closed.');
    if (!Number.isInteger(seatNo) || seatNo < 0 || seatNo >= table.config.seats) throw invalid('Pick a seat at this table.');
    if (seatOf(table, userId)) throw new AppError('conflict', 'You already have a seat at this table.');
    if (occupied(table).length >= table.config.seats) throw new AppError('tableFull', 'This table is full.');
    if (table.seats[seatNo]) throw new AppError('seatTaken', 'Someone just took that seat. Pick another.');
    if (!isWholeCents(buyIn) || buyIn < table.config.minBuyIn || buyIn > table.config.maxBuyIn) throw invalid('Choose a buy-in between the table minimum and maximum.');
    if (sittingDown.has(userId)) throw new AppError('conflict', 'You are already sitting down at a table. Try again in a moment.');
    if (tablesOf(userId).length >= config.maxTablesPerPlayer) {
      throw new AppError('tableLimit', `You can play at up to ${config.maxTablesPerPlayer} tables at once.`);
    }

    sittingDown.add(userId);
    try {
      // Eligibility is checked at every sit-down, not only at sign-in.
      await accounts.assertCanPlay(userId);
      await groups.assertMember(userId, table.groupId);
      const user = await accounts.getPublicUser(userId);
      const sessionId = randomUUID();
      await wallet.buyIn(userId, table.id, sessionId, buyIn);
      table.seats[seatNo] = {
        seat: seatNo, sessionId, user, stack: buyIn, sittingOut: false, sitOutNext: false, sitOutSince: null, straddleNext: false,
        isNew: true, owesBigBlind: false, owesSmallBlind: false, timeBankMs: table.config.timeBankSeconds * 1000, handsSinceRefill: 0,
        connected: true, disconnectedAt: null, bustedAt: null, leaving: null, pendingTopUp: 0,
      };
      table.emptySince = null;
    } finally {
      sittingDown.delete(userId);
    }
    void gateway.pushMe(userId);
    maybeStart(table);
    broadcast(table);
  }

  /** Give up a seat. During a hand the player is folded when their turn comes and paid when the hand ends. */
  async function leave(table: Table, userId: Id, reason: string | null): Promise<void> {
    const seat = seatOf(table, userId);
    if (!seat) return;
    if (inLiveHand(table, seat)) {
      seat.leaving = reason ?? '';
      const hand = table.hand!;
      const wait = awaiting(hand.state);
      if (wait?.type === 'action' && wait.seat === seat.seat) {
        const action = timeoutAction(hand.state);
        if (action) { action.reason = 'disconnected'; await advance(table, applyAction(hand.state, action)); return; }
      }
      if (wait?.type === 'rit' && wait.seats.includes(seat.seat)) {
        await advance(table, applyAction(hand.state, { type: 'ritChoice', seat: seat.seat, twice: false, by: 'platform', reason: 'disconnected' }));
        return;
      }
      broadcast(table);
      return;
    }
    seat.leaving = reason ?? '';
    await giveUpSeat(table, seat);
    broadcast(table);
  }

  async function setSitOut(table: Table, userId: Id, sitOut: boolean): Promise<void> {
    const seat = seatOf(table, userId);
    if (!seat) throw forbidden('Take a seat first.');
    if (sitOut) {
      if (inLiveHand(table, seat)) seat.sitOutNext = true;
      else { seat.sittingOut = true; seat.sitOutSince = now(); }
    } else {
      seat.sitOutNext = false;
      if (seat.sittingOut) {
        if (seat.stack === 0) throw invalid('Add chips before you sit back in.');
        await accounts.assertCanPlay(userId);
        seat.sittingOut = false;
        seat.sitOutSince = null;
        seat.bustedAt = null;
      }
      maybeStart(table);
    }
    broadcast(table);
  }

  async function topUp(table: Table, userId: Id, amount: Cents): Promise<void> {
    const seat = seatOf(table, userId);
    if (!seat) throw forbidden('Take a seat first.');
    if (!isWholeCents(amount) || amount <= 0) throw invalid('Enter an amount to add.');
    const dealtStack = inLiveHand(table, seat) ? table.hand!.state.seats.find((s) => s.seat === seat.seat)?.stack ?? seat.stack : seat.stack;
    if (dealtStack + seat.pendingTopUp + amount > table.config.maxBuyIn) throw invalid('That would take you over the table maximum.');
    seat.pendingTopUp += amount;
    if (inLiveHand(table, seat)) {
      // Chips never arrive in the middle of a hand.
      notice(userId, 'Your chips will be added when this hand ends.');
    } else {
      await applyTopUp(table, seat);
      maybeStart(table);
    }
    broadcast(table);
  }

  function seatInHand(table: Table, userId: Id, handId: Id): { hand: LiveHand; seat: Seat } {
    const hand = table.hand;
    if (!isLive(hand) || hand.state.handId !== handId) throw new AppError('illegalAction', 'That hand is over.');
    const seat = seatOf(table, userId);
    if (!seat || hand.users.get(seat.seat)?.id !== userId) throw forbidden('You are not in this hand.');
    return { hand, seat };
  }

  function engineStep(state: HandState, action: Action): StepResult {
    try { return applyAction(state, action); }
    catch (error) {
      if (isEngineError(error) && error.code !== 'invariant') {
        throw new AppError(error.code === 'not_your_turn' ? 'notYourTurn' : 'illegalAction', 'That move is not allowed right now.');
      }
      throw error;
    }
  }

  async function act(table: Table, userId: Id, handId: Id, action: PlayerAction): Promise<void> {
    const { hand, seat } = seatInHand(table, userId, handId);
    const legal = legalActions(hand.state);
    if (!legal || legal.seat !== seat.seat) throw new AppError('notYourTurn', 'It is not your turn.');
    let move: Action;
    switch (action?.type) {
      case 'fold': case 'check': case 'call': case 'allIn': move = { type: action.type, seat: seat.seat }; break;
      case 'bet': case 'raise': {
        if (!isWholeCents(action.amount)) throw invalid('Enter an amount.');
        // "Bet" and "raise" are one button on the client; the engine decides which it is.
        move = { type: legal.bet !== null ? 'bet' : 'raise', seat: seat.seat, amount: action.amount };
        break;
      }
      default: throw invalid('Unknown action.');
    }
    const step = engineStep(hand.state, move);
    if (hand.usingTimeBank) seat.timeBankMs = Math.max(0, seat.timeBankMs - (now() - hand.bankStartedAt));
    await advance(table, step);
  }

  async function answerRunItTwice(table: Table, userId: Id, handId: Id, accept: boolean): Promise<void> {
    const { hand, seat } = seatInHand(table, userId, handId);
    if (hand.state.phase !== 'rit_prompt') throw new AppError('illegalAction', 'There is nothing to answer right now.');
    await advance(table, engineStep(hand.state, { type: 'ritChoice', seat: seat.seat, twice: accept === true }));
  }

  /** A reaction over the sender's own seat or, with a target, something sent across the table to another player. Decoration only: it never touches the hand. */
  function emote(table: Table, userId: Id, value: string, target?: number): void {
    const seat = seatOf(table, userId);
    if (!seat) throw forbidden('Take a seat first.');
    if (target === undefined) {
      if (!(EMOTES as readonly string[]).includes(value)) throw invalid('Unknown reaction.');
    } else {
      if (!(THROWS as readonly string[]).includes(value)) throw invalid('Unknown reaction.');
      if (!Number.isInteger(target) || target === seat.seat || !occupied(table).some((s) => s.seat === target)) throw invalid('Nobody is sitting there.');
    }
    if (!emoteLimiter.allow(userId, now())) throw new AppError('rateLimited', 'Slow down a little.');
    const event = { type: 'table.emote' as const, tableId: table.id, seat: seat.seat, emote: value, ...(target === undefined ? {} : { target }) };
    table.subs.forEach((sub) => sub.send(event));
  }

  async function closeTable(table: Table, reason: string, persist = true): Promise<void> {
    if (table.status === 'closed') return;
    table.status = 'closed';
    if (table.nextHandTimer) clearTimeout(table.nextHandTimer);
    table.nextHandTimer = null;
    const hand = table.hand;
    if (hand) stopClock(hand);
    if (isLive(hand)) {
      // An unfinished hand is cancelled: the ledger never moved, so everyone gets back what they started the hand with.
      try { hand.state = voidHand(hand.state, reason).state; } catch (error) { log(`table ${table.id}: void failed`, error); }
    }
    table.hand = null;
    for (const seat of occupied(table)) {
      seat.leaving = null;
      await giveUpSeat(table, seat).catch((error) => log(`table ${table.id}: cash-out on close failed`, error));
    }
    // `persist: false` is used from inside hand settlement, where a failed write must not mask the first error.
    const write = db.query(`UPDATE poker_table SET status = 'closed', closed_at = now() WHERE id = $1`, [table.id]);
    if (persist) await write; else await write.catch((error) => log(`table ${table.id}: marking closed failed`, error));
    table.version += 1;
    table.subs.forEach((sub) => sub.send({ type: 'table.closed', tableId: table.id, reason }));
    table.subs.clear();
    tables.delete(table.id);
  }

  // ------------------------------------------------------------ housekeeping

  function sweep(): void {
    const at = now();
    for (const table of tables.values()) {
      if (table.status !== 'open') continue;
      if (table.emptySince !== null && at - table.emptySince > EMPTY_TABLE_CLOSE_MS && occupied(table).length === 0) {
        background(table, 'close empty table', () => closeTable(table, 'This table closed because nobody was playing.'));
        continue;
      }
      const due = occupied(table).some((s) =>
        (!s.connected && s.disconnectedAt !== null && at - s.disconnectedAt > config.disconnectGraceMs && !s.sittingOut && !s.sitOutNext)
        || (s.sittingOut && s.bustedAt === null && s.sitOutSince !== null && at - s.sitOutSince > config.sitOutMaxMs)
        || (s.bustedAt !== null && s.stack === 0 && s.pendingTopUp === 0 && at - s.bustedAt > config.rebuyPauseMs));
      if (!due) continue;
      background(table, 'sweep', async () => {
        const t = now();
        for (const seat of occupied(table)) {
          if (!seat.connected && seat.disconnectedAt !== null && t - seat.disconnectedAt > config.disconnectGraceMs && !seat.sittingOut && !seat.sitOutNext) {
            if (inLiveHand(table, seat)) seat.sitOutNext = true;
            else { seat.sittingOut = true; seat.sitOutSince = t; }
          }
          const idleTooLong = seat.sittingOut && seat.bustedAt === null && seat.sitOutSince !== null && t - seat.sitOutSince > config.sitOutMaxMs;
          const bustedTooLong = seat.bustedAt !== null && seat.stack === 0 && seat.pendingTopUp === 0 && t - seat.bustedAt > config.rebuyPauseMs;
          if ((idleTooLong || bustedTooLong) && !inLiveHand(table, seat)) {
            seat.leaving = idleTooLong ? 'You were sitting out for a while, so your seat was given up. Your chips are back in your wallet.' : 'Your seat was given up because you were out of chips.';
            await giveUpSeat(table, seat);
          }
        }
        broadcast(table);
      });
    }
  }
  const sweeper = setInterval(sweep, 2000);
  sweeper.unref();

  // -------------------------------------------------------------- start-up

  // Chips left on seats by a crash go back to their owners before any table opens.
  const returned = await wallet.recoverSeats();
  if (returned > 0) log(`returned chips from ${returned} seats left open by the last run`);

  const rows = await db.query<Record<string, unknown>>(
    `SELECT t.id, t.group_id, t.config, t.hands_played, g.name AS group_name, ${userCols('u', 'u_')}
       FROM poker_table t JOIN poker_group g ON g.id = t.group_id JOIN app_user u ON u.id = t.created_by
      WHERE t.status = 'open'`);
  for (const row of rows.rows) {
    const tableConfig = row.config as TableConfig;
    tables.set(row.id as Id, {
      id: row.id as Id, groupId: row.group_id as Id, groupName: row.group_name as string, config: tableConfig,
      createdBy: publicUserFrom(row, 'u_'), status: 'open', handsPlayed: Number(row.hands_played),
      seats: Array.from({ length: tableConfig.seats }, () => null), hand: null, positions: null, handsSinceBomb: 0,
      subs: new Set(), version: 0, queue: Promise.resolve(), nextHandTimer: null, emptySince: now(),
    });
  }

  function validateConfig(input: TableConfig, creator: PublicUser): TableConfig {
    if (typeof input !== 'object' || input === null) throw invalid('Table settings are missing.');
    const name = (typeof input.name === 'string' ? input.name.trim() : '').slice(0, 40) || `${creator.displayName}'s table`;
    if (input.game !== 'NLH' && input.game !== 'PLO4') throw invalid('Pick a game.');
    const stake = config.stakes.find((s) => s.smallBlind === input.smallBlind && s.bigBlind === input.bigBlind);
    if (!stake) throw invalid('Pick one of the listed stakes.');
    const bb = stake.bigBlind;
    if (!isWholeCents(input.ante) || input.ante > bb) throw invalid('The ante can be at most one big blind.');
    if (!Number.isInteger(input.seats) || input.seats < 2 || input.seats > 9) throw invalid('A table has 2 to 9 seats.');
    if (!isWholeCents(input.minBuyIn) || !isWholeCents(input.maxBuyIn) || input.minBuyIn < bb * 20 || input.maxBuyIn > bb * 500 || input.minBuyIn > input.maxBuyIn) {
      throw invalid('The buy-in range must be between 20 and 500 big blinds.');
    }
    const bomb = input.bombPot ?? { enabled: false, everyHands: 10, anteBigBlinds: 5 };
    if (!Number.isInteger(bomb.everyHands) || bomb.everyHands < 2 || bomb.everyHands > 100) throw invalid('Bomb pots can come every 2 to 100 hands.');
    if (!Number.isInteger(bomb.anteBigBlinds) || bomb.anteBigBlinds < 1 || bomb.anteBigBlinds > 20) throw invalid('A bomb pot ante is 1 to 20 big blinds.');
    if (input.runItTwice !== 'off' && input.runItTwice !== 'ask') throw invalid('Choose whether run it twice is offered.');
    if (!config.actionSecondsOptions.includes(input.actionSeconds)) throw invalid('Pick one of the listed action clocks.');
    return {
      name, game: input.game, smallBlind: stake.smallBlind, bigBlind: bb, ante: input.ante, minBuyIn: input.minBuyIn, maxBuyIn: input.maxBuyIn,
      seats: input.seats, straddle: input.straddle === true,
      bombPot: { enabled: bomb.enabled === true, everyHands: bomb.everyHands, anteBigBlinds: bomb.anteBigBlinds },
      runItTwice: input.runItTwice, actionSeconds: input.actionSeconds, timeBankSeconds: config.timeBank.initialSeconds,
    };
  }

  async function removeUser(userId: Id, reason: string): Promise<void> {
    for (const table of tablesOf(userId)) {
      await run(table, () => leave(table, userId, `${reason} Your chips are back in your wallet.`)).catch((error) => log(`table ${table.id}: removing a player failed`, error));
    }
  }

  // ------------------------------------------------------------- public API

  return {
    async create(userId, groupId, input) {
      await groups.assertMember(userId, groupId);
      const creator = await accounts.getPublicUser(userId);
      const tableConfig = validateConfig(input, creator);
      const groupName = await groups.name(groupId);
      const inserted = await db.query<{ id: Id }>(
        'INSERT INTO poker_table (group_id, config, created_by) VALUES ($1, $2::jsonb, $3) RETURNING id', [groupId, JSON.stringify(tableConfig), userId]);
      const table: Table = {
        id: inserted.rows[0]!.id, groupId, groupName, config: tableConfig, createdBy: creator, status: 'open', handsPlayed: 0,
        seats: Array.from({ length: tableConfig.seats }, () => null), hand: null, positions: null, handsSinceBomb: 0,
        subs: new Set(), version: 0, queue: Promise.resolve(), nextHandTimer: null, emptySince: now(),
      };
      tables.set(table.id, table);
      return summary(table);
    },

    listOpen(groupIds, game) {
      return [...tables.values()].filter((t) => t.status === 'open' && groupIds.includes(t.groupId) && (game === null || t.config.game === game)).map(summary);
    },
    listForUser: (userId) => tablesOf(userId).map(summary),
    tablesInGroup: (groupId) => [...tables.values()].filter((t) => t.status === 'open' && t.groupId === groupId).map(summary),
    listAll: () => [...tables.values()].map(summary),
    groupOf: (tableId) => tables.get(tableId)?.groupId ?? null,
    summaryOf: (tableId) => { const table = tables.get(tableId); return table ? summary(table) : null; },
    playingTables: (userId) => tablesOf(userId).map((t) => t.id),

    async subscribe(sub, tableId) {
      const table = must(tableId);
      await groups.assertMember(sub.userId, table.groupId);
      table.subs.add(sub);
      sub.send({ type: 'table.view', table: buildView(table, sub.userId) });
    },
    unsubscribe(sub, tableId) { tables.get(tableId)?.subs.delete(sub); },
    dropSubscriber(sub) { tables.forEach((t) => t.subs.delete(sub)); },

    async command(userId, command: TableCommand) {
      const table = must(command.tableId);
      switch (command.type) {
        case 'table.sit': return run(table, () => sit(table, userId, command.seat, command.buyIn));
        case 'table.leave': return run(table, () => leave(table, userId, null));
        case 'table.sitOut': return run(table, () => setSitOut(table, userId, command.sitOut === true));
        case 'table.topUp': return run(table, () => topUp(table, userId, command.amount));
        case 'table.action': return run(table, () => act(table, userId, command.handId, command.action));
        case 'table.runItTwice': return run(table, () => answerRunItTwice(table, userId, command.handId, command.accept));
        case 'table.straddle': return run(table, async () => {
          const seat = seatOf(table, userId);
          if (!seat) throw forbidden('Take a seat first.');
          if (!table.config.straddle) throw invalid('Straddles are off at this table.');
          seat.straddleNext = command.straddle === true;
          broadcast(table);
        });
        case 'table.emote': emote(table, userId, command.emote, command.target); return;
        default: throw invalid('Unknown command.');
      }
    },

    setConnected(userId, connected) {
      for (const table of tablesOf(userId)) {
        const seat = seatOf(table, userId)!;
        seat.connected = connected;
        seat.disconnectedAt = connected ? null : now();
        broadcast(table);
      }
    },

    removeUser,

    async recheckEligibility(reason) {
      const seated = new Set<Id>();
      tables.forEach((t) => occupied(t).forEach((s) => seated.add(s.user.id)));
      for (const userId of seated) {
        try { await accounts.assertCanPlay(userId); }
        catch (error) {
          if (!(error instanceof AppError)) { log('eligibility check failed', error); continue; }
          await removeUser(userId, reason);
        }
      }
    },

    async close(tableId, reason) {
      const table = must(tableId);
      await run(table, () => closeTable(table, reason));
    },

    totals() {
      return [...tables.values()].filter((t) => t.status === 'open' && occupied(t).length > 0).map((t) => ({
        tableId: t.id, total: occupied(t).reduce((sum, s) => sum + s.stack, 0),
        seats: occupied(t).map((s) => ({ sessionId: s.sessionId, stack: s.stack })),
      }));
    },

    async shutdown(reason) {
      clearInterval(sweeper);
      for (const table of [...tables.values()]) {
        await run(table, async () => {
          if (table.nextHandTimer) clearTimeout(table.nextHandTimer);
          table.nextHandTimer = null;
          if (table.hand) stopClock(table.hand);
          table.hand = null;
          for (const seat of occupied(table)) {
            seat.leaving = reason;
            await giveUpSeat(table, seat).catch((error) => log(`table ${table.id}: cash-out on shutdown failed`, error));
          }
          table.status = 'closed';
          broadcast(table);
        }).catch((error) => log(`table ${table.id}: shutdown failed`, error));
      }
    },
  };
}
