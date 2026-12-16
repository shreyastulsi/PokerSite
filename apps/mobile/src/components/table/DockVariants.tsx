import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Card, LegalActions, PlayerAction } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Slider, type BetSizing } from '@/components/table/Controls';
import { PRESETS, clampRaise, potRaise } from '@/lib/betSizing';
import { NO_OFFER, type Queued } from '@/lib/preAction';
import { colors, radius, space } from '@/theme';

/**
 * MOCKS ONLY, not for merging. Four ways to lay out the dock under a table, all with: no hand name and
 * no stack, my cards on the left, the raise sizes beside them for the whole hand, and thin buttons.
 * On the web build, localStorage dock = a, b, c or d picks one.
 *   a  straight pair: the cards upright side by side, clear of the buttons
 *   b  fan: the cards held like a hand, small enough that no corner hangs over Fold
 *   c  standing tall: large cards that rise out of the dock over the edge of the table
 *   d  side column: the cards fill the left side top to bottom; sizes and buttons are only to their right
 */
export type DockLook = 'a' | 'b' | 'c' | 'd';
export function dockLook(): DockLook | null {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('dock');
    if (saved === 'a' || saved === 'b' || saved === 'c' || saved === 'd') return saved;
  } catch { /* no storage: the dock as it is */ }
  return null;
}

const ROW = 72;
const THIN = 40;

interface Common {
  offer: LegalActions | null; live: boolean; kept: Queued | null; money: (cents: number) => string;
  sizing: BetSizing; currentBet: number; bigBlind: number; allIn: boolean; busy: boolean;
  onAction: (action: PlayerAction) => void; onKeep: (kind: Queued['kind'], amount: number) => void; onLetGo: () => void;
}

/** The raise sizes: ready-made sizes over a slider with the amount. Grey until it is my turn and I may raise. */
function Sizes(props: Common) {
  const offer = props.offer;
  const on = props.live && !!offer?.canRaise && offer.maxRaiseTo > 0;
  const bounds = offer ?? NO_OFFER;
  const amount = on ? clampRaise(bounds, props.sizing.amount) : 0;
  const set = (to: number) => props.sizing.setAmount(clampRaise(bounds, to));
  const chips = [
    { label: 'Min', to: bounds.minRaiseTo },
    ...PRESETS.map((p) => ({ label: p.label, to: potRaise(bounds, props.currentBet, p.fraction) })),
    ...(props.allIn ? [{ label: 'All in', to: bounds.maxRaiseTo }] : []),
  ];
  return (
    <View testID="dock-sizes" pointerEvents={on ? 'auto' : 'none'} style={[styles.sizes, !on && styles.greyed]}>
      <View style={styles.chipRow}>
        {chips.map((chip) => (
          <Pressable key={chip.label} accessibilityRole="button" accessibilityLabel={chip.label} onPress={() => set(chip.to)}
            style={[styles.chip, on && amount === clampRaise(bounds, chip.to) && styles.chipOn]}>
            <Text style={styles.chipText} numberOfLines={1}>{chip.label}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.sliderRow}>
        <View style={{ flex: 1, paddingHorizontal: 13 }}>
          <Slider value={amount} min={bounds.minRaiseTo} max={Math.max(bounds.minRaiseTo, bounds.maxRaiseTo, 1)} step={Math.max(1, Math.min(props.bigBlind, 100))} onChange={set} height={30} />
        </View>
        <View style={styles.amount}><Text style={styles.amountText} numberOfLines={1}>{on ? props.money(amount) : '–'}</Text></View>
      </View>
    </View>
  );
}

function Thin(props: { label: string; verb?: string; kind: 'fold' | 'passive' | 'go'; chosen?: boolean; grey?: boolean; disabled?: boolean; testID: string; onPress: () => void }) {
  const filled = !props.grey && (props.kind === 'go' || props.chosen);
  const ink = props.grey ? colors.textFaint : filled ? (props.kind === 'fold' ? colors.onNegative : colors.onAccent) : props.kind === 'fold' ? colors.negative : colors.text;
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={props.label} disabled={props.disabled || props.grey} onPress={props.onPress}
      style={({ pressed }) => [styles.thin, props.grey ? styles.grey : props.kind === 'fold' ? styles.fold : props.kind === 'go' ? styles.go : styles.passive,
        props.chosen && (props.kind === 'fold' ? styles.foldChosen : styles.chosen), pressed && { opacity: 0.8 }]}>
      {props.verb ? <Text style={[styles.thinVerb, { color: ink }]} numberOfLines={1}>{props.verb}</Text> : null}
      <Text style={[styles.thinText, props.verb !== undefined && styles.thinTextSmall, { color: ink }]} numberOfLines={1}>{props.chosen ? `✓ ${props.label}` : props.label}</Text>
    </Pressable>
  );
}

/** Fold, check or call, and raise, as one thin row. Raise reads the amount it sends. */
function Buttons(props: Common & { stacked?: boolean }) {
  const { live, kept, money } = props;
  const offer = props.offer;
  if (!offer) {
    const nothing = () => undefined;
    return (
      <View style={[styles.buttons, styles.off]} pointerEvents="none">
        <Thin testID="thin-fold" kind="fold" label="Fold" disabled onPress={nothing} />
        <Thin testID="thin-check" kind="passive" label="Check" disabled onPress={nothing} />
        <Thin testID="thin-raise" kind="go" label="Bet" disabled onPress={nothing} />
      </View>
    );
  }
  const chosen = (kind: Queued['kind'], at = 0): boolean => !live && !!kept && kept.kind === kind && (kind !== 'call' || kept.amount === at);
  const press = (kind: Queued['kind'], at: number, action: PlayerAction) => () => {
    if (live) props.onAction(action);
    else if (chosen(kind, at)) props.onLetGo();
    else props.onKeep(kind, at);
  };
  const showFold = offer.canFold && (!live || !offer.canCheck);
  const word = offer.isBet ? 'Bet' : 'Raise';
  const amount = clampRaise(offer, props.sizing.amount);
  return (
    <View testID={live ? 'thin-live' : 'thin-ahead'} style={styles.buttons}>
      {showFold ? <Thin testID="thin-fold" kind="fold" label={offer.canCheck ? 'Check/Fold' : 'Fold'} chosen={chosen('fold')} disabled={props.busy} onPress={press('fold', 0, { type: 'fold' })} /> : null}
      {offer.canCheck ? <Thin testID="thin-check" kind="passive" label="Check" chosen={chosen('check')} disabled={props.busy} onPress={press('check', 0, { type: 'check' })} /> : null}
      {offer.canCall ? <Thin testID="thin-call" kind="passive" verb={props.stacked ? 'Call' : undefined} label={props.stacked ? money(offer.callAmount) : `Call ${money(offer.callAmount)}`} chosen={chosen('call', offer.callAmount)} disabled={props.busy} onPress={press('call', offer.callAmount, { type: 'call' })} /> : null}
      {offer.canRaise ? (
        live
          ? <Thin testID="thin-raise" kind="go" verb={props.stacked ? word : undefined} label={props.stacked ? money(amount) : `${word} ${money(amount)}`} disabled={props.busy} onPress={() => props.onAction({ type: offer.isBet ? 'bet' : 'raise', amount })} />
          : <Thin testID="thin-raise" kind="go" grey label={word} onPress={() => undefined} />
      ) : null}
    </View>
  );
}

function Cards(props: { cards: readonly Card[]; folded: boolean; width: number; overlap: number; fan: number }) {
  const n = props.cards.length;
  return (
    <View style={styles.cards}>
      {props.cards.map((card, i) => (
        <View key={card} style={{ marginLeft: i === 0 ? 0 : -props.overlap, transform: [{ rotate: `${(i - (n - 1) / 2) * props.fan}deg` }] }}>
          <PlayingCard card={card} width={props.width} dimmed={props.folded} />
        </View>
      ))}
    </View>
  );
}

export function DockMock(props: Common & { look: DockLook; cards: readonly Card[]; folded: boolean }) {
  const { look, cards } = props;
  const many = cards.length > 2;
  if (look === 'd') {
    return (
      <View testID="dock-mock" style={styles.columns}>
        <View style={styles.side}><Cards cards={cards} folded={props.folded} width={many ? 46 : 60} overlap={many ? 16 : -4} fan={0} /></View>
        <View style={{ flex: 1, gap: space.sm }}>
          <Sizes {...props} />
          <Buttons {...props} stacked />
        </View>
      </View>
    );
  }
  if (look === 'c') {
    const width = many ? 58 : 78;
    const overlap = many ? 26 : 14;
    const total = width * cards.length - overlap * Math.max(0, cards.length - 1);
    return (
      <View testID="dock-mock" style={{ gap: space.sm }}>
        <View style={styles.top}>
          <View style={{ width: Math.max(total, 40), height: ROW }}>
            {/* The cards stand on the row and rise out of the dock, over the edge of the table. */}
            <View style={styles.standing}><Cards cards={cards} folded={props.folded} width={width} overlap={overlap} fan={0} /></View>
          </View>
          <Sizes {...props} />
        </View>
        <Buttons {...props} />
      </View>
    );
  }
  return (
    <View testID="dock-mock" style={{ gap: space.sm }}>
      <View style={styles.top}>
        {look === 'a'
          ? <Cards cards={cards} folded={props.folded} width={many ? 40 : 50} overlap={-4} fan={0} />
          : <View style={{ paddingHorizontal: 6 }}><Cards cards={cards} folded={props.folded} width={many ? 42 : 50} overlap={many ? 16 : 12} fan={many ? 5 : 8} /></View>}
        <Sizes {...props} />
      </View>
      <Buttons {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.md, height: ROW },
  columns: { flexDirection: 'row', alignItems: 'stretch', gap: space.md, height: ROW + space.sm + THIN },
  side: { justifyContent: 'center' },
  cards: { flexDirection: 'row', alignItems: 'center' },
  standing: { position: 'absolute', left: 0, bottom: 0 },
  sizes: { flex: 1, height: ROW, justifyContent: 'space-between' },
  greyed: { opacity: 0.38 },
  chipRow: { flexDirection: 'row', gap: 4, height: 34 },
  chip: { flex: 1, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.border },
  chipOn: { borderColor: colors.accent, borderWidth: 2 },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, height: 32 },
  amount: { minWidth: 66, height: 30, paddingHorizontal: 6, borderRadius: radius.md, backgroundColor: colors.surfaceSunken, borderWidth: 1.5, borderColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  amountText: { color: colors.text, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  buttons: { flexDirection: 'row', gap: space.sm, height: THIN },
  off: { opacity: 0.32 },
  thin: { flex: 1, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  thinText: { fontSize: 15, fontWeight: '800', fontVariant: ['tabular-nums'] },
  thinTextSmall: { fontSize: 13, lineHeight: 15 },
  thinVerb: { fontSize: 9, lineHeight: 11, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', opacity: 0.85 },
  fold: { backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.negative },
  passive: { backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.accent },
  go: { backgroundColor: colors.accent },
  grey: { backgroundColor: colors.surfaceSunken, borderWidth: 1.5, borderColor: colors.border },
  chosen: { backgroundColor: colors.accent, borderColor: colors.text, borderWidth: 2 },
  foldChosen: { backgroundColor: colors.negative, borderColor: colors.text, borderWidth: 2 },
});
