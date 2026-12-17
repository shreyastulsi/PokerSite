import { View } from 'react-native';
import { ResortCover } from '@/components/IllustratedTable';
import { useState } from 'react';
import type { AuthStartResponse, AuthVerifyResponse } from '@poker/protocol';
import { USERNAME_PATTERN } from '@poker/protocol';
import { Banner, Button, Input, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { setItem } from '@/lib/storage';
import { signedIn } from '@/lib/session';
import { space } from '@/theme';

export default function SignIn() {
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<AuthStartResponse | null>(null);
  const [code, setCode] = useState('');
  const [username, setUsername] = useState('');
  const [dob, setDob] = useState('');
  const [referral, setReferral] = useState('');
  const action = useAction();

  const start = () => action.run(async () => {
    const result = await api<AuthStartResponse>('POST', '/auth/start', { phone });
    setChallenge(result);
    if (result.devCode) setCode(result.devCode);
  });

  const verify = () => action.run(async () => {
    if (!challenge) return;
    if (challenge.isNewUser) {
      if (!USERNAME_PATTERN.test(username)) throw new Error('Username: 3 to 20 letters, digits or underscores.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) throw new Error('Date of birth: use the form YYYY-MM-DD.');
    }
    const result = await api<AuthVerifyResponse>('POST', '/auth/verify', {
      challengeId: challenge.challengeId, code,
      ...(challenge.isNewUser ? { username, dateOfBirth: dob, referralCode: referral || undefined } : {}),
    });
    // Existing accounts keep the familiar list until they opt in.
    if (challenge.isNewUser) await setItem(`lobbyView.${result.me.user.id}`, 'lake').catch(() => {});
    await signedIn(result);
  });

  return (
    <Screen title={challenge ? 'Enter your code' : 'Your phone number'} back>
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      {!challenge ? (
        <>
          <Txt tone="dim" style={{ marginBottom: space.lg }}>We text you a code to sign in. No password to remember.</Txt>
          <Input testID="phone" label="Mobile number" value={phone} onChangeText={setPhone} keyboardType="phone-pad"
            placeholder="(555) 010-1234" autoFocus textContentType="telephoneNumber" />
          <Button testID="send-code" label="Send code" onPress={start} busy={action.busy} disabled={phone.replace(/\D/g, '').length < 10} />
          <View style={{marginTop:space.lg}}><ResortCover scene="entry" /></View>
        </>
      ) : (
        <>
          {challenge.devCode ? <Banner text={`Development mode: your code is ${challenge.devCode}.`} /> : null}
          <Input testID="code" label="6-digit code" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} textContentType="oneTimeCode" />
          {challenge.isNewUser ? (
            <>
              <Txt variant="h3" style={{ marginVertical: space.sm }}>New here? Two more things.</Txt>
              <Input testID="username" label="Username (shown at the table)" value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={20} />
              <Input testID="dob" label="Date of birth (YYYY-MM-DD)" value={dob} onChangeText={setDob} placeholder="1990-01-31" keyboardType="numbers-and-punctuation" maxLength={10} />
              <Input label="Referral code (optional)" value={referral} onChangeText={setReferral} autoCapitalize="characters" maxLength={16} />
            </>
          ) : null}
          <Button testID="verify" label={challenge.isNewUser ? 'Create account' : 'Sign in'} onPress={verify} busy={action.busy} disabled={code.length < 6} />
          <Button kind="ghost" label="Use a different number" onPress={() => { setChallenge(null); setCode(''); }} style={{ marginTop: space.sm }} />
        </>
      )}
    </Screen>
  );
}
