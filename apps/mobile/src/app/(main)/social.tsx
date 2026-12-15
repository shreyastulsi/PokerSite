import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { Conversation, Friend, GroupSummary, Person, StoryItem, PublicUser } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { FriendSquare, openFriend } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { StoriesRow } from '@/components/StoriesRow';
import { StoryTile } from '@/components/story/StoryTile';
import { Banner, Bust, Button, Card, Empty, GlassFace, IceFace, Input, Row, Section, Tag, Txt, glow } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad, usePoll } from '@/lib/hooks';
import { ago, previewText } from '@/lib/inbox';
import { friendStatus, friendTables, sortFriends, stakeLabel } from '@/lib/lobby';
import { people, stories } from '@/lib/social';
import { setState, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

type GroupLists = { mine: GroupSummary[]; discover: GroupSummary[] };
const PANES = ['now', 'chats', 'people'] as const;
type Pane = (typeof PANES)[number];
const PANE_LABEL: Record<Pane, string> = { now: 'Now', chats: 'Chats', people: 'People' };
/** The old links into this screen still land somewhere sensible. */
const paneFor = (value: unknown): Pane | null =>
  (value === 'now' || value === 'chats' || value === 'people' ? value : value === 'messages' ? 'chats' : value === 'friends' || value === 'groups' ? 'people' : null);
/** How many friends' stories the Now pane opens up as tiles, and how many of those play at once. */
const TILES = 8;
const PLAYING = 2;

/**
 * The Social tab. Along the top, the stories tray. Under it three panes you swipe between: Now
 * (friends at tables and today's stories, playing), Chats, and People (friends, requests, groups).
 * The switch for the panes floats at the bottom, by the thumb. One search finds people and groups.
 */
export default function Social() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const me = useStore((s) => s.me?.user);
  const storiesVersion = useStore((s) => s.storiesVersion);
  const [pane, setPane] = useState<Pane>(paneFor(params.tab) ?? 'now');
  const [width, setWidth] = useState(0);
  const pager = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Person[] | null>(null);
  const [code, setCode] = useState('');
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const groups = useLoad(() => api<GroupLists>('GET', '/groups'), []);
  const suggested = useLoad(() => api<Person[]>('GET', '/people/suggested'), []);
  const chats = useLoad(() => api<Conversation[]>('GET', '/messages'), []);
  const tray = useLoad(() => stories.tray(), []);
  const blocked = useLoad(() => people.blocked(), []);
  const action = useAction();
  usePoll(() => { void friends.reload(); void chats.reload(); }, 8000);
  useFocusEffect(useCallback(() => { void chats.reload(); }, [chats.reload]));
  useEffect(() => { if (storiesVersion > 0) void tray.reload(); }, [storiesVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (to: Pane) => {
    setPane(to);
    pager.current?.scrollTo({ x: PANES.indexOf(to) * width, animated: true });
  };
  useEffect(() => { const to = paneFor(params.tab); if (to) go(to); }, [params.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (width > 0) pager.current?.scrollTo({ x: PANES.indexOf(pane) * width, animated: false }); }, [width]); // eslint-disable-line react-hooks/exhaustive-deps
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (width <= 0) return;
    const at = PANES[Math.max(0, Math.min(PANES.length - 1, Math.round(e.nativeEvent.contentOffset.x / width)))]!;
    if (at !== pane) setPane(at);
  };

  // One story of each of the first few posters, opened up as a tile on the Now pane. The tray carries it.
  const posters = useMemo(() => (tray.data?.entries ?? []).filter((e) => !e.mine && e.cover).slice(0, TILES), [tray.data]);

  // Search people on the server a moment after the typing stops.
  const q = query.trim();
  const searching = searchOpen && q.length >= 2;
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
  const conversations = chats.data ?? [];
  const unread = conversations.filter((c) => c.unread > 0).length;
  const quiet = current.filter((f) => !conversations.some((c) => c.user.id === f.user.id));
  const mine = groups.data?.mine ?? [];
  const discover = groups.data?.discover ?? [];
  const atTables = current.filter((f) => friendTables(f).length > 0);
  const waiting: Record<Pane, number> = { now: 0, chats: unread, people: incoming.length };
  // The dot on the Social tab: conversations with something new, and people asking to be friends.
  useEffect(() => { setState({ socialWaiting: unread + incoming.length }); }, [unread, incoming.length]);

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

  const chatRow = (c: Conversation) => {
    const fresh = c.unread > 0;
    return (
      <Pressable key={c.user.id} testID={`chat-${c.user.username}`} accessibilityRole="button"
        accessibilityLabel={`${c.user.displayName}${fresh ? `, ${c.unread} new` : ''}: ${previewText(c.lastText)}`} onPress={() => message(c.user)} style={[styles.line, styles.row]}>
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
  };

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
  // Nothing is drawn in the grid until the screen has been measured.
  const tileWidth = Math.max(0, Math.floor((width - space.lg * 2 - space.sm) / 2));
  // Each poster's newest item they have something new in, or simply their newest.
  const tiles = posters.map((entry) => ({ user: entry.user, item: entry.cover as StoryItem }));

  const now = (
    <>
      {atTables.length > 0 ? (
        <View style={{ marginBottom: space.lg }}>
          <Row between style={{ marginBottom: space.sm }}>
            <Txt variant="h3">At the tables</Txt>
            <Txt variant="small" tone="positive" style={{ fontWeight: '700' }}>{atTables.length} playing</Txt>
          </Row>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
            {atTables.map((f) => {
              const table = friendTables(f)[0]!;
              return (
                <Pressable key={f.user.id} testID={`now-friend-${f.user.username}`} accessibilityRole="button"
                  accessibilityLabel={`${f.user.displayName} is playing at ${table.name}. Join.`} onPress={() => openFriend(f)} style={styles.seatCard}>
                  <FriendSquare user={f.user} size={58} lit expression="happy" count={friendTables(f).length > 1 ? friendTables(f).length : undefined} />
                  <Txt numberOfLines={1} style={{ fontWeight: '800', marginTop: 6 }}>{f.user.displayName}</Txt>
                  <Txt variant="tiny" tone="dim" numberOfLines={1}>{table.name}</Txt>
                  <Txt variant="tiny" tone="accent" numberOfLines={1} style={{ fontWeight: '800' }}>{table.game} · {stakeLabel(table)}</Txt>
                  <View style={[styles.joinPill, glow]}><IceFace /><Txt variant="small" style={{ fontWeight: '800', color: colors.onAccent }}>{table.member ? 'Join' : 'View'}</Txt></View>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {tiles.length > 0 && tileWidth > 0 ? (
        <>
          <Txt variant="h3" style={{ marginBottom: space.sm }}>Today</Txt>
          <View style={styles.grid}>
            {tiles.map((t, i) => (
              <StoryTile key={t.item.id} testID={`now-story-${t.user.username}`} item={t.item} user={t.user} width={tileWidth} play={pane === 'now' && i < PLAYING}
                onPress={() => router.push(`/story/${t.user.id}`)} />
            ))}
          </View>
        </>
      ) : (
        <View testID="now-empty" style={styles.quiet}>
          <Bear size={120} />
          <Txt variant="h2" center style={{ marginTop: space.sm }}>{current.length === 0 ? 'Bring your people' : 'Quiet out here'}</Txt>
          <Txt tone="dim" center style={{ marginTop: 4 }}>{current.length === 0 ? 'Add friends to see their hands and join their tables.' : 'Nobody has posted today. Go first.'}</Txt>
          <Row gap={space.sm} wrap style={{ marginTop: space.lg, justifyContent: 'center' }}>
            <Button small icon="cards" label="Post a hand" onPress={() => router.push('/post')} />
            <Button small kind="secondary" icon="search" label="Find people" onPress={() => go('people')} />
            <Button small kind="secondary" icon="go" label="Invite" onPress={() => router.push('/post?kind=invite')} />
          </Row>
        </View>
      )}
    </>
  );

  const chatsPane = (
    <>
      {chats.error ? <Banner tone="negative" text={chats.error} action={{ label: 'Retry', onPress: () => void chats.reload() }} /> : null}
      {chats.data && conversations.length === 0 ? <Empty text={current.length > 0 ? 'No messages yet. Pick a friend below to say hello.' : 'No messages yet. Add a friend to start talking.'} /> : null}
      {conversations.map(chatRow)}
      {mine.length > 0 ? (
        <Section title="Group chats">
          {mine.map((g) => (
            <Pressable key={g.id} testID={`group-chat-${g.id}`} accessibilityRole="button" accessibilityLabel={`${g.name} group chat`} onPress={() => router.push(`/group/${g.id}`)} style={[styles.line, styles.row]}>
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
    </>
  );

  const peoplePane = (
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

  if (!me) return null;
  const body: Record<Pane, React.ReactNode> = { now, chats: chatsPane, people: peoplePane };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      <View style={styles.top}>
        <Row between style={{ minHeight: 44 }}>
          {searchOpen ? (
            <View style={{ flex: 1 }}>
              <Input testID="social-search" value={query} onChangeText={setQuery} placeholder="Search people and groups" autoFocus
                autoCapitalize="none" autoCorrect={false} returnKeyType="search" style={{ borderRadius: radius.pill, paddingHorizontal: space.lg, minHeight: 44 }} />
            </View>
          ) : <Txt variant="h1">Social</Txt>}
          <Pressable testID="social-search-toggle" accessibilityRole="button" accessibilityLabel={searchOpen ? 'Close search' : 'Search people and groups'}
            onPress={() => { setSearchOpen(!searchOpen); setQuery(''); }} style={[styles.round, searchOpen && { marginBottom: space.md }]}>
            <GlassFace lit={searchOpen} />
            {searchOpen ? <Txt style={{ fontWeight: '800' }}>✕</Txt> : <Icon name="search" color={colors.text} size={20} />}
          </Pressable>
        </Row>
        {action.error ? <Banner tone="negative" text={action.error} /> : null}
        {searching ? null : <View style={{ marginTop: space.xs }}><StoriesRow /></View>}
      </View>

      {searching ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.pane} keyboardShouldPersistTaps="handled">
          <Txt variant="h3" style={{ marginBottom: space.xs }}>People</Txt>
          {found === null ? <Txt tone="dim">Searching…</Txt> : null}
          {found?.length === 0 ? <Empty text={`Nobody found for "${q}". Usernames are matched from their first letter.`} /> : null}
          {found?.map(personRow)}
          <Section title="Groups">
            {foundGroups.length === 0 ? <Empty text={`No group found for "${q}".`} /> : null}
            {foundGroups.map(groupCard)}
          </Section>
        </ScrollView>
      ) : (
        <>
          <ScrollView ref={pager} testID="social-panes" horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} style={{ flex: 1 }}>
            {PANES.map((key) => (
              <ScrollView key={key} testID={`pane-${key}`} style={{ width }} contentContainerStyle={styles.pane} keyboardShouldPersistTaps="handled">
                {body[key]}
              </ScrollView>
            ))}
          </ScrollView>
          {/* The switch for the panes, floating where a thumb rests. */}
          <View pointerEvents="box-none" style={styles.switchWrap}>
            <View style={styles.switch} accessibilityRole="tablist">
              {PANES.map((key) => {
                const on = pane === key;
                return (
                  <Pressable key={key} testID={`social-${key}`} accessibilityRole="tab" accessibilityState={{ selected: on }}
                    accessibilityLabel={`${PANE_LABEL[key]}${waiting[key] > 0 ? `, ${waiting[key]} waiting` : ''}`} onPress={() => go(key)} style={styles.switchKey}>
                    {on ? <IceFace /> : null}
                    <Txt variant="small" style={{ fontWeight: '800', color: on ? colors.onAccent : colors.text }}>{PANE_LABEL[key]}</Txt>
                    {waiting[key] > 0 ? (
                      <View testID={`social-${key}-count`} style={[styles.badge, on && { backgroundColor: colors.onAccent }]}>
                        <Txt variant="tiny" style={{ color: on ? colors.accent : colors.onAccent, fontWeight: '800' }}>{waiting[key]}</Txt>
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: space.lg, paddingTop: space.sm },
  pane: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: 96 },
  line: { paddingVertical: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginLeft: space.sm },
  badge: { minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  quiet: { alignItems: 'center', paddingVertical: space.xl },
  seatCard: { width: 132, alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingVertical: space.md, paddingHorizontal: space.sm },
  joinPill: { marginTop: space.sm, alignSelf: 'stretch', minHeight: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  groupMark: { width: 50, height: 50, borderRadius: 14, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  switchWrap: { position: 'absolute', left: 0, right: 0, bottom: 12, alignItems: 'center' },
  switch: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, padding: 4, gap: 2, boxShadow: `0px 8px 22px ${colors.overlay}` },
  switchKey: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 40, paddingHorizontal: 18, borderRadius: radius.pill },
});
