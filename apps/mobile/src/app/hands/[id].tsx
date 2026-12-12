import { useState } from 'react';
import { Share } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { HandHistory } from '@poker/protocol';
import { HandReplay } from '@/components/HandReplay';
import { Banner, Button, Loading, Screen, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { space } from '@/theme';

export default function HandScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hand = useLoad(() => api<HandHistory>('GET', `/hands/${id}`), [id]);
  const [shared, setShared] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const share = async () => {
    try {
      const { token } = await api<{ token: string }>('POST', `/hands/${id}/share`);
      setShared(token);
      await Share.share({ message: `Watch this hand: polarpoker://shared/${token}` }).catch(() => {});
    } catch (e) { setError(errorText(e)); }
  };
  return (
    <Screen title="Hand" back>
      {hand.loading && !hand.data ? <Loading /> : null}
      {hand.error ? <Banner tone="negative" text={hand.error} /> : null}
      {error ? <Banner tone="negative" text={error} /> : null}
      {hand.data ? (
        <HandReplay hand={hand.data} footer={(
          <>
            <Button testID="share-hand" kind="secondary" label="Share this hand" onPress={() => void share()} style={{ marginTop: space.xl }} />
            {shared ? <Txt testID="share-token" variant="small" tone="dim" selectable style={{ marginTop: space.sm }}>Share code: {shared}</Txt> : null}
            <Txt variant="small" tone="faint" style={{ marginTop: space.xs }}>A shared hand shows only cards that were shown at the table, plus your own.</Txt>
          </>
        )} />
      ) : null}
    </Screen>
  );
}
