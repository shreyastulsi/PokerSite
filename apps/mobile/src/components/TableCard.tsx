import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { PlayingCard } from '@/components/PlayingCard';
import { Sheet } from '@/components/Sheet';
import { ScaledFelt } from '@/components/table/ScaledFelt';
import { Avatar, Button, Row, Tag, Txt } from '@/components/ui';
import { useLiveTable } from '@/lib/liveTable';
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

/** The seats of a table as a row of dots: filled for a player, hollow for an open seat. */
function SeatDots(props: { seats: number; seated: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`${props.seated} of ${props.seats} seated`}>
      {Array.from({ length: props.seats }, (_, i) => (
        <View key={i} style={[styles.seatDot, i < props.seated && { backgroundColor: colors.accent, borderColor: colors.accent }]} />
      ))}
    </View>
  );
}

/**
 * One table in a list: what the game is, how full it is, which friends are there, and two small
 * buttons at the foot. Nothing of the game itself is drawn here. Preview opens the table playing
 * live in a popout; the other button, or a tap anywhere else on the card, goes to the table.
 */
export function TableListCard(props: {
  table: CardTable; friends?: Friend[]; action: string; quiet?: boolean;
  /** False where the table may not be watched yet (a group you have not joined): no Preview button. */
  canPreview?: boolean;
  onPress: () => void; testID?: string; previewTestID?: string;
}) {
  const t = props.table;
  const [preview, setPreview] = useState(false);
  const open = t.seats - t.seated;
  const friends = props.friends ?? [];
  const ink = props.quiet ? colors.accent : colors.onAccent;
  return (
    <>
      <Pressable testID={props.testID} accessibilityRole="button"
        accessibilityLabel={`${t.name}, ${t.game} ${stakeLabel(t)}, ${t.seated} of ${t.seats} seated. ${props.action}`}
        onPress={props.onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}>
        <Row between>
          <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{t.name}</Txt>
          <Txt tone="accent" style={styles.blinds} numberOfLines={1}>{stakeLabel(t)}</Txt>
        </Row>
        {/* The dots are the seats, so the size of the table needs no words. */}
        <Row between style={{ marginTop: 6 }}>
          <Row gap={space.sm}>
            <Tag label={t.game} color={colors.info} />
            <SeatDots seats={t.seats} seated={t.seated} />
            <Txt variant="tiny" tone="dim" style={{ fontWeight: '700' }}>{open > 0 ? `${open} open` : 'Full'}</Txt>
          </Row>
          {t.buyIn ? <Txt variant="tiny" tone="dim" numberOfLines={1}>Buy-in {formatCents(t.buyIn.min)}–{formatCents(t.buyIn.max)}</Txt> : null}
        </Row>
        <View style={styles.foot}>
          {friends.length > 0 ? (
            <Row gap={6} style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row' }}>
                {friends.slice(0, 3).map((f, i) => (
                  <View key={f.user.id} style={[styles.face, { marginLeft: i === 0 ? 0 : -8 }]}><Avatar user={f.user} size={24} /></View>
                ))}
              </View>
              <Txt variant="small" numberOfLines={1} style={{ flex: 1, fontWeight: '700' }}>
                {friends.length === 1 ? friends[0]!.user.displayName : `${friends.length} friends`}
              </Txt>
            </Row>
          ) : <Txt variant="small" tone="faint" numberOfLines={1} style={{ flex: 1 }}>{t.groupName}</Txt>}
          {props.canPreview !== false ? (
            <Pressable testID={props.previewTestID} accessibilityRole="button" accessibilityLabel={`Preview ${t.name} live`} hitSlop={6}
              onPress={() => setPreview(true)} style={({ pressed }) => [styles.pill, styles.previewPill, pressed && { backgroundColor: colors.border }]}>
              <View style={styles.liveDot} />
              <Txt variant="small" style={{ fontWeight: '700' }}>Preview</Txt>
            </Pressable>
          ) : null}
          <Pressable accessibilityRole="button" accessibilityLabel={props.action} hitSlop={6} onPress={props.onPress}
            style={({ pressed }) => [styles.pill, props.quiet ? styles.quietPill : styles.goPill, pressed && { opacity: 0.8 }]}>
            <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800', color: ink }}>{props.action}</Txt>
            <View style={{ transform: [{ rotate: '180deg' }] }}><Icon name="back" color={ink} size={13} strokeWidth={2.6} /></View>
          </Pressable>
        </View>
      </Pressable>
      <TablePreviewSheet table={preview ? t : null} action={props.action} onClose={() => setPreview(false)} onGo={() => { setPreview(false); props.onPress(); }} />
    </>
  );
}

/** A table in the lobby. Tapping it opens the table, where a seat can be taken. */
export function TableCard(props: { table: TableSummary; friends?: Friend[]; mine?: boolean; canPreview?: boolean }) {
  const t = props.table;
  const full = t.seated >= t.config.seats;
  return (
    <TableListCard testID={`table-card-${t.id}`} previewTestID={`preview-${t.id}`} table={fromSummary(t)} friends={props.friends}
      canPreview={props.canPreview} action={props.mine ? 'Back to my seat' : full ? 'Watch' : 'Join'} quiet={props.mine || full}
      onPress={() => router.push(`/table/${t.id}`)} />
  );
}

/**
 * A table playing live in a popout. This is the table itself, not a sketch of it: the same felt,
 * seats, avatars, cards, chips and motion as the table screen, in the same theme, showing exactly
 * what this viewer would see on opening the table.
 */
export function TablePreviewSheet(props: { table: CardTable | null; action: string; onClose: () => void; onGo: () => void }) {
  const t = props.table;
  const view = useLiveTable(t?.id ?? '', !!t);
  const screen = useWindowDimensions();
  // The shape the table has on the table screen: upright, as wide as the sheet, and never so tall that the button leaves the screen.
  const width = Math.min(screen.width - 2 * space.lg, 420);
  const height = Math.round(Math.min(width * 1.45, screen.height * 0.57));
  return (
    <Sheet visible={!!t} title={t?.name ?? ''} onClose={props.onClose}>
      {t ? (
        <View style={{ alignItems: 'center' }}>
          <View style={{ width, height }}>
            <ScaledFelt testID="table-preview" view={view} width={width} height={height} />
            {view ? (
              <View style={styles.live}><View style={styles.liveDot} /><Txt variant="tiny" style={{ color: '#fff', fontWeight: '800' }}>LIVE</Txt></View>
            ) : (
              <View style={styles.opening} pointerEvents="none"><Txt tone="dim">Opening the table…</Txt></View>
            )}
          </View>
          <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>{t.game} · {stakeLabel(t)} · {seatsLabel(t.seats)}</Txt>
          <Button testID="table-preview-go" label={props.action} style={{ alignSelf: 'stretch', marginTop: space.sm }} onPress={props.onGo} />
        </View>
      ) : null}
    </Sheet>
  );
}

/**
 * A table you are sitting at, as a plain row that keeps itself up to date: your cards, your chips,
 * the pot, and whether it is your turn. Preview opens the table playing live in a popout; a tap
 * anywhere else goes back to your seat.
 */
export function MyTableCard(props: { table: TableSummary; live: boolean; friends?: Friend[] }) {
  const t = props.table;
  const [preview, setPreview] = useState(false);
  const view = useLiveTable(t.id, props.live);
  const me = view?.me ?? null;
  const seat = me ? view!.seats.find((s) => s.seat === me.seat) ?? null : null;
  const hand = view?.hand ?? null;
  const myTurn = !!me?.legal;
  const inHand = !!me && me.holeCards.length > 0 && !!hand && !hand.winners;
  const status = myTurn ? 'Your turn' : seat?.status === 'sittingOut' ? 'Sitting out' : inHand ? 'In the hand' : seat?.waiting ? 'Waiting for the big blind' : 'Between hands';
  const go = () => router.push(`/table/${t.id}`);
  return (
    <>
      <Pressable testID={`table-card-${t.id}`} accessibilityRole="button" accessibilityLabel={`${t.config.name}, ${status}. Back to my seat.`} onPress={go}
        style={({ pressed }) => [styles.mine, myTurn && { borderColor: colors.accent, borderWidth: 2 }, pressed && { backgroundColor: colors.surfaceRaised }]}>
        <Row gap={space.md}>
          <View style={styles.myCards}>
            {me && me.holeCards.length > 0
              ? me.holeCards.map((card, i) => <View key={card} style={{ marginLeft: i === 0 ? 0 : -10 }}><PlayingCard card={card} width={me.holeCards.length > 2 ? 24 : 30} /></View>)
              : <Txt variant="tiny" tone="faint">No cards</Txt>}
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Row between>
              <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{t.config.name}</Txt>
              <View style={[styles.status, myTurn && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                <Txt testID={`my-table-status-${t.id}`} variant="tiny" style={{ fontWeight: '800', color: myTurn ? colors.onAccent : colors.textDim }}>{status.toUpperCase()}</Txt>
              </View>
            </Row>
            <Txt variant="small" tone="dim" numberOfLines={1}>{t.config.game} · {stakeLabel(t.config)} · {seatsLabel(t.config.seats)} · {view ? view.seats.filter((s) => s.user).length : t.seated}/{t.config.seats}</Txt>
            <Row gap={space.md} style={{ marginTop: 2 }}>
              <Txt variant="small" numberOfLines={1}>Stack <Txt variant="small" tone="positive" style={{ fontWeight: '800' }}>{formatCents(seat?.stack ?? 0)}</Txt></Txt>
              {hand && hand.totalPot > 0 ? <Txt variant="small" numberOfLines={1}>Pot <Txt variant="small" tone="positive" style={{ fontWeight: '800' }}>{formatCents(hand.totalPot)}</Txt></Txt> : null}
            </Row>
          </View>
        </Row>
        <Row style={{ marginTop: space.sm }}>
          <Button testID={`preview-${t.id}`} small kind="secondary" label="Preview" style={{ flex: 1 }} onPress={() => setPreview(true)} />
          <Button small label="Back to my seat" style={{ flex: 1.6 }} onPress={go} />
        </Row>
      </Pressable>
      <TablePreviewSheet table={preview ? fromSummary(t) : null} action="Back to my seat" onClose={() => setPreview(false)} onGo={() => { setPreview(false); go(); }} />
    </>
  );
}

const styles = StyleSheet.create({
  mine: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.sm },
  myCards: { width: 54, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  status: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 2 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.sm },
  blinds: { fontWeight: '800', fontSize: 17 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 10 },
  face: { borderRadius: 13, borderWidth: 1.5, borderColor: colors.surface },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 14, borderRadius: radius.pill },
  previewPill: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  goPill: { backgroundColor: colors.accent, paddingRight: 10 },
  quietPill: { borderWidth: 1.5, borderColor: colors.accent, paddingRight: 10 },
  seatDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: colors.textFaint },
  live: { position: 'absolute', top: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.negative },
  opening: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
