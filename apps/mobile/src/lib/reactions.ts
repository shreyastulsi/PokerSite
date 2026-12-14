import { EMOTES, THROWS } from '@poker/protocol';
import type { Expression } from './look';

/**
 * How this app draws the reactions the server knows by a short code. The codes are the protocol's
 * (EMOTES and THROWS); the pictures and words are ours and can change without touching the server.
 */
export interface Reaction { code: string; glyph: string; label: string }

const EMOTE_ART: Record<(typeof EMOTES)[number], { glyph: string; label: string }> = {
  gg: { glyph: '🤝', label: 'Good game' },
  nh: { glyph: '👏', label: 'Nice hand' },
  wow: { glyph: '😮', label: 'Wow' },
  lol: { glyph: '😂', label: 'Ha!' },
  ty: { glyph: '🙏', label: 'Thanks' },
  oops: { glyph: '😬', label: 'Oops' },
  think: { glyph: '🤔', label: 'Thinking' },
  fire: { glyph: '🔥', label: 'On fire' },
  gl: { glyph: '🤞', label: 'Good luck' },
  cry: { glyph: '😭', label: 'Ouch' },
  cold: { glyph: '🥶', label: 'Ice cold' },
  love: { glyph: '💙', label: 'Love it' },
  bluff: { glyph: '🤥', label: 'Bluff?' },
  bear: { glyph: '🐻‍❄️', label: 'Bear hug' },
};

const THROW_ART: Record<(typeof THROWS)[number], { glyph: string; label: string }> = {
  snowball: { glyph: '❄️', label: 'Snowball' },
  fish: { glyph: '🐟', label: 'Fish' },
  highfive: { glyph: '🙌', label: 'High five' },
  cheers: { glyph: '🥂', label: 'Cheers' },
  rose: { glyph: '🌹', label: 'Rose' },
};

export const REACTIONS: Reaction[] = EMOTES.map((code) => ({ code, ...EMOTE_ART[code] }));
export const THROWABLES: Reaction[] = THROWS.map((code) => ({ code, ...THROW_ART[code] }));

/** One-tap lines for the table chat. They are sent as ordinary chat messages. */
export const QUICK_LINES = ['Nice hand', 'Good game', 'Thanks', 'Unlucky', 'Good luck', 'One time!', 'Sorry', 'Be right back'] as const;

/** What to draw for a code from the server. A code this build does not know is shown as its own text. */
export function reactionFor(code: string): { glyph: string; label: string } {
  return (EMOTE_ART as Record<string, { glyph: string; label: string }>)[code]
    ?? (THROW_ART as Record<string, { glyph: string; label: string }>)[code]
    ?? { glyph: code, label: code };
}

/** The face a player's avatar pulls while their reaction shows. */
const EMOTE_FACE: Record<(typeof EMOTES)[number], Expression> = {
  gg: 'happy', nh: 'happy', wow: 'shock', lol: 'laugh', ty: 'happy', oops: 'sad', think: 'think',
  fire: 'cool', gl: 'happy', cry: 'sad', cold: 'shock', love: 'love', bluff: 'think', bear: 'love',
};
export function reactionFace(code: string): Expression {
  return (EMOTE_FACE as Record<string, Expression>)[code] ?? 'happy';
}
