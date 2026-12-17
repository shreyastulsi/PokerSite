import { useEffect, useState } from 'react';
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable, Me, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Sheet } from '@/components/Sheet';
import { ScaledFelt } from '@/components/table/ScaledFelt';
import { Icon } from '@/components/Icons';
import { Avatar, Button, GlassFace, Row, Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { seatIssue } from '@/lib/lake';
import { useStore } from '@/lib/store';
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

/** How many friends' faces a card shows before it counts the rest. */
const FACES = 3;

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
 * One table in a list, in two lines: what the game is and how full it is, then which friends are
 * there beside the two things to do. Nothing of the game itself is drawn here. The eye opens the
 * table playing live in a popout; the other button, or a tap anywhere else on the card, goes to
 * the table.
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
  return (
    <>
      {/* On web only the two child controls are buttons. HTML forbids a button inside another button. */}
      <Pressable testID={props.testID} accessibilityRole={Platform.OS === 'web' ? undefined : 'button'}
        accessibilityLabel={`${t.name}, ${t.game} ${stakeLabel(t)}, ${t.seated} of ${t.seats} seated. ${props.action}`}
        onPress={props.onPress} style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }]}>
        <Row between style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="h3" numberOfLines={2}>{t.name}</Txt>
            <Txt variant="small" tone="dim" style={[{ marginTop: 2 }, t.seats === 9 && { fontSize: 12, letterSpacing: -0.2 }]}>
              {t.game} · {seatsLabel(t.seats)}{t.buyIn ? ` · Buy-in ${formatCents(t.buyIn.min)}–${formatCents(t.buyIn.max)}` : ''}
            </Txt>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Txt tone="accent" style={styles.blinds} numberOfLines={1}>{stakeLabel(t)}</Txt>
            <Row gap={6} style={{ marginTop: 5 }}>
              <SeatDots seats={t.seats} seated={t.seated} />
              <Txt variant="tiny" tone="dim" style={{ fontWeight: '700' }}>{open > 0 ? `${open} open` : 'Full'}</Txt>
            </Row>
          </View>
        </Row>
        {/* One line under that: who is there on the left, the two things to do on the right. */}
        <Row between gap={space.sm} style={{ marginTop: space.sm }}>
          {friends.length > 0 ? (
            <Row gap={space.sm} style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row' }}>
                {friends.slice(0, FACES).map((f, i) => (
                  <View key={f.user.id} style={[styles.face, { marginLeft: i === 0 ? 0 : -12, zIndex: FACES - i }]}><Avatar user={f.user} size={36} /></View>
                ))}
              </View>
              <Txt variant="small" numberOfLines={1} style={{ flex: 1, fontWeight: '700' }}>
                {friends.length === 1 ? friends[0]!.user.displayName : friends.length > FACES ? `+${friends.length - FACES}` : `${friends.length} friends`}
              </Txt>
            </Row>
          ) : <Txt variant="small" tone="faint" numberOfLines={1} style={{ flex: 1 }}>{t.groupName}</Txt>}
          <Row gap={space.sm}>
            {props.canPreview !== false ? (
              <Pressable testID={props.previewTestID} accessibilityRole="button" accessibilityLabel={`Preview ${t.name}`} hitSlop={6}
                onPress={() => setPreview(true)} style={({ pressed }) => [styles.eye, pressed && { transform: [{ scale: 0.94 }] }]}>
                {({ pressed }) => <><GlassFace pressed={pressed} /><Icon name="eye" color={colors.text} size={18} strokeWidth={2.2} /></>}
              </Pressable>
            ) : null}
            <Button small kind={props.quiet ? 'secondary' : 'primary'} label={props.action} style={styles.go} onPress={props.onPress} />
          </Row>
        </Row>
      </Pressable>
      <TablePreviewSheet table={preview ? t : null} action={props.action} onClose={() => setPreview(false)} onGo={() => { setPreview(false); props.onPress(); }} />
    </>
  );
}

/** A table in the lobby. Tapping it opens the table, where a seat can be taken. */
export function TableCard(props: {
  table: TableSummary; friends?: Friend[]; mine?: boolean; canPreview?: boolean;
  /** What "Join" does where a table is added without leaving the one in front. Left out, the table opens. A full table is not offered there. */
  onOpen?: () => void;
}) {
  const t = props.table;
  const full = t.seated >= t.config.seats;
  return (
    <TableListCard testID={`table-card-${t.id}`} previewTestID={`preview-${t.id}`} table={fromSummary(t)} friends={props.friends}
      canPreview={props.canPreview} action={props.mine ? 'Back to my seat' : full ? (props.onOpen ? 'Full' : 'Watch') : 'Join'} quiet={props.mine || full}
      onPress={props.onOpen ? () => { if (!full) props.onOpen!(); } : () => router.push(`/table/${t.id}`)} />
  );
}

/**
 * A table playing live in a popout. This is the table itself, not a sketch of it: the same felt,
 * seats, avatars, cards, chips and motion as the table screen, in the same theme, showing exactly
 * what this viewer would see on opening the table.
 */
interface PreviewProps {
  table: CardTable;
  action: string;
  onGo: () => void;
  active?: boolean;
  notice?: string;
  hasBackLink?: boolean;
  rules?: string;
  resolve?: { label: string; onPress: () => void };
}

export function TablePreviewSheet(props: { table: CardTable | null; action: string; onClose: () => void; onGo: () => void }) {
  const t = props.table;
  return (
    <Sheet visible={!!t} title={t?.name ?? ''} onClose={props.onClose}>
      {t && <TablePreview key={t.id} table={t} action={props.action} onGo={props.onGo} />}
    </Sheet>
  );
}

export function GamePreview({ table, me, mine, active, onClose, hasBackLink }: {
  table: TableSummary; me: Me; mine: boolean; active: boolean; onClose: () => void; hasBackLink?: boolean;
}) {
  const available = table.seated < table.config.seats;
  const issue = !mine && available ? seatIssue(me, table.config.minBuyIn) : null;
  const route = issue?.route;
  const c = table.config;
  const rules = [
    c.straddle && 'Straddle',
    c.bombPot.enabled && ('Bomb pot every ' + c.bombPot.everyHands + ' hands'),
    c.ante && ('Ante ' + formatCents(c.ante)),
    c.runItTwice === 'off' ? '' : 'Run it twice',
  ].filter(Boolean).join(' / ');
  return (
    <TablePreview key={table.id} table={fromSummary(table)} active={active} hasBackLink={hasBackLink}
      rules={rules} notice={issue?.text}
      resolve={route ? {
        label: route === '/location' ? 'Location' : 'Wallet',
        onPress: () => { onClose(); router.push(route); },
      } : undefined}
      action={mine ? 'Back to my seat' : !available || issue ? 'Watch' : 'Join table'}
      onGo={() => { onClose(); router.push(`/table/${table.id}`); }} />
  );
}

function PreviewOpening() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 6000);
    return () => clearTimeout(timer);
  }, []);
  return <Txt tone="dim">{slow ? 'Preview unavailable' : 'Opening the table…'}</Txt>;
}

// The lobby and the friends grid share this same live renderer. Mount only
// for the selected table. Floor chairs and previews share a counted subscription.
function TablePreview({ table: t, action, onGo, active = true, notice, rules, resolve, hasBackLink }: PreviewProps) {
  const view = useLiveTable(t.id, active);
  const connected = useStore(s => s.connected);
  const closed = view?.status === 'closed';
  const status = !connected ? 'Reconnecting…' : closed ? 'Table closed' : null;
  const screen = useWindowDimensions();
  const width = Math.min(screen.width - 2 * space.lg, 420);
  // Reserve space for the controls in the 80%-height sheet, including the
  // return link and eligibility notice when previewing a friend's game.
  const chrome = 180 + (rules ? 22 : 0) + (hasBackLink ? 36 : 0) + (notice ? 28 : 0);
  const height = Math.round(Math.min(width * 1.45, screen.height * 0.57, Math.max(215, screen.height * 0.8 - chrome)));
  return (
    <View style={{ alignItems: 'center' }}>
      <View style={{ width, height }}>
        <ScaledFelt testID="table-preview" view={closed ? null : view?.me ? { ...view, me: null } : view} width={width} height={height} />
        {view && !closed ? (
          <View testID="preview-live" style={styles.live}><View style={styles.liveDot} /><Txt variant="tiny" style={{ color: '#fff', fontWeight: '800' }}>LIVE</Txt></View>
        ) : (
          <View style={styles.opening} pointerEvents="none">
            {status ? <Txt tone="dim">{status}</Txt> : <PreviewOpening />}
          </View>
        )}
      </View>
      <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
        {t.game === 'PLO4' ? 'PLO' : t.game} · {stakeLabel(t)} · {seatsLabel(t.seats)}
        {t.buyIn ? ` · Buy-in ${formatCents(t.buyIn.min)}–${formatCents(t.buyIn.max)}` : ''}
      </Txt>
      {!!rules && <Txt variant="small" tone="dim" center>{rules}</Txt>}
      {notice && <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>{notice}</Txt>}
      <Row style={{ alignSelf: 'stretch', marginTop: space.sm }}>
        {resolve && <Button kind="secondary" label={resolve.label} onPress={resolve.onPress} />}
        <Button testID="table-preview-go" disabled={closed} label={action} style={{ flex: 1 }} onPress={onGo} />
      </Row>
    </View>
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
  const status = myTurn ? 'Your turn' : seat?.status === 'sittingOut' ? 'Sitting out' : inHand ? 'In the hand' : seat?.waiting ? (seat.waitingForBigBlind ? 'Waiting for the big blind' : 'In the next hand') : 'Between hands';
  const go = () => router.push(`/table/${t.id}`);
  return (
    <>
      <Pressable testID={`table-card-${t.id}`} accessibilityRole={Platform.OS === 'web' ? undefined : 'button'} accessibilityLabel={`${t.config.name}, ${status}. Back to my seat.`} onPress={go}
        style={({ pressed }) => [styles.mine, myTurn && { borderColor: colors.accent, borderWidth: 2 }, pressed && { backgroundColor: colors.surfaceRaised }]}>
        <Row gap={space.md}>
          {/* My cards there, only while I hold some. With none, the name starts at the edge like every other table card. */}
          {me && me.holeCards.length > 0 ? (
            <View style={styles.myCards} testID={`my-table-cards-${t.id}`}>
              {me.holeCards.map((card, i) => <View key={card} style={{ marginLeft: i === 0 ? 0 : -10 }}><PlayingCard card={card} width={me.holeCards.length > 2 ? 24 : 30} /></View>)}
            </View>
          ) : null}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Row between>
              <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{t.config.name}</Txt>
              <View style={[styles.status, myTurn && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
                <Txt testID={`my-table-status-${t.id}`} variant="tiny" style={{ fontWeight: '800', color: myTurn ? colors.onAccent : colors.textDim }}>{status.toUpperCase()}</Txt>
              </View>
            </Row>
            <Txt variant="small" tone="dim" numberOfLines={1} style={{ marginTop: 2 }}>{t.config.game} · {stakeLabel(t.config)} · {seatsLabel(t.config.seats)} · {view ? view.seats.filter((s) => s.user).length : t.seated}/{t.config.seats}</Txt>
          </View>
        </Row>
        {/* One line under that: my chips and the pot on the left, the two things to do on the right. */}
        <Row between gap={space.sm} style={{ marginTop: space.sm }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt variant="tiny" tone="dim" numberOfLines={1}>Stack</Txt>
            <Txt tone="positive" numberOfLines={1} style={{ fontWeight: '800' }}>
              {formatCents(seat?.stack ?? 0)}
              {hand && hand.totalPot > 0 ? <Txt variant="small" tone="dim">{'  ·  Pot '}<Txt variant="small" tone="positive" style={{ fontWeight: '800' }}>{formatCents(hand.totalPot)}</Txt></Txt> : null}
            </Txt>
          </View>
          <Pressable testID={`preview-${t.id}`} accessibilityRole="button" accessibilityLabel={`Preview ${t.config.name}`} hitSlop={6}
            onPress={() => setPreview(true)} style={({ pressed }) => [styles.eye, pressed && { transform: [{ scale: 0.94 }] }]}>
            {({ pressed }) => <><GlassFace pressed={pressed} /><Icon name="eye" color={colors.text} size={18} strokeWidth={2.2} /></>}
          </Pressable>
          <Button small label="Back to my seat" style={styles.go} onPress={go} />
        </Row>
      </Pressable>
      <TablePreviewSheet table={preview ? fromSummary(t) : null} action="Back to my seat" onClose={() => setPreview(false)} onGo={() => { setPreview(false); go(); }} />
    </>
  );
}

const GLASS = alpha(colors.surface, 0.82);

const styles = StyleSheet.create({
  // A little see-through, so the snow or the stars behind the page pass under the cards.
  mine: { backgroundColor: GLASS, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.sm },
  myCards: { width: 54, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  status: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 2 },
  card: { backgroundColor: GLASS, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.sm },
  blinds: { fontWeight: '800', fontSize: 17 },
  // A friend's face on a card, with an edge in the card's colour so overlapping faces stay apart.
  face: { borderRadius: 20, borderWidth: 2, borderColor: colors.surface },
  // Preview: a round glass button with an eye, small beside the one that takes you to the table.
  eye: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  go: { minWidth: 92, paddingHorizontal: space.lg },
  seatDot: { width: 9, height: 9, borderRadius: 5, borderWidth: 1.5, borderColor: colors.textFaint },
  live: { position: 'absolute', top: 8, left: 8, flexDirection: 'row', alignItems: 'center', gap: 5, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.negative },
  opening: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
});
