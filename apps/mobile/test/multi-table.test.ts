import { describe, expect, it } from 'vitest';
import type { HandSeatView, HandView, LegalActions, SeatView, TableView } from '@poker/protocol';
import { fitFelt, needsMe, seatState, secondsLeft, tabIds, tableToJumpTo, turnKey } from '../src/lib/multiTable';

const user = (name: string) => ({ id: name, username: name, displayName: name, avatar: 0, look: '', verified: false });
const seat = (index: number, name: string, over: Partial<SeatView> = {}): SeatView =>
  ({ seat: index, status: 'seated', user: user(name), stack: 1000, disconnected: false, waiting: false, waitingForBigBlind: false, ...over });
const inHand = (index: number, over: Partial<HandSeatView> = {}): HandSeatView =>
  ({ seat: index, inHand: true, folded: false, allIn: false, bet: 0, committed: 0, cards: null, hiddenCards: 2, lastAction: null, handDescription: null, ...over });
const LEGAL = { canFold: true, canCheck: false, canCall: true, callAmount: 20, canRaise: true, minRaiseTo: 40, maxRaiseTo: 980, isBet: false, potAfterCall: 75 } as LegalActions;

function view(id: string, over: { hand?: Partial<HandView> | null; legal?: boolean; me?: boolean; cards?: boolean; mySeat?: Partial<SeatView> } = {}): TableView {
  const hand: HandView | null = over.hand === null ? null : {
    handId: 'h', handNumber: 1, game: 'NLH', street: 'flop', boards: [[]], pots: [], totalPot: 100, currentBet: 20, buttonSeat: 0, actingSeat: over.legal ? 0 : 1,
    actionDeadline: 20_000, usingTimeBank: false, isBombPot: false, runItTwice: null, winners: null, deckCommitment: 'x',
    seats: [inHand(0), inHand(1)], ...over.hand,
  };
  return {
    id, groupId: 'g', status: 'open', seats: [seat(0, 'me', over.mySeat), seat(1, 'bo')], hand, handsPlayed: 1, serverTime: 0, version: 1, config: {} as TableView['config'],
    me: over.me === false ? null : { seat: 0, holeCards: over.cards === false ? [] : ['Ks', 'Kd'], legal: over.legal ? LEGAL : null, handStrength: null, timeBankMs: 0, sittingOutNextHand: false, straddleNextHand: false },
  };
}

describe('playing more than one table', () => {
  it('names what I am doing at a table', () => {
    expect(seatState(view('a', { legal: true }))).toBe('turn');
    expect(seatState(view('a'))).toBe('hand');
    expect(seatState(view('a', { hand: { seats: [inHand(0, { folded: true }), inHand(1)] } }))).toBe('folded');
    expect(seatState(view('a', { hand: null }))).toBe('between');
    expect(seatState(view('a', { hand: { winners: [] } }))).toBe('between');
    // Just sat down while a hand was on: in the next hand. Back from sitting out with missed blinds: waiting for the big blind.
    expect(seatState(view('a', { hand: null, cards: false, mySeat: { waiting: true } }))).toBe('next');
    expect(seatState(view('a', { hand: null, cards: false, mySeat: { waiting: true, waitingForBigBlind: true } }))).toBe('waiting');
    expect(seatState(view('a', { hand: null, cards: false, mySeat: { status: 'sittingOut' } }))).toBe('sittingOut');
    expect(seatState(view('a', { me: false }))).toBe('watching');
    expect(seatState(view('a', { hand: { actingSeat: null, actionDeadline: null, runItTwice: { seats: [0, 1], votes: { 0: null, 1: null }, deadline: 9_000 } } }))).toBe('choose');
    expect(seatState(undefined)).toBe('between');
  });

  it('counts down my turn and nobody else\'s', () => {
    expect(secondsLeft(view('a', { legal: true }), 7_400)).toBe(13);
    expect(secondsLeft(view('a', { legal: true }), 25_000)).toBe(0);
    expect(secondsLeft(view('a'), 7_400)).toBeNull();
  });

  it('brings forward the table whose clock runs out first', () => {
    const views = {
      a: view('a'),
      b: view('b', { legal: true, hand: { actionDeadline: 30_000, actingSeat: 0 } }),
      c: view('c', { legal: true, hand: { actionDeadline: 12_000, actingSeat: 0 } }),
    };
    expect(tableToJumpTo('a', ['a', 'b', 'c'], views)).toBe('c');
    expect(tableToJumpTo('a', ['a', 'b'], views)).toBe('b');
  });

  it('never swaps out a table that is waiting on me', () => {
    const views = { a: view('a', { legal: true }), b: view('b', { legal: true, hand: { actionDeadline: 1_000, actingSeat: 0 } }) };
    expect(needsMe(views.a)).toBe(true);
    expect(tableToJumpTo('a', ['a', 'b'], views)).toBeNull();
    const choosing = { a: view('a', { hand: { actingSeat: null, runItTwice: { seats: [0], votes: { 0: null }, deadline: 9_000 } } }), b: views.b };
    expect(tableToJumpTo('a', ['a', 'b'], choosing)).toBeNull();
  });

  it('stays put when no other table needs me, and ignores tables I only watch', () => {
    expect(tableToJumpTo('a', ['a', 'b'], { a: view('a'), b: view('b') })).toBeNull();
    expect(tableToJumpTo('a', ['a'], { a: view('a'), b: view('b', { legal: true }) })).toBeNull();
    expect(tableToJumpTo('a', ['a', 'b'], { a: view('a') })).toBeNull();
  });

  it('does not pull me back to a decision I looked away from on purpose, but does for the next one there', () => {
    const a = view('a', { legal: true });
    const skip = turnKey(a);
    expect(skip).not.toBeNull();
    expect(turnKey(view('a'))).toBeNull();
    // I am now looking at b, having left a with my turn still open there.
    expect(tableToJumpTo('b', ['a', 'b'], { a, b: view('b') }, skip)).toBeNull();
    // Without the skip the same picture would pull me straight back.
    expect(tableToJumpTo('b', ['a', 'b'], { a, b: view('b') })).toBe('a');
    // Somebody raises at a: a new decision, so it comes forward again.
    const raised = view('a', { legal: true, hand: { currentBet: 60, actingSeat: 0 } });
    expect(turnKey(raised)).not.toBe(skip);
    expect(tableToJumpTo('b', ['a', 'b'], { a: raised, b: view('b') }, skip)).toBe('a');
    // The next street, and the next hand, are new decisions too.
    expect(turnKey(view('a', { legal: true, hand: { street: 'turn', actingSeat: 0 } }))).not.toBe(skip);
    expect(turnKey(view('a', { legal: true, hand: { handId: 'h2', actingSeat: 0 } }))).not.toBe(skip);
    // A skipped table does not hide another one that is waiting.
    const c = view('c', { legal: true });
    expect(tableToJumpTo('b', ['a', 'b', 'c'], { a, b: view('b'), c }, skip)).toBe('c');
  });

  it('lists my tables along the top, plus the one in front when I am only watching it', () => {
    expect(tabIds(['a', 'b'], 'a')).toEqual(['a', 'b']);
    expect(tabIds(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(tabIds([], 'c')).toEqual(['c']);
  });
});

describe('drawing the real table small', () => {
  it('lays the table out at a phone size and shrinks it to fit the box', () => {
    const fit = fitFelt(195, 250);
    expect(fit.width).toBe(390);
    expect(fit.height).toBe(500);
    expect(fit.scale).toBeCloseTo(0.5);
  });

  it('never lays it out squatter or taller than the game does, and still fits inside the box', () => {
    const wide = fitFelt(400, 200);
    expect(wide.height).toBe(470);
    expect(wide.height * wide.scale).toBeLessThanOrEqual(200);
    const tall = fitFelt(100, 600);
    expect(tall.height).toBe(600);
    expect(tall.width * tall.scale).toBeLessThanOrEqual(100);
  });

  it('draws nothing in a box that has no size yet', () => {
    expect(fitFelt(0, 0).scale).toBe(0);
  });
});
