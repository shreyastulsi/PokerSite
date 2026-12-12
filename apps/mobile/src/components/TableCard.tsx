import { View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Avatar, Card, Row, Tag, Txt } from '@/components/ui';
import { seatsLabel, stakeLabel } from '@/lib/lobby';
import { colors, space } from '@/theme';

/** One table in a list: game, blinds, what it costs to sit, who runs it, and any friends already there. */
export function TableCard(props: { table: TableSummary; friends?: Friend[] }) {
  const t = props.table;
  const open = t.config.seats - t.seated;
  const friends = props.friends ?? [];
  return (
    <Card testID={`table-card-${t.id}`} onPress={() => router.push(`/table/${t.id}`)} style={{ marginBottom: space.sm }}>
      <Row between>
        <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{t.config.name}</Txt>
        <Tag label={seatsLabel(t.config.seats)} />
        <Tag label={t.config.game} color={colors.info} />
      </Row>
      <Row between style={{ marginTop: space.xs }}>
        <Txt tone="accent" style={{ fontWeight: '700' }}>{stakeLabel(t.config)}</Txt>
        <Txt variant="small" tone="dim">Buy-in {formatCents(t.config.minBuyIn)} to {formatCents(t.config.maxBuyIn)}</Txt>
      </Row>
      <Row between style={{ marginTop: space.xs }}>
        <Txt variant="small" tone="dim" numberOfLines={1} style={{ flex: 1 }}>{t.groupName}</Txt>
        <Txt variant="small" tone={open > 0 ? 'positive' : 'dim'}>
          {t.seated}/{t.config.seats} seated{open > 0 ? ` · ${open} open` : ' · full'}
        </Txt>
      </Row>
      {friends.length > 0 ? (
        <Row style={{ marginTop: space.sm }} gap={space.xs}>
          <View style={{ flexDirection: 'row' }}>
            {friends.slice(0, 4).map((f, i) => (
              <View key={f.user.id} style={{ marginLeft: i === 0 ? 0 : -6 }}><Avatar user={f.user} size={22} /></View>
            ))}
          </View>
          <Txt variant="small" tone="positive" numberOfLines={1} style={{ flex: 1 }}>
            {friends.length === 1 ? `${friends[0]!.user.displayName} is here` : `${friends.length} friends here`}
          </Txt>
        </Row>
      ) : null}
    </Card>
  );
}
