import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { Conversation, Friend } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { FriendSquare, openFriend } from '@/components/FriendsStrip';
import { Icon, type IconName } from '@/components/Icons';
import { FeedPost } from '@/components/social/FeedPost';
import { FeedVariant, feedLook } from '@/components/social/FeedVariants';
import { StoriesRow } from '@/components/StoriesRow';
import { Bust, Button, GlassFace, IceFace, Row, Txt, glow } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { friendTables, sortFriends, stakeLabel } from '@/lib/lobby';
import { stories } from '@/lib/social';
import { setState, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** Links written for the old three-pane screen still land in the right place. */
const oldLink = (value: unknown): '/chats' | '/people' | null =>
  (value === 'chats' || value === 'messages' ? '/chats' : value === 'people' || value === 'friends' || value === 'groups' ? '/people' : null);

/**
 * The Social tab: the stories row, friends who are at a table right now, and the feed (what friends
 * posted today, newest first: invitations to their games and groups, hands, sessions). Chats and
 * People are one tap away at the top right, each with a count when something is waiting. Your own
 * face at the top left opens your profile, where you change your avatar.
 */
export default function Social() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const me = useStore((s) => s.me?.user);
  const storiesVersion = useStore((s) => s.storiesVersion);
  const [width, setWidth] = useState(0);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const chats = useLoad(() => api<Conversation[]>('GET', '/messages'), []);
  const feed = useLoad(() => stories.posts(), []);
  usePoll(() => { void friends.reload(); void chats.reload(); }, 8000);
  useFocusEffect(useCallback(() => { void chats.reload(); void friends.reload(); void feed.reload(); }, [chats.reload, friends.reload, feed.reload]));
  useEffect(() => { if (storiesVersion > 0) void feed.reload(); }, [storiesVersion]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const to = oldLink(params.tab); if (to) { router.setParams({ tab: undefined }); router.push(to); } }, [params.tab]);

  const list = friends.data ?? [];
  const current = sortFriends(list);
  const requests = list.filter((f) => f.state === 'incoming').length;
  const unread = (chats.data ?? []).filter((c) => c.unread > 0).length;
  const atTables = current.filter((f) => friendTables(f).length > 0);
  const posts = feed.data ?? [];
  // The dot on the Social tab: conversations with something new, and people asking to be friends.
  useEffect(() => { setState({ socialWaiting: unread + requests }); }, [unread, requests]);

  // Only the hand nearest the middle of the screen plays; the rest hold their first frame.
  const places = useRef(new Map<string, { y: number; height: number }>());
  const feedTop = useRef(0);
  const view = useRef({ y: 0, height: 0 });
  const [playing, setPlaying] = useState<string | null>(null);
  const choose = useCallback(() => {
    const middle = view.current.y + view.current.height / 2 - feedTop.current;
    let best: string | null = null; let gap = Infinity;
    for (const post of posts) {
      if (post.item.kind !== 'hand') continue;
      const place = places.current.get(post.item.id);
      if (!place) continue;
      const away = Math.abs(place.y + place.height / 2 - middle);
      if (away < gap && place.y < middle + view.current.height / 2 && place.y + place.height > middle - view.current.height / 2) { gap = away; best = post.item.id; }
    }
    setPlaying(best);
  }, [posts]);
  useEffect(() => { choose(); }, [choose]);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => { view.current.y = e.nativeEvent.contentOffset.y; choose(); };

  if (!me) return null;
  const look = feedLook();
  const postWidth = Math.max(0, width - space.lg * 2);
  const corner = (testID: string, icon: IconName, label: string, count: number, to: '/chats' | '/people') => (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={count > 0 ? `${label}, ${count} waiting` : label} onPress={() => router.push(to)} style={styles.round}>
      <GlassFace lit={count > 0} />
      <Icon name={icon} color={count > 0 ? colors.accent : colors.text} size={22} />
      {count > 0 ? <View testID={`${testID}-count`} style={styles.badge}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{count}</Txt></View> : null}
    </Pressable>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']} onLayout={(e) => { setWidth(e.nativeEvent.layout.width); view.current.height = e.nativeEvent.layout.height; }}>
      <Row between style={styles.top}>
        <Row gap={space.sm}>
          {/* My own face: my profile, where the avatar is changed and my story is posted. */}
          <Pressable testID="social-me" accessibilityRole="button" accessibilityLabel="My profile" onPress={() => router.push(`/player/${me.id}`)} style={styles.me}>
            <Bust user={me} size={40} />
          </Pressable>
          <Txt variant="h1">Social</Txt>
        </Row>
        <Row gap={space.sm}>
          {corner('social-people', 'social', 'People and groups', requests, '/people')}
          {corner('social-chats', 'chat', 'Chats', unread, '/chats')}
        </Row>
      </Row>
      <ScrollView testID="social-feed" style={{ flex: 1 }} contentContainerStyle={styles.body} onScroll={onScroll} scrollEventThrottle={64}>
        <StoriesRow />

        {atTables.length > 0 && !look ? (
          <View style={{ marginTop: space.lg }}>
            <Row between style={{ marginBottom: space.sm }}>
              <Txt variant="h3">Playing now</Txt>
              <Txt variant="small" tone="positive" style={{ fontWeight: '700' }}>{atTables.length} {atTables.length === 1 ? 'friend' : 'friends'}</Txt>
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

        <View onLayout={(e) => { feedTop.current = e.nativeEvent.layout.y; choose(); }} style={{ marginTop: space.lg }}>
          <Row between style={{ marginBottom: space.sm }}>
            <Txt variant="h3">Feed</Txt>
            <Button small kind="secondary" testID="feed-invite" icon="go" label="Invite friends" onPress={() => router.push('/post?kind=invite')} />
          </Row>
          {look && feed.data ? <FeedVariant look={look} posts={posts} friends={current} width={width} pad={space.lg} /> : null}
          {!look && posts.length > 0 && postWidth > 0 ? posts.map((post) => (
            <View key={post.item.id} onLayout={(e) => { places.current.set(post.item.id, { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height }); if (post.item.kind === 'hand') choose(); }}>
              <FeedPost post={post} width={postWidth} play={playing === post.item.id} />
            </View>
          )) : null}
          {feed.data && posts.length === 0 ? (
            <View testID="feed-empty" style={styles.quiet}>
              <Bear size={120} />
              <Txt variant="h2" center style={{ marginTop: space.sm }}>{current.length === 0 ? 'Bring your people' : 'Quiet out here'}</Txt>
              <Txt tone="dim" center style={{ marginTop: 4 }}>{current.length === 0 ? 'Add friends to see their hands and join their games.' : 'Nobody has posted today. Go first.'}</Txt>
              <Row gap={space.sm} wrap style={{ marginTop: space.lg, justifyContent: 'center' }}>
                <Button small icon="cards" label="Post a hand" onPress={() => router.push('/post')} />
                <Button small kind="secondary" icon="search" label="Find people" onPress={() => router.push('/people')} />
              </Row>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: space.lg, paddingTop: space.sm, minHeight: 52 },
  body: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: 110 },
  me: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.accent },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  quiet: { alignItems: 'center', paddingVertical: space.xl },
  seatCard: { width: 132, alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingVertical: space.md, paddingHorizontal: space.sm },
  joinPill: { marginTop: space.sm, alignSelf: 'stretch', minHeight: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
});
