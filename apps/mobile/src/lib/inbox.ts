import { handShareToken } from '@poker/protocol';
import { stickerOf } from './stickers';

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
