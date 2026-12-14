import type { Card, GameType, TableView } from '@poker/protocol';
import { cardNumber, scoreFive } from './handOdds';

/**
 * The showdown reveal: which five cards make each winning hand, so the table can pick them out.
 * Worked out on the phone from cards the server has already shown this viewer. It decides
 * nothing: who won, and what their hand is called, is the server's record. This only says which
 * cards to light up.
 */

/**
 * The five cards a player's best hand is made of. Hold'em: any five of the seven. Omaha: exactly
 * two from the hand and three from the board. When two choices are equally strong, the one that
 * uses more of the player's own cards is given. Null when there are not enough cards.
 */
export function bestFive(game: GameType, hole: readonly Card[], board: readonly Card[]): Card[] | null {
  const mine = hole.map(cardNumber);
  const shared = board.map(cardNumber);
  if ([...mine, ...shared].some((c) => c < 0)) return null;
  let best = -1;
  let bestOwn = -1;
  let picked: Card[] | null = null;
  const consider = (cards: Card[], numbers: number[], own: number) => {
    const score = scoreFive(numbers[0]!, numbers[1]!, numbers[2]!, numbers[3]!, numbers[4]!);
    if (score > best || (score === best && own > bestOwn)) { best = score; bestOwn = own; picked = cards; }
  };
  if (game === 'PLO4') {
    if (mine.length < 2 || shared.length < 3) return null;
    for (let i = 0; i < hole.length - 1; i += 1) for (let j = i + 1; j < hole.length; j += 1) {
      for (let x = 0; x < board.length - 2; x += 1) for (let y = x + 1; y < board.length - 1; y += 1) for (let z = y + 1; z < board.length; z += 1) {
        consider([hole[i]!, hole[j]!, board[x]!, board[y]!, board[z]!], [mine[i]!, mine[j]!, shared[x]!, shared[y]!, shared[z]!], 2);
      }
    }
    return picked;
  }
  const all = [...hole, ...board];
  const numbers = [...mine, ...shared];
  const n = all.length;
  if (n < 5) return null;
  for (let i = 0; i < n - 4; i += 1) for (let j = i + 1; j < n - 3; j += 1) for (let k = j + 1; k < n - 2; k += 1) {
    for (let l = k + 1; l < n - 1; l += 1) for (let m = l + 1; m < n; m += 1) {
      const own = [i, j, k, l, m].filter((index) => index < hole.length).length;
      consider([all[i]!, all[j]!, all[k]!, all[l]!, all[m]!], [numbers[i]!, numbers[j]!, numbers[k]!, numbers[l]!, numbers[m]!], own);
    }
  }
  return picked;
}

export interface Reveal {
  /** Seats that won at showdown with their cards on the table. */
  winners: number[];
  /** For each board (one, or two when it was run twice), the board cards that play in a winning hand there. */
  board: Card[][];
  /** For each winning seat, the cards from their own hand that play. */
  hole: Record<number, Card[]>;
}

/**
 * What to reveal when a hand ends at showdown, or null when there is nothing to: the hand is not
 * over, it was won without a showdown (everyone else folded), or the winner's cards are not shown.
 */
export function revealOf(view: TableView | null | undefined): Reveal | null {
  const hand = view?.hand;
  if (!view || !hand?.winners || hand.winners.length === 0) return null;
  if (hand.seats.filter((seat) => seat.inHand && !seat.folded).length < 2) return null;
  const board: Card[][] = hand.boards.map(() => []);
  const hole: Record<number, Card[]> = {};
  for (const winner of hand.winners) {
    const cards = hand.seats.find((seat) => seat.seat === winner.seat)?.cards;
    const shared = hand.boards[winner.board];
    if (!cards || !shared) continue;
    const five = bestFive(hand.game, cards, shared);
    if (!five) continue;
    const own = (hole[winner.seat] ??= []);
    for (const card of five) {
      if (cards.includes(card)) { if (!own.includes(card)) own.push(card); } else if (!board[winner.board]!.includes(card)) board[winner.board]!.push(card);
    }
  }
  const winners = Object.keys(hole).map(Number);
  return winners.length > 0 ? { winners, board, hole } : null;
}

/**
 * The reveal in steps, in milliseconds from the moment the result arrives, at full speed:
 * the table goes dark; the winner's cards light up and stand out; the five that play are picked
 * out; the win is celebrated and the pot paid; the lights come back up.
 */
export const REVEAL_AT = { dark: 0, winner: 380, five: 1050, win: 1750, lift: 3100 } as const;
export type RevealStep = 0 | 1 | 2 | 3 | 4 | 5;

/** Which step the reveal has reached this long after it began. `factor` is the table's motion speed; with motion off it is over at once. */
export function revealStep(elapsedMs: number, factor: number): RevealStep {
  if (factor === 0) return 5;
  const t = elapsedMs / factor;
  return t >= REVEAL_AT.lift ? 5 : t >= REVEAL_AT.win ? 4 : t >= REVEAL_AT.five ? 3 : t >= REVEAL_AT.winner ? 2 : 1;
}
