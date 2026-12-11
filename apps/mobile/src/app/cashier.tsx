import { useEffect, useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import type { DepositRequest, PaymentMethod, Quote, WithdrawalRequest, WithdrawalSpeed } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Banner, Button, Card, Chip, ChipRow, Input, Row, Screen, Txt } from '@/components/ui';
import { api, newKey } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { refreshMe } from '@/lib/session';
import { useStore } from '@/lib/store';
import { space } from '@/theme';

const METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'applePay', label: 'Apple Pay' }, { value: 'card', label: 'Debit card' }, { value: 'bank', label: 'Bank account' },
];
const SPEEDS: { value: WithdrawalSpeed; label: string; hint: string }[] = [
  { value: 'bank', label: 'Bank transfer', hint: '1 to 3 business days' },
  { value: 'instant', label: 'Instant', hint: 'Usually within minutes' },
];

/** Deposit and withdrawal. The fee and the amount received are always shown before confirming. */
export default function Cashier() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const mode = params.mode === 'withdraw' ? 'withdraw' : 'deposit';
  const me = useStore((s) => s.me);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentMethod>('applePay');
  const [speed, setSpeed] = useState<WithdrawalSpeed>('bank');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const quoting = useAction();
  const confirm = useAction();
  const cents = Math.round(parseFloat(amount) * 100);
  const valid = Number.isFinite(cents) && cents > 0;
  // One key per distinct request: a retry of the same request is safe, a changed request is a new one.
  const key = useMemo(() => newKey(), [amount, method, speed, mode]);

  useEffect(() => { setQuote(null); }, [amount, method, speed, mode]);
  if (!me) return null;

  if (me.identity !== 'verified') {
    return (
      <Screen title={mode === 'deposit' ? 'Deposit' : 'Withdraw'} back>
        <Banner tone="warning" text="Verify your identity first. It takes a couple of minutes and only happens once."
          action={{ label: 'Verify', onPress: () => router.push('/verify') }} />
      </Screen>
    );
  }

  const getQuote = () => quoting.run(async () => {
    setQuote(mode === 'deposit'
      ? await api<Quote>('POST', '/wallet/deposits/quote', { amount: cents, method })
      : await api<Quote>('POST', '/wallet/withdrawals/quote', { amount: cents, speed }));
  });
  const submit = () => confirm.run(async () => {
    if (mode === 'deposit') await api('POST', '/wallet/deposits', { amount: cents, method, idempotencyKey: key } satisfies DepositRequest);
    else await api('POST', '/wallet/withdrawals', { amount: cents, speed, idempotencyKey: key } satisfies WithdrawalRequest);
    await refreshMe();
    setDone(mode === 'deposit' ? 'Deposit received.' : 'Withdrawal requested. You can follow it in your transactions.');
  });

  if (done) {
    return (
      <Screen title={mode === 'deposit' ? 'Deposit' : 'Withdraw'} back>
        <Banner tone="positive" text={done} />
        <Button label="Back to wallet" onPress={() => router.replace('/wallet')} />
      </Screen>
    );
  }

  return (
    <Screen title={mode === 'deposit' ? 'Deposit' : 'Withdraw'} back>
      {quoting.error ? <Banner tone="negative" text={quoting.error} /> : null}
      {confirm.error ? <Banner tone="negative" text={confirm.error} /> : null}
      <Txt tone="dim" style={{ marginBottom: space.md }}>
        Balance {formatCents(me.balance)}{mode === 'withdraw' ? '. Money added from a bank account can be withdrawn once that payment has cleared.' : ''}
      </Txt>
      <Input testID="cashier-amount" label="Amount in dollars" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0.00" />
      <ChipRow>
        {mode === 'deposit'
          ? METHODS.map((m) => <Chip key={m.value} label={m.label} selected={method === m.value} onPress={() => setMethod(m.value)} />)
          : SPEEDS.map((s) => <Chip key={s.value} label={`${s.label} · ${s.hint}`} selected={speed === s.value} onPress={() => setSpeed(s.value)} />)}
      </ChipRow>
      {!quote ? (
        <Button testID="cashier-quote" label="Review" onPress={getQuote} busy={quoting.busy} disabled={!valid} style={{ marginTop: space.xl }} />
      ) : (
        <Card style={{ marginTop: space.xl }}>
          <Row between><Txt tone="dim">Amount</Txt><Txt>{formatCents(quote.amount)}</Txt></Row>
          <Row between><Txt tone="dim">Fee</Txt><Txt>{quote.fee === 0 ? 'None' : formatCents(quote.fee)}</Txt></Row>
          <Row between><Txt tone="dim">{mode === 'deposit' ? 'You pay' : 'Leaves your wallet'}</Txt><Txt>{formatCents(quote.total)}</Txt></Row>
          <Row between style={{ marginTop: space.sm }}>
            <Txt style={{ fontWeight: '700' }}>{mode === 'deposit' ? 'Added to your wallet' : 'You receive'}</Txt>
            <Txt testID="quote-receive" tone="accent" style={{ fontWeight: '700' }}>{formatCents(quote.youReceive)}</Txt>
          </Row>
          <Button testID="cashier-confirm" label={mode === 'deposit' ? 'Confirm deposit' : 'Confirm withdrawal'} onPress={submit} busy={confirm.busy} style={{ marginTop: space.lg }} />
        </Card>
      )}
    </Screen>
  );
}
