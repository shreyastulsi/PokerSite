import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import type { GameType, TableSummary } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { TableCard } from '@/components/TableCard';
import { Banner, Button, Chip, ChipRow, Empty, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { APP_NAME, colors, radius, space } from '@/theme';

export default function Home() {
  const me = useStore((s) => s.me);
  const [game, setGame] = useState<GameType | null>(null);
  const tables = useLoad(() => api<TableSummary[]>('GET', `/tables${game ? `?game=${game}` : ''}`), [game]);
  const mine = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), []);
  if (!me) return null;

  return (
    <Screen>
      <Row between>
        <Txt variant="h1">{APP_NAME}</Txt>
        <Pressable testID="balance-pill" accessibilityRole="button" accessibilityLabel={`Balance ${formatCents(me.balance)}`}
          onPress={() => router.replace('/wallet')}
          style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: colors.border }}>
          <Txt style={{ fontWeight: '700' }}>{formatCents(me.balance)}</Txt>
        </Pressable>
      </Row>

      <View style={{ marginTop: space.lg }}>
        {me.restrictions.suspended ? (
          <Banner tone="negative" text={`Your account is suspended. ${me.restrictions.suspensionReason ?? ''} You can still view your wallet and contact support.`} />
        ) : null}
        {!me.eligibility.canPlay && !me.restrictions.suspended ? (
          <Banner tone="warning" text={me.eligibility.reason ?? 'Confirm your location to sit at a table.'}
            action={{ label: 'Check', onPress: () => router.push('/location') }} />
        ) : null}
      </View>

      {mine.data && mine.data.length > 0 ? (
        <Section title="Your tables">
          {mine.data.map((t) => <TableCard key={t.id} table={t} />)}
        </Section>
      ) : null}

      <Section title="Open tables" right={<Button small kind="secondary" testID="new-table" label="Start a table" onPress={() => router.push('/new-table')} />}>
        <ChipRow>
          <Chip label="All" selected={game === null} onPress={() => setGame(null)} />
          <Chip label={GAME_LABEL.NLH} selected={game === 'NLH'} onPress={() => setGame('NLH')} />
          <Chip label={GAME_LABEL.PLO4} selected={game === 'PLO4'} onPress={() => setGame('PLO4')} />
        </ChipRow>
        <View style={{ marginTop: space.md }}>
          {tables.error ? <Banner tone="negative" text={tables.error} action={{ label: 'Retry', onPress: () => void tables.reload() }} /> : null}
          {tables.data?.length === 0 ? <Empty text="No open tables right now. Start one and invite your group." /> : null}
          {tables.data?.map((t) => <TableCard key={t.id} table={t} />)}
        </View>
      </Section>

      <Section title="More">
        <Row gap={space.sm} wrap>
          <Button small kind="secondary" label="Hand history" onPress={() => router.push('/hands')} />
          <Button small kind="secondary" label="Friends" onPress={() => router.push('/friends')} />
        </Row>
      </Section>
    </Screen>
  );
}
