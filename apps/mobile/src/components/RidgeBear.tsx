import Svg, { Circle, G, Path } from 'react-native-svg';
import { themeName } from '@/theme';

const dark = themeName === 'dark';
const fur = dark ? '#17191D' : '#FFFEFA';
const shade = dark ? '#2D3034' : '#E3E0D8';
const deep = dark ? '#090C10' : '#C4BEB3';
const edge = dark ? '#E7C27C' : '#84612F';
const gold = dark ? '#FAD790' : '#C49346';
const ink = '#101216';

// The same angular face works as a small wordmark and on the ridge.
// Keep the spade nose from the original Polar Poker mark.
function BearFace({ small = false }: { small?: boolean }) {
  return (
    <G strokeLinejoin="round">
      <Path
        d="M18 26C4 16 12 1 24 5Q29 6 32 11Q50 4 68 11C80 -5 99 12 82 26L90 48L94 60L82 57L86 67L67 81L61 91Q50 97 39 91L33 81L14 67L18 57L6 60L10 48Z"
        fill={fur}
        stroke={small && !dark ? ink : edge}
        strokeWidth={small ? 5 : 2.3}
      />
      {[false, true].map((mirror) => (
        <G key={String(mirror)} transform={mirror ? 'translate(100 0) scale(-1 1)' : undefined}>
          <Path d="M19 21Q12 13 19 10Q25 9 28 15Z" fill={gold} />
          <Path d="M12 52L25 23L34 17L27 34L40 48L31 65L24 55L20 61L23 47Z" fill={shade} />
          <Path d="M15 65L31 74L35 63L41 53L37 72L43 90L34 79Z" fill={deep} />
          <Path d="M25 35L45 44L41 49L33 47Z" fill={dark ? gold : ink} />
          <Path d="M30 39L40 44L36 45Z" fill={dark ? '#FFFFFF' : gold} />
          <Path d="M29 51L39 50L28 57Z" fill={deep} />
          {!small && <Path d="M23 31L32 18L45 15L35 21Z M21 64L31 70L28 72Z" fill={gold} />}
        </G>
      ))}
      <Path d="M50 37L58 52L66 70L60 84L50 88L40 84L34 70L42 52Z" fill={shade} />
      <Path d="M50 39L57 57L61 66L50 71L39 66L43 57Z" fill={fur} />
      <Path
        d="M50 55C47 58 38 63 38 68Q39 76 48 72L46 77H54L52 72Q61 76 62 68C62 63 53 58 50 55Z"
        fill={dark ? gold : ink}
      />
      <Path d="M39 83L50 79L61 83L50 82Z" fill={dark ? gold : ink} />
    </G>
  );
}

export function BearMark() {
  return (
    <Svg viewBox="0 0 100 100" width={29} height={29}>
      <BearFace small />
    </Svg>
  );
}

export function MountainBear() {
  return (
    <Svg viewBox="0 0 210 108" width="100%" height="100%">
      <Circle cx={105} cy={63} r={58} fill={gold} opacity={0.15} />
      <Circle cx={105} cy={63} r={57} stroke={gold} fill="none" strokeWidth={1.4} />
      <Path
        d="M13 106L37 72L57 60L79 28L131 28L153 60L173 72L197 106Z"
        fill={fur}
        stroke={edge}
        strokeWidth={2}
      />
      <Path
        d="M30 99L63 65L71 50L77 80L88 99H63L59 85Z M180 99L147 65L139 50L133 80L122 99H147L151 85Z"
        fill={shade}
      />
      <Path
        d="M57 71L75 43L74 69L91 97L75 87L67 66Z M153 71L135 43L136 69L119 97L135 87L143 66Z"
        fill={deep}
      />
      <G transform="translate(61 8) scale(0.88)">
        <BearFace />
      </G>
      <Path
        d="M0 105L50 81L70 92L83 86L108 97L151 81L162 86L179 80L210 105Z"
        fill={dark ? '#101925' : '#F8F6F0'}
      />
      <Path
        d="M0 105L50 81L70 92L83 86L108 97L151 81L162 86L179 80L210 105"
        fill="none"
        stroke={gold}
        strokeWidth={2}
      />
      <Path
        d="M32 101L50 83L45 96L69 93L56 101Z M113 100L151 83L143 94L160 88L140 103Z M169 95L179 82L196 99L180 91Z"
        fill={gold}
        opacity={0.55}
      />
    </Svg>
  );
}
