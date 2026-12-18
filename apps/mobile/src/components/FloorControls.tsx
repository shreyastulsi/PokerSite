import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import type { LobbyFilters } from '@/lib/lobby';
import { useWeather } from '@/lib/weather';
import { Snow } from './Weather';
import { Icon } from './Icons';
import { room } from './FloorSurface';
import { Row } from './ui';

const panorama = room.night ? require('../../assets/room/night.webp') : require('../../assets/room/day.webp');

type TabProps = {
  selected: boolean;
  label: string;
  onPress: () => void;
  testID?: string;
  soft?: boolean;
  icon?: 'social' | 'filter';
};
export function FloorTab({ selected, label, onPress, testID, soft, icon }: TabProps) {
  const color = selected ? room.contrast : room.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tab,
        {
          flex: label === 'All' ? 0.68 : 1,
          backgroundColor: selected ? room.accent : soft ? room.pale : 'transparent',
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      {icon && <Icon name={icon} size={14} color={color} />}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.18}
        style={[styles.chip, { color }]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

type FormatsProps = {
  game: LobbyFilters['game'];
  change: (patch: Partial<LobbyFilters>) => void;
  children?: ReactNode;
  prefix: string;
};
export function Formats({ game, change, children, prefix }: FormatsProps) {
  return (
    <Row gap={2} style={children ? styles.segment : undefined}>
      {([null, 'NLH', 'PLO4'] as const).map((g) => (
        <FloorTab
          key={g ?? 'all'}
          selected={game === g}
          label={g === 'NLH' ? 'Hold’em' : g ? 'PLO' : 'All'}
          testID={prefix + (g ?? 'all')}
          onPress={() => change({ game: g })}
        />
      ))}
      {children}
    </Row>
  );
}

export function FloorControls({
  level,
  title,
  detail,
  filters,
  change,
  filterCount,
  playing,
  choose,
  more,
  animate,
}: {
  level?: string;
  title: string;
  detail: string;
  filters: LobbyFilters;
  change: FormatsProps['change'];
  filterCount: number;
  playing: number;
  choose: () => void;
  more: () => void;
  animate: boolean;
}) {
  const { width, height } = useWindowDimensions();
  const weather = useWeather();
  const compact = height < 760;
  const h = height < 600 ? 84 : compact ? 115 : Math.min(169, Math.round(height * 0.181));
  const altitude = Math.min(1, Math.max(0, Math.log2(Number(level?.split('/')[1] ?? 10) / 10) / 6.65));
  const [camera] = useState(() => new Animated.Value(altitude));
  useEffect(() => {
    if (!animate) {
      camera.setValue(altitude);
      return;
    }
    const climb = Animated.timing(camera, {
      toValue: altitude,
      duration: 400,
      useNativeDriver: Platform.OS !== 'web',
    });
    climb.start();
    return () => climb.stop();
  }, [altitude, camera, animate]);
  return (
    <View style={[styles.window, { height: h }]}>
      <Animated.View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          {
            transform: [
              { translateX: Animated.multiply(camera, -width * 0.067) },
              { scale: camera.interpolate({ inputRange: [0, 1], outputRange: [1, 1.44] }) },
              { translateY: camera.interpolate({ inputRange: [0, 1], outputRange: [0, h * 0.085] }) },
            ],
          },
        ]}
      >
        <Image source={panorama} style={StyleSheet.absoluteFill} contentFit="fill" />
      </Animated.View>
      {animate && weather && <Snow width={width} height={h} layered count={33} />}
      <Row gap={4} style={styles.panel}>
        <Pressable
          testID={level ? 'plaque-' + level : 'jump-stakes'}
          accessibilityRole="button"
          onPress={choose}
          accessibilityLabel={title + ', ' + detail + '. Choose stakes'}
          accessibilityHint="Swipe up or down over the tables to change stakes"
          style={({ pressed }) => [styles.stakes, pressed && { opacity: 0.6 }]}
        >
          <Row gap={5}>
            <Text maxFontSizeMultiplier={1.16} numberOfLines={1} adjustsFontSizeToFit style={styles.price}>
              {title}
            </Text>
            <View style={{ transform: [{ rotate: '90deg' }] }}>
              <Icon name="go" color={room.ink} size={13} />
            </View>
          </Row>
          <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.18} style={styles.detail}>
            {detail}
          </Text>
        </Pressable>
        <View style={{ flex: 1, gap: 3 }}>
          <Formats prefix="format-" game={filters.game} change={change} />
          <Row gap={3}>
            <FloorTab
              soft
              selected={filters.friendsOnly}
              testID="friends-filter"
              icon={width > 365 ? 'social' : undefined}
              label={'Friends ' + playing}
              onPress={() => change({ friendsOnly: !filters.friendsOnly })}
            />
            <FloorTab
              soft
              selected={!!filterCount}
              testID="filters-toggle"
              icon="filter"
              label={'Filters' + (filterCount ? ' ' + filterCount : '')}
              onPress={more}
            />
          </Row>
        </View>
      </Row>
    </View>
  );
}

const styles = StyleSheet.create({
  window: {
    overflow: 'hidden',
    justifyContent: 'flex-end',
    paddingHorizontal: 10,
    paddingBottom: 6,
    backgroundColor: room.pale,
  },
  panel: {
    backgroundColor: room.night ? '#0D2030F7' : '#FFFFFFF7',
    padding: 5,
    borderRadius: 21,
    borderColor: room.edge,
    borderWidth: StyleSheet.hairlineWidth,
    boxShadow: '0px 3px 7px #102F4933',
  },
  stakes: {
    width: '38%',
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
    height: 64,
    borderRightWidth: 1,
    borderColor: room.edge,
    gap: 3,
  },
  price: {
    fontSize: 20,
    fontWeight: '800',
    color: room.night ? room.gold : room.ink,
    letterSpacing: -0.6,
    flexShrink: 1,
  },
  detail: { fontSize: 11.5, color: room.muted, fontWeight: '600' },
  segment: { padding: 4, borderRadius: 15, backgroundColor: room.pale, marginBottom: 14 },
  tab: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 12,
    paddingHorizontal: 3,
  },
  chip: { fontSize: 12.5, color: room.ink, fontWeight: '600', flexShrink: 1 },
});
