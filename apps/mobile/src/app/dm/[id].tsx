import { useEffect } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { dmChannel } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { Screen } from '@/components/ui';
import { markChatSeen } from '@/lib/seen';
import { useStore } from '@/lib/store';

export default function DirectMessages() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const myId = useStore((s) => s.me?.user.id);
  // Opening a conversation, and every message that arrives while it is open, counts as read.
  const count = useStore((s) => (myId && id ? s.chat[dmChannel(myId, id)]?.length ?? 0 : 0));
  useEffect(() => { if (id) void markChatSeen(id); return () => { if (id) void markChatSeen(id); }; }, [id, count]);
  if (!myId || !id) return null;
  return (
    <Screen title={name ?? 'Messages'} back scroll={false} padded={false}>
      <ChatPanel channel={dmChannel(myId, id)} />
    </Screen>
  );
}
