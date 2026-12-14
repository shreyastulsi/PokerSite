import type { Conversation } from '@poker/protocol';
import { handShareToken } from '@poker/protocol';
import { stickerOf } from './stickers';

/** True when the conversation has a message from the other person newer than the last look at it. */
export function isUnread(conversation: Pick<Conversation, 'user' | 'lastAt' | 'fromMe'>, seen: Record<string, number>): boolean {
  return !conversation.fromMe && conversation.lastAt > (seen[conversation.user.id] ?? 0);
}

/** One line for a message where only words fit: an inbox row, a speech bubble, a quoted reply. */
export function previewText(text: string): string {
  if (handShareToken(text)) return 'Shared a hand';
  const sticker = stickerOf(text);
  return sticker ? `Sticker: ${sticker.caption}` : text;
}

/** "now", "5m", "3h", "2d": how long ago, short enough for a list. */
export function ago(at: number, now = Date.now()): string {
  const minutes = Math.max(0, Math.floor((now - at) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** Keep only the newest `keep` entries of a last-seen record, so it stays small enough to store. */
export function newest(seen: Record<string, number>, keep: number): Record<string, number> {
  return Object.fromEntries(Object.entries(seen).sort((a, b) => b[1] - a[1]).slice(0, keep));
}
