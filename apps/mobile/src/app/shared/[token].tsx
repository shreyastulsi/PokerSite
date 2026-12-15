import { useLocalSearchParams } from 'expo-router';
import type { HandHistory } from '@poker/protocol';
import { Replayer } from '@/components/replay/Replayer';
import { Banner, Loading, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad } from '@/lib/hooks';

/** Public page for a shared hand. No sign-in needed. */
export default function SharedHand() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const hand = useLoad(() => api<HandHistory>('GET', `/shared/${token}`), [token]);
  return (
    <Screen title={hand.data && hand.data.handNumber > 0 ? `Hand #${hand.data.handNumber}` : 'Shared hand'} back scroll={false} padded={false}>
      {hand.loading && !hand.data ? <Loading /> : null}
      {hand.error ? <Banner tone="negative" text={hand.error} /> : null}
      {hand.data ? <Replayer hand={hand.data} /> : null}
    </Screen>
  );
}
