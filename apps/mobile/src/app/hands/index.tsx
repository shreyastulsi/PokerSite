import { router } from 'expo-router';
import type { HandHistorySummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Banner, Card, Empty, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { space } from '@/theme';

export default function Hands() {
  const hands = useLoad(() => api<HandHistorySummary[]>('GET', '/hands'), []);
  return (
    <Screen title="Hand history" back>
      {hands.error ? <Banner tone="negative" text={hands.error} /> : null}
      {hands.data?.length === 0 ? <Empty text="Hands you play show up here." /> : null}
      {hands.data?.map((h) => (
        <Card key={h.handId} testID={`hand-${h.handId}`} onPress={() => router.push(`/hands/${h.handId}`)} style={{ marginBottom: space.sm }}>
          <Row between>
            <Row gap={3}>{h.myCards.map((c) => <PlayingCard key={c} card={c} width={26} />)}</Row>
            <Txt tone={h.myNet > 0 ? 'positive' : h.myNet < 0 ? 'negative' : 'dim'} style={{ fontWeight: '700' }}>{formatCents(h.myNet, { sign: true })}</Txt>
          </Row>
          <Row gap={3} style={{ marginTop: space.sm }}>{(h.boards[0] ?? []).map((c) => <PlayingCard key={c} card={c} width={22} />)}</Row>
          <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
            {h.tableName} · #{h.handNumber} · {h.game} {formatCents(h.stakes.smallBlind)}/{formatCents(h.stakes.bigBlind)} · pot {formatCents(h.totalPot)} · {new Date(h.playedAt).toLocaleString()}
          </Txt>
        </Card>
      ))}
    </Screen>
  );
}
