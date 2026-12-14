import type { Id, Profile } from '@poker/protocol';
import type { Db } from '../db';
import { notFound } from '../errors';
import type { Stories } from './stories';
import { isUuid, publicUserFrom, userCols } from './util';

export type Profiles = ReturnType<typeof createProfiles>;

/**
 * Another player's profile. It shows who they are to the viewer and how much they play, and never a money
 * figure: no balance, no results, no stakes.
 */
export function createProfiles(deps: { db: Db; stories: Pick<Stories, 'pinned'>; isOnline: (userId: Id) => boolean }) {
  const { db } = deps;

  async function get(viewerId: Id, userId: Id): Promise<Profile> {
    if (!isUuid(userId)) throw notFound('Person');
    const r = await db.query<Record<string, unknown>>(
      `SELECT ${userCols('u', 'u_')}, f.status AS f_status, f.requested_by AS f_requested_by,
              EXISTS (SELECT 1 FROM user_block b WHERE b.blocker_id = u.id AND b.blocked_id = $1) AS blocked_me,
              EXISTS (SELECT 1 FROM user_block b WHERE b.blocker_id = $1 AND b.blocked_id = u.id) AS blocked_by_me,
              EXISTS (SELECT 1 FROM close_friend c WHERE c.owner_id = $1 AND c.friend_id = u.id) AS close_friend,
              (SELECT count(*)::int FROM hand_player hp WHERE hp.user_id = u.id) AS hands,
              (SELECT count(*)::int FROM friendship a JOIN friendship b
                 ON (CASE WHEN a.user_a = $1 THEN a.user_b ELSE a.user_a END) = (CASE WHEN b.user_a = u.id THEN b.user_b ELSE b.user_a END)
               WHERE a.status = 'accepted' AND b.status = 'accepted' AND (a.user_a = $1 OR a.user_b = $1) AND (b.user_a = u.id OR b.user_b = u.id)) AS mutual
       FROM app_user u LEFT JOIN friendship f ON f.user_a = LEAST($1::uuid, u.id) AND f.user_b = GREATEST($1::uuid, u.id)
       WHERE u.id = $2 AND u.status = 'active'`, [viewerId, userId]);
    const row = r.rows[0];
    // Someone who has blocked the viewer looks as if they were not there.
    if (!row || row.blocked_me === true) throw notFound('Person');
    const user = publicUserFrom(row, 'u_');
    const me = viewerId === userId;
    const blocked = row.blocked_by_me === true;
    const relation: Profile['relation'] = me ? 'me' : blocked ? 'blocked'
      : row.f_status === 'accepted' ? 'friends' : row.f_status === 'pending' ? (row.f_requested_by === viewerId ? 'outgoing' : 'incoming') : 'none';
    const groups = me || blocked ? { rows: [] } : await db.query<{ id: string; name: string }>(
      `SELECT g.id, g.name FROM poker_group g JOIN group_member a ON a.group_id = g.id AND a.user_id = $1
       JOIN group_member b ON b.group_id = g.id AND b.user_id = $2 WHERE g.closed_at IS NULL ORDER BY g.is_default DESC, g.name`, [viewerId, userId]);
    return {
      user, relation, online: (me || relation === 'friends') && deps.isOnline(userId), closeFriend: row.close_friend === true,
      handsPlayed: Number(row.hands ?? 0), groupsInCommon: groups.rows.map((g) => ({ id: g.id, name: g.name })),
      mutualFriends: me || blocked ? 0 : Number(row.mutual ?? 0),
      // Pinned stories go through the same audience rule as every other story.
      pinned: blocked ? [] : await deps.stories.pinned(viewerId, userId),
    };
  }

  return { get };
}
