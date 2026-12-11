import { legalActionsFor } from './betting';
import { EngineError } from './errors';
import { afterBettingAction, resolveRunItTwice } from './progress';
import { boardHands } from './showdown';
import { cloneState, emit, findSeat, isBettingPhase } from './state';
import type {
  Action,
  ActionReason,
  ActionSource,
  Awaiting,
  BetRange,
  BettingAction,
  BettingActionKind,
  Cents,
  HandState,
  SeatState,
  StepResult,
} from './types';

const ACTION_TYPES = ['fold', 'check', 'call', 'bet', 'raise', 'allIn', 'ritChoice', 'show'];

interface Origin {
  by: ActionSource;
  reason: ActionReason | null;
}

function readOrigin(action: Action): Origin {
  const by = action.by ?? 'player';
  if (by !== 'player' && by !== 'platform') throw new EngineError('invalid_action', 'by must be player or platform');
  const reason = action.reason ?? null;
  if (reason !== null && reason !== 'timeout' && reason !== 'disconnected') {
    throw new EngineError('invalid_action', 'reason must be timeout or disconnected');
  }
  return { by, reason };
}

function illegal(message: string): never {
  throw new EngineError('illegal_action', message);
}

function pay(seat: SeatState, amount: Cents): void {
  seat.stack -= amount;
  seat.streetBet += amount;
  seat.contributed += amount;
}

function checkAmount(amount: unknown, range: BetRange): Cents {
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) {
    throw new EngineError('invalid_amount', 'amount must be a whole number of cents');
  }
  if (amount < range.min || amount > range.max) {
    throw new EngineError('invalid_amount', `amount ${amount} is outside ${range.min}..${range.max}`);
  }
  return amount;
}

/** A bet or raise to `to` (the seat's total on this round). */
function wager(draft: HandState, seat: SeatState, to: Cents): void {
  const increase = to - draft.currentBet;
  pay(seat, to - seat.streetBet);
  // Only a full bet or raise resets the minimum raise; a short all-in leaves it alone (5.2 rule 2).
  if (increase >= draft.lastFullRaise) draft.lastFullRaise = increase;
  draft.currentBet = to;
  seat.actedAtBet = to;
  draft.lastAggressor = seat.seat;
}

function applyBetting(draft: HandState, action: BettingAction, origin: Origin): void {
  if (!isBettingPhase(draft)) throw new EngineError('wrong_phase', `no betting in phase ${draft.phase}`);
  const seat = findSeat(draft, action.seat);
  if (draft.toAct !== action.seat) throw new EngineError('not_your_turn', `it is not seat ${action.seat}'s turn`);
  const legal = legalActionsFor(draft, seat);
  const before = seat.stack;
  let kind: BettingActionKind;

  switch (action.type) {
    case 'fold':
      seat.folded = true;
      kind = 'fold';
      break;
    case 'check':
      if (!legal.check) illegal('cannot check: there is a bet to call');
      seat.actedAtBet = draft.currentBet;
      kind = 'check';
      break;
    case 'call':
      if (legal.call === null) illegal('nothing to call');
      pay(seat, legal.call);
      seat.actedAtBet = draft.currentBet;
      kind = 'call';
      break;
    case 'bet':
      if (legal.bet === null) illegal(legal.raise ? 'there is already a bet: raise instead' : 'cannot bet');
      wager(draft, seat, checkAmount(action.amount, legal.bet));
      kind = 'bet';
      break;
    case 'raise':
      if (legal.raise === null) illegal(legal.bet ? 'nobody has bet: bet instead' : 'cannot raise');
      wager(draft, seat, checkAmount(action.amount, legal.raise));
      kind = 'raise';
      break;
    case 'allIn':
      if (legal.allIn === null) illegal('cannot go all-in here');
      kind = legal.allIn.as;
      if (kind === 'call') {
        pay(seat, legal.allIn.amount);
        seat.actedAtBet = draft.currentBet;
      } else {
        wager(draft, seat, legal.allIn.to);
      }
      break;
    default:
      throw new EngineError('invalid_action', 'unknown betting action');
  }

  emit(draft, {
    type: 'action',
    seat: seat.seat,
    action: kind,
    amount: before - seat.stack,
    to: seat.streetBet,
    allIn: kind !== 'fold' && seat.stack === 0,
    by: origin.by,
    reason: origin.reason,
  });
  afterBettingAction(draft, seat.seat);
}

function applyRitChoice(draft: HandState, action: Extract<Action, { type: 'ritChoice' }>, origin: Origin): void {
  if (draft.phase !== 'rit_prompt' || draft.rit === null) {
    throw new EngineError('wrong_phase', 'there is no run-it-twice prompt open');
  }
  findSeat(draft, action.seat);
  if (typeof action.twice !== 'boolean') throw new EngineError('invalid_action', 'twice must be true or false');
  if (!draft.rit.asked.includes(action.seat)) illegal(`seat ${action.seat} was not asked`);
  if (draft.rit.answers.some((answer) => answer.seat === action.seat)) illegal(`seat ${action.seat} already answered`);
  draft.rit.answers.push({ seat: action.seat, twice: action.twice });
  emit(draft, { type: 'rit_choice', seat: action.seat, twice: action.twice, by: origin.by, reason: origin.reason });
  // Twice needs everyone; a single "once" settles it (5.6 rule 3).
  if (!action.twice) resolveRunItTwice(draft, 1);
  else if (draft.rit.answers.length === draft.rit.asked.length) resolveRunItTwice(draft, 2);
}

function applyShow(draft: HandState, action: Extract<Action, { type: 'show' }>): void {
  if (draft.phase !== 'complete' || draft.result === null) {
    throw new EngineError('wrong_phase', 'cards can be shown voluntarily only after the hand is complete');
  }
  const seat = findSeat(draft, action.seat);
  if (!draft.rules.voluntaryShow) illegal('voluntary showing is switched off at this table');
  if (seat.shown) illegal(`seat ${action.seat} has already shown`);
  seat.shown = true;
  const hands = boardHands(draft, seat);
  emit(draft, { type: 'show', seat: seat.seat, cards: [...seat.holeCards], reason: 'voluntary', hands });
  draft.result = {
    ...draft.result,
    shown: [...draft.result.shown, { seat: seat.seat, cards: [...seat.holeCards], hands }],
  };
}

/**
 * Applies one action and returns the new state with the events it produced.
 * Throws an `EngineError` if the action is not legal; the input state is never
 * changed, whether the action succeeds or fails.
 */
export function applyAction(state: HandState, action: Action): StepResult {
  if (typeof action !== 'object' || action === null || !ACTION_TYPES.includes(action.type)) {
    throw new EngineError('invalid_action', 'unknown action');
  }
  if (!Number.isInteger(action.seat)) throw new EngineError('invalid_action', 'action.seat must be a seat number');
  if (state.phase === 'voided') throw new EngineError('wrong_phase', 'the hand was voided');
  const origin = readOrigin(action);
  const draft = cloneState(state);
  const eventsBefore = draft.events.length;

  if (action.type === 'ritChoice') applyRitChoice(draft, action, origin);
  else if (action.type === 'show') applyShow(draft, action);
  else applyBetting(draft, action, origin);

  draft.seq += 1;
  return { state: draft, events: draft.events.slice(eventsBefore) };
}

/**
 * The action the server applies when a clock runs out (spec 5.10):
 * - betting: check if that is legal, otherwise fold;
 * - run-it-twice prompt: "once" for a seat that has not answered, which settles the prompt.
 * Returns null when the hand is not waiting for anyone.
 */
export function timeoutAction(state: HandState): Action | null {
  const waiting = awaiting(state);
  if (waiting === null) return null;
  if (waiting.type === 'rit') {
    const seat = waiting.seats[0];
    if (seat === undefined) return null;
    return { type: 'ritChoice', seat, twice: false, by: 'platform', reason: 'timeout' };
  }
  const legal = legalActionsFor(state, findSeat(state, waiting.seat));
  return { type: legal.check ? 'check' : 'fold', seat: waiting.seat, by: 'platform', reason: 'timeout' };
}

/** Who the hand is waiting for: one seat to act, the seats still to answer the prompt, or nobody. */
export function awaiting(state: HandState): Awaiting {
  if (isBettingPhase(state) && state.toAct !== null) return { type: 'action', seat: state.toAct };
  if (state.phase === 'rit_prompt' && state.rit !== null) {
    const answered = state.rit.answers.map((answer) => answer.seat);
    return { type: 'rit', seats: state.rit.asked.filter((seat) => !answered.includes(seat)) };
  }
  return null;
}

/**
 * Abandons a hand that cannot be finished (spec 4.3 `voided`). Every stack
 * goes back to what it was when the hand started.
 */
export function voidHand(state: HandState, reason: string): StepResult {
  if (state.phase === 'complete' || state.phase === 'voided') {
    throw new EngineError('wrong_phase', `a ${state.phase} hand cannot be voided`);
  }
  const draft = cloneState(state);
  const eventsBefore = draft.events.length;
  for (const seat of draft.seats) {
    seat.stack = seat.startingStack;
    seat.streetBet = 0;
    seat.contributed = 0;
    seat.dead = 0;
    seat.returned = 0;
    seat.won = 0;
  }
  draft.phase = 'voided';
  draft.toAct = null;
  draft.rit = null;
  emit(draft, {
    type: 'hand_voided',
    reason,
    stacks: draft.seats.map((seat) => ({ seat: seat.seat, stack: seat.stack })),
  });
  return { state: draft, events: draft.events.slice(eventsBefore) };
}
