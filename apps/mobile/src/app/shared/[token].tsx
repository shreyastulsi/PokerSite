import { useLocalSearchParams } from 'expo-router';
import type { HandHistory } from '@poker/protocol';
import { HandReplay } from '@/components/HandReplay';
import { Banner, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/hooks';

/** Public page for a shared hand. No sign-in needed. */
export default function SharedHand() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const hand = useLoad(() => api<HandHistory>('GET', `/shared/${token}`), [token]);
  return (
    <Screen title="Shared hand" back>
      {hand.loading && !hand.data ? <Loading /> : null}
      {hand.error ? <Banner tone="negative" text={hand.error} /> : null}
      {hand.data ? <HandReplay hand={hand.data} /> : null}
    </Screen>
  );
}
