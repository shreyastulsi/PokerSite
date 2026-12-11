import type { CreateGroupRequest, GroupDetail, GroupMember, GroupRole, GroupSummary, Id, TableSummary } from '@poker/protocol';
import type { Db } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import { millis, newInviteCode, publicUserFrom, userCols } from './util';

export interface Presence {
  isOnline(userId: Id): boolean;
  /** Live table summaries for a group, from the table manager. */
  tablesInGroup(groupId: Id): TableSummary[];
}

interface GroupRow {
  id: string; name: string; description: string; rules: string; privacy: 'public' | 'private'; invite_code: string;
  is_default: boolean; hands_played: number; created_at: Date; member_count: number; my_role: GroupRole | null;
  closed_at: Date | null; closed_reason: string | null;
}

export type Groups = ReturnType<typeof createGroups>;

export interface AdminGroup {
  id: Id; name: string; privacy: 'public' | 'private'; isDefault: boolean; memberCount: number; handsPlayed: number;
  liveTables: number; closedAt: number | null; closedReason: string | null;
}

const CLOSED = 'This group has been closed.';

export function createGroups(deps: { db: Db; presence: Presence; defaultGroupName: string }) {
  const { db, presence } = deps;

  const SELECT = `
    SELECT g.*, (SELECT count(*)::int FROM group_member m WHERE m.group_id = g.id) AS member_count,
           (SELECT role FROM group_member m WHERE m.group_id = g.id AND m.user_id = $1) AS my_role
    FROM poker_group g`;

  function summary(row: GroupRow): GroupSummary {
    return {
      id: row.id, name: row.name, description: row.description, privacy: row.privacy, memberCount: row.member_count,
      liveTables: presence.tablesInGroup(row.id).length, myRole: row.my_role, isDefault: row.is_default, handsPlayed: Number(row.hands_played),
    };
  }

  async function ensureDefaultGroup(): Promise<Id> {
    const existing = await db.query<{ id: string }>('SELECT id FROM poker_group WHERE is_default LIMIT 1');
    if (existing.rows[0]) return existing.rows[0].id;
    const r = await db.query<{ id: string }>(
      `INSERT INTO poker_group (name, description, rules, privacy, invite_code, is_default)
       VALUES ($1, $2, $3, 'public', $4, true) RETURNING id`,
      [deps.defaultGroupName, 'The open room. Everyone starts here: sit at any table or start your own.',
        'Be decent to each other. One player to a hand. No sharing cards.', newInviteCode()],
    );
    return r.rows[0]!.id;
  }

  async function list(userId: Id): Promise<{ mine: GroupSummary[]; discover: GroupSummary[] }> {
    const mine = await db.query<GroupRow>(`${SELECT} JOIN group_member me ON me.group_id = g.id AND me.user_id = $1 WHERE g.closed_at IS NULL ORDER BY g.is_default DESC, g.name`, [userId]);
    const discover = await db.query<GroupRow>(
      `${SELECT} WHERE g.privacy = 'public' AND g.closed_at IS NULL AND NOT EXISTS (SELECT 1 FROM group_member me WHERE me.group_id = g.id AND me.user_id = $1)
       ORDER BY member_count DESC LIMIT 30`, [userId]);
    return { mine: mine.rows.map(summary), discover: discover.rows.map(summary) };
  }

  async function row(userId: Id | null, groupId: Id): Promise<GroupRow> {
    const r = await db.query<GroupRow>(`${SELECT} WHERE g.id = $2`, [userId, groupId]);
    if (!r.rows[0]) throw notFound('Group');
    if (r.rows[0].closed_at) throw forbidden(CLOSED);
    return r.rows[0];
  }

  async function roleOf(userId: Id, groupId: Id): Promise<GroupRole | null> {
    const r = await db.query<{ role: GroupRole }>('SELECT role FROM group_member WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
    return r.rows[0]?.role ?? null;
  }

  async function assertMember(userId: Id, groupId: Id): Promise<GroupRole> {
    const r = await db.query<{ role: GroupRole; closed_at: Date | null }>(
      'SELECT m.role, g.closed_at FROM group_member m JOIN poker_group g ON g.id = m.group_id WHERE m.group_id = $1 AND m.user_id = $2', [groupId, userId]);
    if (!r.rows[0]) throw forbidden('Join this group first.');
    if (r.rows[0].closed_at) throw forbidden(CLOSED);
    return r.rows[0].role;
  }

  async function detail(userId: Id, groupId: Id): Promise<GroupDetail> {
    const g = await row(userId, groupId);
    const isMember = g.my_role !== null;
    let members: GroupMember[] = [];
    if (isMember) {
      const m = await db.query<Record<string, unknown>>(
        `SELECT m.role, m.joined_at, ${userCols('u', 'u_')} FROM group_member m JOIN app_user u ON u.id = m.user_id
         WHERE m.group_id = $1 ORDER BY CASE m.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, m.joined_at LIMIT 100`, [groupId]);
      members = m.rows.map((r) => {
        const user = publicUserFrom(r, 'u_');
        return { user, role: r.role as GroupRole, joinedAt: millis(r.joined_at as Date) ?? 0, online: presence.isOnline(user.id) };
      });
    }
    return {
      ...summary(g), rules: g.rules, inviteCode: isMember ? g.invite_code : null, createdAt: g.created_at.getTime(),
      members, tables: isMember ? presence.tablesInGroup(groupId) : [],
    };
  }

  async function create(userId: Id, request: CreateGroupRequest): Promise<GroupDetail> {
    const name = (request.name ?? '').trim();
    if (name.length < 3 || name.length > 40) throw invalid('Group name: 3 to 40 characters.');
    if ((request.description ?? '').length > 200 || (request.rules ?? '').length > 1000) throw invalid('Description or rules are too long.');
    if (request.privacy !== 'public' && request.privacy !== 'private') throw invalid('Choose who can join.');
    const owned = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM group_member WHERE user_id = $1 AND role = 'owner'`, [userId]);
    if ((owned.rows[0]?.n ?? 0) >= 20) throw new AppError('limitExceeded', 'You own the maximum number of groups.');
    const id = await db.tx(async (tx) => {
      const g = await tx.query<{ id: string }>(
        `INSERT INTO poker_group (name, description, rules, privacy, invite_code, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [name, request.description ?? '', request.rules ?? '', request.privacy, newInviteCode(), userId]);
      await tx.query(`INSERT INTO group_member (group_id, user_id, role) VALUES ($1, $2, 'owner')`, [g.rows[0]!.id, userId]);
      return g.rows[0]!.id;
    });
    return detail(userId, id);
  }

  async function byInvite(userId: Id | null, code: string): Promise<GroupSummary> {
    const r = await db.query<{ id: string }>('SELECT id FROM poker_group WHERE invite_code = $1', [code.trim().toUpperCase()]);
    if (!r.rows[0]) throw notFound('Invitation');
    return summary(await row(userId, r.rows[0].id));
  }

  async function join(userId: Id, groupId: Id, inviteCode?: string): Promise<GroupDetail> {
    const g = await row(userId, groupId);
    if (!g.my_role) {
      if (g.privacy === 'private' && (inviteCode ?? '').trim().toUpperCase() !== g.invite_code) throw forbidden('This group needs a valid invite code.');
      await db.query(`INSERT INTO group_member (group_id, user_id, role) VALUES ($1, $2, 'member') ON CONFLICT DO NOTHING`, [groupId, userId]);
    }
    return detail(userId, groupId);
  }

  async function leave(userId: Id, groupId: Id): Promise<void> {
    const g = await row(userId, groupId);
    if (g.is_default) throw forbidden('Everyone stays in the main room.');
    if (g.my_role === 'owner') throw forbidden('The owner cannot leave their own group.');
    await db.query('DELETE FROM group_member WHERE group_id = $1 AND user_id = $2', [groupId, userId]);
  }

  async function setRole(actorId: Id, groupId: Id, targetId: Id, role: 'admin' | 'member'): Promise<void> {
    if ((await roleOf(actorId, groupId)) !== 'owner') throw forbidden('Only the owner can change roles.');
    if (role !== 'admin' && role !== 'member') throw invalid('Unknown role.');
    const r = await db.query(`UPDATE group_member SET role = $3 WHERE group_id = $1 AND user_id = $2 AND role <> 'owner'`, [groupId, targetId, role]);
    if (r.rowCount === 0) throw notFound('Member');
  }

  async function removeMember(actorId: Id, groupId: Id, targetId: Id): Promise<void> {
    const actor = await roleOf(actorId, groupId);
    const target = await roleOf(targetId, groupId);
    if (!target) throw notFound('Member');
    const allowed = (actor === 'owner' && target !== 'owner') || (actor === 'admin' && target === 'member');
    if (!allowed) throw forbidden('You cannot remove this member.');
    await db.query('DELETE FROM group_member WHERE group_id = $1 AND user_id = $2', [groupId, targetId]);
  }

  async function name(groupId: Id): Promise<string> {
    const r = await db.query<{ name: string }>('SELECT name FROM poker_group WHERE id = $1', [groupId]);
    return r.rows[0]?.name ?? 'Group';
  }

  async function addHands(groupId: Id, n: number): Promise<void> {
    await db.query('UPDATE poker_group SET hands_played = hands_played + $2 WHERE id = $1', [groupId, n]);
  }

  /** Every group, open or closed, for the admin console. */
  async function adminList(): Promise<AdminGroup[]> {
    const r = await db.query<GroupRow>(`${SELECT} ORDER BY g.is_default DESC, g.closed_at IS NOT NULL, member_count DESC, g.name LIMIT 500`, [null]);
    return r.rows.map((g) => ({
      id: g.id, name: g.name, privacy: g.privacy, isDefault: g.is_default, memberCount: g.member_count, handsPlayed: Number(g.hands_played),
      liveTables: presence.tablesInGroup(g.id).length, closedAt: g.closed_at ? g.closed_at.getTime() : null, closedReason: g.closed_reason,
    }));
  }

  /** Close a group. The caller closes its live tables. The main room cannot be closed. */
  async function adminClose(groupId: Id, reason: string): Promise<void> {
    if (!reason.trim()) throw invalid('Give a reason.');
    const r = await db.query<{ is_default: boolean }>('SELECT is_default FROM poker_group WHERE id = $1', [groupId]);
    if (!r.rows[0]) throw notFound('Group');
    if (r.rows[0].is_default) throw forbidden('The main room cannot be closed.');
    await db.query('UPDATE poker_group SET closed_at = now(), closed_reason = $2 WHERE id = $1 AND closed_at IS NULL', [groupId, reason.trim().slice(0, 300)]);
  }

  async function adminReopen(groupId: Id): Promise<void> {
    const r = await db.query('UPDATE poker_group SET closed_at = NULL, closed_reason = NULL WHERE id = $1', [groupId]);
    if (r.rowCount === 0) throw notFound('Group');
  }

  return {
    ensureDefaultGroup, list, detail, create, byInvite, join, leave, setRole, removeMember, roleOf, assertMember, name, addHands,
    adminList, adminClose, adminReopen,
  };
}
