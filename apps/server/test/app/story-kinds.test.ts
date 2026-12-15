import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  MAX_PINNED_STORIES, MAX_STORY_TEXT, MAX_VIEW_BATCH, STORY_TRAY_PAGE, dmChannel,
  type ChatMessage, type Conversation, type GroupDetail, type HandHistorySummary, type PollResult, type Profile, type ShareHandResult, type SocialState,
  type StoryFeed, type StoryItem, type StoryTray, type StoryViewer, type TableSummary,
} from '@poker/protocol';
import { defaultTableConfig } from '../../src/config';
import { newTable, playOut, startTestApp, testConfig, type Player, type TestApp } from '../support/harness';

const DAY = 24 * 3_600_000;
const ANY_CARD = /"[2-9TJQKA][cdhs]"/;
const code = async (call: Promise<unknown>): Promise<string> => call.then(() => 'ok', (error: { code?: string }) => error.code ?? 'error');
const social = (overrides: Record<string, number>) => ({ social: { ...testConfig().social, readsPerMinute: 100_000, actionsPerMinute: 100_000, ...overrides } });

/**
 * The kinds of story (text, poll, recap, invitation, "at this table"), what people can do with one (open, react,
 * vote, reply), the row of posters along the top, pinning, and the rules about posting.
 */
describe('stories of every kind', () => {
  let t: TestApp;
  const clock = { ms: 0 };
  let ana: Player;   // posts
  let bo: Player;    // ana's friend, not in the cellar
  let cy: Player;    // ana's friend, in the cellar
  let dee: Player;   // in the cellar, not a friend
  let eve: Player;   // nobody
  let cellar: GroupDetail;
  let cellarTable: TableSummary;
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const befriend = (a: Player, b: Player) => t.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, admin());
  const post = (who: Player, body: Record<string, unknown>): Promise<StoryItem> => who.api<StoryItem>('POST', '/stories', body);
  const storyOf = async (viewer: Player, poster: Player): Promise<StoryItem[]> => (await viewer.api<StoryFeed>('GET', `/stories/user/${poster.id}`)).items;
  const pings = (p: Player): number => p.events.filter((e) => e.type === 'stories.changed').length;
  const leave = async (p: Player, tableId: string): Promise<void> => {
    await p.send({ type: 'table.leave', tableId });
    await p.until(() => !p.view(tableId).seats.some((s) => s.user?.id === p.id), 'the seat to empty');
  };

  beforeAll(async () => {
    t = await startTestApp({ clock, config: social({ postsPerHour: 500, activeStories: 500, changedEventMs: 400 }) });
    [ana, bo, cy, dee, eve] = await Promise.all(['ana', 'bo_friend', 'cy_friend', 'dee_member', 'eve_nobody'].map((n) => t.player(n))) as [Player, Player, Player, Player, Player];
    await befriend(ana, bo);
    await befriend(ana, cy);
    cellar = await ana.api<GroupDetail>('POST', '/groups', { name: 'Cellar', description: '', rules: '', privacy: 'private' });
    for (const p of [cy, dee]) await p.api('POST', `/groups/${cellar.id}/join`, { inviteCode: cellar.inviteCode });
    cellarTable = await ana.api<TableSummary>('POST', `/groups/${cellar.id}/tables`, { ...defaultTableConfig(t.config), name: 'Cellar table', actionSeconds: 20 });
  });
  afterAll(async () => { await t.stop(); });

  it('asks for the community rules once, before the first post', async () => {
    expect(await ana.api<SocialState>('GET', '/me/social')).toEqual({ rulesAcceptedAt: null, status: 'ok', canPostText: true });
    for (const body of [{ kind: 'text', text: 'hello' }, { kind: 'poll', text: 'a or b', options: ['a', 'b'] }, { kind: 'invite', groupId: cellar.id }]) {
      await expect(post(ana, body)).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('community rules') });
    }
    const first = await ana.api<SocialState>('POST', '/me/social-rules');
    expect(first.rulesAcceptedAt).toBeGreaterThan(0);
    clock.ms += 60_000;
    expect(await ana.api<SocialState>('POST', '/me/social-rules')).toEqual(first);
    expect(await ana.api<SocialState>('GET', '/me/social')).toEqual(first);
    await expect(t.api('POST', '/me/social-rules')).rejects.toMatchObject({ code: 'unauthenticated' });
    for (const p of [bo, cy, dee, eve]) await p.api('POST', '/me/social-rules');
  });

  it('posts a line of text, within the length and the wording rules', async () => {
    const item = await post(ana, { kind: 'text', text: '  Running hot tonight  ', style: 'ice-2', caption: 'gg' });
    expect(item).toMatchObject({
      kind: 'text', audience: 'friends', audienceGroupId: null, token: '', caption: 'gg', pinned: false, status: 'live', seen: true, myReaction: null,
      activity: { views: 0, reactions: 0 }, body: { kind: 'text', text: 'Running hot tonight', style: 'ice-2' },
    });
    expect(item.expiresAt - item.postedAt).toBe(DAY);
    await expect(post(ana, { kind: 'text', text: 'x'.repeat(MAX_STORY_TEXT) })).resolves.toMatchObject({ kind: 'text' });
    const refused: Record<string, unknown>[] = [
      { kind: 'text', text: 'x'.repeat(MAX_STORY_TEXT + 1) }, { kind: 'text', text: '   ' }, { kind: 'text' }, { kind: 'text', text: 42 },
      { kind: 'text', text: 'fine', style: 'Not A Style!' }, { kind: 'text', text: 'fine', audience: 'everyone' }, { kind: 'text', text: 'fine', audience: 'group' },
      { kind: 'photo', text: 'fine' }, { kind: 'text', text: 'fine', caption: 'c'.repeat(81) },
      // The wording filter: web links in any spelling, and the plainest abuse, with the usual letter swaps.
      { kind: 'text', text: 'free chips at http://chips.example' }, { kind: 'text', text: 'join www.bestpoker.net now' }, { kind: 'text', text: 'see pokerdeals.com' },
      { kind: 'text', text: 'go to pokerdeals (dot) com' }, { kind: 'text', text: 'you r3tard' }, { kind: 'text', text: 'K Y S' }, { kind: 'text', text: 'just kill yourself' },
      { kind: 'text', text: 'fine', caption: 'more at cheap.bet' },
      { kind: 'poll', text: 'Which?', options: ['this', 'sluts'] }, { kind: 'poll', text: 'visit win.casino ?', options: ['a', 'b'] },
    ];
    for (const body of refused) expect(await code(post(ana, body)), JSON.stringify(body)).toBe('invalid');
    // Ordinary poker talk with dots, numbers and sentences is not a link.
    const fine = ['Great game. Me next.', 'Up 3.5 buy-ins', 'AK vs QQ... again', 'Scraped by on the river', 'Classic grape soda night'];
    for (const text of fine) expect(await code(post(ana, { kind: 'text', text })), text).toBe('ok');
    // A group story is for a group the poster is in.
    const other = await eve.api<GroupDetail>('POST', '/groups', { name: 'Elsewhere', description: '', rules: '', privacy: 'private' });
    expect(await code(post(ana, { kind: 'text', text: 'fine', audience: 'group', audienceGroupId: other.id }))).toBe('forbidden');
    expect(await code(post(ana, { kind: 'text', text: 'fine', audience: 'group', audienceGroupId: 'nope' }))).toBe('invalid');
    // Nothing that was refused was stored.
    expect((await storyOf(ana, ana)).map((i) => i.body.kind === 'text' && i.body.text)).toEqual(['Running hot tonight', 'x'.repeat(MAX_STORY_TEXT), ...fine]);
  });

  it('runs a two-way poll: one vote each, and the count only after voting', async () => {
    for (const options of [['only one'], ['a', 'b', 'c'], ['same', 'Same'], ['', 'b'], 'ab', ['a', 'o'.repeat(41)]]) {
      expect(await code(post(ana, { kind: 'poll', text: 'Which?', options })), JSON.stringify(options)).toBe('invalid');
    }
    expect(await code(post(ana, { kind: 'poll', options: ['a', 'b'] }))).toBe('invalid');
    const poll = await post(ana, { kind: 'poll', text: 'Call or fold?', options: ['Call', 'Fold'] });
    expect(poll.body).toEqual({ kind: 'poll', text: 'Call or fold?', options: ['Call', 'Fold'], myVote: null, votes: [0, 0], closed: false });
    const seenBy = async (viewer: Player) => (await storyOf(viewer, ana)).find((i) => i.id === poll.id)!.body;
    // Before voting a friend is not shown the count.
    expect(await seenBy(bo)).toMatchObject({ myVote: null, votes: null });
    for (const option of [2, -1, '0', null]) expect(await code(bo.api('POST', `/stories/${poll.id}/vote`, { option }))).toBe('invalid');
    expect(await bo.api<PollResult>('POST', `/stories/${poll.id}/vote`, { option: 0 })).toEqual({ myVote: 0, votes: [1, 0] });
    expect(await code(bo.api('POST', `/stories/${poll.id}/vote`, { option: 1 }))).toBe('conflict');
    expect(await seenBy(cy)).toMatchObject({ myVote: null, votes: null });
    expect(await cy.api<PollResult>('POST', `/stories/${poll.id}/vote`, { option: 1 })).toEqual({ myVote: 1, votes: [1, 1] });
    expect(await seenBy(bo)).toMatchObject({ myVote: 0, votes: [1, 1] });
    expect(await seenBy(ana)).toMatchObject({ myVote: null, votes: [1, 1] });
    // Not your own poll, not a poll you cannot see, and not something that is not a poll.
    expect(await code(ana.api('POST', `/stories/${poll.id}/vote`, { option: 0 }))).toBe('invalid');
    expect(await code(dee.api('POST', `/stories/${poll.id}/vote`, { option: 0 }))).toBe('notFound');
    const text = (await storyOf(bo, ana))[0]!;
    expect(await code(bo.api('POST', `/stories/${text.id}/vote`, { option: 0 }))).toBe('invalid');
    // Voting counts as having opened it; how each person voted is not shown, to the poster or anyone.
    const viewers = await ana.api<StoryViewer[]>('GET', `/stories/${poll.id}/viewers`);
    expect(viewers.map((v) => v.user.id).sort()).toEqual([bo.id, cy.id].sort());
    expect(JSON.stringify(viewers)).not.toContain('option');
  });

  it('posts a recap in big blinds, with the result only if asked for', async () => {
    expect(await code(post(ana, { kind: 'recap' }))).toBe('invalid');   // nothing played yet
    await ana.sit(cellarTable.id, 0, 10_00); await cy.sit(cellarTable.id, 1, 10_00);
    for (let n = 1; n <= 3; n += 1) {
      await ana.until(() => ana.views.get(cellarTable.id)?.hand?.handNumber === n, `hand ${n}`);
      await playOut([ana, cy], cellarTable.id, n);
      await ana.until(() => ana.view(cellarTable.id).handsPlayed >= n, 'the hand to be recorded');
    }
    const played = (await t.db.query<{ net: number; total_pot: number; big_blind: number }>(
      'SELECT hp.net, h.total_pot, h.big_blind FROM hand_player hp JOIN hand_record h ON h.id = hp.hand_id WHERE hp.user_id = $1', [ana.id])).rows;
    expect(played.length).toBeGreaterThanOrEqual(3);
    const bb = (cents: number, bigBlind: number): number => Math.round((Number(cents) * 100) / Number(bigBlind));
    const plain = await post(ana, { kind: 'recap' });
    expect(plain.body).toEqual({ kind: 'recap', hours: 24, hands: played.length, biggestPotBb: Math.max(...played.map((h) => bb(h.total_pot, h.big_blind))), result: null });
    const withResult = await post(ana, { kind: 'recap', showResult: true });
    const nets = played.map((h) => bb(h.net, h.big_blind));
    expect(withResult.body).toMatchObject({ kind: 'recap', hands: played.length, result: { netBb: nets.reduce((a, b) => a + b, 0), bestBb: Math.max(...nets) } });
    // The friend sees what the poster chose, and nothing in it is a card, a hand or a table.
    const seen = (await storyOf(bo, ana)).filter((i) => i.kind === 'recap');
    expect(seen.map((i) => i.body)).toEqual([plain.body, withResult.body]);
    expect(JSON.stringify(seen)).not.toMatch(ANY_CARD);
    expect(JSON.stringify(seen)).not.toContain(cellarTable.id);
    // The numbers were fixed when it was posted: another hand does not change them.
    const more = ana.view(cellarTable.id).handsPlayed + 1;
    await ana.until(() => ana.views.get(cellarTable.id)?.hand?.handNumber === more, 'one more hand');
    await playOut([ana, cy], cellarTable.id, more);
    await ana.until(() => ana.view(cellarTable.id).handsPlayed >= more, 'the hand to be recorded');
    expect((await storyOf(bo, ana)).find((i) => i.id === plain.id)!.body).toEqual(plain.body);
    // A poster with no hands in the last day has nothing to recap.
    expect(await code(post(bo, { kind: 'recap' }))).toBe('invalid');
  });

  it('invites to a group or a table the poster belongs to, and never shows a private table to someone outside its group', async () => {
    expect(await code(post(ana, { kind: 'invite' }))).toBe('invalid');
    expect(await code(post(ana, { kind: 'invite', groupId: cellar.id, tableId: cellarTable.id }))).toBe('invalid');
    const elsewhere = await eve.api<GroupDetail>('POST', '/groups', { name: 'Far away', description: '', rules: '', privacy: 'private' });
    const farTable = await eve.api<TableSummary>('POST', `/groups/${elsewhere.id}/tables`, { ...defaultTableConfig(t.config), name: 'Far table', actionSeconds: 20 });
    expect(await code(post(ana, { kind: 'invite', groupId: elsewhere.id }))).toBe('forbidden');
    expect(await code(post(ana, { kind: 'invite', tableId: farTable.id }))).toBe('forbidden');
    expect(await code(post(ana, { kind: 'invite', groupId: randomUUID() }))).toBe('forbidden');
    expect(await code(post(ana, { kind: 'invite', tableId: randomUUID() }))).toBe('notFound');
    expect(await code(post(ana, { kind: 'invite', groupId: 'x' }))).toBe('notFound');

    // To a group: friends get a card for it, with the way in.
    const toGroup = await post(ana, { kind: 'invite', groupId: cellar.id, caption: 'come play' });
    const card = { id: cellar.id, name: 'Cellar', privacy: 'private', memberCount: 3, inviteCode: cellar.inviteCode };
    expect(toGroup.body).toEqual({ kind: 'invite', table: null, group: { ...card, member: true } });
    expect((await storyOf(bo, ana)).find((i) => i.id === toGroup.id)!.body).toEqual({ kind: 'invite', table: null, group: { ...card, member: false } });
    expect((await storyOf(cy, ana)).find((i) => i.id === toGroup.id)!.body).toEqual({ kind: 'invite', table: null, group: { ...card, member: true } });

    // To a table in the private cellar: a friend outside the cellar is not shown the story at all.
    const toTable = await post(ana, { kind: 'invite', tableId: cellarTable.id });
    expect(toTable.body).toMatchObject({ kind: 'invite', group: null, table: { tableId: cellarTable.id, name: 'Cellar table', groupId: cellar.id, groupName: 'Cellar', member: true, seated: 2 } });
    expect((await storyOf(cy, ana)).find((i) => i.id === toTable.id)!.body).toMatchObject({ table: { tableId: cellarTable.id, member: true } });
    const outside = await storyOf(bo, ana);
    expect(outside.some((i) => i.id === toTable.id)).toBe(false);
    for (const text of [JSON.stringify(outside), JSON.stringify(await bo.api('GET', '/stories/tray')), JSON.stringify(await bo.api('GET', `/people/${ana.id}`))]) {
      expect(text).not.toContain(cellarTable.id);
      expect(text).not.toContain('Cellar table');
    }
    for (const act of [bo.api('POST', `/stories/${toTable.id}/reaction`, { emote: 'gg' }), bo.api('POST', `/stories/${toTable.id}/reply`, { text: 'where?' }),
      bo.api('POST', '/reports', { kind: 'story', id: toTable.id, reason: 'spam' })]) expect(await code(act)).toBe('notFound');
    expect((await bo.api<{ seen: number }>('POST', '/stories/views', { ids: [toTable.id] })).seen).toBe(0);
    // A table in the main room, where everyone is: every friend sees it.
    const mainTable = await newTable(t, ana, { name: 'Open table' });
    const toMain = await post(ana, { kind: 'invite', tableId: mainTable.id });
    expect((await storyOf(bo, ana)).find((i) => i.id === toMain.id)!.body).toMatchObject({ kind: 'invite', table: { tableId: mainTable.id, name: 'Open table', member: true } });
  });

  it('shows "at this table" while the poster sits there, to people who may know about the table, and ends it when they get up', async () => {
    const mainTable = await newTable(t, eve, { name: 'Somewhere else' });
    for (const tableId of [mainTable.id, randomUUID(), 'x', undefined]) expect(await code(post(ana, { kind: 'live', tableId }))).toBe('forbidden');   // not sitting there
    expect(await code(post(bo, { kind: 'live', tableId: cellarTable.id }))).toBe('forbidden');

    const live = await post(ana, { kind: 'live', tableId: cellarTable.id });
    expect(live.body).toMatchObject({ kind: 'live', table: { tableId: cellarTable.id, name: 'Cellar table', seated: 2, groupId: cellar.id, member: true } });
    expect((await post(ana, { kind: 'live', tableId: cellarTable.id })).id).toBe(live.id);   // once per table
    expect(await code(ana.api('PUT', `/stories/${live.id}/pin`))).toBe('invalid');

    // cy is a friend and in the cellar: sees it, and ana moves to the front of cy's row.
    const row = (await cy.api<StoryTray>('GET', '/stories/tray')).entries;
    expect(row[0]).toMatchObject({ user: { id: ana.id }, live: { tableId: cellarTable.id, name: 'Cellar table' } });
    expect((await storyOf(cy, ana)).find((i) => i.id === live.id)!.body).toMatchObject({ kind: 'live', table: { tableId: cellarTable.id } });
    // bo is a friend outside the cellar: no sign of the table anywhere, while a hand is being played there.
    await ana.until(() => ana.views.get(cellarTable.id)?.hand && !ana.view(cellarTable.id).hand!.winners, 'a hand in progress');
    const forBo = [await bo.api<StoryTray>('GET', '/stories/tray'), await storyOf(bo, ana), await bo.api('GET', '/stories'), await bo.api('GET', `/people/${ana.id}`), await bo.api('GET', '/friends')];
    expect((forBo[0] as StoryTray).entries.find((e) => e.user.id === ana.id)).toMatchObject({ live: null });
    expect(JSON.stringify(forBo)).not.toContain(cellarTable.id);
    expect(JSON.stringify(forBo)).not.toContain('Cellar table');
    expect(await code(bo.api('POST', `/stories/${live.id}/reaction`, { emote: 'gl' }))).toBe('notFound');
    // dee is in the cellar but not a friend: the story was for friends. One posted to the cellar reaches dee.
    expect((await dee.api<StoryTray>('GET', '/stories/tray')).entries).toEqual([]);
    const toCellar = await post(ana, { kind: 'live', tableId: cellarTable.id, audience: 'group', audienceGroupId: cellar.id });
    expect(toCellar.id).not.toBe(live.id);
    expect((await dee.api<StoryTray>('GET', '/stories/tray')).entries).toMatchObject([{ user: { id: ana.id }, count: 1, live: { tableId: cellarTable.id } }]);
    // It says where, never what: no cards in any of it, for anyone, mid-hand.
    for (const viewer of [ana, cy, dee]) expect(JSON.stringify([await viewer.api('GET', '/stories/tray'), await storyOf(viewer, ana)])).not.toMatch(ANY_CARD);

    // ana gets up: both end there and then, and the people who could see them are told.
    await new Promise((resolve) => setTimeout(resolve, 600));   // let pings held back from the posts above go out first
    const before = [pings(cy), pings(dee), pings(bo)];
    await playOut([ana, cy], cellarTable.id, ana.view(cellarTable.id).hand!.handNumber);
    await leave(ana, cellarTable.id);
    await cy.until(() => pings(cy) > before[0]!, 'cy to be told');
    await dee.until(() => pings(dee) > before[1]!, 'dee to be told');
    expect(pings(bo)).toBe(before[2]);
    expect((await cy.api<StoryTray>('GET', '/stories/tray')).entries.find((e) => e.user.id === ana.id)).toMatchObject({ live: null });
    expect((await dee.api<StoryTray>('GET', '/stories/tray')).entries).toEqual([]);
    expect((await storyOf(ana, ana)).some((i) => i.kind === 'live')).toBe(false);
    expect((await t.db.query<{ status: string }>('SELECT status FROM story WHERE id = ANY($1::uuid[])', [[live.id, toCellar.id]])).rows.map((r) => r.status)).toEqual(['expired', 'expired']);
    await leave(cy, cellarTable.id);

    // The sweep ends one whose poster is no longer at the table, if the moment they got up was missed.
    await t.db.query(`INSERT INTO story (user_id, kind, audience, body, created_at, expires_at) VALUES ($1, 'live', 'friends', $2::jsonb, $3, $4)`,
      [ana.id, JSON.stringify({ tableId: cellarTable.id }), new Date(Date.now() + clock.ms), new Date(Date.now() + clock.ms + DAY)]);
    expect((await storyOf(cy, ana)).some((i) => i.kind === 'live')).toBe(false);   // reads check the seat themselves
    expect(await t.app.stories.sweep()).toBe(1);
    expect(await t.app.stories.sweep()).toBe(0);
  });

  it('records who opened a story and one reaction each, shown to the poster only', async () => {
    const item = await post(ana, { kind: 'text', text: 'react to this' });
    for (const emote of ['nope', '', 5, undefined]) expect(await code(bo.api('POST', `/stories/${item.id}/reaction`, { emote }))).toBe('invalid');
    expect(await code(ana.api('POST', `/stories/${item.id}/reaction`, { emote: 'gg' }))).toBe('invalid');   // your own
    const mineFor = async (viewer: Player) => (await storyOf(viewer, ana)).find((i) => i.id === item.id)!;
    expect(await mineFor(bo)).toMatchObject({ seen: false, myReaction: null, activity: null });

    await bo.api('POST', `/stories/${item.id}/reaction`, { emote: 'fire' });
    expect(await mineFor(bo)).toMatchObject({ seen: true, myReaction: 'fire', activity: null });
    // Another friend learns nothing of it.
    const forCy = JSON.stringify([await mineFor(cy), await cy.api('GET', '/stories/tray'), await cy.api('GET', `/people/${ana.id}`)]);
    expect(forCy).not.toContain(bo.id);
    expect(forCy).not.toContain('fire');
    expect(await code(cy.api('GET', `/stories/${item.id}/viewers`))).toBe('notFound');
    // A second reaction replaces the first.
    await bo.api('POST', `/stories/${item.id}/reaction`, { emote: 'gg' });
    expect((await mineFor(ana)).activity).toEqual({ views: 1, reactions: 1 });

    // Opening stories in a batch.
    expect(await code(cy.api('POST', '/stories/views', { ids: [item.id, 'not-an-id'] }))).toBe('invalid');
    expect(await code(cy.api('POST', '/stories/views', { ids: 'x' }))).toBe('invalid');
    expect(await code(cy.api('POST', '/stories/views', { ids: Array.from({ length: MAX_VIEW_BATCH + 1 }, () => randomUUID()) }))).toBe('invalid');
    clock.ms += 1000;
    expect(await cy.api('POST', '/stories/views', { ids: [item.id, randomUUID()] })).toEqual({ seen: 1 });
    expect(await cy.api('POST', '/stories/views', { ids: [item.id] })).toEqual({ seen: 1 });   // again: still one view
    expect(await ana.api('POST', '/stories/views', { ids: [item.id] })).toEqual({ seen: 0 });   // your own does not count
    expect(await dee.api('POST', '/stories/views', { ids: [item.id] })).toEqual({ seen: 0 });   // not for dee
    const viewers = await ana.api<StoryViewer[]>('GET', `/stories/${item.id}/viewers`);
    expect(viewers.map((v) => [v.user.id, v.reaction])).toEqual([[cy.id, null], [bo.id, 'gg']]);
    expect((await mineFor(ana)).activity).toEqual({ views: 2, reactions: 1 });

    await bo.api('DELETE', `/stories/${item.id}/reaction`);
    expect((await ana.api<StoryViewer[]>('GET', `/stories/${item.id}/viewers`)).map((v) => v.reaction)).toEqual([null, null]);
    expect(await mineFor(bo)).toMatchObject({ seen: true, myReaction: null });
  });

  it('turns a reply into a direct message that quotes the story, between friends only', async () => {
    const item = await post(ana, { kind: 'text', text: 'reply to this' });
    const before = ana.events.length;
    const sent = await bo.api<ChatMessage>('POST', `/stories/${item.id}/reply`, { text: 'nice one' });
    expect(sent).toMatchObject({ channel: dmChannel(ana.id, bo.id), text: 'nice one', from: { id: bo.id }, story: { id: item.id, ended: false, kind: 'text', preview: 'reply to this' } });
    const arrived = await ana.until(() => ana.events.slice(before).find((e) => e.type === 'chat.message'), 'the reply to arrive');
    expect(arrived.type === 'chat.message' && arrived.message.id).toBe(sent.id);
    for (const reader of [ana, bo]) {
      const thread = await reader.api<ChatMessage[]>('GET', `/chat/${dmChannel(ana.id, bo.id)}`);
      expect(thread.at(-1)).toMatchObject({ id: sent.id, story: { id: item.id, ended: false, preview: 'reply to this' } });
    }
    expect((await ana.api<Conversation[]>('GET', '/messages'))[0]).toMatchObject({ user: { id: bo.id }, lastText: 'nice one', fromMe: false, unread: 1 });
    // An ordinary message carries no story.
    await ana.send({ type: 'chat.send', channel: dmChannel(ana.id, bo.id), text: 'thanks' });
    expect((await bo.api<ChatMessage[]>('GET', `/chat/${dmChannel(ana.id, bo.id)}`)).at(-1)!.story ?? null).toBeNull();

    expect(await code(bo.api('POST', `/stories/${item.id}/reply`, { text: '   ' }))).toBe('invalid');
    expect(await code(bo.api('POST', `/stories/${item.id}/reply`, {}))).toBe('invalid');
    expect(await code(ana.api('POST', `/stories/${item.id}/reply`, { text: 'me' }))).toBe('invalid');
    expect(await code(dee.api('POST', `/stories/${item.id}/reply`, { text: 'hi' }))).toBe('notFound');
    // A group member who is not a friend can see and react to a group story, but messages are for friends.
    const toCellar = await post(ana, { kind: 'text', text: 'cellar news', audience: 'group', audienceGroupId: cellar.id });
    await dee.api('POST', `/stories/${toCellar.id}/reaction`, { emote: 'ty' });
    expect(await code(dee.api('POST', `/stories/${toCellar.id}/reply`, { text: 'hi' }))).toBe('forbidden');

    // The poster takes the story down: the message stays and reads "story ended".
    await ana.api('DELETE', `/stories/${item.id}`);
    for (const reader of [ana, bo]) {
      const thread = await reader.api<ChatMessage[]>('GET', `/chat/${dmChannel(ana.id, bo.id)}`);
      expect(thread.find((m) => m.id === sent.id)).toMatchObject({ text: 'nice one', story: { id: item.id, ended: true, kind: null, preview: null } });
    }
    expect(await code(bo.api('POST', `/stories/${item.id}/reply`, { text: 'still there?' }))).toBe('notFound');
    expect((await t.db.query('SELECT 1 FROM story_view WHERE story_id = $1', [item.id])).rowCount).toBe(0);
  });

  it('pins up to twelve stories to the profile', async () => {
    const made: StoryItem[] = [];
    for (let i = 0; i <= MAX_PINNED_STORIES; i += 1) made.push(await post(ana, { kind: 'text', text: `keeper ${i}` }));
    for (const item of made.slice(0, MAX_PINNED_STORIES)) expect(await ana.api<StoryItem>('PUT', `/stories/${item.id}/pin`)).toMatchObject({ id: item.id, pinned: true });
    const last = made[MAX_PINNED_STORIES]!;
    expect(await code(ana.api('PUT', `/stories/${last.id}/pin`))).toBe('limitExceeded');
    expect(await ana.api<StoryItem>('PUT', `/stories/${made[0]!.id}/pin`)).toMatchObject({ pinned: true });   // pinning twice is fine
    expect(await ana.api<StoryItem>('DELETE', `/stories/${made[0]!.id}/pin`)).toMatchObject({ pinned: false });
    expect(await ana.api<StoryItem>('PUT', `/stories/${last.id}/pin`)).toMatchObject({ pinned: true });
    const profile = await bo.api<Profile>('GET', `/people/${ana.id}`);
    expect(profile.pinned.map((i) => i.id)).toEqual(made.slice(1).map((i) => i.id));
    expect(profile.pinned.every((i) => i.pinned && i.activity === null)).toBe(true);
    expect((await eve.api<Profile>('GET', `/people/${ana.id}`)).pinned).toEqual([]);
    for (const item of made.slice(3)) await ana.api('DELETE', `/stories/${item.id}/pin`);
  });

  it('sends "stories changed" at once, then at most once per interval however much happens', async () => {
    await new Promise((resolve) => setTimeout(resolve, 500));   // let anything already waiting go out
    const start = pings(bo);
    const first = await post(ana, { kind: 'text', text: 'burst 1' });
    await bo.until(() => pings(bo) === start + 1, 'the first ping');
    for (let i = 2; i <= 5; i += 1) await post(ana, { kind: 'text', text: `burst ${i}` });
    await ana.api('DELETE', `/stories/${first.id}`);
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(pings(bo)).toBe(start + 2);
    // The event says only that something changed: the client fetches what it may see.
    expect(bo.events.filter((e) => e.type === 'stories.changed').at(-1)).toEqual({ type: 'stories.changed' });
    expect(pings(eve)).toBe(0);
  });

  it('after a day: a pinned poll is closed with its result, "at this table" is over, and replies read "story ended"', async () => {
    const poll = await post(ana, { kind: 'poll', text: 'Still here tomorrow?', options: ['Yes', 'No'] });
    await ana.api('PUT', `/stories/${poll.id}/pin`);
    await bo.api('POST', `/stories/${poll.id}/vote`, { option: 0 });
    const text = await post(ana, { kind: 'text', text: 'gone tomorrow' });
    const reply = await cy.api<ChatMessage>('POST', `/stories/${text.id}/reply`, { text: 'see you' });
    const table = await newTable(t, ana, { name: 'All night' });
    await ana.sit(table.id, 0, 10_00);
    const live = await post(ana, { kind: 'live', tableId: table.id });
    expect((await bo.api<StoryTray>('GET', '/stories/tray')).entries[0]).toMatchObject({ user: { id: ana.id }, live: { tableId: table.id } });

    clock.ms += DAY + 60_000;
    // Still sitting there, but a day is a day.
    expect((await bo.api<StoryTray>('GET', '/stories/tray')).entries.some((e) => e.user.id === ana.id)).toBe(false);
    expect(await storyOf(bo, ana)).toEqual([]);
    expect(await code(bo.api('POST', `/stories/${live.id}/reaction`, { emote: 'gl' }))).toBe('notFound');
    // The pinned poll shows its result to everyone who may see it, and takes no more votes.
    const pinned = (await cy.api<Profile>('GET', `/people/${ana.id}`)).pinned.find((i) => i.id === poll.id)!;
    expect(pinned.body).toEqual({ kind: 'poll', text: 'Still here tomorrow?', options: ['Yes', 'No'], myVote: null, votes: [1, 0], closed: true });
    expect(await code(cy.api('POST', `/stories/${poll.id}/vote`, { option: 1 }))).toBe('conflict');
    const thread = await cy.api<ChatMessage[]>('GET', `/chat/${dmChannel(ana.id, cy.id)}`);
    expect(thread.find((m) => m.id === reply.id)!.story).toEqual({ id: text.id, ended: true, kind: null, preview: null });
    expect(await t.app.stories.sweep()).toBeGreaterThan(10);
    expect((await t.db.query(`SELECT 1 FROM story WHERE status IN ('live', 'hidden') AND NOT kept AND expires_at <= $1`, [new Date(Date.now() + clock.ms)])).rowCount).toBe(0);
    expect((await t.db.query<{ status: string }>('SELECT status FROM story WHERE id = $1', [poll.id])).rows[0]!.status).toBe('live');
    await leave(ana, table.id);
    expect(t.errors).toEqual([]);
  });
});

describe('the row of posters along the top', () => {
  let t: TestApp;
  const clock = { ms: 0 };
  let vic: Player;
  let posters: Player[];
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const N = STORY_TRAY_PAGE + 3;

  beforeAll(async () => {
    t = await startTestApp({ clock, config: social({}) });
    vic = await t.player('vic_viewer');
    posters = [];
    for (let i = 1; i <= N; i += 1) posters.push(await t.player(`tp${String(i).padStart(2, '0')}`));
    for (const p of [vic, ...posters]) await p.api('POST', '/me/social-rules');
    for (const p of posters) {
      await t.api('POST', '/admin/api/dev/friendships', { userId: vic.id, friendId: p.id }, admin());
      clock.ms += 1000;
      await p.api('POST', '/stories', { kind: 'text', text: `from ${p.me.user.username}` });
    }
  }, 60_000);
  afterAll(async () => { await t.stop(); });

  const poster = (n: number): Player => posters[n - 1]!;
  const range = (from: number, to: number): Player[] => Array.from({ length: from - to + 1 }, (_, i) => poster(from - i));
  async function pages(): Promise<{ users: string[][]; all: StoryTray['entries'] }> {
    const users: string[][] = [];
    const all: StoryTray['entries'] = [];
    let cursor: string | null = null;
    do {
      const page: StoryTray = await vic.api<StoryTray>('GET', `/stories/tray${cursor ? `?cursor=${cursor}` : ''}`);
      users.push(page.entries.map((e) => e.user.username));
      all.push(...page.entries);
      cursor = page.nextCursor;
    } while (cursor && users.length < 10);
    return { users, all };
  }
  const usernames = (list: Player[]): string[] => list.map((p) => p.me.user.username);

  it('is ordered me, people at a table, unseen newest first, then seen, thirty to a page', async () => {
    // Nothing of my own yet: everyone unseen, newest first.
    let got = await pages();
    expect(got.users).toEqual([usernames(range(N, 4)), usernames(range(3, 1))]);
    expect(got.all.every((e) => e.count === 1 && e.unseen === 1 && !e.mine && e.live === null)).toBe(true);

    // I post, and poster 5 sits down at a table and says so.
    clock.ms += 1000;
    await vic.api('POST', '/stories', { kind: 'text', text: 'mine' });
    const table = await newTable(t, poster(5), { name: 'Tray table' });
    await poster(5).sit(table.id, 0, 10_00);
    clock.ms += 1000;
    await poster(5).api('POST', '/stories', { kind: 'live', tableId: table.id });
    got = await pages();
    expect(got.users).toEqual([usernames([vic, poster(5), ...range(N, 6)]), usernames(range(4, 1))]);
    expect(got.all[0]).toMatchObject({ mine: true, count: 1, unseen: 0 });
    expect(got.all[1]).toMatchObject({ count: 2, unseen: 2, live: { tableId: table.id, name: 'Tray table' } });

    // I open two of them: they go behind everyone I have not opened yet.
    for (const n of [N, 10]) {
      const items = (await vic.api<StoryFeed>('GET', `/stories/user/${poster(n).id}`)).items;
      await vic.api('POST', '/stories/views', { ids: items.map((i) => i.id) });
    }
    got = await pages();
    const unseen = [...range(N - 1, 11), ...range(9, 6), ...range(4, 1)];
    const order = [vic, poster(5), ...unseen, poster(N), poster(10)];
    expect(got.users).toEqual([usernames(order.slice(0, STORY_TRAY_PAGE)), usernames(order.slice(STORY_TRAY_PAGE))]);
    expect(got.all.slice(-2).every((e) => e.unseen === 0)).toBe(true);
    // No one twice, no one missing.
    expect(new Set(got.all.map((e) => e.user.id)).size).toBe(N + 1);

    // A new post from someone I had seen brings them back up among the unseen, at the front of those.
    clock.ms += 1000;
    await poster(10).api('POST', '/stories', { kind: 'text', text: 'again' });
    got = await pages();
    expect(got.users[0]!.slice(0, 3)).toEqual(usernames([vic, poster(5), poster(10)]));
    expect(got.all[2]).toMatchObject({ count: 2, unseen: 1 });

    // Poster 5 gets up: back among the unseen by time.
    await poster(5).send({ type: 'table.leave', tableId: table.id });
    await poster(5).until(() => !poster(5).view(table.id).seats.some((s) => s.user?.id === poster(5).id), 'the seat to empty');
    got = await pages();
    expect(got.users[0]!.slice(0, 3)).toEqual(usernames([vic, poster(10), poster(N - 1)]));
    expect(got.all.find((e) => e.user.id === poster(5).id)).toMatchObject({ count: 1, live: null });
  });

  it('refuses a cursor it did not make, and survives the row changing between pages', async () => {
    for (const cursor of ['garbage', 'e30', Buffer.from('[1,2]').toString('base64url')]) await expect(vic.api('GET', `/stories/tray?cursor=${cursor}`)).rejects.toMatchObject({ code: 'invalid' });
    const first = await vic.api<StoryTray>('GET', '/stories/tray');
    expect(first.entries).toHaveLength(STORY_TRAY_PAGE);
    // The last poster of page one takes their story down before page two is asked for.
    const lastOne = posters.find((p) => p.id === first.entries.at(-1)!.user.id)!;
    const theirs = (await lastOne.api<StoryFeed>('GET', `/stories/user/${lastOne.id}`)).items;
    for (const item of theirs) await lastOne.api('DELETE', `/stories/${item.id}`);
    const second = await vic.api<StoryTray>('GET', `/stories/tray?cursor=${first.nextCursor}`);
    expect(second.nextCursor).toBeNull();
    const seen = new Set(first.entries.map((e) => e.user.id));
    expect(second.entries.length).toBe(N + 1 - STORY_TRAY_PAGE);
    expect(second.entries.some((e) => seen.has(e.user.id))).toBe(false);
    expect(t.errors).toEqual([]);
  });
});

describe('limits on posting', () => {
  it('caps how many stories are up at once and how many are posted in an hour', async () => {
    const clock = { ms: 0 };
    const t = await startTestApp({ clock, config: social({ postsPerHour: 4, activeStories: 2 }) });
    try {
      const pia = await t.player('pia');
      await pia.api('POST', '/me/social-rules');
      const post = (text: string) => pia.api<StoryItem>('POST', '/stories', { kind: 'text', text });
      const a = await post('one');
      const b = await post('two');
      await expect(post('three')).rejects.toMatchObject({ code: 'rateLimited', message: expect.stringContaining('full') });
      await pia.api('DELETE', `/stories/${a.id}`);
      await post('three');
      await pia.api('DELETE', `/stories/${b.id}`);
      await post('four');
      await pia.api('DELETE', `/stories/${(await pia.api<StoryFeed>('GET', `/stories/user/${pia.id}`)).items[0]!.id}`);
      await expect(post('five')).rejects.toMatchObject({ code: 'rateLimited', message: expect.stringContaining('hour') });
      clock.ms += 3_600_000;
      await expect(post('five')).resolves.toMatchObject({ kind: 'text' });
    } finally { await t.stop(); }
  });

  it('with real money on, text and polls are for verified accounts; the wordless kinds are not held back', async () => {
    const t = await startTestApp({ config: { realMoney: true } });
    try {
      const rob = await t.player('rob');
      expect(await rob.api<SocialState>('GET', '/me/social')).toMatchObject({ canPostText: false });
      await rob.api('POST', '/me/social-rules');
      expect(await code(rob.api('POST', '/stories', { kind: 'text', text: 'hello' }))).toBe('identityRequired');
      expect(await code(rob.api('POST', '/stories', { kind: 'poll', text: 'a or b?', options: ['a', 'b'] }))).toBe('identityRequired');
      await expect(rob.api<StoryItem>('POST', '/stories', { kind: 'invite', groupId: t.app.defaultGroupId })).resolves.toMatchObject({ kind: 'invite' });
      await t.db.query(`UPDATE app_user SET identity_status = 'verified' WHERE id = $1`, [rob.id]);
      expect(await rob.api<SocialState>('GET', '/me/social')).toMatchObject({ canPostText: true });
      await expect(rob.api<StoryItem>('POST', '/stories', { kind: 'text', text: 'hello' })).resolves.toMatchObject({ kind: 'text' });
      expect(t.errors).toEqual([]);
    } finally { await t.stop(); }
  });

  it('keeps the older "send a hand" route working for today\'s app, with the wording filter on its caption', async () => {
    const t = await startTestApp();
    try {
      const [kit, lou] = await Promise.all([t.player('kit'), t.player('lou')]) as [Player, Player];
      const table = await newTable(t, kit);
      await kit.sit(table.id, 0, 10_00); await lou.sit(table.id, 1, 10_00);
      await kit.until(() => kit.views.get(table.id)?.hand, 'a hand');
      await playOut([kit, lou], table.id, 1);
      await kit.until(() => kit.view(table.id).handsPlayed >= 1, 'the hand to be recorded');
      const handId = (await kit.api<HandHistorySummary[]>('GET', '/hands'))[0]!.handId;
      // Today's app has no rules screen, so this one route posts a hand story without it. Every other check applies.
      expect(await code(kit.api('POST', `/hands/${handId}/send`, { story: true, caption: 'more at chips.bet' }))).toBe('invalid');
      const sent = await kit.api<ShareHandResult>('POST', `/hands/${handId}/send`, { story: true, caption: 'what a river' });
      expect(sent.story).toMatchObject({ kind: 'hand', caption: 'what a river', token: sent.token, body: { kind: 'hand', amounts: 'bb', hideNames: false } });
      expect(await code(kit.api('POST', '/stories', { kind: 'hand', handId }))).toBe('forbidden');   // the new route asks for the rules
      // An account an administrator has stopped from posting cannot use either.
      await t.api('POST', `/admin/api/users/${kit.id}/social-status`, { status: 'muted' }, { 'x-admin-token': t.config.adminToken });
      await kit.api('DELETE', `/stories/${sent.story!.id}`);
      expect(await code(kit.api('POST', `/hands/${handId}/send`, { story: true }))).toBe('forbidden');
      expect(t.errors).toEqual([]);
    } finally { await t.stop(); }
  });
});
