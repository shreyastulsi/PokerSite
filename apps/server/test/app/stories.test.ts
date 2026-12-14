import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  STORY_HOURS, dmChannel, handShareText, handShareToken,
  type ChatMessage, type Conversation, type HandHistory, type HandHistorySummary, type ShareHandResult, type StoryFeed,
} from '@poker/protocol';
import { newTable, playOut, startTestApp, type Player, type TestApp } from '../support/harness';

/**
 * Sharing a finished hand: straight to friends as a message, or on the player's story for a day.
 * Both go through the hand's share, so what a friend sees is the sharer's own cards plus cards
 * shown at the table, never another player's folded cards.
 */
describe('sharing hands with friends, stories and the inbox', () => {
  let t: TestApp;
  const clock = { ms: 0 };
  let ann: Player;   // plays the hand and shares it
  let ben: Player;   // plays the hand too; ann's friend
  let cat: Player;   // ann's friend, was not at the table
  let dan: Player;   // a stranger
  let handId: string;
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const befriend = (a: Player, b: Player) => t.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, admin());

  beforeAll(async () => {
    t = await startTestApp({ clock });
    [ann, ben, cat, dan] = await Promise.all(['ann', 'ben', 'cat', 'dan'].map((name) => t.player(name))) as [Player, Player, Player, Player];
    await befriend(ann, ben);
    await befriend(ann, cat);
    const table = await newTable(t, ann);
    await ann.sit(table.id, 0, 10_00);
    await ben.sit(table.id, 1, 10_00);
    await ann.until(() => ann.views.get(table.id)?.hand, 'a hand');
    // Whoever acts first folds, so nobody's cards are shown at the table.
    await playOut([ann, ben], table.id, 1, (view) => ({ type: 'table.action', tableId: table.id, handId: view.hand!.handId, action: { type: 'fold' } }));
    await ann.send({ type: 'table.leave', tableId: table.id });
    await ben.send({ type: 'table.leave', tableId: table.id });
    handId = (await ann.api<HandHistorySummary[]>('GET', '/hands'))[0]!.handId;
  });
  afterAll(async () => { await t.stop(); });

  it('sends a hand to chosen friends as a message each, delivered at once', async () => {
    const before = cat.events.length;
    const result = await ann.api<ShareHandResult>('POST', `/hands/${handId}/send`, { to: [ben.id, cat.id] });
    expect(result).toMatchObject({ sent: 2, story: null });
    const message = await cat.until(() => cat.events.slice(before).find((e) => e.type === 'chat.message'), 'the shared hand to arrive');
    expect(message.type === 'chat.message' && message.message.text).toBe(handShareText(result.token));
    const thread = await ben.api<ChatMessage[]>('GET', `/chat/${dmChannel(ann.id, ben.id)}`);
    expect(handShareToken(thread.at(-1)!.text)).toBe(result.token);
    expect(thread.at(-1)!.from.id).toBe(ann.id);
  });

  it('shows the friend the sharer\'s cards and nobody else\'s folded cards', async () => {
    const { token } = await ann.api<ShareHandResult>('POST', `/hands/${handId}/send`, { to: [cat.id] });
    const seen = await cat.api<HandHistory>('GET', `/shared/${token}`);
    expect(seen.players.find((p) => p.user.id === ann.id)?.cards).toHaveLength(2);
    expect(seen.players.find((p) => p.user.id === ben.id)?.cards).toBeNull();
    expect(seen.myCards).toEqual(seen.players.find((p) => p.user.id === ann.id)?.cards);
    // The shuffle itself never rides along: it would give away ben's folded cards.
    const stored = (await t.db.query<{ deck_reveal: string }>('SELECT deck_reveal FROM hand_record WHERE id = $1', [handId])).rows[0]!.deck_reveal;
    const sent = JSON.stringify(seen);
    expect(seen.fairness).toEqual({ deckCommitment: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(sent).not.toContain(stored.split(':')[0]);
    expect(sent).not.toContain(stored.split(':')[1]!.slice(0, 8));
  });

  it('refuses to send to a stranger, to yourself, to nobody, to too many, or a hand you did not play', async () => {
    const send = (who: Player, body: unknown, hand = handId) => who.api('POST', `/hands/${hand}/send`, body);
    await expect(send(ann, { to: [dan.id] })).rejects.toMatchObject({ code: 'forbidden' });
    // One stranger among friends stops the whole share: ben gets nothing.
    const benBefore = (await ben.api<ChatMessage[]>('GET', `/chat/${dmChannel(ann.id, ben.id)}`)).length;
    await expect(send(ann, { to: [ben.id, dan.id] })).rejects.toMatchObject({ code: 'forbidden' });
    expect(await ben.api<ChatMessage[]>('GET', `/chat/${dmChannel(ann.id, ben.id)}`)).toHaveLength(benBefore);
    await expect(send(ann, { to: [ann.id] })).rejects.toMatchObject({ code: 'invalid' });
    await expect(send(ann, {})).rejects.toMatchObject({ code: 'invalid' });
    await expect(send(ann, { to: Array.from({ length: 9 }, () => cat.id).map((id, i) => `${id.slice(0, -2)}${String(i).padStart(2, '0')}`) })).rejects.toMatchObject({ code: 'invalid' });
    await expect(send(cat, { to: [ann.id] })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(send(cat, { story: true })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.api('POST', `/hands/${handId}/send`, { story: true })).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('posts a hand to the story, seen by friends and not by strangers', async () => {
    const result = await ann.api<ShareHandResult>('POST', `/hands/${handId}/send`, { story: true, caption: '  Had to fold this one  ' });
    expect(result.story).toMatchObject({ token: result.token, caption: 'Had to fold this one' });
    expect(result.story!.expiresAt - result.story!.postedAt).toBe(STORY_HOURS * 3_600_000);

    const mine = await ann.api<StoryFeed[]>('GET', '/stories');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ mine: true, user: { id: ann.id } });
    expect(mine[0]!.items.map((i) => i.token)).toEqual([result.token]);

    const forCat = await cat.api<StoryFeed[]>('GET', '/stories');
    expect(forCat.map((f) => [f.user.id, f.mine])).toEqual([[ann.id, false]]);
    expect(await dan.api<StoryFeed[]>('GET', '/stories')).toEqual([]);
    await expect(t.api('GET', '/stories')).rejects.toMatchObject({ code: 'unauthenticated' });

    // The story shows what the share shows: ann's cards, not ben's.
    const seen = await cat.api<HandHistory>('GET', `/shared/${forCat[0]!.items[0]!.token}`);
    expect(seen.players.find((p) => p.user.id === ben.id)?.cards).toBeNull();
  });

  it('keeps one post for a hand posted twice, and refuses a caption that is too long', async () => {
    await ann.api('POST', `/hands/${handId}/send`, { story: true, caption: 'again' });
    const mine = await ann.api<StoryFeed[]>('GET', '/stories');
    expect(mine[0]!.items).toHaveLength(1);
    expect(mine[0]!.items[0]!.caption).toBe('Had to fold this one');
    await expect(ann.api('POST', `/hands/${handId}/send`, { story: true, caption: 'x'.repeat(81) })).rejects.toMatchObject({ code: 'invalid' });
  });

  it('lets each player of a hand post it, each from their own side', async () => {
    await ben.api('POST', `/hands/${handId}/send`, { story: true });
    const feeds = await ann.api<StoryFeed[]>('GET', '/stories');
    expect(feeds.map((f) => f.user.id)).toEqual([ann.id, ben.id]);    // your own story comes first
    const bens = await ann.api<HandHistory>('GET', `/shared/${feeds[1]!.items[0]!.token}`);
    expect(bens.players.find((p) => p.user.id === ben.id)?.cards).toHaveLength(2);
    expect(bens.players.find((p) => p.user.id === ann.id)?.cards).toBeNull();
    // cat is ann's friend, not ben's: she sees only ann's story.
    expect((await cat.api<StoryFeed[]>('GET', '/stories')).map((f) => f.user.id)).toEqual([ann.id]);
  });

  it('lists conversations in the inbox, latest first, with the last message', async () => {
    await cat.send({ type: 'chat.send', channel: dmChannel(ann.id, cat.id), text: 'what a fold' });
    const inbox = await ann.api<Conversation[]>('GET', '/messages');
    expect(inbox.map((c) => c.user.id)).toEqual([cat.id, ben.id]);
    expect(inbox[0]).toMatchObject({ lastText: 'what a fold', fromMe: false, online: true });
    expect(inbox[1]!.fromMe).toBe(true);
    expect(handShareToken(inbox[1]!.lastText)).not.toBeNull();
    // Each side sees only its own conversations.
    expect((await cat.api<Conversation[]>('GET', '/messages')).map((c) => c.user.id)).toEqual([ann.id]);
    expect(await dan.api<Conversation[]>('GET', '/messages')).toEqual([]);
    await expect(t.api('GET', '/messages')).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('lets only the owner take a hand off their story', async () => {
    const mine = await ben.api<StoryFeed[]>('GET', '/stories');
    const bens = mine.find((f) => f.mine)!.items[0]!;
    await expect(ann.api('DELETE', `/stories/${bens.id}`)).rejects.toMatchObject({ code: 'notFound' });
    await ben.api('DELETE', `/stories/${bens.id}`);
    expect((await ann.api<StoryFeed[]>('GET', '/stories')).map((f) => f.user.id)).toEqual([ann.id]);
  });

  it('drops a story after a day, and lets the hand be posted again', async () => {
    clock.ms = (STORY_HOURS - 1) * 3_600_000;
    expect(await cat.api<StoryFeed[]>('GET', '/stories')).toHaveLength(1);
    clock.ms = STORY_HOURS * 3_600_000 + 1000;
    expect(await cat.api<StoryFeed[]>('GET', '/stories')).toEqual([]);
    expect(await ann.api<StoryFeed[]>('GET', '/stories')).toEqual([]);
    const again = await ann.api<ShareHandResult>('POST', `/hands/${handId}/send`, { story: true, caption: 'still thinking about it' });
    expect(again.story?.caption).toBe('still thinking about it');
    expect((await cat.api<StoryFeed[]>('GET', '/stories'))[0]!.items).toHaveLength(1);
    clock.ms = 0;
  });
});
