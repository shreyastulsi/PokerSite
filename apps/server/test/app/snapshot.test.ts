import { describe, expect, it } from 'vitest';
import type { HandHistoryEvent } from '@poker/protocol';
import { anonymousUser, buildSnapshot, presentSnapshot, type SnapshotSource } from '../../src/app/snapshot';
import { snapshotOptions } from '../../src/app/snapshots';

/**
 * SECURITY (hole cards). The builder that makes the frozen copy of a posted hand, on its own.
 * Many made-up hands go through it, each seeded with things that must never come out: cards of seats that
 * did not show, the deck order, account ids, and stray fields a later change might add to the hand record.
 */

const RANKS = '23456789TJQKA';
const SUITS = 'cdhs';
const DECK = [...RANKS].flatMap((r) => [...SUITS].map((s) => `${r}${s}`));

/** A small seeded generator, so a failure can be run again. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

interface Made { source: SnapshotSource; posterId: string; open: Set<string>; hidden: string[]; deck: string[] }

function makeHand(seed: number): Made {
  const next = rng(seed);
  const pick = (n: number): number => Math.floor(next() * n);
  const deck = [...DECK];
  for (let i = deck.length - 1; i > 0; i -= 1) { const j = pick(i + 1); [deck[i], deck[j]] = [deck[j]!, deck[i]!]; }
  const game = next() < 0.3 ? 'PLO4' as const : 'NLH' as const;
  const hole = game === 'PLO4' ? 4 : 2;
  const count = 2 + pick(5);
  let at = 0;
  const players = Array.from({ length: count }, (_, i) => ({
    seat: [0, 2, 3, 5, 6, 8][i]!, userId: `00000000-0000-4000-8000-${String(seed).padStart(6, '0')}${String(i).padStart(6, '0')}`,
    startStack: 1001 + pick(400) * 10, net: pick(900) * 2 + 1 - 900, cards: deck.splice(0, hole), shown: next() < 0.35,
  }));
  const boardCount = next() < 0.15 ? 2 : 1;
  const streets = pick(4);   // how far the board got: none, flop, turn, river
  const boards = Array.from({ length: boardCount }, () => deck.splice(0, [0, 3, 4, 5][streets]!));
  const poster = players[pick(count)]!;
  const time = Date.UTC(2026, 10, 3, 14, 37, 12) + seed * 1000;
  const events: HandHistoryEvent[] = [];
  const push = (e: Omit<HandHistoryEvent, 'at'>): void => { at += 137 + pick(900); events.push({ at: time + at, ...e }); };
  push({ kind: 'post', seat: players[0]!.seat, action: 'smallBlind', amount: 10 });
  push({ kind: 'post', seat: players[1]!.seat, action: 'bigBlind', amount: 20 });
  push({ kind: 'deal', text: `${hole} cards each` });
  for (const p of players) push({ kind: 'action', seat: p.seat, action: next() < 0.4 ? 'fold' : 'call', amount: 1337 + pick(50) * 2 });
  for (const [b, board] of boards.entries()) {
    if (board.length >= 3) push({ kind: 'street', street: 'flop', cards: board.slice(0, 3), board: b });
    if (board.length >= 4) push({ kind: 'street', street: 'turn', cards: board.slice(3, 4), board: b });
    if (board.length >= 5) push({ kind: 'street', street: 'river', cards: board.slice(4, 5), board: b });
  }
  for (const p of players) {
    if (p.shown) push({ kind: 'show', seat: p.seat, cards: p.cards, text: 'Pair of Somethings' });
    else if (next() < 0.5) push({ kind: 'muck', seat: p.seat, ...(next() < 0.5 ? { cards: p.cards } : {}) });   // a muck that wrongly kept its cards
  }
  // Things that should never be in a record, to prove they would not get out if they were.
  if (next() < 0.5) {
    const sneak = players.find((p) => !p.shown && p !== poster);
    if (sneak) {
      push({ kind: 'show', seat: sneak.seat + 100, cards: sneak.cards, text: 'show for a seat that is not there' });
      push({ kind: 'street', street: 'river', cards: sneak.cards, board: 0 });                // hole cards dressed up as board cards
      push({ kind: 'action', seat: sneak.seat, action: 'call', amount: 2, cards: sneak.cards });  // cards on an event that never carries them
      push({ kind: 'award', seat: sneak.seat, amount: 4, text: `held ${sneak.cards.join(' ')}` });
    }
  }
  push({ kind: 'award', seat: poster.seat, amount: 2671, board: 0 });
  const source = {
    handId: `11111111-1111-4111-8111-${String(seed).padStart(12, '0')}`, tableId: `22222222-2222-4222-8222-${String(seed).padStart(12, '0')}`,
    groupId: `33333333-3333-4333-8333-${String(seed).padStart(12, '0')}`, tableName: `Secret table ${seed}`, handNumber: 7000 + seed, game,
    smallBlind: 10, bigBlind: 20, buttonSeat: players[0]!.seat, totalPot: 2671, boards, playedAt: time,
    players, events,
    winners: players.map((p) => ({ seat: p.seat, amount: 2671, potIndex: 0, board: 0, handDescription: `Holding ${p.cards.join('')}` })),
    deckCommitment: 'ab'.repeat(32),
    // Extra fields a hand record has or might grow. The builder must not carry any of them over.
    deckReveal: `feedfacefeedfacefeedfacefeedface:${[...players.flatMap((p) => p.cards), ...boards.flat(), ...deck].join('')}`,
    deck_reveal: 'feedfacefeedfacefeedfacefeedface', remainingDeck: deck, secretNote: 'SECRET-NOTE',
  } as SnapshotSource;
  (source.players as unknown as Record<string, unknown>[]).forEach((p) => { p.user = { id: p.userId, username: `name_${String(p.userId).slice(-6)}`, displayName: 'Real Name' }; p.rakeSaved = 3; });
  const open = new Set([...boards.flat(), ...players.filter((p) => p.shown || p === poster).flatMap((p) => p.cards)]);
  return { source, posterId: poster.userId, open, hidden: DECK.filter((card) => !open.has(card)), deck };
}

describe('the frozen copy of a posted hand', () => {
  it('never carries a card of a seat that did not show, the deck, an account id or a stray field, over 1,000 made-up hands', () => {
    let hiddenSeats = 0;
    let shownSeats = 0;
    for (let seed = 1; seed <= 1000; seed += 1) {
      const made = makeHand(seed);
      const built = buildSnapshot(made.source, made.posterId);
      for (const stored of [built.bb, built.exact]) {
        const text = JSON.stringify(stored);
        for (const card of made.hidden) {
          if (text.includes(`"${card}"`)) throw new Error(`seed ${seed}: ${card} is in the ${stored.amounts} copy and was never shown`);
        }
        // Not the deck, not the wording of a hidden hand, not any id, not a name, not a field nobody listed.
        for (const banned of ['feedface', 'deckReveal', 'deck_reveal', 'remainingDeck', 'SECRET-NOTE', 'rakeSaved', 'Real Name', 'name_', 'userId', '"user"',
          made.source.handId, made.source.tableId, made.source.groupId, 'show for a seat', 'held ']) {
          expect(text).not.toContain(banned);
        }
        for (const p of made.source.players) {
          expect(text).not.toContain(p.userId);
          const copy = stored.players.find((x) => x.seat === p.seat)!;
          const mayShow = p.shown || p.userId === made.posterId;
          expect(copy.cards).toEqual(mayShow ? p.cards : null);
          if (!mayShow) { hiddenSeats += 1; expect(text).not.toContain(`Holding ${p.cards.join('')}`); } else shownSeats += 1;
        }
        // Only what the builder lists: nothing rides along on a player, an event or the hand itself.
        expect(Object.keys(stored).sort()).toEqual(['amounts', 'boards', 'buttonSeat', 'deckCommitment', 'events', 'game', 'handNumber', 'playedAt', 'players', 'posterSeat', 'stakes', 'tableName', 'totalPot', 'winners']);
        stored.players.forEach((p) => expect(Object.keys(p).sort()).toEqual(['cards', 'net', 'seat', 'startStack']));
        stored.events.forEach((e) => {
          Object.keys(e).forEach((key) => expect(['at', 'kind', 'seat', 'action', 'amount', 'street', 'cards', 'board', 'text']).toContain(key));
          if (e.cards) expect(['street', 'show']).toContain(e.kind);
        });
        // Times count from the start of the hand; the hour is all that is left of when it was played.
        expect(stored.events[0]!.at).toBe(0);
        expect(stored.playedAt % 3_600_000).toBe(0);
        expect(text).not.toContain(String(made.source.playedAt));
      }
      // The big-blind copy: one big blind is 100, and no cent amount, table name or hand number is left.
      expect(built.bb.stakes).toEqual({ smallBlind: 50, bigBlind: 100 });
      expect([built.bb.tableName, built.bb.handNumber]).toEqual(['', 0]);
      // Blinds of 10/20 make every big-blind amount a multiple of 5, and every stack here ends in 1: a stack in cents
      // cannot turn up among the scaled numbers by chance. (Event times are left out of the search; they are not money.)
      const money = JSON.stringify({ ...built.bb, playedAt: 0, events: built.bb.events.map(({ at: _at, ...rest }) => rest) });
      const numbers = new Set((money.match(/\d+/g) ?? []).map(Number));
      for (const p of made.source.players) expect(numbers.has(p.startStack)).toBe(false);
      expect(numbers.has(2671)).toBe(false);
      expect(JSON.stringify(built.bb)).not.toContain('Secret table');
      expect(built.bb.totalPot).toBe(13355);
      expect(built.exact.totalPot).toBe(2671);
      // The seat map stays whole: it is what the server uses to look names up, and it is never sent.
      expect(built.seats).toEqual(made.source.players.map((p) => ({ seat: p.seat, userId: p.userId })));
    }
    expect(hiddenSeats).toBeGreaterThan(1000);
    expect(shownSeats).toBeGreaterThan(1000);
  });

  it('shows what was shown: the board, shown hands with their wording, and the poster\'s own cards', () => {
    const made = makeHand(42);
    const built = buildSnapshot(made.source, made.posterId);
    const poster = made.source.players.find((p) => p.userId === made.posterId)!;
    expect(built.bb.players.find((p) => p.seat === poster.seat)!.cards).toEqual(poster.cards);
    expect(built.bb.boards).toEqual(made.source.boards);
    for (const p of made.source.players.filter((x) => x.shown)) {
      expect(built.bb.events.some((e) => e.kind === 'show' && e.seat === p.seat && e.text === 'Pair of Somethings' && e.cards?.join() === p.cards.join())).toBe(true);
    }
    expect(built.bb.deckCommitment).toBe('ab'.repeat(32));
  });

  it('refuses someone who was not in the hand, and a hand with no big blind', () => {
    const made = makeHand(7);
    expect(() => buildSnapshot(made.source, '99999999-9999-4999-8999-999999999999')).toThrow(/only hands you played/);
    expect(() => buildSnapshot({ ...made.source, bigBlind: 0 }, made.posterId)).toThrow();
  });

  it('gives a reader "Player N" for every seat it has no name for, and no ids at all', () => {
    const made = makeHand(11);
    const built = buildSnapshot(made.source, made.posterId);
    const posterSeat = built.bb.posterSeat;
    const named = { id: made.posterId, username: 'poster', displayName: 'The Poster', avatar: 3, look: 'ab', verified: true };
    const sent = presentSnapshot(built.bb, new Map([[posterSeat, named]]), true);
    expect(sent.players.find((p) => p.seat === posterSeat)!.user).toEqual(named);
    for (const [i, p] of sent.players.entries()) if (p.seat !== posterSeat) expect(p.user).toEqual(anonymousUser(i + 1));
    expect([sent.handId, sent.tableId, sent.amounts, sent.anonymous]).toEqual(['', '', 'bb', true]);
    expect(sent.myCards).toEqual(made.source.players.find((p) => p.userId === made.posterId)!.cards);
    const text = JSON.stringify(sent);
    for (const p of made.source.players) if (p.userId !== made.posterId) expect(text).not.toContain(p.userId);
    expect(Object.keys(sent).sort()).toEqual(['amounts', 'anonymous', 'boards', 'buttonSeat', 'events', 'fairness', 'game', 'handId', 'handNumber', 'myCards', 'myNet', 'playedAt', 'players', 'stakes', 'tableId', 'tableName', 'totalPot', 'winners']);
  });

  it('reads the poster\'s choices: big blinds unless asked, and hiding names always means big blinds', () => {
    expect(snapshotOptions({})).toEqual({ amounts: 'bb', hideNames: false });
    expect(snapshotOptions({ amounts: 'exact' })).toEqual({ amounts: 'exact', hideNames: false });
    expect(snapshotOptions({ amounts: 'exact', hideNames: true })).toEqual({ amounts: 'bb', hideNames: true });
    expect(() => snapshotOptions({ amounts: 'dollars' })).toThrow();
    expect(() => snapshotOptions({ hideNames: 'yes' })).toThrow();
  });
});
