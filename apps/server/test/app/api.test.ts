import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dmChannel, type ChatMessage, type Friend, type GroupDetail, type GroupSummary, type HandHistory, type HandHistorySummary, type Me, type PlatformConfig, type TableSummary } from '@poker/protocol';
import { newTable, playOut, startTestApp, type Player, type TestApp } from '../support/harness';

describe('accounts, groups and social features over the API', () => {
  let t: TestApp;
  let ann: Player;
  let ben: Player;
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });

  beforeAll(async () => {
    t = await startTestApp();
    ann = await t.player('ann');
    ben = await t.player('ben');
  });
  afterAll(async () => { await t.stop(); });

  it('publishes the platform settings and state list without signing in', async () => {
    const config = await t.api<PlatformConfig>('GET', '/config');
    expect(config.realMoney).toBe(false);
    expect(config.games).toEqual(['NLH', 'PLO4']);
    expect(config.states).toHaveLength(51);
    expect(config.states.find((s) => s.code === 'WA')?.enabled).toBe(false);
    expect(config.fees.withdrawal.instant).toEqual({ percentBps: 0, minimum: 0 });
  });

  it('guards sign-up: wrong code, under 18, taken username, bad phone', async () => {
    const ip = { 'x-forwarded-for': '10.9.9.9' };
    await expect(t.api('POST', '/auth/start', { phone: '123' }, ip)).rejects.toMatchObject({ code: 'invalid' });
    const started = await t.api<{ challengeId: string; devCode: string; isNewUser: boolean }>('POST', '/auth/start', { phone: '(415) 555-0100' }, ip);
    expect(started.isNewUser).toBe(true);
    const wrong = started.devCode === '000000' ? '000001' : '000000';
    await expect(t.api('POST', '/auth/verify', { challengeId: started.challengeId, code: wrong, username: 'zed', dateOfBirth: '1990-01-01' })).rejects.toMatchObject({ code: 'invalid' });
    const young = `${new Date().getUTCFullYear() - 17}-01-01`;
    await expect(t.api('POST', '/auth/verify', { challengeId: started.challengeId, code: started.devCode, username: 'zed', dateOfBirth: young })).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.api('POST', '/auth/verify', { challengeId: started.challengeId, code: started.devCode, username: 'ANN', dateOfBirth: '1990-01-01' })).rejects.toMatchObject({ code: 'conflict' });
    const ok = await t.api<{ token: string; me: Me }>('POST', '/auth/verify', { challengeId: started.challengeId, code: started.devCode, username: 'zed', dateOfBirth: '1990-01-01' });
    expect(ok.me.user.username).toBe('zed');
    expect(ok.me.phoneLast4).toBe('0100');
    // The code cannot be used twice.
    await expect(t.api('POST', '/auth/verify', { challengeId: started.challengeId, code: started.devCode })).rejects.toMatchObject({ code: 'invalid' });
    // Signing in again with the same phone lands on the same account.
    const again = await t.api<{ challengeId: string; devCode: string; isNewUser: boolean }>('POST', '/auth/start', { phone: '4155550100' }, ip);
    expect(again.isNewUser).toBe(false);
    const back = await t.api<{ token: string; me: Me }>('POST', '/auth/verify', { challengeId: again.challengeId, code: again.devCode });
    expect(back.me.user.id).toBe(ok.me.user.id);
    await t.api('POST', '/auth/sign-out', {}, { authorization: `Bearer ${back.token}` });
    await expect(t.api('GET', '/me', undefined, { authorization: `Bearer ${back.token}` })).rejects.toMatchObject({ code: 'unauthenticated' });
    await expect(t.api('GET', '/me')).rejects.toMatchObject({ code: 'unauthenticated' });
  });

  it('keeps the avatar a player builds, and shows it to other players', async () => {
    expect((await ann.api<Me>('GET', '/me')).user.look).toBe('');
    const saved = await ann.api<Me>('POST', '/me/profile', { look: '2a3010b0471500' });
    expect(saved.user.look).toBe('2a3010b0471500');
    // Saving a name afterwards leaves the avatar alone.
    expect((await ann.api<Me>('POST', '/me/profile', { displayName: 'Ann A' })).user.look).toBe('2a3010b0471500');
    const found = await ben.api<{ user: { username: string; look: string } }[]>('GET', `/people/search?q=${ann.me.user.username}`);
    expect(found.find((p) => p.user.username === ann.me.user.username)?.user.look).toBe('2a3010b0471500');
  });

  it('refuses an avatar code that is not a short run of digits and lower-case letters', async () => {
    for (const look of ['', 'A1', 'ab cd', '<svg>', 'a'.repeat(33), 7, null, { skin: 1 }]) {
      await expect(ann.api('POST', '/me/profile', { look })).rejects.toMatchObject({ code: 'invalid' });
    }
    // The avatar saved before is still there.
    expect((await ann.api<Me>('GET', '/me')).user.look).toBe('2a3010b0471500');
  });

  it('keeps a profile, an identity check and a location check', async () => {
    const me = await ann.api<Me>('POST', '/me/profile', { displayName: 'Ann A', avatar: 3 });
    expect(me.user.displayName).toBe('Ann A');
    expect(me.eligibility).toMatchObject({ canPlay: true, state: 'CA' });
    const checked = await ann.api<Me>('POST', '/me/identity', { legalName: 'Ann Example', dateOfBirth: '1990-01-01', addressLine: '1 Main St', state: 'CA', documentRef: 'doc-1' });
    expect(checked.identity).toBe('verified');
    const failed = await ben.api<Me>('POST', '/me/identity', { legalName: 'Ben Fail', dateOfBirth: '1990-01-01', addressLine: '1 Main St', state: 'CA', documentRef: 'doc-2' });
    expect(failed.identity).toBe('failed');
    const moved = await ben.api<Me>('POST', '/me/location', { latitude: 0, longitude: 0, accuracyMeters: 5, devState: 'WA' });
    expect(moved.eligibility.canPlay).toBe(false);
    await ben.api('POST', '/me/location', { latitude: 0, longitude: 0, accuracyMeters: 5, devState: 'CA' });
  });

  it('runs private groups with invite codes, roles and removal', async () => {
    const created = await ann.api<GroupDetail>('POST', '/groups', { name: 'Thursday Game', description: 'Weekly', rules: 'Be nice', privacy: 'private' });
    expect(created.myRole).toBe('owner');
    expect(created.inviteCode).toMatch(/^[A-Z0-9]{8}$/);

    await expect(ben.api('GET', `/groups/${created.id}`)).resolves.toMatchObject({ myRole: null, inviteCode: null });
    await expect(ben.api('POST', `/groups/${created.id}/join`, {})).rejects.toMatchObject({ code: 'forbidden' });
    const preview = await ben.api<GroupSummary>('GET', `/invites/${created.inviteCode}`);
    expect(preview.name).toBe('Thursday Game');
    await ben.api('POST', `/groups/${created.id}/join`, { inviteCode: created.inviteCode });
    const detail = await ben.api<GroupDetail>('GET', `/groups/${created.id}`);
    expect(detail.members.map((m) => m.user.username).sort()).toEqual(['ann', 'ben']);
    expect(detail.members.find((m) => m.user.username === 'ann')?.online).toBe(true);

    // Only the owner changes roles; a member cannot create chaos.
    await expect(ben.api('POST', `/groups/${created.id}/members/${ann.id}`, { role: 'member' })).rejects.toMatchObject({ code: 'forbidden' });
    await ann.api('POST', `/groups/${created.id}/members/${ben.id}`, { role: 'admin' });
    const table = await ben.api<TableSummary>('POST', `/groups/${created.id}/tables`, { ...(await t.api<PlatformConfig>('GET', '/config')).defaults, name: 'Private table' });
    expect(table.groupName).toBe('Thursday Game');
    const lists = await ann.api<{ mine: GroupSummary[]; discover: GroupSummary[] }>('GET', '/groups');
    expect(lists.mine.find((g) => g.id === created.id)?.liveTables).toBe(1);

    await ann.api('DELETE', `/groups/${created.id}/members/${ben.id}`);
    await expect(ben.api('POST', `/groups/${created.id}/tables`, table.config)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ben.send({ type: 'table.subscribe', tableId: table.id })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('delivers group chat and direct messages, and refuses outsiders', async () => {
    const channel = `group:${t.app.defaultGroupId}`;
    await ann.send({ type: 'chat.subscribe', channel });
    await ben.send({ type: 'chat.subscribe', channel });
    await ann.send({ type: 'chat.send', channel, text: 'anyone for a game?' });
    const got = await ben.until(() => ben.events.find((e) => e.type === 'chat.message' && e.message.text === 'anyone for a game?'), 'the chat message');
    expect(got.type === 'chat.message' && got.message.from.username).toBe('ann');
    await expect(ann.send({ type: 'chat.send', channel, text: '   ' })).rejects.toMatchObject({ code: 'invalid' });
    await expect(ann.send({ type: 'chat.send', channel, text: 'x'.repeat(501) })).rejects.toMatchObject({ code: 'invalid' });
    const history = await ben.api<ChatMessage[]>('GET', `/chat/${encodeURIComponent(channel)}`);
    expect(history.map((m) => m.text)).toContain('anyone for a game?');

    const dm = dmChannel(ann.id, ben.id);
    await expect(ann.send({ type: 'chat.send', channel: dm, text: 'hi' })).rejects.toMatchObject({ code: 'forbidden' });
    await ann.api('POST', '/friends', { username: 'ben' });
    expect((await ben.api<Friend[]>('GET', '/friends'))[0]).toMatchObject({ state: 'incoming', user: { username: 'ann' } });
    await ben.api('POST', `/friends/${ann.id}/accept`);
    expect((await ann.api<Friend[]>('GET', '/friends'))[0]).toMatchObject({ state: 'friends', online: true });
    await ann.send({ type: 'chat.send', channel: dm, text: 'hi ben' });
    await ben.until(() => ben.events.find((e) => e.type === 'chat.message' && e.message.text === 'hi ben'), 'the direct message');
    const eve = await t.player('eve');
    await expect(eve.api('GET', `/chat/${encodeURIComponent(dm)}`)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(eve.send({ type: 'chat.subscribe', channel: dm })).rejects.toMatchObject({ code: 'forbidden' });
    await ann.api('DELETE', `/friends/${ben.id}`);
    expect(await ann.api<Friend[]>('GET', '/friends')).toEqual([]);
  });

  it('shares a hand by link from the sharer\'s point of view only', async () => {
    const table = await newTable(t, ann);
    await ann.sit(table.id, 0, 10_00);
    await ben.sit(table.id, 1, 10_00);
    await ann.until(() => ann.views.get(table.id)?.hand, 'a hand');
    await playOut([ann, ben], table.id, 1, (view) => ({ type: 'table.action', tableId: table.id, handId: view.hand!.handId, action: { type: 'fold' } }));
    await ann.send({ type: 'table.leave', tableId: table.id });
    await ben.send({ type: 'table.leave', tableId: table.id });
    const hands = await ann.api<HandHistorySummary[]>('GET', '/hands');
    const handId = hands[0]!.handId;
    const { token } = await ann.api<{ token: string }>('POST', `/hands/${handId}/share`);
    // Someone who played the hand sees it as before: the sharer's cards, not their own folded ones.
    const shared = await ben.api<HandHistory>('GET', `/shared/${token}`);
    expect(shared.players.find((p) => p.user.id === ann.id)?.cards).toHaveLength(2);
    expect(shared.players.find((p) => p.user.id === ben.id)?.cards).toBeNull();
    // A reader who is not signed in gets the same cards and nobody's name or account id.
    const open = await t.api<HandHistory>('GET', `/shared/${token}`);
    expect(open.players.map((p) => p.cards?.length ?? null).sort()).toEqual([2, null]);
    expect(open.myCards).toEqual(shared.myCards);
    expect(open.players.map((p) => [p.user.id, p.user.username])).toEqual([['', ''], ['', '']]);
    for (const secret of [ann.id, ben.id, 'ann', 'ben']) expect(JSON.stringify(open.players)).not.toContain(secret);
    const eve = await t.player('eve2');
    await expect(eve.api('GET', `/hands/${handId}`)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(eve.api('POST', `/hands/${handId}/share`)).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('serves the admin console only to admins and lets them close a table', async () => {
    const page = await fetch(`${t.url}/admin`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<html');
    await expect(t.api('GET', '/admin/api/users')).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ben.api('GET', '/admin/api/users')).rejects.toMatchObject({ code: 'forbidden' });
    const users = await t.api<{ user: { username: string } }[]>('GET', '/admin/api/users?q=an', undefined, admin());
    expect(users.map((u) => u.user.username)).toContain('ann');

    const table = await newTable(t, ann);
    await ann.sit(table.id, 0, 10_00);
    await t.api('POST', `/admin/api/tables/${table.id}/close`, {}, admin());
    await ann.until(() => ann.events.find((e) => e.type === 'table.closed' && e.tableId === table.id), 'the close notice');
    expect((await ann.api<{ inPlay: number }>('GET', '/wallet')).inPlay).toBe(0);
    expect(await t.api('GET', '/admin/api/reconcile', undefined, admin())).toMatchObject({ ok: true });
    expect(t.errors).toEqual([]);
  });

  it('lets an admin close a group: its tables close, chips go back, and nobody can use it until it reopens', async () => {
    const group = await ann.api<GroupDetail>('POST', '/groups', { name: 'Closing Time', description: '', rules: '', privacy: 'public' });
    const defaults = (await t.api<PlatformConfig>('GET', '/config')).defaults;
    const table = await ann.api<TableSummary>('POST', `/groups/${group.id}/tables`, { ...defaults, name: 'Last orders' });
    await ann.send({ type: 'table.subscribe', tableId: table.id });
    await ann.sit(table.id, 0, 10_00);
    const before = (await ann.api<{ balance: number; inPlay: number }>('GET', '/wallet'));
    expect(before.inPlay).toBe(10_00);

    type Row = { id: string; isDefault: boolean; liveTables: number; closedAt: number | null; closedReason: string | null };
    await expect(ben.api('GET', '/admin/api/groups')).rejects.toMatchObject({ code: 'forbidden' });
    const listed = await t.api<Row[]>('GET', '/admin/api/groups', undefined, admin());
    expect(listed.find((g) => g.id === group.id)).toMatchObject({ liveTables: 1, closedAt: null });
    const main = listed.find((g) => g.isDefault)!;

    await expect(t.api('POST', `/admin/api/groups/${group.id}/close`, { reason: ' ' }, admin())).rejects.toMatchObject({ code: 'invalid' });
    await expect(t.api('POST', `/admin/api/groups/${main.id}/close`, { reason: 'test' }, admin())).rejects.toMatchObject({ code: 'forbidden' });
    await t.api('POST', `/admin/api/groups/${group.id}/close`, { reason: 'Reported for abuse' }, admin());

    await ann.until(() => ann.events.find((e) => e.type === 'table.closed' && e.tableId === table.id), 'the close notice');
    const after = await ann.api<{ balance: number; inPlay: number }>('GET', '/wallet');
    expect(after).toMatchObject({ inPlay: 0, balance: before.balance + 10_00 });
    const lists = await ann.api<{ mine: GroupSummary[]; discover: GroupSummary[] }>('GET', '/groups');
    expect([...lists.mine, ...lists.discover].some((g) => g.id === group.id)).toBe(false);
    await expect(ann.api('GET', `/groups/${group.id}`)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ben.api('POST', `/groups/${group.id}/join`, {})).rejects.toMatchObject({ code: 'forbidden' });
    await expect(ann.api('POST', `/groups/${group.id}/tables`, { ...defaults, name: 'One more' })).rejects.toMatchObject({ code: 'forbidden' });
    expect((await t.api<Row[]>('GET', '/admin/api/groups', undefined, admin())).find((g) => g.id === group.id))
      .toMatchObject({ liveTables: 0, closedReason: 'Reported for abuse' });
    const audit = await t.api<{ action: string; target: string }[]>('GET', '/admin/api/audit', undefined, admin());
    expect(audit.some((a) => a.action === 'group.close' && a.target.includes(group.id))).toBe(true);

    await t.api('POST', `/admin/api/groups/${group.id}/reopen`, {}, admin());
    await expect(ben.api('POST', `/groups/${group.id}/join`, {})).resolves.toMatchObject({ myRole: 'member' });
    expect(await t.api('GET', '/admin/api/reconcile', undefined, admin())).toMatchObject({ ok: true });
    expect(t.errors).toEqual([]);
  });
});
