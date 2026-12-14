import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { TableView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { ScaledFelt } from '@/components/table/ScaledFelt';
import { Txt } from '@/components/ui';
import { STATE_LABEL, needsMe, seatState, secondsLeft } from '@/lib/multiTable';
import { colors, radius, space } from '@/theme';

/** A table to show a tab or a tile for. The name and blinds come from the lobby, so they are there before the live view is. */
export interface TabTable { id: string; name: string; game: string; smallBlind: number; bigBlind: number; seats: number }

function statusText(view: TableView | undefined, now: number, short = false): string {
  const left = secondsLeft(view, now);
  return left === null ? STATE_LABEL[seatState(view)] : `${short ? 'Turn' : 'Your turn'} · ${left}s`;
}

/**
 * The tables you are playing, along the top of the table screen. One tap brings a table to the
 * front. A table that is waiting on you is filled in and counts down. At the right: one table at
 * a time, or all of them on one page.
 */
export function TableTabs(props: {
  tabs: TabTable[]; views: Record<string, TableView | undefined>; currentId: string; now: number;
  onSwitch: (id: string) => void; all: boolean; onToggleAll: () => void;
}) {
  // Two tabs have room for your cards. Three share the row with less to say each.
  const tight = props.tabs.length > 2;
  return (
    <View style={styles.bar} testID="table-tabs">
      {props.tabs.map((t) => {
        const view = props.views[t.id];
        const waiting = needsMe(view);
        const current = t.id === props.currentId;
        const cards = tight ? [] : view?.me?.holeCards ?? [];
        const ink = waiting ? colors.onAccent : colors.text;
        return (
          <Pressable key={t.id} testID={`tab-${t.id}`} accessibilityRole="tab" accessibilityState={{ selected: current }}
            accessibilityLabel={`${t.name}, ${statusText(view, props.now)}`} onPress={() => props.onSwitch(t.id)}
            style={[styles.tab, current && { borderColor: colors.accent }, waiting && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
            {cards.length > 0 ? (
              <View style={{ flexDirection: 'row' }}>
                {cards.map((card, i) => <View key={card} style={{ marginLeft: i === 0 ? 0 : -7 }}><PlayingCard card={card} width={17} /></View>)}
              </View>
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt variant="tiny" numberOfLines={1} style={{ fontWeight: '800', color: ink }}>{t.name}</Txt>
              <Txt testID={`tab-status-${t.id}`} variant="tiny" numberOfLines={1} style={{ color: waiting ? colors.onAccent : colors.textDim }}>{statusText(view, props.now, tight)}</Txt>
            </View>
          </Pressable>
        );
      })}
      <Pressable testID="tabs-layout" accessibilityRole="button" accessibilityLabel={props.all ? 'Show one table' : 'Show all tables on one page'} onPress={props.onToggleAll}
        style={[styles.layout, props.all && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
        {/* Two small tables, one over the other: all of them on one page. */}
        <View style={{ gap: 2 }}>
          <View style={[styles.glyph, { backgroundColor: props.all ? colors.onAccent : colors.text }]} />
          <View style={[styles.glyph, { backgroundColor: props.all ? colors.onAccent : colors.text }]} />
        </View>
        <Txt variant="tiny" style={{ fontWeight: '800', color: props.all ? colors.onAccent : colors.text }}>All</Txt>
      </Pressable>
    </View>
  );
}

/** One table of several on the same page: the real table drawn small on the left, and what you hold there on the right. */
function Tile(props: { table: TabTable; view: TableView | undefined; current: boolean; now: number; onPress: () => void }) {
  const { table, view } = props;
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const waiting = needsMe(view);
  const me = view?.me ?? null;
  const seat = me ? view!.seats.find((s) => s.seat === me.seat) : null;
  const folded = seatState(view) === 'folded';
  // The table keeps the upright shape it has in the game, as tall as the tile and never more than three fifths of its width.
  const boxHeight = size ? Math.max(0, size.height - 16) : 0;
  const boxWidth = size ? Math.round(Math.min(boxHeight * 0.78, size.width * 0.6)) : 0;
  return (
    <Pressable testID={`tile-${table.id}`} accessibilityRole="button" accessibilityState={{ selected: props.current }}
      accessibilityLabel={`${table.name}, ${statusText(view, props.now)}`} onPress={props.onPress}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
      style={[styles.tile, waiting && { borderColor: colors.accent, borderStyle: 'dashed' }, props.current && { borderColor: colors.accent, borderStyle: 'solid', backgroundColor: colors.surfaceRaised }]}>
      {boxWidth > 0 ? <ScaledFelt view={view} width={boxWidth} height={boxHeight} /> : null}
      <View style={styles.tileSide}>
        <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800' }}>{table.name}</Txt>
        <Txt variant="tiny" tone="dim" numberOfLines={1}>{formatCents(table.smallBlind)}/{formatCents(table.bigBlind)} · {table.game}</Txt>
        <View style={{ flexDirection: 'row', marginTop: space.xs, minHeight: 42, alignItems: 'center' }}>
          {me && me.holeCards.length > 0
            ? me.holeCards.map((card, i) => <View key={card} style={{ marginLeft: i === 0 ? 0 : -10 }}><PlayingCard card={card} width={me.holeCards.length > 2 ? 25 : 30} dimmed={folded} /></View>)
            : <Txt variant="tiny" tone="faint">{me ? 'No cards' : 'Not seated'}</Txt>}
        </View>
        {me?.handStrength && !folded ? <Txt variant="tiny" tone="accent" numberOfLines={1} style={{ fontWeight: '800' }}>{me.handStrength}</Txt> : null}
        {seat ? <Txt variant="tiny" tone="dim" numberOfLines={1}>Stack {formatCents(seat.stack)}</Txt> : null}
        {me?.legal?.canCall ? <Txt testID={`tile-call-${table.id}`} variant="tiny" numberOfLines={1} style={{ fontWeight: '800' }}>{formatCents(me.legal.callAmount)} to call</Txt> : null}
        <View style={{ flex: 1 }} />
        <View style={[styles.state, waiting && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
          <Txt testID={`tile-status-${table.id}`} variant="tiny" numberOfLines={1} style={{ fontWeight: '800', color: waiting ? colors.onAccent : colors.textDim }}>
            {statusText(view, props.now).toUpperCase()}
          </Txt>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * All your tables on one page: stacked on a phone, side by side on a wide screen. The one with
 * the lit frame is the one the buttons under the page act on; tap another to bring it forward.
 */
export function TableTiles(props: { tabs: TabTable[]; views: Record<string, TableView | undefined>; currentId: string; now: number; onSwitch: (id: string) => void }) {
  const wide = useWindowDimensions().width >= 760;
  return (
    <View testID="table-tiles" style={[styles.tiles, wide && { flexDirection: 'row' }]}>
      {props.tabs.map((t) => (
        <Tile key={t.id} table={t} view={props.views[t.id]} current={t.id === props.currentId} now={props.now} onPress={() => props.onSwitch(t.id)} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'stretch', gap: 6, paddingHorizontal: space.md, paddingBottom: space.xs },
  tab: {
    flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 42, paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.border,
  },
  layout: {
    width: 46, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.md,
    backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.border,
  },
  glyph: { width: 16, height: 6, borderRadius: 2 },
  tiles: { flex: 1, padding: space.sm, gap: space.sm },
  tile: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: 6, borderRadius: radius.lg, backgroundColor: colors.surface,
    borderWidth: 2, borderColor: colors.border, overflow: 'hidden',
  },
  tileSide: { flex: 1, minWidth: 0, alignSelf: 'stretch', paddingVertical: 2 },
  state: { alignSelf: 'flex-start', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 2 },
});
