import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, GroupSummary, Person, PublicUser } from '@poker/protocol';
import { openFriend } from '@/components/FriendsStrip';
import { Banner, Bust, Button, Card, Empty, Input, Row, Screen, Section, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad, usePoll } from '@/lib/hooks';
import { friendStatus, sortFriends } from '@/lib/lobby';
import { people } from '@/lib/social';
import { colors, radius, space } from '@/theme';

type GroupLists = { mine: GroupSummary[]; discover: GroupSummary[] };

/**
 * Everybody you know here: one search for people and groups, then requests, friends, people from your
 * groups, your groups and the ones you can join, an invite code, and the people you have blocked.
 */
export default function People() {
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [code, setCode] = useState('');
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const groups = useLoad(() => api<GroupLists>('GET', '/groups'), []);
  const suggested = useLoad(() => api<Person[]>('GET', '/people/suggested'), []);
  const blocked = useLoad(() => people.blocked(), []);
  const action = useAction();
  usePoll(() => { void friends.reload(); }, 8000);

  // Search people on the server a moment after the typing stops.
  const q = query.trim();
  const searching = q.length >= 2;
  useEffect(() => {
    if (!searching) { setFound(null); return; }
    let current = true;
    const timer = setTimeout(() => {
      api<Person[]>('GET', `/people/search?q=${encodeURIComponent(q)}`).then((list) => { if (current) setFound(list); }).catch(() => { if (current) setFound([]); });
    }, 300);
    return () => { current = false; clearTimeout(timer); };
  }, [q, searching]);

  const refresh = async () => {
    await Promise.all([friends.reload(), suggested.reload(), groups.reload()]);
    if (searching) setFound(await api<Person[]>('GET', `/people/search?q=${encodeURIComponent(q)}`).catch(() => []));
  };
  const add = (username: string) => action.run(async () => { await api('POST', '/friends', { username }); await refresh(); });
  const accept = (userId: string) => action.run(async () => { await api('POST', `/friends/${userId}/accept`); await refresh(); });
  const remove = (userId: string) => action.run(async () => { await api('DELETE', `/friends/${userId}`); await refresh(); });
  const joinGroup = (g: GroupSummary) => action.run(async () => { await api('POST', `/groups/${g.id}/join`, {}); router.push(`/group/${g.id}`); });
  const joinByCode = () => action.run(async () => {
    const group = await api<GroupSummary>('GET', `/invites/${encodeURIComponent(code.trim())}`);
    router.push(`/invite/${encodeURIComponent(code.trim())}?groupId=${group.id}`);
  });
  const message = (user: PublicUser) => router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`);
  const profile = (user: PublicUser) => router.push(`/player/${user.id}`);

  const list = friends.data ?? [];
  const current = sortFriends(list);
  const incoming = list.filter((f) => f.state === 'incoming');
  const outgoing = list.filter((f) => f.state === 'outgoing');
  const byId = new Map(list.map((f) => [f.user.id, f]));
  const mine = groups.data?.mine ?? [];
  const discover = groups.data?.discover ?? [];

  const who = (user: PublicUser, size: number, extra?: { dot?: boolean; face?: 'happy' | 'neutral' | 'sleep' }) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${user.displayName}'s profile`} onPress={() => profile(user)}>
      <Bust user={user} size={size} expression={extra?.face} dot={extra?.dot ? colors.positive : undefined} />
    </Pressable>
  );

  const friendRow = (f: Friend) => (
    <Row key={f.user.id} between style={styles.line}>
      {who(f.user, 50, { dot: f.online || !!f.playing, face: f.playing ? 'happy' : f.online ? 'neutral' : 'sleep' })}
      <Pressable accessibilityRole="button" accessibilityLabel={`Message ${f.user.displayName}`} onPress={() => message(f.user)} style={{ flex: 1 }}>
        <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{f.user.displayName}</Txt>
        <Txt variant="small" tone={f.playing || f.online ? 'positive' : 'dim'} numberOfLines={1}>
          {f.playing ? `Playing ${friendStatus(f)}` : friendStatus(f)}
        </Txt>
      </Pressable>
      {f.playing
        ? <Button small testID={`join-${f.user.username}`} label={f.playing.member ? 'Join' : 'View'} onPress={() => openFriend(f)} />
        : <Button small kind="secondary" icon="chat" label="Chat" onPress={() => message(f.user)} />}
    </Row>
  );

  const personRow = (p: Person) => {
    const friend = byId.get(p.user.id);
    return (
      <Row key={p.user.id} between style={styles.line}>
        {who(p.user, 46, { dot: p.online })}
        <Pressable accessibilityRole="button" onPress={() => profile(p.user)} style={{ flex: 1 }}>
          <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{p.user.displayName}</Txt>
          <Txt variant="small" tone="dim" numberOfLines={1}>
            @{p.user.username}{p.sharedGroups > 0 ? ` · ${p.sharedGroups} ${p.sharedGroups === 1 ? 'group' : 'groups'} in common` : ''}
          </Txt>
        </Pressable>
        {p.relation === 'none' ? <Button small testID={`add-${p.user.username}`} icon="plus" label="Add" onPress={() => add(p.user.username)} busy={action.busy} /> : null}
        {p.relation === 'outgoing' ? <Button small kind="ghost" label="Requested" onPress={() => remove(p.user.id)} /> : null}
        {p.relation === 'incoming' ? <Button small testID={`accept-${p.user.username}`} label="Accept" onPress={() => accept(p.user.id)} /> : null}
        {p.relation === 'friends' ? (
          friend?.playing ? <Button small label="Join" onPress={() => openFriend(friend)} /> : <Button small kind="secondary" icon="chat" label="Chat" onPress={() => message(p.user)} />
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

  const everyone = (
    <>
      {friends.error ? <Banner tone="negative" text={friends.error} action={{ label: 'Retry', onPress: () => void refresh() }} /> : null}
      {incoming.length > 0 ? (
        <View style={{ marginBottom: space.md }}>
          <Txt variant="h3" style={{ marginBottom: space.xs }}>Requests</Txt>
          {incoming.map((f) => (
            <Row key={f.user.id} between style={styles.line}>
              {who(f.user, 46)}
              <View style={{ flex: 1 }}>
                <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{f.user.displayName}</Txt>
                <Txt variant="small" tone="dim">@{f.user.username}</Txt>
              </View>
              <Button small testID={`accept-${f.user.username}`} label="Accept" onPress={() => accept(f.user.id)} />
              <Button small kind="ghost" label="No" onPress={() => remove(f.user.id)} />
            </Row>
          ))}
        </View>
      ) : null}
      <Row between style={{ marginBottom: space.xs }}>
        <Txt variant="h3">Friends{current.length > 0 ? ` · ${current.length}` : ''}</Txt>
      </Row>
      {friends.data && current.length === 0 ? <Empty text="No friends yet. Search for someone, or add people from your groups below." /> : null}
      {current.map(friendRow)}
      {suggested.data && suggested.data.length > 0 ? <Section title="People in your groups">{suggested.data.map(personRow)}</Section> : null}
      {outgoing.length > 0 ? (
        <Section title="Sent">
          {outgoing.map((f) => (
            <Row key={f.user.id} between style={styles.line}>
              {who(f.user, 44)}
              <Txt numberOfLines={1} style={{ flex: 1 }}>{f.user.displayName}</Txt>
              <Button small kind="ghost" label="Cancel" onPress={() => remove(f.user.id)} />
            </Row>
          ))}
        </Section>
      ) : null}
      <Section title="Groups" right={<Button small kind="secondary" testID="new-group" icon="plus" label="New group" onPress={() => router.push('/new-group')} />}>
        {groups.error ? <Banner tone="negative" text={groups.error} action={{ label: 'Retry', onPress: () => void groups.reload() }} /> : null}
        {groups.data && mine.length === 0 ? <Empty text="You are not in a group yet." /> : null}
        {mine.map(groupCard)}
      </Section>
      {discover.length > 0 ? <Section title="Groups you can join">{discover.map(groupCard)}</Section> : null}
      <Section title="Have an invite code?">
        <Row>
          <View style={{ flex: 1 }}>
            <Input value={code} onChangeText={setCode} placeholder="Invite code" autoCapitalize="characters" autoCorrect={false} style={{ borderRadius: radius.pill, paddingHorizontal: space.lg }} />
          </View>
          <Button small label="Open" onPress={joinByCode} busy={action.busy} disabled={code.trim().length < 4} style={{ marginBottom: space.md }} />
        </Row>
      </Section>
      {blocked.data && blocked.data.length > 0 ? (
        <Section title="Blocked">
          {blocked.data.map((user) => (
            <Row key={user.id} between style={styles.line}>
              {who(user, 44)}
              <Txt numberOfLines={1} style={{ flex: 1 }}>{user.displayName}</Txt>
              <Button small kind="ghost" testID={`unblock-${user.username}`} label="Unblock" onPress={() => action.run(async () => { await people.block(user.id, false); await blocked.reload(); await refresh(); })} />
            </Row>
          ))}
        </Section>
      ) : null}
    </>
  );

  return (
    <Screen title="People" back>
      <Input testID="social-search" value={query} onChangeText={setQuery} placeholder="Search people and groups"
        autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={{ borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 44 }} />
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      {searching ? (
        <>
          <Txt variant="h3" style={{ marginBottom: space.xs }}>People</Txt>
          {found === null ? <Txt tone="dim">Searching…</Txt> : null}
          {found?.length === 0 ? <Empty text={`Nobody found for "${q}". Usernames are matched from their first letter.`} /> : null}
          {found?.map(personRow)}
          <Section title="Groups">
            {foundGroups.length === 0 ? <Empty text={`No group found for "${q}".`} /> : null}
            {foundGroups.map(groupCard)}
          </Section>
        </>
      ) : everyone}
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { paddingVertical: space.sm },
});
