import { Text, View } from 'react-native';
import type { Card } from '@poker/protocol';
import { colors } from '@/theme';

const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const SUIT_COLOR: Record<string, string> = {
  s: colors.card.spades, h: colors.card.hearts, d: colors.card.diamonds, c: colors.card.clubs,
};
const SUIT_NAME: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' };
const RANK_NAME: Record<string, string> = { T: '10', J: 'Jack', Q: 'Queen', K: 'King', A: 'Ace' };

/** A four-colour deck: each suit has its own colour so flushes read at a glance. */
export function PlayingCard(props: { card: Card | null; width?: number; dimmed?: boolean }) {
  const width = props.width ?? 44;
  const height = Math.round(width * 1.4);
  const base = { width, height, borderRadius: Math.max(4, width * 0.14) };
  if (!props.card) {
    return (
      <View accessibilityLabel="Face-down card"
        style={[base, { backgroundColor: colors.card.back, borderWidth: 2, borderColor: colors.card.backEdge }]} />
    );
  }
  const rank = props.card[0] ?? '?';
  const suit = props.card[1] ?? 's';
  const color = SUIT_COLOR[suit] ?? colors.card.spades;
  return (
    <View
      accessibilityLabel={`${RANK_NAME[rank] ?? rank} of ${SUIT_NAME[suit] ?? suit}`}
      style={[base, { backgroundColor: colors.card.face, borderWidth: 1, borderColor: colors.card.edge, alignItems: 'center', justifyContent: 'center', opacity: props.dimmed ? 0.45 : 1 }]}>
      <Text style={{ color, fontWeight: '800', fontSize: width * 0.46, lineHeight: width * 0.5 }}>{rank === 'T' ? '10' : rank}</Text>
      <Text style={{ color, fontSize: width * 0.4, lineHeight: width * 0.46 }}>{SUIT_GLYPH[suit] ?? '?'}</Text>
    </View>
  );
}
