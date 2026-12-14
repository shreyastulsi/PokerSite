import type { AdminReportAction, AdminReportRow, Id, ReportRequest, ReportTarget } from '@poker/protocol';
import { REPORTS_TO_HIDE, REPORT_REASONS } from '@poker/protocol';
import type { Db } from '../db';
import { AppError, invalid, notFound } from '../errors';
import type { Safety } from './safety';
import type { Social } from './social';
import type { Stories } from './stories';
import { RateLimiter, isUuid, publicUserFrom, userCols } from './util';

export type Reports = ReturnType<typeof createReports>;

/**
 * Reports of stories, messages and people, and what an administrator does about them.
 *
 * A report copies the words that were reported, so a decision can be made after the thing is gone.
 * It never copies cards. A story reported by REPORTS_TO_HIDE different people is hidden until someone looks.
 */
export function createReports(deps: {
  db: Db; stories: Stories; social: Social; safety: Safety; now: () => number;
  /** The existing audit log. */
  audit: (actor: string, action: string, target: string, detail: string) => Promise<void>;
}) {
  const { db, stories, social, safety } = deps;
  const limiter = new RateLimiter(10, 3_600_000);

  /** Who and what a report is about. Throws "not found" for anything the reporter could not have seen. */
  async function target(reporterId: Id, kind: ReportTarget, id: Id): Promise<{ subjectId: Id; content: string }> {
    if (!isUuid(id)) throw notFound('That');
    if (kind === 'story') {
      const story = await stories.forReport(reporterId, id);
      return { subjectId: story.ownerId, content: story.content };
    }
    if (kind === 'message') {
      const message = await social.message(id);
      if (!message || !(await social.canReport(reporterId, message.channel))) throw notFound('Message');
      return { subjectId: message.fromUser, content: message.text.slice(0, 500) };
    }
    if (kind === 'user') {
      const u = await db.query<{ username: string; display_name: string }>('SELECT username, display_name FROM app_user WHERE id = $1', [id]);
      if (!u.rows[0]) throw notFound('Person');
      return { subjectId: id, content: `${u.rows[0].display_name} (@${u.rows[0].username})` };
    }
    throw invalid('Unknown kind of report.');
  }

  /** Report a story, a message or a person. Reporting the same thing twice counts once. */
  async function report(reporterId: Id, request: ReportRequest): Promise<{ ok: true }> {
    if (!(REPORT_REASONS as readonly string[]).includes(request.reason)) throw invalid('Choose a reason.');
    const note = typeof request.note === 'string' ? request.note.trim().slice(0, 300) : '';
    const { subjectId, content } = await target(reporterId, request.kind, request.id);
    if (subjectId === reporterId) throw invalid('That is your own.');
    if (!limiter.allow(reporterId, deps.now())) throw new AppError('rateLimited', 'You have sent a lot of reports. Try again later.');
    await db.query(
      `INSERT INTO report (reporter_id, target_kind, target_id, subject_user_id, reason, note, content, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (reporter_id, target_kind, target_id) DO NOTHING`,
      [reporterId, request.kind, request.id, subjectId, request.reason, note, content, new Date(deps.now())]);
    if (request.kind === 'story') {
      const n = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM report WHERE target_kind = 'story' AND target_id = $1 AND status = 'open'`, [request.id]);
      if ((n.rows[0]?.n ?? 0) >= REPORTS_TO_HIDE && (await stories.hide(request.id))) {
        await deps.audit('system', 'story.hide', `story:${request.id}`, `hidden after ${n.rows[0]!.n} reports, waiting for review`);
      }
    }
    return { ok: true };
  }

  /** The open reports, one row per thing reported, oldest first. */
  async function adminList(): Promise<AdminReportRow[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT q.*, ${userCols('u', 'u_')}, u.social_status,
              EXISTS (SELECT 1 FROM story s WHERE q.target_kind = 'story' AND s.id = q.target_id AND s.status = 'hidden') AS hidden
       FROM (SELECT target_kind, target_id, (array_agg(id ORDER BY created_at, id))[1] AS id, (array_agg(content ORDER BY created_at, id))[1] AS content,
                    (array_agg(subject_user_id ORDER BY created_at, id))[1] AS subject_user_id, array_agg(DISTINCT reason) AS reasons,
                    array_agg(note ORDER BY created_at) FILTER (WHERE note <> '') AS notes, count(*)::int AS reporters, min(created_at) AS first_at
             FROM report WHERE status = 'open' GROUP BY target_kind, target_id) q
       LEFT JOIN app_user u ON u.id = q.subject_user_id ORDER BY q.first_at LIMIT 200`);
    return r.rows.map((row) => ({
      id: row.id as string, kind: row.target_kind as ReportTarget, targetId: row.target_id as string,
      subject: row.u_id ? publicUserFrom(row, 'u_') : null, subjectSocialStatus: row.social_status === 'muted' ? 'muted' : 'ok',
      content: row.content as string, reasons: (row.reasons as string[] | null) ?? [], notes: (row.notes as string[] | null) ?? [],
      reporters: row.reporters as number, firstAt: (row.first_at as Date).getTime(), hidden: row.hidden === true,
    }));
  }

  /**
   * Decide every open report about one thing. `dismiss` leaves it up (and shows a hidden story again), `remove`
   * takes the story or message down, `mute` takes it down and stops its author from posting. Each decision is
   * written to the audit log.
   */
  async function adminDecide(reportId: Id, action: AdminReportAction, actor: string, reason = ''): Promise<void> {
    if (action !== 'dismiss' && action !== 'remove' && action !== 'mute') throw invalid('Choose dismiss, remove or mute.');
    if (!isUuid(reportId)) throw notFound('Report');
    const r = await db.query<{ target_kind: ReportTarget; target_id: string; subject_user_id: string | null; status: string }>(
      'SELECT target_kind, target_id, subject_user_id, status FROM report WHERE id = $1', [reportId]);
    const row = r.rows[0];
    if (!row) throw notFound('Report');
    if (row.status !== 'open') throw new AppError('conflict', 'This report has already been decided.');
    if (action === 'remove' && row.target_kind === 'user') throw invalid('There is nothing to remove for a person. Dismiss, mute, or suspend the account under Users.');

    const why = reason.trim().slice(0, 300) || `${action} after a report`;
    if (action === 'dismiss') {
      if (row.target_kind === 'story') await stories.unhide(row.target_id);
    } else {
      if (row.target_kind === 'story') await stories.takeDown(row.target_id, why);
      if (row.target_kind === 'message') await social.removeMessage(row.target_id);
      if (action === 'mute' && row.subject_user_id) await safety.setSocialStatus(row.subject_user_id, 'muted');
    }
    await db.query(
      `UPDATE report SET status = $3, action = $4, decided_by = $5, decided_at = $6 WHERE target_kind = $1 AND target_id = $2 AND status = 'open'`,
      [row.target_kind, row.target_id, action === 'dismiss' ? 'dismissed' : 'actioned', action, actor, new Date(deps.now())]);
    await deps.audit(actor, `report.${action}`, `${row.target_kind}:${row.target_id}`, `${why} (report ${reportId}${row.subject_user_id ? `, about user ${row.subject_user_id}` : ''})`);
  }

  return { report, adminList, adminDecide };
}
