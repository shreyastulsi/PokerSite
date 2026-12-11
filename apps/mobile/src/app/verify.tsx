import { useState } from 'react';
import type { IdentitySubmitRequest, Me } from '@poker/protocol';
import { Banner, Button, Card, Input, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { setState, useStore } from '@/lib/store';
import { space } from '@/theme';

/**
 * Identity check. Done once, before the first deposit, so nobody finds out at
 * withdrawal time that they cannot be verified. The document capture itself is
 * handled by the identity vendor's SDK; this build uses a stand-in.
 */
export default function Verify() {
  const me = useStore((s) => s.me);
  const [legalName, setLegalName] = useState('');
  const [dob, setDob] = useState('');
  const [address, setAddress] = useState('');
  const [state, setState_] = useState('');
  const action = useAction();
  if (!me) return null;

  const submit = () => action.run(async () => {
    const body: IdentitySubmitRequest = { legalName: legalName.trim(), dateOfBirth: dob, addressLine: address.trim(), state: state.trim().toUpperCase(), documentRef: 'dev-document' };
    setState({ me: await api<Me>('POST', '/me/identity', body) });
  });

  if (me.identity === 'verified') {
    return <Screen title="Identity" back><Banner tone="positive" text="Your identity is verified. Thank you." /></Screen>;
  }
  if (me.identity === 'pending') {
    return <Screen title="Identity" back><Banner text="Your details are being checked. This usually takes a few minutes." /></Screen>;
  }
  return (
    <Screen title="Identity" back>
      {me.identity === 'failed' ? <Banner tone="negative" text="We could not verify the details you sent. Check them and try again, or contact support." /> : null}
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      <Card style={{ marginBottom: space.lg }}>
        <Txt tone="dim">We check who you are once, before your first deposit. Use the name on your government ID.</Txt>
      </Card>
      <Input testID="id-name" label="Full legal name" value={legalName} onChangeText={setLegalName} autoCapitalize="words" textContentType="name" />
      <Input testID="id-dob" label="Date of birth (YYYY-MM-DD)" value={dob} onChangeText={setDob} maxLength={10} keyboardType="numbers-and-punctuation" />
      <Input testID="id-address" label="Home address" value={address} onChangeText={setAddress} textContentType="fullStreetAddress" />
      <Input testID="id-state" label="State (two letters)" value={state} onChangeText={setState_} maxLength={2} autoCapitalize="characters" />
      <Button testID="id-submit" label="Submit for verification" onPress={submit} busy={action.busy}
        disabled={legalName.trim().length < 3 || !/^\d{4}-\d{2}-\d{2}$/.test(dob) || address.trim().length < 5 || state.trim().length !== 2} />
    </Screen>
  );
}
