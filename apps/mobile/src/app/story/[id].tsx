import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import type { StoryFeed } from '@poker/protocol';
import { dmChannel } from '@poker/protocol';
import { SharedHandCard } from '@/components/HandCard';
import { Sky } from '@/components/Logo';
import { Person } from '@/components/Person';
import { Banner, Bust, Button, Loading, Row, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useLoad } from '@/lib/hooks';
import { ago } from '@/lib/inbox';
import { markStorySeen } from '@/lib/seen';
import { lookOf } from '@/lib/look';
import { send } from '@/lib/socket';
import { STICKERS, stickerText } from '@/lib/stickers';
import { notify, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** How long each hand stays up before the next one comes. */
const SECONDS = 9;
/** The stickers offered as a one-tap reply. */
const REPLIES = ['nh', 'wow', 'lol', 'ouch'] as const;

/**
 * One person's story: the hands they posted today, one at a time. Each stays up for a few seconds
 * (the bars along the top show how long is left); tap the right side to skip on, the left to go
 * back. A friend's hand can be answered with a sticker or a message; your own can be taken down.
 */
export default function Story() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useStore((s) => s.me?.user);
  const stories = useLoad(() => api<StoryFeed[]>('GET', '/stories'), []);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const progress = useRef(new Animated.Value(0)).current;

  const feed = stories.data?.find((f) => f.user.id === id) ?? null;
  const item = feed?.items[Math.min(index, (feed?.items.length ?? 1) - 1)] ?? null;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/home'));
  const step = (by: number) => {
    if (!feed) return;
    const next = index + by;
    if (next >= feed.items.length) close();
    else setIndex(Math.max(0, next));
  };

  useEffect(() => {
    if (!item) return;
    void markStorySeen(item.id);
    progress.setValue(0);
    const running = Animated.timing(progress, { toValue: 1, duration: SECONDS * 1000, easing: Easing.linear, useNativeDriver: false });
    running.start(({ finished }) => { if (finished) step(1); });
    return () => running.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item?.id]);

  if (!me) return null;
  if (stories.loading && !stories.data) return <SafeAreaView style={styles.screen}><Loading /></SafeAreaView>;
  if (!feed || !item) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Banner tone="warning" text={stories.error ?? 'This story has ended. Stories last 24 hours.'} />
          <Button label="Back" kind="secondary" onPress={close} />
        </View>
      </SafeAreaView>
    );
  }

  const reply = (code: string) => {
    send({ type: 'chat.send', channel: dmChannel(me.id, feed.user.id), text: stickerText(code) })
      .then(() => notify(`Sent to ${feed.user.displayName}.`))
      .catch((e) => setError(errorText(e)));
  };
  const remove = () => {
    api('DELETE', `/stories/${item.id}`).then(async () => { notify('Taken off your story.'); await stories.reload(); setIndex(0); }).catch((e) => setError(errorText(e)));
  };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <Sky height={300} />
      {/* One bar per hand: done, running, or still to come. */}
      <Row gap={4} style={styles.bars}>
        {feed.items.map((entry, i) => (
          <View key={entry.id} style={styles.bar}>
            <Animated.View style={[styles.barFill, { width: i < index ? '100%' : i > index ? '0%' : progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
          </View>
        ))}
      </Row>
      <Row between style={styles.head}>
        <Row gap={space.sm} style={{ flex: 1 }}>
          <Bust user={feed.user} size={40} />
          <View style={{ flex: 1 }}>
            <Txt numberOfLines={1} style={{ fontWeight: '800' }}>{feed.mine ? 'Your story' : feed.user.displayName}</Txt>
            <Txt variant="small" tone="dim">{ago(item.postedAt) === 'now' ? 'Just now' : `${ago(item.postedAt)} ago`} · hand {Math.min(index, feed.items.length - 1) + 1} of {feed.items.length}</Txt>
          </View>
        </Row>
        <Pressable testID="story-close" accessibilityRole="button" accessibilityLabel="Close" hitSlop={12} onPress={close} style={styles.close}>
          <Txt variant="h2">✕</Txt>
        </Pressable>
      </Row>

      <View style={styles.body}>
        {/* Tap the left third to go back, the rest to go on. */}
        <Pressable testID="story-back" accessibilityLabel="Previous hand" onPress={() => step(-1)} style={styles.left} />
        <Pressable testID="story-next" accessibilityLabel="Next hand" onPress={() => step(1)} style={styles.right} />
        <View style={styles.stage} pointerEvents="box-none">
          <View pointerEvents="none"><Person look={lookOf(feed.user)} size={150} expression="happy" /></View>
          {item.caption ? <View style={styles.caption}><Txt center style={{ fontWeight: '700', color: colors.onAccent }}>{item.caption}</Txt></View> : null}
          <View style={{ alignSelf: 'stretch', marginTop: item.caption ? space.md : -space.md }}>
            <SharedHandCard token={item.token} large />
          </View>
          <Txt variant="small" tone="dim" center style={{ marginTop: space.sm }}>Tap the hand to watch it play out</Txt>
        </View>
      </View>

      <View style={styles.foot}>
        {error ? <Banner tone="negative" text={error} /> : null}
        {feed.mine ? (
          <Button testID="story-remove" kind="secondary" label="Take this hand off my story" onPress={remove} />
        ) : (
          <Row gap={space.sm}>
            {REPLIES.map((code) => {
              const sticker = STICKERS.find((s) => s.code === code)!;
              return (
                <Pressable key={code} testID={`story-reply-${code}`} accessibilityRole="button" accessibilityLabel={`Reply with a sticker: ${sticker.caption}`} onPress={() => reply(code)} style={styles.reply}>
                  <Person look={lookOf(me)} size={44} expression={sticker.face} />
                  <Txt variant="tiny" tone="dim" numberOfLines={1}>{sticker.caption}</Txt>
                </Pressable>
              );
            })}
            <Button small testID="story-message" label="Message" style={{ flex: 1 }}
              onPress={() => router.push(`/dm/${feed.user.id}?name=${encodeURIComponent(feed.user.displayName)}`)} />
          </Row>
        )}
      </View>
    </SafeAreaView>
  );
}


const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  bars: { paddingHorizontal: space.md, paddingTop: space.sm },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  head: { paddingHorizontal: space.md, paddingTop: space.sm },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  left: { position: 'absolute', left: 0, top: 0, bottom: 0, width: '33%' },
  right: { position: 'absolute', right: 0, top: 0, bottom: 0, width: '67%' },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  caption: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: space.sm, marginTop: -space.md, maxWidth: '90%' },
  foot: { padding: space.md, gap: space.sm, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  reply: { width: 58, alignItems: 'center', gap: 2 },
});
