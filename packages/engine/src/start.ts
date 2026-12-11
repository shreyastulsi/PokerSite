import { assertValidDeck } from './cards';
import { resolveConfig } from './config';
import { EngineError } from './errors';
import { assertPositiveCents } from './money';
import { openHand } from './progress';
import { clockwiseAfter } from './seats';
import { emit, findSeat } from './state';
import type { Cents, HandState, PostKind, SeatInput, SeatNo, SeatState, StartHandParams, StepResult } from './types';

const MIN_SEATS = 2;
const MAX_SEATS = 9;

function fail(message: string): never {
  throw new EngineError('invalid_params', message);
}

function isSeatNo(value: unknown): value is SeatNo {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function readSeats(inputs: unknown): SeatInput[] {
  if (!Array.isArray(inputs)) fail('seats must be an array');
  const dealtIn = (inputs as SeatInput[]).filter((input) => input.sittingIn !== false);
  if (dealtIn.length < MIN_SEATS || dealtIn.length > MAX_SEATS) {
    fail(`a hand needs ${MIN_SEATS} to ${MAX_SEATS} seats dealt in, got ${dealtIn.length}`);
  }
  const seen = new Set<number>();
  for (const input of dealtIn) {
    if (!isSeatNo(input.seat)) fail('seat numbers must be whole numbers from 0 up');
    if (seen.has(input.seat)) fail(`seat ${input.seat} is listed twice`);
    seen.add(input.seat);
    assertPositiveCents(input.stack, `seat ${input.seat} stack`);
    const preference = input.runItTwice ?? 'ask';
    if (preference !== 'ask' && preference !== 'always' && preference !== 'never') {
      fail(`seat ${input.seat} has an unknown run-it-twice preference`);
    }
  }
  const total = dealtIn.reduce((sum, input) => sum + input.stack, 0);
  if (!Number.isSafeInteger(total)) fail('the stacks add up to more than a safe integer can hold');
  return [...dealtIn].sort((a, b) => a.seat - b.seat);
}

function blindSeats(
  params: StartHandParams,
  seatNos: SeatNo[],
): { smallBlindSeat: SeatNo | null; bigBlindSeat: SeatNo } {
  const givenSb = params.smallBlindSeat !== undefined;
  const givenBb = params.bigBlindSeat !== undefined;
  if (givenSb !== givenBb) fail('give both smallBlindSeat and bigBlindSeat, or neither');

  if (params.bigBlindSeat === undefined) {
    const order = clockwiseAfter(seatNos, params.button);
    if (seatNos.length === 2) {
      // Heads-up: the button posts the small blind (5.4 rule 7).
      const sb = seatNos.includes(params.button) ? params.button : (order[0] as SeatNo);
      const bb = seatNos.find((seat) => seat !== sb) as SeatNo;
      return { smallBlindSeat: sb, bigBlindSeat: bb };
    }
    return { smallBlindSeat: order[0] as SeatNo, bigBlindSeat: order[1] as SeatNo };
  }

  const bb = params.bigBlindSeat;
  if (!isSeatNo(bb) || !seatNos.includes(bb)) fail('bigBlindSeat must be a seat that is dealt in');
  const sb = params.smallBlindSeat ?? null;
  if (sb !== null && !isSeatNo(sb)) fail('smallBlindSeat must be a seat number or null');
  if (sb === bb) fail('the small blind and the big blind cannot be the same seat');
  // A small blind position nobody is dealt in at is a dead small blind.
  return { smallBlindSeat: sb !== null && seatNos.includes(sb) ? sb : null, bigBlindSeat: bb };
}

const DEAD_KINDS: readonly PostKind[] = ['dead_sb', 'bb_ante'];
const BET_KINDS: readonly PostKind[] = ['sb', 'bb', 'live_bb', 'straddle'];

/** Takes a forced payment. A seat that cannot cover it puts in what it has and is all-in (5.4). */
function post(draft: HandState, seat: SeatState, wanted: Cents, kind: PostKind): void {
  const amount = Math.min(wanted, seat.stack);
  if (amount <= 0) return;
  seat.stack -= amount;
  const live = BET_KINDS.includes(kind);
  if (DEAD_KINDS.includes(kind)) {
    seat.dead += amount;
  } else {
    seat.contributed += amount;
    if (live) seat.streetBet += amount;
  }
  emit(draft, { type: 'posted', seat: seat.seat, kind, amount, live, allIn: seat.stack === 0 });
}

function postBlinds(draft: HandState, inputs: SeatInput[], order: SeatNo[]): void {
  const { rules } = draft;
  const bbSeatNo = draft.bigBlindSeat as SeatNo;

  if (rules.ante.type === 'per_player') {
    for (const seatNo of order) post(draft, findSeat(draft, seatNo), rules.ante.cents, 'ante');
  }
  if (draft.smallBlindSeat !== null) post(draft, findSeat(draft, draft.smallBlindSeat), rules.smallBlind, 'sb');
  post(draft, findSeat(draft, bbSeatNo), rules.bigBlind, 'bb');
  if (rules.ante.type === 'big_blind') post(draft, findSeat(draft, bbSeatNo), rules.ante.cents, 'bb_ante');

  // Returning and new players post what they owe: the live big blind first, then the dead small blind (5.7).
  for (const seatNo of order) {
    if (seatNo === bbSeatNo) continue;
    const input = inputs.find((candidate) => candidate.seat === seatNo);
    const seat = findSeat(draft, seatNo);
    if (input?.postLiveBigBlind === true) post(draft, seat, rules.bigBlind - seat.streetBet, 'live_bb');
    if (input?.postDeadSmallBlind === true) post(draft, seat, rules.smallBlind, 'dead_sb');
  }

  // Straddle (5.4): only the seat to the left of the big blind, only with three or more dealt in,
  // only if armed before the hand (or mandatory), and only if the seat can cover it in full.
  let bet = rules.bigBlind;
  if (rules.straddle.mode === 'utg_optional' && order.length >= 3) {
    const seatNo = clockwiseAfter(order, bbSeatNo)[0] as SeatNo;
    const seat = findSeat(draft, seatNo);
    const armed = rules.straddle.mandatory || inputs.find((candidate) => candidate.seat === seatNo)?.wantsStraddle === true;
    const canCover = seat.streetBet + seat.stack >= rules.straddle.amountCents;
    if (armed && canCover && seatNo !== draft.smallBlindSeat) {
      post(draft, seat, rules.straddle.amountCents - seat.streetBet, 'straddle');
      draft.straddleSeat = seatNo;
      bet = rules.straddle.amountCents;
    }
  }
  // The blind (or the live straddle) is the opening bet: the minimum raise is to twice it (5.1 rules 2 and 7).
  draft.currentBet = bet;
  draft.lastFullRaise = bet;
}

/**
 * Starts a hand: validates everything, takes the posts, deals the hole cards
 * and stops at the first decision (or runs to the end if no decision is
 * possible). Deterministic: the same params always give the same state.
 */
export function startHand(params: StartHandParams): StepResult {
  if (typeof params !== 'object' || params === null) fail('params are required');
  if (typeof params.handId !== 'string' || params.handId.length === 0) fail('handId must be a non-empty string');
  const isBombPot = params.bombPot === true;
  const rules = resolveConfig(params.config, isBombPot);
  assertValidDeck(params.deck);
  if (!isSeatNo(params.button)) fail('button must be a seat number');
  const inputs = readSeats(params.seats);
  const seatNos = inputs.map((input) => input.seat);
  const blinds = isBombPot ? { smallBlindSeat: null, bigBlindSeat: null } : blindSeats(params, seatNos);

  const draft: HandState = {
    version: 1,
    handId: params.handId,
    rules,
    isBombPot,
    seq: 0,
    phase: 'preflop',
    street: 'preflop',
    button: params.button,
    smallBlindSeat: blinds.smallBlindSeat,
    bigBlindSeat: blinds.bigBlindSeat,
    straddleSeat: null,
    seats: inputs.map((input) => ({
      seat: input.seat,
      startingStack: input.stack,
      stack: input.stack,
      holeCards: [],
      streetBet: 0,
      contributed: 0,
      dead: 0,
      returned: 0,
      won: 0,
      folded: false,
      actedAtBet: null,
      shown: false,
      mucked: false,
      runItTwice: input.runItTwice ?? 'ask',
      autoMuck: input.autoMuck !== false,
    })),
    deck: [...params.deck],
    deckPos: 0,
    boards: isBombPot && rules.bombPot.boards === 2 ? [[], []] : [[]],
    runs: 1,
    toAct: null,
    currentBet: 0,
    lastFullRaise: rules.bigBlind,
    lastAggressor: null,
    handsRevealed: false,
    rit: null,
    events: [],
    result: null,
  };

  emit(draft, {
    type: 'hand_started',
    handId: draft.handId,
    game: rules.game,
    isBombPot,
    boardCount: draft.boards.length === 2 ? 2 : 1,
    button: draft.button,
    smallBlindSeat: draft.smallBlindSeat,
    bigBlindSeat: draft.bigBlindSeat,
    seats: draft.seats.map((seat) => ({ seat: seat.seat, stack: seat.stack })),
  });

  // Posting and dealing both go clockwise starting with the first seat left of the button.
  const order = clockwiseAfter(seatNos, draft.button);
  if (isBombPot) {
    // Everyone posts the same ante and there are no blinds (5.5 rule 2).
    for (const seatNo of order) post(draft, findSeat(draft, seatNo), rules.bombPot.anteCents, 'bomb_ante');
  } else {
    postBlinds(draft, inputs, order);
  }

  const holeCount = rules.game === 'PLO4' ? 4 : 2;
  for (let round = 0; round < holeCount; round++) {
    for (const seatNo of order) {
      const card = draft.deck[draft.deckPos];
      if (card === undefined) throw new EngineError('invariant', 'the deck ran out');
      draft.deckPos += 1;
      findSeat(draft, seatNo).holeCards.push(card);
    }
  }
  for (const seatNo of order) {
    const seat = findSeat(draft, seatNo);
    emit(draft, { type: 'hole_cards', seat: seatNo, count: seat.holeCards.length, cards: [...seat.holeCards] });
  }

  openHand(draft);
  return { state: draft, events: [...draft.events] };
}
