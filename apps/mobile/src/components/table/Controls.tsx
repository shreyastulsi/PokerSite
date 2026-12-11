import { useEffect, useRef, useState } from 'react';
import { PanResponder, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { HandView, LegalActions, PlayerAction } from '@poker/protocol';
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

export function Controls(props: {
  hand: HandView;
  legal: LegalActions;
  bigBlind: number;
  money: (cents: number) => string;
  onAction: (action: PlayerAction) => void;
  busy: boolean;
}) {
  const { legal, hand, money, bigBlind } = props;
  const [amount, setAmount] = useState(legal.minRaiseTo);
  const [typed, setTyped] = useState<string | null>(null);

  // Reset the sizing whenever a new decision arrives.
  useEffect(() => { setAmount(legal.minRaiseTo); setTyped(null); }, [hand.handId, hand.street, hand.currentBet, legal.minRaiseTo]);

  const clamp = (v: number) => Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, Math.round(v)));
  const preset = (fraction: number) => setAmount(clamp(hand.currentBet + fraction * legal.potAfterCall));
  const isAllIn = amount >= legal.maxRaiseTo;
  const verb = legal.isBet ? 'Bet' : 'Raise to';

  return (
    <View style={styles.wrap}>
      {legal.canRaise ? (
        <View style={{ gap: space.sm }}>
          <View style={styles.presetRow}>
            {[{ label: '½ pot', f: 0.5 }, { label: '¾ pot', f: 0.75 }, { label: 'Pot', f: 1 }].map((p) => (
              <Pressable key={p.label} accessibilityRole="button" onPress={() => preset(p.f)} style={styles.preset}>
                <Text style={styles.presetText}>{p.label}</Text>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" testID="preset-allin" onPress={() => setAmount(legal.maxRaiseTo)} style={styles.preset}>
              <Text style={styles.presetText}>Max</Text>
            </Pressable>
          </View>
          <View style={styles.sizeRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Decrease bet" onPress={() => setAmount(clamp(amount - bigBlind))} style={styles.stepper}>
              <Text style={styles.stepperText}>−</Text>
            </Pressable>
            <View style={{ flex: 1 }}>
              <Slider value={amount} min={legal.minRaiseTo} max={legal.maxRaiseTo} step={Math.max(1, Math.min(bigBlind, 100))} onChange={setAmount} />
            </View>
            <Pressable accessibilityRole="button" accessibilityLabel="Increase bet" onPress={() => setAmount(clamp(amount + bigBlind))} style={styles.stepper}>
              <Text style={styles.stepperText}>+</Text>
            </Pressable>
            <TextInput
              testID="bet-amount" accessibilityLabel="Bet amount in dollars" keyboardType="decimal-pad"
              value={typed ?? (amount / 100).toFixed(2)}
              onChangeText={setTyped}
              onBlur={() => { if (typed !== null) { const v = Math.round(parseFloat(typed) * 100); if (Number.isFinite(v)) setAmount(clamp(v)); setTyped(null); } }}
              style={styles.amountInput} />
          </View>
        </View>
      ) : null}
      <View style={styles.actionRow}>
        {legal.canFold && !legal.canCheck ? (
          <Pressable testID="action-fold" accessibilityRole="button" disabled={props.busy} onPress={() => props.onAction({ type: 'fold' })} style={[styles.action, styles.fold]}>
            <Text style={styles.actionText}>Fold</Text>
          </Pressable>
        ) : null}
        {legal.canCheck ? (
          <Pressable testID="action-check" accessibilityRole="button" disabled={props.busy} onPress={() => props.onAction({ type: 'check' })} style={[styles.action, styles.passive]}>
            <Text style={styles.actionText}>Check</Text>
          </Pressable>
        ) : null}
        {legal.canCall ? (
          <Pressable testID="action-call" accessibilityRole="button" disabled={props.busy} onPress={() => props.onAction({ type: 'call' })} style={[styles.action, styles.passive]}>
            <Text style={styles.actionText}>Call {money(legal.callAmount)}</Text>
          </Pressable>
        ) : null}
        {legal.canRaise ? (
          <Pressable testID="action-raise" accessibilityRole="button" disabled={props.busy}
            onPress={() => props.onAction({ type: legal.isBet ? 'bet' : 'raise', amount })} style={[styles.action, styles.aggressive]}>
            <Text style={[styles.actionText, { color: colors.onAccent }]}>{isAllIn ? `All in ${money(amount)}` : `${verb} ${money(amount)}`}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: space.sm },
  presetRow: { flexDirection: 'row', gap: space.sm },
  preset: { flex: 1, minHeight: 36, borderRadius: radius.sm, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border },
  presetText: { ...font.small, color: colors.text, fontWeight: '600' },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  stepper: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  stepperText: { color: colors.text, fontSize: 22, fontWeight: '700', lineHeight: 24 },
  amountInput: { width: 84, minHeight: 40, borderRadius: radius.sm, backgroundColor: colors.surfaceSunken, color: colors.text, textAlign: 'center', fontSize: 15, fontWeight: '700', borderWidth: 1, borderColor: colors.border },
  sliderHit: { height: 40, justifyContent: 'center' },
  sliderTrack: { height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' },
  sliderFill: { height: 6, backgroundColor: colors.accent },
  sliderThumb: { position: 'absolute', width: 24, height: 24, borderRadius: 12, marginLeft: -12, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.text },
  actionRow: { flexDirection: 'row', gap: space.sm },
  action: { flex: 1, minHeight: 54, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  fold: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.negative },
  passive: { backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  aggressive: { backgroundColor: colors.accent },
  actionText: { color: colors.text, fontSize: 16, fontWeight: '800', textAlign: 'center' },
});
