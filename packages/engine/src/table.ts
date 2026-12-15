import { EngineError } from './errors';
import { clockwiseAfter } from './seats';
import type { SeatNo } from './types';

/**
 * Between-hands rules: where the button and blinds go next and who owes what
 * (spec 5.7, dead-button rule). Pure helpers; the table server stores the
 * `TableSeat` flags and the last `BlindPositions` and calls these before each
 * hand.
 */

/** One occupied seat at the table. Empty seats are simply not listed. */
export interface TableSeat {
  seat: SeatNo;
  /** Ready to be dealt in: seated, has chips, not sitting out or away. */
  sittingIn: boolean;
  /** Has not been dealt a hand since sitting down. */
  isNew: boolean;
  /** Missed a big blind while sitting out. */
  owesBigBlind: boolean;
  /** Missed a small blind while sitting out. */
  owesSmallBlind: boolean;
  /** A returning player who owes blinds chose "post now" instead of the default "wait for the big blind". Means nothing for a new player. */
  postToEnter: boolean;
}

/** Seat positions of the last blind hand. A position may be on an empty or sitting-out seat ("dead"). */
export interface BlindPositions {
  button: SeatNo;
  smallBlind: SeatNo;
  bigBlind: SeatNo;
}

export interface NextHandInput {
  seats: TableSeat[];
  /** Positions of the previous blind hand (not a bomb pot); null for the first hand at the table. */
  previous: BlindPositions | null;
  /** Where the button starts when `previous` is null (for example the seat that drew the high card). Default: lowest sitting-in seat. */
  firstButton?: SeatNo;
}

export interface DealtInSeat {
  seat: SeatNo;
  postLiveBigBlind: boolean;
  postDeadSmallBlind: boolean;
}

export interface NextHandPlan {
  /** Store this and pass it back as `previous` next time. */
  positions: BlindPositions;
  /** Pass to `startHand` as `button`. */
  button: SeatNo;
  /** Pass to `startHand` as `smallBlindSeat`. Null when the small blind is dead. */
  smallBlindSeat: SeatNo | null;
  /** Pass to `startHand` as `bigBlindSeat`. */
  bigBlindSeat: SeatNo;
  /** Seats to deal in, with the extra posts each owes. */
  dealtIn: DealtInSeat[];
  /** Sitting-in seats that are not dealt this hand: returning players waiting for the big blind or for the button to pass. Never a new player. */
  waiting: SeatNo[];
  /** Every seat with its flags as they stand after this hand's posts and misses. Store these. */
  seats: TableSeat[];
  /** True when positions were assigned from scratch and every debt was cleared. */
  freshStart: boolean;
}

function sittingIn(seats: readonly TableSeat[]): SeatNo[] {
  return seats.filter((seat) => seat.sittingIn).map((seat) => seat.seat);
}

function validate(input: NextHandInput): void {
  const seen = new Set<number>();
  for (const seat of input.seats) {
    if (!Number.isInteger(seat.seat) || seat.seat < 0) throw new EngineError('invalid_params', 'seat numbers must be whole numbers from 0 up');
    if (seen.has(seat.seat)) throw new EngineError('invalid_params', `seat ${seat.seat} is listed twice`);
    seen.add(seat.seat);
  }
  if (sittingIn(input.seats).length < 2) {
    throw new EngineError('not_enough_players', 'a hand needs at least two players sitting in');
  }
}

/** True when at least two players are sitting in, so a hand can start. */
export function canStartHand(seats: readonly TableSeat[]): boolean {
  return sittingIn(seats).length >= 2;
}

/** Seats clockwise from `a` to `b` on a table of `modulus` seats. */
function distance(a: SeatNo, b: SeatNo, modulus: number): number {
  return (((b - a) % modulus) + modulus) % modulus;
}

/** True when `seat` lies strictly between `from` and `to`, going clockwise from `from`. */
function strictlyBetween(seat: SeatNo, from: SeatNo, to: SeatNo, modulus: number): boolean {
  const offset = distance(from, seat, modulus);
  return offset > 0 && offset < distance(from, to, modulus);
}

/** A table size big enough for every seat number in play. */
function seatModulus(seats: readonly TableSeat[], positions: BlindPositions | null): number {
  const numbers = seats.map((seat) => seat.seat);
  if (positions !== null) numbers.push(positions.button, positions.smallBlind, positions.bigBlind);
  return Math.max(...numbers) + 1;
}

function freshPositions(ins: SeatNo[], hint: SeatNo): BlindPositions {
  const order = [...ins.filter((seat) => seat === hint), ...clockwiseAfter(ins, hint).filter((seat) => seat !== hint)];
  const button = order[0] as SeatNo;
  if (ins.length === 2) return { button, smallBlind: button, bigBlind: order[1] as SeatNo };
  return { button, smallBlind: order[1] as SeatNo, bigBlind: order[2] as SeatNo };
}

/**
 * Where the button and blinds go for the next blind hand (dead-button rule,
 * spec 5.7 rule 1): the big blind moves to the next player who is sitting in;
 * the small blind goes to the seat that was the big blind and the button to
 * the seat that was the small blind, whether or not anyone is still there.
 * With exactly two players sitting in, the player who is not the big blind is
 * both button and small blind (rule 7).
 */
export function nextButton(input: NextHandInput): BlindPositions {
  validate(input);
  const ins = sittingIn(input.seats);
  const { previous } = input;
  if (previous === null) return freshPositions(ins, input.firstButton ?? Math.min(...ins));

  const bigBlind = clockwiseAfter(ins, previous.bigBlind)[0] as SeatNo;
  if (ins.length === 2) {
    const other = ins.find((seat) => seat !== bigBlind) as SeatNo;
    return { button: other, smallBlind: other, bigBlind };
  }
  const smallBlind = previous.bigBlind;
  let button = previous.smallBlind;
  const modulus = seatModulus(input.seats, previous);
  if (distance(smallBlind, button, modulus) <= distance(smallBlind, bigBlind, modulus)) {
    // The big blind has caught up with the button: nobody is sitting in between the old big blind
    // and the old small blind, so every other player sits between the two old blinds (newcomers
    // and returning players, typically after heads-up play). Keeping the button on the old small
    // blind would put the big blind ahead of the small blind, so the button instead takes the
    // nearest occupied seat before the small blind.
    const between = input.seats
      .map((seat) => seat.seat)
      .filter((seat) => strictlyBetween(seat, bigBlind, smallBlind, modulus));
    button = clockwiseAfter(between, bigBlind).at(-1) ?? button;
  }
  return { button, smallBlind, bigBlind };
}


function cleared(seat: TableSeat): TableSeat {
  return { ...seat, isNew: false, owesBigBlind: false, owesSmallBlind: false, postToEnter: false };
}

function freshPlan(input: NextHandInput, hint: SeatNo): NextHandPlan {
  const ins = sittingIn(input.seats);
  const positions = freshPositions(ins, hint);
  const modulus = seatModulus(input.seats, positions);
  return {
    positions,
    button: positions.button,
    smallBlindSeat: positions.smallBlind,
    bigBlindSeat: positions.bigBlind,
    dealtIn: [...ins].sort((a, b) => a - b).map((seat) => ({ seat, postLiveBigBlind: false, postDeadSmallBlind: false })),
    waiting: [],
    seats: input.seats.map((seat) => {
      if (seat.sittingIn) return cleared(seat);
      // A seated player the new blinds skip over owes them, exactly as if the big blind had passed.
      const skipped = !seat.isNew && strictlyBetween(seat.seat, positions.button, positions.bigBlind, modulus);
      return { ...seat, owesBigBlind: seat.owesBigBlind || skipped, owesSmallBlind: seat.owesSmallBlind || skipped };
    }),
    freshStart: true,
  };
}

/**
 * Plans the next blind hand: positions, who is dealt in, who posts what, and
 * the updated blind debts (spec 5.7).
 *
 * - The big blind lands on the next sitting-in player, new and returning
 *   players included; posting it clears "new" and any debt.
 * - A new player is dealt in at once, wherever their seat is, with nothing
 *   extra to post. They pay a blind only when one lands on their seat.
 * - A player with no debt who is not new is dealt in normally.
 * - A returning player who owes blinds is dealt in only if they chose
 *   `postToEnter` and their seat is past the big blind and before the button;
 *   they post a live big blind (owing a big blind) and a dead small blind
 *   (owing a small blind). Otherwise they wait for the big blind.
 * - A seated player who is not sitting in and is passed by the big blind owes
 *   one big blind and one small blind; one whose seat the small blind lands on
 *   owes one small blind. Debts never grow beyond that (rule 4), and new
 *   players owe nothing.
 * - With exactly two players sitting in, both are dealt in and their debts are
 *   cleared. If the rules above would leave fewer than two players dealt in,
 *   the table restarts: positions are assigned afresh from the button's seat,
 *   everyone sitting in is dealt in and their debts are cleared.
 */
export function planNextHand(input: NextHandInput): NextHandPlan {
  validate(input);
  const ins = sittingIn(input.seats);
  if (input.previous === null) return freshPlan(input, input.firstButton ?? Math.min(...ins));

  const previous = input.previous;
  const positions = nextButton(input);
  const modulus = seatModulus(input.seats, previous);
  const headsUp = ins.length === 2;

  const dealtIn: DealtInSeat[] = [];
  const waiting: SeatNo[] = [];
  const seats: TableSeat[] = input.seats.map((seat) => {
    if (!seat.sittingIn) {
      if (seat.isNew) return { ...seat };
      // Passed by the big blind: owes both blinds. Sitting on the small blind position: owes the small blind.
      const passed = strictlyBetween(seat.seat, previous.bigBlind, positions.bigBlind, modulus);
      const missedSmall = seat.seat === previous.bigBlind;
      return {
        ...seat,
        owesBigBlind: seat.owesBigBlind || passed,
        owesSmallBlind: seat.owesSmallBlind || passed || missedSmall,
      };
    }
    // A player who has just sat down owes nothing and never waits: they are dealt in wherever their seat is,
    // and pay a blind only when a blind lands on them in the ordinary way.
    const owes = seat.owesBigBlind || seat.owesSmallBlind;
    // Past the big blind and before the button: the only place a player with a debt can come back in.
    const mayEnter = strictlyBetween(seat.seat, positions.bigBlind, positions.button, modulus);
    const onBlindOrButton = seat.seat === positions.smallBlind || seat.seat === positions.button;
    if (seat.isNew || seat.seat === positions.bigBlind || headsUp || (!owes && (mayEnter || onBlindOrButton))) {
      dealtIn.push({ seat: seat.seat, postLiveBigBlind: false, postDeadSmallBlind: false });
      return cleared(seat);
    }
    if (owes && seat.postToEnter && mayEnter) {
      dealtIn.push({ seat: seat.seat, postLiveBigBlind: seat.owesBigBlind, postDeadSmallBlind: seat.owesSmallBlind });
      return cleared(seat);
    }
    waiting.push(seat.seat);
    return { ...seat };
  });

  if (dealtIn.length < 2) return freshPlan(input, positions.button);

  const dealtSeats = dealtIn.map((entry) => entry.seat);
  return {
    positions,
    button: positions.button,
    smallBlindSeat: dealtSeats.includes(positions.smallBlind) ? positions.smallBlind : null,
    bigBlindSeat: positions.bigBlind,
    dealtIn: dealtIn.sort((a, b) => a.seat - b.seat),
    waiting: waiting.sort((a, b) => a - b),
    seats,
    freshStart: false,
  };
}

export interface BombPotPlan {
  /** Pass to `startHand` as `button`. The button does not move for a bomb pot (spec 5.5 rule 3). */
  button: SeatNo;
  /** Seats to deal in. Nobody posts a blind and no blind debt changes. */
  dealtIn: SeatNo[];
}

/**
 * Plans a bomb-pot hand: the button stays where it was, every sitting-in
 * player who did not opt out is dealt in (new and returning players included),
 * and nobody's blind debt changes. Keep the stored `BlindPositions` as they
 * are; the next blind hand continues from them.
 */
export function planBombPotHand(input: NextHandInput & { optedOut?: SeatNo[] }): BombPotPlan {
  const optedOut = input.optedOut ?? [];
  const dealtIn = sittingIn(input.seats).filter((seat) => !optedOut.includes(seat)).sort((a, b) => a - b);
  if (dealtIn.length < 2) {
    throw new EngineError('not_enough_players', 'a bomb pot needs at least two players dealt in');
  }
  const button = input.previous?.button ?? input.firstButton ?? (dealtIn[0] as SeatNo);
  return { button, dealtIn };
}
