import { describe, expect, it } from 'vitest';
import {
  EngineError,
  applyAction,
  awaiting,
  legalActions,
  planBombPotHand,
  planNextHand,
  shuffleDeck,
  startHand,
  timeoutAction,
} from '../src/index';
import type {
  Action,
  BlindPositions,
  HandConfig,
  HandState,
  LegalActions,
  RunItTwicePreference,
  SeatInput,
  StartHandParams,
  TableSeat,
} from '../src/index';
import { deepFreeze, seededRandom } from './helpers';
import { findAllLeaks } from './leaks';
import { settleFromHistory } from './oracle';

type Random = () => number;

const pick = <T>(random: Random, items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
const between = (random: Random, low: number, high: number): number => low + Math.floor(random() * (high - low + 1));

function randomConfig(random: Random): HandConfig {
  const bigBlind = pick(random, [2, 10, 25, 100, 200]);
  const smallBlind = pick(random, [Math.ceil(bigBlind / 2), Math.max(1, Math.floor(bigBlind / 3)), bigBlind]);
  const anteRoll = random();
  return {
    game: random() < 0.5 ? 'NLH' : 'PLO4',
    blinds: { sbCents: smallBlind, bbCents: bigBlind },
    ante:
      anteRoll < 0.6
        ? { type: 'none', cents: 0 }
        : anteRoll < 0.85
          ? { type: 'per_player', cents: between(random, 1, bigBlind) }
          : { type: 'big_blind', cents: bigBlind },
    straddle: { mode: random() < 0.5 ? 'utg_optional' : 'off', amountBb: pick(random, [2, 2, 3]), mandatory: random() < 0.15 },
    bombPot: { anteBb: pick(random, [1, 2, 5]), boards: random() < 0.5 ? 2 : 1, game: pick(random, ['table', 'NLH', 'PLO4'] as const) },
    runItTwice: { mode: random() < 0.6 ? 'prompt' : 'off' },
    showdown: { voluntaryShow: random() < 0.8 },
  };
}

function randomStack(random: Random, bigBlind: number): number {
  const roll = random();
  // Plenty of short stacks so all-ins, side pots and short posts happen often.
  if (roll < 0.15) return between(random, 1, bigBlind * 2);
  if (roll < 0.45) return between(random, bigBlind, bigBlind * 15);
  return between(random, bigBlind * 10, bigBlind * 150);
}

/** Every action the engine says is legal, at the edges of each range. */
function offeredActions(legal: LegalActions): Action[] {
  const seat = legal.seat;
  const actions: Action[] = [];
  if (legal.fold) actions.push({ type: 'fold', seat });
  if (legal.check) actions.push({ type: 'check', seat });
  if (legal.call !== null) actions.push({ type: 'call', seat });
  if (legal.bet) actions.push({ type: 'bet', seat, amount: legal.bet.min }, { type: 'bet', seat, amount: legal.bet.max });
  if (legal.raise) actions.push({ type: 'raise', seat, amount: legal.raise.min }, { type: 'raise', seat, amount: legal.raise.max });
  if (legal.allIn) actions.push({ type: 'allIn', seat });
  return actions;
}

/** Actions the engine says are NOT legal right now; every one must be rejected. */
function refusedActions(legal: LegalActions, state: HandState): Action[] {
  const seat = legal.seat;
  const actions: Action[] = [];
  if (!legal.check) actions.push({ type: 'check', seat });
  if (legal.call === null) actions.push({ type: 'call', seat });
  if (!legal.bet) actions.push({ type: 'bet', seat, amount: state.rules.bigBlind });
  else actions.push({ type: 'bet', seat, amount: legal.bet.min - 1 }, { type: 'bet', seat, amount: legal.bet.max + 1 });
  if (!legal.raise) actions.push({ type: 'raise', seat, amount: state.currentBet + state.lastFullRaise });
  else actions.push({ type: 'raise', seat, amount: legal.raise.min - 1 }, { type: 'raise', seat, amount: legal.raise.max + 1 });
  if (!legal.allIn) actions.push({ type: 'allIn', seat });
  const other = state.seats.find((candidate) => candidate.seat !== seat);
  if (other) actions.push({ type: 'fold', seat: other.seat });
  actions.push({ type: 'ritChoice', seat, twice: true }, { type: 'show', seat });
  return actions;
}

function chooseAction(random: Random, legal: LegalActions): Action {
  const seat = legal.seat;
  const roll = random();
  const range = legal.bet ?? legal.raise;
  const kind = legal.bet ? 'bet' : 'raise';
  if (range && roll < 0.3) {
    // Mostly small raises so hands go several streets; sometimes anything in range.
    const span = range.max - range.min;
    const amount = random() < 0.7 ? range.min + Math.floor(random() * Math.min(span, range.min) * 0.5) : range.min + Math.floor(random() * (span + 1));
    return { type: kind, seat, amount: Math.min(range.max, Math.max(range.min, amount)) };
  }
  if (legal.allIn && roll < 0.38) return { type: 'allIn', seat };
  if (legal.check) return roll < 0.97 ? { type: 'check', seat } : { type: 'fold', seat };
  if (legal.call !== null && roll < 0.82) return { type: 'call', seat };
  return { type: 'fold', seat };
}

interface PlayStats {
  hands: number;
  showdowns: number;
  folds: number;
  ritTwice: number;
  ritPrompts: number;
  sidePotHands: number;
  bombPots: number;
  straddles: number;
  splitPots: number;
  actions: number;
}

const newStats = (): PlayStats => ({
  hands: 0, showdowns: 0, folds: 0, ritTwice: 0, ritPrompts: 0, sidePotHands: 0, bombPots: 0, straddles: 0, splitPots: 0, actions: 0,
});

function chipsInPlay(state: HandState): number {
  return state.seats.reduce((sum, seat) => sum + seat.stack + seat.contributed + seat.dead, 0);
}

function checkInvariants(state: HandState, startingTotal: number): void {
  for (const seat of state.seats) {
    if (!Number.isSafeInteger(seat.stack) || seat.stack < 0) throw new Error(`seat ${seat.seat} stack ${seat.stack}`);
    if (seat.streetBet < 0 || seat.contributed < 0 || seat.dead < 0) throw new Error('negative money field');
    if (seat.streetBet > seat.contributed) throw new Error('street bet exceeds contribution');
  }
  if (state.phase === 'complete') {
    const total = state.seats.reduce((sum, seat) => sum + seat.stack, 0);
    if (total !== startingTotal) throw new Error(`chips not conserved at the end: ${total} vs ${startingTotal}`);
  } else if (chipsInPlay(state) !== startingTotal) {
    throw new Error(`chips not conserved mid-hand: ${chipsInPlay(state)} vs ${startingTotal}`);
  }
  const waiting = awaiting(state);
  const legal = legalActions(state);
  if ((waiting?.type === 'action') !== (legal !== null)) throw new Error('legalActions and awaiting disagree');
  if (state.phase === 'complete' && waiting !== null) throw new Error('a complete hand is waiting for someone');
  if (state.phase !== 'complete' && state.phase !== 'voided' && waiting === null) throw new Error('hand is stuck: nobody to act');
}

function checkResult(state: HandState): void {
  const result = state.result;
  if (!result) throw new Error('complete hand has no result');
  const potSum = result.pots.reduce((sum, pot) => sum + pot.amount, 0);
  const awardSum = result.awards.reduce((sum, award) => sum + award.amount, 0);
  expect(awardSum).toBe(potSum);
  expect(result.seats.reduce((sum, seat) => sum + seat.net, 0)).toBe(0);
  expect(result.rakeCents).toBe(0);
  for (const seat of result.seats) {
    expect(seat.finalStack).toBe(seat.startingStack + seat.net);
    expect(seat.finalStack).toBe(seat.startingStack - seat.invested + seat.won);
    expect(seat.finalStack).toBeGreaterThanOrEqual(0);
  }
  for (const award of result.awards) {
    const pot = result.pots[award.pot];
    expect(pot?.eligible).toContain(award.seat);
    expect(award.amount).toBeGreaterThan(0);
  }
  // Every hand that won a contested pot was shown; mucked hands won nothing contested.
  const shownSeats = result.shown.map((hand) => hand.seat);
  for (const award of result.awards) {
    if (award.board !== null) expect(shownSeats).toContain(award.seat);
  }
  for (const seat of result.mucked) {
    expect(result.awards.some((award) => award.seat === seat && award.board !== null)).toBe(false);
  }
  // Boards are complete at a showdown and all dealt cards are distinct.
  if (result.endedBy === 'showdown') {
    for (const board of result.boards) expect(board).toHaveLength(5);
  }
  // An independent settlement worked out from the hand history must pay exactly the same.
  const oracle = settleFromHistory(state);
  for (const seat of result.seats) {
    if (oracle.won.get(seat.seat) !== seat.won || oracle.finalStacks.get(seat.seat) !== seat.finalStack) {
      throw new Error(
        `seat ${seat.seat}: engine won ${seat.won} final ${seat.finalStack}, ` +
          `oracle won ${String(oracle.won.get(seat.seat))} final ${String(oracle.finalStacks.get(seat.seat))}`,
      );
    }
  }
  const dealt = [...state.seats.flatMap((seat) => seat.holeCards), ...new Set(state.boards.flat())];
  expect(new Set(dealt).size).toBe(dealt.length);
  expect(state.events.at(-1)?.type === 'hand_complete' || state.events.at(-1)?.type === 'show').toBe(true);
}

/** Plays one hand to the end with random legal actions, checking everything after every step. */
function playHand(params: StartHandParams, random: Random, stats: PlayStats, thorough: boolean): HandState {
  const startingTotal = params.seats.filter((seat) => seat.sittingIn !== false).reduce((sum, seat) => sum + seat.stack, 0);
  const started = startHand(params);
  let state = deepFreeze(started.state);
  expect(started.events).toEqual(state.events);
  checkInvariants(state, startingTotal);
  if (thorough) expect(findAllLeaks(state)).toEqual([]);
  if (state.straddleSeat !== null) stats.straddles += 1;
  if (state.isBombPot) stats.bombPots += 1;

  let steps = 0;
  while (state.phase !== 'complete') {
    steps += 1;
    if (steps > 300) throw new Error('hand did not terminate');
    const waiting = awaiting(state);
    if (waiting === null) throw new Error('stuck');
    let action: Action;
    if (waiting.type === 'rit') {
      stats.ritPrompts += state.rit?.answers.length === 0 ? 1 : 0;
      const roll = random();
      if (roll < 0.1) action = timeoutAction(state) as Action;
      else action = { type: 'ritChoice', seat: pick(random, waiting.seats), twice: roll < 0.85 };
    } else {
      const legal = legalActions(state);
      if (legal === null) throw new Error('awaiting an action but legalActions is null');
      expect(legal.seat).toBe(waiting.seat);
      // Everything offered must be accepted; everything not offered must be refused with a typed error.
      for (const offered of offeredActions(legal)) applyAction(state, offered);
      for (const refused of refusedActions(legal, state)) {
        let code = 'accepted';
        try {
          applyAction(state, refused);
        } catch (error) {
          code = error instanceof EngineError ? error.code : `threw ${String(error)}`;
        }
        if (!['illegal_action', 'invalid_amount', 'not_your_turn', 'wrong_phase'].includes(code)) {
          throw new Error(`${JSON.stringify(refused)} should be refused but: ${code}; legal ${JSON.stringify(legal)}`);
        }
      }
      const timeout = timeoutAction(state);
      expect(timeout).toMatchObject({ type: legal.check ? 'check' : 'fold', seat: legal.seat, by: 'platform' });
      action = random() < 0.05 ? (timeout as Action) : chooseAction(random, legal);
    }
    const before = state;
    const step = applyAction(state, action);
    expect(step.state.seq).toBe(before.seq + 1);
    expect(step.state.events.length).toBe(before.events.length + step.events.length);
    stats.actions += 1;
    // Sometimes continue from a state that went through JSON, as the server will after a restart.
    state = deepFreeze(random() < 0.2 ? (JSON.parse(JSON.stringify(step.state)) as HandState) : step.state);
    checkInvariants(state, startingTotal);
    if (thorough) expect(findAllLeaks(state)).toEqual([]);
  }

  checkResult(state);
  expect(findAllLeaks(state)).toEqual([]);
  expect(JSON.parse(JSON.stringify(state))).toStrictEqual(state);
  const result = state.result;
  stats.hands += 1;
  if (result?.endedBy === 'showdown') stats.showdowns += 1;
  else stats.folds += 1;
  if (state.runs === 2) stats.ritTwice += 1;
  if ((result?.pots.length ?? 0) > 1) stats.sidePotHands += 1;
  if (result?.awards.some((award) => award.oddCents > 0 || result.awards.some((other) => other !== award && other.pot === award.pot && other.board === award.board))) {
    stats.splitPots += 1;
  }

  // A voluntary show after the hand never leaks anything else and never moves chips.
  if (state.rules.voluntaryShow && random() < 0.2) {
    const candidate = pick(random, state.seats);
    if (!candidate.shown) {
      const shown = deepFreeze(applyAction(state, { type: 'show', seat: candidate.seat }).state);
      expect(findAllLeaks(shown)).toEqual([]);
      expect(shown.seats.map((seat) => seat.stack)).toEqual(state.seats.map((seat) => seat.stack));
    }
  }
  return state;
}

describe('randomised play-outs', () => {
  it('independent hands: 2 to 9 seats, both games, straddles, bomb pots and run-it-twice on and off', () => {
    const random = seededRandom(0xc0ffee);
    const stats = newStats();
    const seatCounts = new Map<number, number>();
    const HANDS = 6000;
    for (let hand = 0; hand < HANDS; hand++) {
      const config = randomConfig(random);
      const count = between(random, 2, 9);
      seatCounts.set(count, (seatCounts.get(count) ?? 0) + 1);
      // Seat numbers are scattered over a nine-seat table.
      const seatNumbers = [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => random() - 0.5).slice(0, count);
      const bombPot = random() < 0.2;
      const seats: SeatInput[] = seatNumbers.map((seat) => ({
        seat,
        stack: randomStack(random, config.blinds.bbCents),
        wantsStraddle: random() < 0.5,
        runItTwice: pick(random, ['ask', 'ask', 'ask', 'always', 'never'] as RunItTwicePreference[]),
        autoMuck: random() < 0.8,
        postLiveBigBlind: random() < 0.1,
        postDeadSmallBlind: random() < 0.1,
      }));
      const params: StartHandParams = {
        handId: `fuzz-${hand}`,
        config,
        seats,
        // The button may be on an empty seat.
        button: between(random, 0, 8),
        deck: shuffleDeck((n) => Math.floor(random() * n)),
        bombPot,
      };
      try {
        playHand(params, random, stats, true);
      } catch (error) {
        throw new Error(`hand ${hand} failed: ${String(error)}\nparams: ${JSON.stringify({ ...params, deck: params.deck.join(' ') })}`);
      }
    }
    expect(stats.hands).toBe(HANDS);
    // The run must actually have exercised the interesting paths.
    for (let count = 2; count <= 9; count++) expect(seatCounts.get(count) ?? 0).toBeGreaterThan(300);
    expect(stats.showdowns).toBeGreaterThan(1500);
    expect(stats.folds).toBeGreaterThan(500);
    expect(stats.sidePotHands).toBeGreaterThan(500);
    expect(stats.ritTwice).toBeGreaterThan(150);
    expect(stats.ritPrompts).toBeGreaterThan(300);
    expect(stats.bombPots).toBeGreaterThan(800);
    expect(stats.straddles).toBeGreaterThan(300);
    expect(stats.splitPots).toBeGreaterThan(50);
  }, 300000);

  it('table sessions: the button and blind helpers drive hand after hand and chips are conserved across the session', () => {
    const random = seededRandom(20261211);
    const stats = newStats();
    for (let session = 0; session < 40; session++) {
      const config = randomConfig(random);
      const bigBlind = config.blinds.bbCents;
      const stackBySeat = new Map<number, number>();
      let tableSeats: TableSeat[] = [];
      let bank = 0; // chips brought to the table by buy-ins minus chips taken away
      const sit = (seat: number): void => {
        const stack = bigBlind * between(random, 20, 100);
        stackBySeat.set(seat, stack);
        bank += stack;
        tableSeats.push({ seat, sittingIn: true, isNew: true, owesBigBlind: false, owesSmallBlind: false, postToEnter: random() < 0.5 });
      };
      for (const seat of [0, 1, 2, 3, 4, 5, 6, 7, 8].sort(() => random() - 0.5).slice(0, between(random, 2, 6))) sit(seat);
      let previous: BlindPositions | null = null;
      let lastBigBlind: number | null = null;

      for (let hand = 0; hand < 60; hand++) {
        // Between hands: people leave, sit down, sit out, come back, rebuy.
        tableSeats = tableSeats.filter((seat) => {
          if (random() < 0.03) {
            bank -= stackBySeat.get(seat.seat) ?? 0;
            stackBySeat.delete(seat.seat);
            return false;
          }
          return true;
        });
        for (let seat = 0; seat < 9; seat++) {
          if (!stackBySeat.has(seat) && random() < 0.06) sit(seat);
        }
        tableSeats = tableSeats.map((seat) => {
          let stack = stackBySeat.get(seat.seat) ?? 0;
          if (stack === 0 && random() < 0.7) {
            stack = bigBlind * 50;
            stackBySeat.set(seat.seat, stack);
            bank += stack;
          }
          const wantsIn = seat.sittingIn ? random() > 0.08 : random() < 0.3;
          return { ...seat, sittingIn: wantsIn && stack > 0, postToEnter: random() < 0.5 };
        });
        if (tableSeats.filter((seat) => seat.sittingIn).length < 2) continue;

        const bombPot = random() < 0.1 && previous !== null;
        let params: StartHandParams;
        const base = { handId: `s${session}-h${hand}`, config, deck: shuffleDeck((n) => Math.floor(random() * n)) };
        const prefs = (seat: number): Partial<SeatInput> => ({
          wantsStraddle: random() < 0.3,
          runItTwice: pick(random, ['ask', 'always', 'never'] as RunItTwicePreference[]),
          stack: stackBySeat.get(seat) ?? 0,
        });
        if (bombPot) {
          const plan = planBombPotHand({ seats: tableSeats, previous });
          params = { ...base, bombPot: true, button: plan.button, seats: plan.dealtIn.map((seat) => ({ seat, ...prefs(seat) }) as SeatInput) };
        } else {
          const plan = planNextHand({ seats: tableSeats, previous, firstButton: tableSeats[0]?.seat });
          const sittingIn = tableSeats.filter((seat) => seat.sittingIn).map((seat) => seat.seat);
          // The big blind always lands on a player who is sitting in, and everyone dealt in is sitting in.
          expect(sittingIn).toContain(plan.bigBlindSeat);
          expect(plan.dealtIn.length).toBeGreaterThanOrEqual(2);
          for (const entry of plan.dealtIn) expect(sittingIn).toContain(entry.seat);
          expect([...plan.dealtIn.map((entry) => entry.seat), ...plan.waiting].sort()).toEqual([...sittingIn].sort());
          // Nobody posts the big blind twice in a row while three or more are sitting in.
          if (sittingIn.length >= 3 && !plan.freshStart && lastBigBlind !== null) expect(plan.bigBlindSeat).not.toBe(lastBigBlind);
          // A new or indebted player who posts in is never on the button or the small blind.
          for (const entry of plan.dealtIn) {
            if (entry.postLiveBigBlind || entry.postDeadSmallBlind) {
              expect(entry.seat).not.toBe(plan.button);
              expect(entry.seat).not.toBe(plan.positions.smallBlind);
            }
          }
          // Debts are flags, so they can never exceed one big blind plus one small blind.
          previous = plan.positions;
          lastBigBlind = plan.bigBlindSeat;
          tableSeats = plan.seats;
          params = {
            ...base,
            button: plan.button,
            smallBlindSeat: plan.smallBlindSeat,
            bigBlindSeat: plan.bigBlindSeat,
            seats: plan.dealtIn.map((entry) => ({ ...entry, ...prefs(entry.seat) }) as SeatInput),
          };
        }
        let finished: HandState;
        try {
          finished = playHand(params, random, stats, true);
        } catch (error) {
          throw new Error(`session ${session} hand ${hand} failed: ${String(error)}\nparams: ${JSON.stringify({ ...params, deck: params.deck.join(' ') })}`);
        }
        for (const seat of finished.seats) stackBySeat.set(seat.seat, seat.stack);
        const onTable = [...stackBySeat.values()].reduce((sum, stack) => sum + stack, 0);
        expect(onTable).toBe(bank);
      }
    }
    expect(stats.hands).toBeGreaterThan(1500);
    expect(stats.bombPots).toBeGreaterThan(50);
  }, 300000);
});
