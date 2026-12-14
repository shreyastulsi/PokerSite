import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { MiniTable, useLiveTable } from '@/components/MiniTable';
import { Avatar, Row, Tag, Txt } from '@/components/ui';
import { seatsLabel, stakeLabel } from '@/lib/lobby';
import { colors, radius, space } from '@/theme';

/** What a table card needs to know, whether it came from the lobby list or from a friend's whereabouts. */
export interface CardTable {
  id: string; name: string; game: string; smallBlind: number; bigBlind: number; seats: number; seated: number;
  groupName: string;
  /** Left out when the source does not say what it costs to sit. */
  buyIn?: { min: number; max: number };
}
export const fromSummary = (t: TableSummary): CardTable => ({
  id: t.id, name: t.config.name, game: t.config.game, smallBlind: t.config.smallBlind, bigBlind: t.config.bigBlind,
  seats: t.config.seats, seated: t.seated, groupName: t.groupName, buyIn: { min: t.config.minBuyIn, max: t.config.maxBuyIn },
});
export const fromFriendTable = (t: FriendTable): CardTable => ({
  id: t.tableId, name: t.name, game: t.game, smallBlind: t.smallBlind, bigBlind: t.bigBlind, seats: t.seats, seated: t.seated, groupName: t.groupName,
});

/**
 * One table in a list. On the left, the table itself, small and live: who is sitting, their chips,
 * the board and the pot, moving as the game does. On the right, what the game is and one button.
 * `live` is false for cards far down a long list, which draw the empty table instead.
 */
export function LiveTableCard(props: {
  table: CardTable; live: boolean; friends?: Friend[]; action: string; quiet?: boolean; compact?: boolean;
  onPress: () => void; testID?: string;
}) {
  const t = props.table;
  const view = useLiveTable(t.id, props.live);
  // The live view knows who has sat down since the list was last fetched.
  const seated = view ? view.seats.filter((seat) => seat.user).length : t.seated;
  const open = t.seats - seated;
  const friends = props.friends ?? [];
  const width = props.compact ? 150 : 172;
  return (
    <Pressable testID={props.testID} accessibilityRole="button"
      accessibilityLabel={`${t.name}, ${t.game} ${stakeLabel(t)}, ${seated} of ${t.seats} seated. ${props.action}`}
      onPress={props.onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}>
      <MiniTable testID={`mini-${t.id}`} view={view} seats={t.seats} width={width} height={props.compact ? 132 : 152} />
      <View style={styles.spec}>
        <Txt variant="h3" numberOfLines={1}>{t.name}</Txt>
        <Row gap={space.xs} style={{ marginTop: 3 }}>
          <Tag label={t.game} color={colors.info} />
          <Tag label={seatsLabel(t.seats)} color={colors.info} />
        </Row>
        <Txt tone="accent" style={styles.blinds} numberOfLines={1}>{stakeLabel(t)}</Txt>
        {t.buyIn ? <Txt variant="small" tone="dim" numberOfLines={1}>Buy-in {formatCents(t.buyIn.min)} to {formatCents(t.buyIn.max)}</Txt> : null}
        <Txt variant="small" tone={open > 0 ? 'positive' : 'dim'} numberOfLines={1} style={{ fontWeight: '700' }}>
          {seated}/{t.seats} · {open > 0 ? `${open} open` : 'full'}
        </Txt>
        {friends.length > 0 ? (
          <Row gap={space.xs} style={{ marginTop: 2 }}>
            <View style={{ flexDirection: 'row' }}>
              {friends.slice(0, 3).map((f, i) => (
                <View key={f.user.id} style={{ marginLeft: i === 0 ? 0 : -6 }}><Avatar user={f.user} size={18} /></View>
              ))}
            </View>
            <Txt variant="tiny" tone="dim" numberOfLines={1} style={{ flex: 1 }}>
              {friends.length === 1 ? friends[0]!.user.displayName : `${friends.length} friends`}
            </Txt>
          </Row>
        ) : !props.compact ? <Txt variant="tiny" tone="faint" numberOfLines={1} style={{ marginTop: 2 }}>{t.groupName}</Txt> : null}
        <View style={{ flex: 1 }} />
        <View style={[styles.action, props.quiet && styles.actionQuiet]}>
          <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800', color: props.quiet ? colors.accent : colors.onAccent }}>{props.action}</Txt>
        </View>
      </View>
    </Pressable>
  );
}

/** A table in the lobby. Tapping it opens the table, where a seat can be taken. */
export function TableCard(props: { table: TableSummary; friends?: Friend[]; live?: boolean; mine?: boolean }) {
  const t = props.table;
  const full = t.seated >= t.config.seats;
  return (
    <LiveTableCard testID={`table-card-${t.id}`} table={fromSummary(t)} live={props.live ?? false} friends={props.friends}
      action={props.mine ? 'Back to my seat' : full ? 'Watch' : 'Join'} quiet={props.mine || full}
      onPress={() => router.push(`/table/${t.id}`)} />
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    padding: 10, marginBottom: space.sm,
  },
  spec: { flex: 1, minWidth: 0, paddingTop: 2 },
  blinds: { fontWeight: '800', fontSize: 17, marginTop: 4 },
  action: { minHeight: 34, borderRadius: radius.md, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm, marginTop: space.xs },
  actionQuiet: { backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.accent },
});
