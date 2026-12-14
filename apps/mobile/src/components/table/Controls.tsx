import { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { HandView, LegalActions, PlayerAction } from '@poker/protocol';
import { PRESETS, clampRaise, potRaise, typedRaise } from '@/lib/betSizing';
import type { Queued } from '@/lib/preAction';
import { colors, font, radius, space } from '@/theme';

/** A horizontal slider built on PanResponder so it behaves the same on iOS, Android and web. */
function Slider(props: { value: number; min: number; max: number; step: number; onChange: (v: number) => void }) {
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
      style={styles.sliderHit} {...responder.panHandlers}>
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

const usable = (offer: LegalActions, off: boolean | undefined): boolean => !off && offer.canRaise && offer.maxRaiseTo > 0;

/**
 * The ready-made sizes, as small chips beside the cards: the smallest raise, half the pot, three
 * quarters, the pot, and everything. A pot-limit game has no "All in": there the pot is the most.
 */
export function SizeChips(props: { offer: LegalActions; currentBet: number; sizing: BetSizing; allIn: boolean; off?: boolean }) {
  const { offer, sizing } = props;
  const on = usable(offer, props.off);
  const amount = clampRaise(offer, sizing.amount);
  const chips = [
    { label: 'Min', says: offer.isBet ? 'The smallest bet' : 'The smallest raise', to: offer.minRaiseTo },
    ...PRESETS.map((p) => ({ label: p.label, says: p.says, to: potRaise(offer, props.currentBet, p.fraction) })),
    ...(props.allIn ? [{ label: 'All in', says: 'All in', to: offer.maxRaiseTo }] : []),
  ];
  return (
    <View style={[styles.chipRow, !on && styles.off]} pointerEvents={on ? 'auto' : 'none'} testID="size-chips">
      {chips.map((chip) => (
        <Pressable key={chip.label} testID={`size-${chip.label.toLowerCase().replace(' ', '')}`} accessibilityRole="button" accessibilityLabel={chip.says}
          onPress={() => sizing.setAmount(clampRaise(offer, chip.to))} style={[styles.chip, on && amount === chip.to && styles.chipOn]}>
          <Text style={styles.chipText} numberOfLines={1}>{chip.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** "Your bet": the size showing, in a box that can be typed in, with what it comes to in big blinds. */
export function YourBet(props: { offer: LegalActions; bigBlind: number; sizing: BetSizing; off?: boolean }) {
  const { offer, bigBlind, sizing } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const on = usable(offer, props.off);
  const amount = clampRaise(offer, sizing.amount);
  const applyTyped = () => { if (typed !== null) { const to = typedRaise(offer, typed); if (to !== null) sizing.setAmount(to); setTyped(null); } };
  const blinds = amount / Math.max(1, bigBlind);
  return (
    <View style={[styles.yourBet, !on && styles.off]} pointerEvents={on ? 'auto' : 'none'} testID="your-bet">
      <View style={{ alignItems: 'flex-end' }}>
        <Text style={styles.yourBetLabel}>Your bet</Text>
        <Text style={styles.yourBetBlinds}>{on ? `${blinds.toFixed(blinds % 1 === 0 ? 0 : 1)} BB` : ' '}</Text>
      </View>
      <TextInput
        testID="bet-amount" accessibilityLabel="Your bet in dollars" keyboardType="decimal-pad" editable={on}
        value={on ? typed ?? (amount / 100).toFixed(2) : ''} placeholder="–" placeholderTextColor={colors.textDim} onChangeText={setTyped} onBlur={applyTyped} onSubmitEditing={applyTyped}
        style={styles.amountInput} />
    </View>
  );
}

/** The slider, with a step of one big blind either side. Always in the dock, under the cards. */
export function SizeSlider(props: { offer: LegalActions; bigBlind: number; sizing: BetSizing; off?: boolean }) {
  const { offer, bigBlind, sizing } = props;
  const on = usable(offer, props.off);
  const amount = clampRaise(offer, sizing.amount);
  const set = (to: number) => sizing.setAmount(clampRaise(offer, to));
  return (
    <View style={[styles.sizeRow, !on && styles.off]} pointerEvents={on ? 'auto' : 'none'} testID="size-slider">
      <Pressable accessibilityRole="button" accessibilityLabel="One big blind less" onPress={() => set(amount - bigBlind)} style={styles.stepper}>
        <Text style={styles.stepperText}>−</Text>
      </Pressable>
      <View style={{ flex: 1 }}>
        {/* With nothing to size, the thumb rests at the start instead of showing a made-up amount. */}
        <Slider value={on ? amount : 0} min={on ? offer.minRaiseTo : 0} max={on ? Math.max(offer.minRaiseTo, offer.maxRaiseTo) : 1} step={Math.max(1, Math.min(bigBlind, 100))} onChange={set} />
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="One big blind more" onPress={() => set(amount + bigBlind)} style={styles.stepper}>
        <Text style={styles.stepperText}>+</Text>
      </Pressable>
    </View>
  );
}

function ActionButton(props: {
  testID: string; label: string; verb?: string; kind: 'fold' | 'passive' | 'go'; chosen?: boolean; grey?: boolean; disabled?: boolean; accessibilityLabel?: string; onPress: () => void;
}) {
  const filled = !props.grey && (props.kind === 'go' || props.chosen);
  const ink = props.grey ? colors.textFaint : filled ? (props.kind === 'fold' ? '#FFFFFF' : colors.onAccent) : props.kind === 'fold' ? colors.negative : colors.text;
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel ?? props.label}
      accessibilityState={{ selected: !!props.chosen, disabled: !!props.disabled || !!props.grey }} disabled={props.disabled || props.grey} onPress={props.onPress}
      style={({ pressed }) => [
        styles.action, props.grey ? styles.grey : props.kind === 'fold' ? styles.fold : props.kind === 'go' ? styles.aggressive : styles.passive,
        props.chosen && (props.kind === 'fold' ? styles.foldChosen : styles.chosen), pressed && styles.pressed,
      ]}>
      {props.verb ? <Text style={[styles.actionVerb, (filled || props.grey) && { color: ink, opacity: 0.85 }]}>{props.verb}</Text> : null}
      <Text style={[styles.actionText, { color: ink }]} numberOfLines={1}>{props.chosen ? `✓ ${props.label}` : props.label}</Text>
    </Pressable>
  );
}

/**
 * The row of buttons under the slider: fold, check or call, and bet or raise at the size showing.
 * It is there for the whole hand. On your turn a tap sends the move. Before your turn a tap on
 * fold, check or call keeps it (the button fills in and shows a tick) and it is sent when the
 * turn reaches you, if the bet has not changed; a second tap lets it go. Bet and raise, and the
 * controls that size them, are grey until it is your turn.
 */
export function ActionRow(props: {
  offer: LegalActions; live: boolean; kept: Queued | null; money: (cents: number) => string; sizing: BetSizing;
  onAction: (action: PlayerAction) => void; onKeep: (kind: Queued['kind'], amount: number) => void; onLetGo: () => void;
  busy: boolean; off?: boolean;
}) {
  const { offer, money, sizing, live, kept } = props;
  const amount = clampRaise(offer, sizing.amount);
  const allIn = amount >= offer.maxRaiseTo;
  const verb = allIn ? 'All in' : offer.isBet ? 'Bet' : 'Raise to';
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
      <View testID="actions-off" style={[styles.actionRow, styles.off]} pointerEvents="none">
        <ActionButton testID="action-fold" kind="fold" label="Fold" disabled onPress={nothing} />
        <ActionButton testID="action-check" kind="passive" label="Check" disabled onPress={nothing} />
        <ActionButton testID="action-raise" kind="go" label="Bet" disabled onPress={nothing} />
      </View>
    );
  }
  return (
    <View testID={live ? 'actions-live' : 'actions-ahead'} style={styles.actionRow}>
      {showFold ? (
        <ActionButton testID="action-fold" kind="fold" label={offer.canCheck ? 'Check/Fold' : 'Fold'} chosen={chosen('fold')} disabled={props.busy}
          onPress={press('fold', 0, { type: 'fold' })} />
      ) : null}
      {offer.canCheck ? (
        <ActionButton testID="action-check" kind="passive" label="Check" chosen={chosen('check')} disabled={props.busy} onPress={press('check', 0, { type: 'check' })} />
      ) : null}
      {offer.canCall ? (
        <ActionButton testID="action-call" kind="passive" verb="Call" label={money(offer.callAmount)} accessibilityLabel={`Call ${money(offer.callAmount)}`}
          chosen={chosen('call', offer.callAmount)} disabled={props.busy} onPress={press('call', offer.callAmount, { type: 'call' })} />
      ) : null}
      {offer.canRaise ? (
        live ? (
          <ActionButton testID="action-raise" kind="go" verb={verb} label={money(amount)} accessibilityLabel={`${verb} ${money(amount)}`}
            disabled={props.busy} onPress={() => props.onAction({ type: offer.isBet ? 'bet' : 'raise', amount })} />
        ) : (
          <ActionButton testID="action-raise" kind="go" grey label={offer.isBet ? 'Bet' : 'Raise'}
            accessibilityLabel={offer.isBet ? 'Bet, when it is your turn' : 'Raise, when it is your turn'} onPress={() => undefined} />
        )
      ) : null}
    </View>
  );
}

/** How tall the row of buttons is. The dock keeps this height whatever it holds, so the table above never resizes. */
export const ACTION_ROW_HEIGHT = 44;
/** How tall the slider row above it is. */
export const SIZE_ROW_HEIGHT = 34;

const styles = StyleSheet.create({
  // Drawn, but not for use: nothing can be decided just now.
  off: { opacity: 0.32 },
  chipRow: { flexDirection: 'row', gap: 4, alignSelf: 'stretch' },
  chip: { flex: 1, height: 28, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, borderWidth: 1.5 },
  chipText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  yourBet: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.sm },
  yourBetLabel: { color: colors.textDim, fontSize: 10, lineHeight: 12, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  yourBetBlinds: { color: colors.textFaint, fontSize: 11, lineHeight: 13, fontVariant: ['tabular-nums'] },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, height: SIZE_ROW_HEIGHT },
  stepper: { width: 30, height: 30, borderRadius: 15, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepperText: { color: colors.text, fontSize: 18, fontWeight: '700', lineHeight: 20 },
  amountInput: { width: 84, height: 30, paddingVertical: 0, borderRadius: radius.pill, backgroundColor: colors.surfaceSunken, color: colors.text, textAlign: 'center', fontSize: 14, fontWeight: '700', borderWidth: 1, borderColor: colors.border },
  sliderHit: { height: SIZE_ROW_HEIGHT, justifyContent: 'center' },
  sliderTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  sliderFill: { height: 6, backgroundColor: colors.accent },
  sliderThumb: { position: 'absolute', width: 22, height: 22, borderRadius: 11, marginLeft: -11, backgroundColor: colors.accent, borderWidth: 3, borderColor: colors.surface, boxShadow: `0 0 8px ${colors.accent}` },
  actionRow: { flexDirection: 'row', gap: space.sm, height: ACTION_ROW_HEIGHT },
  action: { flex: 1, height: ACTION_ROW_HEIGHT, borderRadius: 14, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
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
  actionText: { color: colors.text, fontSize: 15, lineHeight: 18, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
});
