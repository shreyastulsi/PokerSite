import { memo, useEffect, useMemo, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import type { Card, TableView } from '@poker/protocol';
import { Person } from '@/components/Person';
import type { AvatarUser } from '@/components/ui';
import { lookOf } from '@/lib/look';
import { emptyMiniTable, miniTable, shortMoney, type MiniSeat } from '@/lib/miniTable';
import { subscribeTable } from '@/lib/socket';
import { useStore } from '@/lib/store';
import { colors, themeName } from '@/theme';

/**
 * Follows a table while `on` is true and gives back what a watcher sees of it. Nothing is asked
 * of the server while `on` is false, and null comes back until the first view arrives or when
 * the table may not be watched (a group the viewer has not joined).
 */
export function useLiveTable(tableId: string, on: boolean): TableView | null {
  useEffect(() => (on ? subscribeTable(tableId) : undefined), [tableId, on]);
  return useStore((s) => (on ? s.tables[tableId] ?? null : null));
}

const SUIT: Record<string, { glyph: string; color: string }> = {
  s: { glyph: '♠', color: colors.card.spades }, h: { glyph: '♥', color: colors.card.hearts },
  d: { glyph: '♦', color: colors.card.diamonds }, c: { glyph: '♣', color: colors.card.clubs },
};

/** A board card small enough to sit five across on a table the size of a thumb. */
function TinyCard(props: { card: Card }) {
  const suit = SUIT[props.card.slice(-1)] ?? SUIT.s!;
  const rank = props.card.slice(0, -1) === 'T' ? '10' : props.card.slice(0, -1);
  return (
    <View style={styles.card}>
      <Text allowFontScaling={false} style={[styles.cardText, { color: suit.color }]}>{rank}</Text>
      <Text allowFontScaling={false} style={[styles.cardSuit, { color: suit.color }]}>{suit.glyph}</Text>
    </View>
  );
}

/** A head is the costly part to draw, and it never changes while a table plays, so it is drawn once per player. */
const Head = memo(function Head(props: { user: AvatarUser; size: number; glad: boolean }) {
  return <Person look={lookOf(props.user)} size={props.size} expression={props.glad ? 'happy' : 'neutral'} />;
}, (a, b) => a.size === b.size && a.glad === b.glad && a.user.id === b.user.id && a.user.look === b.user.look && a.user.displayName === b.user.displayName);

/** The ring round whoever is to act breathes, so the eye finds where the game is. */
function Pulse(props: { on: boolean }) {
  const glow = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!props.on) { glow.setValue(0); return; }
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [props.on, glow]);
  return <Animated.View pointerEvents="none" style={[styles.pulse, { opacity: glow }]} />;
}

function Seat(props: { seat: MiniSeat; width: number; height: number; head: number; still: boolean }) {
  const { seat, head } = props;
  const boxWidth = 52;
  const left = seat.x * props.width - boxWidth / 2;
  if (!seat.user) {
    return <View style={[styles.empty, { left: seat.x * props.width - 15, top: seat.y * props.height - 7 }]} />;
  }
  const boxHeight = head * 1.1 - 6 + 22;
  const tagColor = seat.tagKind === 'quiet' ? colors.accent : colors.table.stack;
  return (
    <View style={{ position: 'absolute', left, top: seat.y * props.height - boxHeight / 2 - 2, width: boxWidth, alignItems: 'center', opacity: seat.faded ? 0.42 : 1 }}>
      <View style={{ marginBottom: -6 }}><Head user={seat.user} size={head} glad={seat.tagKind === 'win'} /></View>
      <View style={[styles.plate, seat.acting && { borderColor: colors.table.plateActive }]}>
        {seat.acting && !props.still ? <Pulse on /> : null}
        <Text allowFontScaling={false} numberOfLines={1} style={styles.name}>{seat.user.displayName}</Text>
        <Text allowFontScaling={false} numberOfLines={1} style={styles.stack}>{shortMoney(seat.stack)}</Text>
      </View>
      {seat.tag ? (
        <View style={[styles.tag, { backgroundColor: tagColor }]}>
          <Text allowFontScaling={false} numberOfLines={1} style={styles.tagText}>{seat.tag}</Text>
        </View>
      ) : null}
    </View>
  );
}

/**
 * A table drawn small: every seat with its player's head, name and chips, the board, the pot, and
 * the last thing each player did. With a live `view` it moves as the game does. Without one it is
 * an empty table with the right number of seats.
 */
export function MiniTable(props: {
  view: TableView | null; seats: number; width: number; height: number; testID?: string;
  /** Draws the same table larger, for the preview popout and the tiles of the all-tables view. */
  scale?: number;
}) {
  const { view, width, height } = props;
  const scale = props.scale ?? 1;
  const still = useStore((s) => s.motion === 'off');
  const mini = useMemo(() => (view ? miniTable(view) : emptyMiniTable(props.seats)), [view, props.seats]);
  const head = mini.seats.length > 6 ? 19 : 23;
  const table = (
    <View testID={props.testID} accessibilityLabel={view ? `Live table, pot ${shortMoney(mini.pot)}` : 'Table'} style={[styles.frame, { width, height }]}>
      <View style={styles.felt} />
      <View style={styles.middle} pointerEvents="none">
        {mini.pot > 0 ? (
          <View style={styles.pot}><Text allowFontScaling={false} style={styles.potText}>{shortMoney(mini.pot)}</Text></View>
        ) : null}
        {mini.board.length > 0 ? (
          <View style={{ flexDirection: 'row', gap: 2 }}>{mini.board.map((card) => <TinyCard key={card} card={card} />)}</View>
        ) : null}
      </View>
      {mini.seats.map((seat) => <Seat key={seat.seat} seat={seat} width={width} height={height} head={head} still={still} />)}
      {mini.live ? (
        <View style={styles.live}>
          <View style={styles.liveDot} />
          <Text allowFontScaling={false} style={styles.liveText}>LIVE</Text>
        </View>
      ) : null}
    </View>
  );
  if (scale === 1) return table;
  // Drawn at its own size and scaled as one picture, so every label keeps its place.
  return (
    <View style={{ width: width * scale, height: height * scale }}>
      <View style={{ position: 'absolute', left: (width * scale - width) / 2, top: (height * scale - height) / 2, transform: [{ scale }] }}>{table}</View>
    </View>
  );
}

const dark = themeName === 'dark';
const styles = StyleSheet.create({
  frame: { borderRadius: 14, overflow: 'hidden', backgroundColor: dark ? colors.surfaceSunken : colors.surfaceRaised },
  felt: {
    position: 'absolute', left: '11%', right: '11%', top: '14%', bottom: '14%', borderRadius: 999,
    backgroundColor: colors.table.felt, borderWidth: 3, borderColor: colors.table.rail,
  },
  middle: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 3 },
  pot: { backgroundColor: colors.table.plate, borderWidth: 1, borderColor: colors.table.stack, borderRadius: 8, paddingHorizontal: 6 },
  potText: { fontSize: 9, lineHeight: 13, fontWeight: '800', color: colors.table.stack },
  card: { width: 14, height: 20, borderRadius: 2.5, backgroundColor: colors.card.face, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.card.edge, alignItems: 'center', justifyContent: 'center' },
  cardText: { fontSize: 8, lineHeight: 9, fontWeight: '800' },
  cardSuit: { fontSize: 7.5, lineHeight: 8.5 },
  empty: { position: 'absolute', width: 30, height: 14, borderRadius: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.table.plateBorder, opacity: 0.45 },
  plate: { minWidth: 38, maxWidth: 52, alignItems: 'center', backgroundColor: colors.table.plate, borderWidth: 1.2, borderColor: colors.table.plateBorder, borderRadius: 6, paddingHorizontal: 4, paddingBottom: 1 },
  pulse: { position: 'absolute', left: -3, right: -3, top: -3, bottom: -3, borderRadius: 8, borderWidth: 2, borderColor: colors.table.plateActive },
  name: { fontSize: 7.5, lineHeight: 9, fontWeight: '600', color: dark ? colors.textDim : colors.text },
  stack: { fontSize: 8.5, lineHeight: 10, fontWeight: '800', color: colors.table.stack },
  tag: { marginTop: -2, borderRadius: 6, paddingHorizontal: 4 },
  tagText: { fontSize: 6.5, lineHeight: 9, fontWeight: '800', letterSpacing: 0.2, color: dark ? colors.onAccent : colors.card.face },
  live: { position: 'absolute', left: 6, top: 6, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: colors.table.plate, borderRadius: 8, paddingHorizontal: 6 },
  liveDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.negative },
  liveText: { fontSize: 8, lineHeight: 13, fontWeight: '800', letterSpacing: 0.5, color: colors.negative },
});
