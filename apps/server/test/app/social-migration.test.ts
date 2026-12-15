import { copyFile, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { dmChannel, handShareText, type ChatMessage, type Me, type SharedHand, type StoryFeed, type StoryItem, type StoryTray } from '@poker/protocol';
import { openMemoryDb, runMigrations, type Db, type SqlParam } from '../../src/db';
import { MIGRATIONS_DIR, Player, newTable, playOut, startTestApp } from '../support/harness';

/**
 * Migration 104 on a database that an older build has been running on: there are stories, shared-hand links and
 * messages with shared hands in it already. They have to keep opening, from the frozen copy and by the new rules.
 */
describe('the social migration on a database that already has stories', () => {
  it('applies, and the old stories and links keep opening', async () => {
    // A real hand, played on the current build, so the rows are exactly what the table code writes.
    const first = await startTestApp({ wallet: 'memory' });
    const [ann, ben, cat] = await Promise.all(['ann', 'ben', 'cat'].map((n) => first.player(n))) as [Player, Player, Player];
    const adminToken = { 'x-admin-token': first.config.adminToken };
    await first.api('POST', '/admin/api/dev/friendships', { userId: ann.id, friendId: cat.id }, adminToken);
    const table = await newTable(first, ann);
    await ann.sit(table.id, 0, 10_00); await ben.sit(table.id, 1, 10_00);
    const hand = await ann.until(() => ann.views.get(table.id)?.hand, 'a hand');
    await playOut([ann, ben], table.id, 1, (view) => ({ type: 'table.action', tableId: table.id, handId: view.hand!.handId, action: { type: 'fold' } }));
    await ann.until(() => ann.view(table.id).handsPlayed >= 1, 'the hand to be recorded');
    for (const p of [ann, ben]) await p.send({ type: 'table.leave', tableId: table.id });
    const tables = ['app_user', 'auth_session', 'poker_group', 'group_member', 'poker_table', 'hand_record', 'hand_player', 'friendship'];
    const copied = new Map<string, Record<string, unknown>[]>();
    for (const name of tables) copied.set(name, (await first.db.query<Record<string, unknown>>(`SELECT * FROM ${name}`)).rows);
    const people = [ann, ben, cat].map((p) => ({ token: p.token, me: p.me as Me }));
    const record = copied.get('hand_record')!.find((r) => r.id === hand.handId)!;
    const salt = String(record.deck_reveal).split(':')[0]!;
    await first.stop();

    // The database as the build before this one left it: every migration up to 103, and its rows.
    const dir = await mkdtemp(path.join(tmpdir(), 'poker-migrations-'));
    let db: Db | null = null;
    try {
      for (const file of await readdir(MIGRATIONS_DIR)) if (Number(file.slice(0, 3)) < 104) await copyFile(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
      db = await openMemoryDb();
      await runMigrations(db, { dir });
      const columns = async (name: string): Promise<string[]> =>
        (await db!.query<{ column_name: string }>('SELECT column_name FROM information_schema.columns WHERE table_name = $1', [name])).rows.map((r) => r.column_name);
      expect(await columns('story')).toEqual(expect.arrayContaining(['share_token']));
      expect(await columns('story')).not.toContain('kind');
      expect(await columns('hand_snapshot')).toEqual([]);
      for (const name of tables) {
        const known = await columns(name);
        for (const row of copied.get(name)!) {
          const keys = Object.keys(row).filter((k) => known.includes(k));
          const values = keys.map((k): SqlParam => { const v = row[k]; return v !== null && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v as SqlParam; });
          await db.query(`INSERT INTO ${name} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`, values);
        }
      }
      // What the older build wrote: a link each for ann and ben, a story of ann's that is still up, one of ben's that
      // ended yesterday, and a message from ann to cat with her link in it.
      const now = Date.now();
      await db.query(`INSERT INTO hand_share (token, hand_id, shared_by) VALUES ('oldLinkOfAnn1', $1, $2), ('oldLinkOfBen1', $1, $3)`, [hand.handId, ann.id, ben.id]);
      await db.query(`INSERT INTO story (user_id, share_token, caption, created_at, expires_at) VALUES ($1, 'oldLinkOfAnn1', 'from before', $2, $3), ($4, 'oldLinkOfBen1', 'long gone', $5, $6)`,
        [ann.id, new Date(now - 3_600_000), new Date(now + 23 * 3_600_000), ben.id, new Date(now - 30 * 3_600_000), new Date(now - 6 * 3_600_000)]);
      await db.query('INSERT INTO chat_message (channel, from_user, body) VALUES ($1, $2, $3)', [dmChannel(ann.id, cat.id), ann.id, handShareText('oldLinkOfAnn1')]);

      // The migration.
      const result = await runMigrations(db, { dir: MIGRATIONS_DIR });
      expect(result.applied.map((m) => m.version)).toEqual([104]);
      const stories = (await db.query<Record<string, unknown>>('SELECT * FROM story ORDER BY created_at')).rows;
      expect(stories).toHaveLength(2);
      for (const row of stories) expect(row).toMatchObject({ kind: 'hand', audience: 'friends', audience_group_id: null, status: 'live', kept: false, snapshot_id: null, body: {} });
      expect(stories.map((r) => r.share_token)).toEqual(['oldLinkOfBen1', 'oldLinkOfAnn1']);
      expect((await db.query<{ social_status: string; social_rules_at: Date | null }>('SELECT social_status, social_rules_at FROM app_user')).rows.every((r) => r.social_status === 'ok' && r.social_rules_at === null)).toBe(true);
      expect((await db.query<{ story_id: string | null }>('SELECT story_id FROM chat_message')).rows).toEqual([{ story_id: null }]);
      // Running it again changes nothing.
      expect((await runMigrations(db, { dir: MIGRATIONS_DIR })).applied).toEqual([]);

      // The current build starts on it and makes the frozen copies for the old links.
      const t = await startTestApp({ db, wallet: 'memory' });
      const [ann2, ben2, cat2] = people.map((p) => new Player(t.url, p.token, p.me, true, t.api)) as [Player, Player, Player];
      const copies = (await db.query<Record<string, unknown>>('SELECT * FROM hand_snapshot ORDER BY token')).rows;
      expect(copies.map((c) => [c.token, c.owner_id, c.amounts, c.hide_names, c.standalone, c.payload_exact])).toEqual([
        ['oldLinkOfAnn1', ann.id, 'bb', false, true, null], ['oldLinkOfBen1', ben.id, 'bb', false, true, null]]);
      expect(JSON.stringify(copies)).not.toContain(salt);
      expect((await db.query('SELECT 1 FROM story s JOIN hand_snapshot h ON h.id = s.snapshot_id AND h.token = s.share_token')).rowCount).toBe(2);

      // The story that was up is still up for the friend, with the caption it had.
      const feed = await cat2.api<StoryFeed[]>('GET', '/stories');
      expect(feed).toHaveLength(1);
      expect(feed[0]).toMatchObject({ user: { id: ann.id }, mine: false, items: [{ kind: 'hand', caption: 'from before', token: 'oldLinkOfAnn1', audience: 'friends', pinned: false }] });
      expect((await cat2.api<StoryTray>('GET', '/stories/tray')).entries).toMatchObject([{ user: { id: ann.id }, count: 1, unseen: 1 }]);
      const story = feed[0]!.items[0]!;
      // It opens as before for a signed-in friend: ann's cards, ben's hidden (he folded or was folded to).
      const annsCards = (copied.get('hand_player')!.find((r) => r.user_id === ann.id)!.cards) as string[];
      const bensCards = (copied.get('hand_player')!.find((r) => r.user_id === ben.id)!.cards) as string[];
      for (const opened of [await cat2.api<SharedHand>('GET', `/shared/${story.token}`), await cat2.api<SharedHand>('GET', `/stories/${story.id}/hand`)]) {
        expect(opened.players.find((p) => p.user.id === ann.id)!.cards).toEqual(annsCards);
        expect(opened.players.find((p) => p.user.id === ben.id)!.cards).toBeNull();
        expect(opened).toMatchObject({ amounts: 'bb', anonymous: false, handId: '', tableId: '' });
        for (const card of bensCards) expect(JSON.stringify(opened)).not.toContain(`"${card}"`);
        expect(JSON.stringify(opened)).not.toContain(salt);
      }
      // The link in the old message still opens too; and with nobody signed in, the link gives the anonymous copy.
      const thread = await cat2.api<ChatMessage[]>('GET', `/chat/${dmChannel(ann.id, cat.id)}`);
      expect(thread).toMatchObject([{ text: handShareText('oldLinkOfAnn1') }]);
      expect(thread[0]!.story ?? null).toBeNull();
      const open = await t.api<SharedHand>('GET', '/shared/oldLinkOfAnn1');
      expect(open).toMatchObject({ amounts: 'bb', anonymous: true });
      expect(open.players.map((p) => [p.user.id, p.user.displayName])).toEqual([['', 'Player 1'], ['', 'Player 2']]);
      for (const secret of [ann.id, ben.id, 'ann', 'ben', salt, hand.handId, table.id, ...bensCards.map((c) => `"${c}"`)]) expect(JSON.stringify(open)).not.toContain(secret);
      // The story that had ended stays ended, though its link still opens (links did not expire before either).
      expect(await ann2.api<StoryFeed[]>('GET', '/stories')).toMatchObject([{ mine: true, items: [{ id: story.id }] }]);
      expect(await t.api<SharedHand>('GET', '/shared/oldLinkOfBen1')).toMatchObject({ anonymous: true });
      expect(await t.app.stories.sweep()).toBe(1);

      // The owner can post the same hand the new way (it reuses the copy), and take the old story down.
      await ann2.api('POST', '/me/social-rules');
      const again = await ann2.api<StoryItem>('POST', '/stories', { kind: 'hand', handId: hand.handId });
      expect(again).toMatchObject({ id: story.id, token: 'oldLinkOfAnn1' });
      expect(await ann2.api('DELETE', `/stories/${story.id}`)).toEqual({ ok: true });
      expect(await cat2.api<StoryFeed[]>('GET', '/stories')).toEqual([]);
      expect(await ben2.api<SharedHand>('GET', '/shared/oldLinkOfAnn1')).toMatchObject({ anonymous: false });
      expect(t.errors).toEqual([]);

      // Starting again on the same database makes no second copies.
      await t.app.stop();
      const second = await startTestApp({ db, wallet: 'memory' });
      expect((await db.query('SELECT 1 FROM hand_snapshot')).rowCount).toBe(2);
      expect(second.errors).toEqual([]);
      db = null;
      await second.stop();
    } finally {
      if (db) await db.close();
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);
});
