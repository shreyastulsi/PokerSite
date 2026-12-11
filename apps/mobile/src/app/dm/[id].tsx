import { useLocalSearchParams } from 'expo-router';
import { dmChannel } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { Screen } from '@/components/ui';
import { useStore } from '@/lib/store';

export default function DirectMessages() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const myId = useStore((s) => s.me?.user.id);
  if (!myId || !id) return null;
  return (
    <Screen title={name ?? 'Messages'} back scroll={false} padded={false}>
      <ChatPanel channel={dmChannel(myId, id)} />
    </Screen>
  );
}
