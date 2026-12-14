import type { ChatMessage, Id, ShareHandRequest, ShareHandResult, StoryFeed, StoryItem } from '@poker/protocol';
import { MAX_SHARE_FRIENDS, MAX_STORY_CAPTION, STORY_HOURS, dmChannel, handShareText } from '@poker/protocol';
import type { Db } from '../db';
import { AppError, invalid, notFound } from '../errors';
import type { History } from './history';
import type { Social } from './social';
import { RateLimiter, publicUserFrom, userCols } from './util';

export type Stories = ReturnType<typeof createStories>;

/** The most stories one player can have up at once. */
const MAX_ACTIVE_STORIES = 20;

/**
 * Showing a finished hand to friends: sent straight to a few of them as a message, posted to the
 * player's story for a day, or both.
 *
 * Everything here goes through the hand's share (history.share), which only the players of a hand
 * can make and which shows the sharer's own cards plus cards shown at the table. Nothing in this
 * module reads or returns hole cards itself.
 */
export function createStories(deps: {
  db: Db; history: History; social: Social; now: () => number;
  /** Hand a chat message to whoever is connected and should see it. */
  deliver: (message: ChatMessage) => void;
}) {
  const { db } = deps;
  const shareLimiter = new RateLimiter(10, 60_000);

  function toItem(r: Record<string, unknown>): StoryItem {
    return {
      id: r.id as string, token: r.share_token as string, caption: r.caption as string,
      postedAt: (r.created_at as Date).getTime(), expiresAt: (r.expires_at as Date).getTime(),
    };
  }

  /** Put a hand the player played on their story. Posting the same hand again keeps the first post. */
  async function post(userId: Id, handId: Id, caption = ''): Promise<StoryItem> {
    const text = caption.trim();
    if (text.length > MAX_STORY_CAPTION) throw invalid(`A caption can be up to ${MAX_STORY_CAPTION} characters.`);
    const token = await deps.history.share(userId, handId);
    const at = deps.now();
    const active = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM story WHERE user_id = $1 AND expires_at > $2', [userId, new Date(at)]);
    if ((active.rows[0]?.n ?? 0) >= MAX_ACTIVE_STORIES) throw new AppError('rateLimited', 'Your story is full. Older hands drop off after a day.');
    // A hand whose earlier post has run out can go up again as a new post.
    await db.query('DELETE FROM story WHERE user_id = $1 AND share_token = $2 AND expires_at <= $3', [userId, token, new Date(at)]);
    await db.query(
      'INSERT INTO story (user_id, share_token, caption, created_at, expires_at) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (user_id, share_token) DO NOTHING',
      [userId, token, text, new Date(at), new Date(at + STORY_HOURS * 3_600_000)]);
    const r = await db.query<Record<string, unknown>>('SELECT * FROM story WHERE user_id = $1 AND share_token = $2', [userId, token]);
    return toItem(r.rows[0]!);
  }

  /** The stories a player can see: their own and their friends', newest poster first, each oldest hand first. */
  async function feed(userId: Id): Promise<StoryFeed[]> {
    const r = await db.query<Record<string, unknown>>(
      `SELECT s.id, s.user_id, s.share_token, s.caption, s.created_at, s.expires_at, ${userCols('u', 'u_')}
       FROM story s JOIN app_user u ON u.id = s.user_id
       WHERE s.expires_at > $2 AND (s.user_id = $1 OR EXISTS (
         SELECT 1 FROM friendship f WHERE f.status = 'accepted'
           AND ((f.user_a = $1 AND f.user_b = s.user_id) OR (f.user_b = $1 AND f.user_a = s.user_id))))
       ORDER BY s.created_at ASC`, [userId, new Date(deps.now())]);
    const feeds = new Map<Id, StoryFeed>();
    for (const row of r.rows) {
      const owner = row.user_id as string;
      const entry = feeds.get(owner) ?? { user: publicUserFrom(row, 'u_'), mine: owner === userId, items: [] };
      entry.items.push(toItem(row));
      feeds.set(owner, entry);
    }
    const latest = (entry: StoryFeed) => entry.items[entry.items.length - 1]!.postedAt;
    return [...feeds.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || latest(b) - latest(a));
  }

  async function remove(userId: Id, storyId: Id): Promise<void> {
    const r = await db.query('DELETE FROM story WHERE id = $1 AND user_id = $2', [storyId, userId]);
    if (r.rowCount === 0) throw notFound('Story');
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
    const token = await deps.history.share(userId, handId);
    for (const friend of to) await deps.social.assertChannel(userId, dmChannel(userId, friend));
    if (!shareLimiter.allow(userId, deps.now())) throw new AppError('rateLimited', 'Slow down a little.');
    const story = request.story ? await post(userId, handId, typeof request.caption === 'string' ? request.caption : '') : null;
    for (const friend of to) {
      deps.deliver(await deps.social.post(userId, dmChannel(userId, friend), handShareText(token), undefined, { unmetered: true }));
    }
    return { token, sent: to.length, story };
  }

  return { post, feed, remove, shareHand };
}
