import { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { Card, HandView, LegalActions, PlayerAction, TableView } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { PRESETS, clampRaise, potRaise, typedRaise } from '@/lib/betSizing';
import { offerAhead, type Queued } from '@/lib/preAction';
import { colors, radius, space } from '@/theme';

/** A horizontal slider built on PanResponder so it behaves the same on iOS, Android and web. */
function Slider(props: { value: number; min: number; max: number; step: number; onChange: (v: number) => void; height: number }) {
  const width = useRef(1);
  const latest = useRef(props);
  latest.current = props;
  const fromX = (x: number) => {
    const p = latest.current;
    const ratio = Math.max(0, Math.min(1, x / width.current));
    const raw = p.min + ratio * (p.max - p.min);
    const stepped = ratio >= 0.995 ? p.max : Math.round(raw / p.step) * p.step;
    p.onChange(Math.max(p.min, Math.min(p.max, stepped)));
  };
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => fromX(e.nativeEvent.locationX),
    onPanResponderMove: (e) => fromX(e.nativeEvent.locationX),
  })).current;
  const ratio = props.max > props.min ? (props.value - props.min) / (props.max - props.min) : 1;
  return (
    <View
      accessibilityRole="adjustable" accessibilityLabel="Bet size"
      accessibilityValue={{ min: props.min, max: props.max, now: props.value }}
      onLayout={(e) => { width.current = Math.max(1, e.nativeEvent.layout.width); }}
      style={[styles.sliderHit, { height: props.height }]} {...responder.panHandlers}>
      <View style={styles.sliderTrack} pointerEvents="none">
        <View style={[styles.sliderFill, { width: `${ratio * 100}%` }]} />
      </View>
      <View style={[styles.sliderThumb, { left: `${ratio * 100}%` }]} pointerEvents="none" />
    </View>
  );
}

/**
 * The size of the bet being put together. The chips and the slider that choose it and the button
 * that sends it all read this. Every new question starts at the smallest raise.
 */
export interface BetSizing { amount: number; setAmount: (amount: number) => void }
export function useBetSizing(hand: HandView | null, offer: LegalActions | null): BetSizing {
  const [amount, setAmount] = useState(offer?.minRaiseTo ?? 0);
  useEffect(() => { setAmount(offer?.minRaiseTo ?? 0); }, [hand?.handId, hand?.street, hand?.currentBet, offer?.minRaiseTo, offer === null]); // eslint-disable-line react-hooks/exhaustive-deps
  return { amount, setAmount };
}

/** After the bet to answer changes, the buttons wait this long: a tap aimed at "Check" must not land on the "Call" that has just replaced it. */
const BET_GUARD_MS = 450;

/**
 * Everything one table's buttons need: what the viewer is, or would be, offered there; the size of
 * the bet being put together; and whether the sizing panel is open. Each table on screen has its
 * own, so sizing a raise at one table never touches another.
 *
 * The sizing panel opens when Raise is tapped and closes by itself the moment the question changes
 * (a new bet, a new street, a new hand, or the turn passing).
 */
export interface Raise {
  offer: LegalActions | null;
  /** True on the viewer's turn: a tap sends. Before it, a tap keeps the move. */
  live: boolean;
  sizing: BetSizing;
  open: boolean;
  setOpen: (open: boolean) => void;
  /** True for a moment after the question changes, while the buttons must not take a tap. */
  guarded: boolean;
}
export function useRaise(view: TableView | null | undefined): Raise {
  const hand = view?.hand ?? null;
  const offer = offerAhead(view);
  const live = !!view?.me?.legal;
  const sizing = useBetSizing(hand, offer);
  const [open, setOpen] = useState(false);
  const question = hand ? `${view?.id}:${hand.handId}:${hand.street}:${hand.currentBet}` : `${view?.id}`;
  useEffect(() => { setOpen(false); }, [question, live]);
  const asked = useRef(question);
  const changedAt = useRef(0);
  if (asked.current !== question) { asked.current = question; changedAt.current = Date.now(); }
  return { offer, live, sizing, open: open && live && !!offer?.canRaise && offer.maxRaiseTo > 0, setOpen, guarded: Date.now() - changedAt.current < BET_GUARD_MS };
}

function ActionButton(props: {
  testID: string; label: string; verb?: string; kind: 'fold' | 'passive' | 'go'; chosen?: boolean; grey?: boolean; disabled?: boolean; accessibilityLabel?: string;
  compact?: boolean; wide?: boolean; onPress: () => void;
}) {
  const filled = !props.grey && (props.kind === 'go' || props.chosen);
  const ink = props.grey ? colors.textFaint : filled ? (props.kind === 'fold' ? colors.onNegative : colors.onAccent) : props.kind === 'fold' ? colors.negative : colors.text;
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ selected: !!props.chosen, disabled: !!props.disabled || !!props.grey }} disabled={props.disabled || props.grey} onPress={props.onPress}
      style={({ pressed }) => [
        styles.action, props.wide && { flex: 2 }, props.grey ? styles.grey : props.kind === 'fold' ? styles.fold : props.kind === 'go' ? styles.aggressive : styles.passive,
        props.chosen && (props.kind === 'fold' ? styles.foldChosen : styles.chosen), pressed && styles.pressed,
      ]}>
      {props.verb ? <Text style={[styles.actionVerb, (filled || props.grey) && { color: ink, opacity: 0.85 }]}>{props.verb}</Text> : null}
      <Text style={[styles.actionText, props.compact && styles.actionTextCompact, { color: ink }]} numberOfLines={1}>{props.chosen ? `✓ ${props.label}` : props.label}</Text>
    </Pressable>
  );
}

/** How tall the row of buttons is: on a table by itself, and on a table sharing the page. */
export const ACTION_ROW_HEIGHT = 60;
export const ACTION_ROW_COMPACT = 52;

/**
 * One table's buttons: fold, check or call, and raise. Nothing else is on show until Raise is
 * tapped, which opens the sizing panel for that table. On your turn a tap sends the move. Before
 * your turn a tap on fold, check or call keeps it (the button fills in and shows a tick) and it is
 * sent when the turn reaches you, if the bet has not changed; a second tap lets it go. Raise is
 * grey until it is your turn.
 */
export function ActionRow(props: {
  offer: LegalActions; live: boolean; kept: Queued | null; money: (cents: number) => string;
  onAction: (action: PlayerAction) => void; onKeep: (kind: Queued['kind'], amount: number) => void; onLetGo: () => void; onRaise: () => void;
  busy: boolean; off?: boolean; compact?: boolean;
}) {
  const { offer, money, live, kept, compact } = props;
  const height = compact ? ACTION_ROW_COMPACT : ACTION_ROW_HEIGHT;
  const chosen = (kind: Queued['kind'], at = 0): boolean => !live && !!kept && kept.kind === kind && (kind !== 'call' || kept.amount === at);
  const press = (kind: Queued['kind'], at: number, action: PlayerAction) => () => {
    if (live) props.onAction(action);
    else if (chosen(kind, at)) props.onLetGo();
    else props.onKeep(kind, at);
  };
  // On your turn there is no Fold while checking is free. Ahead of it, "Check/Fold" is the move that gives up without paying.
  const showFold = offer.canFold && (!live || !offer.canCheck);
  if (props.off) {
    const nothing = () => undefined;
    return (
      <View testID="actions-off" style={[styles.actionRow, { height }, styles.off]} pointerEvents="none">
        <ActionButton testID="action-fold" kind="fold" label="Fold" compact={compact} disabled onPress={nothing} />
        <ActionButton testID="action-check" kind="passive" label="Check" compact={compact} disabled onPress={nothing} />
        <ActionButton testID="action-raise" kind="go" label="Bet" compact={compact} disabled onPress={nothing} />
      </View>
    );
  }
  const raiseWord = offer.isBet ? 'Bet' : 'Raise';
  return (
    <View testID={live ? 'actions-live' : 'actions-ahead'} style={[styles.actionRow, { height }]}>
      {showFold ? (
        <ActionButton testID="action-fold" kind="fold" label={offer.canCheck ? 'Check/Fold' : 'Fold'} chosen={chosen('fold')} disabled={props.busy} compact={compact}
          onPress={press('fold', 0, { type: 'fold' })} />
      ) : null}
      {offer.canCheck ? (
        <ActionButton testID="action-check" kind="passive" label="Check" chosen={chosen('check')} disabled={props.busy} compact={compact} onPress={press('check', 0, { type: 'check' })} />
      ) : null}
      {offer.canCall ? (
        <ActionButton testID="action-call" kind="passive" verb="Call" label={money(offer.callAmount)} accessibilityLabel={`Call ${money(offer.callAmount)}`}
          chosen={chosen('call', offer.callAmount)} disabled={props.busy} compact={compact} onPress={press('call', offer.callAmount, { type: 'call' })} />
      ) : null}
      {offer.canRaise ? (
        live ? (
          <ActionButton testID="action-raise" kind="go" label={raiseWord} accessibilityLabel={`${raiseWord}: choose the size`} disabled={props.busy} compact={compact} onPress={props.onRaise} />
        ) : (
          <ActionButton testID="action-raise" kind="go" grey label={raiseWord} compact={compact}
            accessibilityLabel={`${raiseWord}, when it is your turn`} onPress={() => undefined} />
        )
      ) : null}
    </View>
  );
}

/**
 * The sizing panel, opened by Raise: the amount (it can be typed), the ready-made sizes (the
 * smallest raise, half the pot, three quarters, the pot, and everything; a pot-limit game has no
 * "All in", there the pot is the most), a slider with a step of one big blind either side, and
 * the two ways out. The button that sends always reads the exact amount it will send.
 *
 * On a table by itself it has room for your cards and your stack. On a table sharing the page it
 * is three short rows.
 */
export function RaisePanel(props: {
  offer: LegalActions; currentBet: number; bigBlind: number; allIn: boolean; sizing: BetSizing; money: (cents: number) => string;
  stack?: number; cards?: Card[]; strength?: string | null; compact?: boolean; busy: boolean;
  onBack: () => void; onConfirm: (action: PlayerAction) => void;
}) {
  const { offer, sizing, bigBlind, money, compact } = props;
  const [typed, setTyped] = useState<string | null>(null);
  // What is in the box counts even before the keyboard is put away: the button sends what it reads.
  const typedTo = typed === null ? null : typedRaise(offer, typed);
  const amount = typedTo ?? clampRaise(offer, sizing.amount);
  const set = (to: number) => { setTyped(null); sizing.setAmount(clampRaise(offer, to)); };
  const applyTyped = () => { if (typedTo !== null) sizing.setAmount(typedTo); setTyped(null); };
  const everything = amount >= offer.maxRaiseTo;
  const verb = everything && props.allIn ? 'All in' : offer.isBet ? 'Bet' : 'Raise to';
  const blinds = amount / Math.max(1, bigBlind);
  const chips = [
    { label: 'Min', says: offer.isBet ? 'The smallest bet' : 'The smallest raise', to: offer.minRaiseTo },
    ...PRESETS.map((p) => ({ label: p.label, says: p.says, to: potRaise(offer, props.currentBet, p.fraction) })),
    ...(props.allIn ? [{ label: 'All in', says: 'All in', to: offer.maxRaiseTo }] : []),
  ];
  const chipHeight = compact ? 38 : 42;
  const sliderHeight = compact ? 34 : 38;
  const box = (
    <TextInput
      testID="bet-amount" accessibilityLabel="Your bet in dollars" keyboardType="decimal-pad" selectTextOnFocus
      value={typed ?? (amount / 100).toFixed(2)} onChangeText={setTyped} onBlur={applyTyped} onSubmitEditing={applyTyped}
      style={[styles.amountInput, compact ? { width: 78, height: chipHeight, fontSize: 15 } : { width: 124, height: 44, fontSize: 22 }]} />
  );
  const chipRow = (
    <View style={[styles.chipRow, compact && { flex: 1 }]} testID="size-chips">
      {chips.map((chip) => (
        <Pressable key={chip.label} testID={`size-${chip.label.toLowerCase().replace(' ', '')}`} accessibilityRole="button" accessibilityLabel={chip.says}
          onPress={() => set(chip.to)} style={[styles.chip, { height: chipHeight }, amount === clampRaise(offer, chip.to) && styles.chipOn]}>
          <Text style={[styles.chipText, compact && { fontSize: 13 }]} numberOfLines={1}>{chip.label}</Text>
        </Pressable>
      ))}
    </View>
  );
  return (
    <View testID="raise-panel" style={[styles.panel, compact && styles.panelCompact]}>
      {compact ? (
        <View style={styles.panelRow}>{box}{chipRow}</View>
      ) : (
        <>
          <View style={[styles.panelRow, { height: 46 }]}>
            {props.cards && props.cards.length > 0 ? (
              <View style={{ flexDirection: 'row' }}>
                {props.cards.map((card, i) => <View key={card} style={{ marginLeft: i === 0 ? 0 : -12 }}><PlayingCard card={card} width={31} /></View>)}
              </View>
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              {props.strength ? <Text style={styles.panelStrength} numberOfLines={1}>{props.strength}</Text> : null}
              {props.stack !== undefined ? <Text testID="raise-stack" style={styles.panelNote} numberOfLines={1}>Stack {money(props.stack)}</Text> : null}
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.yourBetLabel}>{verb}</Text>
              <Text style={styles.panelNote}>{`${blinds.toFixed(blinds % 1 === 0 ? 0 : 1)} BB`}</Text>
            </View>
            {box}
          </View>
          {chipRow}
        </>
      )}
      <View style={[styles.panelRow, { height: sliderHeight }]} testID="size-slider">
        <Pressable accessibilityRole="button" accessibilityLabel="One big blind less" onPress={() => set(amount - bigBlind)} style={[styles.stepper, { width: sliderHeight, height: sliderHeight, borderRadius: sliderHeight / 2 }]}>
          <Text style={styles.stepperText}>−</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Slider value={amount} min={offer.minRaiseTo} max={Math.max(offer.minRaiseTo, offer.maxRaiseTo)} step={Math.max(1, Math.min(bigBlind, 100))} onChange={set} height={sliderHeight} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="One big blind more" onPress={() => set(amount + bigBlind)} style={[styles.stepper, { width: sliderHeight, height: sliderHeight, borderRadius: sliderHeight / 2 }]}>
          <Text style={styles.stepperText}>+</Text>
        </Pressable>
      </View>
      <View style={[styles.actionRow, { height: compact ? ACTION_ROW_COMPACT : 56 }]}>
        <ActionButton testID="raise-back" kind="passive" label="Back" accessibilityLabel="Back to fold, call and raise" compact={compact} onPress={props.onBack} />
        <ActionButton testID="raise-confirm" kind="go" wide verb={verb} label={money(amount)} accessibilityLabel={`${verb} ${money(amount)}`} disabled={props.busy} compact={compact}
          onPress={() => props.onConfirm({ type: offer.isBet ? 'bet' : 'raise', amount })} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Drawn, but not for use: nothing can be decided just now.
  off: { opacity: 0.32 },
  // The sizing panel lies over the bottom of its table, growing upward from the buttons it replaces.
  panel: {
    position: 'absolute', left: 0, right: 0, bottom: 0, gap: 6, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md,
    backgroundColor: colors.dock, borderTopWidth: 1, borderColor: colors.border, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    boxShadow: '0 -6px 18px rgba(0,0,0,0.28)',
  },
  panelCompact: { paddingHorizontal: 6, paddingTop: 6, paddingBottom: 6, borderWidth: 1, borderRadius: radius.md, borderTopLeftRadius: radius.md, borderTopRightRadius: radius.md },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  panelStrength: { color: colors.accent, fontSize: 13, lineHeight: 16, fontWeight: '800' },
  panelNote: { color: colors.textDim, fontSize: 12, lineHeight: 15, fontVariant: ['tabular-nums'] },
  chipRow: { flexDirection: 'row', gap: 4, alignSelf: 'stretch' },
  chip: { flex: 1, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, borderWidth: 2 },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  yourBetLabel: { color: colors.textDim, fontSize: 10, lineHeight: 12, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  stepper: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepperText: { color: colors.text, fontSize: 20, fontWeight: '700', lineHeight: 22 },
  amountInput: { paddingVertical: 0, borderRadius: radius.md, backgroundColor: colors.surfaceSunken, color: colors.text, textAlign: 'center', fontWeight: '800', borderWidth: 1.5, borderColor: colors.accent, fontVariant: ['tabular-nums'] },
  sliderHit: { justifyContent: 'center' },
  sliderTrack: { height: 8, borderRadius: 4, backgroundColor: colors.border, overflow: 'hidden' },
  sliderFill: { height: 8, backgroundColor: colors.accent },
  sliderThumb: { position: 'absolute', width: 26, height: 26, borderRadius: 13, marginLeft: -13, backgroundColor: colors.accent, borderWidth: 3, borderColor: colors.surface, boxShadow: `0 0 8px ${colors.accent}` },
  actionRow: { flexDirection: 'row', gap: space.sm },
  action: { flex: 1, alignSelf: 'stretch', borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  fold: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.negative },
  passive: { backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.accent },
  aggressive: { backgroundColor: colors.accent, boxShadow: `0 3px 10px ${colors.accent}55` },
  // Bet and raise before the turn: there to read, not to press.
  grey: { backgroundColor: colors.surfaceSunken, borderWidth: 1.5, borderColor: colors.border },
  // A move kept for when the turn arrives.
  chosen: { backgroundColor: colors.accent, borderColor: colors.text, borderWidth: 2 },
  foldChosen: { backgroundColor: colors.negative, borderColor: colors.text, borderWidth: 2 },
  // The small word over the amount on a two-line button.
  actionVerb: { color: colors.textDim, fontSize: 10, lineHeight: 12, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  actionText: { color: colors.text, fontSize: 18, lineHeight: 22, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
  actionTextCompact: { fontSize: 16, lineHeight: 19 },
});
