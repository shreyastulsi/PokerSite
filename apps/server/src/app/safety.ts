import type { Id, PublicUser, SocialState, StoryKind } from '@poker/protocol';
import type { ServerConfig } from '../config';
import type { Db } from '../db';
import { AppError, forbidden, invalid, notFound } from '../errors';
import { isUuid, millis, publicUserFrom, userCols } from './util';

export type Safety = ReturnType<typeof createSafety>;

/**
 * Words that stop a caption, text post or poll option from being posted. Deliberately short: it catches the
 * plainest abuse before it is published, and reports and review handle the rest.
 */
const BLOCKED_WORDS = ['nigger', 'nigga', 'faggot', 'kike', 'spic', 'chink', 'tranny', 'retard', 'cunt', 'whore', 'slut', 'rape', 'rapist', 'kys'];
const BLOCKED_PHRASES = ['kill yourself', 'kill urself'];
/** Letters people swap in to get past a word list. */
const LOOKALIKE: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };
/** Anything that reads as a web address: a scheme, "www.", or a name ending in a common domain. */
const LINK = /(https?:\/\/|www\.|\b[a-z0-9-]{2,}(\.|\s?\(dot\)\s?|\s?\[dot\]\s?)(com|net|org|io|gg|app|co|me|ly|tv|xyz|info|biz|us|uk|ru|cn|club|site|online|bet|casino|poker)\b)/i;

/** Null when the text may be posted, otherwise the reason to show the writer. */
export function textProblem(text: string): string | null {
  if (LINK.test(text)) return 'Web links cannot be posted.';
  const plain = text.toLowerCase().replace(/[013457@$!]/g, (c) => LOOKALIKE[c] ?? c);
  const words = plain.split(/[^a-z]+/).filter(Boolean);
  // Also with the plural taken off, and with the letters of a spaced-out word run together.
  const joined = ` ${words.join(' ')} `;
  const hit = words.some((w) => BLOCKED_WORDS.includes(w) || BLOCKED_WORDS.includes(w.replace(/(es|s)$/, '')))
    || BLOCKED_PHRASES.some((p) => joined.includes(` ${p} `))
    || BLOCKED_WORDS.includes(words.filter((w) => w.length === 1).join(''));
  return hit ? 'That wording is not allowed here.' : null;
}

/** Blocks, the text filter, the community rules and who may post. */
export function createSafety(deps: { db: Db; config: ServerConfig; now: () => number }) {
  const { db, config } = deps;

  /** Throws unless the text passes the filter. */
  function checkText(text: string): void {
    const problem = textProblem(text);
    if (problem) throw invalid(problem);
  }

  /** True when either of the two has blocked the other. */
  async function blockedEither(a: Id, b: Id): Promise<boolean> {
    const r = await db.query('SELECT 1 FROM user_block WHERE (blocker_id = $1 AND blocked_id = $2) OR (blocker_id = $2 AND blocked_id = $1) LIMIT 1', [a, b]);
    return r.rowCount > 0;
  }

  /**
   * Block someone. The two stop being friends (which closes their conversation: messages are for friends only),
   * come off each other's close-friends lists, and from here on neither sees the other's stories, reactions or
   * search results. It cannot hide a person at a table.
   */
  async function block(userId: Id, targetId: Id): Promise<void> {
    if (!isUuid(targetId)) throw notFound('Person');
    if (userId === targetId) throw invalid('That is you.');
    const exists = await db.query('SELECT 1 FROM app_user WHERE id = $1', [targetId]);
    if (exists.rowCount === 0) throw notFound('Person');
    await db.tx(async (tx) => {
      await tx.query('INSERT INTO user_block (blocker_id, blocked_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [userId, targetId]);
      await tx.query('DELETE FROM friendship WHERE user_a = LEAST($1::uuid, $2::uuid) AND user_b = GREATEST($1::uuid, $2::uuid)', [userId, targetId]);
      await tx.query('DELETE FROM close_friend WHERE (owner_id = $1 AND friend_id = $2) OR (owner_id = $2 AND friend_id = $1)', [userId, targetId]);
      // What each did on the other's stories goes too, so no reaction or "seen by" outlives the block.
      for (const table of ['story_reaction', 'story_view', 'poll_vote']) {
        const who = table === 'story_reaction' ? 'user_id' : table === 'story_view' ? 'viewer_id' : 'voter_id';
        await tx.query(
          `DELETE FROM ${table} x USING story s WHERE s.id = x.story_id
             AND ((x.${who} = $1 AND s.user_id = $2) OR (x.${who} = $2 AND s.user_id = $1))`, [userId, targetId]);
      }
    });
  }

  async function unblock(userId: Id, targetId: Id): Promise<void> {
    if (!isUuid(targetId)) throw notFound('Person');
    await db.query('DELETE FROM user_block WHERE blocker_id = $1 AND blocked_id = $2', [userId, targetId]);
  }

  /** The people this player has blocked, so they can be unblocked. */
  async function blocks(userId: Id): Promise<PublicUser[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT ${userCols('u', 'u_')} FROM user_block b JOIN app_user u ON u.id = b.blocked_id WHERE b.blocker_id = $1 ORDER BY b.created_at DESC`, [userId]);
    return r.rows.map((row) => publicUserFrom(row, 'u_'));
  }

  interface PosterRow { status: string; social_status: 'ok' | 'muted'; social_rules_at: Date | null; identity_status: string }
  async function poster(userId: Id): Promise<PosterRow> {
    const r = await db.query<PosterRow>('SELECT status, social_status, social_rules_at, identity_status FROM app_user WHERE id = $1', [userId]);
    if (!r.rows[0]) throw notFound('Account');
    return r.rows[0];
  }
  /** With real money on, writing to other people (text posts and polls) is for verified accounts. */
  const mayPostText = (row: PosterRow): boolean => !config.realMoney || row.identity_status === 'verified';

  async function state(userId: Id): Promise<SocialState> {
    const row = await poster(userId);
    return { rulesAcceptedAt: millis(row.social_rules_at), status: row.social_status, canPostText: mayPostText(row) };
  }

  /** Accepting the community rules. Asked once; accepting again keeps the first time. */
  async function acceptRules(userId: Id): Promise<SocialState> {
    await db.query('UPDATE app_user SET social_rules_at = COALESCE(social_rules_at, $2) WHERE id = $1', [userId, new Date(deps.now())]);
    return state(userId);
  }

  /**
   * Throws unless this account may post a story of this kind now. `rules: false` is for the older
   * "send a hand" route, which today's app uses without a rules screen; everything else still applies to it.
   */
  async function assertMayPost(userId: Id, kind: StoryKind, options: { rules: boolean }): Promise<void> {
    const row = await poster(userId);
    if (row.status !== 'active') throw new AppError('suspended', 'Your account is suspended.');
    if (row.social_status !== 'ok') throw forbidden('Posting is switched off for your account.');
    if (options.rules && !row.social_rules_at) throw forbidden('Accept the community rules before your first post.');
    if ((kind === 'text' || kind === 'poll') && !mayPostText(row)) throw new AppError('identityRequired', 'Verify your identity to post text and polls.');
  }

  /** Stop an account from posting, or let it post again. Never touches play or money. The caller writes the audit line. */
  async function setSocialStatus(userId: Id, status: 'ok' | 'muted'): Promise<void> {
    if (status !== 'ok' && status !== 'muted') throw invalid('Unknown status.');
    if (!isUuid(userId)) throw notFound('Account');
    const r = await db.query('UPDATE app_user SET social_status = $2 WHERE id = $1', [userId, status]);
    if (r.rowCount === 0) throw notFound('Account');
  }

  return { checkText, blockedEither, block, unblock, blocks, state, acceptRules, assertMayPost, setSocialStatus };
}
