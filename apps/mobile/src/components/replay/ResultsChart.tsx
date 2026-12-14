import { useId, useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { colors } from '@/theme';

const HEIGHT = 96;
const PAD = 10;

/**
 * Where you stood after each hand, oldest on the left: a line that climbs when you win and
 * drops when you lose, over a dashed line for where you started. A dot per hand, gold for a
 * win and red for a loss.
 */
export function ResultsChart(props: { running: readonly number[] }) {
  const { running } = props;
  const id = `rc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [width, setWidth] = useState(0);
  const top = Math.max(0, ...running);
  const bottom = Math.min(0, ...running);
  const span = Math.max(1, top - bottom);
  const x = (i: number) => (running.length <= 1 ? width / 2 : PAD + ((width - PAD * 2) * i) / (running.length - 1));
  const y = (value: number) => PAD + ((top - value) / span) * (HEIGHT - PAD * 2);
  const line = running.map((value, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(value).toFixed(1)}`).join(' ');
  const up = (running[running.length - 1] ?? 0) >= 0;
  const stroke = up ? colors.positive : colors.negative;
  return (
    <View style={{ height: HEIGHT }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} accessibilityLabel="Your results over these hands" testID="results-chart">
      {width > 0 && running.length > 1 ? (
        <Svg width={width} height={HEIGHT}>
          <Defs>
            <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <Stop offset="0" stopColor={stroke} stopOpacity={up ? 0.35 : 0.02} />
              <Stop offset="1" stopColor={stroke} stopOpacity={up ? 0.02 : 0.35} />
            </LinearGradient>
          </Defs>
          <Path d={`${line} L${x(running.length - 1)} ${y(0)} L${x(0)} ${y(0)} Z`} fill={`url(#${id})`} />
          <Line x1={0} y1={y(0)} x2={width} y2={y(0)} stroke={colors.textFaint} strokeWidth={1} strokeDasharray="4 4" />
          <Path d={line} stroke={stroke} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
          {running.length <= 60 ? running.slice(1).map((value, i) => (
            <Circle key={i} cx={x(i + 1)} cy={y(value)} r={2.6} fill={value > running[i]! ? colors.positive : value < running[i]! ? colors.negative : colors.textFaint} />
          )) : null}
          <Circle cx={x(running.length - 1)} cy={y(running[running.length - 1]!)} r={5} fill={stroke} stroke={colors.surface} strokeWidth={2} />
        </Svg>
      ) : null}
    </View>
  );
}
