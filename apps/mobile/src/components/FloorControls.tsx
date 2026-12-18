import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LobbyFilters } from '@/lib/lobby';
import { Icon } from './Icons';
import { room } from './FloorSurface';
import { Row } from './ui';

type TabProps = {
  selected: boolean;
  label: string;
  onPress: () => void;
  testID?: string;
  underline?: boolean;
};
export function FloorTab({ selected, label, onPress, testID, underline }: TabProps) {
  const color = selected ? (underline ? (room.night ? room.gold : room.ink) : room.contrast) : room.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      testID={testID}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tab,
        {
          flex: label === 'Hold’em' ? 1.55 : 1,
          height: underline ? 46 : 36,
          backgroundColor: selected && !underline ? room.accent : 'transparent',
          opacity: pressed ? 0.7 : 1,
        },
      ]}
    >
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={1.18}
        style={[styles.chip, { color }]}
      >
        {label}
      </Text>
      {underline && selected && <View style={styles.indicator} />}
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
    <Row gap={2} style={children ? styles.segment : { flex: 1 }}>
      {([null, 'NLH', 'PLO4'] as const).map((g) => (
        <FloorTab
          underline={!children}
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

export function StakeButton({
  level,
  title,
  detail,
  choose,
}: {
  level?: string;
  title: string;
  detail: string;
  choose: () => void;
}) {
  return (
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
          {title.replace('/', ' / ')}
        </Text>
        <View style={{ transform: [{ rotate: '90deg' }] }}>
          <Icon name="go" color={room.ink} size={13} />
        </View>
      </Row>
      <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.18} style={styles.detail}>
        {detail}
      </Text>
    </Pressable>
  );
}

export function FloorControls({
  filters,
  change,
  filterCount,
  playing,
  more,
}: {
  filters: LobbyFilters;
  change: FormatsProps['change'];
  filterCount: number;
  playing: number;
  more: () => void;
}) {
  const friendsColor = filters.friendsOnly ? room.contrast : room.ink;
  const openColor = filters.openOnly ? room.contrast : room.ink;
  return (
    <Row gap={3} style={styles.panel}>
      <Formats prefix="format-" game={filters.game} change={change} />
      <Pressable
        testID="friends-filter"
        accessibilityRole="button"
        accessibilityState={{ selected: filters.friendsOnly }}
        accessibilityLabel={'Only tables with friends, ' + playing + ' friends playing'}
        onPress={() => change({ friendsOnly: !filters.friendsOnly })}
        style={({ pressed }) => [styles.tool, pressed && { opacity: 0.65 }]}
      >
        <Row gap={4} style={[styles.friends, filters.friendsOnly && { backgroundColor: room.accent }]}>
          <Icon name="social" size={15} color={friendsColor} />
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[styles.chip, { color: friendsColor }]}
          >
            Friends
          </Text>
        </Row>
      </Pressable>
      <Pressable
        testID="open-seats-filter"
        accessibilityRole="button"
        accessibilityState={{ selected: filters.openOnly }}
        accessibilityLabel="Open seats"
        onPress={() => change({ openOnly: !filters.openOnly })}
        style={({ pressed }) => [styles.tool, pressed && { opacity: 0.65 }]}
      >
        <Row style={[styles.friends, filters.openOnly && { backgroundColor: room.accent }]}>
          <Text
            maxFontSizeMultiplier={1.15}
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[styles.chip, { color: openColor }]}
          >
            Open seats
          </Text>
        </Row>
      </Pressable>
      <Pressable
        testID="filters-toggle"
        accessibilityRole="button"
        accessibilityLabel={'Filters, ' + filterCount + ' active'}
        onPress={more}
        style={({ pressed }) => [styles.tool, pressed && { opacity: 0.65 }]}
      >
        <Icon name="filter" size={19} color={room.ink} />
        {filterCount > 0 && (
          <Text style={styles.count} maxFontSizeMultiplier={1.1}>
            {filterCount}
          </Text>
        )}
      </Pressable>
    </Row>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginHorizontal: 12,
    paddingHorizontal: 5,
    borderRadius: 15,
    backgroundColor: room.night ? '#12283CD9' : '#DFEDF6C9',
    borderColor: room.edge,
    borderWidth: StyleSheet.hairlineWidth,
  },
  indicator: {
    position: 'absolute',
    bottom: 3,
    width: 31,
    height: 2,
    borderRadius: 2,
    backgroundColor: room.night ? room.gold : room.ink,
  },
  tool: { height: 46, minWidth: 34, alignItems: 'center', justifyContent: 'center', maxWidth: '24%' },
  friends: { minHeight: 32, paddingHorizontal: 7, borderRadius: 17, borderWidth: 1, borderColor: room.edge },
  count: {
    position: 'absolute',
    right: 0,
    top: 4,
    minWidth: 15,
    textAlign: 'center',
    fontSize: 10,
    fontWeight: '700',
    color: room.contrast,
    backgroundColor: room.accent,
    borderRadius: 8,
    overflow: 'hidden',
  },
  stakes: {
    alignSelf: 'flex-start',
    paddingHorizontal: 18,
    minHeight: 72,
    justifyContent: 'center',
    alignItems: 'flex-start',
    gap: 4,
    paddingBottom: 5,
  },
  price: {
    fontSize: 26,
    fontWeight: '700',
    color: room.night ? room.gold : room.ink,
    letterSpacing: -0.5,
    flexShrink: 1,
  },
  detail: { fontSize: 12.5, color: room.muted, fontWeight: '600' },
  segment: { padding: 4, borderRadius: 15, backgroundColor: room.pale, marginBottom: 14 },
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 3,
  },
  chip: { fontSize: 12.5, color: room.ink, fontWeight: '600', flexShrink: 1 },
});
