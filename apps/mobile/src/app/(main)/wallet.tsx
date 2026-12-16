import { View } from 'react-native';
import { router } from 'expo-router';
import type { WalletTransaction, WalletView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Banner, Button, Card, Empty, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { refreshMe } from '@/lib/session';
import { colors, space } from '@/theme';

const STATUS_LABEL: Record<WalletTransaction['status'], string> = {
  pending: 'Pending', review: 'In review', completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled', reversed: 'Returned',
};

export default function Wallet() {
  const wallet = useLoad(() => api<WalletView>('GET', '/wallet'), []);
  const history = useLoad(() => api<WalletTransaction[]>('GET', '/wallet/transactions'), []);
  const grant = useAction();
  const w = wallet.data;

  const addPlayMoney = () => grant.run(async () => {
    await api('POST', '/wallet/grant');
    await Promise.all([wallet.reload(), history.reload(), refreshMe()]);
  });

  return (
    <Screen title="Wallet">
      {wallet.error ? <Banner tone="negative" text={wallet.error} action={{ label: 'Retry', onPress: () => void wallet.reload() }} /> : null}
      <Card>
        <Txt variant="small" tone="dim">{w?.realMoney ? 'Balance' : 'Play-money balance'}</Txt>
        <Txt testID="wallet-balance" variant="h1" style={{ marginTop: space.xs }}>{w ? formatCents(w.balance) : '—'}</Txt>
        {w && (w.inPlay > 0 || w.held > 0) ? (
          <Txt variant="small" tone="dim" style={{ marginTop: space.xs }}>
            {w.inPlay > 0 ? `${formatCents(w.inPlay)} at tables` : ''}{w.inPlay > 0 && w.held > 0 ? ' · ' : ''}{w.held > 0 ? `${formatCents(w.held)} on hold` : ''}
          </Txt>
        ) : null}
        {grant.error ? <View style={{ marginTop: space.md }}><Banner tone="negative" text={grant.error} /></View> : null}
        <Row style={{ marginTop: space.lg }} wrap>
          {w?.realMoney ? (
            <>
              <Button testID="deposit" label="Deposit" onPress={() => router.push('/cashier?mode=deposit')} style={{ flex: 1 }} />
              <Button testID="withdraw" kind="secondary" label="Withdraw" onPress={() => router.push('/cashier?mode=withdraw')} style={{ flex: 1 }} />
            </>
          ) : (
            <Button testID="grant" label="Add play money" onPress={addPlayMoney} busy={grant.busy} style={{ flex: 1 }} />
          )}
        </Row>
      </Card>

      <Section title="Limits and breaks" right={<Button small kind="ghost" label="Manage" onPress={() => router.push('/limits')} />}>
        <Txt variant="small" tone="dim">
          {w?.limits.daily || w?.limits.weekly || w?.limits.monthly
            ? [w.limits.daily ? `${formatCents(w.limits.daily)} a day` : null, w.limits.weekly ? `${formatCents(w.limits.weekly)} a week` : null, w.limits.monthly ? `${formatCents(w.limits.monthly)} a month` : null].filter(Boolean).join(' · ')
            : 'No deposit limit set. You can set one, or take a break, at any time.'}
        </Txt>
      </Section>

      <Section title="Money in and out" right={<Button small kind="ghost" testID="wallet-hands" label="Hand history" onPress={() => router.push('/hands')} />}>
        <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>
          {w?.realMoney ? 'Deposits and withdrawals.' : 'Play money added to your balance.'} Chips you take to a table and bring back are not listed here.
        </Txt>
        {history.data?.length === 0 ? <Empty text="Nothing yet." /> : null}
        {history.data?.map((t) => (
          <Row key={t.id} between style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ flex: 1 }}>
              <Txt numberOfLines={1}>{t.description}</Txt>
              <Txt variant="small" tone={t.status === 'failed' ? 'negative' : 'dim'}>
                {new Date(t.createdAt).toLocaleString()} · {STATUS_LABEL[t.status]}{t.fee > 0 ? ` · fee ${formatCents(t.fee)}` : ''}
              </Txt>
            </View>
            <Txt tone={t.amount > 0 ? 'positive' : 'default'} style={{ fontWeight: '700' }}>{formatCents(t.amount, { sign: true })}</Txt>
          </Row>
        ))}
      </Section>
    </Screen>
  );
}
