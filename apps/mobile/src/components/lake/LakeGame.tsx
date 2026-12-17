import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { formatCents, type Me, type TableSummary } from '@poker/protocol';
import { GamePreview } from '@/components/TableCard';
import { Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { useLiveTable } from '@/lib/liveTable';
import { stakeLabel } from '@/lib/lobby';
import { colors, themeName } from '@/theme';
import { Icon } from '@/components/Icons';
import { IllustratedTable } from '@/components/IllustratedTable';

export const glass = {
  backgroundColor: alpha(colors.surface, .96), borderWidth: 1, borderColor: alpha(colors.table.plateBorder,.55),
  borderRadius: 15, boxShadow: '0px 4px 12px ' + alpha(colors.table.plate, .24),
} as const;

export function SeatLink({ table, active }: { table: TableSummary; active: boolean }) {
  const view = useLiveTable(table.id, active);
  const turn = !!view?.me?.legal;
  return (
    <Pressable testID={'dock-' + table.id} accessibilityRole="button" accessibilityLabel={table.config.name + (turn ? ', your turn' : '') + ', back to my seat'}
      onPress={() => router.push(`/table/${table.id}`)} style={[glass, styles.dock, turn && { backgroundColor: colors.accent }]}>
      <Txt numberOfLines={1} variant="small" style={{ fontWeight: '800', color: turn ? colors.onAccent : colors.text }}>{table.config.name}</Txt>
      <Txt numberOfLines={1} variant="tiny" style={{ color: turn ? colors.onAccent : colors.accent }}>{turn ? 'Your turn →' : 'Back to seat →'}</Txt>
    </Pressable>
  );
}

interface Props {
  table: TableSummary; width: number; me: Me; focused: boolean;
  onSelect: () => void; onClose: () => void; active: boolean; mine: boolean;
}

// The lake uses the directory summary alone. Live data is fetched only
// after a deliberate press on the eye, never for a visible destination.
export function LakeGame(props: Props) {
  if (props.focused) return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 20 }}>
      <Pressable accessibilityRole="button" onPress={props.onClose} style={{ paddingVertical: 10 }}>
        <Txt tone="accent">‹ Back to games</Txt>
      </Pressable>
      <GamePreview table={props.table} me={props.me} mine={props.mine} active={props.active} onClose={props.onClose} hasBackLink />
    </View>
  );
  const { table, width, mine, onSelect } = props;
  const c = table.config;
  const seats = c.seats - table.seated;
  const price = formatCents(c.minBuyIn) + '–' + formatCents(c.maxBuyIn);
  const availability = mine ? 'Your seat' : seats ? seats + ' open' : 'Full';
  return (
    <View style={{ alignItems: 'center' }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${c.name}, ${c.game}, ${stakeLabel(c)}, buy-in ${price}, ${availability}`}
        testID={'lake-game-' + table.id} onPress={() => router.push(`/table/${table.id}`)}
        style={({pressed}) => ({ alignItems: 'center', opacity: pressed ? .78 : 1 })}>
        <View pointerEvents="none" style={{ width, height: width * 120/220, justifyContent: 'center', alignItems: 'center', paddingBottom: 4 }}>
          <IllustratedTable id={table.id} seats={c.seats} occupied={table.seated} bigBlind={c.bigBlind} width={width * .81} />
        </View>
        <View style={[styles.tag, { width: Math.min(width, 208), paddingRight: 39 }]}>
          <Txt numberOfLines={1} style={styles.name}>{c.name}</Txt>
          <Txt numberOfLines={1} style={styles.price}>{stakeLabel(c)} · {availability}</Txt>
          <Txt style={styles.meta}>{c.game} · {price} buy-in</Txt>
        </View>
      </Pressable>
      <Pressable testID={'lake-preview-' + table.id} accessibilityRole="button" accessibilityLabel={'Live preview of ' + c.name}
        hitSlop={4} onPress={onSelect} style={({pressed}) => [styles.eye, { right: Math.max(0,(width-208)/2), opacity: pressed ? .5 : 1 }]}>
        <Icon name="eye" size={19} color={night ? '#ADF4E5' : '#10515A'} />
      </Pressable>
    </View>
  );
}

const night = themeName === 'dark';
const styles = StyleSheet.create({
  eye: { position: 'absolute', bottom: 5, width: 39, height: 46, alignItems: 'center', justifyContent: 'center' },
  tag: {
    paddingHorizontal: 8, paddingVertical: 5, alignSelf: 'center', borderRadius: 7, marginTop: -1,
    backgroundColor: night ? 'rgba(4,36,42,.92)' : 'rgba(249,255,254,.94)',
    borderTopWidth: 1.2, borderTopColor: night ? '#C5A670' : '#FFFFFF',
    boxShadow: '0 2px 1px #173137, 0 5px 9px rgba(1,20,30,.32)',
  },
  name: { color: night ? '#FFFBED' : '#062F39', fontSize: 13, lineHeight: 17, fontWeight: '800', letterSpacing: -.28 },
  price: { color: night ? '#A2F3E6' : '#035858', fontSize: 12, lineHeight: 16, fontWeight: '700' },
  meta: { color: night ? '#C4D5DA' : '#3E565A', fontSize: 11, lineHeight: 14, fontWeight: '500' },
  dock: { flex: 1, alignItems: 'center', paddingHorizontal: 7, paddingVertical: 8, minHeight: 48 },
});
