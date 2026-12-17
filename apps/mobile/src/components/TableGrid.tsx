import { useId, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { formatCents, type Friend, type TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { fromSummary, TablePreviewSheet } from '@/components/TableCard';
import { Row, Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { seatsLabel, stakeLabel } from '@/lib/lobby';
import { finishFor } from '@/lib/tableIllustration';
import { colors, radius, space } from '@/theme';

const finishes = {
  omaha: ['#C16CB1', '#702852', '#FFDAEC'],
  polar: ['#239EC6', '#164C8F', '#B4EEFF'],
  walnut: ['#22B9A4', '#075C60', '#ACF3DA'],
  sapphire: ['#3594E9', '#153C83', '#C0EAFF'],
  summit: ['#9065D8', '#372265', '#FFE3A4'],
};

// A small illustration of public occupancy. No table subscriptions or player data.
function MiniTable({ table }: { table: TableSummary }) {
  const { bigBlind, seats } = table.config;
  const finish = table.config.game === 'PLO4' ? 'omaha' : bigBlind === 50 ? 'polar' : finishFor(bigBlind);
  const [light, dark, trim] = finishes[finish];
  const id = 'felt' + useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ height: 82, backgroundColor: alpha(light, 0.11), alignItems: 'center' }}
    >
      <Svg height={82} width="100%" viewBox="0 0 160 86">
        <Defs>
          <LinearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={light} />
            <Stop offset="1" stopColor={dark} />
          </LinearGradient>
        </Defs>
        <Ellipse cx={80} cy={69} rx={56} ry={7} fill={dark} opacity=".14" />
        <Rect x="15" y="15" width="130" height="58" rx="29" fill="#0A1F36" />
        <Rect x="15" y="11" width="130" height="58" rx="29" stroke={dark} strokeWidth="2" fill="#263F54" />
        <Rect x="20" y="16" width="120" height="48" rx="24" stroke={trim} strokeWidth="1.4" fill={`url(#${id})`} />
        <Rect x="29" y="23" width="102" height="34" rx="17" stroke={trim} opacity=".46" fill="none" />
        <Path
          fill={trim}
          d={
            finish === 'omaha'
              ? 'M80 28L89 40 80 52 71 40Z'
              : finish === 'polar'
                ? 'M62 48L75 30 82 39 87 33 98 48Z'
                : 'M80 28C76 33 70 36 70 41C70 47 76 48 79 44L76 51H84L81 44C84 48 90 47 90 41C90 36 84 33 80 28Z'
          }
        />
        {Array.from({ length: seats }, (_, i) => {
          const angle = (i * 2 * Math.PI) / seats;
          const x = Math.cos(angle);
          return (
            <Circle
              key={i}
              cx={80 + 65 * x}
              cy={40 + (29 * Math.sin(angle)) / Math.sqrt(1 - 0.68 * x * x)}
              r="5"
              stroke={trim}
              strokeWidth="1.8"
              fill={i < table.seated ? trim : '#13263D'}
            />
          );
        })}
      </Svg>
    </View>
  );
}

export function TableGrid({ tables, friendsAt }: { tables: TableSummary[]; friendsAt: Map<string, Friend[]> }) {
  const { fontScale, width: windowWidth } = useWindowDimensions();
  const [width, setWidth] = useState(windowWidth - 2 * space.lg);
  const [watch, setWatch] = useState<string>();
  const preview = tables.find((t) => t.id === watch);
  const gap = space.sm;
  const cols = Math.max(1, Math.min(5, Math.floor((width + gap) / (140 * Math.max(1, fontScale) + gap))));
  const openTable = (t: TableSummary) => router.push(`/table/${t.id}`);
  return (
    <View
      testID="table-grid"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}
    >
      {tables.map((t) => {
        const c = t.config;
        const open = c.seats - t.seated;
        const friends = friendsAt.get(t.id) ?? [];
        const available = open > 0 ? open + ' open' : 'Full';
        const buyIn = formatCents(c.minBuyIn) + '–' + formatCents(c.maxBuyIn);
        const who =
          friends.length === 1
            ? friends[0].user.displayName
            : friends.length
              ? friends.length + ' friends'
              : t.groupName;
        return (
          <View key={t.id} style={[styles.tile, { width: (width - (cols - 1) * gap) / cols }]}>
            <Pressable
              accessibilityRole="button"
              testID={'table-card-' + t.id}
              onPress={() => openTable(t)}
              accessibilityLabel={`${c.name}, ${stakeLabel(c)}, ${c.game}, ${seatsLabel(c.seats)}, buy-in ${buyIn}, ${available}, ${who}`}
              style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.7 : 1 })}
            >
              <MiniTable table={t} />
              <View style={{ paddingHorizontal: 10, paddingTop: 9, gap: 3 }}>
                <Txt numberOfLines={2} style={{ fontWeight: '700', fontSize: 14 }}>
                  {c.name}
                </Txt>
                <Row between gap={2} wrap>
                  <Txt tone="accent" style={styles.bold}>
                    {stakeLabel(c)}
                  </Txt>
                  <Txt variant="tiny" tone="dim">
                    {available}
                  </Txt>
                </Row>
                <Txt variant="tiny" tone="dim">
                  {c.game} · {seatsLabel(c.seats)}
                </Txt>
                <Txt variant="tiny" tone="dim">
                  Buy-in {buyIn}
                </Txt>
                <Row gap={4}>
                  {!!friends.length && <Icon name="social" color={colors.textDim} size={13} />}
                  <Txt variant="tiny" tone="dim" numberOfLines={1} style={{ flex: 1 }}>
                    {who}
                  </Txt>
                </Row>
              </View>
            </Pressable>
            <Row gap={6} style={{ padding: 6 }}>
              <Pressable
                testID={'preview-' + t.id}
                accessibilityRole="button"
                accessibilityLabel={'Preview ' + c.name}
                onPress={() => setWatch(t.id)}
                style={styles.eye}
              >
                <Icon name="eye" color={colors.text} size={19} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => openTable(t)}
                style={({ pressed }) => [styles.go, { opacity: pressed ? 0.75 : 1 }]}
              >
                <Txt center variant="small" style={{ fontWeight: '700', color: colors.onAccent }}>
                  {open > 0 ? 'Join' : 'Watch'}
                </Txt>
              </Pressable>
            </Row>
          </View>
        );
      })}
      {preview && (
        <TablePreviewSheet
          table={fromSummary(preview)}
          action={preview.seated >= preview.config.seats ? 'Watch' : 'Join'}
          onClose={() => setWatch(undefined)}
          onGo={() => {
            setWatch(undefined);
            openTable(preview);
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  bold: { fontWeight: '800', fontVariant: ['tabular-nums'] },
  go: {
    minHeight: 40,
    flex: 1,
    justifyContent: 'center',
    backgroundColor: colors.accent,
    borderRadius: radius.md,
  },
  eye: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised,
  },
});
