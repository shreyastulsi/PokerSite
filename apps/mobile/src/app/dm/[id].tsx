import { useEffect, useState } from 'react';
import { Pressable } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { dmChannel } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { MenuSheet, ReportSheet, type ReportSubject } from '@/components/story/SafetySheet';
import { Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { people } from '@/lib/social';
import { notify, useStore } from '@/lib/store';

/** A conversation with one person. The menu has their profile, and reporting and blocking. */
export default function DirectMessages() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const myId = useStore((s) => s.me?.user.id);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState<ReportSubject | null>(null);
  const channel = myId && id ? dmChannel(myId, id) : null;
  // Opening a conversation, and every message that arrives while it is open, counts as read.
  const count = useStore((s) => (channel ? s.chat[channel]?.length ?? 0 : 0));
  useEffect(() => {
    if (!channel) return;
    const read = () => void api('POST', `/chat/${encodeURIComponent(channel)}/read`, {}).catch(() => undefined);
    read();
    return read;
  }, [channel, count]);
  if (!myId || !id || !channel) return null;
  const who = name ?? 'this person';
  return (
    <Screen title={name ?? 'Messages'} back scroll={false} padded={false}
      right={(
        <Pressable testID="dm-menu" accessibilityRole="button" accessibilityLabel="More" hitSlop={10} onPress={() => setMenu(true)} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}>
          <Txt variant="h2">⋯</Txt>
        </Pressable>
      )}>
      <ChatPanel channel={channel} />
      <MenuSheet visible={menu} title={name ?? 'Messages'} onClose={() => setMenu(false)} items={[
        { key: 'profile', label: 'See their profile', onPress: () => { setMenu(false); router.push(`/player/${id}`); } },
        { key: 'report', label: `Report ${who}`, danger: true, onPress: () => { setMenu(false); setReport({ kind: 'user', id, user: { id, displayName: who } }); } },
        { key: 'block', label: `Block ${who}`, danger: true, onPress: () => { setMenu(false); void people.block(id, true).then(() => { notify(`${who} is blocked.`); if (router.canGoBack()) router.back(); else router.replace('/social'); }).catch(() => notify('Could not block. Try again.', 'warning')); } },
      ]} />
      <ReportSheet subject={report} onClose={() => setReport(null)} onBlocked={() => (router.canGoBack() ? router.back() : router.replace('/social'))} />
    </Screen>
  );
}
