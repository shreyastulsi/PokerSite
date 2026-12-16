import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminReportRow, ChatMessage, GroupDetail, HandHistorySummary, PollResult, Profile, SharedHand, StoryFeed, StoryItem, StoryPost, StoryTray, TableSummary } from '@poker/protocol';
import { dmChannel } from '@poker/protocol';
import { defaultTableConfig } from '../../src/config';
import { playOut, startTestApp, testConfig, type Player, type TestApp } from '../support/harness';

/**
 * SECURITY (who sees a story, and through it a posted hand). One poster, eight stories for three audiences, and
 * ten other people who each stand somewhere different: friend, close friend, group member, stranger, blocked in
 * either direction, unfriended after the post, removed from the group after the post. After every change the
 * whole table is asked again, on every route that returns a story, a posted hand, or anything about one.
 *
 * The lists of who should see what are written out by hand below; they are not worked out from the server's rule.
 */
describe('who may see a story, on every route', () => {
  let t: TestApp;
  const clock = { ms: 0 };
  let pat: Player;    // the poster
  let fay: Player;    // friend
  let fin: Player;    // friend
  let cleo: Player;   // friend, on pat's close-friends list
  let mem: Player;    // owner of the club, played the hand against pat, not a friend
  let gil: Player;    // club member, not a friend
  let str: Player;    // nobody
  let blk1: Player;   // friend and club member, whom pat will block
  let blk2: Player;   // friend and close friend, who will block pat
  let exf: Player;    // friend and close friend, unfriended later
  let exm: Player;    // club member, removed from the club later
  let others: Player[];
  let clubId: string;
  let handId: string;
  const name = new Map<string, string>();
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });
  const befriend = (a: Player, b: Player) => t.api('POST', '/admin/api/dev/friendships', { userId: a.id, friendId: b.id }, admin());

  type Key = 'Hf' | 'Hc' | 'Hg' | 'Tf' | 'Tf2' | 'Tc' | 'Tg' | 'Pf';
  const KEYS: Key[] = ['Hf', 'Hc', 'Hg', 'Tf', 'Tf2', 'Tc', 'Tg', 'Pf'];
  const story = {} as Record<Key, StoryItem>;
  /** Who, other than the poster, should see each story right now. Changed by hand as the test goes. */
  let want = {} as Record<Key, Player[]>;
  /** Stories the poster can no longer see either (removed, or over). */
  const goneForPoster = new Set<Key>();
  /** Stories whose hand copy should still open by its token for a signed-out reader. */
  const tokenDead = new Set<Key>();
  let pinned: Key[] = [];
  let friends: Player[] = [];
  let club: Player[] = [];
  let blocked: Player[] = [];
  const voted = new Set<string>();
  const replied = new Set<string>();
  let posterSuspended = false;
  let checks = 0;

  const ids = (keys: Key[]): string[] => keys.map((k) => story[k].id).sort();
  const code = async (call: Promise<unknown>): Promise<string> => call.then(() => 'ok', (error: { code?: string }) => error.code ?? 'error');

  /** Ask every route about every story as this viewer, and compare with the hand-written lists. */
  async function ask(viewer: Player): Promise<void> {
    const who = name.get(viewer.id)!;
    const sees = KEYS.filter((k) => want[k].includes(viewer));

    // The lists.
    const tray = await viewer.api<StoryTray>('GET', '/stories/tray');
    const entry = tray.entries.find((e) => e.user.id === pat.id);
    expect(entry?.count ?? 0, `${who}: tray`).toBe(sees.length);
    // The cover a tile shows is one of the items this viewer may open, never another.
    if (entry?.cover) expect(ids(sees), `${who}: tray cover`).toContain(entry.cover.id);
    // The feed holds exactly the posts this viewer may open, polls left out, newest first, each with its poster.
    const posts = await viewer.api<StoryPost[]>('GET', '/stories/feed');
    expect(posts.map((p) => p.item.id).sort(), `${who}: feed`).toEqual(ids(sees.filter((k) => !k.startsWith('P'))));
    expect(posts.every((p) => p.user.id === pat.id && p.item.activity === null), `${who}: feed posters`).toBe(true);
    expect(posts.map((p) => p.item.postedAt), `${who}: feed order`).toEqual(posts.map((p) => p.item.postedAt).sort((x, y) => y - x));
    const feed = await viewer.api<StoryFeed[]>('GET', '/stories');
    expect((feed.find((f) => f.user.id === pat.id)?.items ?? []).map((i) => i.id).sort(), `${who}: older feed`).toEqual(ids(sees.filter((k) => k.startsWith('H'))));
    if (blocked.includes(viewer) || posterSuspended) {
      expect(await code(viewer.api('GET', `/stories/user/${pat.id}`)), `${who}: story of a blocked or suspended person`).toBe('notFound');
    } else {
      const theirs = await viewer.api<StoryFeed>('GET', `/stories/user/${pat.id}`);
      expect(theirs.items.map((i) => i.id).sort(), `${who}: pat's story`).toEqual(ids(sees));
      for (const item of theirs.items) expect(item.activity, 'activity is for the poster only').toBeNull();
    }
    const profile = await viewer.api<Profile>('GET', `/people/${pat.id}`).catch(() => null);
    expect((profile?.pinned ?? []).map((i) => i.id).sort(), `${who}: pinned on the profile`).toEqual(ids(sees.filter((k) => pinned.includes(k))));

    for (const k of KEYS) {
      const s = story[k];
      const can = sees.includes(k);
      const label = `${who} and ${k}`;
      const isFriend = friends.includes(viewer);
      // The hand of a hand story.
      if (s.kind === 'hand') {
        const opened = await viewer.api<SharedHand>('GET', `/stories/${s.id}/hand`).catch((error: { code: string }) => error.code);
        if (can) expect(typeof opened === 'object' && opened.players.some((p) => p.user.id === pat.id), `${label}: the hand, poster named`).toBe(true);
        else expect(opened, `${label}: the hand`).toBe('notFound');
        // The same copy by its token. Not seeing the story never gives more than the anonymous copy, unless the
        // reader was in the hand or is in its club (and the poster did not hide names, and there is no block).
        const byToken = await viewer.api<SharedHand>('GET', `/shared/${s.token}`).catch((error: { code: string }) => error.code);
        const insideNamed = club.includes(viewer) && !blocked.includes(viewer) && k !== 'Hg';
        if (tokenDead.has(k) || posterSuspended) expect(byToken, `${label}: token of a story that is gone`).toBe('notFound');
        else if (typeof byToken === 'string') throw new Error(`${label}: the token did not open (${byToken})`);
        else {
          expect(byToken.players.some((p) => p.user.id === pat.id), `${label}: poster named by token`).toBe(can || insideNamed);
          expect(byToken.anonymous, `${label}: anonymous by token`).toBe(!insideNamed);
          if (!insideNamed) expect(byToken.amounts).toBe('bb');
          if (!can && !insideNamed) expect(JSON.stringify(byToken), `${label}: no trace of the poster`).not.toContain(pat.id);
        }
      }
      // Marking it viewed, reacting, voting, replying.
      expect((await viewer.api<{ seen: number }>('POST', '/stories/views', { ids: [s.id] })).seen, `${label}: view`).toBe(can ? 1 : 0);
      expect(await code(viewer.api('POST', `/stories/${s.id}/reaction`, { emote: 'gg' })), `${label}: reaction`).toBe(can ? 'ok' : 'notFound');
      if (s.kind === 'poll') {
        const first = !voted.has(viewer.id);
        const result = await viewer.api<PollResult>('POST', `/stories/${s.id}/vote`, { option: 1 }).catch((error: { code: string }) => error.code);
        if (!can) expect(result, `${label}: vote`).toBe('notFound');
        else if (first) { expect(result, `${label}: vote`).toMatchObject({ myVote: 1 }); voted.add(viewer.id); }
        else expect(result, `${label}: second vote`).toBe('conflict');
      }
      if (!can) expect(await code(viewer.api('POST', `/stories/${s.id}/reply`, { text: 'hello?' })), `${label}: reply`).toBe('notFound');
      else if (!isFriend) expect(await code(viewer.api('POST', `/stories/${s.id}/reply`, { text: 'hello?' })), `${label}: reply from a non-friend`).toBe('forbidden');
      else if (s.kind === 'text' && !replied.has(`${viewer.id}:${k}`)) {
        replied.add(`${viewer.id}:${k}`);
        const message = await viewer.api<ChatMessage>('POST', `/stories/${s.id}/reply`, { text: `about ${k}` });
        expect(message.story, `${label}: reply`).toMatchObject({ id: s.id, ended: false, kind: 'text' });
      }
      // Reporting what you cannot see, and the poster's own controls.
      if (!can) expect(await code(viewer.api('POST', '/reports', { kind: 'story', id: s.id, reason: 'spam' })), `${label}: report`).toBe('notFound');
      for (const [method, route] of [['GET', `/stories/${s.id}/viewers`], ['PUT', `/stories/${s.id}/pin`], ['DELETE', `/stories/${s.id}/pin`], ['DELETE', `/stories/${s.id}`]] as const) {
        expect(await code(viewer.api(method, route)), `${label}: ${method} ${route}`).toBe('notFound');
      }
      checks += 1;
    }
  }

  /** The poster's own view, and a reader who is not signed in. */
  async function askPoster(): Promise<void> {
    const mine = KEYS.filter((k) => !goneForPoster.has(k));
    const feed = await pat.api<StoryFeed>('GET', `/stories/user/${pat.id}`);
    // Your own posts are not in your feed.
    expect(await pat.api<StoryPost[]>('GET', '/stories/feed')).toEqual([]);
    expect(feed.items.map((i) => i.id).sort()).toEqual(ids(mine.filter((k) => story[k].expiresAt > Date.now() + clock.ms)));
    for (const k of KEYS) {
      if (story[k].kind !== 'hand') continue;
      // Signed out: the anonymous copy while a story with it is up, nothing after.
      const open = await t.api<SharedHand>('GET', `/shared/${story[k].token}`).catch((error: { code: string }) => error.code);
      if (tokenDead.has(k)) expect(open, `signed out and ${k}`).toBe('notFound');
      else { expect(open).toMatchObject({ anonymous: true, amounts: 'bb' }); expect(JSON.stringify(open)).not.toContain(pat.id); }
      expect(await code(t.api('GET', `/stories/${story[k].id}/hand`))).toBe('unauthenticated');
    }
    for (const route of ['/stories', '/stories/feed', '/stories/tray', `/stories/user/${pat.id}`, `/people/${pat.id}`]) expect(await code(t.api('GET', route)), `signed out: ${route}`).toBe('unauthenticated');
  }

  async function askEveryone(): Promise<void> {
    // Each round is a little later, so that the per-minute limits never decide an answer.
    clock.ms += 120_000;
    for (const viewer of others) await ask(viewer);
    if (!posterSuspended) await askPoster();
    expect(t.errors).toEqual([]);
  }
  const without = (list: Player[], ...gone: Player[]): Player[] => list.filter((p) => !gone.includes(p));
  const dropEverywhere = (...gone: Player[]): void => { for (const k of KEYS) want[k] = without(want[k], ...gone); };

  beforeAll(async () => {
    const quiet = { postsPerHour: 1000, activeStories: 1000, readsPerMinute: 100_000, actionsPerMinute: 100_000, changedEventMs: 0 };
    t = await startTestApp({ clock, config: { social: { ...testConfig().social, ...quiet } } });
    const all = await Promise.all(['pat', 'fay', 'fin', 'cleo', 'mem', 'gil', 'str', 'blk_one', 'blk_two', 'exf', 'exm'].map((n) => t.player(n)));
    [pat, fay, fin, cleo, mem, gil, str, blk1, blk2, exf, exm] = all as [Player, Player, Player, Player, Player, Player, Player, Player, Player, Player, Player];
    all.forEach((p) => name.set(p.id, p.me.user.username));
    others = all.slice(1);
    friends = [fay, fin, cleo, blk1, blk2, exf];
    for (const friend of friends) await befriend(pat, friend);
    for (const close of [cleo, blk2, exf]) await pat.api('PUT', `/close-friends/${close.id}`);
    const made = await mem.api<GroupDetail>('POST', '/groups', { name: 'Back Room', description: '', rules: '', privacy: 'private' });
    clubId = made.id;
    club = [pat, mem, gil, blk1, exm];
    for (const member of [pat, gil, blk1, exm]) await member.api('POST', `/groups/${clubId}/join`, { inviteCode: made.inviteCode });

    // One hand in the club, pat against mem, ended by a fold.
    const table = await mem.api<TableSummary>('POST', `/groups/${clubId}/tables`, { ...defaultTableConfig(t.config), name: 'Back table', actionSeconds: 20 });
    await pat.sit(table.id, 0, 10_00); await mem.sit(table.id, 1, 10_00);
    await pat.until(() => pat.views.get(table.id)?.hand, 'a hand');
    await playOut([pat, mem], table.id, 1, (view) => ({ type: 'table.action', tableId: table.id, handId: view.hand!.handId, action: { type: 'fold' } }));
    for (const p of [pat, mem]) { await p.send({ type: 'table.leave', tableId: table.id }); await p.until(() => !p.view(table.id).seats.some((s) => s.user?.id === p.id), 'the seat to empty'); }
    handId = (await pat.api<HandHistorySummary[]>('GET', '/hands'))[0]!.handId;

    await pat.api('POST', '/me/social-rules');
    const post = (body: Record<string, unknown>): Promise<StoryItem> => pat.api<StoryItem>('POST', '/stories', body);
    story.Hf = await post({ kind: 'hand', handId });
    story.Hc = await post({ kind: 'hand', handId, audience: 'close', amounts: 'exact' });
    story.Hg = await post({ kind: 'hand', handId, audience: 'group', audienceGroupId: clubId, hideNames: true });
    story.Tf = await post({ kind: 'text', text: 'for my friends' });
    story.Tf2 = await post({ kind: 'text', text: 'also for my friends' });
    story.Tc = await post({ kind: 'text', text: 'for the few', audience: 'close' });
    story.Tg = await post({ kind: 'text', text: 'for the back room', audience: 'group', audienceGroupId: clubId });
    story.Pf = await post({ kind: 'poll', text: 'Call or fold?', options: ['Call', 'Fold'] });
    expect(new Set([story.Hf.token, story.Hc.token, story.Hg.token]).size).toBe(3);
    for (const k of ['Hf', 'Tc', 'Tg'] as Key[]) await pat.api('PUT', `/stories/${story[k].id}/pin`);
    pinned = ['Hf', 'Tc', 'Tg'];

    const toFriends = [fay, fin, cleo, blk1, blk2, exf];
    const toClose = [cleo, blk2, exf];
    const toClub = [mem, gil, blk1, exm];
    want = { Hf: toFriends, Tf: toFriends, Tf2: toFriends, Pf: toFriends, Hc: toClose, Tc: toClose, Hg: toClub, Tg: toClub };
  }, 60_000);
  afterAll(async () => { await t.stop(); });

  it('friends, close friends and group members each see their part and nobody sees more', async () => {
    await askEveryone();
    // The poster is shown who looked, and only the poster.
    const viewers = await pat.api<{ user: { id: string }; reaction: string | null }[]>('GET', `/stories/${story.Tc.id}/viewers`);
    expect(viewers.map((v) => v.user.id).sort()).toEqual([cleo, blk2, exf].map((p) => p.id).sort());
    expect(viewers.every((v) => v.reaction === 'gg')).toBe(true);
    const mine = (await pat.api<StoryFeed>('GET', `/stories/user/${pat.id}`)).items.find((i) => i.id === story.Hg.id)!;
    expect(mine.activity).toEqual({ views: 4, reactions: 4 });
  }, 60_000);

  it('a block in either direction hides everything both ways, and takes the blocked person off the viewer list', async () => {
    await pat.api('PUT', `/blocks/${blk1.id}`);
    await blk2.api('PUT', `/blocks/${pat.id}`);
    blocked = [blk1, blk2];
    friends = without(friends, blk1, blk2);
    dropEverywhere(blk1, blk2);
    await askEveryone();
    const viewers = await pat.api<{ user: { id: string } }[]>('GET', `/stories/${story.Tc.id}/viewers`);
    expect(viewers.map((v) => v.user.id).sort()).toEqual([cleo, exf].map((p) => p.id).sort());
    // It works the other way round too: the blocked see nothing of each other, in either direction.
    await blk2.api('POST', '/me/social-rules');
    await befriend(blk2, fay);
    const theirs = await blk2.api<StoryItem>('POST', '/stories', { kind: 'text', text: 'not for pat' });
    expect(await code(pat.api('GET', `/stories/user/${blk2.id}`))).toBe('notFound');
    expect(await code(pat.api('POST', `/stories/${theirs.id}/reaction`, { emote: 'gg' }))).toBe('notFound');
    expect((await fay.api<StoryFeed>('GET', `/stories/user/${blk2.id}`)).items.map((i) => i.id)).toEqual([theirs.id]);
    await blk2.api('DELETE', `/stories/${theirs.id}`);
    // Lifting a block does not bring the friendship back: the friends' stories stay away. The two are still in the
    // same club, so the club's stories show again.
    await pat.api('DELETE', `/blocks/${blk1.id}`);
    blocked = [blk2];
    want.Hg = [...want.Hg, blk1];
    want.Tg = [...want.Tg, blk1];
    await ask(blk1);
    await pat.api('PUT', `/blocks/${blk1.id}`);
    blocked = [blk1, blk2];
    dropEverywhere(blk1);
    await ask(blk1);
  }, 60_000);

  it('unfriending after the post takes the story away again', async () => {
    await pat.api('DELETE', `/friends/${exf.id}`);
    friends = without(friends, exf);
    dropEverywhere(exf);
    await askEveryone();
    // Friends again: the friends' stories are back, but the close-friends list was cleared with the friendship.
    await befriend(pat, exf);
    friends = [...friends, exf];
    for (const k of ['Hf', 'Tf', 'Tf2', 'Pf'] as Key[]) want[k] = [...want[k], exf];
    await ask(exf);
    await pat.api('DELETE', `/friends/${exf.id}`);
    friends = without(friends, exf);
    dropEverywhere(exf);
  }, 60_000);

  it('leaving or being removed from the group takes its stories away', async () => {
    await mem.api('DELETE', `/groups/${clubId}/members/${exm.id}`);
    club = without(club, exm);
    dropEverywhere(exm);
    await askEveryone();
  }, 60_000);

  it('a story reported by three people is hidden from everyone but its poster until an administrator looks', async () => {
    for (const reporter of [fay, fin]) await reporter.api('POST', '/reports', { kind: 'story', id: story.Tf.id, reason: 'harassment' });
    await fay.api('POST', '/reports', { kind: 'story', id: story.Tf.id, reason: 'spam' });   // the same person twice counts once
    await ask(fay);
    await cleo.api('POST', '/reports', { kind: 'story', id: story.Tf.id, reason: 'other', note: 'not nice' });
    const shown = want.Tf;
    want.Tf = [];
    await askEveryone();
    const mine = (await pat.api<StoryFeed>('GET', `/stories/user/${pat.id}`)).items.find((i) => i.id === story.Tf.id)!;
    expect(mine.status).toBe('hidden');
    // A reply sent while it was up now reads "story ended" for the friend, and still quotes it for the poster.
    const thread = (reader: Player) => reader.api<ChatMessage[]>('GET', `/chat/${dmChannel(pat.id, fay.id)}`);
    expect((await thread(fay)).find((m) => m.story?.id === story.Tf.id)!.story).toEqual({ id: story.Tf.id, ended: true, kind: null, preview: null });
    expect((await thread(pat)).find((m) => m.story?.id === story.Tf.id)!.story).toMatchObject({ ended: false, preview: 'for my friends' });
    // Dismissed: it shows again.
    const rows = await t.api<AdminReportRow[]>('GET', '/admin/api/reports', undefined, admin());
    const row = rows.find((r) => r.targetId === story.Tf.id)!;
    expect(row).toMatchObject({ kind: 'story', reporters: 3, hidden: true, content: '[text] for my friends' });
    await t.api('POST', `/admin/api/reports/${row.id}`, { action: 'dismiss' }, admin());
    want.Tf = shown;
    await askEveryone();
  }, 60_000);

  it('a story an administrator removed is gone for everyone, its poster included', async () => {
    await fin.api('POST', '/reports', { kind: 'story', id: story.Tf2.id, reason: 'spam' });
    await fin.api('POST', '/reports', { kind: 'story', id: story.Hc.id, reason: 'cheating' }).then(() => { throw new Error('fin cannot see it'); }, () => undefined);
    await cleo.api('POST', '/reports', { kind: 'story', id: story.Hc.id, reason: 'cheating' });
    const rows = await t.api<AdminReportRow[]>('GET', '/admin/api/reports', undefined, admin());
    for (const key of ['Tf2', 'Hc'] as Key[]) {
      await t.api('POST', `/admin/api/reports/${rows.find((r) => r.targetId === story[key].id)!.id}`, { action: 'remove', reason: 'against the rules' }, admin());
      want[key] = [];
      goneForPoster.add(key);
    }
    // The removed hand story was the only one with that copy, so its token stops too.
    tokenDead.add('Hc');
    await askEveryone();
    expect(await code(pat.api('GET', `/stories/${story.Hc.id}/hand`))).toBe('notFound');
    expect(await code(pat.api('PUT', `/stories/${story.Tf2.id}/pin`))).toBe('notFound');
  }, 60_000);

  it('a suspended poster\'s stories are hidden, and a suspended reader is shown nothing', async () => {
    const before = want;
    await t.api('POST', `/admin/api/users/${pat.id}/suspend`, { reason: 'under review' }, admin());
    posterSuspended = true;
    want = Object.fromEntries(KEYS.map((k) => [k, []])) as unknown as Record<Key, Player[]>;
    await askEveryone();
    for (const k of ['Hf', 'Hg'] as Key[]) expect(await code(t.api('GET', `/shared/${story[k].token}`))).toBe('notFound');
    await t.api('POST', `/admin/api/users/${pat.id}/unsuspend`, {}, admin());
    posterSuspended = false;
    want = before;
    await t.api('POST', `/admin/api/users/${fin.id}/suspend`, { reason: 'under review' }, admin());
    await t.api('POST', `/admin/api/users/${gil.id}/suspend`, { reason: 'under review' }, admin());
    for (const reader of [fin, gil]) {
      expect((await reader.api<StoryTray>('GET', '/stories/tray')).entries).toEqual([]);
      expect(await reader.api<StoryFeed[]>('GET', '/stories')).toEqual([]);
      expect(await reader.api<StoryPost[]>('GET', '/stories/feed')).toEqual([]);
      expect((await reader.api<StoryFeed>('GET', `/stories/user/${pat.id}`)).items).toEqual([]);
      expect((await reader.api<Profile>('GET', `/people/${pat.id}`)).pinned).toEqual([]);
      for (const k of KEYS) {
        expect(await code(reader.api('GET', `/stories/${story[k].id}/hand`))).toBe('notFound');
        expect(await code(reader.api('POST', `/stories/${story[k].id}/reaction`, { emote: 'gg' }))).toBe('notFound');
        expect((await reader.api<{ seen: number }>('POST', '/stories/views', { ids: [story[k].id] })).seen).toBe(0);
      }
      // By token a suspended reader is nobody in particular, club member or not: the anonymous copy.
      const copy = await reader.api<SharedHand>('GET', `/shared/${story.Hf.token}`);
      expect(copy).toMatchObject({ anonymous: true, amounts: 'bb' });
      expect(JSON.stringify(copy)).not.toContain(pat.id);
    }
    await t.api('POST', `/admin/api/users/${fin.id}/unsuspend`, {}, admin());
    await t.api('POST', `/admin/api/users/${gil.id}/unsuspend`, {}, admin());
    await askEveryone();
  }, 60_000);

  it('tells exactly the people who may see a story that something changed', async () => {
    const pings = (): Map<Player, number> => new Map(others.map((p) => [p, p.events.filter((e) => e.type === 'stories.changed').length]));
    const pinged = async (act: () => Promise<unknown>): Promise<string[]> => {
      const before = pings();
      await act();
      await new Promise((resolve) => setTimeout(resolve, 150));
      const after = pings();
      return others.filter((p) => after.get(p)! > before.get(p)!).map((p) => name.get(p.id)!).sort();
    };
    const names = (list: Player[]): string[] => list.map((p) => name.get(p.id)!).sort();
    let made!: StoryItem;
    for (const [request, audience] of [
      [{ kind: 'text', text: 'friends, look' }, [fay, fin, cleo]],
      [{ kind: 'text', text: 'close, look', audience: 'close' }, [cleo]],
      [{ kind: 'text', text: 'club, look', audience: 'group', audienceGroupId: clubId }, [mem, gil]],
    ] as [Record<string, unknown>, Player[]][]) {
      expect(await pinged(async () => { made = await pat.api<StoryItem>('POST', '/stories', request); })).toEqual(names(audience));
      expect(await pinged(() => pat.api('DELETE', `/stories/${made.id}`))).toEqual(names(audience));
    }
    // Hiding and showing a reported story tells its audience too, and nobody else.
    made = await pat.api<StoryItem>('POST', '/stories', { kind: 'text', text: 'report me' });
    await fay.api('POST', '/reports', { kind: 'story', id: made.id, reason: 'spam' });
    await fin.api('POST', '/reports', { kind: 'story', id: made.id, reason: 'spam' });
    expect(await pinged(() => cleo.api('POST', '/reports', { kind: 'story', id: made.id, reason: 'spam' }))).toEqual(names([fay, fin, cleo]));
    const row = (await t.api<AdminReportRow[]>('GET', '/admin/api/reports', undefined, admin())).find((r) => r.targetId === made.id)!;
    expect(await pinged(() => t.api('POST', `/admin/api/reports/${row.id}`, { action: 'remove' }, admin()))).toEqual([]);
  }, 60_000);

  it('a poster who is no longer in the group has no audience there', async () => {
    await pat.api('POST', `/groups/${clubId}/leave`);
    club = without(club, pat);
    want.Hg = [];
    want.Tg = [];
    await askEveryone();
    // Back in: the group's stories are back.
    const detail = await mem.api<GroupDetail>('GET', `/groups/${clubId}`);
    await pat.api('POST', `/groups/${clubId}/join`, { inviteCode: detail.inviteCode });
    club = [...club, pat];
    want.Hg = [mem, gil];
    want.Tg = [mem, gil];
    await ask(gil);
  }, 60_000);

  it('after a day only pinned stories are left, on the profile, and the sweep marks the rest', async () => {
    clock.ms += 25 * 3_600_000;
    const stillPinned = { Hf: want.Hf, Tc: want.Tc, Tg: want.Tg };
    // Over: nothing in the tray, the story lists or by id, except what is pinned, which shows on the profile only.
    for (const viewer of others) {
      const who = name.get(viewer.id)!;
      expect((await viewer.api<StoryTray>('GET', '/stories/tray')).entries.some((e) => e.user.id === pat.id), `${who}: tray`).toBe(false);
      expect((await viewer.api<StoryFeed[]>('GET', '/stories')).some((f) => f.user.id === pat.id), `${who}: older feed`).toBe(false);
      if (!blocked.includes(viewer)) expect((await viewer.api<StoryFeed>('GET', `/stories/user/${pat.id}`)).items, `${who}: story`).toEqual([]);
      const profile = await viewer.api<Profile>('GET', `/people/${pat.id}`).catch(() => null);
      const onProfile = (['Hf', 'Tc', 'Tg'] as const).filter((k) => stillPinned[k].includes(viewer));
      expect((profile?.pinned ?? []).map((i) => i.id).sort(), `${who}: pinned`).toEqual(ids([...onProfile]));
      for (const k of KEYS) {
        const kept = (k === 'Hf' || k === 'Tc' || k === 'Tg') && stillPinned[k].includes(viewer);
        expect(await code(viewer.api('POST', `/stories/${story[k].id}/reaction`, { emote: 'nh' })), `${who} and ${k}: reaction`).toBe(kept ? 'ok' : 'notFound');
        if (story[k].kind === 'hand') expect(await code(viewer.api('GET', `/stories/${story[k].id}/hand`)), `${who} and ${k}: hand`).toBe(kept ? 'ok' : 'notFound');
        if (story[k].kind === 'poll') expect(await code(viewer.api('POST', `/stories/${story[k].id}/vote`, { option: 0 })), `${who} and ${k}: vote`).toBe('notFound');
      }
    }
    // The copies made only for a story stop opening with it; the pinned one stays.
    expect(await code(t.api('GET', `/shared/${story.Hg.token}`))).toBe('notFound');
    expect(await t.api<SharedHand>('GET', `/shared/${story.Hf.token}`)).toMatchObject({ anonymous: true });

    // The sweep is bookkeeping: everything above held before it ran.
    const live = async (): Promise<number> => (await t.db.query(`SELECT 1 FROM story WHERE user_id = $1 AND status = 'live'`, [pat.id])).rowCount;
    expect(await live()).toBe(6);
    expect(await t.app.stories.sweep()).toBe(3);
    expect(await live()).toBe(3);
    expect(await t.app.stories.sweep()).toBe(0);
    // Taking the pin off a story whose day is over ends it there and then.
    await pat.api('DELETE', `/stories/${story.Hf.id}/pin`);
    expect(await code(fay.api('GET', `/stories/${story.Hf.id}/hand`))).toBe('notFound');
    expect(await code(t.api('GET', `/shared/${story.Hf.token}`))).toBe('notFound');
    expect((await fay.api<Profile>('GET', `/people/${pat.id}`)).pinned).toEqual([]);
    expect(await live()).toBe(2);
    expect(checks).toBeGreaterThan(500);
    expect(t.errors).toEqual([]);
  }, 60_000);
});
