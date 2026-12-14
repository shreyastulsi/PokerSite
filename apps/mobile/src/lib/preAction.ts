import type { LegalActions, PlayerAction, TableView } from '@poker/protocol';

/**
 * Choosing a move before the turn arrives.
 *
 * The buttons and the bet slider stay on screen for the whole hand. Out of turn a tap does not
 * send anything: it is kept here and sent the moment the turn arrives, and only if the question
 * is still the one that was answered. A call is for one amount and a raise answers one bet; if
 * anybody bets or raises in between, the move is dropped and the player decides again. The server
 * still judges every move that is sent.
 */
export interface Queued {
  /** 'fold' means check when checking is free, and fold otherwise: nobody folds for nothing. */
  kind: 'fold' | 'check' | 'call' | 'raise';
  handId: string;
  street: string;
  /** The bet that was being answered when the move was chosen. */
  currentBet: number;
  /** For a call, the chips it costs. For a raise, the total the bet becomes ("raise to"). */
  amount: number;
}

/**
 * What the viewer would be offered if the turn reached them now: the real offer on their turn,
 * and a close estimate before it. Null when no decision can come: not in the hand, folded, all
 * in, the hand is over, or the betting is finished.
 *
 * The estimate only draws the buttons and the slider. Its raise bounds can be a little off (the
 * view does not carry the size of the last raise), which is why a kept move is checked against
 * the real offer before it is sent.
 */
export function offerAhead(view: TableView | null | undefined): LegalActions | null {
  const hand = view?.hand;
  const me = view?.me;
  if (!view || !hand || !me || hand.winners || hand.runItTwice) return null;
  if (me.legal) return me.legal;
  if (hand.actingSeat == null) return null;
  const mine = hand.seats.find((seat) => seat.seat === me.seat);
  const stack = view.seats.find((seat) => seat.seat === me.seat)?.stack ?? 0;
  if (!mine || !mine.inHand || mine.folded || mine.allIn || stack <= 0) return null;

  const toCall = Math.max(0, hand.currentBet - mine.bet);
  const callAmount = Math.min(stack, toCall);
  const everything = mine.bet + stack;
  // The smallest raise adds at least the last raise, which is the gap between the two highest bets.
  const below = Math.max(0, ...hand.seats.map((seat) => seat.bet).filter((bet) => bet < hand.currentBet));
  const step = Math.max(view.config.bigBlind, hand.currentBet - below);
  const potAfterCall = hand.totalPot + callAmount;
  const canRaise = stack > toCall;
  const maxRaiseTo = hand.game === 'PLO4' ? Math.min(everything, hand.currentBet + potAfterCall) : everything;
  const minRaiseTo = Math.min(maxRaiseTo, hand.currentBet + step);
  return {
    canFold: true, canCheck: toCall === 0, callAmount, canCall: toCall > 0, canRaise,
    minRaiseTo: canRaise ? minRaiseTo : 0, maxRaiseTo: canRaise ? maxRaiseTo : 0,
    isBet: hand.currentBet === 0, potAfterCall,
  };
}

/** The move a tap on a button keeps, for the question the view is asking now. */
export function queue(view: TableView, kind: Queued['kind'], amount = 0): Queued | null {
  if (!view.hand) return null;
  return { kind, handId: view.hand.handId, street: view.hand.street, currentBet: view.hand.currentBet, amount };
}

/**
 * True while a kept move still answers the question in front of the player. A fold stands for the
 * rest of the betting round. A check, a call and a raise stand only until somebody changes the bet.
 */
export function stillStands(queued: Queued, view: TableView | null | undefined): boolean {
  const hand = view?.hand;
  if (!view || !hand || hand.handId !== queued.handId || hand.street !== queued.street) return false;
  if (!offerAhead(view)) return false;
  return queued.kind === 'fold' || hand.currentBet === queued.currentBet;
}

/**
 * The move to send now that the turn has arrived, or null when the kept move no longer fits and
 * the player should decide for themselves. Never sends an amount other than the one chosen.
 */
export function resolve(queued: Queued, view: TableView | null | undefined): PlayerAction | null {
  const legal = view?.me?.legal;
  if (!view || !legal || !stillStands(queued, view)) return null;
  switch (queued.kind) {
    case 'fold': return legal.canCheck ? { type: 'check' } : legal.canFold ? { type: 'fold' } : null;
    case 'check': return legal.canCheck ? { type: 'check' } : null;
    case 'call': return legal.canCall && legal.callAmount === queued.amount ? { type: 'call' } : null;
    case 'raise':
      return legal.canRaise && queued.amount >= legal.minRaiseTo && queued.amount <= legal.maxRaiseTo
        ? { type: legal.isBet ? 'bet' : 'raise', amount: queued.amount } : null;
  }
}

/** Offered when nothing can be done, so the dock keeps its shape: the same buttons, drawn dim. */
export const NO_OFFER: LegalActions = {
  canFold: true, canCheck: true, callAmount: 0, canCall: false, canRaise: true, minRaiseTo: 0, maxRaiseTo: 0, isBet: true, potAfterCall: 0,
};
