import { SvgXml } from 'react-native-svg';
import { bearLook, type BearLook } from '@/lib/bearLooks';

/**
 * A player's avatar: a polar bear whose nose is a spade, dressed by lib/bearLooks.ts. The same bear
 * as the mascot, drawn by us. The colours here are the artwork's own and do not follow the theme.
 */
const INK = '#10263A';
const FUR: Record<BearLook['fur'], { main: string; shade: string; muzzle: string; ear: string; line: string }> = {
  snow: { main: '#F7FBFE', shade: '#DDEBF7', muzzle: '#EAF3FB', ear: '#B9D5EC', line: '#C3DAEE' },
  cream: { main: '#FFF4DC', shade: '#F1DDB4', muzzle: '#FFF9EC', ear: '#E9C98F', line: '#DDC08A' },
  silver: { main: '#D9E2EA', shade: '#B9C7D3', muzzle: '#E9EEF3', ear: '#94A7B8', line: '#9FB1C0' },
  glacier: { main: '#CFEBFA', shade: '#A6D3EE', muzzle: '#E3F4FC', ear: '#6FB4DE', line: '#86BFE2' },
  blush: { main: '#FFE3EA', shade: '#F6C3D0', muzzle: '#FFF0F3', ear: '#EE9BB1', line: '#E8A9BA' },
  dusk: { main: '#8298AE', shade: '#6C8298', muzzle: '#A9BBCB', ear: '#4A5E73', line: '#5B6F84' },
};

const HAT: Record<BearLook['hat'], (c: string) => string> = {
  none: () => '',
  beanie: (c) => `<path d="M34 40 Q34 8 60 8 Q86 8 86 40 Z" fill="${c}"/><rect x="30" y="33" width="60" height="11" rx="5.5" fill="#fff" opacity=".92"/><circle cx="60" cy="8" r="6.5" fill="#fff"/>`,
  visor: (c) => `<path d="M24 44 Q60 22 96 44 L96 38 Q60 16 24 38 Z" fill="${c}"/><path d="M26 44 Q60 26 94 44 Q60 60 26 44 Z" fill="${c}" opacity=".55"/>`,
  crown: () => '<path d="M38 38 L36 15 L49 27 L60 9 L71 27 L84 15 L82 38 Z" fill="#F7D477" stroke="#B98A1E" stroke-width="1.5" stroke-linejoin="round"/><circle cx="60" cy="30" r="3" fill="#E24B5B"/><circle cx="47" cy="32" r="2" fill="#56B6F2"/><circle cx="73" cy="32" r="2" fill="#56B6F2"/>',
  tophat: (c) => `<rect x="41" y="2" width="38" height="32" rx="3" fill="#15222E"/><rect x="41" y="24" width="38" height="7" fill="${c}"/><rect x="30" y="32" width="60" height="7" rx="3.5" fill="#15222E"/>`,
  cap: (c) => `<path d="M34 40 Q34 12 60 12 Q86 12 86 40 Z" fill="${c}"/><path d="M58 40 L104 40 Q102 29 84 31 Z" fill="${c}"/><path d="M58 40 L104 40 Q103 36 98 34 L60 36 Z" fill="#000" opacity=".22"/><circle cx="60" cy="13" r="2.5" fill="#fff" opacity=".8"/>`,
  cowboy: () => '<path d="M10 40 Q30 30 40 34 Q42 8 60 14 Q78 8 80 34 Q90 30 110 40 Q60 52 10 40 Z" fill="#B07A45" stroke="#7C5229" stroke-width="1.5"/><path d="M40 33 Q60 40 80 33 L80 37 Q60 44 40 37 Z" fill="#5B3A1B"/>',
};

const EYES: Record<BearLook['eyes'], string> = {
  none: '',
  shades: '<rect x="27" y="50" width="28" height="17" rx="7" fill="#0B1620"/><rect x="65" y="50" width="28" height="17" rx="7" fill="#0B1620"/><path d="M55 55 Q60 52 65 55" stroke="#0B1620" stroke-width="3" fill="none"/><path d="M31 54 L40 54" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/><path d="M69 54 L78 54" stroke="#fff" stroke-width="2" opacity=".5" stroke-linecap="round"/>',
  round: '<circle cx="41" cy="58" r="11" fill="#fff" fill-opacity=".12" stroke="#E7B84A" stroke-width="2.5"/><circle cx="79" cy="58" r="11" fill="#fff" fill-opacity=".12" stroke="#E7B84A" stroke-width="2.5"/><path d="M52 57 Q60 53 68 57" stroke="#E7B84A" stroke-width="2.5" fill="none"/>',
  aviator: '<path d="M27 51 H55 Q56 68 41 68 Q26 68 27 51 Z" fill="#56B6F2" fill-opacity=".75" stroke="#EAF4FB" stroke-width="2"/><path d="M65 51 H93 Q94 68 79 68 Q64 68 65 51 Z" fill="#56B6F2" fill-opacity=".75" stroke="#EAF4FB" stroke-width="2"/><path d="M55 53 H65" stroke="#EAF4FB" stroke-width="2"/>',
};

const NECK: Record<BearLook['neck'], (c: string) => string> = {
  none: () => '',
  scarf: (c) => `<path d="M20 93 Q60 118 100 93 L102 106 Q60 130 18 106 Z" fill="${c}"/><path d="M30 100 Q60 118 90 100" stroke="#fff" stroke-width="2.5" fill="none" opacity=".55"/>`,
  bowtie: (c) => `<path d="M60 108 L42 99 L42 117 Z" fill="${c}"/><path d="M60 108 L78 99 L78 117 Z" fill="${c}"/><circle cx="60" cy="108" r="4.5" fill="#fff"/>`,
  phones: (c) => `<path d="M13 62 Q10 6 60 6 Q110 6 107 62" stroke="${c}" stroke-width="6" fill="none" stroke-linecap="round"/><rect x="4" y="50" width="15" height="30" rx="7" fill="${c}"/><rect x="101" y="50" width="15" height="30" rx="7" fill="${c}"/>`,
};

function bear(look: BearLook): string {
  const f = FUR[look.fur];
  return `<circle cx="27" cy="31" r="15" fill="${f.main}" stroke="${f.line}" stroke-width="1.5"/><circle cx="93" cy="31" r="15" fill="${f.main}" stroke="${f.line}" stroke-width="1.5"/>`
    + `<circle cx="27" cy="32" r="7.5" fill="${f.ear}"/><circle cx="93" cy="32" r="7.5" fill="${f.ear}"/>`
    + `<ellipse cx="60" cy="64" rx="46" ry="41" fill="${f.main}" stroke="${f.line}" stroke-width="1.5"/>`
    + `<path d="M14 64 A46 41 0 0 0 106 64 A46 30 0 0 1 14 64 Z" fill="${f.shade}"/>`
    + `<ellipse cx="60" cy="80" rx="23" ry="17.5" fill="${f.muzzle}"/>`
    + `<path d="M60 64 C60 64 49.5 72.5 49.5 78.2 C49.5 81.6 52.1 83.8 55.1 83.8 C56.8 83.8 58.2 83.1 58.9 81.9 C58.8 84.6 58.2 87 57 89 L63 89 C61.8 87 61.2 84.6 61.1 81.9 C61.8 83.1 63.2 83.8 64.9 83.8 C67.9 83.8 70.5 81.6 70.5 78.2 C70.5 72.5 60 64 60 64 Z" fill="${INK}"/>`
    + `<path d="M51 90.5 Q55.5 95 60 90.5 Q64.5 95 69 90.5" fill="none" stroke="${INK}" stroke-width="2.2" stroke-linecap="round"/>`
    + `<circle cx="41" cy="58" r="4.6" fill="${INK}"/><circle cx="79" cy="58" r="4.6" fill="${INK}"/>`
    + '<circle cx="42.6" cy="56.4" r="1.4" fill="#fff"/><circle cx="80.6" cy="56.4" r="1.4" fill="#fff"/>'
    + NECK[look.neck](look.neckColor) + EYES[look.eyes] + HAT[look.hat](look.hatColor);
}

const drawn = new Map<number, string>();
function xmlFor(avatar: number): string {
  const cached = drawn.get(avatar);
  if (cached) return cached;
  const look = bearLook(avatar);
  // The round frame is cut by the view around it, so the drawing needs no clip of its own.
  const xml = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="${look.backdrop}"/>`
    + `<g transform="translate(60 72) scale(.8) translate(-60 -62)">${bear(look)}</g></svg>`;
  drawn.set(avatar, xml);
  return xml;
}

export function BearAvatar(props: { avatar: number; size: number }) {
  return <SvgXml xml={xmlFor(props.avatar)} width={props.size} height={props.size} />;
}
