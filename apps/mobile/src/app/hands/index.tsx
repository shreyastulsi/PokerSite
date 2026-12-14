import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { HandHistorySummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { ResultsChart } from '@/components/replay/ResultsChart';
import { Banner, Chip, ChipRow, Empty, Loading, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import type { HandFilter } from '@/lib/handList';
import { HAND_FILTERS, byDay, filterHands, runningTotal, streetsSeen, totals } from '@/lib/handList';
import { useLoad } from '@/lib/hooks';
import { ago } from '@/lib/inbox';
import { colors, radius, space } from '@/theme';

const STREETS = ['Flop', 'Turn', 'River'];

/** One hand in the list: your cards, the board, and what it did to your stack. Tap for the replay. */
function HandRow(props: { hand: HandHistorySummary }) {
  const h = props.hand;
  const board = h.boards[0] ?? [];
  const seen = streetsSeen(h);
  const edge = h.myNet > 0 ? colors.positive : h.myNet < 0 ? colors.negative : colors.border;
  return (
    <Pressable testID={`hand-${h.handId}`} accessibilityRole="button"
      accessibilityLabel={`Hand ${h.handNumber} at ${h.tableName}, ${formatCents(h.myNet, { sign: true })}. Open the replay.`}
      onPress={() => router.push(`/hands/${h.handId}`)} style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceRaised }]}>
      <View style={[styles.edge, { backgroundColor: edge }]} />
      <Row gap={0} style={{ width: h.myCards.length > 2 ? 92 : 70 }}>
        {h.myCards.map((card, i) => (
          <View key={card} style={{ marginLeft: i === 0 ? 0 : h.myCards.length > 2 ? -14 : -8, transform: [{ rotate: `${(i - (h.myCards.length - 1) / 2) * 6}deg` }] }}>
            <PlayingCard card={card} width={36} highlight={h.myNet > 0} />
          </View>
        ))}
      </Row>
      <View style={{ flex: 1, gap: 5 }}>
        <Row gap={2} style={{ minHeight: 34 }}>
          {board.length > 0
            ? board.map((card) => <PlayingCard key={card} card={card} width={24} />)
            : <Txt variant="small" tone="dim">Over before the flop</Txt>}
        </Row>
        <Row gap={space.sm}>
          {/* How far the hand went: a dot each for the flop, the turn and the river. */}
          <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={seen === 0 ? 'Ended before the flop' : `Went to the ${STREETS[seen - 1]!.toLowerCase()}`}>
            {STREETS.map((name, i) => <View key={name} style={[styles.dot, i < seen && { backgroundColor: colors.accent, borderColor: colors.accent }]} />)}
          </View>
          <Txt variant="tiny" tone="dim" numberOfLines={1} style={{ flex: 1 }}>{ago(h.playedAt)} · {h.tableName}</Txt>
        </Row>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <Txt variant="h3" tone={h.myNet > 0 ? 'positive' : h.myNet < 0 ? 'negative' : 'dim'}>{formatCents(h.myNet, { sign: true })}</Txt>
        <Txt variant="tiny" tone="dim">POT {formatCents(h.totalPot)}</Txt>
      </View>
    </Pressable>
  );
}

/**
 * Hand history as pictures: a chart of how these hands went for you, the count of wins and
 * losses, then every hand as its cards and its result, grouped by day. Tap one to replay it.
 */
export default function Hands() {
  const hands = useLoad(() => api<HandHistorySummary[]>('GET', '/hands'), []);
  const [filter, setFilter] = useState<HandFilter>('all');
  const all = hands.data ?? [];
  const shown = filterHands(all, filter);
  const sum = totals(all);
  return (
    <Screen title="Hand history" back>
      {hands.error ? <Banner tone="negative" text={hands.error} /> : null}
      {hands.loading && !hands.data ? <Loading /> : null}
      {hands.data?.length === 0 ? <Empty text="Hands you play show up here." /> : null}
      {all.length > 0 ? (
        <>
          <View style={styles.summary}>
            <Row between style={{ alignItems: 'flex-end' }}>
              <View>
                <Txt variant="tiny" tone="dim" style={styles.caps}>Last {sum.hands} {sum.hands === 1 ? 'hand' : 'hands'}</Txt>
                <Txt testID="hands-net" variant="h1" tone={sum.net > 0 ? 'positive' : sum.net < 0 ? 'negative' : undefined}>{formatCents(sum.net, { sign: true })}</Txt>
              </View>
              <Row gap={space.lg}>
                <View style={styles.stat}><Txt variant="h3" tone="positive">{sum.won}</Txt><Txt variant="tiny" tone="dim" style={styles.caps}>Won</Txt></View>
                <View style={styles.stat}><Txt variant="h3" tone="negative">{sum.lost}</Txt><Txt variant="tiny" tone="dim" style={styles.caps}>Lost</Txt></View>
                <View style={styles.stat}><Txt variant="h3">{formatCents(sum.biggestPot)}</Txt><Txt variant="tiny" tone="dim" style={styles.caps}>Top pot</Txt></View>
              </Row>
            </Row>
            <ResultsChart running={runningTotal(all)} />
          </View>
          <ChipRow>
            {HAND_FILTERS.map((f) => <Chip key={f.key} testID={`hands-${f.key}`} label={f.label} selected={filter === f.key} onPress={() => setFilter(f.key)} />)}
          </ChipRow>
          {shown.length === 0 ? <Empty text="No hands like that in this list." /> : null}
          {byDay(shown).map((day) => (
            <View key={day.label} style={{ marginTop: space.md }}>
              <Row between style={{ marginBottom: space.xs }}>
                <Txt variant="small" tone="dim" style={[styles.caps, { fontWeight: '800' }]}>{day.label} · {day.hands.length}</Txt>
                <Txt variant="small" tone={day.net > 0 ? 'positive' : day.net < 0 ? 'negative' : 'dim'} style={{ fontWeight: '800' }}>{formatCents(day.net, { sign: true })}</Txt>
              </Row>
              {day.hands.map((h) => <HandRow key={h.handId} hand={h} />)}
            </View>
          ))}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md, marginBottom: space.md, gap: space.sm },
  stat: { alignItems: 'center' },
  caps: { textTransform: 'uppercase', letterSpacing: 0.5 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingRight: space.md, paddingLeft: space.md + 2,
    marginBottom: space.sm, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, overflow: 'hidden',
  },
  edge: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, borderWidth: 1.5, borderColor: colors.textFaint },
});
