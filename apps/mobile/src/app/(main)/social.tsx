import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { Conversation, Friend, GroupSummary, Person } from '@poker/protocol';
import { openFriend } from '@/components/FriendsStrip';
import { StoriesRow } from '@/components/StoriesRow';
import { Avatar, Bust, Banner, Button, Card, Chip, ChipRow, Empty, Input, Row, Screen, Section, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad, usePoll } from '@/lib/hooks';
import { ago, isUnread, previewText } from '@/lib/inbox';
import { seenChats } from '@/lib/seen';
import { friendStatus, sortFriends } from '@/lib/lobby';
import { colors, space } from '@/theme';

type GroupLists = { mine: GroupSummary[]; discover: GroupSummary[] };
type Tab = 'friends' | 'messages' | 'groups';
const isTab = (value: unknown): value is Tab => value === 'friends' || value === 'messages' || value === 'groups';

/**
 * Friends, messages and groups in one place. Along the top are the stories: hands your friends posted
 * today. A single search box looks through your friends, everyone else on the app, and every group
 * you are in or could join, so adding a friend or finding a game starts here.
 */
export default function Social() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<Tab>(isTab(params.tab) ? params.tab : 'friends');
  const [query, setQuery] = useState('');
  const [people, setPeople] = useState<Person[] | null>(null);
  const [code, setCode] = useState('');
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const groups = useLoad(() => api<GroupLists>('GET', '/groups'), []);
  const suggested = useLoad(() => api<Person[]>('GET', '/people/suggested'), []);
  const chats = useLoad(() => api<Conversation[]>('GET', '/messages'), []);
  const [seen, setSeen] = useState<Record<string, number>>({});
  const action = useAction();
  usePoll(() => { void friends.reload(); void chats.reload(); }, 8000);
  // Coming back from a conversation: it has been read, and it may have new messages.
  useFocusEffect(useCallback(() => { void chats.reload(); void seenChats().then(setSeen); }, [chats.reload]));
  useEffect(() => { if (isTab(params.tab)) setTab(params.tab); }, [params.tab]);

  // Search people on the server a moment after the typing stops.
  const q = query.trim();
  const searching = q.length >= 2;
  useEffect(() => {
    if (!searching) { setPeople(null); return; }
    let current = true;
    const timer = setTimeout(() => {
      api<Person[]>('GET', `/people/search?q=${encodeURIComponent(q)}`).then((found) => { if (current) setPeople(found); }).catch(() => { if (current) setPeople([]); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [q, searching]);

  const refresh = async () => {
    await Promise.all([friends.reload(), suggested.reload(), groups.reload()]);
    if (searching) setPeople(await api<Person[]>('GET', `/people/search?q=${encodeURIComponent(q)}`).catch(() => []));
  };
  const add = (username: string) => action.run(async () => { await api('POST', '/friends', { username }); await refresh(); });
  const accept = (userId: string) => action.run(async () => { await api('POST', `/friends/${userId}/accept`); await refresh(); });
  const remove = (userId: string) => action.run(async () => { await api('DELETE', `/friends/${userId}`); await refresh(); });
  const joinGroup = (g: GroupSummary) => action.run(async () => { await api('POST', `/groups/${g.id}/join`, {}); router.push(`/group/${g.id}`); });
  const joinByCode = () => action.run(async () => {
    const group = await api<GroupSummary>('GET', `/invites/${encodeURIComponent(code.trim())}`);
    router.push(`/invite/${encodeURIComponent(code.trim())}?groupId=${group.id}`);
  });
  const message = (f: { user: { id: string; displayName: string } }) => router.push(`/dm/${f.user.id}?name=${encodeURIComponent(f.user.displayName)}`);

  const list = friends.data ?? [];
  const current = sortFriends(list);
  const incoming = list.filter((f) => f.state === 'incoming');
  const outgoing = list.filter((f) => f.state === 'outgoing');
  const byId = new Map(list.map((f) => [f.user.id, f]));
  const conversations = chats.data ?? [];
  const unread = conversations.filter((c) => isUnread(c, seen)).length;
  const quiet = current.filter((f) => !conversations.some((c) => c.user.id === f.user.id));
  const mine = groups.data?.mine ?? [];
  const discover = groups.data?.discover ?? [];

  const friendRow = (f: Friend) => (
    <Row key={f.user.id} between style={{ paddingVertical: space.sm }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Message ${f.user.displayName}`} onPress={() => message(f)}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Bust user={f.user} size={50} expression={f.playing ? 'happy' : f.online ? 'neutral' : 'sleep'} dot={f.online || f.playing ? colors.positive : undefined} />
        <View style={{ flex: 1 }}>
          <Txt numberOfLines={1} style={{ fontWeight: '600' }}>{f.user.displayName}</Txt>
          <Txt variant="small" tone={f.playing || f.online ? 'positive' : 'dim'} numberOfLines={1}>
            {f.playing ? `Playing ${friendStatus(f)}` : friendStatus(f)}
          </Txt>
          {f.playing ? <Txt variant="small" tone="dim" numberOfLines={1}>{f.playing.name} · {f.playing.groupName}</Txt> : null}
        </View>
      </Pressable>
      {f.playing
        ? <Button small testID={`join-${f.user.username}`} label={f.playing.member ? 'Join table' : 'View group'} onPress={() => openFriend(f)} />
        : <Button small kind="secondary" label="Message" onPress={() => message(f)} />}
    </Row>
  );

  const chatRow = (c: Conversation) => {
    const fresh = isUnread(c, seen);
    return (
      <Pressable key={c.user.id} testID={`chat-${c.user.username}`} accessibilityRole="button"
        accessibilityLabel={`${c.user.displayName}${fresh ? ', new message' : ''}: ${previewText(c.lastText)}`} onPress={() => message(c)}
        style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.sm }}>
        <Bust user={c.user} size={50} dot={c.online ? colors.positive : undefined} />
        <View style={{ flex: 1 }}>
          <Txt numberOfLines={1} style={{ fontWeight: fresh ? '800' : '600' }}>{c.user.displayName}</Txt>
          <Txt variant="small" tone={fresh ? undefined : 'dim'} numberOfLines={1} style={{ fontWeight: fresh ? '700' : '400' }}>
            {c.fromMe ? 'You: ' : ''}{previewText(c.lastText)}
          </Txt>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          <Txt variant="tiny" tone="dim">{ago(c.lastAt)}</Txt>
          {fresh ? <View testID={`unread-${c.user.username}`} style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent }} /> : null}
        </View>
      </Pressable>
    );
  };

  const personRow = (p: Person) => {
    const friend = byId.get(p.user.id);
    return (
      <Row key={p.user.id} between style={{ paddingVertical: space.sm }}>
        <Row style={{ flex: 1 }}>
          <Bust user={p.user} size={46} dot={p.online ? colors.positive : undefined} />
          <View style={{ flex: 1 }}>
            <Txt numberOfLines={1} style={{ fontWeight: '600' }}>{p.user.displayName}</Txt>
            <Txt variant="small" tone="dim" numberOfLines={1}>
              @{p.user.username}{p.sharedGroups > 0 ? ` · ${p.sharedGroups} ${p.sharedGroups === 1 ? 'group' : 'groups'} in common` : ''}
            </Txt>
          </View>
        </Row>
        {p.relation === 'none' ? <Button small testID={`add-${p.user.username}`} label="Add friend" onPress={() => add(p.user.username)} busy={action.busy} /> : null}
        {p.relation === 'outgoing' ? <Button small kind="ghost" label="Requested · Cancel" onPress={() => remove(p.user.id)} /> : null}
        {p.relation === 'incoming' ? <Button small testID={`accept-${p.user.username}`} label="Accept" onPress={() => accept(p.user.id)} /> : null}
        {p.relation === 'friends' ? (
          friend?.playing ? <Button small label="Join" onPress={() => openFriend(friend)} /> : <Button small kind="secondary" label="Message" onPress={() => message(p)} />
        ) : null}
      </Row>
    );
  };

  const groupCard = (g: GroupSummary) => (
    <Card key={g.id} testID={`group-card-${g.id}`} onPress={() => router.push(`/group/${g.id}`)} style={{ marginBottom: space.sm }}>
      <Row between>
        <Txt variant="h3" numberOfLines={1} style={{ flex: 1 }}>{g.name}</Txt>
        {g.myRole === 'owner' ? <Tag label="Owner" color={colors.owner} /> : null}
        {g.myRole === 'admin' ? <Tag label="Admin" color={colors.admin} /> : null}
        {g.privacy === 'private' ? <Tag label="Private" /> : null}
        {g.myRole === null && g.privacy === 'public' ? <Button small testID={`join-group-${g.name}`} label="Join" onPress={() => joinGroup(g)} busy={action.busy} /> : null}
      </Row>
      {g.description ? <Txt variant="small" tone="dim" numberOfLines={2} style={{ marginTop: space.xs }}>{g.description}</Txt> : null}
      <Txt variant="small" tone={g.liveTables > 0 ? 'positive' : 'dim'} style={{ marginTop: space.xs }}>
        {g.memberCount.toLocaleString('en-US')} members · {g.liveTables} live {g.liveTables === 1 ? 'table' : 'tables'}
      </Txt>
    </Card>
  );

  const matches = (text: string) => text.toLowerCase().includes(q.toLowerCase());
  const foundGroups = searching ? [...mine, ...discover].filter((g) => matches(g.name) || matches(g.description)) : [];

  return (
    <Screen title="Social" right={<Button small testID="new-group" label="New group" onPress={() => router.push('/new-group')} />}>
      <Input testID="social-search" value={query} onChangeText={setQuery} placeholder="Search people and groups"
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" />
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      {friends.error ? <Banner tone="negative" text={friends.error} action={{ label: 'Retry', onPress: () => void refresh() }} /> : null}

      {searching ? (
        <>
          <Section title="People">
            {people === null ? <Txt tone="dim">Searching…</Txt> : null}
            {people?.length === 0 ? <Empty text={`Nobody found for "${q}". Usernames are matched from their first letter.`} /> : null}
            {people?.map(personRow)}
          </Section>
          <Section title="Groups">
            {foundGroups.length === 0 ? <Empty text={`No group found for "${q}".`} /> : null}
            {foundGroups.map(groupCard)}
          </Section>
        </>
      ) : (
        <>
          <View style={{ marginBottom: space.md }}><StoriesRow /></View>
          <ChipRow>
            <Chip testID="social-friends" label={`Friends${current.length > 0 ? ` · ${current.length}` : ''}`} selected={tab === 'friends'} onPress={() => setTab('friends')} />
            <Chip testID="social-messages" label={`Messages${unread > 0 ? ` · ${unread} new` : ''}`} selected={tab === 'messages'} onPress={() => setTab('messages')} />
            <Chip testID="social-groups" label={`Groups${mine.length > 0 ? ` · ${mine.length}` : ''}`} selected={tab === 'groups'} onPress={() => setTab('groups')} />
          </ChipRow>

          {tab === 'friends' ? (
            <>
              {incoming.length > 0 ? (
                <Section title="Requests">
                  {incoming.map((f) => (
                    <Row key={f.user.id} between style={{ paddingVertical: space.sm }}>
                      <Row style={{ flex: 1 }}>
                        <Avatar user={f.user} size={44} />
                        <View style={{ flex: 1 }}>
                          <Txt numberOfLines={1} style={{ fontWeight: '600' }}>{f.user.displayName}</Txt>
                          <Txt variant="small" tone="dim">@{f.user.username}</Txt>
                        </View>
                      </Row>
                      <Row>
                        <Button small testID={`accept-${f.user.username}`} label="Accept" onPress={() => accept(f.user.id)} />
                        <Button small kind="ghost" label="Decline" onPress={() => remove(f.user.id)} />
                      </Row>
                    </Row>
                  ))}
                </Section>
              ) : null}
              <Section title="Your friends">
                {friends.data && current.length === 0 ? <Empty text="No friends yet. Search for someone above, or add people from your groups below." /> : null}
                {current.map(friendRow)}
              </Section>
              {suggested.data && suggested.data.length > 0 ? (
                <Section title="People in your groups">
                  {suggested.data.map(personRow)}
                </Section>
              ) : null}
              {outgoing.length > 0 ? (
                <Section title="Sent">
                  {outgoing.map((f) => (
                    <Row key={f.user.id} between style={{ paddingVertical: space.sm }}>
                      <Row style={{ flex: 1 }}>
                        <Avatar user={f.user} size={44} />
                        <Txt numberOfLines={1} style={{ flex: 1 }}>{f.user.displayName}</Txt>
                      </Row>
                      <Button small kind="ghost" label="Cancel" onPress={() => remove(f.user.id)} />
                    </Row>
                  ))}
                </Section>
              ) : null}
            </>
          ) : tab === 'messages' ? (
            <>
              {chats.error ? <Banner tone="negative" text={chats.error} action={{ label: 'Retry', onPress: () => void chats.reload() }} /> : null}
              {chats.data && conversations.length === 0 ? <Empty text={current.length > 0 ? 'No messages yet. Pick a friend below to say hello.' : 'No messages yet. Add a friend to start talking.'} /> : null}
              {conversations.map(chatRow)}
              {quiet.length > 0 ? (
                <Section title="Start a chat">
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                    {quiet.map((f) => (
                      <Pressable key={f.user.id} testID={`start-chat-${f.user.username}`} accessibilityRole="button" accessibilityLabel={`Message ${f.user.displayName}`}
                        onPress={() => message(f)} style={{ width: 72, alignItems: 'center', gap: 2 }}>
                        <Bust user={f.user} size={46} dot={f.online || f.playing ? colors.positive : undefined} />
                        <Txt variant="tiny" numberOfLines={1} style={{ maxWidth: 70 }}>{f.user.displayName}</Txt>
                      </Pressable>
                    ))}
                  </View>
                </Section>
              ) : null}
            </>
          ) : (
            <>
              {groups.error ? <Banner tone="negative" text={groups.error} action={{ label: 'Retry', onPress: () => void groups.reload() }} /> : null}
              <Section title="Your groups">
                {groups.data && mine.length === 0 ? <Empty text="You are not in a group yet." /> : null}
                {mine.map(groupCard)}
              </Section>
              <Section title="Groups you can join">
                {groups.data && discover.length === 0 ? <Empty text="No other public groups yet." /> : null}
                {discover.map(groupCard)}
              </Section>
              <Section title="Have an invite code?">
                <Row>
                  <View style={{ flex: 1 }}>
                    <Input value={code} onChangeText={setCode} placeholder="Invite code" autoCapitalize="characters" autoCorrect={false} />
                  </View>
                  <Button small label="Open" onPress={joinByCode} busy={action.busy} disabled={code.trim().length < 4} style={{ marginBottom: space.md }} />
                </Row>
              </Section>
            </>
          )}
        </>
      )}
    </Screen>
  );
}
