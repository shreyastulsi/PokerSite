import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { HandHistory, HandHistorySummary } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { inBigBlinds, moneyOf } from '@/lib/social';
import { PlayingCard } from '@/components/PlayingCard';
import { Row, Txt } from '@/components/ui';
import { loadSharedHand } from '@/lib/sharedHands';
import { colors, radius, space } from '@/theme';

/**
 * A hand at a glance: the cards of the player it belongs to, the board, and how it went for them.
 * Used wherever a hand is shown small: the share sheet, a chat, a story.
 */
export function HandCard(props: { hand: HandHistorySummary; large?: boolean }) {
  const { hand, large } = props;
  const money = moneyOf(hand);
  const won = hand.myNet > 0;
  const board = hand.boards[0] ?? [];
  return (
    <View style={[styles.card, large && { padding: space.lg }]}>
      <Row between>
        <Row gap={large ? 5 : 3}>
          {hand.myCards.length > 0
            ? hand.myCards.map((c) => <PlayingCard key={c} card={c} width={large ? 50 : 34} highlight={won} />)
            : <Txt variant="small" tone="dim">Cards not shown</Txt>}
        </Row>
        <View style={{ alignItems: 'flex-end' }}>
          <Txt variant={large ? 'h2' : 'h3'} tone={won ? 'positive' : hand.myNet < 0 ? 'negative' : 'dim'}>{money(hand.myNet, { sign: true })}</Txt>
          <Txt variant="tiny" tone="dim">POT {money(hand.totalPot)}</Txt>
        </View>
      </Row>
      <Row gap={large ? 5 : 3} style={{ marginTop: space.sm, minHeight: (large ? 38 : 26) * 1.4 }}>
        {board.length > 0
          ? board.map((c) => <PlayingCard key={c} card={c} width={large ? 38 : 26} />)
          : <Txt variant="small" tone="dim">Won before the flop</Txt>}
      </Row>
      <Txt variant="small" tone="dim" numberOfLines={1} style={{ marginTop: space.sm }}>
        {inBigBlinds(hand) ? `${GAME_LABEL[hand.game]} · big blinds` : `${GAME_LABEL[hand.game]} ${formatCents(hand.stakes.smallBlind)}/${formatCents(hand.stakes.bigBlind)} · ${hand.tableName}`}
      </Txt>
    </View>
  );
}

/** A hand someone shared, by its token. Tapping it opens the replay. */
export function SharedHandCard(props: { token: string; large?: boolean; onPress?: () => void }) {
  const [hand, setHand] = useState<HandHistory | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setHand(null); setFailed(false);
    loadSharedHand(props.token).then((h) => { if (alive) setHand(h); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [props.token]);
  if (failed) return <View style={styles.card}><Txt variant="small" tone="dim">This hand is no longer available.</Txt></View>;
  if (!hand) return <View style={[styles.card, { minHeight: props.large ? 190 : 132, justifyContent: 'center' }]}><Txt variant="small" tone="dim" center>Loading the hand…</Txt></View>;
  return (
    <Pressable testID={`shared-hand-${props.token}`} accessibilityRole="button" accessibilityLabel="Shared hand. Open the replay."
      onPress={props.onPress ?? (() => router.push(`/shared/${props.token}`))}>
      <HandCard hand={hand} large={props.large} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surfaceRaised, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.md },
});
