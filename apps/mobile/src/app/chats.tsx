import { useCallback } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { Conversation, Friend, GroupSummary, PublicUser } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Banner, Bust, Empty, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { ago, previewText } from '@/lib/inbox';
import { sortFriends } from '@/lib/lobby';
import { colors, space } from '@/theme';

/** Every conversation: friends one to one, then the chats of your groups, then friends you have not written to yet. */
export default function Chats() {
  const chats = useLoad(() => api<Conversation[]>('GET', '/messages'), []);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const groups = useLoad(() => api<{ mine: GroupSummary[] }>('GET', '/groups'), []);
  usePoll(() => { void chats.reload(); }, 8000);
  useFocusEffect(useCallback(() => { void chats.reload(); }, [chats.reload]));
  const message = (user: PublicUser) => router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`);
  const conversations = chats.data ?? [];
  const current = sortFriends(friends.data ?? []);
  const quiet = current.filter((f) => !conversations.some((c) => c.user.id === f.user.id));
  const mine = groups.data?.mine ?? [];
  return (
    <Screen title="Chats" back>
      {chats.error ? <Banner tone="negative" text={chats.error} action={{ label: 'Retry', onPress: () => void chats.reload() }} /> : null}
      {chats.data && conversations.length === 0 ? <Empty text={current.length > 0 ? 'No messages yet. Pick a friend below to say hello.' : 'No messages yet. Add a friend to start talking.'} /> : null}
      {conversations.map((c) => {
        const fresh = c.unread > 0;
        return (
          <Pressable key={c.user.id} testID={`chat-${c.user.username}`} accessibilityRole="button"
            accessibilityLabel={`${c.user.displayName}${fresh ? `, ${c.unread} new` : ''}: ${previewText(c.lastText)}`} onPress={() => message(c.user)} style={styles.line}>
            <Bust user={c.user} size={50} dot={c.online ? colors.positive : undefined} />
            <View style={{ flex: 1 }}>
              <Txt numberOfLines={1} style={{ fontWeight: fresh ? '800' : '600' }}>{c.user.displayName}</Txt>
              <Txt variant="small" tone={fresh ? undefined : 'dim'} numberOfLines={1} style={{ fontWeight: fresh ? '700' : '400' }}>
                {c.fromMe ? 'You: ' : ''}{previewText(c.lastText)}
              </Txt>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Txt variant="tiny" tone="dim">{ago(c.lastAt)}</Txt>
              {fresh ? <View testID={`unread-${c.user.username}`} style={styles.badge}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{c.unread}</Txt></View> : null}
            </View>
          </Pressable>
        );
      })}
      {mine.length > 0 ? (
        <Section title="Group chats">
          {mine.map((g) => (
            <Pressable key={g.id} testID={`group-chat-${g.id}`} accessibilityRole="button" accessibilityLabel={`${g.name} group chat`} onPress={() => router.push(`/group/${g.id}`)} style={styles.line}>
              <View style={styles.groupMark}><Icon name="group" color={colors.accent} size={24} /></View>
              <View style={{ flex: 1 }}>
                <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{g.name}</Txt>
                <Txt variant="small" tone={g.liveTables > 0 ? 'positive' : 'dim'} numberOfLines={1}>{g.memberCount.toLocaleString('en-US')} members · {g.liveTables} live</Txt>
              </View>
            </Pressable>
          ))}
        </Section>
      ) : null}
      {quiet.length > 0 ? (
        <Section title="Start a chat">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {quiet.map((f) => (
              <Pressable key={f.user.id} testID={`start-chat-${f.user.username}`} accessibilityRole="button" accessibilityLabel={`Message ${f.user.displayName}`}
                onPress={() => message(f.user)} style={{ width: 72, alignItems: 'center', gap: 2 }}>
                <Bust user={f.user} size={46} dot={f.online || f.playing ? colors.positive : undefined} />
                <Txt variant="tiny" numberOfLines={1} style={{ maxWidth: 70 }}>{f.user.displayName}</Txt>
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  groupMark: { width: 50, height: 50, borderRadius: 14, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
});
