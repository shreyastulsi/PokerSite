import { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { StoryTrayEntry } from '@poker/protocol';
import { Avatar, Txt } from '@/components/ui';
import { useLoad, usePoll } from '@/lib/hooks';
import { stories } from '@/lib/social';
import { useStore } from '@/lib/store';
import { colors, space } from '@/theme';

/** A ring that breathes: this person is sitting at a table right now. */
function LiveRing() {
  const glow = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(glow, { toValue: 0.25, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(glow, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [glow]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.liveRing, { opacity: glow }]} />;
}

/**
 * The stories tray: what your friends posted in the last day, and your own. Each person is a round
 * face with a ring: a bright ring means there is something you have not looked at, a faint one means
 * you have seen it all, and a gold ring that breathes means they are at a table right now. One tap
 * opens their story. Your own face comes first, and its plus opens the composer. With `quiet`, the
 * row is left out altogether until somebody has posted something.
 */
export function StoriesRow(props: { quiet?: boolean }) {
  const me = useStore((s) => s.me?.user);
  const version = useStore((s) => s.storiesVersion);
  const tray = useLoad(() => stories.tray(), []);
  // The server says when a story goes up or comes down; the slow poll only covers a missed message.
  usePoll(() => void tray.reload(), 60_000);
  useEffect(() => { if (version > 0) void tray.reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  useFocusEffect(useCallback(() => { void tray.reload(); }, [tray.reload]));
  if (!me) return null;

  const entries = tray.data?.entries ?? [];
  const mine = entries.find((e) => e.mine);
  const others = entries.filter((e) => !e.mine);
  if (props.quiet && entries.length === 0) return null;

  const face = (entry: StoryTrayEntry) => {
    const fresh = entry.unseen > 0;
    const user = entry.user;
    return (
      <Pressable key={user.id} testID={`story-${user.username}`} accessibilityRole="button"
        accessibilityLabel={`${user.displayName}'s story${entry.live ? `, playing at ${entry.live.name}` : ''}${fresh ? `, ${entry.unseen} new` : ''}`}
        onPress={() => router.push(`/story/${user.id}`)} style={({ pressed }) => [styles.wrap, pressed && { transform: [{ scale: 0.95 }] }]}>
        <View style={[styles.ring, entry.live ? styles.live : fresh ? styles.fresh : styles.seen]}>
          <Avatar user={user} size={FACE} expression={entry.live || fresh ? 'happy' : 'neutral'} />
          {entry.live ? <LiveRing /> : null}
        </View>
        {entry.live ? <View style={styles.liveTag}><Txt variant="tiny" style={styles.liveText}>LIVE</Txt></View> : null}
        <Txt variant="tiny" tone={fresh || entry.live ? undefined : 'dim'} numberOfLines={1} style={{ maxWidth: RING + 4, fontWeight: fresh || entry.live ? '700' : '500' }}>
          {user.displayName}
        </Txt>
      </Pressable>
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID="stories-row">
      <View style={styles.wrap}>
        <Pressable testID="story-mine" accessibilityRole="button" accessibilityLabel={mine ? 'Your story' : 'Post to your story'}
          onPress={() => router.push(mine ? `/story/${me.id}` : '/post')}>
          <View style={[styles.ring, mine ? styles.fresh : styles.empty]}>
            <Avatar user={me} size={FACE} />
          </View>
        </Pressable>
        <Pressable testID="story-post" accessibilityRole="button" accessibilityLabel="Post" hitSlop={8} onPress={() => router.push('/post')} style={styles.plus}>
          <Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900', fontSize: 15, lineHeight: 17 }}>+</Txt>
        </Pressable>
        <Txt variant="tiny" tone="dim" numberOfLines={1}>You</Txt>
      </View>
      {others.map(face)}
    </ScrollView>
  );
}

/** The face, and the ring that stands a little way off it. */
const FACE = 60;
const RING = FACE + 10;

const styles = StyleSheet.create({
  row: { gap: space.md, paddingVertical: space.xs },
  wrap: { alignItems: 'center', gap: 5, width: RING + 4 },
  ring: { width: RING, height: RING, borderRadius: RING / 2, borderWidth: 2.5, alignItems: 'center', justifyContent: 'center' },
  fresh: { borderColor: colors.accent },
  seen: { borderColor: colors.border },
  live: { borderColor: 'transparent' },
  liveRing: { borderRadius: RING / 2, borderWidth: 2.5, borderColor: colors.positive, margin: -2.5 },
  empty: { borderColor: colors.border, borderStyle: 'dashed' },
  plus: { position: 'absolute', right: 0, top: RING - 20, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  liveTag: { position: 'absolute', top: RING - 9, paddingHorizontal: 6, height: 15, borderRadius: 8, backgroundColor: colors.positive, borderWidth: 1.5, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  liveText: { color: colors.bg, fontWeight: '900', fontSize: 9, lineHeight: 11, letterSpacing: 0.5 },
});
