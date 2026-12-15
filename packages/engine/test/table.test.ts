import { describe, expect, it } from 'vitest';
import { EngineError, canStartHand, nextButton, planBombPotHand, planNextHand } from '../src/index';
import type { BlindPositions, NextHandPlan, TableSeat } from '../src/index';
import { eventsOf, seededRandom, stackOf, start } from './helpers';

function seat(seatNo: number, overrides: Partial<TableSeat> = {}): TableSeat {
  return { seat: seatNo, sittingIn: true, isNew: false, owesBigBlind: false, owesSmallBlind: false, postToEnter: false, ...overrides };
}

const table = (...seatNos: number[]): TableSeat[] => seatNos.map((seatNo) => seat(seatNo));
const find = (seats: TableSeat[], seatNo: number): TableSeat => seats.find((s) => s.seat === seatNo) as TableSeat;

describe('button and blinds between hands (spec 5.7, dead button)', () => {
  it('first hand: button where the server says, blinds to its left, everyone dealt in', () => {
    const plan = planNextHand({ seats: table(0, 2, 5, 7), previous: null, firstButton: 5 });
    expect(plan.positions).toEqual({ button: 5, smallBlind: 7, bigBlind: 0 });
    expect(plan).toMatchObject({ button: 5, smallBlindSeat: 7, bigBlindSeat: 0, freshStart: true, waiting: [] });
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 2, 5, 7]);
    expect(plan.dealtIn.every((entry) => !entry.postLiveBigBlind && !entry.postDeadSmallBlind)).toBe(true);
    // Default first button: the lowest sitting-in seat.
    expect(nextButton({ seats: table(3, 4, 8), previous: null })).toEqual({ button: 3, smallBlind: 4, bigBlind: 8 });
  });

  it('first hand heads-up: the button is the small blind', () => {
    expect(nextButton({ seats: table(2, 6), previous: null, firstButton: 6 })).toEqual({ button: 6, smallBlind: 6, bigBlind: 2 });
  });

  it('normal rotation: everything moves one player clockwise', () => {
    let previous: BlindPositions = { button: 0, smallBlind: 1, bigBlind: 2 };
    const seen: BlindPositions[] = [];
    for (let i = 0; i < 4; i++) {
      previous = planNextHand({ seats: table(0, 1, 2, 3), previous }).positions;
      seen.push(previous);
    }
    expect(seen).toEqual([
      { button: 1, smallBlind: 2, bigBlind: 3 },
      { button: 2, smallBlind: 3, bigBlind: 0 },
      { button: 3, smallBlind: 0, bigBlind: 1 },
      { button: 0, smallBlind: 1, bigBlind: 2 },
    ]);
  });

  it('heads-up: the blinds swap each hand', () => {
    const next = nextButton({ seats: table(0, 1), previous: { button: 0, smallBlind: 0, bigBlind: 1 } });
    expect(next).toEqual({ button: 1, smallBlind: 1, bigBlind: 0 });
    expect(nextButton({ seats: table(0, 1), previous: next })).toEqual({ button: 0, smallBlind: 0, bigBlind: 1 });
  });

  it('the small blind leaves: the button lands on the empty seat (dead button), nobody skips or repeats a blind', () => {
    const plan = planNextHand({ seats: table(0, 2, 3), previous: { button: 0, smallBlind: 1, bigBlind: 2 } });
    expect(plan.positions).toEqual({ button: 1, smallBlind: 2, bigBlind: 3 });
    expect(plan.smallBlindSeat).toBe(2);
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 2, 3]);
  });

  it('the big blind leaves: the small blind is dead next hand and the big blind is not paid twice by anyone', () => {
    const plan = planNextHand({ seats: table(0, 1, 3), previous: { button: 0, smallBlind: 1, bigBlind: 2 } });
    expect(plan.positions).toEqual({ button: 1, smallBlind: 2, bigBlind: 3 });
    expect(plan.smallBlindSeat).toBeNull();
    expect(plan.bigBlindSeat).toBe(3);
    // The hand after that: dead button on the empty seat.
    const after = planNextHand({ seats: plan.seats, previous: plan.positions });
    expect(after.positions).toEqual({ button: 2, smallBlind: 3, bigBlind: 0 });
    expect(after.smallBlindSeat).toBe(3);
  });

  it('nobody posts the big blind twice in a row when players leave (three or more playing)', () => {
    // Seat 3 is the big blind; then seats 0 and 1 leave. The big blind still moves on to seat 4.
    const plan = planNextHand({ seats: table(2, 3, 4, 5), previous: { button: 1, smallBlind: 2, bigBlind: 3 } });
    expect(plan.bigBlindSeat).toBe(4);
    expect(plan.positions).toEqual({ button: 2, smallBlind: 3, bigBlind: 4 });
  });

  it('dropping to two players: the big blind moves on and the other player is button and small blind', () => {
    // Seat 1 (small blind) leaves a three-handed game.
    const a = planNextHand({ seats: table(0, 2), previous: { button: 0, smallBlind: 1, bigBlind: 2 } });
    expect(a.positions).toEqual({ button: 2, smallBlind: 2, bigBlind: 0 });
    // Seat 2 (big blind) leaves instead.
    const b = planNextHand({ seats: table(0, 1), previous: { button: 0, smallBlind: 1, bigBlind: 2 } });
    expect(b.positions).toEqual({ button: 1, smallBlind: 1, bigBlind: 0 });
    expect(b.dealtIn.map((entry) => entry.seat)).toEqual([0, 1]);
  });

  it('going from heads-up to three-handed keeps the order of blinds', () => {
    // Heads-up: seat 0 button and small blind, seat 2 big blind. Seat 4 sits down and the big blind reaches it next hand.
    const seats = [seat(0), seat(2), seat(4, { isNew: true })];
    const plan = planNextHand({ seats, previous: { button: 0, smallBlind: 0, bigBlind: 2 } });
    expect(plan.positions).toEqual({ button: 0, smallBlind: 2, bigBlind: 4 });
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 2, 4]);
    expect(find(plan.seats, 4).isNew).toBe(false);
  });

  it('heads-up, newcomer sits between the blinds: the button goes to the newcomer seat and they are dealt in at once', () => {
    const seats = [seat(0), seat(1, { isNew: true }), seat(2)];
    const plan = planNextHand({ seats, previous: { button: 0, smallBlind: 0, bigBlind: 2 } });
    expect(plan.positions).toEqual({ button: 1, smallBlind: 2, bigBlind: 0 });
    expect(plan.dealtIn).toEqual([
      { seat: 0, postLiveBigBlind: false, postDeadSmallBlind: false },
      { seat: 1, postLiveBigBlind: false, postDeadSmallBlind: false },
      { seat: 2, postLiveBigBlind: false, postDeadSmallBlind: false },
    ]);
    expect(plan.waiting).toEqual([]);
    const after = planNextHand({ seats: plan.seats, previous: plan.positions });
    expect(after.positions).toEqual({ button: 2, smallBlind: 0, bigBlind: 1 });
    expect(after.dealtIn.map((entry) => entry.seat)).toEqual([0, 1, 2]);
  });
});

describe('the big blind catches up with the button', () => {
  it('everyone else left and the remaining players sat between the old blinds: the button moves in front of the small blind', () => {
    // Last hand: button 0, small blind 1, big blind 5. Seats 0 and 1 left; seats 2 and 3 have just sat down.
    const seats = [seat(2, { isNew: true }), seat(3, { isNew: true }), seat(5)];
    const plan = planNextHand({ seats, previous: { button: 0, smallBlind: 1, bigBlind: 5 } });
    // Big blind moves on to seat 2, seat 5 is the small blind, and the button is the seat before it.
    expect(plan.positions).toEqual({ button: 3, smallBlind: 5, bigBlind: 2 });
    // The newcomer on the button seat is dealt in there, with nothing to post.
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([2, 3, 5]);
    expect(plan.dealtIn.every((entry) => !entry.postLiveBigBlind && !entry.postDeadSmallBlind)).toBe(true);
    expect(plan.waiting).toEqual([]);
    const next = planNextHand({ seats: plan.seats, previous: plan.positions });
    expect(next.positions).toEqual({ button: 5, smallBlind: 2, bigBlind: 3 });
    expect(next.dealtIn.map((entry) => entry.seat)).toEqual([2, 3, 5]);
  });

  it('a newcomer who took the old big blind seat is dealt in and is the small blind', () => {
    // Seat 5's player left and a newcomer took the seat; it is the small blind position now.
    const seats = [seat(2), seat(3), seat(5, { isNew: true }), seat(7)];
    const plan = planNextHand({ seats, previous: { button: 3, smallBlind: 4, bigBlind: 5 } });
    expect(plan.positions).toEqual({ button: 4, smallBlind: 5, bigBlind: 7 });
    expect(plan.smallBlindSeat).toBe(5);
    expect(plan.dealtIn.find((entry) => entry.seat === 5)).toEqual({ seat: 5, postLiveBigBlind: false, postDeadSmallBlind: false });
    expect(plan.waiting).toEqual([]);
  });
});

describe('new players: dealt in the next hand, with nothing to post', () => {
  const previous: BlindPositions = { button: 0, smallBlind: 1, bigBlind: 2 };
  // Next hand: button 1, small blind 2, big blind 3.

  it('is dealt in at once and does not wait for the big blind', () => {
    const seats = [...table(0, 1, 2, 3), seat(5, { isNew: true })];
    const plan = planNextHand({ seats, previous });
    expect(plan.waiting).toEqual([]);
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 1, 2, 3, 5]);
    expect(plan.dealtIn.find((entry) => entry.seat === 5)).toEqual({ seat: 5, postLiveBigBlind: false, postDeadSmallBlind: false });
    expect(find(plan.seats, 5)).toMatchObject({ isNew: false, owesBigBlind: false, owesSmallBlind: false });
  });

  it('gets the big blind when it arrives, with nothing extra to post', () => {
    const seats = [...table(0, 1, 2), seat(3, { isNew: true })];
    const plan = planNextHand({ seats, previous });
    expect(plan.bigBlindSeat).toBe(3);
    expect(plan.dealtIn.find((entry) => entry.seat === 3)).toEqual({ seat: 3, postLiveBigBlind: false, postDeadSmallBlind: false });
    expect(find(plan.seats, 3).isNew).toBe(false);
  });

  it('posts nothing extra even with "post now" set', () => {
    const seats = [...table(0, 1, 2, 3), seat(5, { isNew: true, postToEnter: true })];
    const plan = planNextHand({ seats, previous });
    expect(plan.dealtIn.find((entry) => entry.seat === 5)).toEqual({ seat: 5, postLiveBigBlind: false, postDeadSmallBlind: false });
    expect(find(plan.seats, 5)).toMatchObject({ isNew: false, postToEnter: false });
  });

  it('is dealt in on the button and in the small blind, where the small blind is paid in the ordinary way', () => {
    // Seats 1 and 2 emptied and were taken by newcomers. Positions: button 1, SB 2, BB 3.
    const seats = [seat(0), seat(1, { isNew: true }), seat(2, { isNew: true }), seat(3), seat(4)];
    const plan = planNextHand({ seats, previous });
    expect(plan.positions).toEqual({ button: 1, smallBlind: 2, bigBlind: 3 });
    expect(plan.waiting).toEqual([]);
    expect(plan.smallBlindSeat).toBe(2);
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 1, 2, 3, 4]);
    expect(plan.dealtIn.every((entry) => !entry.postLiveBigBlind && !entry.postDeadSmallBlind)).toBe(true);
  });

  it('is dealt in even in a seat between the button and the small blind', () => {
    // Last hand: button 0, small blind 2, big blind 4. Next: button 2, small blind 4, big blind 6. Seat 3 is new.
    const seats = [...table(0, 2, 4, 6), seat(3, { isNew: true })];
    const plan = planNextHand({ seats, previous: { button: 0, smallBlind: 2, bigBlind: 4 } });
    expect(plan.positions).toEqual({ button: 2, smallBlind: 4, bigBlind: 6 });
    expect(plan.waiting).toEqual([]);
    expect(plan.dealtIn.find((entry) => entry.seat === 3)).toEqual({ seat: 3, postLiveBigBlind: false, postDeadSmallBlind: false });
    // Dealt that way, the hand takes exactly the two blinds and nothing from the newcomer.
    const hand = start({
      seats: plan.dealtIn.map((entry) => ({ ...entry, stack: 1000 })), button: plan.button, smallBlindSeat: plan.smallBlindSeat, bigBlindSeat: plan.bigBlindSeat,
    });
    expect(eventsOf(hand, 'posted').map((e) => [e.seat, e.kind, e.amount])).toEqual([[4, 'sb', 5], [6, 'bb', 10]]);
    expect(stackOf(hand, 3)).toBe(1000);
    expect(hand.seats.find((s) => s.seat === 3)?.holeCards).toHaveLength(2);
  });

  it('a player who stays seated is dealt every hand from the one after they sit down', () => {
    let seats = [...table(0, 1, 2, 3), seat(6, { isNew: true })];
    let positions = previous;
    for (let hand = 0; hand < 12; hand++) {
      const plan = planNextHand({ seats, previous: positions });
      expect(plan.dealtIn.map((entry) => entry.seat), `hand ${hand}`).toContain(6);
      expect(plan.dealtIn.find((entry) => entry.seat === 6), `hand ${hand}`).toMatchObject({ postLiveBigBlind: false, postDeadSmallBlind: false });
      seats = plan.seats;
      positions = plan.positions;
    }
  });
});

describe('missed blinds (spec 5.7 rules 3 to 5)', () => {
  const previous: BlindPositions = { button: 0, smallBlind: 1, bigBlind: 2 };

  it('a player who is sitting out when the big blind passes owes a big blind and a small blind', () => {
    const seats = [seat(0), seat(1), seat(2), seat(3, { sittingIn: false }), seat(4)];
    const plan = planNextHand({ seats, previous });
    expect(plan.bigBlindSeat).toBe(4);
    expect(find(plan.seats, 3)).toMatchObject({ owesBigBlind: true, owesSmallBlind: true });
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 1, 2, 4]);
  });

  it('a player who sits out on their small blind owes only the small blind', () => {
    const seats = [seat(0), seat(1), seat(2, { sittingIn: false }), seat(3)];
    const plan = planNextHand({ seats, previous });
    expect(plan.smallBlindSeat).toBeNull();
    expect(find(plan.seats, 2)).toMatchObject({ owesBigBlind: false, owesSmallBlind: true });
  });

  it('a player sitting out where no blind passes owes nothing', () => {
    const seats = [seat(0, { sittingIn: false }), seat(1), seat(2), seat(3)];
    const plan = planNextHand({ seats, previous });
    expect(find(plan.seats, 0)).toMatchObject({ owesBigBlind: false, owesSmallBlind: false });
  });

  it('the debt is capped at one big blind and one small blind however long the player is away', () => {
    let seats = [seat(0), seat(1), seat(2), seat(3, { sittingIn: false }), seat(4)];
    let positions = previous;
    for (let i = 0; i < 25; i++) {
      const plan = planNextHand({ seats, previous: positions });
      seats = plan.seats;
      positions = plan.positions;
      expect(plan.dealtIn.some((entry) => entry.seat === 3)).toBe(false);
    }
    expect(find(seats, 3)).toEqual(seat(3, { sittingIn: false, owesBigBlind: true, owesSmallBlind: true }));
  });

  it('on return the player may wait for the big blind, which clears the debt', () => {
    const owing = seat(3, { owesBigBlind: true, owesSmallBlind: true });
    // Next hand the big blind lands on seat 3 itself.
    const direct = planNextHand({ seats: [seat(0), seat(1), seat(2), owing, seat(4)], previous });
    expect(direct.bigBlindSeat).toBe(3);
    expect(direct.dealtIn.find((entry) => entry.seat === 3)).toEqual({ seat: 3, postLiveBigBlind: false, postDeadSmallBlind: false });
    expect(find(direct.seats, 3)).toMatchObject({ owesBigBlind: false, owesSmallBlind: false });

    // When the big blind is elsewhere, a waiting player is simply not dealt in and keeps the debt.
    const elsewhere: BlindPositions = { button: 2, smallBlind: 3, bigBlind: 4 };
    const waitingPlan = planNextHand({ seats: [seat(0), seat(1), seat(2), owing, seat(4)], previous: elsewhere });
    expect(waitingPlan.bigBlindSeat).toBe(0);
    expect(waitingPlan.waiting).toEqual([3]);
    expect(find(waitingPlan.seats, 3)).toMatchObject({ owesBigBlind: true, owesSmallBlind: true });
  });

  it('or post at once: the big blind live and the small blind dead', () => {
    // Positions next hand: button 4, small blind 0, big blind 1. Seat 3 is past the big blind and before the button.
    const elsewhere: BlindPositions = { button: 3, smallBlind: 4, bigBlind: 0 };
    const owing = seat(3, { owesBigBlind: true, owesSmallBlind: true, postToEnter: true });
    const plan = planNextHand({ seats: [seat(0), seat(1), seat(2), owing, seat(4)], previous: elsewhere });
    expect(plan.positions).toEqual({ button: 4, smallBlind: 0, bigBlind: 1 });
    expect(plan.dealtIn.find((entry) => entry.seat === 3)).toEqual({ seat: 3, postLiveBigBlind: true, postDeadSmallBlind: true });
    expect(find(plan.seats, 3)).toEqual(seat(3));
  });

  it('a player who missed only the small blind posts only that, dead, once the button has passed', () => {
    // Seat 2 was the big blind, sat out one hand (small blind missed), and is back wanting to post.
    const back = seat(2, { owesSmallBlind: true, postToEnter: true });
    const onButton = planNextHand({ seats: [seat(0), seat(1), back, seat(3)], previous: { button: 1, smallBlind: 2, bigBlind: 3 } });
    // Their seat is the button this hand: they wait.
    expect(onButton.positions).toEqual({ button: 2, smallBlind: 3, bigBlind: 0 });
    expect(onButton.waiting).toEqual([2]);
    const next = planNextHand({ seats: onButton.seats, previous: onButton.positions });
    expect(next.positions).toEqual({ button: 3, smallBlind: 0, bigBlind: 1 });
    expect(next.dealtIn.find((entry) => entry.seat === 2)).toEqual({ seat: 2, postLiveBigBlind: false, postDeadSmallBlind: true });
  });

  it('a new player who sits out is not charged', () => {
    const seats = [seat(0), seat(1), seat(2), seat(3, { sittingIn: false, isNew: true }), seat(4)];
    const plan = planNextHand({ seats, previous });
    expect(find(plan.seats, 3)).toMatchObject({ owesBigBlind: false, owesSmallBlind: false, isNew: true });
  });

  it('restarts cleanly when the rules would leave fewer than two players dealt in', () => {
    // Only seat 0 is clear of debt; the two returning players owe blinds and are waiting. The big blind lands on seat 0.
    const seats = [seat(0), seat(4, { owesBigBlind: true, owesSmallBlind: true }), seat(6, { owesBigBlind: true, owesSmallBlind: true })];
    const plan = planNextHand({ seats, previous: { button: 6, smallBlind: 7, bigBlind: 8 } });
    expect(plan.freshStart).toBe(true);
    expect(plan.dealtIn.map((entry) => entry.seat)).toEqual([0, 4, 6]);
    expect(plan.seats.every((s) => !s.owesBigBlind && !s.owesSmallBlind)).toBe(true);
  });

  it('needs two players sitting in', () => {
    expect(canStartHand([seat(0), seat(1, { sittingIn: false })])).toBe(false);
    expect(canStartHand(table(0, 1))).toBe(true);
    expect(() => planNextHand({ seats: [seat(0)], previous: null })).toThrow(EngineError);
    expect(() => planNextHand({ seats: [seat(0), seat(0)], previous: null })).toThrow(EngineError);
  });

  it('does not change its input', () => {
    const seats = [seat(0), seat(1), seat(2), seat(3, { sittingIn: false }), seat(4)];
    const before = JSON.stringify(seats);
    planNextHand({ seats, previous });
    expect(JSON.stringify(seats)).toBe(before);
  });
});

describe('bomb pots between hands (spec 5.5 rules 3 and 4, 5.7 rule 6)', () => {
  it('the button does not move, opted-out players are left out, and no debt changes', () => {
    const previous: BlindPositions = { button: 0, smallBlind: 1, bigBlind: 2 };
    const seats = [seat(0), seat(1), seat(2), seat(3, { isNew: true }), seat(4, { sittingIn: false })];
    const plan = planBombPotHand({ seats, previous, optedOut: [1] });
    expect(plan).toEqual({ button: 0, dealtIn: [0, 2, 3] });
    // The blind hand after the bomb pot continues from the stored positions.
    const next = planNextHand({ seats, previous });
    expect(next.positions).toEqual({ button: 1, smallBlind: 2, bigBlind: 3 });
    expect(() => planBombPotHand({ seats, previous, optedOut: [0, 1, 2] })).toThrow(EngineError);
  });
});

describe('randomised table sessions for the button and blind rules', () => {
  const modulus = 9;
  const distance = (a: number, b: number): number => (((b - a) % modulus) + modulus) % modulus;
  const strictlyBetween = (x: number, from: number, to: number): boolean => distance(from, x) > 0 && distance(from, x) < distance(from, to);

  function checkPlan(plan: NextHandPlan, seats: TableSeat[], previous: BlindPositions | null): void {
    const ins = seats.filter((s) => s.sittingIn).map((s) => s.seat).sort((a, b) => a - b);
    const dealt = plan.dealtIn.map((entry) => entry.seat);
    const { button, smallBlind, bigBlind } = plan.positions;
    expect(ins).toContain(bigBlind);
    expect(dealt).toContain(bigBlind);
    expect(dealt.length).toBeGreaterThanOrEqual(2);
    expect([...dealt, ...plan.waiting].sort((a, b) => a - b)).toEqual(ins);
    expect(new Set(dealt).size).toBe(dealt.length);
    expect(plan.button).toBe(button);
    expect(plan.bigBlindSeat).toBe(bigBlind);
    expect(plan.smallBlindSeat).toBe(dealt.includes(smallBlind) ? smallBlind : null);
    expect(smallBlind).not.toBe(bigBlind);
    // Everyone dealt in has a clean slate afterwards; everyone else keeps sitting-in status untouched.
    for (const updated of plan.seats) {
      const original = find(seats, updated.seat);
      expect(updated.sittingIn).toBe(original.sittingIn);
      if (dealt.includes(updated.seat)) {
        expect(updated).toMatchObject({ isNew: false, owesBigBlind: false, owesSmallBlind: false });
      }
      // New players are never charged, and a debt never disappears without being dealt in.
      if (updated.isNew) expect(updated.owesBigBlind || updated.owesSmallBlind).toBe(false);
      // A new player who is sitting in is dealt in this very hand, and never waits.
      if (original.isNew && original.sittingIn) expect(dealt).toContain(updated.seat);
      if (!dealt.includes(updated.seat)) {
        if (original.owesBigBlind) expect(updated.owesBigBlind).toBe(true);
        if (original.owesSmallBlind) expect(updated.owesSmallBlind).toBe(true);
      }
    }
    if (plan.freshStart || previous === null) return;

    // Rule 1: the big blind moves to the next player who is sitting in.
    const next = ins.filter((s) => s !== previous.bigBlind).sort((a, b) => distance(previous.bigBlind, a) - distance(previous.bigBlind, b))[0];
    expect(bigBlind).toBe(next);
    if (ins.length === 2) {
      expect(button).toBe(smallBlind);
      expect(ins).toContain(button);
      expect(dealt.sort((a, b) => a - b)).toEqual(ins);
      return;
    }
    // The small blind position is always the seat that was the big blind.
    expect(smallBlind).toBe(previous.bigBlind);
    // Nobody posts the big blind twice in a row.
    expect(bigBlind).not.toBe(previous.bigBlind);
    // Going clockwise from the button: small blind first, then big blind.
    expect(button).not.toBe(smallBlind);
    expect(button).not.toBe(bigBlind);
    expect(distance(button, smallBlind)).toBeLessThan(distance(button, bigBlind));
    for (const entry of plan.dealtIn) {
      const posts = entry.postLiveBigBlind || entry.postDeadSmallBlind;
      const original = find(seats, entry.seat);
      const owed = original.owesBigBlind || original.owesSmallBlind;
      if (entry.seat === bigBlind) {
        expect(posts).toBe(false);
        continue;
      }
      // Nobody but the button, the small blind, the big blind and a player who has just sat down is dealt in between the button and the big blind.
      if (entry.seat !== button && entry.seat !== smallBlind && !original.isNew) expect(strictlyBetween(entry.seat, bigBlind, button)).toBe(true);
      // A new player posts nothing extra. An indebted player gets in only by posting, and never on the button or the small blind.
      if (owed) {
        expect(original.isNew).toBe(false);
        expect(original.postToEnter).toBe(true);
        expect(strictlyBetween(entry.seat, bigBlind, button)).toBe(true);
        expect(entry.postLiveBigBlind).toBe(original.owesBigBlind);
        expect(entry.postDeadSmallBlind).toBe(original.owesSmallBlind);
      } else {
        expect(posts).toBe(false);
      }
    }
  }

  it('keeps every invariant while players come, go, sit out and return', () => {
    const random = seededRandom(57);
    let plans = 0;
    let lapped = 0;
    let freshStarts = 0;
    let posts = 0;
    for (let session = 0; session < 400; session++) {
      let seats: TableSeat[] = [];
      const waitingStreak = new Map<number, number>();
      const churn = 0.02 + random() * 0.2;
      for (let s = 0; s < modulus; s++) {
        if (random() < 0.5) seats.push(seat(s, { isNew: true, postToEnter: random() < 0.5 }));
      }
      let previous: BlindPositions | null = null;
      for (let hand = 0; hand < 150; hand++) {
        seats = seats.filter(() => random() > churn * 0.3);
        for (let s = 0; s < modulus; s++) {
          if (!seats.some((existing) => existing.seat === s) && random() < churn * 0.5) {
            seats.push(seat(s, { isNew: true, postToEnter: random() < 0.5 }));
            waitingStreak.delete(s);
          }
        }
        seats = seats.map((existing) => ({
          ...existing,
          sittingIn: existing.sittingIn ? random() > churn : random() < 0.4,
          postToEnter: random() < 0.5,
        }));
        for (const existing of seats) if (!existing.sittingIn) waitingStreak.delete(existing.seat);
        for (const key of [...waitingStreak.keys()]) if (!seats.some((existing) => existing.seat === key)) waitingStreak.delete(key);
        if (!canStartHand(seats)) continue;
        const frozen = JSON.stringify(seats);
        const plan = planNextHand({ seats, previous, firstButton: Math.floor(random() * modulus) });
        expect(JSON.stringify(seats)).toBe(frozen);
        try {
          checkPlan(plan, seats, previous);
        } catch (error) {
          throw new Error(`session ${session} hand ${hand}: ${String(error)}\nseats ${frozen}\nprevious ${JSON.stringify(previous)}\nplan ${JSON.stringify(plan)}`);
        }
        plans += 1;
        if (plan.freshStart) freshStarts += 1;
        if (previous !== null && !plan.freshStart && plan.positions.button !== previous.smallBlind && plan.dealtIn.length > 0 && seats.filter((s) => s.sittingIn).length > 2) lapped += 1;
        posts += plan.dealtIn.filter((entry) => entry.postLiveBigBlind || entry.postDeadSmallBlind).length;
        // Nobody who keeps sitting in waits for ever: the big blind reaches them within one orbit.
        for (const entry of plan.dealtIn) waitingStreak.delete(entry.seat);
        for (const waiting of plan.waiting) {
          const streak = (waitingStreak.get(waiting) ?? 0) + 1;
          waitingStreak.set(waiting, streak);
          if (streak > modulus) throw new Error(`session ${session} hand ${hand}: seat ${waiting} has waited ${streak} hands`);
        }
        seats = plan.seats;
        previous = plan.positions;
      }
    }
    expect(plans).toBeGreaterThan(30000);
    expect(lapped).toBeGreaterThan(20);
    expect(freshStarts).toBeGreaterThan(400);
    expect(posts).toBeGreaterThan(1000);
  }, 120000);
});
