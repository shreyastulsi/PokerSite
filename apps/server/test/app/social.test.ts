import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Friend, GroupDetail, Person, TableSummary } from '@poker/protocol';
import { defaultTableConfig } from '../../src/config';
import { newTable, startTestApp, type Player, type TestApp } from '../support/harness';

describe('friends, people search and where friends are playing', () => {
  let t: TestApp;
  let ann: Player;
  let ben: Player;
  let cat: Player;
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const friendOf = async (viewer: Player, username: string): Promise<Friend | undefined> =>
    (await viewer.api<Friend[]>('GET', '/friends')).find((f) => f.user.username === username);
  const tableIn = (owner: Player, groupId: string, name: string): Promise<TableSummary> =>
    owner.api<TableSummary>('POST', `/groups/${groupId}/tables`, { ...defaultTableConfig(t.config), name, actionSeconds: 20 });

  beforeAll(async () => {
    t = await startTestApp();
    ann = await t.player('ann');
    ben = await t.player('ben');
    cat = await t.player('cat');
  });
  afterAll(async () => { await t.stop(); });

  it('makes two accounts friends from the admin set-up route, and only for an admin', async () => {
    const link = { userId: ann.id, friendId: ben.id };
    await expect(t.api('POST', '/admin/api/dev/friendships', link)).rejects.toMatchObject({ code: 'forbidden' });
    // ann is the first account on a development server, which makes her an admin; cat is an ordinary player.
    await expect(cat.api('POST', '/admin/api/dev/friendships', link)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(t.api('POST', '/admin/api/dev/friendships', { userId: ann.id, friendId: 'nobody' }, admin())).rejects.toMatchObject({ code: 'invalid' });
    await expect(t.api('POST', '/admin/api/dev/friendships', { userId: ann.id, friendId: ann.id }, admin())).rejects.toMatchObject({ code: 'invalid' });
    await expect(t.api('POST', '/admin/api/dev/friendships', { userId: ann.id, friendId: '00000000-0000-4000-8000-000000000000' }, admin()))
      .rejects.toMatchObject({ code: 'notFound' });

    await t.api('POST', '/admin/api/dev/friendships', link, admin());
    expect(await friendOf(ann, 'ben')).toMatchObject({ state: 'friends', online: true, playing: null, playingTableId: null });
    expect(await friendOf(ben, 'ann')).toMatchObject({ state: 'friends' });
    // Doing it again, or over a pending request, leaves one accepted friendship.
    await cat.api('POST', '/friends', { username: 'ann' });
    await t.api('POST', '/admin/api/dev/friendships', { userId: ann.id, friendId: cat.id }, admin());
    await t.api('POST', '/admin/api/dev/friendships', link, admin());
    const list = await ann.api<Friend[]>('GET', '/friends');
    expect(list.map((f) => [f.user.username, f.state])).toEqual([['ben', 'friends'], ['cat', 'friends']]);
  });

  it('shows which table a friend is at, with the game and blinds', async () => {
    const table = await newTable(t, ben, { name: 'Ben\'s game', game: 'PLO4' });
    await ben.sit(table.id, 0, 10_00);
    const seen = await friendOf(ann, 'ben');
    expect(seen?.playingTableId).toBe(table.id);
    expect(seen?.playing).toEqual({
      tableId: table.id, name: 'Ben\'s game', game: 'PLO4', smallBlind: 5, bigBlind: 10, seats: 6, seated: 1,
      groupId: t.app.defaultGroupId, groupName: table.groupName, member: true,
    });
    await ben.send({ type: 'table.leave', tableId: table.id });
    await ben.until(() => !ben.views.get(table.id)?.me, 'ben to be up');
    expect(await friendOf(ann, 'ben')).toMatchObject({ playing: null, playingTableId: null, online: true });
  });

  it('says "join first" for a public group the viewer is not in, and hides a private game altogether', async () => {
    const open = await ben.api<GroupDetail>('POST', '/groups', { name: 'Open Club', description: '', rules: '', privacy: 'public' });
    const openTable = await tableIn(ben, open.id, 'Club table');
    await ben.sit(openTable.id, 0, 10_00);
    expect((await friendOf(ann, 'ben'))?.playing).toMatchObject({ tableId: openTable.id, groupName: 'Open Club', member: false });
    await ann.api('POST', `/groups/${open.id}/join`, {});
    expect((await friendOf(ann, 'ben'))?.playing).toMatchObject({ tableId: openTable.id, member: true });
    await ben.send({ type: 'table.leave', tableId: openTable.id });
    await ben.until(() => !ben.views.get(openTable.id)?.me, 'ben to be up');

    const secret = await ben.api<GroupDetail>('POST', '/groups', { name: 'Back Room', description: '', rules: '', privacy: 'private' });
    const secretTable = await tableIn(ben, secret.id, 'Quiet table');
    await ben.sit(secretTable.id, 0, 10_00);
    expect(await friendOf(ann, 'ben')).toMatchObject({ online: true, playing: null, playingTableId: null, tables: [] });

    // A friend at several tables: every table the viewer may know about is listed, and the private one never is.
    const first = await newTable(t, ben, { name: 'First game' });
    const second = await newTable(t, ben, { name: 'Second game', game: 'PLO4' });
    await ben.sit(first.id, 0, 10_00);
    await ben.sit(second.id, 0, 10_00);
    const seen = await friendOf(ann, 'ben');
    expect(seen?.tables.map((table) => table.name)).toEqual(['First game', 'Second game']);
    expect(seen?.playing).toEqual(seen?.tables[0]);
    expect(JSON.stringify(seen)).not.toContain('Quiet table');
    for (const table of [first, second, secretTable]) {
      await ben.send({ type: 'table.leave', tableId: table.id });
      await ben.until(() => !ben.views.get(table.id)?.me, 'ben to be up');
    }
    expect((await friendOf(ann, 'ben'))?.tables).toEqual([]);
  });

  it('finds people by the start of a username or part of a display name', async () => {
    const dan = await t.player('danny_b');
    await dan.api('POST', '/me/profile', { displayName: 'Big Dan' });
    const names = async (viewer: Player, q: string): Promise<string[]> =>
      (await viewer.api<Person[]>('GET', `/people/search?q=${encodeURIComponent(q)}`)).map((p) => p.user.username);

    expect(await names(ann, 'dan')).toEqual(['danny_b']);
    expect(await names(ann, '@DANNY')).toEqual(['danny_b']);
    expect(await names(ann, 'big d')).toEqual(['danny_b']);
    expect(await names(ann, 'anny')).toEqual([]);          // usernames match from the start only
    expect(await names(ann, 'a')).toEqual([]);             // too short to search
    expect(await names(ann, 'ann')).toEqual([]);           // never yourself
    expect(await names(ann, '%')).toEqual([]);             // not a wildcard
    expect(await names(ann, '__')).toEqual([]);
    await expect(t.api('GET', '/people/search?q=dan')).rejects.toMatchObject({ code: 'unauthenticated' });

    const [found] = await ann.api<Person[]>('GET', '/people/search?q=danny');
    expect(found).toMatchObject({ relation: 'none', online: false, sharedGroups: 1 });
    await ann.api('POST', '/friends', { username: 'danny_b' });
    expect((await ann.api<Person[]>('GET', '/people/search?q=danny'))[0]).toMatchObject({ relation: 'outgoing', online: false });
    expect((await dan.api<Person[]>('GET', '/people/search?q=ann'))[0]).toMatchObject({ relation: 'incoming' });
    await dan.api('POST', `/friends/${ann.id}/accept`);
    expect((await ann.api<Person[]>('GET', '/people/search?q=danny'))[0]).toMatchObject({ relation: 'friends', online: true });
  });

  it('suggests people from your groups who are not friends yet', async () => {
    const eve = await t.player('eve');
    const suggested = async (viewer: Player): Promise<string[]> => (await viewer.api<Person[]>('GET', '/people/suggested')).map((p) => p.user.username).sort();
    // ann is friends with ben, cat and danny_b; eve shares the main room with her and is nothing to her yet.
    expect(await suggested(ann)).toEqual(['eve']);
    expect(await suggested(eve)).toEqual(['ann', 'ben', 'cat', 'danny_b']);
    await eve.api('POST', '/friends', { username: 'ann' });
    expect(await suggested(ann)).toEqual([]);              // a pending request either way takes them off the list
    expect(await suggested(eve)).toEqual(['ben', 'cat', 'danny_b']);
  });

  it('refuses the set-up route while real money is on', async () => {
    const real = await startTestApp({ config: { realMoney: true } });
    try {
      const a = await real.player('ria');
      const b = await real.player('rob');
      await expect(real.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, { 'x-admin-token': real.config.adminToken }))
        .rejects.toMatchObject({ code: 'forbidden' });
      expect(await a.api<Friend[]>('GET', '/friends')).toEqual([]);
    } finally { await real.stop(); }
  });
});
