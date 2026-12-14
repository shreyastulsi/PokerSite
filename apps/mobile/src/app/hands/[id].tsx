import { useState } from 'react';
import { Share } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import type { HandHistory } from '@poker/protocol';
import { Replayer } from '@/components/replay/Replayer';
import { ShareHandSheet } from '@/components/ShareHandSheet';
import { Banner, Button, Loading, Screen, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { space } from '@/theme';

/** One of your own hands, replayed. Share sends it to friends or your story; the breakdown has a link to send anywhere. */
export default function HandScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const hand = useLoad(() => api<HandHistory>('GET', `/hands/${id}`), [id]);
  const [shared, setShared] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const share = async () => {
    try {
      const { token } = await api<{ token: string }>('POST', `/hands/${id}/share`);
      setShared(token);
      await Share.share({ message: `Watch this hand: polarpoker://shared/${token}` }).catch(() => {});
    } catch (e) { setError(errorText(e)); }
  };
  return (
    <Screen title={hand.data ? `Hand #${hand.data.handNumber}` : 'Hand'} back scroll={false} padded={false}
      right={hand.data ? <Button small testID="send-hand" label="Share" onPress={() => setSending(true)} /> : undefined}>
      {hand.loading && !hand.data ? <Loading /> : null}
      {hand.error ? <Banner tone="negative" text={hand.error} /> : null}
      {hand.data ? (
        <Replayer hand={hand.data} footer={(
          <>
            {error ? <Banner tone="negative" text={error} /> : null}
            <Button testID="share-hand" kind="secondary" label="Share a link" onPress={() => void share()} style={{ marginTop: space.lg }} />
            {shared ? <Txt testID="share-token" variant="small" tone="dim" selectable style={{ marginTop: space.sm }}>Share code: {shared}</Txt> : null}
            <Txt variant="small" tone="faint" style={{ marginTop: space.xs }}>A shared hand shows only cards that were shown at the table, plus your own.</Txt>
          </>
        )} />
      ) : null}
      <ShareHandSheet handId={sending ? id : null} onClose={() => setSending(false)} />
    </Screen>
  );
}
