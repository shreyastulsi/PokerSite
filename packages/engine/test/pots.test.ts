import { describe, expect, it } from 'vitest';
import { buildPots, splitAmongWinners, splitByBoards } from '../src/index';
import { eventsOf, netOf, play, riggedDeck, stacks, start } from './helpers';

describe('side-pot construction (spec 5.2)', () => {
  it('spec example: A all-in 200, B all-in 500, C calls 500, D folded after 100', () => {
    const pots = buildPots(
      [
        { seat: 0, contributed: 200, folded: false },
        { seat: 1, contributed: 500, folded: false },
        { seat: 2, contributed: 500, folded: false },
        { seat: 3, contributed: 100, folded: true },
      ],
      0,
    );
    expect(pots).toEqual([
      { index: 0, amount: 700, eligible: [0, 1, 2] },
      { index: 1, amount: 600, eligible: [1, 2] },
    ]);
  });

  it('three all-ins of different sizes make three pots', () => {
    const pots = buildPots(
      [
        { seat: 0, contributed: 100, folded: false },
        { seat: 1, contributed: 250, folded: false },
        { seat: 2, contributed: 600, folded: false },
        { seat: 3, contributed: 600, folded: false },
        { seat: 4, contributed: 40, folded: true },
      ],
      0,
    );
    expect(pots).toEqual([
      { index: 0, amount: 440, eligible: [0, 1, 2, 3] },
      { index: 1, amount: 450, eligible: [1, 2, 3] },
      { index: 2, amount: 700, eligible: [2, 3] },
    ]);
    expect(pots.reduce((sum, pot) => sum + pot.amount, 0)).toBe(100 + 250 + 600 + 600 + 40);
  });

  it('dead money goes into the main pot', () => {
    const pots = buildPots(
      [
        { seat: 0, contributed: 50, folded: false },
        { seat: 1, contributed: 200, folded: false },
        { seat: 2, contributed: 200, folded: false },
      ],
      15,
    );
    expect(pots).toEqual([
      { index: 0, amount: 165, eligible: [0, 1, 2] },
      { index: 1, amount: 300, eligible: [1, 2] },
    ]);
  });

  it("a folded player's chips above the last caller stay in the top pot", () => {
    // Seat 1 bet 50 and folded to a raise; seat 2 called all-in for 30; seat 0 raised to 100 and got 50 back.
    const pots = buildPots(
      [
        { seat: 0, contributed: 50, folded: false },
        { seat: 1, contributed: 50, folded: true },
        { seat: 2, contributed: 30, folded: false },
      ],
      0,
    );
    expect(pots).toEqual([
      { index: 0, amount: 90, eligible: [0, 2] },
      { index: 1, amount: 40, eligible: [0] },
    ]);
  });

  it('equal contributions make a single pot', () => {
    expect(
      buildPots(
        [
          { seat: 3, contributed: 80, folded: false },
          { seat: 1, contributed: 80, folded: false },
        ],
        0,
      ),
    ).toEqual([{ index: 0, amount: 160, eligible: [1, 3] }]);
  });
});

describe('odd chip (spec 5.3)', () => {
  it('leftover cents go one each clockwise from the first winner left of the button', () => {
    expect(splitAmongWinners(25, [0, 2], 0)).toEqual([
      { seat: 2, amount: 13, oddCents: 1 },
      { seat: 0, amount: 12, oddCents: 0 },
    ]);
    expect(splitAmongWinners(25, [0, 2], 2)).toEqual([
      { seat: 0, amount: 13, oddCents: 1 },
      { seat: 2, amount: 12, oddCents: 0 },
    ]);
    expect(splitAmongWinners(20, [1, 4, 7], 4)).toEqual([
      { seat: 7, amount: 7, oddCents: 1 },
      { seat: 1, amount: 7, oddCents: 1 },
      { seat: 4, amount: 6, oddCents: 0 },
    ]);
    expect(splitAmongWinners(30, [1, 4, 7], 4).map((share) => share.amount)).toEqual([10, 10, 10]);
    // The button can be an empty seat.
    expect(splitAmongWinners(11, [1, 8], 5)[0]).toEqual({ seat: 8, amount: 6, oddCents: 1 });
  });

  it('with two boards the pot is halved and the odd cent goes to the first board', () => {
    expect(splitByBoards(25, 1)).toEqual([25]);
    expect(splitByBoards(25, 2)).toEqual([13, 12]);
    expect(splitByBoards(24, 2)).toEqual([12, 12]);
    expect(splitByBoards(1, 2)).toEqual([1, 0]);
  });

  it('in a real hand: a 25-cent pot split two ways gives the odd cent to the first winner left of the button', () => {
    // Both remaining players play the royal flush on the board.
    const deck = riggedDeck(0, { 0: '2c 3d', 1: '4c 5d', 2: '6c 7d' }, 'As Ks Qs Js Ts');
    const state = play(
      start({ seats: stacks(1000, 1000, 1000), button: 0, deck }),
      '0 call', '1 fold', '2 check',
      '2 check', '0 check', '2 check', '0 check', '2 check', '0 check',
    );
    expect(state.result?.pots).toEqual([{ index: 0, amount: 25, eligible: [0, 2] }]);
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 2, amount: 13, oddCents: 1 },
      { pot: 0, board: 0, seat: 0, amount: 12, oddCents: 0 },
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([2, -5, 3]);
  });
});

describe('side pots in real hands', () => {
  it('several all-ins: each pot goes to the best hand eligible for it', () => {
    // Button seat 3. Seat 0 is the small blind (500), seat 1 the big blind (2000), seat 2 (1500), seat 3 (200).
    // Best hand: seat 3 (aces), then seat 0 (kings), then seat 1 (queens).
    const deck = riggedDeck(3, { 0: 'Kd Kc', 1: 'Qd Qc', 2: '7d 2c', 3: 'As Ah' }, '3s 4h 9d Jc 8s');
    const pre = start({ seats: stacks(500, 2000, 1500, 200), button: 3, deck });
    const state = play(pre, '2 raise 100', '3 allIn', '0 allIn', '1 call', '2 fold');
    expect(state.phase).toBe('complete');
    expect(state.result?.pots).toEqual([
      { index: 0, amount: 700, eligible: [0, 1, 3] },
      { index: 1, amount: 600, eligible: [0, 1] },
    ]);
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 3, amount: 700, oddCents: 0 },
      { pot: 1, board: 0, seat: 0, amount: 600, oddCents: 0 },
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2), netOf(state, 3)]).toEqual([100, -500, -100, 500]);
    expect(state.seats.map((seat) => seat.stack)).toEqual([600, 1500, 1400, 700]);
  });

  it('the short stack with the worst hand wins nothing; the big stack with the best hand wins everything', () => {
    const deck = riggedDeck(3, { 0: 'Kd Kc', 1: 'As Ah', 2: '7d 2c', 3: 'Qd Qc' }, '3s 4h 9d Jc 8s');
    const pre = start({ seats: stacks(500, 2000, 1500, 200), button: 3, deck });
    const state = play(pre, '2 raise 100', '3 allIn', '0 allIn', '1 call', '2 fold');
    expect(state.result?.awards.map((award) => [award.pot, award.seat, award.amount])).toEqual([
      [0, 1, 700],
      [1, 1, 600],
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2), netOf(state, 3)]).toEqual([-500, 800, -100, -200]);
  });

  it('a tie in the main pot is split while the side pot goes to one player', () => {
    // Seats 0 and 3 both hold ace-king and tie for the main pot; seat 0 beats seat 1 for the side pot.
    const deck = riggedDeck(3, { 0: 'Ad Kc', 1: 'Qd Qc', 2: '7d 2c', 3: 'As Kh' }, 'Ah Kd 9d 4c 8s');
    const pre = start({ seats: stacks(500, 2000, 1500, 200), button: 3, deck });
    const state = play(pre, '2 raise 100', '3 allIn', '0 allIn', '1 call', '2 fold');
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 0, amount: 350, oddCents: 0 },
      { pot: 0, board: 0, seat: 3, amount: 350, oddCents: 0 },
      { pot: 1, board: 0, seat: 0, amount: 600, oddCents: 0 },
    ]);
  });

  it('the uncalled part of an all-in is returned before the cards are run out', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, '3s 4h 9d Jc 8s');
    const state = play(start({ seats: stacks(1000, 300), button: 0, deck }), '0 allIn', '1 call');
    const kinds = state.events.map((event) => event.type);
    expect(kinds.indexOf('uncalled_returned')).toBeLessThan(kinds.indexOf('street'));
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 700 }]);
    expect(state.result?.pots).toEqual([{ index: 0, amount: 600, eligible: [0, 1] }]);
    expect(state.seats.map((seat) => seat.stack)).toEqual([1300, 0]);
    expect(state.result?.seats[0]).toMatchObject({ invested: 300, returned: 700, won: 600, net: 300 });
  });

  it("a folded player's chips stay in the pots they reached", () => {
    // Flop: seat 1 bets 50, seat 2 calls all-in for 30, seat 0 raises to 150, seat 1 folds.
    const deck = riggedDeck(0, { 0: 'As Ah', 1: '7d 2c', 2: 'Kd Kc' }, '3s 4h 9d Jc 8s');
    const flop = play(start({ seats: stacks(1000, 1000, 40), button: 0, deck }), '0 call', '1 call', '2 check');
    const state = play(flop, '1 bet 50', '2 allIn', '0 raise 150', '1 fold');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 100 }]);
    expect(state.result?.pots).toEqual([
      { index: 0, amount: 120, eligible: [0, 2] },
      { index: 1, amount: 40, eligible: [0] },
    ]);
    // The pot only seat 0 can win is awarded without a board.
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 0, amount: 120, oddCents: 0 },
      { pot: 1, board: null, seat: 0, amount: 40, oddCents: 0 },
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([100, -60, -40]);
  });
});
