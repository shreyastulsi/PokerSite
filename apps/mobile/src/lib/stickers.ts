import type { Expression } from './look';

/**
 * Stickers: a player's own avatar pulling a face, with a word or two under it, sent in a chat.
 * A sticker travels as an ordinary chat message whose whole text is `[sticker:<code>]`, so the
 * server needs to know nothing about them. The picture is drawn on each phone from the sender's
 * look, which is why your sticker is you.
 */
export interface Sticker { code: string; face: Expression; caption: string }

export const STICKERS: readonly Sticker[] = [
  { code: 'gg', face: 'happy', caption: 'GG' },
  { code: 'nh', face: 'love', caption: 'Nice hand' },
  { code: 'lol', face: 'laugh', caption: 'Ha ha' },
  { code: 'wow', face: 'shock', caption: 'Wow' },
  { code: 'ouch', face: 'sad', caption: 'Ouch' },
  { code: 'hmm', face: 'think', caption: 'Hmm…' },
  { code: 'tilt', face: 'angry', caption: 'Tilted' },
  { code: 'ship', face: 'cool', caption: 'Ship it' },
  { code: 'brb', face: 'sleep', caption: 'Be right back' },
];

const PATTERN = /^\[sticker:([a-z0-9]{1,12})\]$/;

/** The chat text that sends a sticker. */
export const stickerText = (code: string): string => `[sticker:${code}]`;

/** The sticker a chat message is, or null for an ordinary message or a sticker this build does not have. */
export function stickerOf(text: string): Sticker | null {
  const code = PATTERN.exec(text.trim())?.[1];
  return code ? STICKERS.find((s) => s.code === code) ?? null : null;
}

/** What to show where only words fit (a speech bubble, a quoted reply): the caption for a sticker, else the text itself. */
export function plainText(text: string): string {
  return stickerOf(text)?.caption ?? text;
}
