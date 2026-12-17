import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { Conversation, Friend, GroupSummary, PublicUser } from '@poker/protocol';
import { FriendSquare, openFriend } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { StoriesRow } from '@/components/StoriesRow';
import { Banner, Bust, Button, GlassFace, IceFace, Input, Row, Tag, Txt, glow } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad, usePoll } from '@/lib/hooks';
import { ago, previewText } from '@/lib/inbox';
import { sortFriends } from '@/lib/lobby';
import { setState, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

type Pane = 'messages' | 'groups';
type GroupLists = { mine: GroupSummary[]; discover: GroupSummary[] };

/** Links written for older versions of this screen still land in the right place. */
const paneOf = (value: unknown): Pane | null =>
  (value === 'chats' || value === 'messages' ? 'messages' : value === 'groups' ? 'groups' : null);

/**
 * MOCK. The Social tab as the one place for people: stories at the top (shared hands and invitations
 * to games), a slim row of friends who are playing, requests that are waiting, then Messages and
 * Groups side by side. Asking to join a group is shown but not sent anywhere yet: the server has no
 * ask-and-approve step.
 */
export default function Social() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const me = useStore((s) => s.me?.user);
  const [pane, setPane] = useState<Pane>('messages');
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [code, setCode] = useState('');
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const chats = useLoad(() => api<Conversation[]>('GET', '/messages'), []);
  const groups = useLoad(() => api<GroupLists>('GET', '/groups'), []);
  const action = useAction();
  usePoll(() => { void friends.reload(); void chats.reload(); }, 8000);
  useFocusEffect(useCallback(() => { void chats.reload(); void friends.reload(); void groups.reload(); }, [chats.reload, friends.reload, groups.reload]));
  useEffect(() => {
    const to = paneOf(params.tab);
    if (to) { setPane(to); router.setParams({ tab: undefined }); } else if (params.tab === 'people' || params.tab === 'friends') { router.setParams({ tab: undefined }); router.push('/people'); }
  }, [params.tab]);

  const list = friends.data ?? [];
  const current = sortFriends(list);
  const incoming = list.filter((f) => f.state === 'incoming');
  const playing = current.filter((f) => f.playing);
  const conversations = chats.data ?? [];
  const unread = conversations.filter((c) => c.unread > 0).length;
  const quiet = current.filter((f) => !conversations.some((c) => c.user.id === f.user.id));
  const mine = groups.data?.mine ?? [];
  const discover = groups.data?.discover ?? [];
  // The dot on the Social tab: conversations with something new, and people asking to be friends.
  useEffect(() => { setState({ socialWaiting: unread + incoming.length }); }, [unread, incoming.length]);

  if (!me) return null;
  const message = (user: PublicUser) => router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`);
  const accept = (userId: string) => action.run(async () => { await api('POST', `/friends/${userId}/accept`); await friends.reload(); });
  const decline = (userId: string) => action.run(async () => { await api('DELETE', `/friends/${userId}`); await friends.reload(); });
  const openCode = () => action.run(async () => {
    const group = await api<GroupSummary>('GET', `/invites/${encodeURIComponent(code.trim())}`);
    router.push(`/invite/${encodeURIComponent(code.trim())}?groupId=${group.id}`);
  });
  const ask = (id: string) => setAsked((was) => { const next = new Set(was); if (next.has(id)) next.delete(id); else next.add(id); return next; });

  const tab = (id: Pane, label: string, count: number) => (
    <Pressable testID={`pane-${id}`} accessibilityRole="tab" accessibilityState={{ selected: pane === id }} onPress={() => setPane(id)} style={[styles.tab, pane === id && glow]}>
      {pane === id ? <IceFace radius={radius.pill} /> : null}
      <Txt style={{ fontWeight: '800', color: pane === id ? colors.onAccent : colors.text }}>{label}</Txt>
      {count > 0 ? <View style={[styles.badge, pane === id && { backgroundColor: colors.onAccent }]}><Txt variant="tiny" style={{ color: pane === id ? colors.accent : colors.onAccent, fontWeight: '800' }}>{count}</Txt></View> : null}
    </Pressable>
  );

  const messages = (
    <View testID="messages">
      {quiet.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingBottom: space.sm }}>
          {quiet.map((f) => (
            <Pressable key={f.user.id} testID={`start-chat-${f.user.username}`} accessibilityRole="button" accessibilityLabel={`Message ${f.user.displayName}`} onPress={() => message(f.user)} style={{ width: 56, alignItems: 'center', gap: 2 }}>
              <Bust user={f.user} size={46} dot={f.online || f.playing ? colors.positive : undefined} />
              <Txt variant="tiny" tone="dim" numberOfLines={1} style={{ maxWidth: 56 }}>{f.user.displayName}</Txt>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {conversations.map((c) => {
        const fresh = c.unread > 0;
        return (
          <Pressable key={c.user.id} testID={`chat-${c.user.username}`} accessibilityRole="button" onPress={() => message(c.user)} style={styles.line}>
            <Bust user={c.user} size={50} dot={c.online ? colors.positive : undefined} />
            <View style={{ flex: 1 }}>
              <Txt numberOfLines={1} style={{ fontWeight: fresh ? '800' : '600' }}>{c.user.displayName}</Txt>
              <Txt variant="small" tone={fresh ? undefined : 'dim'} numberOfLines={1} style={{ fontWeight: fresh ? '700' : '400' }}>{c.fromMe ? 'You: ' : ''}{previewText(c.lastText)}</Txt>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              <Txt variant="tiny" tone="dim">{ago(c.lastAt)}</Txt>
              {fresh ? <View style={styles.badge}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{c.unread}</Txt></View> : null}
            </View>
          </Pressable>
        );
      })}
      {mine.map((g) => (
        <Pressable key={g.id} testID={`group-chat-${g.id}`} accessibilityRole="button" accessibilityLabel={`${g.name} group chat`} onPress={() => router.push(`/group/${g.id}`)} style={styles.line}>
          <View style={styles.groupMark}><Icon name="group" color={colors.accent} size={24} /></View>
          <View style={{ flex: 1 }}>
            <Txt numberOfLines={1} style={{ fontWeight: '600' }}>{g.name}</Txt>
            <Txt variant="small" tone="dim" numberOfLines={1}>Group · {g.memberCount.toLocaleString('en-US')} members</Txt>
          </View>
        </Pressable>
      ))}
      {chats.data && conversations.length === 0 && mine.length === 0 ? (
        <Txt tone="dim" center style={{ marginTop: space.lg }}>{current.length > 0 ? 'Tap a friend above to say hello.' : 'Add a friend to start talking.'}</Txt>
      ) : null}
    </View>
  );

  const groupLine = (g: GroupSummary, right: React.ReactNode) => (
    <Pressable key={g.id} testID={`group-${g.id}`} accessibilityRole="button" onPress={() => router.push(`/group/${g.id}`)} style={styles.line}>
      <View style={styles.groupMark}><Icon name="group" color={colors.accent} size={24} /></View>
      <View style={{ flex: 1 }}>
        <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{g.name}</Txt>
        <Txt variant="small" tone="dim" numberOfLines={1}>{g.memberCount.toLocaleString('en-US')} members{g.liveTables > 0 ? ` · ${g.liveTables} playing` : ''}</Txt>
      </View>
      {right}
    </Pressable>
  );

  const groupsPane = (
    <View testID="groups">
      <Row between style={{ marginBottom: space.xs }}>
        <Txt variant="h3">Your groups</Txt>
        <Button small testID="new-group" icon="plus" label="Create group" onPress={() => router.push('/new-group')} />
      </Row>
      {groups.data && mine.length === 0 ? <Txt tone="dim" style={{ marginVertical: space.sm }}>You are not in a group yet.</Txt> : null}
      {mine.map((g) => groupLine(g, g.myRole === 'owner' ? <Tag label="Owner" color={colors.owner} /> : g.myRole === 'admin' ? <Tag label="Admin" color={colors.admin} /> : null))}
      {discover.length > 0 ? <Txt variant="h3" style={{ marginTop: space.lg, marginBottom: space.xs }}>Find a group</Txt> : null}
      {discover.map((g) => groupLine(g, (
        <Button small kind={asked.has(g.id) ? 'ghost' : 'secondary'} testID={`ask-group-${g.id}`} label={asked.has(g.id) ? 'Requested' : 'Request to join'} onPress={() => ask(g.id)} />
      )))}
      <Row style={{ marginTop: space.lg }}>
        <View style={{ flex: 1 }}>
          <Input value={code} onChangeText={setCode} placeholder="Have an invite code?" autoCapitalize="characters" autoCorrect={false} style={{ borderRadius: radius.pill, paddingHorizontal: space.lg }} />
        </View>
        <Button small label="Open" onPress={openCode} busy={action.busy} disabled={code.trim().length < 4} style={{ marginBottom: space.md }} />
      </Row>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      <Row between style={styles.top}>
        <Row gap={space.sm}>
          <Pressable testID="social-me" accessibilityRole="button" accessibilityLabel="My profile" onPress={() => router.push(`/player/${me.id}`)} style={styles.me}>
            <Bust user={me} size={40} />
          </Pressable>
          <Txt variant="h1">Social</Txt>
        </Row>
        <Pressable testID="social-people" accessibilityRole="button" accessibilityLabel="Find people" onPress={() => router.push('/people')} style={styles.round}>
          <GlassFace />
          <Icon name="search" color={colors.text} size={22} />
        </Pressable>
      </Row>
      <ScrollView testID="social-feed" style={{ flex: 1 }} contentContainerStyle={styles.body}>
        <StoriesRow />

        {playing.length > 0 ? (
          <View testID="playing-now" style={styles.band}>
            <Txt variant="small" tone="dim" style={{ fontWeight: '800' }}>Playing now</Txt>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {playing.map((f) => (
                <Pressable key={f.user.id} testID={`playing-${f.user.username}`} accessibilityRole="button" accessibilityLabel={`${f.user.displayName} is playing. Go to their table`} onPress={() => openFriend(f)}>
                  <FriendSquare user={f.user} size={40} lit dot expression="happy" count={f.tables.length} />
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}

        {action.error ? <Banner tone="negative" text={action.error} /> : null}
        {incoming.length > 0 ? (
          <View testID="requests" style={styles.requests}>
            {incoming.map((f) => (
              <Row key={f.user.id} between style={{ paddingVertical: 6 }}>
                <Pressable accessibilityRole="button" onPress={() => router.push(`/player/${f.user.id}`)}><Bust user={f.user} size={42} /></Pressable>
                <View style={{ flex: 1 }}>
                  <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{f.user.displayName}</Txt>
                  <Txt variant="small" tone="dim">wants to be friends</Txt>
                </View>
                <Button small testID={`accept-${f.user.username}`} label="Accept" onPress={() => accept(f.user.id)} />
                <Button small kind="ghost" testID={`decline-${f.user.username}`} label="No" onPress={() => decline(f.user.id)} />
              </Row>
            ))}
          </View>
        ) : null}

        <View style={styles.tabs}>
          {tab('messages', 'Messages', unread)}
          {tab('groups', 'Groups', 0)}
        </View>
        {pane === 'messages' ? messages : groupsPane}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: space.lg, paddingTop: space.sm, minHeight: 52 },
  body: { paddingTop: space.sm, paddingBottom: 110, paddingHorizontal: space.lg },
  me: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.accent },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  band: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.md },
  requests: { marginTop: space.md, paddingHorizontal: space.md, paddingVertical: 4, borderRadius: radius.lg, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.accent },
  tabs: { flexDirection: 'row', marginTop: space.lg, marginBottom: space.md, padding: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  tab: { flex: 1, height: 40, borderRadius: radius.pill, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  groupMark: { width: 50, height: 50, borderRadius: 14, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
});
