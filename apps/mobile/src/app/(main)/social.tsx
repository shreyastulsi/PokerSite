import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { Conversation, Friend, StoryPost } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { Icon, type IconName } from '@/components/Icons';
import { FeedTile } from '@/components/social/FeedTile';
import { StoriesRow } from '@/components/StoriesRow';
import { Bust, Button, GlassFace, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { wallFirstScreen, wallShape } from '@/lib/feedWall';
import { useLoad, usePoll } from '@/lib/hooks';
import { sortFriends } from '@/lib/lobby';
import { stories } from '@/lib/social';
import { setState, useStore } from '@/lib/store';
import { colors, space } from '@/theme';

/** Links written for the old three-pane screen still land in the right place. */
const oldLink = (value: unknown): '/chats' | '/people' | null =>
  (value === 'chats' || value === 'messages' ? '/chats' : value === 'people' || value === 'friends' || value === 'groups' ? '/people' : null);

/**
 * The Social tab: the stories row, then the feed as a wall of tiles three across and edge to edge
 * (what friends posted today, newest first: hands playing by themselves, invitations to their games
 * and groups, sessions, short posts). A tap opens the post. Chats and People are one tap away at the
 * top right, each with a count when something is waiting. Your own face at the top left opens your
 * profile, where you change your avatar.
 */
export default function Social() {
  const params = useLocalSearchParams<{ tab?: string }>();
  const me = useStore((s) => s.me?.user);
  const storiesVersion = useStore((s) => s.storiesVersion);
  const [box, setBox] = useState({ width: 0, height: 0 });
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
  const posts = feed.data ?? [];
  // The dot on the Social tab: conversations with something new, and people asking to be friends.
  useEffect(() => { setState({ socialWaiting: unread + requests }); }, [unread, requests]);

  // Hands play only while they are on screen. Until the list has said which tiles those are, the first screenful plays.
  const shape = useMemo(() => wallShape(box.width), [box.width]);
  const [inView, setInView] = useState<Set<string> | null>(null);
  const onViewable = useRef((info: { viewableItems: { item: StoryPost }[] }) => {
    setInView(new Set(info.viewableItems.map((token) => token.item.item.id)));
  }).current;
  const viewability = useRef({ itemVisiblePercentThreshold: 25 }).current;
  const first = wallFirstScreen(shape, box.height);

  if (!me) return null;
  const corner = (testID: string, icon: IconName, label: string, count: number, to: '/chats' | '/people') => (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={count > 0 ? `${label}, ${count} waiting` : label} onPress={() => router.push(to)} style={styles.round}>
      <GlassFace lit={count > 0} />
      <Icon name={icon} color={count > 0 ? colors.accent : colors.text} size={22} />
      {count > 0 ? <View testID={`${testID}-count`} style={styles.badge}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{count}</Txt></View> : null}
    </Pressable>
  );

  const head = (
    <View style={styles.head}>
      <StoriesRow />
      <Row between style={{ marginTop: space.lg }}>
        <Txt variant="h3">Feed</Txt>
        <Button small kind="secondary" testID="feed-invite" icon="go" label="Invite friends" onPress={() => router.push('/post?kind=invite')} />
      </Row>
    </View>
  );
  const empty = !feed.data ? undefined : (
    <View testID="feed-empty" style={styles.quiet}>
      <Bear size={120} />
      <Txt variant="h2" center style={{ marginTop: space.sm }}>{current.length === 0 ? 'Bring your people' : 'Quiet out here'}</Txt>
      <Txt tone="dim" center style={{ marginTop: 4 }}>{current.length === 0 ? 'Add friends to see their hands and join their games.' : 'Nobody has posted today. Go first.'}</Txt>
      <Row gap={space.sm} wrap style={{ marginTop: space.lg, justifyContent: 'center' }}>
        <Button small icon="cards" label="Post a hand" onPress={() => router.push('/post')} />
        <Button small kind="secondary" icon="search" label="Find people" onPress={() => router.push('/people')} />
      </Row>
    </View>
  );

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']} onLayout={(e) => setBox({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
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
      <FlatList
        testID="social-feed" style={{ flex: 1 }} contentContainerStyle={styles.body}
        data={shape.tileWidth > 0 ? posts : []} keyExtractor={(post) => post.item.id}
        numColumns={shape.columns} columnWrapperStyle={{ gap: shape.gap, marginBottom: shape.gap }}
        ListHeaderComponent={head} ListEmptyComponent={empty}
        onViewableItemsChanged={onViewable} viewabilityConfig={viewability}
        renderItem={({ item, index }) => (
          <FeedTile post={item} width={shape.tileWidth} height={shape.tileHeight} play={inView ? inView.has(item.item.id) : index < first} />
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: space.lg, paddingTop: space.sm, minHeight: 52 },
  body: { paddingTop: space.sm, paddingBottom: 110 },
  head: { paddingHorizontal: space.lg, paddingBottom: space.sm },
  me: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.accent },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 5, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  quiet: { alignItems: 'center', paddingVertical: space.xl, paddingHorizontal: space.lg },
});
