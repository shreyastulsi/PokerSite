import { router } from 'expo-router';
import type { TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Card, Row, Tag, Txt } from '@/components/ui';
import { colors, space } from '@/theme';

export function TableCard(props: { table: TableSummary }) {
  const t = props.table;
  const open = t.config.seats - t.seated;
  return (
    <Card testID={`table-card-${t.id}`} onPress={() => router.push(`/table/${t.id}`)} style={{ marginBottom: space.sm }}>
      <Row between>
        <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{t.config.name}</Txt>
        <Tag label={t.config.game} color={colors.info} />
      </Row>
      <Txt tone="accent" style={{ marginTop: space.xs }}>
        {formatCents(t.config.smallBlind)} / {formatCents(t.config.bigBlind)}
      </Txt>
      <Row between style={{ marginTop: space.xs }}>
        <Txt variant="small" tone="dim" numberOfLines={1} style={{ flex: 1 }}>{t.groupName}</Txt>
        <Txt variant="small" tone={open > 0 ? 'positive' : 'dim'}>
          {t.seated}/{t.config.seats} seated{open > 0 ? ` · ${open} open` : ' · full'}
        </Txt>
      </Row>
    </Card>
  );
}

