import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { HandHistory, HandHistorySummary, Me, PlayerStats, TableView, WalletView } from '@poker/protocol';
import { newTable, playOut, startTestApp, type Player, type TestApp } from '../support/harness';

const BUY_IN = 10_00;

async function seatTwo(t: TestApp, a: Player, b: Player, overrides = {}): Promise<string> {
  const table = await newTable(t, a, overrides);
  await a.sit(table.id, 0, BUY_IN);
  await b.sit(table.id, 1, BUY_IN);
  await a.until(() => a.views.get(table.id)?.hand, 'the first hand');
  await b.until(() => b.views.get(table.id)?.hand, 'the first hand');
  return table.id;
}

const stacks = (view: TableView): number => view.seats.reduce((sum, s) => sum + s.stack, 0);

describe.each(['ledger', 'memory'] as const)('a cash table (%s wallet)', (walletKind) => {
  let t: TestApp;
  let alice: Player;
  let bob: Player;

  beforeAll(async () => {
    t = await startTestApp({ wallet: walletKind });
    alice = await t.player('alice');
    bob = await t.player('bob');
  });
  afterAll(async () => { await t.stop(); });

  it('deals a hand to two players, pays the pot in full and keeps the ledger in step', async () => {
    const tableId = await seatTwo(t, alice, bob);
    const mine = alice.view(tableId);
    expect(mine.me?.holeCards).toHaveLength(2);
    expect(mine.hand?.deckCommitment).toMatch(/^[0-9a-f]{64}$/);

    const done = await playOut([alice, bob], tableId, 1);
    expect(done.hand?.winners?.length).toBeGreaterThan(0);
    // No rake: every chip that went in came out.
    expect(stacks(done)).toBe(2 * BUY_IN);
    expect(done.hand!.winners!.reduce((sum, w) => sum + w.amount, 0)).toBe(done.hand!.totalPot);
    // The "rake saved" estimate: 5% of a 20-cent pot that saw a flop is one cent, credited to the winner (nobody, if the pot was split).
    const saved = await Promise.all([alice, bob].map((p) => p.api<PlayerStats>('GET', '/me/stats')));
    expect(saved.map((s) => s.hands)).toEqual([1, 1]);
    expect(saved[0]!.rakeSaved + saved[1]!.rakeSaved).toBe(done.hand!.winners!.length === 1 ? 1 : 0);

    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
    const a = await alice.api<WalletView>('GET', '/wallet');
    const b = await bob.api<WalletView>('GET', '/wallet');
    expect(a.inPlay + b.inPlay).toBe(0);
    expect(a.balance + b.balance).toBe(2 * t.config.playMoneyGrant);
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });
  });

  it('never sends one player another player\'s hole cards unless they are shown', async () => {
    const tableId = await seatTwo(t, alice, bob);
    const aliceCards = alice.view(tableId).me!.holeCards;
    const bobCards = bob.view(tableId).me!.holeCards;
    expect(aliceCards).toHaveLength(2);
    const handId = alice.view(tableId).hand!.handId;
    const before = { alice: alice.seen.length, bob: bob.seen.length };

    // Whoever acts first folds: no showdown, so nothing may be revealed.
    const done = await playOut([alice, bob], tableId, alice.view(tableId).hand!.handNumber,
      (view) => ({ type: 'table.action', tableId, handId: view.hand!.handId, action: { type: 'fold' } }));
    expect(done.hand?.winners).toHaveLength(1);

    const sentToAlice = alice.seen.slice(before.alice).join('\n');
    const sentToBob = bob.seen.slice(before.bob).join('\n');
    for (const card of bobCards) if (!aliceCards.includes(card)) expect(sentToAlice).not.toContain(`"${card}"`);
    for (const card of aliceCards) if (!bobCards.includes(card)) expect(sentToBob).not.toContain(`"${card}"`);

    // The stored history follows the same rule.
    const forAlice = await alice.api<HandHistory>('GET', `/hands/${handId}`);
    expect(forAlice.myCards).toEqual(aliceCards);
    expect(forAlice.players.find((p) => p.user.id === bob.id)?.cards).toBeNull();
    // The shuffle is kept on the server and never sent. It is the whole deck in dealing order, so with it
    // a reader could work out what a folded player held.
    const stored = (await t.db.query<{ deck_reveal: string }>('SELECT deck_reveal FROM hand_record WHERE id = $1', [handId])).rows[0]!.deck_reveal;
    const deck = stored.split(':')[1]!.match(/../g)!;
    expect(deck).toHaveLength(52);
    expect(forAlice.fairness).toEqual({ deckCommitment: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const forBob = await bob.api<HandHistory>('GET', `/hands/${handId}`);
    const everything = [JSON.stringify(forAlice), JSON.stringify(forBob), sentToAlice, sentToBob].join('\n');
    expect(everything).not.toContain('deckReveal');
    expect(everything).not.toContain(stored.split(':')[0]);
    // Not as one run of cards, and not as a list of them either.
    for (let i = 0; i + 4 <= deck.length; i += 4) {
      expect(everything).not.toContain(deck.slice(i, i + 4).join(''));
      expect(everything).not.toContain(deck.slice(i, i + 4).map((card) => `"${card}"`).join(','));
    }
    const list = await bob.api<HandHistorySummary[]>('GET', '/hands');
    expect(list.some((h) => h.handId === handId)).toBe(true);

    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
  });

  it('rejects a move from the player whose turn it is not, and an illegal bet size', async () => {
    const tableId = await seatTwo(t, alice, bob);
    const view = alice.view(tableId);
    const handId = view.hand!.handId;
    const [actor, other] = view.me?.legal ? [alice, bob] : [bob, alice];
    await actor.until(() => actor.view(tableId).me?.legal, 'the turn');
    await expect(other.send({ type: 'table.action', tableId, handId, action: { type: 'check' } })).rejects.toMatchObject({ code: 'notYourTurn' });
    await expect(actor.send({ type: 'table.action', tableId, handId, action: { type: 'raise', amount: 1 } })).rejects.toMatchObject({ code: 'illegalAction' });
    await expect(actor.send({ type: 'table.action', tableId, handId: '00000000-0000-4000-8000-000000000000', action: { type: 'fold' } })).rejects.toMatchObject({ code: 'illegalAction' });
    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
    await alice.until(() => alice.view(tableId).seats.every((s) => s.user === null), 'both seats to empty');
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });
  });

  it('acts for a player who runs out of time and sits them out', async () => {
    const tableId = await seatTwo(t, alice, bob, { actionSeconds: 1 });
    const number = alice.view(tableId).hand!.handNumber;
    const done = await alice.until(() => { const v = alice.view(tableId); return v.handsPlayed >= number ? v : null; }, 'the clock to run out', 6000);
    expect(stacks(done)).toBe(2 * BUY_IN);
    await alice.until(() => alice.view(tableId).seats.some((s) => s.status === 'sittingOut'), 'the slow player to be sat out');
    const warned = [...alice.events, ...bob.events].some((e) => e.type === 'notice' && e.text.includes('ran out of time'));
    expect(warned).toBe(true);
    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
  });

  it('folds a player who leaves in the middle of a hand and pays them what is left', async () => {
    const tableId = await seatTwo(t, alice, bob);
    const before = (await alice.api<WalletView>('GET', '/wallet')).balance;
    await alice.send({ type: 'table.leave', tableId });
    await bob.until(() => bob.view(tableId).seats[0]?.user === null, 'the seat to empty');
    const after = (await alice.api<WalletView>('GET', '/wallet')).balance;
    // Alice gets back her buy-in less at most the blind she had posted.
    expect(after).toBeGreaterThanOrEqual(before + BUY_IN - 10);
    expect(after).toBeLessThanOrEqual(before + BUY_IN);
    await bob.send({ type: 'table.leave', tableId });
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });
  });

  it('holds the seat rules: buy-in range, taken seats, funds', async () => {
    const table = await newTable(t, alice);
    await alice.send({ type: 'table.subscribe', tableId: table.id });
    await expect(alice.send({ type: 'table.sit', tableId: table.id, seat: 0, buyIn: 1 })).rejects.toMatchObject({ code: 'invalid' });
    await expect(alice.send({ type: 'table.sit', tableId: table.id, seat: 9, buyIn: BUY_IN })).rejects.toMatchObject({ code: 'invalid' });
    await alice.sit(table.id, 0, BUY_IN);
    await expect(bob.sit(table.id, 0, BUY_IN)).rejects.toMatchObject({ code: 'seatTaken' });
    await expect(alice.send({ type: 'table.sit', tableId: table.id, seat: 1, buyIn: BUY_IN })).rejects.toMatchObject({ code: 'conflict' });
    await expect(alice.send({ type: 'table.topUp', tableId: table.id, amount: 100_00 })).rejects.toMatchObject({ code: 'invalid' });
    await alice.send({ type: 'table.topUp', tableId: table.id, amount: 5_00 });
    expect(alice.view(table.id).seats[0]?.stack).toBe(BUY_IN + 5_00);
    await alice.send({ type: 'table.leave', tableId: table.id });
    expect((await alice.api<WalletView>('GET', '/wallet')).inPlay).toBe(0);
  });

  it('offers run it twice when everyone is all-in and deals two boards when all agree', async () => {
    const tableId = await seatTwo(t, alice, bob, { runItTwice: 'ask' });
    const { handNumber: number, handId } = alice.view(tableId).hand!;
    const players = [alice, bob];
    const toAct = (): Promise<Player> => alice.until(
      () => players.find((p) => { const v = p.view(tableId); return v.hand?.handId === handId && v.me?.legal; }), 'someone to act');

    // Equal stacks, heads-up: the first player moves all-in and the other calls.
    const shover = await toAct();
    await shover.send({ type: 'table.action', tableId, handId, action: { type: 'allIn' } });
    const caller = players.find((p) => p !== shover)!;
    await caller.until(() => caller.view(tableId).me?.legal, 'the caller to act');
    await caller.send({ type: 'table.action', tableId, handId, action: { type: 'call' } });

    // Both are asked. Each sees the prompt but only their own answer.
    for (const p of players) {
      const prompt = await p.until(() => p.view(tableId).hand?.runItTwice, 'the run-it-twice prompt');
      expect(prompt.seats.sort()).toEqual([0, 1]);
      expect(p.view(tableId).hand!.boards).toHaveLength(1);
    }
    await shover.send({ type: 'table.runItTwice', tableId, handId, accept: true });
    const waiting = await caller.until(() => { const r = caller.view(tableId).hand?.runItTwice; return r && r.votes[caller.view(tableId).me!.seat] === null ? r : null; }, 'the caller still to answer');
    expect(Object.values(waiting.votes).filter((v) => v !== null)).toHaveLength(0);
    await caller.send({ type: 'table.runItTwice', tableId, handId, accept: true });

    const final = await alice.until(() => { const v = alice.view(tableId); return v.hand?.handId === handId && v.hand.winners ? v : null; }, 'the result');
    expect(final.hand!.boards).toHaveLength(2);
    expect(final.hand!.boards.every((board) => board.length === 5)).toBe(true);
    expect(stacks(final)).toBe(2 * BUY_IN);
    await alice.until(() => alice.view(tableId).handsPlayed >= number, 'the hand to be recorded');
    const history = await alice.api<HandHistory>('GET', `/hands/${(await alice.api<HandHistorySummary[]>('GET', '/hands'))[0]!.handId}`);
    expect(history.boards).toHaveLength(2);
    expect(history.events.some((e) => e.kind === 'runItTwice')).toBe(true);
    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
    await alice.until(() => alice.view(tableId).seats.every((s) => s.user === null), 'both seats to empty');
    const a = await alice.api<WalletView>('GET', '/wallet');
    const b = await bob.api<WalletView>('GET', '/wallet');
    expect(a.balance + b.balance).toBe(2 * t.config.playMoneyGrant);
  });

  it('pays side pots three-handed with unequal stacks, and shows a watcher no hidden cards', async () => {
    const carol = await t.player(`carol${walletKind}`);
    const watcher = await t.player(`dana${walletKind}`);
    const players = [alice, bob, carol];
    const buyIns = [20_00, 10_00, 4_00];
    const before = (await Promise.all(players.map((p) => p.api<WalletView>('GET', '/wallet')))).reduce((sum, w) => sum + w.balance, 0);
    const table = await newTable(t, alice, { runItTwice: 'off' });
    await watcher.send({ type: 'table.subscribe', tableId: table.id });
    for (const [i, p] of players.entries()) await p.sit(table.id, i, buyIns[i]!);
    const total = buyIns.reduce((a, b) => a + b, 0);

    // Play quietly until a hand deals all three in, then everyone gets their chips in.
    let three: TableView | null = null;
    for (let n = 1; n <= 8 && !three; n += 1) {
      const start = await alice.until(() => { const v = alice.views.get(table.id); return v?.hand?.handNumber === n ? v : null; }, `hand ${n}`);
      const dealtIn = start.hand!.seats.filter((seat) => seat.inHand).length;
      // A watcher sees nobody's cards while the hand is being played.
      const seen = watcher.view(table.id);
      if (seen.hand?.handNumber === n && !seen.hand.winners) expect(seen.hand.seats.every((seat) => seat.cards === null)).toBe(true);
      expect(seen.me).toBeNull();
      const done = await playOut(players, table.id, n, dealtIn < 3 ? undefined : (view) => (
        { type: 'table.action', tableId: table.id, handId: view.hand!.handId, action: { type: view.me!.legal!.canRaise ? 'allIn' : 'call' } }));
      expect(stacks(done)).toBe(total);
      if (dealtIn === 3) three = done;
    }
    expect(three).not.toBeNull();
    const hand = three!.hand!;
    // Three different stacks all-in make a main pot and at least one side pot, and every chip is paid out.
    expect(hand.pots.length).toBeGreaterThanOrEqual(2);
    expect(hand.pots[0]!.eligibleSeats).toHaveLength(3);
    expect(hand.winners!.reduce((sum, w) => sum + w.amount, 0)).toBe(hand.totalPot);
    // Nobody can win more from the shortest stack than it put in: the short stack's best case is three times its chips.
    const short = hand.winners!.filter((w) => w.seat === 2).reduce((sum, w) => sum + w.amount, 0);
    expect(short).toBeLessThanOrEqual(3 * hand.seats.find((seat) => seat.seat === 2)!.committed);
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });

    for (const p of players) await p.send({ type: 'table.leave', tableId: table.id }).catch(() => undefined); // a busted player may already be out
    await alice.until(() => alice.view(table.id).seats.every((seat) => seat.user === null), 'every seat to empty');
    const after = (await Promise.all(players.map((p) => p.api<WalletView>('GET', '/wallet'))));
    expect(after.reduce((sum, w) => sum + w.inPlay, 0)).toBe(0);
    expect(after.reduce((sum, w) => sum + w.balance, 0)).toBe(before);
  });

  it('deals four cards at an Omaha table and plays bomb pots on schedule', async () => {
    const tableId = await seatTwo(t, alice, bob, { game: 'PLO4', bombPot: { enabled: true, everyHands: 2, anteBigBlinds: 2 } });
    expect(alice.view(tableId).me?.holeCards).toHaveLength(4);
    expect(alice.view(tableId).hand?.isBombPot).toBe(false);
    await playOut([alice, bob], tableId, 1);
    const second = await alice.until(() => { const v = alice.view(tableId); return v.hand?.handNumber === 2 ? v : null; }, 'the second hand');
    expect(second.hand?.isBombPot).toBe(true);
    expect(second.hand?.totalPot).toBe(2 * 2 * 10);
    await playOut([alice, bob], tableId, 2);
    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
    await alice.until(() => alice.view(tableId).seats.every((s) => s.user === null), 'both seats to empty');
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });
  });

  it('deals a player who sits down during a hand into the very next hand, with nothing to post', async () => {
    const cara = await t.player(`cara${walletKind}`);
    const nina = await t.player(`nina${walletKind}`);
    const regulars = [alice, bob, cara];
    const table = await newTable(t, alice, { runItTwice: 'off' });
    const tableId = table.id;
    for (const [i, p] of regulars.entries()) await p.sit(tableId, i, BUY_IN);

    // Play until all three are in a hand with the button on seat 1: small blind seat 2, big blind seat 0.
    // The next hand then has button 2, small blind 0, big blind 1, so seat 4 is on no blind and not past the big blind:
    // the place where a newcomer used to be made to wait.
    let live = await alice.until(() => { const h = alice.views.get(tableId)?.hand; return h && !h.winners ? h : null; }, 'a hand');
    for (let guard = 0; live.seats.length !== 3 || live.buttonSeat !== 1; guard += 1) {
      expect(guard).toBeLessThan(8);
      const number = live.handNumber;
      await playOut(regulars, tableId, number);
      live = await alice.until(() => { const h = alice.views.get(tableId)?.hand; return h && h.handNumber > number && !h.winners ? h : null; }, 'the next hand');
    }

    await nina.sit(tableId, 4, BUY_IN);
    const seated = await nina.until(() => (nina.views.get(tableId)?.seats[4]?.user ? nina.view(tableId) : null), 'the seat');
    // In her seat while the hand plays without her: in the next hand, not waiting for the big blind.
    expect(seated.seats[4]).toMatchObject({ waiting: true, waitingForBigBlind: false });
    expect(seated.me?.holeCards ?? []).toHaveLength(0);

    await playOut(regulars, tableId, live.handNumber);
    const next = await nina.until(() => { const v = nina.views.get(tableId); return v?.hand && v.hand.handNumber === live.handNumber + 1 ? v : null; }, 'the hand after');
    expect(next.me?.holeCards).toHaveLength(2);
    expect(next.seats[4]).toMatchObject({ waiting: false, waitingForBigBlind: false, stack: BUY_IN });
    expect(next.hand!.buttonSeat).toBe(2);
    // Nothing was taken from her, and the only money in is the two ordinary blinds.
    expect(next.hand!.seats.find((s) => s.seat === 4)).toMatchObject({ inHand: true, committed: 0 });
    expect(next.hand!.seats.reduce((sum, s) => sum + s.committed, 0)).toBe(table.config.smallBlind + table.config.bigBlind);

    for (const p of [...regulars, nina]) await p.send({ type: 'table.leave', tableId });
    await alice.until(() => alice.view(tableId).seats.every((s) => s.user === null), 'the seats to empty');
    expect(await t.wallet.reconcile(t.app.tables.totals())).toEqual({ ok: true, problems: [] });
  });

  it('logs nothing unexpected', () => {
    expect(t.errors).toEqual([]);
  });
});

describe('who may sit', () => {
  let t: TestApp;
  beforeAll(async () => { t = await startTestApp({ config: { maxTablesPerPlayer: 1 } }); });
  afterAll(async () => { await t.stop(); });

  it('refuses a player in a state that is switched off, and removes seated players when a state is switched off', async () => {
    const carol = await t.player('carol', 'CA');
    const wade = await t.player('wade', 'WA');
    const table = await newTable(t, carol);
    await expect(wade.sit(table.id, 1, BUY_IN)).rejects.toMatchObject({ code: 'notEligible' });
    await carol.sit(table.id, 0, BUY_IN);

    await t.api('POST', '/admin/api/states/CA', { enabled: false }, { 'x-admin-token': t.config.adminToken });
    await carol.until(() => carol.view(table.id).seats[0]?.user === null, 'carol to be removed');
    expect((await carol.api<WalletView>('GET', '/wallet')).balance).toBe(t.config.playMoneyGrant);
    expect((await carol.api<Me>('GET', '/me')).eligibility.canPlay).toBe(false);
    await t.api('POST', '/admin/api/states/CA', { enabled: true }, { 'x-admin-token': t.config.adminToken });
    await expect(t.api('POST', '/admin/api/states/CA', { enabled: false })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('caps how many tables one player can sit at', async () => {
    const dana = await t.player('dana');
    const one = await newTable(t, dana);
    const two = await newTable(t, dana);
    await dana.sit(one.id, 0, BUY_IN);
    await expect(dana.sit(two.id, 0, BUY_IN)).rejects.toMatchObject({ code: 'tableLimit' });
    await dana.send({ type: 'table.leave', tableId: one.id });
    await dana.sit(two.id, 0, BUY_IN);
  });

  it('takes a suspended player off the table and returns their chips', async () => {
    const erin = await t.player('erin');
    const table = await newTable(t, erin);
    await erin.sit(table.id, 0, BUY_IN);
    await t.api('POST', `/admin/api/users/${erin.id}/suspend`, { reason: 'test' }, { 'x-admin-token': t.config.adminToken });
    await erin.until(() => erin.view(table.id).seats[0]?.user === null, 'erin to be removed');
    await expect(erin.send({ type: 'table.sit', tableId: table.id, seat: 0, buyIn: BUY_IN })).rejects.toMatchObject({ code: 'suspended' });
    expect(t.errors).toEqual([]);
  });
});

describe('reactions at the table', () => {
  let t: TestApp;
  let alice: Player;
  let bob: Player;
  let carol: Player;
  let tableId: string;
  const emotes = (p: Player) => p.events.filter((e) => e.type === 'table.emote');

  beforeAll(async () => {
    t = await startTestApp();
    alice = await t.player('alice');
    bob = await t.player('bob');
    carol = await t.player('carol');
    tableId = await seatTwo(t, alice, bob);
    await carol.send({ type: 'table.subscribe', tableId });
  });
  afterAll(async () => { await t.stop(); });

  it('shows a reaction over the sender\'s seat to everyone watching', async () => {
    await alice.send({ type: 'table.emote', tableId, emote: 'bear' });
    const seen = await carol.until(() => emotes(carol).at(-1), 'the reaction');
    expect(seen).toEqual({ type: 'table.emote', tableId, seat: 0, emote: 'bear' });
  });

  it('sends something across the table to another seated player', async () => {
    await alice.send({ type: 'table.emote', tableId, emote: 'snowball', target: 1 });
    const seen = await bob.until(() => emotes(bob).find((e) => e.type === 'table.emote' && e.target === 1), 'the snowball');
    expect(seen).toEqual({ type: 'table.emote', tableId, seat: 0, emote: 'snowball', target: 1 });
  });

  it('refuses a throw at an empty seat, at yourself, or of something that is not a throw, and a reaction from someone not seated', async () => {
    await expect(alice.send({ type: 'table.emote', tableId, emote: 'snowball', target: 4 })).rejects.toMatchObject({ code: 'invalid' });
    await expect(alice.send({ type: 'table.emote', tableId, emote: 'snowball', target: 0 })).rejects.toMatchObject({ code: 'invalid' });
    await expect(alice.send({ type: 'table.emote', tableId, emote: 'gg', target: 1 })).rejects.toMatchObject({ code: 'invalid' });
    await expect(alice.send({ type: 'table.emote', tableId, emote: 'snowball' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(carol.send({ type: 'table.emote', tableId, emote: 'gg' })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('leaves the hand untouched: a reaction never changes the table', async () => {
    const before = alice.view(tableId);
    await bob.send({ type: 'table.emote', tableId, emote: 'fish', target: 0 });
    await alice.until(() => emotes(alice).find((e) => e.type === 'table.emote' && e.emote === 'fish'), 'the fish');
    const after = alice.view(tableId);
    expect(after.hand?.handId).toBe(before.hand?.handId);
    expect(after.hand?.totalPot).toBe(before.hand?.totalPot);
    expect(stacks(after)).toBe(stacks(before));
  });
});
