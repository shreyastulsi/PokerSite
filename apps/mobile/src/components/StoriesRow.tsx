import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { StoryFeed } from '@poker/protocol';
import { Bust, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { seenStories } from '@/lib/seen';
import { useStore } from '@/lib/store';
import { colors, space } from '@/theme';

/**
 * Stories: hands your friends posted in the last day, and your own. Each person is a tile shaped
 * like a playing card with their avatar on it; a bright edge means there is a hand you have not
 * looked at. Your own tile comes first, with a plus when your story is empty. With `quiet`, the
 * row is left out altogether until somebody has posted something.
 */
export function StoriesRow(props: { quiet?: boolean }) {
  const me = useStore((s) => s.me?.user);
  const stories = useLoad(() => api<StoryFeed[]>('GET', '/stories'), []);
  const [seen, setSeen] = useState<string[]>([]);
  usePoll(() => void stories.reload(), 15_000);
  useFocusEffect(useCallback(() => { void stories.reload(); void seenStories().then(setSeen); }, [stories.reload]));
  if (!me) return null;

  const feeds = stories.data ?? [];
  const mine = feeds.find((f) => f.mine);
  const others = feeds.filter((f) => !f.mine);
  if (props.quiet && feeds.length === 0) return null;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} testID="stories-row">
      <Pressable testID="story-mine" accessibilityRole="button" accessibilityLabel={mine ? 'Your story' : 'Your story is empty. Share a hand to start it.'}
        onPress={() => router.push(mine ? `/story/${me.id}` : '/hands')} style={styles.tileWrap}>
        <View style={[styles.tile, mine ? styles.fresh : styles.empty]}>
          <Bust user={me} size={50} />
          {mine ? null : <View style={styles.plus}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900', fontSize: 14, lineHeight: 16 }}>+</Txt></View>}
        </View>
        <Txt variant="tiny" tone="dim" numberOfLines={1}>Your story</Txt>
      </Pressable>
      {others.map((feed) => {
        const fresh = feed.items.some((item) => !seen.includes(item.id));
        return (
          <Pressable key={feed.user.id} testID={`story-${feed.user.username}`} accessibilityRole="button"
            accessibilityLabel={`${feed.user.displayName}'s story, ${feed.items.length} ${feed.items.length === 1 ? 'hand' : 'hands'}${fresh ? ', new' : ''}`}
            onPress={() => router.push(`/story/${feed.user.id}`)} style={styles.tileWrap}>
            <View style={[styles.tile, fresh ? styles.fresh : styles.seen]}>
              <Bust user={feed.user} size={50} expression={fresh ? 'happy' : 'neutral'} />
              {feed.items.length > 1 ? <View style={styles.count}><Txt variant="tiny" style={{ color: colors.text, fontWeight: '800' }}>{feed.items.length}</Txt></View> : null}
            </View>
            <Txt variant="tiny" tone={fresh ? undefined : 'dim'} numberOfLines={1} style={{ maxWidth: 66, fontWeight: fresh ? '700' : '500' }}>{feed.user.displayName}</Txt>
          </Pressable>
        );
      })}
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
  empty: { borderColor: colors.border, borderStyle: 'dashed' },
  plus: { position: 'absolute', right: 3, top: 3, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', right: 3, top: 3, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
});
