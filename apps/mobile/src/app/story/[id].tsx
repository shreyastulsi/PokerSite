import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, KeyboardAvoidingView, PanResponder, Platform, Pressable, StyleSheet, TextInput, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import type { FriendTable, Id, PublicUser, SharedHand, StoryFeed, StoryItem, StoryViewer } from '@poker/protocol';
import { MAX_CHAT_LENGTH } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { Sheet } from '@/components/Sheet';
import { HandStage, useHandPlay } from '@/components/story/HandPlay';
import { MenuSheet, ReportSheet, type ReportSubject } from '@/components/story/SafetySheet';
import { StoryCard } from '@/components/story/StoryCard';
import { Banner, Bust, Button, GlassFace, Loading, Row, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { ago } from '@/lib/inbox';
import { lookOf } from '@/lib/look';
import { reactionFace, reactionFor } from '@/lib/reactions';
import { moneyOf, people, stories, storyHand } from '@/lib/social';
import { notify, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** How long a story that is not a hand stays up. A hand lasts as long as it takes to play. */
const SECONDS: Record<Exclude<StoryItem['kind'], 'hand'>, number> = { text: 6, poll: 10, recap: 7, invite: 8, live: 8 };
/** The reactions offered under a story: the viewer's own avatar pulling each face. */
const REACTIONS = ['nh', 'wow', 'lol', 'fire', 'cry', 'love'] as const;
const AUDIENCE_LABEL = { friends: null, close: 'Close friends', group: 'Group only' } as const;

/** Runs `progress` from 0 to 1 over `ms`, holding still while paused, and calls `onDone` at the end. */
function useTimed(progress: Animated.Value, ms: number, paused: boolean, onDone: () => void) {
  const at = useRef(0);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { at.current = 0; progress.setValue(0); }, [progress]);
  useEffect(() => {
    if (paused) return;
    const run = Animated.timing(progress, { toValue: 1, duration: Math.max(1, ms * (1 - at.current)), easing: Easing.linear, useNativeDriver: false });
    run.start(({ finished }) => { if (finished) done.current(); });
    return () => progress.stopAnimation((value) => { at.current = value; });
  }, [progress, ms, paused]);
}

/** A story that is not a hand: it stays up for a few seconds, then the next one comes. */
function TimedStory(props: {
  item: StoryItem & { body: Exclude<StoryItem['body'], { kind: 'hand' }> }; user: PublicUser; width: number; height: number;
  paused: boolean; progress: Animated.Value; onDone: () => void; onVote: (option: 0 | 1) => void; mine: boolean;
}) {
  useTimed(props.progress, SECONDS[props.item.body.kind] * 1000, props.paused, props.onDone);
  const body = props.item.body;
  return (
    <StoryCard body={body} user={props.user} width={props.width} height={props.height} caption={props.item.caption}
      actions={{
        vote: props.mine ? undefined : props.onVote,
        openTable: (table: FriendTable) => {
          if (!table.member) router.push(`/group/${table.groupId}`);
          else if (props.item.body.kind === 'invite') router.push({ pathname: '/home', params: { invite: table.tableId } });
          else router.push(`/table/${table.tableId}`);
        },
        openGroup: (group) => router.push(group.member ? `/group/${group.id}` : `/invite/${encodeURIComponent(group.inviteCode)}?groupId=${group.id}`),
      }} />
  );
}

/** A posted hand, playing itself once on the real table. The bar along the top fills as it plays. */
function HandStory(props: { item: StoryItem; width: number; height: number; paused: boolean; progress: Animated.Value; onDone: () => void }) {
  const [hand, setHand] = useState<SharedHand | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let alive = true;
    storyHand(props.item.id).then((h) => { if (alive) setHand(h); }).catch(() => { if (alive) setGone(true); });
    return () => { alive = false; };
  }, [props.item.id]);
  const money = useMemo(() => (hand ? moneyOf(hand) : undefined), [hand]);
  const play = useHandPlay(hand, { paused: props.paused, onDone: props.onDone, money });
  const { progress } = props;
  const { index, share, stepMs } = play.state;

  useEffect(() => { progress.setValue(0); }, [progress]);
  useEffect(() => {
    if (!hand || props.paused) return;
    Animated.timing(progress, { toValue: share, duration: stepMs, easing: Easing.linear, useNativeDriver: false }).start();
    return () => progress.stopAnimation();
  }, [progress, hand, index, share, stepMs, props.paused]);
  // A hand that cannot be loaded any more is shown as such for a few seconds, then skipped.
  useEffect(() => {
    if (!gone) return;
    const timer = setTimeout(props.onDone, 3000);
    return () => clearTimeout(timer);
  }, [gone]); // eslint-disable-line react-hooks/exhaustive-deps

  const stageHeight = props.height - 44;
  if (gone) return <View style={[styles.center, { height: props.height }]}><Txt tone="dim" center>This hand is no longer available.</Txt></View>;
  return (
    <View style={{ width: props.width, height: props.height }}>
      {hand ? <HandStage testID="story-hand" play={play} width={props.width} height={stageHeight} money={money} /> : <View style={[styles.center, { height: stageHeight }]}><Loading /></View>}
      {props.item.caption ? (
        <View pointerEvents="none" style={styles.handCaption}><Txt center numberOfLines={2} style={{ fontWeight: '800', color: colors.onAccent }}>{props.item.caption}</Txt></View>
      ) : null}
      {/* What is happening, in one line, and how far through the hand it is. */}
      <View style={styles.ticker}>
        <Txt testID="story-moment" variant="small" numberOfLines={1} style={{ flex: 1, fontWeight: '700' }}>{play.state.moment?.label ?? ' '}</Txt>
        <Pressable testID="story-replay" accessibilityRole="button" accessibilityLabel="Open the full replay" hitSlop={8}
          onPress={() => router.push(`/shared/${props.item.token}`)} style={styles.replay}>
          <GlassFace />
          <Icon name="cards" size={15} color={colors.text} />
          <Txt variant="tiny" style={{ fontWeight: '800' }}>Full replay</Txt>
        </Pressable>
      </View>
    </View>
  );
}

/**
 * One person's story, full screen. Hands play themselves on the real table; posts, polls, recaps and
 * invites are said by the poster's avatar. Tap the right side for the next item and the left for the
 * one before; hold to pause; swipe sideways for the next person and down to close. A friend's item
 * can be answered with a reaction or a message, which goes to them privately. Your own shows who
 * has seen it and can be pinned to your profile or taken down.
 *
 * `?item=` opens at one item; `?pinned=` shows the stories pinned to the person's profile instead.
 */
export default function Story() {
  const params = useLocalSearchParams<{ id: string; item?: string; pinned?: string }>();
  const me = useStore((s) => s.me?.user);
  const window = useWindowDimensions();
  const [userId, setUserId] = useState<Id>(params.id);
  const [feed, setFeed] = useState<StoryFeed | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<null | 'viewers' | 'menu'>(null);
  const [report, setReport] = useState<ReportSubject | null>(null);
  const [viewers, setViewers] = useState<StoryViewer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [box, setBox] = useState<{ width: number; height: number } | null>(null);
  const [burst, setBurst] = useState<string | null>(null);
  const order = useRef<Id[]>([]);
  const told = useRef(new Set<Id>());
  const progress = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(0)).current;
  const pinnedOnly = !!params.pinned;

  const close = useCallback(() => (router.canGoBack() ? router.back() : router.replace('/social')), []);

  // The people to swipe between, in the order the tray shows them.
  useEffect(() => {
    if (pinnedOnly) return;
    stories.tray().then((tray) => { order.current = tray.entries.filter((e) => !e.mine && e.count > 0).map((e) => e.user.id); }).catch(() => undefined);
  }, [pinnedOnly]);

  useEffect(() => {
    let alive = true;
    setFeed(null); setFailed(null); setError(null);
    const load = pinnedOnly
      ? people.profile(userId).then((p): StoryFeed => ({ user: p.user, mine: p.relation === 'me', items: p.pinned }))
      : stories.of(userId);
    load.then((loaded) => {
      if (!alive) return;
      const wanted = userId === params.id ? params.pinned ?? params.item : undefined;
      const at = wanted ? loaded.items.findIndex((i) => i.id === wanted) : loaded.items.findIndex((i) => !i.seen);
      setIndex(Math.max(0, at));
      setFeed(loaded);
    }).catch((e) => { if (alive) setFailed(errorText(e)); });
    return () => { alive = false; };
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps

  const item = feed?.items[Math.min(index, (feed?.items.length ?? 1) - 1)] ?? null;
  const mine = !!feed?.mine;

  /** Another person's story, if there is one in that direction. */
  const person = useCallback((by: 1 | -1): boolean => {
    const at = order.current.indexOf(userId);
    const next = at === -1 ? undefined : order.current[at + by];
    if (!next || pinnedOnly) return false;
    setUserId(next);
    return true;
  }, [userId, pinnedOnly]);

  const step = useCallback((by: 1 | -1) => {
    if (!feed) return;
    const next = index + by;
    if (next >= feed.items.length) { if (!person(1)) close(); }
    else if (next < 0) { if (!person(-1)) { progress.setValue(0); setIndex(0); } }
    else setIndex(next);
  }, [feed, index, person, close, progress]);
  const latest = useRef({ step, person, close });
  latest.current = { step, person, close };

  // Opening an item is what marks it seen; the poster's own never count.
  useEffect(() => {
    if (!item || mine || item.seen || told.current.has(item.id)) return;
    told.current.add(item.id);
    void stories.seen([item.id]).catch(() => undefined);
  }, [item, mine]);
  useEffect(() => { setViewers(null); setText(''); setError(null); }, [item?.id]);

  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dx) > 24 || g.dy > 24,
    onPanResponderRelease: (_, g) => {
      if (g.dy > 70 && g.dy > Math.abs(g.dx)) latest.current.close();
      else if (g.dx < -50) { if (!latest.current.person(1)) latest.current.close(); }
      else if (g.dx > 50) latest.current.person(-1);
    },
  }), []);

  const patch = (id: Id, change: (i: StoryItem) => StoryItem) => setFeed((f) => (f ? { ...f, items: f.items.map((i) => (i.id === id ? change(i) : i)) } : f));

  if (!me) return null;
  if (failed || (feed && !item)) {
    return (
      <SafeAreaView style={styles.screen}>
        <View style={{ padding: space.lg, gap: space.md }}>
          <Banner tone="warning" text={failed ?? (pinnedOnly ? 'Nothing is pinned here any more.' : 'This story has ended. Stories last 24 hours.')} />
          <Button testID="story-ended-back" label="Back" kind="secondary" onPress={close} />
        </View>
      </SafeAreaView>
    );
  }
  if (!feed || !item) return <SafeAreaView style={styles.screen}><Loading /></SafeAreaView>;

  const user = feed.user;
  const paused = held || typing || sheet !== null || report !== null || !box;

  const react = (code: string) => {
    const next = item.myReaction === code ? null : code;
    patch(item.id, (i) => ({ ...i, myReaction: next }));
    if (next) {
      setBurst(next);
      pop.setValue(0);
      Animated.sequence([
        Animated.spring(pop, { toValue: 1, useNativeDriver: true, friction: 5, tension: 120 }),
        Animated.timing(pop, { toValue: 0, duration: 260, delay: 420, useNativeDriver: true }),
      ]).start(() => setBurst(null));
    }
    stories.react(item.id, next).catch((e) => { setError(errorText(e)); patch(item.id, (i) => ({ ...i, myReaction: item.myReaction })); });
  };
  const reply = () => {
    const body = text.trim();
    if (!body) return;
    setText('');
    stories.reply(item.id, body).then(() => notify(`Sent to ${user.displayName}.`)).catch((e) => { setError(errorText(e)); setText(body); });
  };
  const vote = (option: 0 | 1) => {
    stories.vote(item.id, option)
      .then((result) => patch(item.id, (i) => (i.body.kind === 'poll' ? { ...i, body: { ...i.body, myVote: result.myVote, votes: result.votes } } : i)))
      .catch((e) => setError(errorText(e)));
  };
  const remove = () => {
    stories.remove(item.id).then(() => {
      notify('Taken down.');
      const left = feed.items.filter((i) => i.id !== item.id);
      if (left.length === 0) close();
      else { setFeed({ ...feed, items: left }); setIndex(Math.min(index, left.length - 1)); }
    }).catch((e) => setError(errorText(e)));
  };
  const pin = () => {
    const on = !item.pinned;
    stories.pin(item.id, on).then(() => { patch(item.id, (i) => ({ ...i, pinned: on })); notify(on ? 'Pinned to your profile.' : 'Unpinned.'); }).catch((e) => setError(errorText(e)));
  };
  const openViewers = () => {
    setSheet('viewers');
    stories.viewers(item.id).then(setViewers).catch((e) => { setError(errorText(e)); setSheet(null); });
  };
  const onBox = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (!box || Math.abs(box.width - width) > 1 || Math.abs(box.height - height) > 1) setBox({ width, height });
  };
  const stamp = pinnedOnly ? 'Pinned' : ago(item.postedAt) === 'now' ? 'Just now' : `${ago(item.postedAt)} ago`;
  const audience = AUDIENCE_LABEL[item.audience];

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* One bar per item: done, running, or still to come. */}
        <Row gap={4} style={styles.bars}>
          {feed.items.map((entry, i) => (
            <View key={entry.id} style={styles.bar}>
              <Animated.View style={[styles.barFill, { width: i < index ? '100%' : i > index ? '0%' : progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
            </View>
          ))}
        </Row>
        <Row between style={styles.head}>
          <Pressable testID="story-poster" accessibilityRole="button" accessibilityLabel={`${user.displayName}'s profile`} onPress={() => router.push(`/player/${user.id}`)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <Bust user={user} size={38} />
            <View style={{ flex: 1 }}>
              <Txt testID="story-name" numberOfLines={1} style={{ fontWeight: '800' }}>{mine ? 'Your story' : user.displayName}</Txt>
              <Row gap={6}>
                <Txt variant="small" tone="dim">{stamp}</Txt>
                {audience ? <View style={styles.audience}><Txt variant="tiny" style={{ fontWeight: '800', color: colors.onAccent }}>{audience}</Txt></View> : null}
                {item.pinned && !pinnedOnly ? <Txt variant="tiny" tone="accent" style={{ fontWeight: '800' }}>PINNED</Txt> : null}
              </Row>
            </View>
          </Pressable>
          {!mine ? (
            <Pressable testID="story-menu" accessibilityRole="button" accessibilityLabel="More" hitSlop={8} onPress={() => setSheet('menu')} style={styles.round}>
              <Icon name="menu" size={20} color={colors.text} />
            </Pressable>
          ) : null}
          <Pressable testID="story-close" accessibilityRole="button" accessibilityLabel="Close" hitSlop={8} onPress={close} style={styles.round}>
            <Txt variant="h2">✕</Txt>
          </Pressable>
        </Row>
        {item.status === 'hidden' ? <View style={{ paddingHorizontal: space.md }}><Banner tone="warning" text="Only you can see this for now. It was reported and is waiting for a look." /></View> : null}

        <View style={styles.body} onLayout={onBox} {...swipe.panHandlers}>
          {/*
            The whole picture is one thing to press: the left third goes back, the rest goes on, and holding it pauses.
            A button drawn on the story (a poll answer, "Take a seat") takes its own press first.
          */}
          <Pressable testID="story-tap" accessibilityLabel="Next. Press the left edge for the one before; hold to pause." delayLongPress={220}
            onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} onPress={(e) => step(e.nativeEvent.pageX < window.width / 3 ? -1 : 1)} style={StyleSheet.absoluteFill}>
          {box ? (
            <View pointerEvents="box-none" style={styles.stage}>
              {item.body.kind === 'hand' ? (
                <HandStory key={item.id} item={item} width={box.width - 16} height={box.height - 8} paused={paused} progress={progress} onDone={() => step(1)} />
              ) : (
                <View pointerEvents="box-none">
                  <TimedStory key={item.id} item={item as StoryItem & { body: Exclude<StoryItem['body'], { kind: 'hand' }> }} user={user} mine={mine}
                    width={box.width - 16} height={box.height - 8} paused={paused} progress={progress} onDone={() => step(1)} onVote={vote} />
                </View>
              )}
            </View>
          ) : null}
          </Pressable>
          {burst ? (
            <Animated.View pointerEvents="none" style={[styles.burst, { opacity: pop, transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }] }]}>
              <Txt style={{ fontSize: 96, lineHeight: 112 }}>{reactionFor(burst).glyph}</Txt>
            </Animated.View>
          ) : null}
        </View>

        <View style={styles.foot}>
          {error ? <Banner tone="negative" text={error} /> : null}
          {mine ? (
            <Row gap={space.sm}>
              <Button small testID="story-viewers" kind="secondary" icon="eye" style={{ flex: 1.4 }} onPress={openViewers}
                label={item.activity ? `${item.activity.views} seen${item.activity.reactions > 0 ? ` · ${item.activity.reactions} reacted` : ''}` : 'Seen by'} />
              {!pinnedOnly || item.pinned ? <Button small testID="story-pin" kind={item.pinned ? 'primary' : 'secondary'} label={item.pinned ? 'Pinned' : 'Pin'} style={{ flex: 1 }} onPress={pin} /> : null}
              <Button small testID="story-remove" kind="ghost" label="Take down" style={{ flex: 1 }} onPress={remove} />
            </Row>
          ) : (
            <>
              <Row gap={2} style={{ justifyContent: 'space-between' }}>
                {REACTIONS.map((code) => {
                  const on = item.myReaction === code;
                  return (
                    <Pressable key={code} testID={`story-react-${code}`} accessibilityRole="button" accessibilityLabel={`React: ${reactionFor(code).label}`} accessibilityState={{ selected: on }}
                      onPress={() => react(code)} style={({ pressed }) => [styles.reaction, on && styles.reactionOn, pressed && { transform: [{ scale: 0.92 }] }]}>
                      <Person look={lookOf(me)} size={40} expression={reactionFace(code)} />
                      <View style={styles.glyph}><Txt style={{ fontSize: 15 }}>{reactionFor(code).glyph}</Txt></View>
                    </Pressable>
                  );
                })}
              </Row>
              <Row gap={space.sm}>
                <TextInput testID="story-reply" accessibilityLabel={`Reply to ${user.displayName}`} value={text} onChangeText={setText}
                  onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onSubmitEditing={reply} returnKeyType="send"
                  placeholder={`Reply to ${user.displayName}…`} placeholderTextColor={colors.textFaint} maxLength={MAX_CHAT_LENGTH} style={styles.input} />
                <Pressable testID="story-send" accessibilityRole="button" accessibilityLabel="Send reply" onPress={reply} style={[styles.send, !text.trim() && { opacity: 0.45 }]}>
                  <Txt style={{ color: colors.onAccent, fontWeight: '800' }}>↑</Txt>
                </Pressable>
              </Row>
            </>
          )}
        </View>
      </KeyboardAvoidingView>

      <Sheet visible={sheet === 'viewers'} title="Seen by" onClose={() => setSheet(null)}>
        {viewers === null ? <Loading /> : viewers.length === 0 ? <Txt tone="dim">Nobody yet.</Txt> : (
          <View style={{ gap: space.sm }}>
            {viewers.map((v) => (
              <Pressable key={v.user.id} testID={`viewer-${v.user.username}`} accessibilityRole="button" onPress={() => { setSheet(null); router.push(`/player/${v.user.id}`); }} style={styles.viewer}>
                <Bust user={v.user} size={40} expression={v.reaction ? reactionFace(v.reaction) : 'neutral'} />
                <View style={{ flex: 1 }}>
                  <Txt style={{ fontWeight: '700' }} numberOfLines={1}>{v.user.displayName}</Txt>
                  <Txt variant="small" tone="dim">{ago(v.viewedAt) === 'now' ? 'Just now' : `${ago(v.viewedAt)} ago`}</Txt>
                </View>
                {v.reaction ? <Txt style={{ fontSize: 22 }}>{reactionFor(v.reaction).glyph}</Txt> : null}
              </Pressable>
            ))}
          </View>
        )}
      </Sheet>
      <MenuSheet visible={sheet === 'menu'} title={user.displayName} onClose={() => setSheet(null)} items={[
        { key: 'profile', label: 'See their profile', onPress: () => { setSheet(null); router.push(`/player/${user.id}`); } },
        { key: 'message', label: 'Send a message', onPress: () => { setSheet(null); router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`); } },
        { key: 'report', label: 'Report this story', danger: true, onPress: () => { setSheet(null); setReport({ kind: 'story', id: item.id, user }); } },
        { key: 'block', label: `Block ${user.displayName}`, danger: true, onPress: () => { setSheet(null); void people.block(user.id, true).then(() => { notify(`${user.displayName} is blocked.`); close(); }).catch((e) => setError(errorText(e))); } },
      ]} />
      <ReportSheet subject={report} onClose={() => setReport(null)} onBlocked={close} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  bars: { paddingHorizontal: space.md, paddingTop: space.sm },
  bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  barFill: { height: 4, borderRadius: 2, backgroundColor: colors.accent },
  head: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs, gap: space.xs },
  audience: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 1 },
  round: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1 },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  handCaption: { position: 'absolute', top: 8, alignSelf: 'center', maxWidth: '86%', backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: 6 },
  ticker: { height: 44, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm },
  replay: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: space.md, borderRadius: radius.pill, overflow: 'hidden' },
  burst: { position: 'absolute', left: 0, right: 0, bottom: 24, alignItems: 'center' },
  foot: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm },
  reaction: { width: 52, height: 52, alignItems: 'center', justifyContent: 'flex-end', borderRadius: 26, borderWidth: 2, borderColor: 'transparent' },
  reactionOn: { borderColor: colors.accent, backgroundColor: colors.button.glass },
  glyph: { position: 'absolute', right: -4, bottom: -4 },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: space.lg, fontSize: 15 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  viewer: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52 },
});
