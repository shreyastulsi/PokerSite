import type { ChatMessage, Friend, Id } from '@poker/protocol';
import { MAX_CHAT_LENGTH } from '@poker/protocol';
import type { Db } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import type { Groups } from './groups';
import { RateLimiter, publicUserFrom, userCols } from './util';

export type Social = ReturnType<typeof createSocial>;

export function createSocial(deps: {
  db: Db; groups: Groups;
  isOnline: (userId: Id) => boolean;
  playingTable: (userId: Id) => Id | null;
  /** Which group a table belongs to, for table-chat permission checks. */
  tableGroup: (tableId: Id) => Id | null;
}) {
  const { db } = deps;
  const chatLimiter = new RateLimiter(6, 5000);

  const pair = (a: Id, b: Id): [Id, Id] => (a < b ? [a, b] : [b, a]);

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
      if (!(await areFriends(a, b))) throw forbidden('You can message friends only.');
      return;
    }
    throw invalid('Unknown channel.');
  }

  function toMessage(r: Record<string, unknown>): ChatMessage {
    return {
      id: r.id as string, channel: r.channel as string, from: publicUserFrom(r, 'u_'), text: r.body as string,
      replyTo: (r.reply_to as string | null) ?? null, sentAt: (r.sent_at as Date).getTime(),
    };
  }

  async function history(userId: Id, channel: string, limit = 100): Promise<ChatMessage[]> {
    await assertChannel(userId, channel);
    const r = await db.query<Record<string, unknown>>(
      `SELECT m.id, m.channel, m.body, m.reply_to, m.sent_at, ${userCols('u', 'u_')}
       FROM chat_message m JOIN app_user u ON u.id = m.from_user WHERE m.channel = $1 ORDER BY m.sent_at DESC LIMIT $2`, [channel, limit]);
    return r.rows.map(toMessage).reverse();
  }

  async function post(userId: Id, channel: string, text: string, replyTo?: Id): Promise<ChatMessage> {
    await assertChannel(userId, channel);
    const body = text.trim();
    if (!body) throw invalid('Message is empty.');
    if (body.length > MAX_CHAT_LENGTH) throw invalid('Message is too long.');
    if (!chatLimiter.allow(userId)) throw new AppError('rateLimited', 'Slow down a little.');
    const r = await db.query<{ id: string }>(
      'INSERT INTO chat_message (channel, from_user, body, reply_to) VALUES ($1, $2, $3, $4) RETURNING id', [channel, userId, body, replyTo ?? null]);
    const full = await db.query<Record<string, unknown>>(
      `SELECT m.id, m.channel, m.body, m.reply_to, m.sent_at, ${userCols('u', 'u_')}
       FROM chat_message m JOIN app_user u ON u.id = m.from_user WHERE m.id = $1`, [r.rows[0]!.id]);
    return toMessage(full.rows[0]!);
  }

  async function friends(userId: Id): Promise<Friend[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT f.status, f.requested_by, ${userCols('u', 'u_')}
       FROM friendship f JOIN app_user u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
       WHERE f.user_a = $1 OR f.user_b = $1 ORDER BY u.display_name`, [userId]);
    return r.rows.map((row) => {
      const user = publicUserFrom(row, 'u_');
      const accepted = row.status === 'accepted';
      return {
        user, state: accepted ? 'friends' : row.requested_by === userId ? 'outgoing' : 'incoming',
        online: accepted && deps.isOnline(user.id), playingTableId: accepted ? deps.playingTable(user.id) : null,
      } satisfies Friend;
    });
  }

  async function requestFriend(userId: Id, targetId: Id): Promise<void> {
    if (userId === targetId) throw invalid('That is you.');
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
    const [a, b] = pair(userId, otherId);
    const r = await db.query(`UPDATE friendship SET status = 'accepted' WHERE user_a = $1 AND user_b = $2 AND requested_by = $3 AND status = 'pending'`, [a, b, otherId]);
    if (r.rowCount === 0) throw notFound('Friend request');
  }

  async function removeFriend(userId: Id, otherId: Id): Promise<void> {
    const [a, b] = pair(userId, otherId);
    await db.query('DELETE FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b]);
  }

  return { assertChannel, history, post, friends, requestFriend, acceptFriend, removeFriend, areFriends };
}
