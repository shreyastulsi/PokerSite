/**
 * Draws a player's avatar from their look (lib/look.ts) as an SVG picture: a head and shoulders,
 * dressed for the cold. One function, no React, so it can be drawn anywhere and tested on its own.
 * The artwork is ours: flat shapes, dot eyes, polar clothes. The colours are the artwork's own and
 * do not follow the theme.
 *
 * The picture is 120 wide and 132 tall. The head is centred on x = 60; the shoulders run off the
 * bottom edge, so the picture can stand behind a name plate or be cut by a round frame.
 */
import { darken, lighten, mix } from './colorMix';
import {
  BACKDROPS, BEARDS, BROWS, CHEEKS, DYES, EYES, GLASSES, HAIRS, HAIR_COLORS, HATS, MOUTHS, OUTFITS, SKINS,
  type Expression, type Look,
} from './look';

const INK = '#1B2230';
const FUR = '#F6F1E7';
const FUR_SHADE = '#DDD3C2';
const WHITE = '#FFFFFF';

type Hair = (typeof HAIRS)[number];
type Hat = (typeof HATS)[number];

/** Hats that sit over the top of the head, so hair above the hat line is tucked away. */
const COVERS: readonly Hat[] = ['beanie', 'cap', 'ushanka', 'bearHood'];

// ------------------------------------------------------------------ hair

const CROP = 'M30 52 C26 24 44 15 60 15 C76 15 94 24 90 52 C88 43 84 37 76 34 C66 38 50 38 42 34 C36 37 32 43 30 52 Z';
const SWEEP = 'M30 53 C23 22 48 11 66 15 C85 13 97 30 90 53 C89 44 86 38 80 34 C66 30 50 36 39 45 C35 47 32 50 30 53 Z';
const FRINGE = 'M31 51 C30 23 90 23 89 51 C80 42 70 40 60 40 C50 40 40 42 31 51 Z';
const PARTED = 'M31 53 C27 27 46 19 60 22 C74 19 93 27 89 53 C86 41 76 31 60 28 C44 31 34 41 31 53 Z';

/** Each style: what lies behind the head, and what lies over the forehead. */
function hair(style: Hair, c: string): { back: string; front: string } {
  const d = darken(c, 0.22);
  const path = (shape: string, fill = c) => `<path d="${shape}" fill="${fill}"/>`;
  switch (style) {
    case 'crop': return { back: '', front: path(CROP) };
    case 'sweep': return { back: '', front: path(SWEEP) + `<path d="M40 44 C52 34 66 31 80 34" stroke="${d}" stroke-width="1.5" fill="none" stroke-linecap="round" opacity=".6"/>` };
    case 'buzz': return { back: '', front: `<path d="M32 49 C30 25 46 20 60 20 C74 20 90 25 88 49 C84 38 74 32 60 32 C46 32 36 38 32 49 Z" fill="${c}" opacity=".88"/>` };
    case 'slick': return { back: '', front: path('M31 51 C27 19 93 19 89 51 C84 35 72 28 60 28 C48 28 36 35 31 51 Z') + `<path d="M44 24 C48 28 50 30 50 30 M60 21 V28 M76 24 C72 28 70 30 70 30" stroke="${d}" stroke-width="1.5" fill="none" stroke-linecap="round" opacity=".55"/>` };
    case 'curly': {
      const curls = [[33, 42, 8], [87, 42, 8], [38, 30, 10], [50, 22, 11], [64, 20, 11], [77, 25, 10], [86, 36, 8], [58, 31, 9], [72, 33, 8], [45, 34, 8]];
      return { back: '', front: curls.map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('') + `<path d="M44 26 q4 -4 8 0 M62 24 q4 -4 8 0 M52 34 q4 -4 8 0" stroke="${d}" stroke-width="1.4" fill="none" stroke-linecap="round" opacity=".55"/>` };
    }
    case 'afro': return { back: `<circle cx="60" cy="40" r="36" fill="${c}"/>`, front: path('M33 45 C36 30 48 26 60 26 C72 26 84 30 87 45 C80 37 70 34 60 34 C50 34 40 37 33 45 Z') };
    case 'long': return { back: path('M28 50 C22 13 98 13 92 50 L96 104 C84 110 72 104 70 96 L50 96 C48 104 36 110 24 104 Z'), front: path(PARTED) };
    case 'wavy': return {
      back: path('M27 50 C20 11 100 11 93 50 C97 62 101 70 96 80 C101 90 96 101 88 105 C80 107 72 101 70 94 L50 94 C48 101 40 107 32 105 C24 101 19 90 24 80 C19 70 23 62 27 50 Z'),
      front: path('M31 53 C26 26 50 17 68 21 C82 21 93 30 89 53 C87 42 80 34 70 31 C56 31 40 38 31 53 Z'),
    };
    case 'bob': return { back: path('M27 52 C22 13 98 13 93 52 L93 76 C93 83 84 84 82 78 L80 64 L40 64 L38 78 C36 84 27 83 27 76 Z'), front: path(FRINGE) };
    case 'bun': return { back: `<circle cx="60" cy="11" r="10.5" fill="${c}"/><path d="M52 14 q8 5 16 0" stroke="${d}" stroke-width="1.5" fill="none" opacity=".6"/>`, front: path(CROP) };
    case 'ponytail': return { back: path('M82 24 C105 22 111 56 100 82 C98 66 94 52 84 46 Z') + `<circle cx="88" cy="30" r="3" fill="${d}"/>`, front: path(SWEEP) };
    case 'puffs': return { back: `<circle cx="30" cy="24" r="11" fill="${c}"/><circle cx="90" cy="24" r="11" fill="${c}"/>`, front: path(PARTED) };
    case 'mohawk': return { back: '', front: `<path d="M32 49 C30 25 46 20 60 20 C74 20 90 25 88 49 C84 38 74 32 60 32 C46 32 36 38 32 49 Z" fill="${c}" opacity=".35"/>` + path('M51 36 C47 6 73 6 69 36 C65 31 55 31 51 36 Z') };
    case 'bald': return { back: '', front: '' };
  }
}

// ------------------------------------------------------------------ face

interface Face { eyes: string; brows: string; mouth: string; extra: string }

const EYE_X = [48, 72] as const;
const EYE_Y = 55;

function eyePair(draw: (x: number, side: -1 | 1) => string): string {
  return draw(EYE_X[0], -1) + draw(EYE_X[1], 1);
}

function chosenEyes(look: Look, skin: string): string {
  // On the deepest skin tones a dark dot would be lost, so it sits on a soft lighter patch.
  const patch = (x: number) => (look.skin >= 6 ? `<ellipse cx="${x}" cy="${EYE_Y}" rx="5.4" ry="6.2" fill="${lighten(skin, 0.34)}"/>` : '');
  const dot = (x: number, dx = 0, dy = 0) => patch(x) + `<ellipse cx="${x + dx}" cy="${EYE_Y + dy}" rx="3.5" ry="4.5" fill="${INK}"/><circle cx="${x + dx + 1.2}" cy="${EYE_Y + dy - 1.6}" r="1.2" fill="${WHITE}"/>`;
  switch (EYES[look.eyes]!) {
    case 'dot': return eyePair((x) => dot(x));
    case 'round': return eyePair((x) => `<circle cx="${x}" cy="${EYE_Y}" r="6" fill="${WHITE}"/><circle cx="${x}" cy="${EYE_Y + 0.5}" r="3.4" fill="${INK}"/><circle cx="${x + 1.2}" cy="${EYE_Y - 1}" r="1.1" fill="${WHITE}"/>`);
    case 'lash': return eyePair((x, side) => dot(x) + `<path d="M${x + side * 3.2} ${EYE_Y - 3} l${side * 3.4} -2.4 M${x + side * 3.8} ${EYE_Y - 0.6} l${side * 3.6} -0.8" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`);
    case 'sleepy': return eyePair((x) => dot(x) + `<path d="M${x - 5} ${EYE_Y - 6} h10 v5 h-10 Z" fill="${skin}"/><path d="M${x - 4.6} ${EYE_Y - 1} h9.2" stroke="${INK}" stroke-width="1.5" stroke-linecap="round"/>`);
  }
}

function chosenBrows(look: Look, c: string): string {
  switch (BROWS[look.brows]!) {
    case 'soft': return eyePair((x) => `<path d="M${x - 5} 45.5 Q${x} 42.5 ${x + 5} 45.5" stroke="${c}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`);
    case 'straight': return eyePair((x) => `<path d="M${x - 5} 45 H${x + 5}" stroke="${c}" stroke-width="2.4" stroke-linecap="round"/>`);
    case 'bold': return eyePair((x, side) => `<path d="M${x - side * 5.5} 44 L${x + side * 5.5} 46" stroke="${c}" stroke-width="3.6" stroke-linecap="round"/>`);
    case 'high': return eyePair((x) => `<path d="M${x - 5} 43.5 Q${x} 39.5 ${x + 5} 43.5" stroke="${c}" stroke-width="1.7" fill="none" stroke-linecap="round"/>`);
  }
}

function chosenMouth(look: Look): string {
  switch (MOUTHS[look.mouth]!) {
    case 'smile': return `<path d="M52 69 Q60 76 68 69" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    case 'grin': return grin(69, 0.9);
    case 'smirk': return `<path d="M53 71 Q61 74 68 67" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    case 'flat': return `<path d="M54 71 H66" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`;
    case 'open': return `<path d="M54 68 Q60 66 66 68 Q66 76 60 76 Q54 76 54 68 Z" fill="#5A1F2B"/><path d="M56.5 73.5 Q60 71.5 63.5 73.5 Q62 76 60 76 Q58 76 56.5 73.5 Z" fill="#E8677B"/>`;
  }
}

/** A wide open smile with a row of teeth, `width` 1 being the widest. */
function grin(top: number, width: number): string {
  const w = 18 * width;
  const x = 60 - w / 2;
  return `<path d="M${x} ${top} H${x + w} Q${x + w} ${top + 10} 60 ${top + 10} Q${x} ${top + 10} ${x} ${top} Z" fill="#5A1F2B"/>`
    + `<path d="M${x + 0.6} ${top} H${x + w - 0.6} Q${x + w - 0.8} ${top + 3.4} ${x + w - 2} ${top + 3.6} H${x + 2} Q${x + 0.8} ${top + 3.4} ${x + 0.6} ${top} Z" fill="${WHITE}"/>`;
}

/** The face for an expression. `neutral` is the face the player chose; the others replace parts of it. */
function face(look: Look, expression: Expression, skin: string, browColor: string): Face {
  const brows = chosenBrows(look, browColor);
  const eyes = chosenEyes(look, skin);
  const mouth = chosenMouth(look);
  const arcs = eyePair((x) => `<path d="M${x - 5} ${EYE_Y + 1.5} Q${x} ${EYE_Y - 5.5} ${x + 5} ${EYE_Y + 1.5}" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`);
  const brow = (tilt: number, lift = 0, width = 2.6) => eyePair((x, side) => `<path d="M${x - side * 5.5} ${44.5 - lift + tilt} L${x + side * 5.5} ${44.5 - lift - tilt}" stroke="${browColor}" stroke-width="${width}" stroke-linecap="round"/>`);
  switch (expression) {
    case 'neutral': return { eyes, brows, mouth, extra: '' };
    case 'happy': return { eyes: arcs, brows, mouth: grin(67, 1), extra: blush(0.5) };
    case 'laugh': return {
      eyes: eyePair((x, side) => `<path d="M${x - side * 4.5} ${EYE_Y - 3.5} L${x + side * 3.5} ${EYE_Y} L${x - side * 4.5} ${EYE_Y + 3.5}" stroke="${INK}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`),
      brows: brow(-1.2, 2),
      mouth: '<path d="M50 66 H70 Q70 80 60 80 Q50 80 50 66 Z" fill="#5A1F2B"/><path d="M50.6 66 H69.4 Q69 69.6 67.6 69.8 H52.4 Q51 69.6 50.6 66 Z" fill="#FFFFFF"/><path d="M54.5 77 Q60 73 65.5 77 Q63 80 60 80 Q57 80 54.5 77 Z" fill="#E8677B"/>',
      extra: blush(0.5) + '<path d="M38 58 q-3.5 5 0 7.5 q3.5 -2.5 0 -7.5 Z M82 58 q-3.5 5 0 7.5 q3.5 -2.5 0 -7.5 Z" fill="#7CCBF5"/>',
    };
    case 'sad': return {
      eyes: eyePair((x) => `<ellipse cx="${x}" cy="${EYE_Y + 1}" rx="3.5" ry="4.5" fill="${INK}"/><circle cx="${x + 1}" cy="${EYE_Y + 2.4}" r="1.2" fill="${WHITE}"/>`),
      brows: brow(-2.4),
      mouth: `<path d="M53 73 Q60 67 67 73" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
      extra: '<path d="M73.5 61 q-4 6 0 9 q4 -3 0 -9 Z" fill="#7CCBF5"/>',
    };
    case 'think': return {
      eyes: eyePair((x) => `<circle cx="${x}" cy="${EYE_Y}" r="5.6" fill="${WHITE}"/><circle cx="${x + 1.8}" cy="${EYE_Y - 2}" r="3" fill="${INK}"/>`),
      brows: `<path d="M43 45.5 H53" stroke="${browColor}" stroke-width="2.6" stroke-linecap="round"/><path d="M67 43 Q72 38.5 77 41.5" stroke="${browColor}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`,
      mouth: `<path d="M54 72 Q59 69.5 66 71.5" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
      extra: '',
    };
    case 'shock': return {
      eyes: eyePair((x) => `<circle cx="${x}" cy="${EYE_Y}" r="6.6" fill="${WHITE}"/><circle cx="${x}" cy="${EYE_Y}" r="2.6" fill="${INK}"/>`),
      brows: eyePair((x) => `<path d="M${x - 5} 42 Q${x} 37.5 ${x + 5} 42" stroke="${browColor}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`),
      mouth: '<ellipse cx="60" cy="72.5" rx="4.6" ry="5.8" fill="#5A1F2B"/>',
      extra: '',
    };
    case 'angry': return {
      eyes: eyePair((x) => `<ellipse cx="${x}" cy="${EYE_Y + 0.5}" rx="3.5" ry="4" fill="${INK}"/><circle cx="${x + 1.2}" cy="${EYE_Y - 0.8}" r="1.1" fill="${WHITE}"/>`),
      brows: brow(3, -1.5, 3.4),
      mouth: `<path d="M52 69 H68 Q68.5 74.5 66 75 H54 Q51.5 74.5 52 69 Z" fill="${WHITE}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round"/><path d="M57.3 69 V75 M62.7 69 V75" stroke="${INK}" stroke-width="1.2"/>`,
      extra: '<path d="M84 34 l5 -3 M86.5 38.5 l5.5 -0.5 M82.5 29.5 l2.5 -5" stroke="#E24B5B" stroke-width="2.2" stroke-linecap="round"/>',
    };
    case 'cool': return {
      eyes: `<path d="M38.5 50 H57 Q58 62 48 62 Q38 62 38.5 50 Z M63 50 H81.5 Q82 62 72 62 Q62 62 63 50 Z" fill="#141A24"/><path d="M57 52 Q60 50 63 52" stroke="#141A24" stroke-width="2.4" fill="none"/><path d="M38.5 51 L32 49 M81.5 51 L88 49" stroke="#141A24" stroke-width="2"/><path d="M42 53 l6 0 M66 53 l6 0" stroke="${WHITE}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`,
      brows: brow(0.6, 1.5),
      mouth: `<path d="M53 71 Q61 74.5 68.5 66.5" stroke="${INK}" stroke-width="2.3" fill="none" stroke-linecap="round"/>`,
      extra: '',
    };
    case 'love': return {
      eyes: eyePair((x) => `<path d="M${x} ${EYE_Y + 5.5} C${x - 9} ${EYE_Y - 1} ${x - 4.5} ${EYE_Y - 8} ${x} ${EYE_Y - 2.6} C${x + 4.5} ${EYE_Y - 8} ${x + 9} ${EYE_Y - 1} ${x} ${EYE_Y + 5.5} Z" fill="#E8456B"/>`),
      brows: eyePair((x) => `<path d="M${x - 5} 43 Q${x} 39.5 ${x + 5} 43" stroke="${browColor}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`),
      mouth: `<path d="M52 69 Q60 77 68 69" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`,
      extra: blush(0.55),
    };
    case 'sleep': return {
      eyes: eyePair((x) => `<path d="M${x - 5} ${EYE_Y} Q${x} ${EYE_Y + 4.5} ${x + 5} ${EYE_Y}" stroke="${INK}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`),
      brows,
      mouth: '<ellipse cx="60" cy="72" rx="2.6" ry="3" fill="#5A1F2B"/>',
      extra: '<path d="M88 30 h7 l-7 8 h7 M99 18 h5.5 l-5.5 6.5 h5.5" stroke="#7CCBF5" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    };
  }
}

const blush = (opacity: number) => `<ellipse cx="41" cy="65" rx="5.5" ry="3.6" fill="#F26D85" opacity="${opacity}"/><ellipse cx="79" cy="65" rx="5.5" ry="3.6" fill="#F26D85" opacity="${opacity}"/>`;

function cheeks(look: Look, skinShade: string): string {
  switch (CHEEKS[look.cheeks]!) {
    case 'none': return '';
    case 'blush': return blush(0.32);
    case 'freckles': return [[40, 63], [43.5, 66], [38, 67], [80, 63], [76.5, 66], [82, 67]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="1" fill="${skinShade}"/>`).join('');
  }
}

function beard(look: Look, c: string): string {
  switch (BEARDS[look.beard]!) {
    case 'none': return '';
    case 'stubble': return `<path d="M34 60 C36 78 48 85 60 85 C72 85 84 78 86 60 C82 70 72 76 60 76 C48 76 38 70 34 60 Z" fill="${c}" opacity=".28"/>`;
    case 'moustache': return `<path d="M49 66.5 Q55 61.5 60 65 Q65 61.5 71 66.5 Q65 69 60 67 Q55 69 49 66.5 Z" fill="${c}"/>`;
    case 'goatee': return `<path d="M49 66.5 Q55 61.5 60 65 Q65 61.5 71 66.5 Q65 69 60 67 Q55 69 49 66.5 Z" fill="${c}"/><path d="M52 76 Q60 73 68 76 Q68 86 60 87 Q52 86 52 76 Z" fill="${c}"/>`;
    case 'full': return `<path d="M32 54 C32 76 44 88 60 88 C76 88 88 76 88 54 C85 62 80 64 76 63 C70 61 66 63 60 63 C54 63 50 61 44 63 C40 64 35 62 32 54 Z" fill="${c}"/>`;
  }
}

/** The mouth shows through a full beard on a small patch of skin. */
const mouthPatch = (skin: string) => `<ellipse cx="60" cy="71.5" rx="10" ry="6" fill="${skin}"/>`;

function glasses(look: Look, raised: boolean): string {
  switch (GLASSES[look.glasses]!) {
    case 'none': return '';
    case 'round': return `<circle cx="48" cy="${EYE_Y}" r="8.2" fill="${WHITE}" fill-opacity=".14" stroke="#E7B84A" stroke-width="2"/><circle cx="72" cy="${EYE_Y}" r="8.2" fill="${WHITE}" fill-opacity=".14" stroke="#E7B84A" stroke-width="2"/><path d="M56 54 Q60 51.5 64 54 M39.8 54 L33 52 M80.2 54 L87 52" stroke="#E7B84A" stroke-width="2" fill="none"/>`;
    case 'square': return `<rect x="39" y="47.5" width="18" height="14.5" rx="4" fill="${WHITE}" fill-opacity=".14" stroke="${INK}" stroke-width="2.2"/><rect x="63" y="47.5" width="18" height="14.5" rx="4" fill="${WHITE}" fill-opacity=".14" stroke="${INK}" stroke-width="2.2"/><path d="M57 53.5 H63 M39 53 L33 51.5 M81 53 L87 51.5" stroke="${INK}" stroke-width="2.2"/>`;
    case 'shades': return `<path d="M38.5 49 H57 Q58 62 48 62 Q38 62 38.5 49 Z M63 49 H81.5 Q82 62 72 62 Q62 62 63 49 Z" fill="#141A24"/><path d="M57 51 Q60 49 63 51 M38.5 50 L32 48.5 M81.5 50 L88 48.5" stroke="#141A24" stroke-width="2.2" fill="none"/><path d="M42 52.5 h6 M66 52.5 h6" stroke="${WHITE}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>`;
    // Ski goggles, pushed up on the forehead (or onto the hat) so the face still shows.
    case 'goggles': {
      const y = raised ? 21 : 27;
      return `<rect x="29" y="${y + 4}" width="62" height="6.5" rx="3" fill="#27313D"/><rect x="39" y="${y}" width="42" height="15" rx="7.5" fill="#F08A3C" stroke="${WHITE}" stroke-width="2"/><path d="M39 ${y + 7.5} a7.5 7.5 0 0 1 7.5 -7.5 h27 a7.5 7.5 0 0 1 7.5 7.5 Z" fill="#F7C04A" opacity=".8"/><path d="M45 ${y + 4.5} h10" stroke="${WHITE}" stroke-width="1.8" stroke-linecap="round" opacity=".8"/>`;
    }
  }
}

// ------------------------------------------------------------------ hats

function hat(kind: Hat, c: string): { back: string; front: string } {
  const light = lighten(c, 0.28);
  const dark = darken(c, 0.25);
  switch (kind) {
    case 'none': return { back: '', front: '' };
    case 'beanie': return { back: '', front: `<path d="M29 40 C26 7 94 7 91 40 Z" fill="${c}"/><path d="M40 16 V34 M50 11 V34 M60 10 V34 M70 11 V34 M80 16 V34" stroke="${dark}" stroke-width="1.4" opacity=".45"/><rect x="26.5" y="32" width="67" height="12" rx="6" fill="${light}"/><circle cx="60" cy="8" r="7.5" fill="${FUR}"/>` };
    case 'cap': return { back: '', front: `<path d="M30 40 C27 10 93 10 90 40 Z" fill="${c}"/><path d="M60 12 V34" stroke="${dark}" stroke-width="1.4" opacity=".5"/><circle cx="60" cy="12.5" r="2.6" fill="${light}"/><path d="M28 39 Q60 29 92 39 Q98 47 60 47 Q22 47 28 39 Z" fill="${dark}"/><path d="M33 40.5 Q60 33 87 40.5" stroke="${light}" stroke-width="1.4" fill="none" opacity=".6"/>` };
    case 'ushanka': return {
      back: '',
      front: `<path d="M31 32 C30 6 90 6 89 32 Z" fill="${c}"/><rect x="22" y="36" width="15" height="33" rx="7.5" fill="${c}"/><rect x="83" y="36" width="15" height="33" rx="7.5" fill="${c}"/><rect x="25" y="41" width="9" height="24" rx="4.5" fill="${FUR}"/><rect x="86" y="41" width="9" height="24" rx="4.5" fill="${FUR}"/><rect x="24" y="25" width="72" height="17" rx="8.5" fill="${FUR}"/><path d="M36 29 v9 M48 28 v10 M60 28 v10 M72 28 v10 M84 29 v9" stroke="${FUR_SHADE}" stroke-width="1.6" stroke-linecap="round"/>`,
    };
    // A white hood with bear ears: the mascot, worn.
    case 'bearHood': return {
      back: '<circle cx="31" cy="17" r="11" fill="#F7FBFE" stroke="#C3DAEE" stroke-width="1.5"/><circle cx="89" cy="17" r="11" fill="#F7FBFE" stroke="#C3DAEE" stroke-width="1.5"/><circle cx="31" cy="18" r="5.5" fill="#B9D5EC"/><circle cx="89" cy="18" r="5.5" fill="#B9D5EC"/><ellipse cx="60" cy="50" rx="39" ry="42" fill="#F7FBFE" stroke="#C3DAEE" stroke-width="1.5"/>',
      front: '<path d="M22 54 C20 -2 100 -2 98 54 C98 68 94 80 88 88 C91 76 91 64 90 52 C88 24 32 24 30 52 C29 64 29 76 32 88 C26 80 22 68 22 54 Z" fill="#F7FBFE"/><path d="M30 52 C32 24 88 24 90 52" stroke="#DDEBF7" stroke-width="2.2" fill="none"/><path d="M60 9 C60 9 55.2 13 55.2 15.7 C55.2 17.3 56.4 18.3 57.8 18.3 C58.6 18.3 59.2 18 59.5 17.4 C59.5 18.7 59.2 19.8 58.6 20.7 L61.4 20.7 C60.8 19.8 60.5 18.7 60.5 17.4 C60.8 18 61.4 18.3 62.2 18.3 C63.6 18.3 64.8 17.3 64.8 15.7 C64.8 13 60 9 60 9 Z" fill="#10263A"/>',
    };
    case 'headphones': return { back: '', front: `<path d="M27 56 C21 2 99 2 93 56" stroke="${c}" stroke-width="5.5" fill="none" stroke-linecap="round"/><rect x="20" y="44" width="13" height="26" rx="6.5" fill="${c}"/><rect x="87" y="44" width="13" height="26" rx="6.5" fill="${c}"/><rect x="23" y="49" width="4" height="16" rx="2" fill="${light}" opacity=".8"/><rect x="93" y="49" width="4" height="16" rx="2" fill="${light}" opacity=".8"/>` };
    case 'earmuffs': return { back: '', front: `<path d="M28 54 C22 4 98 4 92 54" stroke="${dark}" stroke-width="3.5" fill="none" stroke-linecap="round"/><circle cx="29" cy="57" r="10.5" fill="${c}"/><circle cx="91" cy="57" r="10.5" fill="${c}"/><circle cx="29" cy="57" r="5.5" fill="${light}"/><circle cx="91" cy="57" r="5.5" fill="${light}"/>` };
    case 'crown': return { back: '', front: '<path d="M39 31 L36 8 L49 19 L60 3 L71 19 L84 8 L81 31 Z" fill="#F7D477" stroke="#B98A1E" stroke-width="1.5" stroke-linejoin="round"/><circle cx="60" cy="23" r="3" fill="#E24B5B"/><circle cx="47.5" cy="25" r="2" fill="#56B6F2"/><circle cx="72.5" cy="25" r="2" fill="#56B6F2"/>' };
  }
}

// ------------------------------------------------------------------ outfits

const BODY = 'M8 132 C8 106 28 93 48 90 Q60 99 72 90 C92 93 112 106 112 132 Z';

function outfit(kind: (typeof OUTFITS)[number], c: string, skin: string, id: string): { back: string; front: string } {
  const light = lighten(c, 0.25);
  const dark = darken(c, 0.24);
  const body = `<path d="${BODY}" fill="${c}"/>`;
  // Patterns are cut to the shape of the shoulders.
  const on = (shapes: string) => `<g clip-path="url(#${id}-body)">${shapes}</g>`;
  switch (kind) {
    case 'parka': return {
      back: '',
      front: body + `<path d="M60 100 V132" stroke="${dark}" stroke-width="2"/>`
        + [[37, 92], [45, 96.5], [53, 99.5], [60, 100.5], [67, 99.5], [75, 96.5], [83, 92]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7.2" fill="${FUR}"/>`).join('')
        + `<path d="M36 96 q4 4 8 3 M52 103 q4 2 8 1 M68 104 q5 0 8 -3" stroke="${FUR_SHADE}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`,
    };
    case 'hoodie': return {
      back: `<path d="M34 96 C28 70 92 70 86 96 Q60 108 34 96 Z" fill="${dark}"/>`,
      front: body + `<path d="M44 91 Q60 104 76 91 L79 95 Q60 110 41 95 Z" fill="${dark}"/><path d="M54 102 V116 M66 102 V116" stroke="${WHITE}" stroke-width="2" stroke-linecap="round"/><circle cx="54" cy="117.5" r="2" fill="${WHITE}"/><circle cx="66" cy="117.5" r="2" fill="${WHITE}"/>`,
    };
    case 'sweater': return {
      back: '',
      front: body + `<path d="M45 90.5 Q60 102 75 90.5 L78 95 Q60 108 42 95 Z" fill="${light}"/>`
        + on(`<path d="M0 116 l7 -6 l7 6 l7 -6 l7 6 l7 -6 l7 6 l7 -6 l7 6 l8 -6 l8 6 l7 -6 l7 6 l7 -6 l7 6 l7 -6 l7 6 l7 -6 l7 6" stroke="${WHITE}" stroke-width="2.4" fill="none" stroke-linejoin="round" opacity=".9"/>`
        + [24, 36, 48, 60, 72, 84, 96].map((x) => `<circle cx="${x}" cy="125" r="1.8" fill="${WHITE}" opacity=".9"/>`).join('')),
    };
    case 'blazer': return {
      back: '',
      front: `<path d="${BODY}" fill="${darken(c, 0.35)}"/><path d="M48 90 L60 118 L72 90 Q60 99 48 90 Z" fill="${WHITE}"/><path d="M57 100 h6 l2 6 l-5 16 l-5 -16 Z" fill="${c}"/><path d="M47 90 L60 122 L50 126 L38 97 Z M73 90 L60 122 L70 126 L82 97 Z" fill="${darken(c, 0.5)}"/>`,
    };
    case 'tee': return {
      back: '',
      front: body + `<path d="M47 90 Q60 104 73 90 Q60 99 47 90 Z" fill="${skin}"/><path d="M46.5 90.5 Q60 105 73.5 90.5" stroke="${dark}" stroke-width="2.4" fill="none" stroke-linecap="round"/>`,
    };
    case 'puffer': return {
      back: '',
      front: body + `<rect x="42" y="84" width="36" height="14" rx="7" fill="${light}"/><path d="M42 91 h36" stroke="${dark}" stroke-width="1.4" opacity=".6"/>` + on(`<path d="M4 112 Q60 104 116 112 M4 124 Q60 116 116 124" stroke="${dark}" stroke-width="1.8" fill="none" opacity=".7"/>`) + `<path d="M60 98 V132" stroke="${dark}" stroke-width="2"/>`,
    };
    case 'jersey': return {
      back: '',
      front: body + `<path d="M47 90 L60 106 L73 90 Q60 99 47 90 Z" fill="${skin}"/><path d="M46 90 L60 107 L74 90" stroke="${WHITE}" stroke-width="3" fill="none" stroke-linejoin="round"/>` + on(`<path d="M4 113 Q60 105 116 113" stroke="${WHITE}" stroke-width="5" fill="none"/><path d="M4 121 Q60 113 116 121" stroke="${dark}" stroke-width="3" fill="none"/>`),
    };
  }
}

// ------------------------------------------------------------------ the whole picture

export interface PersonOptions {
  /** The face to pull. Default: the one the player chose. */
  expression?: Expression;
  /** Fill the picture with the look's backdrop colour, for a round frame. Default: clear behind. */
  backdrop?: boolean;
  /** A string that is different for every picture on the page, to keep clip names apart. */
  id?: string;
}

/** The shapes of the avatar, without the surrounding `<svg>`. */
export function personShapes(look: Look, options: PersonOptions = {}): string {
  const expression = options.expression ?? 'neutral';
  const id = options.id ?? 'p';
  const skin = SKINS[look.skin]!;
  const skinShade = mix(darken(skin, 0.16), '#C2553F', 0.12);
  const hairColor = HAIR_COLORS[look.hairColor]!;
  const hatKind = HATS[look.hat]!;
  const covered = COVERS.includes(hatKind);
  // Light hair gets darker brows so they still read; a bald head keeps brows in its hair colour.
  const browColor = mix(hairColor, INK, 0.45);
  const locks = hair(HAIRS[look.hair]!, hairColor);
  const headwear = hat(hatKind, DYES[look.hatColor]!);
  const clothes = outfit(OUTFITS[look.outfit]!, DYES[look.outfitColor]!, skin, id);
  const f = face(look, expression, skin, browColor);
  const fullBeard = BEARDS[look.beard] === 'full';
  // Under a hat only the hair below the hat line shows. A hood also hides whatever hangs behind.
  const clip = covered ? ` clip-path="url(#${id}-under)"` : '';
  const hood = hatKind === 'bearHood';
  // Shades worn as glasses would cover the eyes of an expression, so they come off for one.
  const wear = expression === 'cool' && GLASSES[look.glasses] !== 'goggles' ? '' : glasses(look, covered);
  const hideGlasses = expression !== 'neutral' && GLASSES[look.glasses] === 'shades';
  return `<defs><clipPath id="${id}-body"><path d="${BODY}"/></clipPath>${covered ? `<clipPath id="${id}-under"><rect x="0" y="37" width="120" height="95"/></clipPath>` : ''}</defs>`
    + (hood ? '' : `<g${clip}>${locks.back}</g>`)
    + headwear.back
    + clothes.back
    + `<path d="M49 74 h22 v17 q-11 8 -22 0 Z" fill="${skinShade}"/>`
    + clothes.front
    + `<ellipse cx="32" cy="57" rx="5.2" ry="6.8" fill="${skin}"/><ellipse cx="88" cy="57" rx="5.2" ry="6.8" fill="${skin}"/>`
    + `<path d="M31 50 C31 25 89 25 89 50 C89 70 77 85.5 60 85.5 C43 85.5 31 70 31 50 Z" fill="${skin}"/>`
    + cheeks(look, skinShade)
    + beard(look, hairColor) + (fullBeard ? mouthPatch(skin) : '')
    + `<path d="M57.3 62.5 Q60 65.5 62.7 62.5" stroke="${skinShade}" stroke-width="2" fill="none" stroke-linecap="round"/>`
    + f.mouth + f.eyes + f.brows
    + `<g${clip}>${locks.front}</g>`
    + (hideGlasses ? '' : wear)
    + headwear.front
    + f.extra;
}

/** The avatar as a complete SVG picture. */
export function personSvg(look: Look, options: PersonOptions = {}): string {
  const fill = options.backdrop ? `<rect width="120" height="132" fill="${BACKDROPS[look.backdrop]!}"/>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 132">${fill}${personShapes(look, options)}</svg>`;
}

/**
 * The avatar's head and shoulders in a square, for a round frame: the same picture, moved so the
 * face sits in the middle of the frame.
 */
export function personBadgeSvg(look: Look, options: PersonOptions = {}): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${BACKDROPS[look.backdrop]!}"/>`
    + `<g transform="translate(60 66) scale(.93) translate(-60 -58)">${personShapes(look, options)}</g></svg>`;
}
