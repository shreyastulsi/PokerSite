import { useCallback, useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { StoryTrayEntry } from '@poker/protocol';
import { Bust, Txt } from '@/components/ui';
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
 * The stories tray: what your friends posted in the last day, and your own. Each person is a tile
 * shaped like a playing card with their avatar standing in it. A bright edge means there is
 * something you have not looked at; a gold edge that breathes means they are at a table right now.
 * Your own tile comes first, and its plus opens the composer. With `quiet`, the row is left out
 * altogether until somebody has posted something.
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

  const tile = (entry: StoryTrayEntry) => {
    const fresh = entry.unseen > 0;
    const user = entry.user;
    return (
      <Pressable key={user.id} testID={`story-${user.username}`} accessibilityRole="button"
        accessibilityLabel={`${user.displayName}'s story${entry.live ? `, playing at ${entry.live.name}` : ''}${fresh ? `, ${entry.unseen} new` : ''}`}
        onPress={() => router.push(`/story/${user.id}`)} style={styles.tileWrap}>
        <View style={[styles.tile, entry.live ? styles.live : fresh ? styles.fresh : styles.seen]}>
          <Bust user={user} size={50} expression={entry.live || fresh ? 'happy' : 'neutral'} />
          {entry.live ? <LiveRing /> : null}
          {fresh ? <View style={styles.count}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{entry.unseen}</Txt></View> : null}
        </View>
        <Txt variant="tiny" tone={entry.live ? 'positive' : fresh ? undefined : 'dim'} numberOfLines={1} style={{ maxWidth: 66, fontWeight: fresh || entry.live ? '700' : '500' }}>
          {entry.live ? 'Playing' : user.displayName}
        </Txt>
      </Pressable>
    );
  };

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID="stories-row">
      <View style={styles.tileWrap}>
        <Pressable testID="story-mine" accessibilityRole="button" accessibilityLabel={mine ? 'Your story' : 'Post to your story'}
          onPress={() => router.push(mine ? `/story/${me.id}` : '/post')}>
          <View style={[styles.tile, mine ? styles.fresh : styles.empty]}>
            <Bust user={me} size={50} />
          </View>
        </Pressable>
        <Pressable testID="story-post" accessibilityRole="button" accessibilityLabel="Post" hitSlop={8} onPress={() => router.push('/post')} style={styles.plus}>
          <Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900', fontSize: 15, lineHeight: 17 }}>+</Txt>
        </Pressable>
        <Txt variant="tiny" tone="dim" numberOfLines={1}>You</Txt>
      </View>
      {others.map(tile)}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { gap: space.sm, paddingVertical: space.xs },
  tileWrap: { alignItems: 'center', gap: 4, width: 68 },
  // The tile is a little playing card: the avatar stands in it, cut off by its bottom edge.
  tile: { width: 62, height: 76, borderRadius: 10, borderWidth: 2.5, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'flex-end', overflow: 'hidden' },
  fresh: { borderColor: colors.accent },
  seen: { borderColor: colors.border },
  live: { borderColor: 'transparent' },
  liveRing: { borderRadius: 8, borderWidth: 2.5, borderColor: colors.positive, margin: -2.5 },
  empty: { borderColor: colors.border, borderStyle: 'dashed' },
  plus: { position: 'absolute', right: 0, top: 58, width: 22, height: 22, borderRadius: 11, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', right: 3, top: 3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
