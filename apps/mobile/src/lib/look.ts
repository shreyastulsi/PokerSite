/**
 * A player's look: the avatar they build of themselves. A look is one choice in each slot below
 * (skin, hair, face, hat, outfit and so on). It travels and is stored as a short code, one
 * character per slot, which is all the server keeps: the drawing is in lib/personArt.ts. Adding a
 * choice to the end of a slot, or a slot to the end of the list, keeps every old code valid.
 * Pure data and arithmetic. Our own artwork and our own names throughout.
 */
import { LOOK_MAX_LENGTH } from '@poker/protocol';

export const SKINS = ['#FFE2CC', '#F9D2B2', '#F0BE95', '#DFA679', '#C88D61', '#A96D45', '#875230', '#613B23'] as const;
export const HAIR_COLORS = ['#1D1B22', '#3D2B21', '#6C4529', '#A66C3B', '#DBAA59', '#F0DBA6', '#B8472D', '#8E9BA9', '#F2F5F9', '#4DA3E8', '#E86AA6', '#7B5BD6'] as const;
export const HAIRS = ['crop', 'sweep', 'buzz', 'slick', 'curly', 'afro', 'long', 'wavy', 'bob', 'bun', 'ponytail', 'puffs', 'mohawk', 'bald'] as const;
export const EYES = ['dot', 'round', 'lash', 'sleepy'] as const;
export const BROWS = ['soft', 'straight', 'bold', 'high'] as const;
export const MOUTHS = ['smile', 'grin', 'smirk', 'flat', 'open'] as const;
export const BEARDS = ['none', 'stubble', 'moustache', 'goatee', 'full'] as const;
export const GLASSES = ['none', 'round', 'square', 'shades', 'goggles'] as const;
export const HATS = ['none', 'beanie', 'cap', 'ushanka', 'bearHood', 'headphones', 'earmuffs', 'crown'] as const;
export const OUTFITS = ['parka', 'hoodie', 'sweater', 'blazer', 'tee', 'puffer', 'jersey'] as const;
/** Colours for hats and outfits. */
export const DYES = ['#E24B5B', '#F08A3C', '#F2C445', '#3FAE7A', '#2FB7C4', '#3D8BE8', '#6B5BD6', '#E86AA6', '#EEF3F8', '#27313D'] as const;
export const CHEEKS = ['none', 'blush', 'freckles'] as const;
/** What is behind the avatar where it is shown in a round frame. */
export const BACKDROPS = ['#1B4E86', '#0B5E6B', '#5B3F8F', '#7A2E3B', '#8A5A22', '#27496B', '#1E6B4E', '#3A3F4D'] as const;

/** The slots, in the order their characters appear in the code. Only ever add to the end. */
export const SLOTS = [
  { key: 'skin', count: SKINS.length },
  { key: 'hair', count: HAIRS.length },
  { key: 'hairColor', count: HAIR_COLORS.length },
  { key: 'eyes', count: EYES.length },
  { key: 'brows', count: BROWS.length },
  { key: 'mouth', count: MOUTHS.length },
  { key: 'beard', count: BEARDS.length },
  { key: 'glasses', count: GLASSES.length },
  { key: 'hat', count: HATS.length },
  { key: 'hatColor', count: DYES.length },
  { key: 'outfit', count: OUTFITS.length },
  { key: 'outfitColor', count: DYES.length },
  { key: 'cheeks', count: CHEEKS.length },
  { key: 'backdrop', count: BACKDROPS.length },
] as const;

export type SlotKey = (typeof SLOTS)[number]['key'];
/** A look: for each slot, the number of the choice made. */
export type Look = Record<SlotKey, number>;

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';

/** The code for a look: one character per slot. */
export function encodeLook(look: Look): string {
  return SLOTS.map((slot) => DIGITS[clamp(look[slot.key], slot.count)]).join('');
}

/**
 * The look a code stands for. Anything missing or out of range falls back to the first choice, so
 * a code written by a newer or older version of the app still draws.
 */
export function decodeLook(code: string): Look {
  const look = {} as Look;
  SLOTS.forEach((slot, i) => {
    const value = DIGITS.indexOf(code[i] ?? '0');
    look[slot.key] = value >= 0 && value < slot.count ? value : 0;
  });
  return look;
}

function clamp(value: number, count: number): number {
  return Number.isInteger(value) && value >= 0 && value < count ? value : 0;
}

/** A steady pseudo-random number from 0 up to (not including) 1 for a piece of text and a salt. */
function chance(seed: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < seed.length; i += 1) { h ^= seed.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995); h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * A look made up from a seed. The same seed always gives the same look, so a player who has not
 * built an avatar yet still has one of their own, the same on every phone. Kept plausible: natural
 * hair colours mostly, glasses and hats only sometimes, a beard only now and then.
 */
export function lookFrom(seed: string): Look {
  const pick = (salt: number, count: number) => Math.floor(chance(seed, salt) * count);
  const some = (salt: number, odds: number, count: number) => (chance(seed, salt) < odds ? 1 + pick(salt + 100, count - 1) : 0);
  return {
    skin: pick(1, SKINS.length),
    hair: pick(2, HAIRS.length),
    hairColor: chance(seed, 3) < 0.85 ? pick(4, 8) : 8 + pick(5, HAIR_COLORS.length - 8),
    eyes: pick(6, EYES.length),
    brows: pick(7, BROWS.length),
    mouth: pick(8, MOUTHS.length),
    beard: some(9, 0.22, BEARDS.length),
    glasses: some(10, 0.3, GLASSES.length),
    hat: some(11, 0.4, HATS.length),
    hatColor: pick(12, DYES.length),
    outfit: pick(13, OUTFITS.length),
    outfitColor: pick(14, DYES.length),
    cheeks: some(15, 0.35, CHEEKS.length),
    backdrop: pick(16, BACKDROPS.length),
  };
}

/** A fresh look for the "surprise me" button. */
export function randomLook(): Look {
  return lookFrom(`${Date.now()}-${Math.random()}`);
}

/** The look to draw for a player: the one they built, or else one made up from who they are. */
export function lookOf(user: { id?: string; username?: string; displayName: string; look?: string }): Look {
  return user.look ? decodeLook(user.look) : lookFrom(user.id ?? user.username ?? user.displayName);
}

/** True for a code the server will accept. */
export function validCode(code: string): boolean {
  return code.length > 0 && code.length <= LOOK_MAX_LENGTH && [...code].every((c) => DIGITS.includes(c));
}

/** The faces an avatar can pull. `neutral` is the face the player chose. */
export const EXPRESSIONS = ['neutral', 'happy', 'laugh', 'sad', 'think', 'shock', 'angry', 'cool', 'love', 'sleep'] as const;
export type Expression = (typeof EXPRESSIONS)[number];
