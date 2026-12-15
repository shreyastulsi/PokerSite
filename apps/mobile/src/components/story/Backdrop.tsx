import { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/theme';

/** The skies a short post can be written on. The names are ours; the colours come from the palette. */
export const STORY_STYLES = ['aurora', 'ice', 'dusk', 'gold', 'deep'] as const;
export type StoryStyle = (typeof STORY_STYLES)[number];
export const isStoryStyle = (value: unknown): value is StoryStyle => STORY_STYLES.includes(value as StoryStyle);

const SKIES: Record<StoryStyle, [string, string, string]> = {
  aurora: [colors.sky.top, colors.sky.mid, colors.sky.ribbonA],
  ice: [colors.sky.mid, colors.sky.ribbonB, colors.sky.ribbonC],
  dusk: [colors.sky.top, colors.sky.ribbonB, colors.sky.ribbonC],
  gold: [colors.table.feltEdge, colors.warning, colors.table.chip],
  deep: [colors.table.feltEdge, colors.table.felt, colors.table.feltCore],
};

/** A sky that fills its box: three colours from top to bottom with a few stars or snowflakes in it. */
export function StoryBackdrop(props: { look?: string; radius?: number }) {
  const id = `sky${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [top, mid, low] = SKIES[isStoryStyle(props.look) ? props.look : 'aurora'];
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: props.radius ?? 0, overflow: 'hidden' }]}>
      <Svg width="100%" height="100%" viewBox="0 0 100 160" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0.35" y2="1">
            <Stop offset="0" stopColor={top} /><Stop offset="0.55" stopColor={mid} /><Stop offset="1" stopColor={low} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="160" fill={`url(#${id})`} />
        {[[14, 18, 0.9], [78, 12, 0.7], [58, 34, 0.5], [30, 52, 0.6], [88, 60, 0.8], [8, 84, 0.5], [66, 96, 0.6], [44, 122, 0.4], [90, 132, 0.6]].map(([x, y, r]) => (
          <Circle key={`${x}-${y}`} cx={x} cy={y} r={r} fill={colors.sky.star} opacity={0.75} />
        ))}
      </Svg>
    </View>
  );
}
