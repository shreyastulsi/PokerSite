import { describe, expect, it } from 'vitest';
import { EngineError, applyAction, awaiting, createDeck, legalActions, redactEvents, timeoutAction, viewFor } from '../src/index';
import type { HandConfig, HandState, RunItTwicePreference, SeatInput } from '../src/index';
import { NLH, eventsOf, netOf, play, riggedDeck, stacks, start } from './helpers';

const RIT: HandConfig = { ...NLH, runItTwice: { mode: 'prompt' } };

function withPrefs(prefs: RunItTwicePreference[], stack = 500): SeatInput[] {
  return prefs.map((runItTwice, seat) => ({ seat, stack, runItTwice }));
}

/** Heads-up, all-in on the flop. Seat 0 holds aces, seat 1 kings. Community cards come from `community`. */
function allInOnFlop(community: string, config: HandConfig = RIT, seats: SeatInput[] = stacks(500, 500)): HandState {
  const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, community);
  return play(start({ config, seats, button: 0, deck }), '0 call', '1 check', '1 allIn', '0 call');
}

describe('run-it-twice (spec 5.6)', () => {
  it('betting closed with cards to come: hands are turned face up, then the players are asked', () => {
    const state = allInOnFlop('3s 4h 9d Jc 8s Kh 2d');
    expect(state.phase).toBe('rit_prompt');
    expect(state.toAct).toBeNull();
    expect(legalActions(state)).toBeNull();
    expect(awaiting(state)).toEqual({ type: 'rit', seats: [0, 1] });
    const kinds = state.events.map((event) => event.type);
    expect(kinds.slice(-3)).toEqual(['show', 'show', 'rit_prompt']);
    expect(eventsOf(state, 'show').map((event) => [event.seat, event.reason])).toEqual([
      [1, 'all_in'],
      [0, 'all_in'],
    ]);
    expect(eventsOf(state, 'rit_prompt')).toEqual([{ type: 'rit_prompt', seats: [0, 1] }]);
    // Nothing more has been dealt yet.
    expect(state.boards).toEqual([['3s', '4h', '9d']]);
    expect(viewFor(state, 'spectator').ritPrompt).toEqual({ seats: [0, 1] });
  });

  it('twice only if every live player says twice: two run-outs from the same deck, each for half of the pot', () => {
    // Run 1: Jc 8s (aces hold). Run 2: Kh 2d (kings make a set).
    const prompt = allInOnFlop('3s 4h 9d Jc 8s Kh 2d');
    const first = play(prompt, '0 twice');
    expect(first.phase).toBe('rit_prompt');
    expect(awaiting(first)).toEqual({ type: 'rit', seats: [1] });
    const state = play(first, '1 twice');
    expect(state.phase).toBe('complete');
    expect(state.runs).toBe(2);
    expect(eventsOf(state, 'rit_result')).toEqual([{ type: 'rit_result', runs: 2 }]);
    // The flop is shared; the first run takes the next cards, the second run the cards after those.
    expect(state.boards).toEqual([
      ['3s', '4h', '9d', 'Jc', '8s'],
      ['3s', '4h', '9d', 'Kh', '2d'],
    ]);
    expect(eventsOf(state, 'street').slice(1).map((e) => [e.street, e.board, e.cards])).toEqual([
      ['turn', 0, ['Jc']],
      ['river', 0, ['8s']],
      ['turn', 1, ['Kh']],
      ['river', 1, ['2d']],
    ]);
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 0, amount: 500, oddCents: 0 },
      { pot: 0, board: 1, seat: 1, amount: 500, oddCents: 0 },
    ]);
    expect([netOf(state, 0), netOf(state, 1)]).toEqual([0, 0]);
    expect(state.result?.runs).toBe(2);
    expect(state.result?.shown[0]?.hands).toHaveLength(2);
  });

  it('winning both runs takes the whole pot', () => {
    const state = play(allInOnFlop('3s 4h 9d Jc 8s Qh 2d'), '0 twice', '1 twice');
    expect(state.result?.awards.map((award) => [award.board, award.seat, award.amount])).toEqual([
      [0, 0, 500],
      [1, 0, 500],
    ]);
    expect([netOf(state, 0), netOf(state, 1)]).toEqual([500, -500]);
  });

  it('any "once" settles it at once: a single run-out', () => {
    const state = play(allInOnFlop('3s 4h 9d Jc 8s Kh 2d'), '1 once');
    expect(state.phase).toBe('complete');
    expect(state.runs).toBe(1);
    expect(eventsOf(state, 'rit_result')).toEqual([{ type: 'rit_result', runs: 1 }]);
    expect(state.boards).toEqual([['3s', '4h', '9d', 'Jc', '8s']]);
    expect([netOf(state, 0), netOf(state, 1)]).toEqual([500, -500]);

    const afterTwice = play(allInOnFlop('3s 4h 9d Jc 8s Kh 2d'), '0 twice', '1 once');
    expect(afterTwice.runs).toBe(1);
  });

  it('silence means once: the timeout action answers "once" for the platform', () => {
    const prompt = allInOnFlop('3s 4h 9d Jc 8s Kh 2d');
    const action = timeoutAction(prompt);
    expect(action).toEqual({ type: 'ritChoice', seat: 0, twice: false, by: 'platform', reason: 'timeout' });
    const state = applyAction(prompt, action as NonNullable<typeof action>).state;
    expect(state.phase).toBe('complete');
    expect(state.runs).toBe(1);
    expect(eventsOf(state, 'rit_choice')).toEqual([
      { type: 'rit_choice', seat: 0, twice: false, by: 'platform', reason: 'timeout' },
    ]);
    // After one player said twice, the timeout answers for the one still pending.
    const waiting = play(prompt, '0 twice');
    expect(timeoutAction(waiting)).toMatchObject({ seat: 1, twice: false });
  });

  it('standing preferences answer automatically', () => {
    const never = allInOnFlop('3s 4h 9d Jc 8s Kh 2d', RIT, withPrefs(['ask', 'never']));
    expect(never.phase).toBe('complete');
    expect(never.runs).toBe(1);
    expect(eventsOf(never, 'rit_prompt')).toEqual([]);
    expect(eventsOf(never, 'rit_result')).toEqual([{ type: 'rit_result', runs: 1 }]);

    const always = allInOnFlop('3s 4h 9d Jc 8s Kh 2d', RIT, withPrefs(['always', 'always']));
    expect(always.phase).toBe('complete');
    expect(always.runs).toBe(2);
    expect(eventsOf(always, 'rit_prompt')).toEqual([]);

    const mixed = allInOnFlop('3s 4h 9d Jc 8s Kh 2d', RIT, withPrefs(['always', 'ask']));
    expect(mixed.phase).toBe('rit_prompt');
    expect(awaiting(mixed)).toEqual({ type: 'rit', seats: [1] });
    expect(() => applyAction(mixed, { type: 'ritChoice', seat: 0, twice: true })).toThrow(/not asked/);
    expect(play(mixed, '1 twice').runs).toBe(2);
  });

  it('is not offered when the table has it off, or when no card is still to come', () => {
    const off = allInOnFlop('3s 4h 9d Jc 8s Kh 2d', NLH);
    expect(off.phase).toBe('complete');
    expect(eventsOf(off, 'rit_prompt')).toEqual([]);
    expect(eventsOf(off, 'rit_result')).toEqual([]);

    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, '3s 4h 9d Jc 8s');
    const river = play(
      start({ config: RIT, seats: stacks(500, 500), button: 0, deck }),
      '0 call', '1 check', '1 check', '0 check', '1 check', '0 check', '1 allIn', '0 call',
    );
    expect(river.phase).toBe('complete');
    expect(eventsOf(river, 'rit_prompt')).toEqual([]);
    expect(river.runs).toBe(1);
  });

  it('all-in before the flop: each run gets its own five cards', () => {
    const deck = createDeck();
    const state = play(start({ config: RIT, seats: stacks(500, 500), button: 0, deck }), '0 allIn', '1 call', '0 twice', '1 twice');
    expect(state.boards).toEqual([deck.slice(4, 9), deck.slice(9, 14)]);
    expect(state.deckPos).toBe(14);
  });

  it('all-in on the turn: the two runs share four cards', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, '3s 4h 9d Jc 8s Kh');
    const turn = play(start({ config: RIT, seats: stacks(500, 500), button: 0, deck }), '0 call', '1 check', '1 check', '0 check');
    const state = play(turn, '1 allIn', '0 call', '0 twice', '1 twice');
    expect(state.boards).toEqual([
      ['3s', '4h', '9d', 'Jc', '8s'],
      ['3s', '4h', '9d', 'Jc', 'Kh'],
    ]);
    expect([netOf(state, 0), netOf(state, 1)]).toEqual([0, 0]);
  });

  it('every pot, main and side, is halved separately, and an odd cent goes to the first run', () => {
    // Seat 2 is short (151). Seat 0 aces, seat 1 kings, seat 2 queens.
    // Run 1: Jc 8s, aces win everything. Run 2: Qh Qs, seat 2 makes quads and wins its half of the main pot;
    // seat 0 still beats seat 1 for the side pot.
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc', 2: 'Qd Qc' }, '3s 4h 9d Jc 8s Qh Qs');
    const pre = start({ config: RIT, seats: stacks(500, 500, 151), button: 0, deck });
    const prompt = play(pre, '0 allIn', '1 allIn', '2 allIn');
    expect(prompt.phase).toBe('rit_prompt');
    expect(awaiting(prompt)).toEqual({ type: 'rit', seats: [0, 1, 2] });
    const state = play(prompt, '2 twice', '0 twice', '1 twice');
    expect(state.result?.pots).toEqual([
      { index: 0, amount: 453, eligible: [0, 1, 2] },
      { index: 1, amount: 698, eligible: [0, 1] },
    ]);
    expect(state.result?.awards).toEqual([
      { pot: 0, board: 0, seat: 0, amount: 227, oddCents: 0 },
      { pot: 0, board: 1, seat: 2, amount: 226, oddCents: 0 },
      { pot: 1, board: 0, seat: 0, amount: 349, oddCents: 0 },
      { pot: 1, board: 1, seat: 0, amount: 349, oddCents: 0 },
    ]);
    expect([netOf(state, 0), netOf(state, 1), netOf(state, 2)]).toEqual([425, -500, 75]);
  });

  it('the one player with chips behind is asked too', () => {
    const deck = riggedDeck(0, { 0: 'As Ah', 1: 'Kd Kc' }, '3s 4h 9d Jc 8s Kh 2d');
    const state = play(start({ config: RIT, seats: stacks(5000, 500), button: 0, deck }), '0 raise 5000', '1 call');
    expect(state.phase).toBe('rit_prompt');
    expect(eventsOf(state, 'uncalled_returned')).toEqual([{ type: 'uncalled_returned', seat: 0, amount: 4500 }]);
    expect(awaiting(state)).toEqual({ type: 'rit', seats: [0, 1] });
  });

  it("a player's answer is hidden from the others until the result", () => {
    const first = play(allInOnFlop('3s 4h 9d Jc 8s Kh 2d'), '0 twice');
    expect(viewFor(first, 0).you?.ritChoice).toBe('twice');
    expect(viewFor(first, 1).you?.ritChoice).toBe('pending');
    const forOpponent = JSON.stringify([viewFor(first, 1), redactEvents(first.events, 1)]);
    const forSpectator = JSON.stringify([viewFor(first, 'spectator'), redactEvents(first.events, 'spectator')]);
    expect(forOpponent).not.toContain('rit_choice');
    expect(forSpectator).not.toContain('rit_choice');
    expect(forOpponent).not.toContain('answers');
    expect(redactEvents(first.events, 0).some((event) => event.type === 'rit_choice')).toBe(true);
    // The prompt itself still lists everyone who was asked.
    expect(viewFor(first, 1).ritPrompt).toEqual({ seats: [0, 1] });
  });

  it('rejects answers from the wrong seat, repeated answers and betting during the prompt', () => {
    const prompt = allInOnFlop('3s 4h 9d Jc 8s Kh 2d');
    const code = (fn: () => unknown): string => {
      try {
        fn();
      } catch (error) {
        return error instanceof EngineError ? error.code : 'other';
      }
      return 'none';
    };
    expect(code(() => applyAction(prompt, { type: 'ritChoice', seat: 5, twice: true }))).toBe('unknown_seat');
    expect(code(() => applyAction(prompt, { type: 'check', seat: 0 }))).toBe('wrong_phase');
    const once = play(prompt, '0 twice');
    expect(code(() => applyAction(once, { type: 'ritChoice', seat: 0, twice: true }))).toBe('illegal_action');
    expect(code(() => applyAction(prompt, { type: 'ritChoice', seat: 0, twice: 'yes' as unknown as boolean }))).toBe('invalid_action');
  });

  it('works for pot-limit Omaha and single-board bomb pots too', () => {
    const config: HandConfig = { game: 'PLO4', blinds: { sbCents: 5, bbCents: 10 }, runItTwice: { mode: 'prompt' }, bombPot: { anteBb: 5, boards: 1 } };
    const state = start({ config, seats: stacks(50, 50, 50), button: 0, bombPot: true, deck: createDeck() });
    // Everyone is all-in on the ante: nothing dealt yet, all three asked.
    expect(state.phase).toBe('rit_prompt');
    expect(state.boards).toEqual([[]]);
    const done = play(state, '0 twice', '1 twice', '2 twice');
    expect(done.boards.map((board) => board.length)).toEqual([5, 5]);
    expect(done.boards[0]?.some((card) => done.boards[1]?.includes(card))).toBe(false);
  });
});
