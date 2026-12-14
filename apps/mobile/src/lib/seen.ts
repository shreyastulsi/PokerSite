import { newest } from '@/lib/inbox';
import { getItem, setItem } from '@/lib/storage';

/**
 * What this phone remembers about what its owner has already looked at: when each conversation was
 * last opened, and which story hands were seen. Kept on the phone, so nothing is sent anywhere.
 * Both lists are kept short, because phone key stores only take small values.
 */
const SEEN_CHATS = 'inbox.seen';
const SEEN_STORIES = 'stories.seen';
const KEEP_CHATS = 30;
const KEEP_STORIES = 40;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  try { return JSON.parse((await getItem(key)) ?? 'null') ?? fallback; } catch { return fallback; }
}

/** When each conversation was last opened, by the other person's id. */
export const seenChats = (): Promise<Record<string, number>> => readJson<Record<string, number>>(SEEN_CHATS, {});
export async function markChatSeen(userId: string, at = Date.now()): Promise<void> {
  await setItem(SEEN_CHATS, JSON.stringify(newest({ ...(await seenChats()), [userId]: at }, KEEP_CHATS)));
}

/** The story hands already seen, by story id. Stories last a day, so the list never needs to be long. */
export const seenStories = (): Promise<string[]> => readJson<string[]>(SEEN_STORIES, []);
export async function markStorySeen(storyId: string): Promise<void> {
  const seen = await seenStories();
  if (!seen.includes(storyId)) await setItem(SEEN_STORIES, JSON.stringify([...seen, storyId].slice(-KEEP_STORIES)));
}
