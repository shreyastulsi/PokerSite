import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Card, GroupDetail, HandHistoryEvent, SharedHand, ShareHandResult, StoryFeed, StoryItem, StoryTray, TableSummary, TableView } from '@poker/protocol';
import { defaultTableConfig } from '../../src/config';
import { playOut, startTestApp, testConfig, type Command, type Player, type TestApp } from '../support/harness';

/**
 * SECURITY (hole cards). Posted and shared hands, checked against real hands played through the server.
 *
 * The founders' rule: a posted hand shows cards exactly as real poker would: cards shown at showdown, cards a
 * player chose to show, and the poster's own. So the test's yardstick is what the poster's own phone was sent
 * at the table while the hand was played (their cards, the board, hands turned face up). Every response made
 * from a posted hand is turned to text and searched for every other card of the deck. Hold'em and Omaha, folds,
 * a showdown where the loser mucks, all-in run-outs, a board run twice and a hand shown by choice are all in.
 */

const RANKS = '23456789TJQKA';
const DECK: Card[] = [...RANKS].flatMap((r) => [...'cdhs'].map((s) => `${r}${s}`));
const ANY_CARD = /"[2-9TJQKA][cdhs]"/;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** A full deck that starts with the given cards. */
const deckWith = (first: Card[]): Card[] => [...first, ...DECK.filter((card) => !first.includes(card))];

interface Truth {
  handId: string; tableId: string; game: string; salt: string; deck: Card[]; boards: Card[][]; events: HandHistoryEvent[]; bigBlind: number; totalPot: number;
  players: { seat: number; user: { id: string }; cards: Card[]; shown: boolean; startStack: number; net: number }[];
}
interface Played { truth: Truth; players: Player[] }

describe('posted and shared hands never show a card that was not shown at the table', () => {
  let t: TestApp;
  let vera: Player; let otto: Player; let ines: Player;   // play the hands, friends of each other, all in the club
  let gus: Player;        // in the club and a friend of all three; never at a table
  let una: Player;        // a friend of all three, not in the club
  let sid: Player;        // nobody's friend, not in the club
  let clubId: string;
  const hands: Played[] = [];
  /** The cards each player's phone was sent for each hand, from the table views they received. */
  const sawAtTable = new Map<string, Set<Card>>();
  const parsed = new Map<Player, number>();
  /** Every body returned for a posted hand, with what it was checked against, for the whole-run checks at the end. */
  const responses: string[] = [];
  const names = new Map<string, { username: string; displayName: string }>();
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const befriend = (a: Player, b: Player) => t.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, admin());

  function readViews(players: Player[]): void {
    for (const p of players) {
      for (let i = parsed.get(p) ?? 0; i < p.seen.length; i += 1) {
        const view = (JSON.parse(p.seen[i]!) as { table: TableView }).table;
        if (!view.hand) continue;
        const key = `${p.id}:${view.hand.handId}`;
        const cards = sawAtTable.get(key) ?? new Set<Card>();
        [...(view.me?.holeCards ?? []), ...view.hand.boards.flat(), ...view.hand.seats.flatMap((s) => s.cards ?? [])].forEach((card) => cards.add(card));
        sawAtTable.set(key, cards);
      }
      parsed.set(p, p.seen.length);
    }
  }

  async function truthOf(handId: string): Promise<Truth> {
    const row = (await t.db.query<Record<string, unknown>>('SELECT * FROM hand_record WHERE id = $1', [handId])).rows[0]!;
    const [salt, order] = (row.deck_reveal as string).split(':');
    return {
      handId, tableId: row.table_id as string, game: row.game as string, salt: salt!, deck: order!.match(/../g)!, boards: row.boards as Card[][],
      events: row.events as HandHistoryEvent[], bigBlind: Number(row.big_blind), totalPot: Number(row.total_pot), players: row.players as Truth['players'],
    };
  }

  async function openTable(name: string, overrides: Record<string, unknown>): Promise<string> {
    const table = await vera.api<TableSummary>('POST', `/groups/${clubId}/tables`, {
      ...defaultTableConfig(t.config), name, actionSeconds: 20, smallBlind: 10, bigBlind: 20, minBuyIn: 400, maxBuyIn: 4000, runItTwice: 'off', ...overrides,
    });
    return table.id;
  }

  /** Play hands at a table until `count` are done. Returns them in order. */
  async function play(tableId: string, players: Player[], count: number, choose?: (view: TableView, player: Player) => Command | null, before?: (n: number) => void): Promise<Played[]> {
    const out: Played[] = [];
    const first = players[0]!;
    for (let n = (first.views.get(tableId)?.handsPlayed ?? 0) + 1; out.length < count; n += 1) {
      before?.(n);
      const started = await first.until(() => { const v = first.views.get(tableId); return v?.hand?.handNumber === n ? v : null; }, `hand ${n}`, 6000).catch(() => null);
      if (!started) break;     // not enough players with chips left to deal another
      const handId = started.hand!.handId;
      await playOut(players, tableId, n, choose);
      await first.until(() => first.view(tableId).handsPlayed >= n, 'the hand to be recorded');
      // Everyone has the final table view (with any shown cards) before the yardstick is read.
      for (const p of players) await p.until(() => { const v = p.view(tableId); return v.handsPlayed >= n; }, 'the last view');
      readViews(players);
      const truth = await truthOf(handId);
      const inHand = players.filter((p) => truth.players.some((x) => x.user.id === p.id));
      const played: Played = { truth, players: inHand };
      out.push(played);
      hands.push(played);
    }
    return out;
  }
  async function leave(tableId: string, players: Player[]): Promise<void> {
    for (const p of players) {
      await p.send({ type: 'table.leave', tableId });
      await p.until(() => !p.views.get(tableId)?.seats.some((s) => s.user?.id === p.id), 'the seat to empty');
    }
  }

  const sometimes = (rand: () => number, tableId: string) => (view: TableView): Command | null => {
    const legal = view.me!.legal!;
    const roll = rand();
    const action = (a: { type: 'fold' | 'bet' | 'raise'; amount?: number }): Command => ({ type: 'table.action', tableId, handId: view.hand!.handId, action: a });
    if (roll < 0.28 && legal.canFold && !legal.canCheck) return action({ type: 'fold' });
    if (roll < 0.42 && legal.canRaise) return action({ type: legal.isBet ? 'bet' : 'raise', amount: legal.minRaiseTo });
    return null;   // check when free, otherwise call
  };

  beforeAll(async () => {
    const quiet = { postsPerHour: 1_000_000, activeStories: 1_000_000, readsPerMinute: 1_000_000, actionsPerMinute: 1_000_000 };
    t = await startTestApp({ config: { social: { ...testConfig().social, ...quiet } } });
    [vera, otto, ines, gus, una, sid] = await Promise.all(['vera_quill', 'otto_brandt', 'ines_marlow', 'gus_member', 'una_outside', 'sid_stranger'].map((n) => t.player(n))) as [Player, Player, Player, Player, Player, Player];
    const display: [Player, string][] = [[vera, 'Veronica Quillfeather'], [otto, 'Ottoline Brandtmann'], [ines, 'Inesita Marlowe'], [gus, 'Gustav Memberson'], [una, 'Una Outsider'], [sid, 'Sidney Strange']];
    for (const [p, displayName] of display) {
      await p.api('POST', '/me/profile', { displayName });
      await p.api('POST', '/me/social-rules');
      names.set(p.id, { username: p.me.user.username, displayName });
    }
    const club = await vera.api<GroupDetail>('POST', '/groups', { name: 'Zephyr Club', description: '', rules: '', privacy: 'private' });
    clubId = club.id;
    for (const p of [otto, ines, gus]) await p.api('POST', `/groups/${clubId}/join`, { inviteCode: club.inviteCode });
    for (const [a, b] of [[vera, otto], [vera, ines], [otto, ines]] as const) await befriend(a, b);
    for (const p of [vera, otto, ines]) { await befriend(p, gus); await befriend(p, una); }

    // Table A: three-handed Hold'em with folds, calls and raises. Stacks in odd cents, so dollar amounts stand out.
    const rand = rng(20261214);
    const a = await openTable('Zephyr A', {});
    await vera.sit(a, 0, 13_37); await otto.sit(a, 1, 21_13); await ines.sit(a, 2, 19_99);
    await play(a, [vera, otto, ines], 12, sometimes(rand, a));
    await leave(a, [vera, otto, ines]);

    // Table B: heads-up Hold'em. A fixed deck gives the seat after the button aces and the button seven-deuce; they check
    // it down, the aces show first and the seven-deuce mucks. Dealt twice, so each of them holds each hand once.
    const b = await openTable('Zephyr B', { seats: 2 });
    const stacked = deckWith(['As', '7c', 'Ah', '2d', 'Ks', 'Qd', '9h', '4c', '3s']);
    await vera.sit(b, 0, 13_37); await otto.sit(b, 1, 21_13);
    await play(b, [vera, otto], 2, undefined, () => { t.decks.set(b, [...stacked]); });
    // Then one hand all-in before the flop: both hands are turned up for the run-out.
    await play(b, [vera, otto], 1, (view) => ({ type: 'table.action', tableId: b, handId: view.hand!.handId, action: { type: view.me!.legal!.canRaise ? 'allIn' : 'call' } }));
    await leave(b, [vera, otto]);

    // Table C: three-handed Omaha, four cards each.
    const c = await openTable('Zephyr C', { game: 'PLO4' });
    await vera.sit(c, 0, 13_37); await otto.sit(c, 1, 21_13); await ines.sit(c, 2, 19_99);
    await play(c, [vera, otto, ines], 8, sometimes(rand, c));
    await leave(c, [vera, otto, ines]);

    // Table D: all-in with the board run twice.
    const d = await openTable('Zephyr D', { seats: 2, runItTwice: 'ask' });
    await otto.sit(d, 0, 10_07); await ines.sit(d, 1, 10_07);
    const start = await otto.until(() => otto.views.get(d)?.hand, 'the hand at table D');
    const twiceId = start.handId;
    for (const step of ['allIn', 'call'] as const) {
      const actor = await otto.until(() => [otto, ines].find((p) => p.views.get(d)?.me?.legal), `the ${step}`);
      await actor.send({ type: 'table.action', tableId: d, handId: twiceId, action: { type: step } });
      await actor.until(() => !actor.view(d).me?.legal, 'the move to land');
    }
    for (const p of [otto, ines]) {
      await p.until(() => p.view(d).hand?.runItTwice, 'the run-it-twice prompt');
      await p.send({ type: 'table.runItTwice', tableId: d, handId: twiceId, accept: true });
    }
    await otto.until(() => otto.view(d).handsPlayed >= 1, 'the twice-run hand to finish');
    await ines.until(() => ines.view(d).handsPlayed >= 1, 'the twice-run hand to finish');
    readViews([otto, ines]);
    hands.push({ truth: await truthOf(twiceId), players: [otto, ines] });
    await leave(d, [otto, ines]);
  }, 240_000);
  afterAll(async () => { await t.stop(); });

  it('played the kinds of hand the rule has to hold for', () => {
    const all = hands.map((h) => h.truth);
    expect(all.length).toBeGreaterThanOrEqual(20);
    const folded = (h: Truth, seat: number) => h.events.some((e) => e.kind === 'action' && e.action === 'fold' && e.seat === seat);
    // A hand won without a showdown: nobody showed.
    expect(all.some((h) => h.players.every((p) => !p.shown))).toBe(true);
    // A showdown where a player who stayed to the end mucked.
    expect(all.some((h) => h.players.some((p) => !p.shown && !folded(h, p.seat) && h.events.some((e) => e.kind === 'muck' && e.seat === p.seat)))).toBe(true);
    // A three-way hand with a fold and a showdown between the other two.
    expect(all.some((h) => h.players.length === 3 && h.players.some((p) => folded(h, p.seat)) && h.players.filter((p) => p.shown).length >= 1)).toBe(true);
    expect(all.some((h) => h.game === 'PLO4' && h.players.every((p) => p.cards.length === 4))).toBe(true);
    expect(all.some((h) => h.boards.length === 2 && h.boards.every((board) => board.length === 5))).toBe(true);
    expect(all.some((h) => h.players.every((p) => p.shown))).toBe(true);
    // The yardstick agrees with the record: a seat's cards reached another player's phone exactly when the record says they were shown.
    for (const played of hands) {
      for (const viewer of played.players) {
        const saw = sawAtTable.get(`${viewer.id}:${played.truth.handId}`)!;
        for (const p of played.truth.players) {
          if (p.user.id === viewer.id) continue;
          const hole = p.cards.filter((card) => !played.truth.boards.flat().includes(card));
          expect(hole.every((card) => saw.has(card))).toBe(p.shown);
          if (!p.shown) expect(hole.some((card) => saw.has(card))).toBe(false);
        }
      }
    }
  });

  /** The amounts of a hand in cents that are not also one of its amounts in big-blind units: they must not appear in a big-blind copy. */
  function dollarAmounts(h: Truth): number[] {
    const cents = [h.totalPot, ...h.players.flatMap((p) => [p.startStack, Math.abs(p.net)]), ...h.events.map((e) => e.amount ?? 0)];
    const scaled = new Set([...cents, 10, 20].map((n) => Math.round((n * 100) / h.bigBlind)));
    return [...new Set(cents)].filter((n) => n >= 100 && !scaled.has(n));
  }

  interface Expect { viewer: Player | null; inside: boolean; posterNamed: boolean; options: { amounts?: 'exact' | 'bb'; hideNames?: boolean } }

  /** Check one response for one posted hand against the rule. */
  function check(body: SharedHand, played: Played, poster: Player, e: Expect): void {
    const h = played.truth;
    const text = JSON.stringify(body);
    responses.push(text);
    const who = `${e.viewer ? names.get(e.viewer.id)!.username : 'signed out'} reading ${names.get(poster.id)!.username}'s hand ${h.handId} (${JSON.stringify(e.options)})`;

    // Cards: nothing beyond what the poster's phone was shown at the table.
    const saw = sawAtTable.get(`${poster.id}:${h.handId}`)!;
    for (const card of DECK) {
      if (!saw.has(card) && text.includes(`"${card}"`)) throw new Error(`${card} was not shown to the poster at the table but is sent to ${who}`);
    }
    // The poster's own cards are there, and so is everything that was shown.
    const mine = h.players.find((p) => p.user.id === poster.id)!;
    expect(body.myCards).toEqual(mine.cards);
    for (const p of h.players) expect(body.players.find((x) => x.seat === p.seat)!.cards).toEqual(p.shown || p === mine ? p.cards : null);
    expect(body.boards).toEqual(h.boards);
    // The deck: neither its salt nor a field for it, and no id that leads back to the hand, its table or its group.
    for (const banned of [h.salt, 'deck_reveal', 'deckReveal', h.handId, h.tableId, clubId]) expect(text, who).not.toContain(banned);
    expect([body.handId, body.tableId]).toEqual(['', '']);
    expect(body.fairness.deckCommitment).toMatch(/^[0-9a-f]{64}$/);

    // Names: only for a reader inside the hand or its group, and only if the poster did not hide them.
    const named = e.inside && e.options.hideNames !== true;
    expect(body.anonymous, who).toBe(!named);
    for (const p of h.players) {
      const shown = body.players.find((x) => x.seat === p.seat)!.user;
      const isPoster = p.user.id === poster.id;
      const real = names.get(p.user.id)!;
      if (named || (isPoster && e.posterNamed)) {
        expect([shown.id, shown.username, shown.displayName], who).toEqual([p.user.id, real.username, real.displayName]);
      } else {
        expect(shown.id, who).toBe('');
        expect(shown.displayName).toMatch(/^Player \d$/);
        for (const secret of [p.user.id, real.username, real.displayName]) expect(text, who).not.toContain(secret);
      }
    }

    // Amounts: dollars only beside real names and only if the poster asked for them.
    const exact = named && e.options.amounts === 'exact';
    expect(body.amounts, who).toBe(exact ? 'exact' : 'bb');
    if (exact) {
      expect(body.stakes).toEqual({ smallBlind: 10, bigBlind: 20 });
      expect(body.players.map((p) => p.startStack)).toEqual(h.players.map((p) => p.startStack));
    } else {
      expect(body.stakes).toEqual({ smallBlind: 50, bigBlind: 100 });
      expect([body.tableName, body.handNumber]).toEqual(['', 0]);
      expect(text).not.toContain('Zephyr');
      const money = text.replace(/"at":\d+/g, '').replace(/"deckCommitment":"[0-9a-f]+"/, '').replace(/"playedAt":\d+/, '');
      for (const cents of dollarAmounts(h)) {
        if (new RegExp(`(?<![0-9.])${cents}(?![0-9.])`).test(money)) throw new Error(`the amount ${cents} cents is sent to ${who}, who should see big blinds only`);
      }
    }
  }

  const VARIANTS: Expect['options'][] = [{}, { amounts: 'exact' }, { hideNames: true }];
  const inClub = (p: Player | null): boolean => p !== null && [vera, otto, ines, gus].includes(p);

  it('holds for every hand, every poster and every reader: by link, by message and on a story', async () => {
    let checked = 0;
    let stood = 0;
    for (const [i, played] of hands.entries()) {
      const h = played.truth;
      if (dollarAmounts(h).length > 0) stood += 1;
      for (const [j, poster] of played.players.entries()) {
        const other = played.players.find((p) => p !== poster)!;
        const linkOptions = VARIANTS[(i + j) % 3]!;
        const storyOptions = VARIANTS[(i + j + 1) % 3]!;

        // A link (and the same token sent to a friend as a message).
        const { token } = await poster.api<{ token: string }>('POST', `/hands/${h.handId}/share`, linkOptions);
        const readers: [Player | null, boolean][] = [[poster, true], [other, true], [gus, true], [una, true], [sid, false], [null, false]];
        for (const [viewer, knowsPoster] of readers) {
          const body = viewer ? await viewer.api<SharedHand>('GET', `/shared/${token}`) : await t.api<SharedHand>('GET', `/shared/${token}`);
          check(body, played, poster, { viewer, inside: inClub(viewer), posterNamed: knowsPoster, options: linkOptions });
          checked += 1;
        }

        // A story for friends, with different choices.
        const story = await poster.api<StoryItem>('POST', '/stories', { kind: 'hand', handId: h.handId, ...storyOptions, caption: `hand ${i}` });
        expect(story.body).toEqual({ kind: 'hand', amounts: storyOptions.hideNames ? 'bb' : storyOptions.amounts ?? 'bb', hideNames: storyOptions.hideNames === true });
        for (const viewer of [poster, other, gus, una]) {
          check(await viewer.api<SharedHand>('GET', `/stories/${story.id}/hand`), played, poster, { viewer, inside: inClub(viewer), posterNamed: true, options: storyOptions });
          check(await viewer.api<SharedHand>('GET', `/shared/${story.token}`), played, poster, { viewer, inside: inClub(viewer), posterNamed: true, options: storyOptions });
          checked += 2;
        }
        // Someone outside the story's audience cannot open it; with only its token they get the anonymous version.
        await expect(sid.api('GET', `/stories/${story.id}/hand`)).rejects.toMatchObject({ code: 'notFound' });
        await expect(t.api('GET', `/stories/${story.id}/hand`)).rejects.toMatchObject({ code: 'unauthenticated' });
        check(await sid.api<SharedHand>('GET', `/shared/${story.token}`), played, poster, { viewer: sid, inside: false, posterNamed: false, options: storyOptions });
        check(await t.api<SharedHand>('GET', `/shared/${story.token}`), played, poster, { viewer: null, inside: false, posterNamed: false, options: storyOptions });
        checked += 2;
      }
    }
    expect(checked).toBeGreaterThan(700);
    // Nearly every hand had dollar amounts that would have stood out in a big-blind copy.
    expect(stood).toBeGreaterThan(hands.length * 0.8);
  }, 240_000);

  it('sends no cards, hand ids or deck in the story lists, the profile, the inbox or over the socket', async () => {
    const lists: string[] = [];
    for (const viewer of [vera, gus, una]) {
      const tray = await viewer.api<StoryTray>('GET', '/stories/tray');
      expect(tray.entries.length).toBeGreaterThan(0);
      lists.push(JSON.stringify(tray), JSON.stringify(await viewer.api<StoryFeed[]>('GET', '/stories')));
      for (const poster of [vera, otto, ines]) {
        const feed = await viewer.api<StoryFeed>('GET', `/stories/user/${poster.id}`);
        expect(feed.items.length).toBeGreaterThan(0);
        lists.push(JSON.stringify(feed), JSON.stringify(await viewer.api('GET', `/people/${poster.id}`)));
      }
    }
    // A hand sent to a friend arrives as a message that is only the token.
    const last = hands[hands.length - 1]!;
    const sent = await last.players[0]!.api<ShareHandResult>('POST', `/hands/${last.truth.handId}/send`, { to: [una.id, gus.id] });
    expect(sent.sent).toBe(2);
    await una.until(() => una.events.some((e) => e.type === 'chat.message'), 'the shared hand to arrive');
    lists.push(JSON.stringify(await una.api('GET', '/messages')));
    // Everything a non-player was ever sent over the socket: story pings and messages, never a card.
    lists.push(...[gus, una, sid].map((p) => JSON.stringify(p.events)));
    for (const text of lists) {
      expect(text).not.toMatch(ANY_CARD);
      expect(text).not.toContain('deck');
      for (const played of hands) for (const banned of [played.truth.handId, played.truth.tableId, played.truth.salt]) expect(text).not.toContain(banned);
    }
    expect([gus, una].every((p) => p.events.some((e) => e.type === 'stories.changed'))).toBe(true);
    expect(sid.events.some((e) => e.type === 'stories.changed')).toBe(false);
    // And across everything returned for a posted hand: no deck order, by salt or as a run of cards that were never public.
    const everything = responses.join('\n');
    for (const played of hands) expect(everything).not.toContain(played.truth.salt);
    expect(everything).not.toMatch(/deck(?!Commitment)/i);
  }, 120_000);

  it('shows a hand a player chose to show, and keeps a copy frozen once it is made', async () => {
    // One more hand, ended by a fold. The folder then turns their cards up (the engine allows it after a hand; the
    // server has no button for it yet, so the test marks the record the way the engine would).
    const table = await openTable('Zephyr E', { seats: 2 });
    await vera.sit(table, 0, 13_37); await otto.sit(table, 1, 21_13);
    const [played] = await play(table, [vera, otto], 1, (view) => ({ type: 'table.action', tableId: table, handId: view.hand!.handId, action: { type: 'fold' } }));
    await leave(table, [vera, otto]);
    const h = played!.truth;
    const folder = h.players.find((p) => h.events.some((e) => e.kind === 'action' && e.action === 'fold' && e.seat === p.seat))!;
    const winner = [vera, otto].find((p) => p.id !== folder.user.id)!;
    expect(folder.shown).toBe(false);

    // Before the show: the winner's copy has the folder face down.
    const before = await winner.api<{ token: string }>('POST', `/hands/${h.handId}/share`, {});
    const hidden = await gus.api<SharedHand>('GET', `/shared/${before.token}`);
    expect(hidden.players.find((p) => p.seat === folder.seat)!.cards).toBeNull();
    for (const card of folder.cards) expect(JSON.stringify(hidden)).not.toContain(`"${card}"`);

    const shownPlayers = h.players.map((p) => (p.seat === folder.seat ? { ...p, shown: true } : p));
    const shownEvents = [...h.events, { at: h.events[h.events.length - 1]!.at + 1500, kind: 'show', seat: folder.seat, cards: folder.cards, text: 'Shown by choice' }];
    await t.db.query('UPDATE hand_record SET players = $2::jsonb, events = $3::jsonb WHERE id = $1', [h.handId, JSON.stringify(shownPlayers), JSON.stringify(shownEvents)]);

    // A copy made after the show has the cards, for every reader, signed in or not.
    const after = await winner.api<{ token: string }>('POST', `/hands/${h.handId}/share`, { amounts: 'exact' });
    expect(after.token).not.toBe(before.token);
    for (const body of [await gus.api<SharedHand>('GET', `/shared/${after.token}`), await t.api<SharedHand>('GET', `/shared/${after.token}`)]) {
      expect(body.players.find((p) => p.seat === folder.seat)!.cards).toEqual(folder.cards);
      expect(body.events.some((e) => e.kind === 'show' && e.seat === folder.seat && e.cards?.join() === folder.cards.join())).toBe(true);
      // Still nothing else of the deck.
      const open = new Set([...h.players.flatMap((p) => p.cards), ...h.boards.flat()]);
      for (const card of DECK) if (!open.has(card)) expect(JSON.stringify(body)).not.toContain(`"${card}"`);
    }
    // The earlier copy is frozen: it was made before the show and still has the folder face down.
    expect(await gus.api<SharedHand>('GET', `/shared/${before.token}`)).toEqual(hidden);

    // Reading never goes back to the hand record: wreck the record, and every copy reads the same.
    const exactBefore = await gus.api<SharedHand>('GET', `/shared/${after.token}`);
    const junk = h.players.map((p) => ({ ...p, cards: ['2c', '2d'], shown: true, net: 999_999 }));
    await t.db.query(`UPDATE hand_record SET players = $2::jsonb, boards = '[["3c","3d","3h","3s","4c"]]'::jsonb, total_pot = 999999 WHERE id = $1`, [h.handId, JSON.stringify(junk)]);
    expect(await gus.api<SharedHand>('GET', `/shared/${after.token}`)).toEqual(exactBefore);
    expect(await gus.api<SharedHand>('GET', `/shared/${before.token}`)).toEqual(hidden);
    expect(await t.api<SharedHand>('GET', `/shared/${before.token}`)).toMatchObject({ boards: h.boards, totalPot: Math.round((h.totalPot * 100) / h.bigBlind) });
  }, 60_000);

  it('refuses a hand that is still being played, a hand someone else played, and ids that are not hands', async () => {
    const table = await openTable('Zephyr F', { seats: 2 });
    await vera.sit(table, 0, 13_37); await otto.sit(table, 1, 21_13);
    const live = await vera.until(() => vera.views.get(table)?.hand, 'a hand in progress');
    expect(live.winners).toBeNull();
    const attempts = (who: Player, handId: string): (() => Promise<unknown>)[] => [
      () => who.api('POST', `/hands/${handId}/share`, {}),
      () => who.api('POST', `/hands/${handId}/send`, { story: true }),
      () => who.api('POST', `/hands/${handId}/send`, { to: [who === gus ? vera.id : gus.id] }),
      () => who.api('POST', '/stories', { kind: 'hand', handId }),
    ];
    // In progress: there is no record yet, for the players at the table as for anyone.
    for (const who of [vera, otto, gus]) for (const attempt of attempts(who, live.handId)) await expect(attempt()).rejects.toMatchObject({ code: 'notFound' });
    expect((await t.db.query('SELECT 1 FROM hand_snapshot WHERE hand_id = $1', [live.handId])).rowCount).toBe(0);
    expect((await t.db.query(`SELECT 1 FROM story WHERE body::text LIKE $1`, [`%${live.handId}%`])).rowCount).toBe(0);
    await playOut([vera, otto], table, live.handNumber);
    await vera.until(() => vera.view(table).handsPlayed >= live.handNumber, 'the hand to be recorded');
    await leave(table, [vera, otto]);
    // Over now: the two who played it may share it; nobody else, club member, friend or stranger.
    for (const who of [gus, una, ines]) for (const attempt of attempts(who, live.handId)) await expect(attempt()).rejects.toMatchObject({ code: 'forbidden' });
    await expect(sid.api('POST', `/hands/${live.handId}/share`, {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(sid.api('POST', '/stories', { kind: 'hand', handId: live.handId })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(vera.api('POST', `/hands/${live.handId}/share`, {})).resolves.toMatchObject({ token: expect.any(String) });
    // Not a hand at all.
    for (const handId of ['00000000-0000-4000-8000-000000000000', 'not-a-hand', '%27%20OR%201=1']) {
      await expect(vera.api('POST', `/hands/${handId}/share`, {})).rejects.toMatchObject({ code: 'notFound' });
      await expect(vera.api('POST', `/hands/${handId}/send`, { story: true })).rejects.toMatchObject({ code: 'notFound' });
    }
    await expect(vera.api('POST', '/stories', { kind: 'hand', handId: 'not-a-hand' })).rejects.toMatchObject({ code: 'notFound' });
    await expect(vera.api('POST', '/stories', { kind: 'hand' })).rejects.toMatchObject({ code: 'notFound' });
    await expect(t.api('GET', '/shared/not-a-token')).rejects.toMatchObject({ code: 'notFound' });
    await expect(t.api('GET', '/shared/AAAAAAAAAAAAAAAA')).rejects.toMatchObject({ code: 'notFound' });
    expect(t.errors).toEqual([]);
  }, 60_000);

  it('holds a fresh hand back from outsiders while its poster is still at the table', async () => {
    const table = await openTable('Zephyr G', { seats: 2 });
    await vera.sit(table, 0, 13_37); await otto.sit(table, 1, 21_13);
    const [played] = await play(table, [vera, otto], 1, (view) => ({ type: 'table.action', tableId: table, handId: view.hand!.handId, action: { type: 'fold' } }));
    const { token } = await vera.api<{ token: string }>('POST', `/hands/${played!.truth.handId}/share`, {});
    // Friends and the club see it at once; a stranger or a reader who is not signed in waits until she has got up.
    await expect(gus.api('GET', `/shared/${token}`)).resolves.toMatchObject({ anonymous: false });
    await expect(una.api('GET', `/shared/${token}`)).resolves.toMatchObject({ anonymous: true });
    await expect(sid.api('GET', `/shared/${token}`)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.api('GET', `/shared/${token}`)).rejects.toMatchObject({ code: 'forbidden' });
    await leave(table, [vera, otto]);
    await expect(sid.api('GET', `/shared/${token}`)).resolves.toMatchObject({ anonymous: true, amounts: 'bb' });
    await expect(t.api('GET', `/shared/${token}`)).resolves.toMatchObject({ anonymous: true, amounts: 'bb' });
  }, 60_000);
});
