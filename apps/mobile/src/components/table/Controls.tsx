import { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { HandView, LegalActions, PlayerAction } from '@poker/protocol';
import { PRESETS, clampRaise, potRaise, typedRaise } from '@/lib/betSizing';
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
 * The size of the bet being put together, and whether the panel for choosing it is open. The
 * panel floats over the table and the buttons stay in the dock under it, so both read this.
 * Every new decision starts closed at the smallest raise.
 */
export interface BetSizing { amount: number; setAmount: (amount: number) => void; open: boolean; setOpen: (open: boolean) => void }
export function useBetSizing(hand: HandView | null, legal: LegalActions | null): BetSizing {
  const [amount, setAmount] = useState(legal?.minRaiseTo ?? 0);
  const [open, setOpen] = useState(false);
  useEffect(() => { setAmount(legal?.minRaiseTo ?? 0); setOpen(false); }, [hand?.handId, hand?.street, hand?.currentBet, legal?.minRaiseTo, legal === null]); // eslint-disable-line react-hooks/exhaustive-deps
  return { amount, setAmount, open, setOpen };
}

/** Choosing a size: the pot shortcuts, a slider and a box to type in. It sits over the bottom of the table while it is open. */
export function SizingPanel(props: { hand: HandView; legal: LegalActions; bigBlind: number; sizing: BetSizing }) {
  const { legal, hand, bigBlind, sizing } = props;
  const [typed, setTyped] = useState<string | null>(null);
  const set = (amount: number) => { setTyped(null); sizing.setAmount(clampRaise(legal, amount)); };
  const applyTyped = () => { if (typed !== null) { const amount = typedRaise(legal, typed); if (amount !== null) sizing.setAmount(amount); setTyped(null); } };
  return (
    <View style={styles.panel} testID="sizing-panel">
      <View style={styles.presetRow}>
        {PRESETS.map((p) => {
          const to = potRaise(legal, hand.currentBet, p.fraction);
          return (
            <Pressable key={p.label} accessibilityRole="button" onPress={() => set(to)} style={[styles.preset, sizing.amount === to && styles.presetOn]}>
              <Text style={styles.presetText}>{p.label}</Text>
            </Pressable>
          );
        })}
        <Pressable accessibilityRole="button" testID="preset-allin" onPress={() => set(legal.maxRaiseTo)} style={[styles.preset, sizing.amount === legal.maxRaiseTo && styles.presetOn]}>
          <Text style={styles.presetText}>Max</Text>
        </Pressable>
      </View>
      <View style={styles.sizeRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Decrease bet" onPress={() => set(sizing.amount - bigBlind)} style={styles.stepper}>
          <Text style={styles.stepperText}>−</Text>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Slider value={sizing.amount} min={legal.minRaiseTo} max={legal.maxRaiseTo} step={Math.max(1, Math.min(bigBlind, 100))} onChange={set} />
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Increase bet" onPress={() => set(sizing.amount + bigBlind)} style={styles.stepper}>
          <Text style={styles.stepperText}>+</Text>
        </Pressable>
        <TextInput
          testID="bet-amount" accessibilityLabel="Bet amount in dollars" keyboardType="decimal-pad"
          value={typed ?? (sizing.amount / 100).toFixed(2)} onChangeText={setTyped} onBlur={applyTyped} onSubmitEditing={applyTyped}
          style={styles.amountInput} />
      </View>
    </View>
  );
}

function ActionButton(props: {
  testID: string; label: string; verb?: string; kind: 'fold' | 'passive' | 'go'; disabled?: boolean; accessibilityLabel?: string; onPress: () => void;
}) {
  const on = props.kind === 'go';
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.accessibilityLabel ?? props.label} disabled={props.disabled} onPress={props.onPress}
      style={({ pressed }) => [styles.action, props.kind === 'fold' ? styles.fold : on ? styles.aggressive : styles.passive, pressed && styles.pressed]}>
      {props.verb ? <Text style={[styles.actionVerb, on && { color: colors.onAccent }]}>{props.verb}</Text> : null}
      <Text style={[styles.actionText, props.kind === 'fold' && { color: colors.negative }, on && { color: colors.onAccent }]} numberOfLines={1}>{props.label}</Text>
    </Pressable>
  );
}

/**
 * The one row of buttons under your cards when it is your turn: fold, check or call, and raise.
 * Raise opens the size panel over the table; the row then becomes Back and the button that sends
 * the bet. Nothing is sent until that second tap.
 */
export function ActionRow(props: {
  legal: LegalActions; money: (cents: number) => string; onAction: (action: PlayerAction) => void; busy: boolean; sizing: BetSizing;
}) {
  const { legal, money, sizing } = props;
  const amount = clampRaise(legal, sizing.amount);
  const allIn = amount >= legal.maxRaiseTo;
  const verb = legal.isBet ? 'Bet' : 'Raise to';

  if (sizing.open && legal.canRaise) {
    return (
      <View style={styles.actionRow}>
        <ActionButton testID="raise-back" kind="passive" label="Back" onPress={() => sizing.setOpen(false)} />
        <View style={{ flex: 1.6 }}>
          <ActionButton testID="action-raise" kind="go" verb={allIn ? 'All in' : verb} label={money(amount)} disabled={props.busy}
            accessibilityLabel={allIn ? `All in ${money(amount)}` : `${verb} ${money(amount)}`}
            onPress={() => props.onAction({ type: legal.isBet ? 'bet' : 'raise', amount })} />
        </View>
      </View>
    );
  }
  return (
    <View style={styles.actionRow}>
      {legal.canFold && !legal.canCheck ? (
        <ActionButton testID="action-fold" kind="fold" label="Fold" disabled={props.busy} onPress={() => props.onAction({ type: 'fold' })} />
      ) : null}
      {legal.canCheck ? (
        <ActionButton testID="action-check" kind="passive" label="Check" disabled={props.busy} onPress={() => props.onAction({ type: 'check' })} />
      ) : null}
      {legal.canCall ? (
        <ActionButton testID="action-call" kind="passive" verb="Call" label={money(legal.callAmount)} accessibilityLabel={`Call ${money(legal.callAmount)}`}
          disabled={props.busy} onPress={() => props.onAction({ type: 'call' })} />
      ) : null}
      {legal.canRaise ? (
        <ActionButton testID="open-raise" kind="go" label={legal.isBet ? 'Bet' : 'Raise'} accessibilityLabel={legal.isBet ? 'Bet: choose a size' : 'Raise: choose a size'}
          onPress={() => sizing.setOpen(true)} />
      ) : null}
    </View>
  );
}

/** How tall the row of buttons is. The dock keeps this height whatever it holds, so the table above never resizes. */
export const ACTION_ROW_HEIGHT = 54;

const styles = StyleSheet.create({
  panel: {
    gap: space.sm, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
  },
  presetRow: { flexDirection: 'row', gap: space.sm },
  preset: { flex: 1, minHeight: 36, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  presetOn: { borderColor: colors.accent, borderWidth: 1.5 },
  presetText: { ...font.small, color: colors.text, fontWeight: '600' },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepper: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  stepperText: { color: colors.text, fontSize: 22, fontWeight: '700', lineHeight: 24 },
  amountInput: { width: 84, minHeight: 40, borderRadius: radius.pill, backgroundColor: colors.surfaceSunken, color: colors.text, textAlign: 'center', fontSize: 15, fontWeight: '700', borderWidth: 1, borderColor: colors.border },
  sliderHit: { height: 40, justifyContent: 'center' },
  sliderTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  sliderFill: { height: 6, backgroundColor: colors.accent },
  sliderThumb: { position: 'absolute', width: 26, height: 26, borderRadius: 13, marginLeft: -13, backgroundColor: colors.accent, borderWidth: 3, borderColor: colors.surface, boxShadow: `0 0 10px ${colors.accent}` },
  actionRow: { flexDirection: 'row', gap: space.sm, height: ACTION_ROW_HEIGHT },
  action: { flex: 1, height: ACTION_ROW_HEIGHT, borderRadius: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  pressed: { opacity: 0.8, transform: [{ scale: 0.97 }] },
  fold: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.negative },
  passive: { backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.accent },
  aggressive: { backgroundColor: colors.accent, boxShadow: `0 4px 14px ${colors.accent}66` },
  // The small word over the amount on a two-line button.
  actionVerb: { color: colors.textDim, fontSize: 11, lineHeight: 13, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase' },
  actionText: { color: colors.text, fontSize: 17, lineHeight: 21, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'] },
});
