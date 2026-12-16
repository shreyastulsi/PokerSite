import type {
  ChatMessage, FriendTable, HandAmounts, Id, PollResult, PostStoryRequest, PublicUser, ShareHandRequest, ShareHandResult, SharedHand,
  StoryAudience, StoryBody, StoryFeed, StoryItem, StoryKind, StoryPost, StoryRef, StoryTray, StoryTrayEntry, StoryViewer,
} from '@poker/protocol';
import {
  BB_UNITS, EMOTES, MAX_PINNED_STORIES, MAX_POLL_OPTION, MAX_SHARE_FRIENDS, MAX_STORY_CAPTION, MAX_STORY_TEXT, MAX_VIEW_BATCH, STORY_FEED_MAX, STORY_HOURS, STORY_TRAY_PAGE,
  dmChannel, handShareText,
} from '@poker/protocol';
import type { ServerConfig } from '../config';
import type { Db, SqlParam } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import type { Groups } from './groups';
import type { Safety } from './safety';
import { snapshotOptions, type Snapshots } from './snapshots';
import type { Social } from './social';
import { RateLimiter, isUuid, publicUserFrom, userCols } from './util';

export type Stories = ReturnType<typeof createStories>;

const DAY_MS = STORY_HOURS * 3_600_000;
/** A hand opens to people outside the hand, its group and the poster's friends only after this long, or once the poster has left the table. */
const OUTSIDE_DELAY_MS = 30 * 60_000;
const KINDS: readonly StoryKind[] = ['hand', 'text', 'poll', 'recap', 'invite', 'live'];
const AUDIENCES: readonly StoryAudience[] = ['friends', 'close', 'group'];

interface StoryRow extends Record<string, unknown> {
  id: string; user_id: string; kind: StoryKind; audience: StoryAudience; audience_group_id: string | null; snapshot_id: string | null;
  caption: string; body: Record<string, unknown>; status: 'live' | 'hidden' | 'removed' | 'expired'; kept: boolean; created_at: Date; expires_at: Date;
  snap_token: string | null; snap_amounts: HandAmounts | null; snap_hide_names: boolean | null; seen: boolean; my_reaction: string | null;
  /** Filled in for "at this table" and table-invite stories once the viewer is known to be allowed to see the table. */
  table?: FriendTable;
}

/**
 * The one rule for who may see a story, as SQL. Every route that returns a story, a posted hand, or anything
 * about one, and the socket fan-out, goes through visible() or audienceOf(), which are built on this and nothing else.
 *
 * It expects `story s JOIN app_user u ON u.id = s.user_id`. `v` is SQL for the viewer's account id and `at` for the
 * time now. It covers: the story's status, its expiry (a pinned story does not expire), the poster's and the
 * viewer's account status, blocks in both directions, and the audience (friends, the close-friends list, or the
 * members of one group, which the poster must still belong to). The poster always sees their own story until it
 * is removed, also while it is hidden for review.
 */
function canSeeSql(v: string, at: string): string {
  const friends = `EXISTS (SELECT 1 FROM friendship f WHERE f.status = 'accepted' AND f.user_a = LEAST(${v}, s.user_id) AND f.user_b = GREATEST(${v}, s.user_id))`;
  return `(
    (s.kept OR s.expires_at > ${at})
    AND (
      (s.user_id = ${v} AND s.status IN ('live', 'hidden'))
      OR (
        s.status = 'live' AND u.status = 'active'
        AND EXISTS (SELECT 1 FROM app_user vu WHERE vu.id = ${v} AND vu.status = 'active')
        AND NOT EXISTS (SELECT 1 FROM user_block b WHERE (b.blocker_id = ${v} AND b.blocked_id = s.user_id) OR (b.blocker_id = s.user_id AND b.blocked_id = ${v}))
        AND CASE s.audience
          WHEN 'friends' THEN ${friends}
          WHEN 'close' THEN ${friends} AND EXISTS (SELECT 1 FROM close_friend c WHERE c.owner_id = s.user_id AND c.friend_id = ${v})
          WHEN 'group' THEN EXISTS (
            SELECT 1 FROM group_member gv JOIN group_member gp ON gp.group_id = gv.group_id AND gp.user_id = s.user_id
            JOIN poker_group g ON g.id = gv.group_id AND g.closed_at IS NULL
            WHERE gv.group_id = s.audience_group_id AND gv.user_id = ${v})
          ELSE false END
      )
    )
  )`;
}

/**
 * Stories: things a player posts for a day to their friends, their close friends or one group. A story can be
 * a finished hand, a line of text, a two-way poll, a recap of recent play, an invitation to a table or group,
 * or "I'm at this table".
 *
 * SECURITY (hole cards, presence). A hand story holds a frozen copy made by the snapshots module, which decides
 * what cards may be seen; nothing here reads a hand record or returns hole cards itself. A story about a table
 * holds the table's id only and is shown to a viewer only if the friends list would show them that table
 * (social.visibleTables): a table in a private group is never shown to someone outside the group.
 */
export function createStories(deps: {
  db: Db; config: ServerConfig; snapshots: Snapshots; social: Social; groups: Groups; safety: Safety; now: () => number;
  /** Hand a chat message to whoever is connected and should see it. */
  deliver: (message: ChatMessage) => void;
  /** Every open table the player has a seat at. */
  playingTables: (userId: Id) => Id[];
  /** Which group an open table belongs to, or null. */
  tableGroup: (tableId: Id) => Id | null;
  /** Everyone connected right now. */
  online: () => Id[];
  /** Tell these connected people that the stories they can see have changed. */
  notify: (userIds: Id[]) => void;
}) {
  const { db, config, snapshots, social, groups, safety } = deps;
  const shareLimiter = new RateLimiter(10, 60_000);
  const postLimiter = new RateLimiter(config.social.postsPerHour, 3_600_000);
  const readLimiter = new RateLimiter(config.social.readsPerMinute, 60_000);
  const actLimiter = new RateLimiter(config.social.actionsPerMinute, 60_000);
  const at = (): Date => new Date(deps.now());

  const SELECT = `
    SELECT s.id, s.user_id, s.kind, s.audience, s.audience_group_id, s.snapshot_id, s.caption, s.body, s.status, s.kept, s.created_at, s.expires_at,
           h.token AS snap_token, h.amounts AS snap_amounts, h.hide_names AS snap_hide_names, ${userCols('u', 'u_')},
           (s.user_id = $1 OR EXISTS (SELECT 1 FROM story_view sv WHERE sv.story_id = s.id AND sv.viewer_id = $1)) AS seen,
           (SELECT r.emote FROM story_reaction r WHERE r.story_id = s.id AND r.user_id = $1) AS my_reaction
    FROM story s JOIN app_user u ON u.id = s.user_id LEFT JOIN hand_snapshot h ON h.id = s.snapshot_id AND h.revoked_at IS NULL`;

  const tableIdOf = (row: { kind: StoryKind; body: Record<string, unknown> }): Id | null =>
    (row.kind === 'live' || row.kind === 'invite') && typeof row.body.tableId === 'string' ? row.body.tableId : null;

  /**
   * The part of the audience rule that lives in memory: a story about a table is shown only while the viewer may
   * know about that table, and "I'm at this table" only while the poster still sits there. A hand story needs its copy.
   */
  async function tableRule(viewerId: Id, rows: StoryRow[]): Promise<StoryRow[]> {
    const tableIds = [...new Set(rows.map(tableIdOf).filter((id): id is Id => id !== null))];
    const tables = tableIds.length > 0 ? await social.visibleTables(viewerId, tableIds) : new Map<Id, FriendTable>();
    return rows.filter((row) => {
      if (row.kind === 'hand') return row.snap_token !== null;
      const tableId = tableIdOf(row);
      if (tableId === null) return row.kind !== 'live';
      const table = tables.get(tableId);
      if (!table) return false;
      if (row.kind === 'live' && !deps.playingTables(row.user_id).includes(tableId)) return false;
      row.table = table;
      return true;
    });
  }

  /**
   * Every story matching `where` that this viewer may see, oldest first. `$1` is the viewer, `$2` the time now,
   * and `params` start at `$3`. This is the only way story rows leave the module for a reader.
   */
  async function visible(viewerId: Id, where: string, params: SqlParam[] = []): Promise<StoryRow[]> {
    const r = await db.query<StoryRow>(
      `${SELECT} WHERE ${canSeeSql('$1::uuid', '$2')} AND (${where}) ORDER BY s.created_at ASC, s.id ASC`, [viewerId, at(), ...params]);
    return tableRule(viewerId, r.rows);
  }

  /** May this viewer see this story? The answer every route gives is this one. */
  async function canSee(viewerId: Id, storyId: Id): Promise<boolean> {
    return isUuid(storyId) && (await visible(viewerId, 's.id = $3', [storyId])).length > 0;
  }

  /** One story the viewer may see, or "not found": a story someone may not see looks exactly like one that is not there. */
  async function one(viewerId: Id, storyId: Id): Promise<StoryRow> {
    if (!isUuid(storyId)) throw notFound('Story');
    const row = (await visible(viewerId, 's.id = $3', [storyId]))[0];
    if (!row) throw notFound('Story');
    return row;
  }

  /**
   * Of the people connected now, those who may see this story. For the socket fan-out.
   * `leftSeat` is for the moment a poster gets up from a table: it asks who could see their "at this table"
   * story a moment ago, when they still sat there. Every other part of the rule applies as usual.
   */
  async function audienceOf(storyId: Id, options: { leftSeat?: boolean } = {}): Promise<Id[]> {
    const online = deps.online();
    if (online.length === 0) return [];
    const r = await db.query<{ viewer: string; kind: StoryKind; body: Record<string, unknown>; user_id: string }>(
      `SELECT v.id AS viewer, s.kind, s.body, s.user_id FROM story s JOIN app_user u ON u.id = s.user_id JOIN app_user v ON v.id = ANY($1::uuid[])
       WHERE s.id = $3 AND ${canSeeSql('v.id', '$2')}`, [online, at(), storyId]);
    const out: Id[] = [];
    for (const row of r.rows) {
      const tableId = tableIdOf(row);
      if (tableId !== null) {
        if (row.kind === 'live' && !options.leftSeat && !deps.playingTables(row.user_id).includes(tableId)) continue;
        if (!(await social.visibleTables(row.viewer, [tableId])).has(tableId)) continue;
      }
      out.push(row.viewer);
    }
    return out;
  }
  async function changed(storyId: Id): Promise<void> { deps.notify(await audienceOf(storyId)); }

  // ------------------------------------------------------------------ what a viewer is sent

  /** Turn rows the viewer may see into items, with poll counts, group invitations and (for the poster) activity. */
  async function toItems(viewerId: Id, rows: StoryRow[]): Promise<StoryItem[]> {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const now = deps.now();

    const polls = rows.filter((r) => r.kind === 'poll').map((r) => r.id);
    const votes = new Map<Id, { counts: [number, number]; mine: 0 | 1 | null }>();
    if (polls.length > 0) {
      const v = await db.query<{ story_id: string; option: number; n: number; mine: boolean }>(
        `SELECT story_id, option, count(*)::int AS n, bool_or(voter_id = $1) AS mine FROM poll_vote WHERE story_id = ANY($2::uuid[]) GROUP BY story_id, option`, [viewerId, polls]);
      for (const row of v.rows) {
        const entry = votes.get(row.story_id) ?? { counts: [0, 0] as [number, number], mine: null };
        entry.counts[row.option === 1 ? 1 : 0] = row.n;
        if (row.mine) entry.mine = row.option === 1 ? 1 : 0;
        votes.set(row.story_id, entry);
      }
    }

    const activity = new Map<Id, { views: number; reactions: number }>();
    if (rows.some((r) => r.user_id === viewerId)) {
      const a = await db.query<{ id: string; views: number; reactions: number }>(
        `SELECT s.id, (SELECT count(*)::int FROM story_view sv WHERE sv.story_id = s.id) AS views,
                (SELECT count(*)::int FROM story_reaction sr WHERE sr.story_id = s.id) AS reactions
         FROM story s WHERE s.id = ANY($2::uuid[]) AND s.user_id = $1`, [viewerId, ids]);
      a.rows.forEach((row) => activity.set(row.id, { views: row.views, reactions: row.reactions }));
    }

    const groupIds = [...new Set(rows.filter((r) => r.kind === 'invite' && typeof r.body.groupId === 'string').map((r) => r.body.groupId as string))];
    const invited = new Map<Id, Extract<StoryBody, { kind: 'invite' }>['group']>();
    if (groupIds.length > 0) {
      const g = await db.query<{ id: string; name: string; privacy: 'public' | 'private'; invite_code: string; members: number; member: boolean }>(
        `SELECT g.id, g.name, g.privacy, g.invite_code, (SELECT count(*)::int FROM group_member m WHERE m.group_id = g.id) AS members,
                EXISTS (SELECT 1 FROM group_member m WHERE m.group_id = g.id AND m.user_id = $1) AS member
         FROM poker_group g WHERE g.id = ANY($2::uuid[]) AND g.closed_at IS NULL`, [viewerId, groupIds]);
      g.rows.forEach((row) => invited.set(row.id, { id: row.id, name: row.name, privacy: row.privacy, memberCount: row.members, member: row.member, inviteCode: row.invite_code }));
    }

    const items: StoryItem[] = [];
    for (const row of rows) {
      const mine = row.user_id === viewerId;
      const b = row.body;
      let body: StoryBody;
      switch (row.kind) {
        case 'hand': body = { kind: 'hand', amounts: row.snap_amounts ?? 'bb', hideNames: row.snap_hide_names === true }; break;
        case 'text': body = { kind: 'text', text: String(b.text ?? ''), style: String(b.style ?? '') }; break;
        case 'poll': {
          const mineVote = votes.get(row.id)?.mine ?? null;
          const closed = row.expires_at.getTime() <= now;
          const options = (Array.isArray(b.options) ? b.options : []).map(String);
          body = {
            kind: 'poll', text: String(b.text ?? ''), options: [options[0] ?? '', options[1] ?? ''], myVote: mineVote, closed,
            // Results come after voting, so a vote is not swayed by the count. The poster and a closed poll show them too.
            votes: mineVote !== null || mine || closed ? votes.get(row.id)?.counts ?? [0, 0] : null,
          };
          break;
        }
        case 'recap': {
          const result = b.result as { netBb?: unknown; bestBb?: unknown } | null | undefined;
          body = {
            kind: 'recap', hours: Number(b.hours ?? 0), hands: Number(b.hands ?? 0), biggestPotBb: Number(b.biggestPotBb ?? 0),
            result: result ? { netBb: Number(result.netBb ?? 0), bestBb: Number(result.bestBb ?? 0) } : null,
          };
          break;
        }
        case 'invite': {
          const group = typeof b.groupId === 'string' ? invited.get(b.groupId) ?? null : null;
          // An invitation to a group that has since closed has nothing left to show.
          if (!row.table && !group) continue;
          body = { kind: 'invite', table: row.table ?? null, group };
          break;
        }
        case 'live': body = { kind: 'live', table: row.table! }; break;
        default: continue;
      }
      items.push({
        id: row.id, kind: row.kind, audience: row.audience, audienceGroupId: row.audience_group_id, token: row.kind === 'hand' ? row.snap_token ?? '' : '',
        caption: row.caption, postedAt: row.created_at.getTime(), expiresAt: row.expires_at.getTime(), pinned: row.kept,
        status: row.status === 'hidden' ? 'hidden' : 'live', seen: row.seen === true, myReaction: row.my_reaction ?? null,
        activity: mine ? activity.get(row.id) ?? { views: 0, reactions: 0 } : null, body,
      });
    }
    return items;
  }

  // ------------------------------------------------------------------ posting

  function cleanCaption(input: unknown): string {
    const text = typeof input === 'string' ? input.trim() : '';
    if (text.length > MAX_STORY_CAPTION) throw invalid(`A caption can be up to ${MAX_STORY_CAPTION} characters.`);
    safety.checkText(text);
    return text;
  }
  function cleanText(input: unknown, max: number, what: string): string {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!text) throw invalid(`${what} is empty.`);
    if (text.length > max) throw invalid(`${what} can be up to ${max} characters.`);
    safety.checkText(text);
    return text;
  }

  /** Numbers for a recap, from the poster's own hands of the last day. In big blinds: a recap never carries dollars. */
  async function recapBody(userId: Id, showResult: boolean): Promise<Record<string, unknown>> {
    const now = deps.now();
    const r = await db.query<{ net: number; total_pot: number; big_blind: number }>(
      `SELECT hp.net, h.total_pot, h.big_blind FROM hand_player hp JOIN hand_record h ON h.id = hp.hand_id
       WHERE hp.user_id = $1 AND hp.played_at > $2 AND hp.played_at <= $3 ORDER BY hp.played_at DESC LIMIT 5000`, [userId, new Date(now - DAY_MS), new Date(now)]);
    if (r.rows.length === 0) throw invalid('Play a hand first: there is nothing to recap yet.');
    const inBb = (amount: number, bigBlind: number): number => (Number(bigBlind) > 0 ? Math.round((Number(amount) * BB_UNITS) / Number(bigBlind)) : 0);
    const nets = r.rows.map((h) => inBb(h.net, h.big_blind));
    return {
      hours: STORY_HOURS, hands: r.rows.length, biggestPotBb: Math.max(...r.rows.map((h) => inBb(h.total_pot, h.big_blind))),
      // The result is shown only if the poster asks, and then as it is, loss or win.
      result: showResult ? { netBb: nets.reduce((sum, n) => sum + n, 0), bestBb: Math.max(...nets) } : null,
    };
  }

  /**
   * Post a story. `rules: false` is for the older "send a hand" route (see safety.assertMayPost).
   * Posting the same hand again to the same audience keeps the first post, and so does a second "I'm at this table".
   */
  async function create(userId: Id, request: PostStoryRequest, options: { rules: boolean } = { rules: true }): Promise<StoryItem> {
    const kind = request.kind;
    if (!KINDS.includes(kind)) throw invalid('Unknown kind of story.');
    await safety.assertMayPost(userId, kind, options);
    const audience = request.audience ?? 'friends';
    if (!AUDIENCES.includes(audience)) throw invalid('Choose who can see it.');
    let audienceGroupId: Id | null = null;
    if (audience === 'group') {
      if (!isUuid(request.audienceGroupId)) throw invalid('Choose a group.');
      await groups.assertMember(userId, request.audienceGroupId);
      audienceGroupId = request.audienceGroupId;
    }
    const caption = cleanCaption(request.caption);

    let body: Record<string, unknown> = {};
    let snapshotId: Id | null = null;
    /** An earlier post that this one would only repeat. */
    let same = '';
    const sameParams: SqlParam[] = [];
    if (request.kind === 'hand') {
      // Only a finished hand the poster played has a record to copy; see history.source.
      const snapshot = await snapshots.create(userId, String(request.handId ?? ''), snapshotOptions(request), false);
      snapshotId = snapshot.id;
      same = 's.snapshot_id = $4';
      sameParams.push(snapshotId);
    } else if (request.kind === 'text') {
      const style = typeof request.style === 'string' ? request.style : '';
      if (!/^[a-z0-9-]{0,16}$/.test(style)) throw invalid('Unknown style.');
      body = { text: cleanText(request.text, MAX_STORY_TEXT, 'The post'), style };
    } else if (request.kind === 'poll') {
      if (!Array.isArray(request.options) || request.options.length !== 2) throw invalid('A poll has exactly two options.');
      const poll = [cleanText(request.options[0], MAX_POLL_OPTION, 'An option'), cleanText(request.options[1], MAX_POLL_OPTION, 'An option')];
      if (poll[0]!.toLowerCase() === poll[1]!.toLowerCase()) throw invalid('The two options are the same.');
      body = { text: cleanText(request.text, MAX_STORY_TEXT, 'The question'), options: poll };
    } else if (request.kind === 'recap') {
      body = await recapBody(userId, request.showResult === true);
    } else if (request.kind === 'invite') {
      const toTable = request.tableId !== undefined;
      if (toTable === (request.groupId !== undefined)) throw invalid('Invite to one table or one group.');
      if (toTable) {
        const groupId = isUuid(request.tableId) ? deps.tableGroup(request.tableId) : null;
        if (!groupId) throw notFound('Table');
        await groups.assertMember(userId, groupId);
        body = { tableId: request.tableId };
      } else {
        if (!isUuid(request.groupId)) throw notFound('Group');
        await groups.assertMember(userId, request.groupId);
        body = { groupId: request.groupId };
      }
    } else if (request.kind === 'live') {
      // Only the table's id is kept: no cards and no hand. Who may see it is decided when it is read.
      if (!isUuid(request.tableId) || !deps.playingTables(userId).includes(request.tableId)) throw forbidden('Take a seat at the table first.');
      body = { tableId: request.tableId };
      same = `s.kind = 'live' AND s.body->>'tableId' = $4`;
      sameParams.push(request.tableId);
    }

    const now = deps.now();
    if (same) {
      const existing = await db.query<{ id: string }>(
        `SELECT s.id FROM story s WHERE s.user_id = $1 AND s.status IN ('live', 'hidden') AND s.expires_at > $2 AND s.audience = $3 AND ${same}
           AND s.audience_group_id IS NOT DISTINCT FROM $5 LIMIT 1`, [userId, new Date(now), audience, ...sameParams, audienceGroupId]);
      if (existing.rows[0]) return (await toItems(userId, [await one(userId, existing.rows[0].id)]))[0]!;
    }
    const active = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM story WHERE user_id = $1 AND status IN ('live', 'hidden') AND expires_at > $2`, [userId, new Date(now)]);
    if ((active.rows[0]?.n ?? 0) >= config.social.activeStories) throw new AppError('rateLimited', 'Your story is full. Older posts drop off after a day.');
    if (!postLimiter.allow(userId, now)) throw new AppError('rateLimited', 'You have posted a lot in the last hour. Try again later.');

    const inserted = await db.query<{ id: string }>(
      `INSERT INTO story (user_id, kind, audience, audience_group_id, snapshot_id, caption, body, created_at, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) RETURNING id`,
      [userId, kind, audience, audienceGroupId, snapshotId, caption, JSON.stringify(body), new Date(now), new Date(now + DAY_MS)]);
    const id = inserted.rows[0]!.id;
    const item = (await toItems(userId, [await one(userId, id)]))[0];
    if (!item) throw new AppError('internal', 'The story could not be posted.');
    await changed(id);
    return item;
  }

  /**
   * Share a hand the player played: to each friend named (as a message in their conversation), to
   * the player's story, or both. Nothing is sent unless every person named is a friend.
   */
  async function shareHand(userId: Id, handId: Id, request: ShareHandRequest): Promise<ShareHandResult> {
    const to = [...new Set(Array.isArray(request.to) ? request.to : [])];
    if (to.some((id) => typeof id !== 'string') || to.includes(userId)) throw invalid('Choose friends to send to.');
    if (to.length > MAX_SHARE_FRIENDS) throw invalid(`Send to up to ${MAX_SHARE_FRIENDS} friends at a time.`);
    if (to.length === 0 && !request.story) throw invalid('Choose a friend or your story.');
    const options = snapshotOptions(request);
    // A token sent in a message has to keep opening for as long as the message is there.
    const { token } = await snapshots.create(userId, handId, options, to.length > 0);
    for (const friend of to) await social.assertChannel(userId, dmChannel(userId, friend));
    if (!shareLimiter.allow(userId, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
    const story = request.story ? await create(userId, {
      kind: 'hand', handId, amounts: options.amounts, hideNames: options.hideNames, caption: typeof request.caption === 'string' ? request.caption : '',
      ...(request.audience !== undefined ? { audience: request.audience } : {}),
      ...(request.audienceGroupId !== undefined ? { audienceGroupId: request.audienceGroupId } : {}),
    }, { rules: false }) : null;
    for (const friend of to) {
      deps.deliver(await social.post(userId, dmChannel(userId, friend), handShareText(token), undefined, { unmetered: true }));
    }
    return { token, sent: to.length, story };
  }

  /** A link to a hand the player played, to pass on by hand. */
  async function shareLink(userId: Id, handId: Id, request: { amounts?: unknown; hideNames?: unknown } = {}): Promise<{ token: string }> {
    const { token } = await snapshots.create(userId, handId, snapshotOptions(request), true);
    return { token };
  }

  // ------------------------------------------------------------------ reading

  function limited(viewerId: Id): void {
    if (!readLimiter.allow(viewerId, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
  }

  const group = (rows: StoryRow[]): Map<Id, StoryRow[]> => {
    const byPoster = new Map<Id, StoryRow[]>();
    for (const row of rows) byPoster.set(row.user_id, [...(byPoster.get(row.user_id) ?? []), row]);
    return byPoster;
  };

  /** The older feed, which today's app reads: hands only, the viewer's own story first, then newest poster first. */
  async function feed(userId: Id): Promise<StoryFeed[]> {
    const rows = await visible(userId, `s.kind = 'hand' AND s.expires_at > $2 AND s.status = 'live'`);
    const feeds: StoryFeed[] = [];
    for (const [owner, list] of group(rows)) {
      const items = await toItems(userId, list);
      if (items.length > 0) feeds.push({ user: publicUserFrom(list[0]!, 'u_'), mine: owner === userId, items });
    }
    const latest = (entry: StoryFeed) => entry.items[entry.items.length - 1]!.postedAt;
    return feeds.sort((a, b) => Number(b.mine) - Number(a.mine) || latest(b) - latest(a));
  }

  /**
   * The row of posters along the top: the viewer first, then people at a table right now, then people with
   * something unseen (newest first), then the rest. A page holds STORY_TRAY_PAGE posters; `cursor` is the
   * `nextCursor` of the page before.
   */
  async function tray(userId: Id, cursor?: string): Promise<StoryTray> {
    limited(userId);
    const rows = await visible(userId, 's.expires_at > $2');
    const entries: (Omit<StoryTrayEntry, 'cover'> & { rank: number; list: StoryRow[] })[] = [];
    for (const [owner, list] of group(rows)) {
      const mine = owner === userId;
      const unseen = list.filter((row) => !row.seen).length;
      const live = list.find((row) => row.kind === 'live')?.table ?? null;
      entries.push({
        user: publicUserFrom(list[0]!, 'u_'), mine, count: list.length, unseen, latestAt: Math.max(...list.map((row) => row.created_at.getTime())), live,
        rank: mine ? 0 : live ? 1 : unseen > 0 ? 2 : 3,
        list,
      });
    }
    const order = (a: typeof entries[number], b: typeof entries[number]): number =>
      a.rank - b.rank || b.latestAt - a.latestAt || (a.user.id < b.user.id ? -1 : a.user.id > b.user.id ? 1 : 0);
    entries.sort(order);
    let from = 0;
    if (cursor) {
      let after: { rank: number; latestAt: number; user: { id: string } };
      try {
        const [rank, latestAt, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [number, number, string];
        if (typeof rank !== 'number' || typeof latestAt !== 'number' || typeof id !== 'string') throw new Error('shape');
        after = { rank, latestAt, user: { id } };
      } catch { throw invalid('That page could not be found.'); }
      // Everything that sorts after the last poster of the page before, wherever that poster is now.
      from = entries.findIndex((entry) => order(entry, after as typeof entries[number]) > 0);
      if (from < 0) from = entries.length;
    }
    const page = entries.slice(from, from + STORY_TRAY_PAGE);
    const last = page[page.length - 1];
    const more = from + STORY_TRAY_PAGE < entries.length && last !== undefined;
    // The covers are built for this page only, through the same step that builds every other item for this viewer.
    const built = new Map((await toItems(userId, page.flatMap((entry) => entry.list))).map((item) => [item.id, item]));
    const coverOf = (list: StoryRow[]): StoryItem | null => {
      const items = list.map((row) => built.get(row.id)).filter((item): item is StoryItem => item !== undefined);
      return items.find((item) => !item.seen) ?? items[items.length - 1] ?? null;
    };
    return {
      entries: page.map(({ rank: _rank, list, ...entry }) => ({ ...entry, cover: coverOf(list) })),
      nextCursor: more ? Buffer.from(JSON.stringify([last.rank, last.latestAt, last.user.id]), 'utf8').toString('base64url') : null,
    };
  }

  /**
   * The feed: what the people this viewer may see posted in the last day, newest first, their own posts
   * left out. Invitations, hands, recaps and short posts; "I'm at this table" is not a post (the app shows
   * who is playing by itself) and polls are no longer shown. At most STORY_FEED_MAX.
   */
  async function posts(userId: Id): Promise<StoryPost[]> {
    limited(userId);
    const rows = await visible(userId, `s.user_id <> $1 AND s.expires_at > $2 AND s.kind IN ('hand', 'text', 'recap', 'invite')`);
    const newest = rows.slice(-STORY_FEED_MAX).reverse();
    const users = new Map(newest.map((row) => [row.id, publicUserFrom(row, 'u_')]));
    return (await toItems(userId, newest)).map((item) => ({ user: users.get(item.id)!, item })).sort((a, b) => b.item.postedAt - a.item.postedAt);
  }

  /** One person's story: the items of the last day that this viewer may see, oldest first. */
  async function userStories(viewerId: Id, userId: Id): Promise<StoryFeed> {
    limited(viewerId);
    if (!isUuid(userId)) throw notFound('Person');
    const u = await db.query<Record<string, unknown>>(`SELECT ${userCols('u', 'u_')} FROM app_user u WHERE u.id = $1 AND u.status = 'active'`, [userId]);
    if (!u.rows[0] || (viewerId !== userId && (await safety.blockedEither(viewerId, userId)))) throw notFound('Person');
    const rows = await visible(viewerId, 's.user_id = $3 AND s.expires_at > $2', [userId]);
    return { user: publicUserFrom(u.rows[0], 'u_'), mine: viewerId === userId, items: await toItems(viewerId, rows) };
  }

  /** The stories a person pinned to their profile that this viewer may see. */
  async function pinned(viewerId: Id, userId: Id): Promise<StoryItem[]> {
    return toItems(viewerId, await visible(viewerId, 's.user_id = $3 AND s.kept', [userId]));
  }

  /** The hand of a hand story, as this viewer may see it. The poster is named: the viewer can see whose story it is. */
  async function hand(viewerId: Id, storyId: Id): Promise<SharedHand> {
    limited(viewerId);
    const row = await one(viewerId, storyId);
    const snapshot = row.kind === 'hand' && row.snapshot_id ? await snapshots.byId(row.snapshot_id) : null;
    if (!snapshot) throw notFound('Story');
    return snapshots.read(snapshot, viewerId, true);
  }

  /**
   * A hand opened by its token: from a message, an old story, or a link passed on outside the app.
   *
   * The token alone gets the anonymous version at most: "Player N", big blinds, no account ids. Names follow
   * the same rule as everywhere (snapshots.read), and the poster is named only to someone who could know
   * whose hand it is: the poster, a friend it was sent to, or a viewer of a story it is on.
   * A copy made only for a story stops opening when no story with it is left.
   */
  async function sharedHand(token: string, viewerId: Id | null): Promise<SharedHand> {
    const snapshot = await snapshots.byToken(token);
    if (!snapshot) throw notFound('Shared hand');
    const owner = await db.query<{ status: string }>('SELECT status FROM app_user WHERE id = $1', [snapshot.owner_id]);
    if (owner.rows[0]?.status !== 'active') throw notFound('Shared hand');
    const mine = viewerId === snapshot.owner_id;
    const blocked = viewerId !== null && !mine && (await safety.blockedEither(viewerId, snapshot.owner_id));
    const active = viewerId !== null && (mine || (await db.query(`SELECT 1 FROM app_user WHERE id = $1 AND status = 'active'`, [viewerId])).rowCount > 0);
    // A reader with a block between them and the poster, or whose account is suspended, is treated as a stranger who is not signed in.
    const reader = blocked || !active ? null : viewerId;

    const onStory = reader === null ? [] : await visible(reader, 's.snapshot_id = $3', [snapshot.id]);
    if (!mine && !snapshot.standalone) {
      const up = await db.query(
        `SELECT 1 FROM story s JOIN app_user u ON u.id = s.user_id WHERE s.snapshot_id = $1 AND s.status = 'live' AND (s.kept OR s.expires_at > $2) LIMIT 1`, [snapshot.id, at()]);
      if (up.rowCount === 0) throw notFound('Shared hand');
    }
    const friend = reader !== null && !mine && snapshot.standalone && (await social.areFriends(reader, snapshot.owner_id));
    const inside = reader !== null && (await snapshots.isInside(snapshot, reader));
    if (!mine && !friend && !inside && onStory.length === 0
      && deps.now() < snapshot.played_at.getTime() + OUTSIDE_DELAY_MS && deps.playingTables(snapshot.owner_id).includes(snapshot.table_id)) {
      // Fresh information about a table still in play does not go to people outside it.
      throw forbidden('This hand opens to others once its player has left the table.');
    }
    return snapshots.read(snapshot, reader, mine || friend || onStory.length > 0);
  }

  // ------------------------------------------------------------------ views, reactions, votes, replies

  /** Remember that the viewer opened these stories. Ids the viewer may not see are skipped without a word. */
  async function markViewed(viewerId: Id, ids: unknown): Promise<{ seen: number }> {
    if (!Array.isArray(ids) || ids.length > MAX_VIEW_BATCH || ids.some((id) => !isUuid(id))) throw invalid(`Send up to ${MAX_VIEW_BATCH} story ids.`);
    if (!actLimiter.allow(`view:${viewerId}`, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
    if (ids.length === 0) return { seen: 0 };
    const rows = await visible(viewerId, 's.id = ANY($3::uuid[]) AND s.user_id <> $1', [ids as string[]]);
    for (const row of rows) {
      await db.query('INSERT INTO story_view (story_id, viewer_id, viewed_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [row.id, viewerId, at()]);
    }
    return { seen: rows.length };
  }

  async function owned(userId: Id, storyId: Id): Promise<StoryRow> {
    const row = await one(userId, storyId);
    if (row.user_id !== userId) throw notFound('Story');
    return row;
  }

  /** Who opened a story and how they reacted, newest first. For the poster only. */
  async function viewers(userId: Id, storyId: Id): Promise<StoryViewer[]> {
    await owned(userId, storyId);
    const r = await db.query<Record<string, unknown>>(
      `SELECT sv.viewed_at, sr.emote, ${userCols('u', 'u_')} FROM story_view sv JOIN app_user u ON u.id = sv.viewer_id
       LEFT JOIN story_reaction sr ON sr.story_id = sv.story_id AND sr.user_id = sv.viewer_id
       WHERE sv.story_id = $1 AND u.status = 'active'
         AND NOT EXISTS (SELECT 1 FROM user_block b WHERE (b.blocker_id = $2 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $2))
       ORDER BY sv.viewed_at DESC LIMIT 200`, [storyId, userId]);
    return r.rows.map((row) => ({ user: publicUserFrom(row, 'u_'), viewedAt: (row.viewed_at as Date).getTime(), reaction: (row.emote as string | null) ?? null }));
  }

  /** React to someone's story with one of the table reactions. One per person; a new one replaces the old. Only the poster is shown it. */
  async function react(viewerId: Id, storyId: Id, emote: unknown): Promise<void> {
    if (typeof emote !== 'string' || !(EMOTES as readonly string[]).includes(emote)) throw invalid('Unknown reaction.');
    if (!actLimiter.allow(`react:${viewerId}`, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
    const row = await one(viewerId, storyId);
    if (row.user_id === viewerId) throw invalid('That is your own story.');
    await db.query(
      `INSERT INTO story_reaction (story_id, user_id, emote, reacted_at) VALUES ($1, $2, $3, $4)
       ON CONFLICT (story_id, user_id) DO UPDATE SET emote = EXCLUDED.emote, reacted_at = EXCLUDED.reacted_at`, [row.id, viewerId, emote, at()]);
    await db.query('INSERT INTO story_view (story_id, viewer_id, viewed_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [row.id, viewerId, at()]);
  }
  async function unreact(viewerId: Id, storyId: Id): Promise<void> {
    if (!isUuid(storyId)) throw notFound('Story');
    await db.query('DELETE FROM story_reaction WHERE story_id = $1 AND user_id = $2', [storyId, viewerId]);
  }

  /** Vote in a poll, once, while its day lasts. The counts come back with the vote. */
  async function vote(viewerId: Id, storyId: Id, option: unknown): Promise<PollResult> {
    if (option !== 0 && option !== 1) throw invalid('Choose one of the two options.');
    if (!actLimiter.allow(`vote:${viewerId}`, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
    const row = await one(viewerId, storyId);
    if (row.kind !== 'poll') throw invalid('That is not a poll.');
    if (row.user_id === viewerId) throw invalid('That is your own poll.');
    if (row.expires_at.getTime() <= deps.now()) throw new AppError('conflict', 'This poll has closed.');
    const cast = await db.query('INSERT INTO poll_vote (story_id, voter_id, option, voted_at) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING', [row.id, viewerId, option, at()]);
    if (cast.rowCount === 0) throw new AppError('conflict', 'You have already voted.');
    await db.query('INSERT INTO story_view (story_id, viewer_id, viewed_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [row.id, viewerId, at()]);
    const counts = await db.query<{ option: number; n: number }>('SELECT option, count(*)::int AS n FROM poll_vote WHERE story_id = $1 GROUP BY option', [row.id]);
    const votes: [number, number] = [0, 0];
    counts.rows.forEach((c) => { votes[c.option === 1 ? 1 : 0] = c.n; });
    return { myVote: option, votes };
  }

  /**
   * Reply to a story. The reply is an ordinary direct message that remembers the story, so it shows there with
   * the story quoted above it. Messages are for friends only: a group member who is not a friend can react but not reply.
   */
  async function reply(viewerId: Id, storyId: Id, text: unknown): Promise<ChatMessage> {
    const row = await one(viewerId, storyId);
    if (row.user_id === viewerId) throw invalid('That is your own story.');
    const message = await social.post(viewerId, dmChannel(viewerId, row.user_id), typeof text === 'string' ? text : '', undefined, { storyId: row.id });
    deps.deliver(message);
    return message;
  }

  /** The quoted story for messages that reply to one. A story this reader cannot see (any more) comes back as ended. */
  async function refs(viewerId: Id, storyIds: Id[]): Promise<Map<Id, StoryRef>> {
    const out = new Map<Id, StoryRef>();
    const ids = storyIds.filter(isUuid);
    const rows = ids.length > 0 ? await visible(viewerId, 's.id = ANY($3::uuid[])', [ids]) : [];
    for (const row of rows) {
      const preview = row.kind === 'text' || row.kind === 'poll' ? String(row.body.text ?? '') : row.caption;
      out.set(row.id, { id: row.id, ended: false, kind: row.kind, preview: preview.slice(0, MAX_STORY_CAPTION) });
    }
    for (const id of storyIds) if (!out.has(id)) out.set(id, { id, ended: true, kind: null, preview: null });
    return out;
  }

  // ------------------------------------------------------------------ the poster's own controls

  /** Take a story down. Its views, reactions and votes go with it; replies stay as messages and read "story ended". */
  async function remove(userId: Id, storyId: Id): Promise<void> {
    if (!isUuid(storyId)) throw notFound('Story');
    const audience = await audienceOf(storyId);
    const r = await db.query('DELETE FROM story WHERE id = $1 AND user_id = $2', [storyId, userId]);
    if (r.rowCount === 0) throw notFound('Story');
    deps.notify(audience);
  }

  /** Pin a story to the poster's profile, where it stays after its day is over, or take the pin off. */
  async function pin(userId: Id, storyId: Id, keep: boolean): Promise<StoryItem> {
    const row = await owned(userId, storyId);
    if (keep && !row.kept) {
      if (row.kind === 'live') throw invalid('"At this table" cannot be pinned.');
      if (row.status !== 'live') throw forbidden('This story is being reviewed.');
      const n = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM story WHERE user_id = $1 AND kept AND status IN ('live', 'hidden')`, [userId]);
      if ((n.rows[0]?.n ?? 0) >= MAX_PINNED_STORIES) throw new AppError('limitExceeded', `You can pin up to ${MAX_PINNED_STORIES} stories.`);
    }
    const audience = keep ? [] : await audienceOf(storyId);
    await db.query('UPDATE story SET kept = $2 WHERE id = $1', [storyId, keep]);
    // An unpinned story whose day is already over is over now.
    if (!keep && row.expires_at.getTime() <= deps.now()) {
      await db.query(`UPDATE story SET status = 'expired' WHERE id = $1 AND status IN ('live', 'hidden')`, [storyId]);
      deps.notify(audience);
    }
    return { ...(await toItems(userId, [row]))[0]!, pinned: keep };
  }

  // ------------------------------------------------------------------ moderation and clean-up

  /** What a report of this story should record: who posted it and the words on it. Never cards. */
  async function forReport(viewerId: Id, storyId: Id): Promise<{ ownerId: Id; content: string }> {
    const row = await one(viewerId, storyId);
    const b = row.body;
    const words = row.kind === 'poll' ? `${String(b.text ?? '')} [${(Array.isArray(b.options) ? b.options : []).join(' / ')}]` : row.kind === 'text' ? String(b.text ?? '') : '';
    return { ownerId: row.user_id, content: `[${row.kind}] ${[words, row.caption].filter(Boolean).join(' | ')}`.trim() };
  }

  /** Move a story between showing, hidden for review, and removed. Returns false when there was nothing to change. */
  async function setStatus(storyId: Id, from: ('live' | 'hidden')[], to: 'live' | 'hidden' | 'removed', reason = ''): Promise<boolean> {
    if (!isUuid(storyId)) return false;
    // Whoever could see it before or can see it after is told to look again.
    const before = await audienceOf(storyId);
    const r = await db.query(
      `UPDATE story SET status = $2, removed_reason = CASE WHEN $2 = 'removed' THEN $3 ELSE removed_reason END, kept = kept AND $2 <> 'removed'
       WHERE id = $1 AND status = ANY($4)`, [storyId, to, reason.slice(0, 300), from]);
    if (r.rowCount === 0) return false;
    deps.notify([...new Set([...before, ...(await audienceOf(storyId))])]);
    return true;
  }
  const hide = (storyId: Id): Promise<boolean> => setStatus(storyId, ['live'], 'hidden');
  const unhide = (storyId: Id): Promise<boolean> => setStatus(storyId, ['hidden'], 'live');
  const takeDown = (storyId: Id, reason: string): Promise<boolean> => setStatus(storyId, ['live', 'hidden'], 'removed', reason);
  async function isHidden(storyId: Id): Promise<boolean> {
    return (await db.query(`SELECT 1 FROM story WHERE id = $1 AND status = 'hidden'`, [storyId])).rowCount > 0;
  }

  /** The player left a table: their "I'm at this table" story for it is over. */
  async function leftTable(userId: Id, tableId: Id): Promise<void> {
    const r = await db.query<{ id: string }>(
      `SELECT id FROM story WHERE user_id = $1 AND kind = 'live' AND status IN ('live', 'hidden') AND expires_at > $2 AND body->>'tableId' = $3`, [userId, at(), tableId]);
    for (const row of r.rows) {
      const audience = await audienceOf(row.id, { leftSeat: true });
      await db.query(`UPDATE story SET status = 'expired', expires_at = LEAST(expires_at, $2) WHERE id = $1`, [row.id, at()]);
      deps.notify(audience);
    }
  }

  /**
   * Mark stories whose day is over, and "at this table" stories whose poster has got up. Bookkeeping only:
   * every read checks the time and the seat itself, so nothing shows longer if this never runs.
   */
  async function sweep(): Promise<number> {
    const now = at();
    const over = await db.query(`UPDATE story SET status = 'expired' WHERE status IN ('live', 'hidden') AND NOT kept AND expires_at <= $1`, [now]);
    const live = await db.query<{ id: string; user_id: string; body: Record<string, unknown> }>(
      `SELECT id, user_id, body FROM story WHERE kind = 'live' AND status IN ('live', 'hidden') AND expires_at > $1`, [now]);
    let ended = 0;
    for (const row of live.rows) {
      const tableId = typeof row.body.tableId === 'string' ? row.body.tableId : '';
      if (deps.playingTables(row.user_id).includes(tableId)) continue;
      await db.query(`UPDATE story SET status = 'expired', expires_at = LEAST(expires_at, $2) WHERE id = $1`, [row.id, now]);
      ended += 1;
    }
    return over.rowCount + ended;
  }

  return {
    canSee, create, shareHand, shareLink, feed, posts, tray, userStories, pinned, hand, sharedHand, markViewed, viewers, react, unreact, vote, reply, refs,
    remove, pin, forReport, hide, unhide, takeDown, isHidden, leftTable, sweep,
  };
}
