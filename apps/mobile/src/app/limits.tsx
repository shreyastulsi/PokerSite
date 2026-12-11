import { useState } from 'react';
import type { ExclusionPeriod, Me, SetLimitsRequest } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Banner, Button, Card, Chip, ChipRow, Input, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { setState, useStore } from '@/lib/store';
import { space } from '@/theme';

const PERIODS: { value: ExclusionPeriod; label: string }[] = [
  { value: '24h', label: '24 hours' }, { value: '7d', label: '7 days' }, { value: '30d', label: '30 days' },
  { value: '6m', label: '6 months' }, { value: '1y', label: '1 year' }, { value: 'permanent', label: 'Permanently' },
];
const toCents = (v: string): number | null => { const n = Math.round(parseFloat(v) * 100); return v.trim() && Number.isFinite(n) && n > 0 ? n : null; };
const toText = (v: number | null): string => (v ? (v / 100).toFixed(0) : '');

export default function Limits() {
  const me = useStore((s) => s.me);
  const [daily, setDaily] = useState(toText(me?.limits.daily ?? null));
  const [weekly, setWeekly] = useState(toText(me?.limits.weekly ?? null));
  const [monthly, setMonthly] = useState(toText(me?.limits.monthly ?? null));
  const [period, setPeriod] = useState<ExclusionPeriod | null>(null);
  const [confirm, setConfirm] = useState(false);
  const save = useAction();
  const exclude = useAction();
  if (!me) return null;
  const r = me.restrictions;
  const excluded = r.excludedPermanently || (r.excludedUntil !== null && r.excludedUntil > Date.now());

  const saveLimits = () => save.run(async () => {
    const body: SetLimitsRequest = { daily: toCents(daily), weekly: toCents(weekly), monthly: toCents(monthly) };
    setState({ me: await api<Me>('POST', '/me/limits', body) });
  });
  const startBreak = () => exclude.run(async () => {
    if (!period) return;
    setState({ me: await api<Me>('POST', '/me/exclusion', { period }) });
    setConfirm(false);
  });

  return (
    <Screen title="Limits and breaks" back>
      <Section title="Deposit limits">
        <Txt variant="small" tone="dim" style={{ marginBottom: space.md }}>
          Lowering a limit takes effect at once. Raising or removing one takes effect after a waiting period. Leave a box empty for no limit.
        </Txt>
        {save.error ? <Banner tone="negative" text={save.error} /> : null}
        {me.limits.pending && !me.limits.pending.confirmable ? (
          <Banner text={`You asked for a higher limit. You can confirm it after ${new Date(me.limits.pending.effectiveAt).toLocaleString()}.`} />
        ) : null}
        {me.limits.pending?.confirmable ? (
          <Card style={{ marginBottom: space.md }}>
            <Txt>The waiting period for your higher limit is over. It only takes effect if you confirm it.</Txt>
            <Button testID="confirm-limits" kind="secondary" label="Confirm the higher limit" style={{ marginTop: space.md }}
              onPress={() => save.run(async () => { setState({ me: await api<Me>('POST', '/me/limits/confirm') }); })} busy={save.busy} />
          </Card>
        ) : null}
        <Input testID="limit-daily" label={`Per day (now ${me.limits.daily ? formatCents(me.limits.daily) : 'none'})`} value={daily} onChangeText={setDaily} keyboardType="number-pad" placeholder="Dollars" />
        <Input label={`Per week (now ${me.limits.weekly ? formatCents(me.limits.weekly) : 'none'})`} value={weekly} onChangeText={setWeekly} keyboardType="number-pad" placeholder="Dollars" />
        <Input label={`Per month (now ${me.limits.monthly ? formatCents(me.limits.monthly) : 'none'})`} value={monthly} onChangeText={setMonthly} keyboardType="number-pad" placeholder="Dollars" />
        <Button testID="save-limits" kind="secondary" label="Save limits" onPress={saveLimits} busy={save.busy} />
      </Section>

      <Section title="Take a break">
        {r.awaitingReturn ? (
          <Card>
            <Txt>Your break has ended. Play stays blocked until you tell us you want to come back.</Txt>
            {exclude.error ? <Banner tone="negative" text={exclude.error} /> : null}
            <Button testID="end-break" kind="secondary" label="I want to play again" style={{ marginTop: space.md }}
              onPress={() => exclude.run(async () => { setState({ me: await api<Me>('POST', '/me/exclusion/return') }); })} busy={exclude.busy} />
          </Card>
        ) : excluded ? (
          <Card>
            <Txt>
              {r.excludedPermanently ? 'You have closed your account to play permanently.' : `You are on a break until ${new Date(r.excludedUntil ?? 0).toLocaleString()}.`}
            </Txt>
            <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
              You cannot deposit or sit at a table during a break. You can still withdraw your balance at any time.
            </Txt>
          </Card>
        ) : (
          <>
            <Txt variant="small" tone="dim" style={{ marginBottom: space.md }}>
              A break blocks deposits and tables for the time you choose. It cannot be ended early. Your balance stays yours and can be withdrawn during the break.
            </Txt>
            {exclude.error ? <Banner tone="negative" text={exclude.error} /> : null}
            <ChipRow>
              {PERIODS.map((p) => <Chip key={p.value} testID={`break-${p.value}`} label={p.label} selected={period === p.value} onPress={() => { setPeriod(p.value); setConfirm(false); }} />)}
            </ChipRow>
            {period && !confirm ? <Button kind="secondary" label="Continue" onPress={() => setConfirm(true)} style={{ marginTop: space.md }} /> : null}
            {period && confirm ? (
              <Button testID="confirm-break" kind="danger" label={`Confirm: block play ${period === 'permanent' ? 'permanently' : `for ${PERIODS.find((p) => p.value === period)?.label}`}`}
                onPress={startBreak} busy={exclude.busy} style={{ marginTop: space.md }} />
            ) : null}
          </>
        )}
      </Section>

      <Section title="Need to talk to someone?">
        <Txt tone="dim">If play has stopped being fun, free and confidential help is available 24 hours a day from the National Problem Gambling Helpline: 1-800-522-4700.</Txt>
      </Section>
    </Screen>
  );
}
