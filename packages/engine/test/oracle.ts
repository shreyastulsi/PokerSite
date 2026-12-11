import type { HandState } from '../src/index';
import { compareKeys, referenceBest, referenceOmaha } from './reference-evaluator';
import type { ReferenceValue } from './reference-evaluator';

/**
 * An independent settlement of a finished hand, worked out from the event log
 * alone (the hand history) with its own pot algorithm, its own odd-cent rule
 * and the reference evaluator. It shares no code with the engine's payout
 * path. The randomised tests compare it with what the engine actually paid.
 */
export interface OracleSettlement {
  /** Final stack per seat. */
  finalStacks: Map<number, number>;
  /** Chips won from pots per seat. */
  won: Map<number, number>;
}

export function settleFromHistory(state: HandState): OracleSettlement {
  const starting = new Map<number, number>();
  const live = new Map<number, number>(); // live chips in the middle per seat
  const returned = new Map<number, number>();
  const holes = new Map<number, string[]>();
  const folded = new Set<number>();
  const boards = new Map<number, string[]>();
  let dead = 0;
  let deadBySeat = new Map<number, number>();
  let game = 'NLH';
  let button = 0;

  for (const event of state.events) {
    switch (event.type) {
      case 'hand_started':
        game = event.game;
        button = event.button;
        for (const seat of event.seats) {
          starting.set(seat.seat, seat.stack);
          live.set(seat.seat, 0);
        }
        break;
      case 'posted':
        if (event.kind === 'dead_sb' || event.kind === 'bb_ante') {
          dead += event.amount;
          deadBySeat = deadBySeat.set(event.seat, (deadBySeat.get(event.seat) ?? 0) + event.amount);
        } else {
          live.set(event.seat, (live.get(event.seat) ?? 0) + event.amount);
        }
        break;
      case 'hole_cards':
        if (event.cards === null) throw new Error('oracle needs the private log');
        holes.set(event.seat, event.cards);
        break;
      case 'action':
        if (event.action === 'fold') folded.add(event.seat);
        live.set(event.seat, (live.get(event.seat) ?? 0) + event.amount);
        break;
      case 'uncalled_returned':
        live.set(event.seat, (live.get(event.seat) ?? 0) - event.amount);
        returned.set(event.seat, (returned.get(event.seat) ?? 0) + event.amount);
        break;
      case 'street':
        boards.set(event.board, event.boardCards);
        break;
      default:
        break;
    }
  }

  const seats = [...starting.keys()];
  const inHand = seats.filter((seat) => !folded.has(seat));
  const won = new Map<number, number>(seats.map((seat) => [seat, 0]));
  const give = (seat: number, amount: number): void => {
    won.set(seat, (won.get(seat) ?? 0) + amount);
  };
  const middle = [...live.values()].reduce((sum, amount) => sum + amount, 0) + dead;

  if (inHand.length === 1) {
    give(inHand[0] as number, middle);
  } else {
    // Peel pots off the bottom: repeatedly take the smallest remaining live stake from everyone.
    const remaining = new Map(live);
    const pots: { amount: number; eligible: number[] }[] = [];
    for (;;) {
      const stakes = inHand.map((seat) => remaining.get(seat) ?? 0).filter((amount) => amount > 0);
      if (stakes.length === 0) break;
      const slice = Math.min(...stakes);
      const eligible = inHand.filter((seat) => (remaining.get(seat) ?? 0) > 0);
      let amount = 0;
      for (const seat of seats) {
        const take = Math.min(remaining.get(seat) ?? 0, slice);
        amount += take;
        remaining.set(seat, (remaining.get(seat) ?? 0) - take);
      }
      pots.push({ amount, eligible });
    }
    const leftover = [...remaining.values()].reduce((sum, amount) => sum + amount, 0);
    const first = pots[0];
    const last = pots[pots.length - 1];
    if (!first || !last) throw new Error('oracle: a showdown with no pot');
    last.amount += leftover;
    first.amount += dead;

    const boardList = [...boards.entries()].sort((a, b) => a[0] - b[0]).map((entry) => entry[1]);
    const strength = (seat: number, board: string[]): ReferenceValue => {
      const hole = holes.get(seat) ?? [];
      return game === 'PLO4' ? referenceOmaha(hole, board) : referenceBest([...hole, ...board]);
    };
    // Clockwise from the left of the button.
    const position = (seat: number): number => (((seat - button - 1) % 1000) + 1000) % 1000;

    for (const pot of pots) {
      if (pot.eligible.length === 1) {
        give(pot.eligible[0] as number, pot.amount);
        continue;
      }
      const shares = boardList.length === 2 ? [pot.amount - Math.floor(pot.amount / 2), Math.floor(pot.amount / 2)] : [pot.amount];
      shares.forEach((share, boardIndex) => {
        const board = boardList[boardIndex] as string[];
        let best: ReferenceValue | null = null;
        let winners: number[] = [];
        for (const seat of pot.eligible) {
          const value = strength(seat, board);
          const versus = best === null ? 1 : compareKeys(value.key, best.key);
          if (versus > 0) {
            best = value;
            winners = [seat];
          } else if (versus === 0) {
            winners.push(seat);
          }
        }
        winners.sort((a, b) => position(a) - position(b));
        const each = Math.floor(share / winners.length);
        let odd = share - each * winners.length;
        for (const seat of winners) {
          give(seat, each + (odd > 0 ? 1 : 0));
          if (odd > 0) odd -= 1;
        }
      });
    }
  }

  const finalStacks = new Map<number, number>();
  for (const seat of seats) {
    const putIn = (live.get(seat) ?? 0) + (returned.get(seat) ?? 0) + (deadBySeat.get(seat) ?? 0);
    finalStacks.set(seat, (starting.get(seat) ?? 0) - putIn + (returned.get(seat) ?? 0) + (won.get(seat) ?? 0));
  }
  return { finalStacks, won };
}
