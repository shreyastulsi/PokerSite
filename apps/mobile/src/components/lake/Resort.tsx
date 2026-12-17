import { memo, useId } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, G, LinearGradient, Path, RadialGradient, Rect, Stop, Use } from 'react-native-svg';
import { themeName } from '@/theme';

const day = themeName === 'light';
const usePrefix = () => 'resort' + useId().replace(/[^a-zA-Z0-9]/g, '');

// One 220 x 120 coordinate system for the woodwork, avatars, cards and chips.
// The last value rotates an empty chair toward the rail.
export const chairs: Record<number, number[][]> = {
  2: [[17,58,-90],[203,58,90]],
  6: [[74,15,0],[146,15,0],[203,58,90],[146,104,180],[74,104,180],[17,58,-90]],
  9: [[56,18,-19],[110,14,0],[164,18,19],[203,53,83],[181,93,141],
      [134,105,180],[86,105,180],[39,93,219],[17,53,277]],
};

// The mirrored rail and lanterns are drawn below the contact shadow. Only
// the furniture is reflected, so no card faces can appear under the table.
export const Furniture = memo(function Furniture({ count, width }: { count: number; width: number }) {
  const id = usePrefix();
  const paint = (name: string) => 'url(#' + id + name + ')';
  const unit = width / 220;
  return (
    <View style={{ position: 'absolute', left: -39*unit, top: -26*unit }}>
      <Svg width={298*unit} height={200*unit} viewBox="-39 -26 298 200">
        <Defs>
          <LinearGradient id={id+'brass'} x1="0" y1="0" x2="1" y2=".35">
            {['#99613B','#FFF4C7','#A77542','#F0C988','#845331','#FFDB8F','#75452A'].map((c,i) =>
              <Stop key={i} offset={i/6} stopColor={c} />)}
          </LinearGradient>
          <LinearGradient id={id+'oak'} x1="0" y1="0" x2="0" y2="1">
            {['#ECD1A6','#744331','#362122','#754329','#BE8850','#573025'].map((c,i) =>
              <Stop key={i} offset={i/5} stopColor={c} />)}
          </LinearGradient>
          <RadialGradient id={id+'felt'} cx=".42" cy=".32" r=".77">
            <Stop offset="0" stopColor={day ? '#13877C' : '#146665'} />
            <Stop offset="0.73" stopColor={day ? '#07504E' : '#063D41'} />
            <Stop offset="1" stopColor="#012329" />
          </RadialGradient>
          <RadialGradient id={id+'pool'}>
            <Stop offset="0.36" stopColor="#00171D" stopOpacity=".91" />
            <Stop offset="0.65" stopColor="#03292C" stopOpacity=".40" />
            <Stop offset="0.76" stopColor={day ? '#D6FFFF' : '#6FFBE4'} stopOpacity=".24" />
            <Stop offset="1" stopColor="#7AFCFC" stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id={id+'lamp'}>
            <Stop offset="0" stopColor="#FFFDE3" />
            <Stop offset="0.22" stopColor="#FFDC8C" stopOpacity=".95" />
            <Stop offset="1" stopColor="#FFB959" stopOpacity="0" />
          </RadialGradient>
          <G id={id+'rim'}>
            <Rect x={24} y={21} width={172} height={73} rx={36} fill={paint('oak')} stroke={paint('brass')} strokeWidth={1.6} />
            <Rect x={27} y={24} width={166} height={67} rx={33} fill="none" stroke="#522D24" strokeWidth={1} />
            <Rect x={30} y={27} width={160} height={61} rx={30} fill={paint('felt')} stroke={paint('brass')} strokeWidth={1.4} />
            <Rect x={37} y={33} width={146} height={49} rx={24} stroke="#D5DBB0" strokeOpacity=".54" strokeWidth={.7} fill="none" />
          </G>
        </Defs>
        <Ellipse cx={110} cy={69} rx={145} ry={90} fill={paint('pool')} />
        <Ellipse cx={110} cy={68} rx={114} ry={62} stroke="#D4FFFA" strokeOpacity=".25" strokeWidth={.72} fill="none" />
        <G opacity={day ? .12 : .17} transform="translate(0 175) scale(1 -.72)">
          <Use href={'#'+id+'rim'} />
        </G>
        <Rect x={22} y={31} width={176} height={76} rx={37} fill="#01161C" opacity=".44" />
        {chairs[count].map(([x,y,a],i) => (
          <G key={i} transform={`translate(${x} ${y}) rotate(${a})`}>
            <Rect x={-13} y={-10} width={26} height={23} rx={6} fill="#211A1B" stroke={paint('brass')} strokeWidth={1} />
            <Rect x={-10} y={-7} width={20} height={16} rx={4} fill={paint('oak')} />
            <Path d="M-12 5 V-6 Q-12 -11 -6 -11 H6 Q12 -11 12 -6 V5" fill="none" stroke="#D7A774" strokeWidth={2.3} strokeLinecap="round" />
            <Path d="M-9 -5 H9" stroke="#381B19" strokeWidth={2.4} strokeLinecap="round" />
          </G>
        ))}
        <Rect x={24} y={27} width={172} height={74} rx={36} fill="#27191B" stroke={paint('brass')} strokeWidth={1.4} />
        <Use href={'#'+id+'rim'} />
        {[48,172].map((x) => (
          <G key={x}>
            <Ellipse cx={x} cy={94} rx={17} ry={10} fill={paint('lamp')} opacity=".78" />
            <Ellipse cx={x} cy={94} rx={3.7} ry={1.3} fill="#FFF4C2" />
            <Ellipse cx={x} cy={118} rx={5} ry={22} fill={paint('lamp')} opacity=".33" />
          </G>
        ))}
      </Svg>
    </View>
  );
});

// A trail of recessed lights from the dock. Its ends use the same coordinates
// as the tables, including when the layout changes for accessibility.
export function Paths({ width, height, spots, dockX, dockY }: { dockX: number; dockY: number; width: number; height: number; spots: { x: number; y: number }[] }) {
  const id = usePrefix();
  return <View pointerEvents="none" style={{ position: 'absolute' }}>
    <Svg width={width} height={height}>
      <Defs><RadialGradient id={id}>
        <Stop offset="0" stopColor="#FFEDBA" /><Stop offset="1" stopColor="#FFBF59" stopOpacity="0" />
      </RadialGradient></Defs>
      {spots.map(({ x,y },i) => {
        const start = dockX;
        const base = Math.min(dockY, height);
        const bend = x < start ? -1 : 1;
        const cx = start - bend * width * (.055 + i*.025);
        const cy = y + (base-y)*.27;
        return <G key={i}>
          <Path d={`M${start} ${base} Q${cx} ${cy} ${x} ${y}`} stroke="#E5FFF9" strokeOpacity=".29" strokeWidth={1.1} strokeDasharray="3 3" fill="none" />
          {[.2,.43,.67,.85].map(t => {
            const u = 1-t;
            const px = start*u*u + 2*cx*t*u + x*t*t;
            const py = base*u*u + 2*cy*t*u + y*t*t;
            return <G key={t}>
              <Circle cx={px} cy={py} r={7} fill={'url(#'+id+')'} opacity=".7" />
              <Circle cx={px} cy={py} r={1.45} fill="#FFF4C4" />
            </G>;
          })}
        </G>;
      })}
    </Svg>
  </View>;
}
