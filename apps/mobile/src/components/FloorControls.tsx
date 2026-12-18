import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { LobbyFilters } from '@/lib/lobby';
import { Sheet } from './Sheet';
import { Icon } from './Icons';
import { room } from './FloorSurface';
import { Row } from './ui';

type TabProps = {
  selected: boolean;
  label: string;
  onPress: () => void;
  testID?: string;
  dropdown?: boolean;
  icon?: 'social' | 'filter';
};
export function FloorTab({ selected, label, onPress, testID, dropdown, icon }: TabProps) {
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
          backgroundColor: selected ? room.accent : 'transparent',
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
      {dropdown && (
        <View style={{ transform: [{ rotate: '90deg' }] }}>
          <Icon name="go" size={12} color={color} />
        </View>
      )}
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
  const [showFormats, setShowFormats] = useState(false);
  return (
    <Row gap={2} style={styles.panel}>
      <FloorTab
        dropdown
        selected={!!filters.game}
        testID="choose-format"
        label={filters.game === 'PLO4' ? 'PLO' : filters.game === 'NLH' ? 'Hold’em' : 'All games'}
        onPress={() => setShowFormats(true)}
      />
      <FloorTab
        selected={filters.friendsOnly}
        testID="friends-filter"
        icon="social"
        label={'Friends ' + playing}
        onPress={() => change({ friendsOnly: !filters.friendsOnly })}
      />
      <FloorTab
        selected={!!filterCount}
        testID="filters-toggle"
        icon="filter"
        label={'Filters' + (filterCount ? ' ' + filterCount : '')}
        onPress={more}
      />
      <Sheet title="Game type" visible={showFormats} onClose={() => setShowFormats(false)}>
        <Formats
          prefix="format-"
          game={filters.game}
          change={(patch) => {
            change(patch);
            setShowFormats(false);
          }}
        />
      </Sheet>
    </Row>
  );
}

const styles = StyleSheet.create({
  panel: {
    marginHorizontal: 12,
    marginBottom: 9,
    padding: 3,
    borderRadius: 14,
    backgroundColor: room.pale,
    borderColor: room.edge,
    borderWidth: StyleSheet.hairlineWidth,
  },
  stakes: { flex: 1, minWidth: 0, minHeight: 46, justifyContent: 'center', alignItems: 'flex-start', gap: 3 },
  price: {
    fontSize: 17,
    fontWeight: '800',
    color: room.night ? room.gold : room.ink,
    letterSpacing: -0.5,
    flexShrink: 1,
  },
  detail: { fontSize: 11, color: room.muted, fontWeight: '600' },
  segment: { padding: 4, borderRadius: 15, backgroundColor: room.pale, marginBottom: 14 },
  tab: {
    height: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: 10,
    paddingHorizontal: 3,
  },
  chip: { fontSize: 12.5, color: room.ink, fontWeight: '600', flexShrink: 1 },
});
