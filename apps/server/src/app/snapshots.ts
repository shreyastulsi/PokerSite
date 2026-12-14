import type { HandAmounts, Id, PublicUser, SharedHand } from '@poker/protocol';
import type { Db } from '../db';
import { invalid } from '../errors';
import type { History } from './history';
import { buildSnapshot, presentSnapshot, type StoredHand } from './snapshot';
import { newToken, publicUserFrom, userCols } from './util';

export type Snapshots = ReturnType<typeof createSnapshots>;

/** One hand_snapshot row. `payload`, `payload_exact` and `seats` are never sent as they are: see read(). */
export interface SnapshotRow {
  id: string; token: string; hand_id: string; owner_id: string; group_id: string; table_id: string; played_at: Date;
  amounts: HandAmounts; hide_names: boolean; payload: StoredHand; payload_exact: StoredHand | null;
  seats: { seat: number; userId: Id }[]; standalone: boolean; revoked_at: Date | null;
}

export interface SnapshotOptions { amounts: HandAmounts; hideNames: boolean }

/** The poster's choices, checked. Hiding names means big blinds: exact amounts are only ever shown beside real names. */
export function snapshotOptions(input: { amounts?: unknown; hideNames?: unknown }): SnapshotOptions {
  if (input.amounts !== undefined && input.amounts !== 'exact' && input.amounts !== 'bb') throw invalid('Choose how amounts are shown.');
  if (input.hideNames !== undefined && typeof input.hideNames !== 'boolean') throw invalid('Choose whether names are shown.');
  const hideNames = input.hideNames === true;
  return { amounts: hideNames ? 'bb' : input.amounts === 'exact' ? 'exact' : 'bb', hideNames };
}

/**
 * Frozen copies of posted and shared hands.
 *
 * Writing a copy is the only step here that opens the hand record, and only for a player of that hand
 * (history.source checks). Reading never does: read() works from the hand_snapshot row alone.
 */
export function createSnapshots(deps: { db: Db; history: Pick<History, 'source'>; now: () => number; log: (message: string, error?: unknown) => void }) {
  const { db } = deps;

  /**
   * The copy of a hand for one of its players, made on first use. `standalone` marks a token that is handed out
   * by itself (a message or a link) and so must keep opening when no story uses it.
   */
  async function create(userId: Id, handId: Id, options: SnapshotOptions, standalone: boolean): Promise<{ id: Id; token: string }> {
    const source = await deps.history.source(userId, handId);
    const find = () => db.query<{ id: string; token: string; standalone: boolean }>(
      'SELECT id, token, standalone FROM hand_snapshot WHERE hand_id = $1 AND owner_id = $2 AND amounts = $3 AND hide_names = $4 AND revoked_at IS NULL',
      [source.handId, userId, options.amounts, options.hideNames]);
    let row = (await find()).rows[0];
    if (!row) {
      const built = buildSnapshot(source, userId);
      await db.query(
        `INSERT INTO hand_snapshot (token, hand_id, owner_id, group_id, table_id, played_at, amounts, hide_names, payload, payload_exact, seats, standalone, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13) ON CONFLICT DO NOTHING`,
        [newToken(12), source.handId, userId, source.groupId, source.tableId, new Date(source.playedAt), options.amounts, options.hideNames,
          JSON.stringify(built.bb), options.amounts === 'exact' ? JSON.stringify(built.exact) : null, JSON.stringify(built.seats), standalone, new Date(deps.now())]);
      row = (await find()).rows[0]!;
    }
    if (standalone && !row.standalone) await db.query('UPDATE hand_snapshot SET standalone = true WHERE id = $1', [row.id]);
    return { id: row.id, token: row.token };
  }

  async function byToken(token: string): Promise<SnapshotRow | null> {
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(token)) return null;
    const r = await db.query<SnapshotRow>('SELECT * FROM hand_snapshot WHERE token = $1 AND revoked_at IS NULL', [token]);
    return r.rows[0] ?? null;
  }
  async function byId(id: Id): Promise<SnapshotRow | null> {
    const r = await db.query<SnapshotRow>('SELECT * FROM hand_snapshot WHERE id = $1 AND revoked_at IS NULL', [id]);
    return r.rows[0] ?? null;
  }

  /**
   * What one reader gets of a copy.
   *
   * Names are not part of the copy. They are looked up here, each time, so a rename, a block or a closed
   * account takes effect at once. A reader sees the other players by name only if the poster did not hide
   * names and the reader played in the hand or belongs to the group it was played in. Everyone else, and
   * every reader who is not signed in, gets "Player N" with no account id, and amounts in big blinds.
   * `posterNamed` is the caller's finding that this reader may know whose hand it is (they can see the story,
   * or were sent the hand).
   */
  async function read(row: SnapshotRow, viewerId: Id | null, posterNamed: boolean): Promise<SharedHand> {
    const seatUsers = row.seats;
    const inside = viewerId !== null && (await isInside(row, viewerId));
    const named = inside && !row.hide_names;
    const stored = named && row.amounts === 'exact' && row.payload_exact ? row.payload_exact : row.payload;
    const names = new Map<number, PublicUser>();
    if (viewerId !== null && (named || posterNamed)) {
      // Active accounts only, and nobody the reader has blocked or been blocked by.
      const r = await db.query<Record<string, unknown>>(
        `SELECT ${userCols('u', 'u_')} FROM app_user u WHERE u.id = ANY($2::uuid[]) AND u.status = 'active'
           AND NOT EXISTS (SELECT 1 FROM user_block b WHERE (b.blocker_id = $1 AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = $1))`,
        [viewerId, seatUsers.map((s) => s.userId)]);
      const users = new Map(r.rows.map((u) => [u.u_id as string, publicUserFrom(u, 'u_')]));
      for (const s of seatUsers) {
        const isPoster = s.userId === row.owner_id;
        const user = users.get(s.userId);
        if (user && (isPoster ? posterNamed || named : named)) names.set(s.seat, user);
      }
    }
    return presentSnapshot(stored, names, !named);
  }

  /** Did this reader play in the hand, or do they belong (now) to the group it was played in? */
  async function isInside(row: SnapshotRow, viewerId: Id): Promise<boolean> {
    if (row.seats.some((s) => s.userId === viewerId)) return true;
    const r = await db.query(
      'SELECT 1 FROM group_member m JOIN poker_group g ON g.id = m.group_id AND g.closed_at IS NULL WHERE m.group_id = $1 AND m.user_id = $2', [row.group_id, viewerId]);
    return r.rowCount > 0;
  }

  /**
   * Hands shared before copies existed pointed at the hand record through hand_share. Each gets a copy under
   * its old token, once, when the server starts, so old messages and stories keep opening and no reader
   * route has to open a hand record. They are stored in big blinds, the default a poster gets today.
   */
  async function backfill(): Promise<number> {
    const old = await db.query<{ token: string; hand_id: string; shared_by: string; created_at: Date }>(
      'SELECT hs.token, hs.hand_id, hs.shared_by, hs.created_at FROM hand_share hs WHERE NOT EXISTS (SELECT 1 FROM hand_snapshot s WHERE s.token = hs.token)');
    let made = 0;
    for (const share of old.rows) {
      try {
        const source = await deps.history.source(share.shared_by, share.hand_id);
        const built = buildSnapshot(source, share.shared_by);
        const r = await db.query(
          `INSERT INTO hand_snapshot (token, hand_id, owner_id, group_id, table_id, played_at, amounts, hide_names, payload, payload_exact, seats, standalone, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, 'bb', false, $7::jsonb, NULL, $8::jsonb, true, $9) ON CONFLICT DO NOTHING`,
          [share.token, source.handId, share.shared_by, source.groupId, source.tableId, new Date(source.playedAt), JSON.stringify(built.bb), JSON.stringify(built.seats), share.created_at]);
        made += r.rowCount;
      } catch (error) { deps.log(`copying shared hand ${share.hand_id} failed`, error); }
    }
    await db.query('UPDATE story s SET snapshot_id = h.id FROM hand_snapshot h WHERE s.snapshot_id IS NULL AND s.share_token IS NOT NULL AND h.token = s.share_token');
    return made;
  }

  return { create, byToken, byId, read, isInside, backfill };
}
