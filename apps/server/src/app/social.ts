import type { ChatMessage, Conversation, Friend, FriendState, FriendTable, Id, Person, PublicUser, StoryRef, TableSummary } from '@poker/protocol';
import { MAX_CHAT_LENGTH } from '@poker/protocol';
import type { Db } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import type { Groups } from './groups';
import { RateLimiter, isUuid, publicUserFrom, userCols } from './util';

export type Social = ReturnType<typeof createSocial>;

export function createSocial(deps: {
  db: Db; groups: Groups;
  isOnline: (userId: Id) => boolean;
  playingTables: (userId: Id) => Id[];
  /** The lobby summary of an open table, or null. */
  tableSummary: (tableId: Id) => TableSummary | null;
  /** Which group a table belongs to, for table-chat permission checks. */
  tableGroup: (tableId: Id) => Id | null;
  /** The quoted story for each message that replies to one, as this reader may see it. Supplied by the stories module. */
  storyRefs: (viewerId: Id, storyIds: Id[]) => Promise<Map<Id, StoryRef>>;
}) {
  const { db } = deps;
  const chatLimiter = new RateLimiter(6, 5000);
  const searchLimiter = new RateLimiter(30, 10_000);

  const pair = (a: Id, b: Id): [Id, Id] => (a < b ? [a, b] : [b, a]);
  /** SQL: true when the viewer (`$n`) and the account in `other` have a block between them, either way. */
  const blockedSql = (viewer: string, other: string): string =>
    `EXISTS (SELECT 1 FROM user_block ub WHERE (ub.blocker_id = ${viewer} AND ub.blocked_id = ${other}) OR (ub.blocker_id = ${other} AND ub.blocked_id = ${viewer}))`;
  async function blocked(a: Id, b: Id): Promise<boolean> {
    const r = await db.query('SELECT 1 FROM user_block WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b]);
    return r.rowCount > 0;
  }

  async function areFriends(a: Id, b: Id): Promise<boolean> {
    const [x, y] = pair(a, b);
    const r = await db.query(`SELECT 1 FROM friendship WHERE user_a = $1 AND user_b = $2 AND status = 'accepted'`, [x, y]);
    return r.rowCount > 0;
  }

  /** Throws unless the user may read and write the channel. */
  async function assertChannel(userId: Id, channel: string): Promise<void> {
    const [kind, a, b] = channel.split(':');
    if (kind === 'group' && a) { await deps.groups.assertMember(userId, a); return; }
    if (kind === 'table' && a) {
      const groupId = deps.tableGroup(a);
      if (!groupId) throw notFound('Table');
      await deps.groups.assertMember(userId, groupId);
      return;
    }
    if (kind === 'dm' && a && b) {
      if (userId !== a && userId !== b) throw forbidden('Not your conversation.');
      if (a >= b) throw invalid('Malformed channel.');
      // Blocking ends the friendship, so this alone closes the conversation; the block is checked as well in case a
      // friendship row is ever left behind.
      if (!isUuid(a) || !isUuid(b) || !(await areFriends(a, b)) || (await blocked(a, b))) throw forbidden('You can message friends only.');
      return;
    }
    throw invalid('Unknown channel.');
  }

  function toMessage(r: Record<string, unknown>, refs: Map<Id, StoryRef>): ChatMessage {
    const storyId = (r.story_id as string | null) ?? null;
    return {
      id: r.id as string, channel: r.channel as string, from: publicUserFrom(r, 'u_'), text: r.body as string,
      replyTo: (r.reply_to as string | null) ?? null, sentAt: (r.sent_at as Date).getTime(),
      // A reply to a story quotes it. Once the story is over, or this reader may no longer see it, only "ended" is left.
      ...(storyId ? { story: refs.get(storyId) ?? { id: storyId, ended: true, kind: null, preview: null } } : {}),
    };
  }
  const MESSAGE_SELECT = `SELECT m.id, m.channel, m.body, m.reply_to, m.sent_at, m.story_id, ${userCols('u', 'u_')}
       FROM chat_message m JOIN app_user u ON u.id = m.from_user`;
  async function toMessages(userId: Id, rows: Record<string, unknown>[]): Promise<ChatMessage[]> {
    const storyIds = [...new Set(rows.map((r) => r.story_id as string | null).filter((id): id is string => id !== null))];
    const refs = storyIds.length > 0 ? await deps.storyRefs(userId, storyIds) : new Map<Id, StoryRef>();
    return rows.map((r) => toMessage(r, refs));
  }

  async function history(userId: Id, channel: string, limit = 100): Promise<ChatMessage[]> {
    await assertChannel(userId, channel);
    const r = await db.query<Record<string, unknown>>(`${MESSAGE_SELECT} WHERE m.channel = $1 ORDER BY m.sent_at DESC LIMIT $2`, [channel, limit]);
    return (await toMessages(userId, r.rows)).reverse();
  }

  /**
   * `unmetered` is for messages the server writes on a player's behalf (a shared hand), which have their own limit.
   * `storyId` marks a reply to a story; the caller has already checked that the sender may see that story.
   */
  async function post(userId: Id, channel: string, text: string, replyTo?: Id, options: { unmetered?: boolean; storyId?: Id } = {}): Promise<ChatMessage> {
    await assertChannel(userId, channel);
    const body = text.trim();
    if (!body) throw invalid('Message is empty.');
    if (body.length > MAX_CHAT_LENGTH) throw invalid('Message is too long.');
    if (replyTo !== undefined && !isUuid(replyTo)) throw invalid('Unknown message.');
    if (!options.unmetered && !chatLimiter.allow(userId)) throw new AppError('rateLimited', 'Slow down a little.');
    const r = await db.query<{ id: string }>(
      'INSERT INTO chat_message (channel, from_user, body, reply_to, story_id) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [channel, userId, body, replyTo ?? null, options.storyId ?? null]);
    const full = await db.query<Record<string, unknown>>(`${MESSAGE_SELECT} WHERE m.id = $1`, [r.rows[0]!.id]);
    return (await toMessages(userId, full.rows))[0]!;
  }

  /** Remember that the player has read a conversation up to now. Unread counts start again from here. */
  async function markRead(userId: Id, channel: string): Promise<void> {
    await assertChannel(userId, channel);
    await db.query(
      'INSERT INTO chat_read (user_id, channel, read_at) VALUES ($1, $2, now()) ON CONFLICT (user_id, channel) DO UPDATE SET read_at = now()', [userId, channel]);
  }

  /** One message with its channel, for a report. Null when there is no such message. */
  async function message(messageId: Id): Promise<{ id: Id; channel: string; fromUser: Id; text: string } | null> {
    if (!isUuid(messageId)) return null;
    const r = await db.query<{ id: string; channel: string; from_user: string; body: string }>('SELECT id, channel, from_user, body FROM chat_message WHERE id = $1', [messageId]);
    const row = r.rows[0];
    return row ? { id: row.id, channel: row.channel, fromUser: row.from_user, text: row.body } : null;
  }
  /** May this player read the channel's messages for the purpose of reporting one? A direct conversation stays reportable after a block. */
  async function canReport(userId: Id, channel: string): Promise<boolean> {
    const [kind, a, b] = channel.split(':');
    if (kind === 'dm') return userId === a || userId === b;
    try { await assertChannel(userId, channel); return true; } catch { return false; }
  }
  /** Take a message down after a report. */
  async function removeMessage(messageId: Id): Promise<void> {
    await db.query('DELETE FROM chat_message WHERE id = $1', [messageId]);
  }

  /**
   * What the viewer may know about the table a friend is at: everything when they share the group, the same
   * plus "join first" when the group is public, and nothing when it is a private group the viewer is not in.
   */
  async function visibleTables(userId: Id, tableIds: Id[]): Promise<Map<Id, FriendTable>> {
    const out = new Map<Id, FriendTable>();
    const summaries = tableIds.map((id) => deps.tableSummary(id)).filter((t): t is TableSummary => t !== null && t.status === 'open');
    if (summaries.length === 0) return out;
    const groupIds = [...new Set(summaries.map((t) => t.groupId))];
    const r = await db.query<{ id: string; privacy: string; member: boolean }>(
      `SELECT g.id, g.privacy, EXISTS (SELECT 1 FROM group_member m WHERE m.group_id = g.id AND m.user_id = $1) AS member
       FROM poker_group g WHERE g.id = ANY($2) AND g.closed_at IS NULL`, [userId, groupIds]);
    const groups = new Map(r.rows.map((g) => [g.id, g]));
    for (const t of summaries) {
      const group = groups.get(t.groupId);
      if (!group || (!group.member && group.privacy !== 'public')) continue;
      out.set(t.id, {
        tableId: t.id, name: t.config.name, game: t.config.game, smallBlind: t.config.smallBlind, bigBlind: t.config.bigBlind,
        seats: t.config.seats, seated: t.seated, groupId: t.groupId, groupName: t.groupName, member: group.member,
      });
    }
    return out;
  }

  async function friends(userId: Id): Promise<Friend[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT f.status, f.requested_by, ${userCols('u', 'u_')}
       FROM friendship f JOIN app_user u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       WHERE f.user_a = $1 OR f.user_b = $1 ORDER BY u.display_name`, [userId]);
    const rows = r.rows.map((row) => {
      const user = publicUserFrom(row, 'u_');
      const accepted = row.status === 'accepted';
      const state: FriendState = accepted ? 'friends' : row.requested_by === userId ? 'outgoing' : 'incoming';
      return { user, state, online: accepted && deps.isOnline(user.id), tableIds: accepted ? deps.playingTables(user.id) : [] };
    });
    const visible = await visibleTables(userId, [...new Set(rows.flatMap((row) => row.tableIds))]);
    return rows.map((row): Friend => {
      // A friend can sit at several tables. Only the ones the viewer may know about are listed.
      const tables = row.tableIds.map((id) => visible.get(id)).filter((t): t is FriendTable => t !== undefined);
      const playing = tables[0] ?? null;
      return { user: row.user, state: row.state, online: row.online, playingTableId: playing?.tableId ?? null, playing, tables };
    });
  }

  function toPerson(userId: Id, row: Record<string, unknown>): Person {
    const user = publicUserFrom(row, 'u_');
    const status = row.f_status as string | null;
    const relation: Person['relation'] = status === 'accepted' ? 'friends' : status === 'pending' ? (row.f_requested_by === userId ? 'outgoing' : 'incoming') : 'none';
    return { user, relation, online: relation === 'friends' && deps.isOnline(user.id), sharedGroups: Number(row.shared ?? 0) };
  }
  /** Columns and joins shared by the two people queries: the friendship with the viewer ($1) and the groups in common. */
  const PERSON_SELECT = `
    SELECT ${userCols('u', 'u_')}, f.status AS f_status, f.requested_by AS f_requested_by,
           (SELECT count(*)::int FROM group_member a JOIN group_member b ON b.group_id = a.group_id
            JOIN poker_group g ON g.id = a.group_id AND g.closed_at IS NULL
            WHERE a.user_id = $1 AND b.user_id = u.id) AS shared
    FROM app_user u
    LEFT JOIN friendship f ON f.user_a = LEAST($1::uuid, u.id) AND f.user_b = GREATEST($1::uuid, u.id)`;

  /** Find people by the start of their username or any part of their display name. */
  async function searchPeople(userId: Id, query: string): Promise<Person[]> {
    const q = query.trim().replace(/^@/, '').toLowerCase();
    if (q.length < 2) return [];
    if (q.length > 40) throw invalid('That search is too long.');
    if (!searchLimiter.allow(userId)) throw new AppError('rateLimited', 'Slow down a little.');
    const like = q.replace(/[\\%_]/g, (c) => `\\${c}`);
    const r = await db.query<Record<string, unknown>>(
      `${PERSON_SELECT}
       WHERE u.id <> $1 AND u.status = 'active' AND NOT ${blockedSql('$1', 'u.id')} AND (u.username_lower LIKE $2 OR lower(u.display_name) LIKE $3)
       ORDER BY (u.username_lower = $4) DESC, shared DESC, u.username_lower LIMIT 20`, [userId, `${like}%`, `%${like}%`, q]);
    return r.rows.map((row) => toPerson(userId, row));
  }

  /** People from the viewer's groups who are not friends yet and have no request either way. */
  async function suggestedPeople(userId: Id, limit = 12): Promise<Person[]> {
    const r = await db.query<Record<string, unknown>>(
      `${PERSON_SELECT}
       WHERE u.id <> $1 AND u.status = 'active' AND f.status IS NULL AND NOT ${blockedSql('$1', 'u.id')}
         AND EXISTS (SELECT 1 FROM group_member a JOIN group_member b ON b.group_id = a.group_id WHERE a.user_id = $1 AND b.user_id = u.id)
       ORDER BY shared DESC, u.created_at DESC LIMIT 60`, [userId]);
    // People who are around right now come first; the viewer cannot tell more than that from the order.
    const people = r.rows.map((row) => ({ person: toPerson(userId, row), here: deps.isOnline(row.u_id as string) }));
    return people.sort((a, b) => Number(b.here) - Number(a.here)).slice(0, limit).map((p) => p.person);
  }

  /** Makes two accounts friends without a request. Set-up only: the caller decides who may use it. */
  async function linkFriends(first: Id, second: Id): Promise<void> {
    if (first === second) throw invalid('Two different accounts are needed.');
    const [a, b] = pair(first, second);
    await db.query(
      `INSERT INTO friendship (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'accepted')
       ON CONFLICT (user_a, user_b) DO UPDATE SET status = 'accepted'`, [a, b, first]);
  }

  async function requestFriend(userId: Id, targetId: Id): Promise<void> {
    if (userId === targetId) throw invalid('That is you.');
    // A blocked person looks, from either side, as if they were not there.
    if (await blocked(userId, targetId)) throw new AppError('notFound', 'Nobody has that username.');
    const [a, b] = pair(userId, targetId);
    const existing = await db.query<{ status: string; requested_by: string }>('SELECT status, requested_by FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b]);
    const row = existing.rows[0];
    if (row?.status === 'accepted') return;
    if (row && row.requested_by !== userId) {
      await db.query(`UPDATE friendship SET status = 'accepted' WHERE user_a = $1 AND user_b = $2`, [a, b]);
      return;
    }
    if (!row) await db.query(`INSERT INTO friendship (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'pending')`, [a, b, userId]);
  }

  async function acceptFriend(userId: Id, otherId: Id): Promise<void> {
    if (!isUuid(otherId) || (await blocked(userId, otherId))) throw notFound('Friend request');
    const [a, b] = pair(userId, otherId);
    const r = await db.query(`UPDATE friendship SET status = 'accepted' WHERE user_a = $1 AND user_b = $2 AND requested_by = $3 AND status = 'pending'`, [a, b, otherId]);
    if (r.rowCount === 0) throw notFound('Friend request');
  }

  async function removeFriend(userId: Id, otherId: Id): Promise<void> {
    if (!isUuid(otherId)) return;
    const [a, b] = pair(userId, otherId);
    await db.query('DELETE FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b]);
    // Someone who is no longer a friend is no longer a close friend, in either direction.
    await db.query('DELETE FROM close_friend WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [userId, otherId]);
  }

  /** The player's close-friends list: the audience of a story posted to "close". Nobody else is shown it. */
  async function closeFriends(userId: Id): Promise<PublicUser[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT ${userCols('u', 'u_')} FROM close_friend c JOIN app_user u ON u.id = c.friend_id WHERE c.owner_id = $1 ORDER BY u.display_name`, [userId]);
    return r.rows.map((row) => publicUserFrom(row, 'u_'));
  }
  async function addCloseFriend(userId: Id, friendId: Id): Promise<void> {
    if (!isUuid(friendId) || userId === friendId || !(await areFriends(userId, friendId))) throw forbidden('Only a friend can be a close friend.');
    await db.query('INSERT INTO close_friend (owner_id, friend_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, friendId]);
  }
  async function removeCloseFriend(userId: Id, friendId: Id): Promise<void> {
    if (!isUuid(friendId)) return;
    await db.query('DELETE FROM close_friend WHERE owner_id = $1 AND friend_id = $2', [userId, friendId]);
  }

  /** The player's direct conversations with their friends, latest first, each with its last message. */
  async function conversations(userId: Id): Promise<Conversation[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT c.body, c.sent_at, c.from_user, ${userCols('u', 'u_')},
              (SELECT count(*)::int FROM chat_message x WHERE x.channel = c.channel AND x.from_user::text <> $1
                 AND x.sent_at > COALESCE((SELECT cr.read_at FROM chat_read cr WHERE cr.user_id::text = $1 AND cr.channel = c.channel), '-infinity'::timestamptz)) AS unread
       FROM (SELECT DISTINCT ON (m.channel) m.channel, m.body, m.sent_at, m.from_user FROM chat_message m
             WHERE m.channel LIKE $2 OR m.channel LIKE $3 ORDER BY m.channel, m.sent_at DESC) c
       JOIN app_user u ON u.id::text = CASE WHEN split_part(c.channel, ':', 2) = $1 THEN split_part(c.channel, ':', 3) ELSE split_part(c.channel, ':', 2) END
       WHERE EXISTS (SELECT 1 FROM friendship f WHERE f.status = 'accepted'
         AND ((f.user_a::text = $1 AND f.user_b = u.id) OR (f.user_b::text = $1 AND f.user_a = u.id)))
       ORDER BY c.sent_at DESC LIMIT 60`, [userId, `dm:${userId}:%`, `dm:%:${userId}`]);
    return r.rows.map((row) => {
      const user = publicUserFrom(row, 'u_');
      return {
        user, online: deps.isOnline(user.id), lastText: row.body as string, lastAt: (row.sent_at as Date).getTime(), fromMe: row.from_user === userId,
        unread: Number(row.unread ?? 0),
      };
    });
  }

  return {
    assertChannel, history, post, markRead, message, canReport, removeMessage, conversations, friends, requestFriend, acceptFriend, removeFriend, areFriends,
    closeFriends, addCloseFriend, removeCloseFriend, searchPeople, suggestedPeople, linkFriends, visibleTables,
  };
}
