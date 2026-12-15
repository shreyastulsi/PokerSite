import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  REPORTS_TO_HIDE, dmChannel,
  type AuditLogRow, type AdminReportRow, type AdminUserRow, type ChatMessage, type Conversation, type Friend, type GroupDetail, type Person, type Profile,
  type PublicUser, type SocialState, type StoryFeed, type StoryItem,
} from '@poker/protocol';
import { textProblem } from '../../src/app/safety';
import { newTable, playOut, startTestApp, testConfig, type Player, type TestApp } from '../support/harness';

const code = async (call: Promise<unknown>): Promise<string> => call.then(() => 'ok', (error: { code?: string }) => error.code ?? 'error');

/**
 * Blocking, reporting and what an administrator does about a report; the close-friends list; profiles;
 * and unread counts kept on the server.
 */
describe('blocks, reports, profiles and unread counts', () => {
  let t: TestApp;
  const clock = { ms: 0 };
  let amy: Player; let ben: Player; let cal: Player; let dot: Player; let eli: Player; let fox: Player;
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const befriend = (a: Player, b: Player) => t.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, admin());
  const post = (who: Player, body: Record<string, unknown>): Promise<StoryItem> => who.api<StoryItem>('POST', '/stories', body);
  const dm = async (from: Player, to: Player, text: string): Promise<void> => { await from.send({ type: 'chat.send', channel: dmChannel(from.id, to.id), text }); };
  const reports = (): Promise<AdminReportRow[]> => t.api<AdminReportRow[]>('GET', '/admin/api/reports', undefined, admin());
  const audit = (): Promise<AuditLogRow[]> => t.api<AuditLogRow[]>('GET', '/admin/api/audit', undefined, admin());

  beforeAll(async () => {
    t = await startTestApp({ clock, config: { social: { ...testConfig().social, postsPerHour: 500, activeStories: 500, readsPerMinute: 100_000, actionsPerMinute: 100_000, changedEventMs: 0 } } });
    [amy, ben, cal, dot, eli, fox] = await Promise.all(['amy', 'ben_block', 'cal', 'dot', 'eli', 'fox'].map((n) => t.player(n))) as [Player, Player, Player, Player, Player, Player];
    for (const p of [amy, ben, cal, dot, eli, fox]) await p.api('POST', '/me/social-rules');
    for (const [a, b] of [[amy, ben], [amy, cal], [amy, dot], [amy, eli], [ben, cal], [cal, dot]] as const) await befriend(a, b);
  });
  afterAll(async () => { await t.stop(); });

  it('keeps a close-friends list of friends only, private to its owner', async () => {
    expect(await amy.api('GET', '/close-friends')).toEqual([]);
    await amy.api('PUT', `/close-friends/${cal.id}`);
    await amy.api('PUT', `/close-friends/${cal.id}`);   // twice is once
    await amy.api('PUT', `/close-friends/${ben.id}`);
    expect((await amy.api<PublicUser[]>('GET', '/close-friends')).map((u) => u.id).sort()).toEqual([ben.id, cal.id].sort());
    for (const id of [fox.id, amy.id, 'nope']) expect(await code(amy.api('PUT', `/close-friends/${id}`))).toBe('forbidden');   // not a friend, yourself, nobody
    // Being on someone's list is not shown to the person on it, or to anyone else.
    expect(await cal.api('GET', '/close-friends')).toEqual([]);
    expect((await cal.api<Profile>('GET', `/people/${amy.id}`)).closeFriend).toBe(false);
    expect((await amy.api<Profile>('GET', `/people/${cal.id}`)).closeFriend).toBe(true);
    await amy.api('DELETE', `/close-friends/${ben.id}`);
    await amy.api('DELETE', `/close-friends/${ben.id}`);
    expect((await amy.api<PublicUser[]>('GET', '/close-friends')).map((u) => u.id)).toEqual([cal.id]);
    // A close-friends story stops showing to someone taken off the list, and to a friend who is unfriended.
    const item = await post(amy, { kind: 'text', text: 'for the few', audience: 'close' });
    const sees = async (p: Player) => (await p.api<StoryFeed>('GET', `/stories/user/${amy.id}`)).items.some((i) => i.id === item.id);
    expect([await sees(cal), await sees(ben), await sees(dot)]).toEqual([true, false, false]);
    await amy.api('PUT', `/close-friends/${dot.id}`);
    expect(await sees(dot)).toBe(true);
    await amy.api('DELETE', `/friends/${dot.id}`);
    expect(await sees(dot)).toBe(false);
    await befriend(amy, dot);
    expect(await sees(dot)).toBe(false);   // friends again, but no longer on the list
    expect(await code(t.api('GET', '/close-friends'))).toBe('unauthenticated');
  });

  it('shows a profile with no money on it', async () => {
    const table = await newTable(t, amy);
    await amy.sit(table.id, 0, 10_00); await ben.sit(table.id, 1, 10_00);
    await amy.until(() => amy.views.get(table.id)?.hand, 'a hand');
    await playOut([amy, ben], table.id, 1);
    await amy.until(() => amy.view(table.id).handsPlayed >= 1, 'the hand to be recorded');
    for (const p of [amy, ben]) await p.send({ type: 'table.leave', tableId: table.id });
    const club = await amy.api<GroupDetail>('POST', '/groups', { name: 'Amy Club', description: '', rules: '', privacy: 'private' });
    await cal.api('POST', `/groups/${club.id}/join`, { inviteCode: club.inviteCode });
    const pinned = await post(amy, { kind: 'text', text: 'pinned for friends' });
    await amy.api('PUT', `/stories/${pinned.id}/pin`);

    const forCal = await cal.api<Profile>('GET', `/people/${amy.id}`);
    expect(forCal).toMatchObject({
      user: { id: amy.id, username: 'amy' }, relation: 'friends', online: true, closeFriend: false, handsPlayed: 1,
      mutualFriends: 2,   // ben and dot
      pinned: [{ id: pinned.id, pinned: true, activity: null }],
    });
    expect(forCal.groupsInCommon.map((g) => g.name)).toEqual(['Main Room', 'Amy Club']);
    expect(Object.keys(forCal).sort()).toEqual(['closeFriend', 'groupsInCommon', 'handsPlayed', 'mutualFriends', 'online', 'pinned', 'relation', 'user']);
    expect(Object.keys(forCal.user).sort()).toEqual(['avatar', 'displayName', 'id', 'look', 'username', 'verified']);
    // No balance, winnings, phone or stack in any spelling.
    expect(JSON.stringify(forCal)).not.toMatch(/balance|cents|net|won|lost|phone|stack|wallet|\$/i);

    // A stranger gets the public part: no pinned stories, no online state.
    expect(await fox.api<Profile>('GET', `/people/${amy.id}`)).toMatchObject({ relation: 'none', online: false, mutualFriends: 0, pinned: [], handsPlayed: 1 });
    expect(await amy.api<Profile>('GET', `/people/${amy.id}`)).toMatchObject({ relation: 'me', groupsInCommon: [], mutualFriends: 0, pinned: [{ id: pinned.id }] });
    await fox.api('POST', '/friends', { username: 'amy' });
    expect((await fox.api<Profile>('GET', `/people/${amy.id}`)).relation).toBe('outgoing');
    expect((await amy.api<Profile>('GET', `/people/${fox.id}`)).relation).toBe('incoming');
    await amy.api('DELETE', `/friends/${fox.id}`);
    for (const id of ['nope', '00000000-0000-4000-8000-000000000000']) expect(await code(cal.api('GET', `/people/${id}`))).toBe('notFound');
    expect(await code(t.api('GET', `/people/${amy.id}`))).toBe('unauthenticated');
    // A suspended account has no profile.
    await t.api('POST', `/admin/api/users/${fox.id}/suspend`, { reason: 'test' }, admin());
    expect(await code(cal.api('GET', `/people/${fox.id}`))).toBe('notFound');
    await t.api('POST', `/admin/api/users/${fox.id}/unsuspend`, {}, admin());
  });

  it('counts unread messages on the server and clears them when the conversation is marked read', async () => {
    const inbox = async (p: Player, other: Player) => (await p.api<Conversation[]>('GET', '/messages')).find((c) => c.user.id === other.id);
    expect(await inbox(amy, eli)).toBeUndefined();
    await dm(eli, amy, 'one');
    await dm(eli, amy, 'two');
    expect(await inbox(amy, eli)).toMatchObject({ lastText: 'two', fromMe: false, unread: 2 });
    expect(await inbox(eli, amy)).toMatchObject({ lastText: 'two', fromMe: true, unread: 0 });   // your own are never unread
    await dm(amy, eli, 'hi back');
    expect(await inbox(amy, eli)).toMatchObject({ fromMe: true, unread: 2 });   // answering is not the same as reading
    expect(await inbox(eli, amy)).toMatchObject({ unread: 1 });
    expect(await amy.api('POST', `/chat/${dmChannel(amy.id, eli.id)}/read`)).toEqual({ ok: true });
    expect(await inbox(amy, eli)).toMatchObject({ unread: 0 });
    expect(await inbox(eli, amy)).toMatchObject({ unread: 1 });   // each side has its own mark
    await new Promise((resolve) => setTimeout(resolve, 20));
    await dm(eli, amy, 'three');
    expect(await inbox(amy, eli)).toMatchObject({ lastText: 'three', unread: 1 });
    // Only your own conversations, and only real ones.
    expect(await code(cal.api('POST', `/chat/${dmChannel(amy.id, eli.id)}/read`))).toBe('forbidden');
    expect(await code(amy.api('POST', `/chat/${dmChannel(amy.id, fox.id)}/read`))).toBe('forbidden');   // not friends
    expect(await code(amy.api('POST', '/chat/nonsense/read'))).toBe('invalid');
    expect(await code(t.api('POST', `/chat/${dmChannel(amy.id, eli.id)}/read`))).toBe('unauthenticated');
  });

  it('a block ends the friendship, closes the conversation and hides each from the other everywhere', async () => {
    await dm(ben, amy, 'before the block');
    const story = await post(ben, { kind: 'text', text: 'ben says hi' });
    await amy.api('POST', `/stories/${story.id}/reaction`, { emote: 'gg' });
    await amy.api('PUT', `/close-friends/${ben.id}`);
    const amys = await post(amy, { kind: 'poll', text: 'yes or no', options: ['yes', 'no'] });
    await ben.api('POST', `/stories/${amys.id}/vote`, { option: 0 });
    const finds = async (p: Player, q: string): Promise<string[]> => (await p.api<Person[]>('GET', `/people/search?q=${q}`)).map((x) => x.user.username);
    expect(await finds(amy, 'ben_bl')).toEqual(['ben_block']);

    expect(await code(amy.api('PUT', `/blocks/${amy.id}`))).toBe('invalid');
    for (const id of ['nope', '00000000-0000-4000-8000-000000000000']) expect(await code(amy.api('PUT', `/blocks/${id}`))).toBe('notFound');
    expect(await amy.api('PUT', `/blocks/${ben.id}`)).toEqual({ ok: true });
    await amy.api('PUT', `/blocks/${ben.id}`);   // twice is once
    expect((await amy.api<PublicUser[]>('GET', '/blocks')).map((u) => u.id)).toEqual([ben.id]);
    expect(await ben.api('GET', '/blocks')).toEqual([]);   // the blocked person is not told

    for (const [me, other] of [[amy, ben], [ben, amy]] as const) {
      const who = me.me.user.username;
      // Not friends any more, so no messages, and the conversation is off the inbox.
      expect((await me.api<Friend[]>('GET', '/friends')).some((f) => f.user.id === other.id), who).toBe(false);
      expect(await code(me.send({ type: 'chat.send', channel: dmChannel(me.id, other.id), text: 'hello?' })), who).toBe('forbidden');
      expect(await code(me.api('GET', `/chat/${dmChannel(me.id, other.id)}`)), who).toBe('forbidden');
      expect((await me.api<Conversation[]>('GET', '/messages')).some((c) => c.user.id === other.id), who).toBe(false);
      // Not in search or suggestions, and no way to ask again.
      expect(await finds(me, other.me.user.username.slice(0, 5)), who).toEqual([]);
      expect((await me.api<Person[]>('GET', '/people/suggested')).some((x) => x.user.id === other.id), who).toBe(false);
      expect(await code(me.api('POST', '/friends', { username: other.me.user.username })), who).toBe('notFound');
      expect(await code(me.api('POST', `/friends/${other.id}/accept`)), who).toBe('notFound');
      expect(await code(me.api('PUT', `/close-friends/${other.id}`)), who).toBe('forbidden');
      // No stories.
      expect(await code(me.api('GET', `/stories/user/${other.id}`)), who).toBe('notFound');
    }
    // The blocked person cannot find the blocker's profile; the blocker sees a bare one, marked blocked.
    expect(await code(ben.api('GET', `/people/${amy.id}`))).toBe('notFound');
    expect(await amy.api<Profile>('GET', `/people/${ben.id}`)).toMatchObject({ relation: 'blocked', online: false, closeFriend: false, groupsInCommon: [], mutualFriends: 0, pinned: [] });
    // What each did on the other's stories went with the block.
    expect((await ben.api<StoryFeed>('GET', `/stories/user/${ben.id}`)).items.find((i) => i.id === story.id)!.activity).toEqual({ views: 0, reactions: 0 });
    expect(await ben.api('GET', `/stories/${story.id}/viewers`)).toEqual([]);
    expect((await amy.api<StoryFeed>('GET', `/stories/user/${amy.id}`)).items.find((i) => i.id === amys.id)!.body).toMatchObject({ votes: [0, 0] });
    expect((await amy.api<PublicUser[]>('GET', '/close-friends')).some((u) => u.id === ben.id)).toBe(false);
    // Other people are untouched.
    expect((await cal.api<Friend[]>('GET', '/friends')).map((f) => f.user.id).sort()).toEqual([amy.id, ben.id, dot.id].sort());

    // A message from before the block can still be reported by the person who received it.
    const old = (await t.db.query<{ id: string }>(`SELECT id FROM chat_message WHERE channel = $1 AND body = 'before the block'`, [dmChannel(amy.id, ben.id)])).rows[0]!.id;
    expect(await amy.api('POST', '/reports', { kind: 'message', id: old, reason: 'harassment' })).toEqual({ ok: true });

    // Unblocking lets them find each other again; the friendship does not come back by itself.
    expect(await ben.api('DELETE', `/blocks/${amy.id}`)).toEqual({ ok: true });   // not ben's block to lift: nothing happens
    expect(await finds(ben, 'amy')).toEqual([]);
    await amy.api('DELETE', `/blocks/${ben.id}`);
    expect(await amy.api('GET', '/blocks')).toEqual([]);
    expect(await finds(ben, 'amy')).toEqual(['amy']);
    expect((await ben.api<Profile>('GET', `/people/${amy.id}`)).relation).toBe('none');
    expect(await code(ben.send({ type: 'chat.send', channel: dmChannel(amy.id, ben.id), text: 'hello?' }))).toBe('forbidden');
    await befriend(amy, ben);
    expect(await code(t.api('PUT', `/blocks/${ben.id}`))).toBe('unauthenticated');
  });

  it('takes reports of stories, messages and people, once per reporter, for things the reporter can see', async () => {
    const story = await post(amy, { kind: 'poll', text: 'Rude question', options: ['left', 'right'], caption: 'cap' });
    await dm(amy, cal, 'a rude message');
    const messageId = (await cal.api<ChatMessage[]>('GET', `/chat/${dmChannel(amy.id, cal.id)}`)).at(-1)!.id;

    for (const bad of [{ kind: 'story', id: story.id, reason: 'because' }, { kind: 'story', id: story.id }, { kind: 'table', id: story.id, reason: 'spam' }]) {
      expect(await code(cal.api('POST', '/reports', bad)), JSON.stringify(bad)).toBe('invalid');
    }
    expect(await code(cal.api('POST', '/reports', { kind: 'story', id: 'nope', reason: 'spam' }))).toBe('notFound');
    // Your own things, and things you cannot see.
    expect(await code(amy.api('POST', '/reports', { kind: 'story', id: story.id, reason: 'spam' }))).toBe('invalid');
    expect(await code(amy.api('POST', '/reports', { kind: 'user', id: amy.id, reason: 'spam' }))).toBe('invalid');
    expect(await code(fox.api('POST', '/reports', { kind: 'story', id: story.id, reason: 'spam' }))).toBe('notFound');
    expect(await code(dot.api('POST', '/reports', { kind: 'message', id: messageId, reason: 'spam' }))).toBe('notFound');   // someone else's conversation
    expect(await code(amy.api('POST', '/reports', { kind: 'message', id: messageId, reason: 'spam' }))).toBe('invalid');    // amy wrote it
    expect(await code(t.api('POST', '/reports', { kind: 'user', id: amy.id, reason: 'spam' }))).toBe('unauthenticated');

    await cal.api('POST', '/reports', { kind: 'story', id: story.id, reason: 'harassment', note: '  not ok  ' });
    await cal.api('POST', '/reports', { kind: 'story', id: story.id, reason: 'hate' });   // again: still one report
    await cal.api('POST', '/reports', { kind: 'message', id: messageId, reason: 'threat' });
    await fox.api('POST', '/reports', { kind: 'user', id: amy.id, reason: 'scam', note: 'x'.repeat(400) });
    const rows = await reports();
    const about = (kind: string, id: string) => rows.find((r) => r.kind === kind && r.targetId === id)!;
    expect(about('story', story.id)).toMatchObject({
      subject: { id: amy.id }, subjectSocialStatus: 'ok', content: '[poll] Rude question [left / right] | cap', reasons: ['harassment'], notes: ['not ok'], reporters: 1, hidden: false,
    });
    expect(about('message', messageId)).toMatchObject({ subject: { id: amy.id }, content: 'a rude message', reasons: ['threat'], reporters: 1 });
    expect(about('user', amy.id)).toMatchObject({ subject: { id: amy.id }, content: expect.stringContaining('@amy'), reasons: ['scam'], reporters: 1 });
    expect(about('user', amy.id).notes[0]).toHaveLength(300);
    // Who reported is not in what the administrator's list sends, and nothing about a report goes to the person reported.
    expect(JSON.stringify(rows)).not.toContain(cal.id);
    expect(JSON.stringify(await amy.api('GET', `/stories/user/${amy.id}`))).not.toMatch(/report/i);
    // The list is for administrators.
    expect(await code(cal.api('GET', '/admin/api/reports'))).toBe('forbidden');
    expect(await code(t.api('GET', '/admin/api/reports'))).toBe('forbidden');
    expect(await code(cal.api('POST', `/admin/api/reports/${about('story', story.id).id}`, { action: 'remove' }))).toBe('forbidden');
  });

  it('hides a story at the third report and lets an administrator dismiss, remove or mute, each written to the audit log', async () => {
    const hot = await post(amy, { kind: 'text', text: 'hot take' });
    const sees = async (p: Player) => (await p.api<StoryFeed>('GET', `/stories/user/${amy.id}`)).items.some((i) => i.id === hot.id);
    const reporters = [ben, cal, dot];
    expect(reporters).toHaveLength(REPORTS_TO_HIDE);
    for (const [i, reporter] of reporters.entries()) {
      expect(await sees(eli)).toBe(true);
      await reporter.api('POST', '/reports', { kind: 'story', id: hot.id, reason: i === 0 ? 'spam' : 'other' });
    }
    expect(await sees(eli)).toBe(false);
    expect((await amy.api<StoryFeed>('GET', `/stories/user/${amy.id}`)).items.find((i) => i.id === hot.id)).toMatchObject({ status: 'hidden' });
    expect(await code(amy.api('PUT', `/stories/${hot.id}/pin`))).toBe('forbidden');   // not while it is being looked at
    let row = (await reports()).find((r) => r.targetId === hot.id)!;
    expect(row).toMatchObject({ reporters: 3, hidden: true, reasons: ['other', 'spam'], content: '[text] hot take' });
    expect((await audit()).find((a) => a.action === 'story.hide')).toMatchObject({ actor: 'system', target: `story:${hot.id}`, detail: expect.stringContaining('3 reports') });

    // Bad requests change nothing.
    for (const [id, body] of [[row.id, { action: 'ban' }], [row.id, {}], ['nope', { action: 'dismiss' }], ['00000000-0000-4000-8000-000000000000', { action: 'dismiss' }]] as const) {
      expect(await code(t.api('POST', `/admin/api/reports/${id}`, body, admin()))).toMatch(/invalid|notFound/);
    }
    // Dismiss: it shows again, and the reports are closed.
    await t.api('POST', `/admin/api/reports/${row.id}`, { action: 'dismiss', reason: 'fair comment' }, admin());
    expect(await sees(eli)).toBe(true);
    expect((await reports()).some((r) => r.targetId === hot.id)).toBe(false);
    expect(await code(t.api('POST', `/admin/api/reports/${row.id}`, { action: 'remove' }, admin()))).toBe('conflict');
    expect((await audit()).find((a) => a.action === 'report.dismiss')).toMatchObject({ actor: 'admin:console', target: `story:${hot.id}`, detail: expect.stringContaining('fair comment') });
    // The same people reporting it again does not hide it again: their reports were answered.
    for (const reporter of reporters) await reporter.api('POST', '/reports', { kind: 'story', id: hot.id, reason: 'spam' });
    expect(await sees(eli)).toBe(true);

    // Remove: gone for everyone, and its author is told nothing more than that it is not there.
    await eli.api('POST', '/reports', { kind: 'story', id: hot.id, reason: 'hate' });
    row = (await reports()).find((r) => r.targetId === hot.id)!;
    expect(row).toMatchObject({ reporters: 1, hidden: false });
    await t.api('POST', `/admin/api/reports/${row.id}`, { action: 'remove', reason: 'breaks the rules' }, admin());
    expect([await sees(eli), await sees(amy)]).toEqual([false, false]);
    expect((await t.db.query<{ status: string; removed_reason: string }>('SELECT status, removed_reason FROM story WHERE id = $1', [hot.id])).rows[0]).toEqual({ status: 'removed', removed_reason: 'breaks the rules' });
    expect((await audit()).find((a) => a.action === 'report.remove')).toMatchObject({ target: `story:${hot.id}`, detail: expect.stringContaining(amy.id) });

    // A reported message: removing it deletes it from the conversation.
    const messageRow = (await reports()).find((r) => r.kind === 'message' && r.content === 'a rude message')!;
    await t.api('POST', `/admin/api/reports/${messageRow.id}`, { action: 'remove' }, admin());
    expect((await cal.api<ChatMessage[]>('GET', `/chat/${dmChannel(amy.id, cal.id)}`)).some((m) => m.id === messageRow.targetId)).toBe(false);
    // A reported person: there is nothing to remove.
    const userRow = (await reports()).find((r) => r.kind === 'user' && r.targetId === amy.id)!;
    expect(await code(t.api('POST', `/admin/api/reports/${userRow.id}`, { action: 'remove' }, admin()))).toBe('invalid');

    // Mute: the account can no longer post, by either route, but everything else goes on.
    await t.api('POST', `/admin/api/reports/${userRow.id}`, { action: 'mute', reason: 'repeat offender' }, admin());
    expect(await amy.api<SocialState>('GET', '/me/social')).toMatchObject({ status: 'muted' });
    for (const body of [{ kind: 'text', text: 'still here' }, { kind: 'poll', text: 'q', options: ['a', 'b'] }, { kind: 'invite', groupId: t.app.defaultGroupId }]) {
      await expect(post(amy, body)).rejects.toMatchObject({ code: 'forbidden', message: expect.stringContaining('switched off') });
    }
    await dm(amy, cal, 'I can still talk to friends');
    expect((await amy.api<StoryFeed>('GET', `/stories/user/${cal.id}`)).user.id).toBe(cal.id);
    const users = await t.api<AdminUserRow[]>('GET', '/admin/api/users?q=amy', undefined, admin());
    expect(users.find((u) => u.user.id === amy.id)).toMatchObject({ socialStatus: 'muted', status: 'active' });
    expect((await audit()).find((a) => a.action === 'report.mute')).toMatchObject({ target: `user:${amy.id}`, detail: expect.stringContaining('repeat offender') });
    expect((await reports()).filter((r) => r.subject?.id === amy.id).every((r) => r.subjectSocialStatus === 'muted')).toBe(true);

    // Posting is given back from the Users tab, also on the record.
    for (const body of [{ status: 'banned' }, {}]) expect(await code(t.api('POST', `/admin/api/users/${amy.id}/social-status`, body, admin()))).toBe('invalid');
    expect(await code(t.api('POST', '/admin/api/users/nope/social-status', { status: 'ok' }, admin()))).toBe('notFound');
    expect(await code(amy.api('POST', `/admin/api/users/${amy.id}/social-status`, { status: 'ok' }))).toBe('forbidden');
    await t.api('POST', `/admin/api/users/${amy.id}/social-status`, { status: 'ok' }, admin());
    expect((await audit()).find((a) => a.action === 'user.unmute_posting')).toMatchObject({ target: `user:${amy.id}` });
    await expect(post(amy, { kind: 'text', text: 'back again' })).resolves.toMatchObject({ kind: 'text' });
    await t.api('POST', `/admin/api/users/${amy.id}/social-status`, { status: 'muted' }, admin());
    expect((await audit()).find((a) => a.action === 'user.mute_posting')).toMatchObject({ target: `user:${amy.id}` });
    await t.api('POST', `/admin/api/users/${amy.id}/social-status`, { status: 'ok' }, admin());
    expect(t.errors).toEqual([]);
  });

  it('limits how many reports one person can send in an hour', async () => {
    clock.ms += 3_600_000;   // a fresh hour for amy
    const results: string[] = [];
    for (let i = 0; i < 11; i += 1) {
      const target = await post(cal, { kind: 'text', text: `cal ${i}` });
      results.push(await code(amy.api('POST', '/reports', { kind: 'story', id: target.id, reason: 'spam' })));
    }
    expect(results).toEqual([...Array.from({ length: 10 }, () => 'ok'), 'rateLimited']);
    // Reporting something already reported, or something that is not there, does not use the allowance up for others.
    expect(await code(ben.api('POST', '/reports', { kind: 'user', id: cal.id, reason: 'spam' }))).toBe('ok');
  });

  it('serves an admin page whose Reports tab lists the reports and escapes what was reported', async () => {
    const nasty = await post(cal, { kind: 'text', text: '<img src=x onerror=alert(1)> & "quotes"' });
    await dot.api('POST', '/reports', { kind: 'story', id: nasty.id, reason: 'other', note: '<b>note</b>' });
    const page = await (await fetch(`${t.url}/admin`)).text();
    const script = /<script>([\s\S]*)<\/script>/.exec(page)![1]!;
    // Run the page's own script against this server, with just enough of a browser around it.
    const elements = new Map<string, { innerHTML: string; textContent: string; className: string; value: string }>();
    const element = (selector: string) => { if (!elements.has(selector)) elements.set(selector, { innerHTML: '', textContent: '', className: '', value: '' }); return elements.get(selector)!; };
    let click: (event: unknown) => void = () => undefined;
    const store = new Map<string, string>([['adminToken', t.config.adminToken]]);
    const context = vm.createContext({
      document: { querySelector: element, addEventListener: (_: string, fn: (event: unknown) => void) => { click = fn; } },
      sessionStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } },
      fetch: (route: string, init: RequestInit) => fetch(t.url + route, init), prompt: () => 'because', confirm: () => true, console, Date, JSON, Math, String, Error, Promise, Object, parseFloat,
    });
    vm.runInContext(script, context);
    const settle = async (want: (html: string) => boolean): Promise<string> => {
      for (let i = 0; i < 100; i += 1) { if (want(element('#main').innerHTML)) return element('#main').innerHTML; await new Promise((resolve) => setTimeout(resolve, 20)); }
      throw new Error(`the page did not show it: ${element('#msg').textContent} ${element('#main').innerHTML.slice(0, 200)}`);
    };
    expect(element('#nav').innerHTML).toContain('data-tab="Reports"');
    const press = (dataset: Record<string, string>): void => { const button = { id: '', dataset, closest: () => button }; click({ target: button }); };
    press({ tab: 'Reports' });
    const html = await settle((h) => h.includes('<h2>Reports</h2>') && h.includes('data-act="report-dismiss"'));
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;');
    expect(html).toContain('&lt;b&gt;note&lt;/b&gt;');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>note');
    for (const label of ['Dismiss', 'Remove', 'Mute from posting']) expect(html).toContain(`>${label}</button>`);
    // Pressing "Mute from posting" on that row does it: the story is down and its author cannot post.
    const row = (await reports()).find((r) => r.targetId === nasty.id)!;
    press({ act: 'report-mute', id: row.id });
    await settle((h) => !h.includes(row.id));
    expect(await cal.api<SocialState>('GET', '/me/social')).toMatchObject({ status: 'muted' });
    expect((await cal.api<StoryFeed>('GET', `/stories/user/${cal.id}`)).items.some((i) => i.id === nasty.id)).toBe(false);
    expect((await audit()).find((a) => a.action === 'report.mute' && a.target === `story:${nasty.id}`)).toMatchObject({ detail: expect.stringContaining('because') });
    // And the Users tab offers to give posting back.
    store.set('q', 'cal');
    press({ tab: 'Users' });
    const users = await settle((h) => h.includes('data-act="unmute"'));
    expect(users).toContain(`data-act="unmute" data-id="${cal.id}"`);
    press({ act: 'unmute', id: cal.id });
    await settle((h) => h.includes('<h2>') && !h.includes('data-act="unmute"'));
    expect(await cal.api<SocialState>('GET', '/me/social')).toMatchObject({ status: 'ok' });
  });
});

describe('the wording filter', () => {
  it('refuses links and the plainest abuse, and lets poker talk through', () => {
    const refused = [
      'http://x.example', 'HTTPS://X.EXAMPLE/a', 'www.site.example', 'go to site.com now', 'site.gg', 'best-odds.casino', 'site (dot) com', 'site[dot]net',
      'what a retard', 'R3T4RD', 'r e t a r d', 'retards', 'kill yourself', 'KYS', 'k.y.s', 'you $lut',
    ];
    for (const text of refused) expect(textProblem(text), text).not.toBeNull();
    const fine = [
      '', 'gg wp', 'Great game. Me next.', 'Up 3.5 buy-ins', 'AK vs QQ... again', 'ace-king suited', 'I folded. Twice.', 'What a cooler!!!', 'scraped by', 'grape soda', 'Skyscraper',
      '100bb deep, 3-bet pot', 'co vs btn', 'me: tired. net: +2', 'so.. yeah', 'no.comment', 'see you at 7.30',
    ];
    for (const text of fine) expect(textProblem(text), text).toBeNull();
  });
});
