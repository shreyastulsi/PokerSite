import { describe, expect, it } from 'vitest';
import type { HandSeatView, HandView, LegalActions, SeatView, TableView } from '@poker/protocol';
import { offerAhead, queue, resolve, stillStands, type Queued } from '../src/lib/preAction';

const user = (name: string) => ({ id: name, username: name, displayName: name, avatar: 0, look: '', verified: false });
const seat = (index: number, stack = 1000): SeatView =>
  ({ seat: index, status: 'seated', user: user(`p${index}`), stack, disconnected: false, waiting: false });
const inHand = (index: number, over: Partial<HandSeatView> = {}): HandSeatView =>
  ({ seat: index, inHand: true, folded: false, allIn: false, bet: 0, committed: 0, cards: null, hiddenCards: 2, lastAction: null, handDescription: null, ...over });

/** I am seat 0 of three, with blinds of 10 and 20. */
function view(over: { hand?: Partial<HandView>; legal?: LegalActions | null; stack?: number; me?: boolean } = {}): TableView {
  const hand: HandView = {
    handId: 'h1', handNumber: 1, game: 'NLH', street: 'flop', boards: [['2c', '7d', 'Jh']], pots: [], totalPot: 100, currentBet: 0, buttonSeat: 0, actingSeat: 1,
    actionDeadline: 20_000, usingTimeBank: false, isBombPot: false, runItTwice: null, winners: null, deckCommitment: 'x',
    seats: [inHand(0), inHand(1), inHand(2)], ...over.hand,
  };
  return {
    id: 't', groupId: 'g', status: 'open', seats: [seat(0, over.stack ?? 1000), seat(1), seat(2)], hand, handsPlayed: 1, serverTime: 0, version: 1,
    config: { bigBlind: 20, smallBlind: 10 } as TableView['config'],
    me: over.me === false ? null : { seat: 0, holeCards: ['Ks', 'Kd'], legal: over.legal ?? null, handStrength: null, timeBankMs: 0, sittingOutNextHand: false, straddleNextHand: false },
  };
}
const legal = (over: Partial<LegalActions> = {}): LegalActions =>
  ({ canFold: true, canCheck: false, canCall: true, callAmount: 60, canRaise: true, minRaiseTo: 120, maxRaiseTo: 1000, isBet: false, potAfterCall: 220, ...over });
/** Seat 1 has bet 60 into 100. */
const facingBet = { currentBet: 60, totalPot: 160, actingSeat: 2, seats: [inHand(0), inHand(1, { bet: 60 }), inHand(2)] };

describe('what I would be offered if the turn reached me now', () => {
  it('is the real offer on my turn', () => {
    const offer = legal();
    expect(offerAhead(view({ legal: offer, hand: { ...facingBet, actingSeat: 0 } }))).toBe(offer);
  });

  it('offers a check and a bet when nobody has bet', () => {
    expect(offerAhead(view())).toEqual({
      canFold: true, canCheck: true, callAmount: 0, canCall: false, canRaise: true, minRaiseTo: 20, maxRaiseTo: 1000, isBet: true, potAfterCall: 100,
    });
  });

  it('offers a call and a raise of at least the bet again when somebody has bet', () => {
    expect(offerAhead(view({ hand: facingBet }))).toEqual({
      canFold: true, canCheck: false, callAmount: 60, canCall: true, canRaise: true, minRaiseTo: 120, maxRaiseTo: 1000, isBet: false, potAfterCall: 220,
    });
  });

  it('sizes the smallest re-raise by the last raise', () => {
    // Bet 60, raised to 200: the raise was 140, so the next one is to at least 340.
    const offer = offerAhead(view({ hand: { currentBet: 200, totalPot: 360, actingSeat: 2, seats: [inHand(0), inHand(1, { bet: 60 }), inHand(2, { bet: 200 })] } }));
    expect(offer?.minRaiseTo).toBe(340);
  });

  it('gives the big blind its option before the flop', () => {
    const offer = offerAhead(view({ hand: { street: 'preflop', currentBet: 20, totalPot: 50, seats: [inHand(0, { bet: 20 }), inHand(1), inHand(2, { bet: 10 })] } }));
    expect(offer).toMatchObject({ canCheck: true, canCall: false, callAmount: 0, minRaiseTo: 40, isBet: false });
  });

  it('counts chips already in on this round towards the call and the most I can raise to', () => {
    const offer = offerAhead(view({ stack: 500, hand: { currentBet: 200, totalPot: 400, seats: [inHand(0, { bet: 60 }), inHand(1, { bet: 200 }), inHand(2)] } }));
    expect(offer).toMatchObject({ callAmount: 140, maxRaiseTo: 560 });
  });

  it('offers only a call when the bet covers my stack', () => {
    const offer = offerAhead(view({ stack: 40, hand: facingBet }));
    expect(offer).toMatchObject({ canCall: true, callAmount: 40, canRaise: false, minRaiseTo: 0, maxRaiseTo: 0 });
  });

  it('caps a raise at the pot in Omaha', () => {
    const offer = offerAhead(view({ hand: { ...facingBet, game: 'PLO4' } }));
    // Call 60, then raise by the pot after calling (220): to 280.
    expect(offer?.maxRaiseTo).toBe(280);
  });

  it('is nothing when no decision can come', () => {
    expect(offerAhead(null)).toBeNull();
    expect(offerAhead(view({ me: false }))).toBeNull();
    expect(offerAhead(view({ hand: { winners: [] } }))).toBeNull();
    expect(offerAhead(view({ hand: { actingSeat: null } }))).toBeNull();
    expect(offerAhead(view({ hand: { seats: [inHand(0, { folded: true }), inHand(1), inHand(2)] } }))).toBeNull();
    expect(offerAhead(view({ hand: { seats: [inHand(0, { allIn: true }), inHand(1), inHand(2)] } }))).toBeNull();
    expect(offerAhead(view({ hand: { seats: [inHand(0, { inHand: false }), inHand(1), inHand(2)] } }))).toBeNull();
    expect(offerAhead(view({ hand: { actingSeat: null, runItTwice: { seats: [0, 1], votes: { 0: null, 1: null }, deadline: 9000 } } }))).toBeNull();
  });
});

describe('a move chosen before my turn', () => {
  const waiting = view({ hand: facingBet });
  const myTurn = (over: Partial<LegalActions> = {}, hand: Partial<HandView> = {}): TableView => view({ legal: legal(over), hand: { ...facingBet, actingSeat: 0, ...hand } });
  const kept = (kind: Queued['kind'], amount = 0, from: TableView = waiting): Queued => queue(from, kind, amount)!;

  it('remembers the hand, the round and the bet it answers', () => {
    expect(kept('call', 60)).toEqual({ kind: 'call', handId: 'h1', street: 'flop', currentBet: 60, amount: 60 });
  });

  it('is sent as chosen when the turn arrives and nothing has changed', () => {
    expect(resolve(kept('call', 60), myTurn())).toEqual({ type: 'call' });
    expect(resolve(kept('raise', 300), myTurn())).toEqual({ type: 'raise', amount: 300 });
    expect(resolve(kept('fold'), myTurn())).toEqual({ type: 'fold' });
  });

  it('is sent as a bet when nobody has bet', () => {
    const open = view();
    const turn = view({ legal: legal({ canCheck: true, canCall: false, callAmount: 0, isBet: true, minRaiseTo: 20, potAfterCall: 100 }), hand: { actingSeat: 0 } });
    expect(resolve(kept('raise', 75, open), turn)).toEqual({ type: 'bet', amount: 75 });
    expect(resolve(kept('check', 0, open), turn)).toEqual({ type: 'check' });
  });

  it('is not sent before the turn arrives', () => {
    expect(resolve(kept('call', 60), waiting)).toBeNull();
    expect(resolve(kept('fold'), waiting)).toBeNull();
  });

  it('checks instead of folding when checking is free', () => {
    const open = view();
    const turn = view({ legal: legal({ canCheck: true, canCall: false, callAmount: 0, isBet: true }), hand: { actingSeat: 0 } });
    expect(resolve(kept('fold', 0, open), turn)).toEqual({ type: 'check' });
  });

  it('drops a call, a raise and a check when somebody raises in between', () => {
    const raised = { currentBet: 200, totalPot: 360, seats: [inHand(0), inHand(1, { bet: 60 }), inHand(2, { bet: 200 })] };
    const turn = myTurn({ callAmount: 200, minRaiseTo: 340 }, raised);
    expect(resolve(kept('call', 60), turn)).toBeNull();
    expect(resolve(kept('raise', 300), turn)).toBeNull();
    expect(resolve(kept('raise', 500), turn)).toBeNull();
    expect(stillStands(kept('call', 60), view({ hand: { ...raised, actingSeat: 1 } }))).toBe(false);

    const open = view();
    const bet = view({ legal: legal(), hand: { ...facingBet, actingSeat: 0 } });
    expect(resolve(kept('check', 0, open), bet)).toBeNull();
  });

  it('still folds when somebody raises in between', () => {
    const raised = { currentBet: 200, totalPot: 360, seats: [inHand(0), inHand(1, { bet: 60 }), inHand(2, { bet: 200 })] };
    expect(resolve(kept('fold'), myTurn({ callAmount: 200, minRaiseTo: 340 }, raised))).toEqual({ type: 'fold' });
  });

  it('never calls for a different amount than the one chosen', () => {
    expect(resolve(kept('call', 60), myTurn({ callAmount: 40 }))).toBeNull();
  });

  it('never raises to an amount the server does not offer, and never to a different one', () => {
    expect(resolve(kept('raise', 100), myTurn({ minRaiseTo: 120 }))).toBeNull();
    expect(resolve(kept('raise', 1200), myTurn({ maxRaiseTo: 1000 }))).toBeNull();
    expect(resolve(kept('raise', 300), myTurn({ canRaise: false }))).toBeNull();
    expect(resolve(kept('raise', 1000), myTurn())).toEqual({ type: 'raise', amount: 1000 });
  });

  it('does not carry over to the next round or the next hand', () => {
    expect(resolve(kept('call', 60), myTurn({}, { street: 'turn' }))).toBeNull();
    expect(resolve(kept('fold'), myTurn({}, { street: 'turn' }))).toBeNull();
    expect(resolve(kept('call', 60), myTurn({}, { handId: 'h2' }))).toBeNull();
    expect(stillStands(kept('fold'), view({ hand: { ...facingBet, handId: 'h2' } }))).toBe(false);
  });

  it('is dropped once no decision can come', () => {
    expect(stillStands(kept('call', 60), waiting)).toBe(true);
    expect(stillStands(kept('call', 60), view({ hand: { ...facingBet, winners: [] } }))).toBe(false);
    expect(stillStands(kept('call', 60), view({ hand: { ...facingBet, seats: [inHand(0, { folded: true }), inHand(1, { bet: 60 }), inHand(2)] } }))).toBe(false);
    expect(stillStands(kept('call', 60), null)).toBe(false);
  });
});
