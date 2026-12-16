import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { PlayerAction, TableView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Icon } from '@/components/Icons';
import { ACTION_ROW_COMPACT, ActionRow, RaisePanel, useRaise } from '@/components/table/Controls';
import { FeltPicture } from '@/components/table/ScaledFelt';
import { Button, Txt } from '@/components/ui';
import { STATE_LABEL, needsMe, seatState, secondsLeft, type SeatState } from '@/lib/multiTable';
import { NO_OFFER, type Queued } from '@/lib/preAction';
import { useRunOut } from '@/lib/runOut';
import { useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** A table to show a tab or a half for. The name and blinds come from the lobby, so they are there before the live view is. */
export interface TabTable { id: string; name: string; game: string; smallBlind: number; bigBlind: number; seats: number }

function statusText(view: TableView | undefined, now: number, short = false): string {
  const left = secondsLeft(view, now);
  return left === null ? STATE_LABEL[seatState(view)] : `${short ? 'Turn' : 'Your turn'} · ${left}s`;
}

/**
 * The tables you are playing, along the top of the table screen. One tap brings a table to the
 * front. A table that is waiting on you is filled in and counts down. At the right: one table at
 * a time, or two of them on one page.
 */
export function TableTabs(props: {
  tabs: TabTable[]; views: Record<string, TableView | undefined>; currentId: string; now: number;
  onSwitch: (id: string) => void;
  /** Puts two tables on one page. Left out when there is only one table to show. */
  onShowTwo?: () => void;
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
      {props.onShowTwo ? <LayoutToggle all={false} onToggle={props.onShowTwo} tall /> : null}
    </View>
  );
}

/** The few words a half has room for beside its table's name. */
const SHORT: Record<SeatState, string> = {
  turn: 'YOUR TURN', choose: 'ONCE OR TWICE?', hand: 'IN THE HAND', folded: 'FOLDED', between: 'BETWEEN HANDS',
  next: 'NEXT HAND', waiting: 'BIG BLIND', sittingOut: 'SITTING OUT', watching: 'WATCHING',
};
function pillText(view: TableView | undefined, now: number): string {
  const left = secondsLeft(view, now);
  return left === null ? SHORT[seatState(view)] : `YOUR TURN · ${left}s`;
}

/** The colour that marks each of my tables: its dot, and its frame when it is waiting on me. */
const tint = (index: number): string => [colors.accent, colors.admin, colors.positive][index % 3]!;

/** What the halves ask of the screen. Every one names its table, so a tap at one table can never act at another. */
export interface HalfHandlers {
  onAction: (tableId: string, action: PlayerAction) => void;
  onKeep: (tableId: string, kind: Queued['kind'], amount: number) => void;
  onLetGo: (tableId: string) => void;
  onRunItTwice: (tableId: string, accept: boolean) => void;
  onSitIn: (tableId: string) => void;
  onMenu: (tableId: string) => void;
}

/**
 * One of two tables sharing the page: the real table drawn to fill its half, and under it my
 * cards and that table's own buttons. Raise opens that table's own sizing panel over the bottom
 * of its half.
 */
function Half(props: {
  table: TabTable; view: TableView | undefined; color: string; now: number; kept: Queued | null; busy: boolean; inBigBlinds: boolean;
  /** Until then the buttons take no tap: this table has just been put in this place. */
  guardUntil: number;
  handlers: HalfHandlers;
}) {
  const { table, handlers } = props;
  const config = useStore((s) => s.config);
  const shown = useRunOut(props.view, config?.runOut);
  const raise = useRaise(shown);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const waiting = needsMe(shown);
  const state = seatState(shown);
  const me = shown?.me ?? null;
  const hand = shown?.hand ?? null;
  const seat = me ? shown!.seats.find((s) => s.seat === me.seat) : undefined;
  const folded = state === 'folded';
  const bb = Math.max(1, table.bigBlind);
  const money = (cents: number) => (props.inBigBlinds ? `${(cents / bb).toFixed(cents % bb === 0 ? 0 : 1)} BB` : formatCents(cents));
  const rit = hand?.runItTwice ?? null;
  const mustAnswerRit = !!(rit && me && rit.seats.includes(me.seat) && rit.votes[me.seat] === null);
  const guarded = props.busy || raise.guarded || Date.now() < props.guardUntil;
  const cards = me?.holeCards ?? [];
  const nothing = () => undefined;
  // Sizing a raise at this table: the same state feeds the sizes above the bar and the two buttons in it.
  const sizing = raise.open && !!raise.offer && !!hand;
  const panel = sizing ? {
    offer: raise.offer!, currentBet: hand!.currentBet, bigBlind: bb, allIn: hand!.game !== 'PLO4', sizing: raise.sizing, money, typed: raise.typed, setTyped: raise.setTyped,
    busy: guarded, onBack: () => raise.setOpen(false), onConfirm: (action: PlayerAction) => handlers.onAction(table.id, action),
  } : null;
  return (
    <View testID={`half-${table.id}`} accessibilityLabel={`${table.name}, ${statusText(shown, props.now)}`}
      style={[styles.half, waiting && { borderColor: props.color, boxShadow: `0 0 14px ${props.color}66` }]}>
      <View style={styles.halfTop}>
        <View style={[styles.dot, { backgroundColor: props.color }]} />
        <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800', flexShrink: 1 }}>{table.name}</Txt>
        <Txt variant="tiny" tone="dim" numberOfLines={1} style={{ flexShrink: 0 }}>{formatCents(table.smallBlind)}/{formatCents(table.bigBlind)}</Txt>
        <View style={{ flex: 1 }} />
        <View style={[styles.state, waiting && { backgroundColor: props.color, borderColor: props.color }]}>
          <Txt testID={`half-status-${table.id}`} variant="tiny" numberOfLines={1} style={{ fontWeight: '800', color: waiting ? colors.onAccent : colors.textDim }}>
            {pillText(shown, props.now)}
          </Txt>
        </View>
        <Pressable testID={`half-menu-${table.id}`} accessibilityRole="button" accessibilityLabel={`${table.name}: table menu`} hitSlop={8} onPress={() => handlers.onMenu(table.id)} style={styles.halfMenu}>
          <Icon name="menu" color={colors.text} size={16} />
        </Pressable>
      </View>

      <View style={{ flex: 1 }} onLayout={(e) => setBox({ width: Math.floor(e.nativeEvent.layout.width), height: Math.floor(e.nativeEvent.layout.height) })}>
        {box && box.width > 0 && box.height > 0 ? <FeltPicture view={shown} width={box.width} height={box.height} wide /> : null}
      </View>

      <View style={styles.halfBottom}>
        {/* My cards here, large enough to read at a glance. With no cards the same space is left, so the buttons never move. */}
        <View style={[styles.halfCards, { width: cards.length > 2 ? 44 + (cards.length - 1) * 22 : 88 }]} testID={`half-cards-${table.id}`}>
          {cards.map((card, i) => (
            <View key={card} style={{ marginLeft: i === 0 ? 0 : cards.length > 2 ? -22 : -14, transform: [{ rotate: `${(i - (cards.length - 1) / 2) * 5}deg` }] }}>
              <PlayingCard card={card} width={cards.length > 2 ? 44 : 50} dimmed={folded} />
            </View>
          ))}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {/* What I hold and my chips here. They stay on show while a raise is being sized, when the panel covers my seat. */}
          <View style={styles.halfLine}>
            <Txt testID={`half-strength-${table.id}`} variant="tiny" tone="accent" numberOfLines={1} style={{ flex: 1, fontWeight: '800' }}>{me?.handStrength && !folded ? me.handStrength : ''}</Txt>
            {seat ? <Txt testID={`half-stack-${table.id}`} variant="tiny" tone={sizing ? 'default' : 'dim'} numberOfLines={1} style={{ fontWeight: sizing ? '800' : '600' }}>Stack {money(seat.stack)}</Txt> : null}
          </View>
          <View style={{ height: ACTION_ROW_COMPACT, justifyContent: 'center' }}>
            {sizing ? (
              <RaisePanel compact part="buttons" {...panel!} />
            ) : mustAnswerRit && hand ? (
              <View style={styles.halfRow}>
                <Txt variant="tiny" style={{ flex: 1 }} numberOfLines={2}>All in. Run it once or twice?</Txt>
                <Button testID="rit-once" small kind="secondary" label="Once" disabled={guarded} onPress={() => handlers.onRunItTwice(table.id, false)} />
                <Button testID="rit-twice" small label="Twice" disabled={guarded} onPress={() => handlers.onRunItTwice(table.id, true)} />
              </View>
            ) : raise.offer && hand ? (
              <ActionRow compact offer={raise.offer} live={raise.live} kept={props.kept} money={money} busy={guarded}
                onAction={(action) => handlers.onAction(table.id, action)} onKeep={(kind, amount) => handlers.onKeep(table.id, kind, amount)}
                onLetGo={() => handlers.onLetGo(table.id)} onRaise={() => raise.setOpen(true)} />
            ) : state === 'sittingOut' ? (
              <Button testID="sit-in" small label="Deal me in" disabled={guarded} onPress={() => handlers.onSitIn(table.id)} />
            ) : state === 'next' || state === 'waiting' ? (
              <Txt testID="half-idle" variant="small" tone="dim" center>{state === 'waiting' ? "You're dealt in at the big blind" : "You're dealt in next hand"}</Txt>
            ) : (
              // Nothing to decide (folded, all in, or between hands): the same buttons, dim, so the half never changes shape.
              <ActionRow compact off offer={NO_OFFER} live={false} kept={null} money={money} busy onAction={nothing} onKeep={nothing} onLetGo={nothing} onRaise={nothing} />
            )}
          </View>
        </View>
      </View>

      {/* The sizes lie over the table just above the bar, so my cards and my stack in the bar are never covered. */}
      {sizing ? <RaisePanel compact part="sizes" above={HALF_BAR} {...panel!} /> : null}
    </View>
  );
}

/** How tall the bar under each half is: my cards beside a line of text over the buttons. */
const HALF_BAR = 82;

/**
 * Two of my tables on one page, each with its own cards and buttons: one over the other on a
 * phone, side by side on a wide screen. A table that is waiting on me lights its frame in its own
 * colour. A third table waits in a strip along the top; a tap puts it on the page.
 */
export function TableHalves(props: {
  tabs: TabTable[]; shown: string[]; views: Record<string, TableView | undefined>; now: number; kept: Record<string, Queued>; busy: boolean; inBigBlinds: boolean;
  onBring: (tableId: string) => void; handlers: HalfHandlers;
}) {
  const wide = useWindowDimensions().width >= 760;
  // When each place on the page last changed table, so buttons that have just arrived under a thumb take no tap for a moment.
  const places = useRef<{ id: string; at: number }[]>([]);
  props.shown.forEach((id, i) => { if (places.current[i]?.id !== id) places.current[i] = { id, at: places.current[i] ? Date.now() : 0 }; });
  const byId = new Map(props.tabs.map((t, i) => [t.id, { table: t, color: tint(i) }]));
  const waitingOff = props.tabs.filter((t) => !props.shown.includes(t.id));
  return (
    <View testID="table-halves" style={styles.halves}>
      {waitingOff.length > 0 ? (
        <View style={styles.offRow}>
          {waitingOff.map((t) => {
            const view = props.views[t.id];
            const waiting = needsMe(view);
            const color = byId.get(t.id)!.color;
            return (
              <Pressable key={t.id} testID={`half-bring-${t.id}`} accessibilityRole="button" accessibilityLabel={`${t.name}, ${statusText(view, props.now)}. Put it on the page`}
                onPress={() => props.onBring(t.id)} style={[styles.offPill, waiting && { backgroundColor: color, borderColor: color }]}>
                <View style={[styles.dot, { backgroundColor: waiting ? colors.onAccent : color }]} />
                <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800', flexShrink: 1, color: waiting ? colors.onAccent : colors.text }}>{t.name}</Txt>
                <Txt testID={`half-bring-status-${t.id}`} variant="tiny" numberOfLines={1} style={{ color: waiting ? colors.onAccent : colors.textDim }}>{statusText(view, props.now)}</Txt>
                <View style={{ flex: 1 }} />
                <Txt variant="tiny" style={{ fontWeight: '800', color: waiting ? colors.onAccent : colors.accent }}>SHOW</Txt>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      <View style={[{ flex: 1, gap: 6 }, wide && { flexDirection: 'row' }]}>
        {props.shown.map((id, i) => {
          const entry = byId.get(id);
          if (!entry) return null;
          return (
            <Half key={id} table={entry.table} view={props.views[id]} color={entry.color} now={props.now} kept={props.kept[id] ?? null} busy={props.busy} inBigBlinds={props.inBigBlinds}
              guardUntil={(places.current[i]?.at ?? 0) + PLACE_GUARD_MS} handlers={props.handlers} />
          );
        })}
      </View>
    </View>
  );
}

/** The switch between one table at a time and two on the page, for the top bar. */
export function LayoutToggle(props: { all: boolean; onToggle: () => void; tall?: boolean }) {
  return (
    <Pressable testID="tabs-layout" accessibilityRole="button" accessibilityLabel={props.all ? 'Show one table' : 'Show two tables on one page'} onPress={props.onToggle}
      style={[props.tall ? styles.layout : styles.toggle, props.all && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
      {/* Two small tables, one over the other: both on one page. */}
      <View style={{ gap: 2 }}>
        <View style={[styles.glyph, { backgroundColor: props.all ? colors.onAccent : colors.text }]} />
        <View style={[styles.glyph, { backgroundColor: props.all ? colors.onAccent : colors.text }]} />
      </View>
      {props.tall ? <Txt variant="tiny" style={{ fontWeight: '800' }}>Both</Txt> : null}
    </Pressable>
  );
}

/** After a table is put in a place on the page, its buttons wait this long, so a tap meant for the table that was there cannot land on them. */
const PLACE_GUARD_MS = 600;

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
  halves: { flex: 1, paddingHorizontal: 6, paddingBottom: 6, gap: 6 },
  half: { flex: 1, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.border, overflow: 'hidden' },
  halfTop: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingLeft: 10, paddingRight: 4 },
  halfMenu: { width: 28, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised },
  halfBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 82, paddingHorizontal: 6, backgroundColor: colors.dock, borderTopWidth: 1, borderTopColor: colors.border },
  halfCards: { height: 70, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  halfLine: { flexDirection: 'row', alignItems: 'center', gap: 8, height: 20, marginBottom: 4, paddingHorizontal: 2 },
  halfRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  offRow: { gap: 4 },
  offPill: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 32, paddingHorizontal: 12, borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.border,
  },
  toggle: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  state: { alignSelf: 'flex-start', borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 8, paddingVertical: 2 },
});
