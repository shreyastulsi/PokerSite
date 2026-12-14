/**
 * The avatar set: 64 polar bears, each a mix of fur, hat, glasses and neckwear. A player's avatar is
 * a number from 0 to 63 kept by the server; this file says which bear each number is. Pure data and
 * arithmetic, no drawing: the drawing is in components/BearAvatar.tsx. Our own artwork throughout.
 */
export const FURS = ['snow', 'cream', 'silver', 'glacier', 'blush', 'dusk'] as const;
export const HATS = ['none', 'beanie', 'visor', 'crown', 'tophat', 'cap', 'cowboy'] as const;
export const EYES = ['none', 'shades', 'round', 'aviator'] as const;
export const NECKS = ['none', 'scarf', 'bowtie', 'phones'] as const;
/** Backdrops behind the bear. Deep enough that every fur stands out on them, in either theme. */
export const BACKDROPS = ['#1B4E86', '#5B3F8F', '#0B5E6B', '#7A2E3B', '#8A5A22', '#27496B', '#3D2C6B', '#12425F'] as const;
/** Colours for hats, scarves and the like. */
export const TRIMS = ['#E24B5B', '#56B6F2', '#F7D477', '#B9A8FF', '#FF9A6B', '#FF9DB5'] as const;

export const BEAR_COUNT = 64;

export interface BearLook {
  fur: (typeof FURS)[number];
  hat: (typeof HATS)[number];
  eyes: (typeof EYES)[number];
  neck: (typeof NECKS)[number];
  backdrop: string;
  hatColor: string;
  neckColor: string;
}

/** The first eight are picked by hand, so the avatars people already had (0 to 7) are a good spread. */
const FIRST: BearLook[] = [
  { fur: 'snow', hat: 'beanie', eyes: 'none', neck: 'scarf', backdrop: BACKDROPS[0], hatColor: TRIMS[0], neckColor: TRIMS[0] },
  { fur: 'cream', hat: 'cap', eyes: 'shades', neck: 'none', backdrop: BACKDROPS[2], hatColor: TRIMS[1], neckColor: TRIMS[1] },
  { fur: 'blush', hat: 'crown', eyes: 'none', neck: 'none', backdrop: BACKDROPS[1], hatColor: TRIMS[2], neckColor: TRIMS[2] },
  { fur: 'silver', hat: 'none', eyes: 'aviator', neck: 'none', backdrop: BACKDROPS[7], hatColor: TRIMS[1], neckColor: TRIMS[1] },
  { fur: 'glacier', hat: 'none', eyes: 'round', neck: 'bowtie', backdrop: BACKDROPS[5], hatColor: TRIMS[3], neckColor: TRIMS[3] },
  { fur: 'snow', hat: 'tophat', eyes: 'none', neck: 'bowtie', backdrop: BACKDROPS[3], hatColor: TRIMS[2], neckColor: TRIMS[2] },
  { fur: 'cream', hat: 'none', eyes: 'none', neck: 'phones', backdrop: BACKDROPS[6], hatColor: TRIMS[5], neckColor: TRIMS[5] },
  { fur: 'dusk', hat: 'cowboy', eyes: 'none', neck: 'none', backdrop: BACKDROPS[4], hatColor: TRIMS[4], neckColor: TRIMS[4] },
];

const at = <T,>(list: readonly T[], n: number): T => list[((n % list.length) + list.length) % list.length]!;
const key = (look: BearLook): string => [look.fur, look.hat, look.eyes, look.neck].join('/');

/** Every bear, in order. Built once: the hand-picked eight, then mixes that repeat none of the earlier ones. */
export const BEAR_LOOKS: BearLook[] = (() => {
  const looks = [...FIRST];
  const taken = new Set(looks.map(key));
  for (let n = 0; looks.length < BEAR_COUNT; n += 1) {
    const look: BearLook = {
      fur: at(FURS, n),
      hat: at(HATS, n * 3 + Math.floor(n / 6)),
      // Glasses and neckwear on some bears only, so the plain ones still read as bears.
      eyes: n % 3 === 0 ? at(EYES, 1 + Math.floor(n / 3)) : 'none',
      neck: n % 2 === 1 ? at(NECKS, 1 + Math.floor(n / 2)) : 'none',
      backdrop: at(BACKDROPS, n * 5 + 3),
      hatColor: at(TRIMS, n),
      neckColor: at(TRIMS, n + 2),
    };
    // A crown or a cowboy hat with headphones collide in the drawing.
    if (look.neck === 'phones' && look.hat !== 'none') look.hat = 'none';
    if (taken.has(key(look))) continue;
    taken.add(key(look));
    looks.push(look);
  }
  return looks;
})();

/** The bear for a stored avatar number. Any number is accepted, so an odd value still gets a bear. */
export function bearLook(avatar: number): BearLook {
  return at(BEAR_LOOKS, Number.isFinite(avatar) ? Math.trunc(avatar) : 0);
}
