import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, TextInput, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { Friend, GroupSummary, HandHistory, HandHistorySummary, Id, PostStoryRequest, ShareHandResult, SocialState, StoryAudience, StoryBody, TableSummary } from '@poker/protocol';
import { MAX_POLL_OPTION, MAX_SHARE_FRIENDS, MAX_STORY_CAPTION, MAX_STORY_TEXT } from '@poker/protocol';
import { Icon, type IconName } from '@/components/Icons';
import { PlayingCard } from '@/components/PlayingCard';
import { Sheet } from '@/components/Sheet';
import { STORY_STYLES, StoryBackdrop, type StoryStyle } from '@/components/story/Backdrop';
import { HandStage, useHandPlay } from '@/components/story/HandPlay';
import { StoryCard } from '@/components/story/StoryCard';
import { Banner, Bust, Button, Chip, GlassFace, IceFace, Loading, Row, Screen, Txt, glow } from '@/components/ui';
import { api } from '@/lib/api';
import { handPicks, maskNames, previewMoney, recapOf } from '@/lib/compose';
import { useAction, useLoad } from '@/lib/hooks';
import { sortFriends } from '@/lib/lobby';
import { mySocial, stories } from '@/lib/social';
import { notify, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

type Kind = 'hand' | 'text' | 'recap' | 'invite' | 'live';
const KINDS: { key: Kind; label: string; icon: IconName }[] = [
  { key: 'hand', label: 'Hand', icon: 'cards' },
  { key: 'text', label: 'Post', icon: 'chat' },
  { key: 'recap', label: 'Recap', icon: 'eye' },
  { key: 'invite', label: 'Invite', icon: 'group' },
  { key: 'live', label: 'Live', icon: 'play' },
];
const RULES = [
  'Be kind. No bullying, hate or threats.',
  'No asking for money, selling, or moving chips between players.',
  'Nothing sexual, nothing illegal, no spam.',
  'Posts that break the rules come down. Keep doing it and you lose posting.',
];

/** One of your hands in the picker: your cards and how it went. */
function HandChoice(props: { hand: HandHistorySummary; tag: string | null; selected: boolean; money: (cents: number, o?: { sign?: boolean }) => string; onPress: () => void }) {
  const h = props.hand;
  return (
    <Pressable testID={`pick-hand-${h.handId}`} accessibilityRole="button" accessibilityState={{ selected: props.selected }}
      accessibilityLabel={`Hand at ${h.tableName}, ${props.money(h.myNet, { sign: true })}`} onPress={props.onPress}
      style={[styles.choice, props.selected && styles.choiceOn]}>
      {props.tag ? <View style={styles.tag}><Txt variant="tiny" style={{ fontWeight: '800', color: colors.onAccent }}>{props.tag}</Txt></View> : null}
      <Row gap={0}>
        {h.myCards.slice(0, 4).map((card, i) => (
          <View key={card} style={{ marginLeft: i === 0 ? 0 : -10, transform: [{ rotate: `${(i - (Math.min(4, h.myCards.length) - 1) / 2) * 6}deg` }] }}>
            <PlayingCard card={card} width={30} highlight={h.myNet > 0} />
          </View>
        ))}
      </Row>
      <Txt variant="small" tone={h.myNet > 0 ? 'positive' : 'default'} style={{ fontWeight: '800' }}>{props.money(h.myNet, { sign: true })}</Txt>
    </Pressable>
  );
}

/** A switch with its words, on one line. */
function Toggle(props: { label: string; hint?: string; value: boolean; onChange: (on: boolean) => void; testID?: string }) {
  return (
    <Pressable testID={props.testID} accessibilityRole="switch" accessibilityState={{ checked: props.value }} onPress={() => props.onChange(!props.value)} style={styles.toggle}>
      <View style={{ flex: 1 }}>
        <Txt style={{ fontWeight: '700' }}>{props.label}</Txt>
        {props.hint ? <Txt variant="small" tone="dim">{props.hint}</Txt> : null}
      </View>
      <Switch value={props.value} onValueChange={props.onChange} accessibilityLabel={props.label} trackColor={{ true: colors.accent, false: colors.border }} />
    </Pressable>
  );
}

/** A hand of yours, playing in the preview the way your friends will see it. */
function HandPreview(props: { hand: HandHistory; width: number; height: number; money: (cents: number) => string }) {
  const play = useHandPlay(props.hand, { loop: true, money: props.money });
  return <HandStage testID="post-hand-preview" play={play} width={props.width} height={props.height} money={props.money} />;
}

/**
 * Make something for your story. Pick what it is along the top; the picture in the middle is what
 * your friends will see, and it changes as you choose. A hand comes from your recent ones, with the
 * two worth showing offered first; it is posted in big blinds unless you switch dollars on. Under
 * that: who can see it, and for a hand, friends to send it to as a message as well.
 *
 * `?kind=` opens on one type, `?hand=` with a hand already chosen.
 */
export default function Post() {
  const params = useLocalSearchParams<{ kind?: string; hand?: string; table?: string; group?: string }>();
  const me = useStore((s) => s.me?.user);
  const window = useWindowDimensions();
  const [kind, setKind] = useState<Kind>(KINDS.some((k) => k.key === params.kind) ? (params.kind as Kind) : 'hand');
  const [handId, setHandId] = useState<Id | null>(params.hand ?? null);
  const [full, setFull] = useState<HandHistory | null>(null);
  const [dollars, setDollars] = useState(false);
  const [hideNames, setHideNames] = useState(false);
  const [caption, setCaption] = useState('');
  const [text, setText] = useState('');
  const [sky, setSky] = useState<StoryStyle>('aurora');
  const [poll, setPoll] = useState(false);
  const [options, setOptions] = useState<[string, string]>(['', '']);
  const [showResult, setShowResult] = useState(false);
  const [invite, setInvite] = useState<{ tableId?: Id; groupId?: Id } | null>(params.table ? { tableId: params.table } : params.group ? { groupId: params.group } : null);
  const [liveTable, setLiveTable] = useState<Id | null>(params.table ?? null);
  const [audience, setAudience] = useState<StoryAudience>('friends');
  const [audienceGroup, setAudienceGroup] = useState<Id | null>(null);
  const [to, setTo] = useState<Id[]>([]);
  const [rules, setRules] = useState(false);
  const [now] = useState(() => Date.now());
  const send = useAction();

  const hands = useLoad(() => api<HandHistorySummary[]>('GET', '/hands'), []);
  const groups = useLoad(() => api<{ mine: GroupSummary[] }>('GET', '/groups'), []);
  const tables = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), []);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  const social = useLoad<SocialState>(() => mySocial.state(), []);

  const picks = useMemo(() => handPicks(hands.data ?? []), [hands.data]);
  useEffect(() => { if (!handId && picks[0]) setHandId(picks[0].hand.handId); }, [picks, handId]);
  useEffect(() => {
    if (!handId) return;
    let alive = true;
    setFull(null);
    api<HandHistory>('GET', `/hands/${handId}`).then((h) => { if (alive) setFull(h); }).catch(() => undefined);
    return () => { alive = false; };
  }, [handId]);

  const seated = useMemo(() => tables.data ?? [], [tables.data]);
  useEffect(() => { if (kind === 'live' && !liveTable && seated[0]) setLiveTable(seated[0].id); }, [kind, liveTable, seated]);
  useEffect(() => {
    if (kind !== 'invite' || invite) return;
    if (seated[0]) setInvite({ tableId: seated[0].id });
    else if (groups.data?.mine[0]) setInvite({ groupId: groups.data.mine[0].id });
  }, [kind, invite, seated, groups.data]);

  const shown = useMemo(() => (full && me ? (hideNames ? maskNames(full, me.id) : full) : null), [full, hideNames, me]);
  const money = useMemo(() => previewMoney(dollars ? 'exact' : 'bb', full?.stakes.bigBlind ?? 0), [dollars, full]);
  const recap = useMemo(() => recapOf(hands.data ?? [], now, showResult), [hands.data, now, showResult]);

  if (!me) return null;

  const width = Math.min(window.width - space.lg * 2, 420);
  const height = kind === 'hand' ? Math.min(Math.round(width * 1.2), 470) : Math.min(Math.round(width * 0.92), 340);
  const friendTable = (t: TableSummary) => ({ tableId: t.id, name: t.config.name, game: t.config.game, smallBlind: t.config.smallBlind, bigBlind: t.config.bigBlind, seats: t.config.seats, seated: t.seated, groupId: t.groupId, groupName: t.groupName, member: true });
  const inviteTable = invite?.tableId ? seated.find((t) => t.id === invite.tableId) : undefined;
  const inviteGroup = invite?.groupId ? groups.data?.mine.find((g) => g.id === invite.groupId) : undefined;
  const live = liveTable ? seated.find((t) => t.id === liveTable) : undefined;

  /** What the preview draws for everything but a hand. Null while there is nothing to show yet. */
  const body: Exclude<StoryBody, { kind: 'hand' }> | null =
    kind === 'text' ? (poll
      ? { kind: 'poll', text: text || 'Ask something…', options: [options[0] || 'One answer', options[1] || 'The other'], myVote: null, votes: null, closed: false }
      : { kind: 'text', text: text || 'Say something…', style: sky })
      : kind === 'recap' ? recap
        : kind === 'invite' ? (inviteTable ? { kind: 'invite', table: friendTable(inviteTable), group: null }
          : inviteGroup ? { kind: 'invite', table: null, group: { id: inviteGroup.id, name: inviteGroup.name, privacy: inviteGroup.privacy, memberCount: inviteGroup.memberCount, member: true, inviteCode: '' } } : null)
          : kind === 'live' ? (live ? { kind: 'live', table: friendTable(live) } : null)
            : null;

  const muted = social.data?.status === 'muted';
  const textBlocked = kind === 'text' && social.data?.canPostText === false;
  const ready =
    kind === 'hand' ? !!handId
      : kind === 'text' ? text.trim().length > 0 && (!poll || (options[0].trim().length > 0 && options[1].trim().length > 0))
        : kind === 'recap' ? recap !== null
          : kind === 'invite' ? !!(inviteTable || inviteGroup)
            : !!live;
  const audienceReady = audience !== 'group' || !!audienceGroup;

  const request = (): PostStoryRequest => {
    const common = { audience, audienceGroupId: audience === 'group' ? audienceGroup ?? undefined : undefined, caption: caption.trim() || undefined };
    if (kind === 'text') return poll ? { ...common, kind: 'poll', text: text.trim(), options: [options[0].trim(), options[1].trim()] } : { ...common, kind: 'text', text: text.trim(), style: sky };
    if (kind === 'recap') return { ...common, kind: 'recap', showResult };
    if (kind === 'invite') return { ...common, kind: 'invite', ...(inviteTable ? { tableId: inviteTable.id } : { groupId: inviteGroup!.id }) };
    if (kind === 'live') return { ...common, kind: 'live', tableId: live!.id };
    return { ...common, kind: 'hand', handId: handId!, amounts: dollars ? 'exact' : 'bb', hideNames };
  };
  const upload = async () => {
    if (kind === 'hand' && to.length > 0) {
      const sent = await api<ShareHandResult>('POST', `/hands/${handId}/send`, {
        to, story: true, caption: caption.trim() || undefined, amounts: dollars ? 'exact' : 'bb', hideNames,
        audience, audienceGroupId: audience === 'group' ? audienceGroup ?? undefined : undefined,
      });
      notify(`On your story, and sent to ${sent.sent} ${sent.sent === 1 ? 'friend' : 'friends'}.`);
    } else {
      await stories.post(request());
      notify('On your story for 24 hours.');
    }
    if (router.canGoBack()) router.back(); else router.replace('/social');
  };
  // The community rules are shown once, before the first post; agreeing sends the post that was waiting.
  const post = () => (social.data?.rulesAcceptedAt ? send.run(upload) : setRules(true));
  const agree = () => send.run(async () => { social.setData(await mySocial.acceptRules()); setRules(false); await upload(); });
  const toggleFriend = (id: Id) => setTo((list) => (list.includes(id) ? list.filter((x) => x !== id) : list.length >= MAX_SHARE_FRIENDS ? list : [...list, id]));

  return (
    <Screen title="New post" back>
      {/* What kind of thing it is. */}
      <View style={styles.rail}>
        {KINDS.map((k) => {
          const on = kind === k.key;
          return (
            <Pressable key={k.key} testID={`post-kind-${k.key}`} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={k.label}
              onPress={() => setKind(k.key)} style={({ pressed }) => [styles.kind, on && glow, pressed && { transform: [{ scale: 0.96 }] }]}>
              {on ? <IceFace radius={radius.md} /> : <GlassFace radius={radius.md} />}
              <Icon name={k.icon} size={20} color={on ? colors.onAccent : colors.text} />
              <Txt variant="tiny" style={{ fontWeight: '800', color: on ? colors.onAccent : colors.text }}>{k.label}</Txt>
            </Pressable>
          );
        })}
      </View>

      {muted ? <Banner tone="warning" text="Posting is switched off for this account. Get in touch with support if you think that is a mistake." /> : null}
      {textBlocked ? <Banner tone="info" text="Verify who you are to write posts and polls." action={{ label: 'Verify', onPress: () => router.push('/verify') }} /> : null}
      {send.error ? <Banner tone="negative" text={send.error} /> : null}

      {/* The preview: what goes up. */}
      <View style={{ alignItems: 'center', marginTop: space.sm }}>
        {kind === 'hand' ? (
          shown ? (
            <View>
              <HandPreview key={`${shown.handId}-${dollars}-${hideNames}`} hand={shown} width={width} height={height} money={money} />
              {caption.trim() ? <View pointerEvents="none" style={styles.caption}><Txt center numberOfLines={2} style={{ fontWeight: '800', color: colors.onAccent }}>{caption.trim()}</Txt></View> : null}
            </View>
          ) : (
            <View style={[styles.empty, { width, height: 200 }]}>
              {hands.loading || handId ? <Loading /> : <Txt tone="dim" center>Play a hand and it shows up here, ready to post.</Txt>}
            </View>
          )
        ) : body ? (
          <StoryCard body={body} user={me} width={width} height={height} caption={caption.trim() || undefined} />
        ) : (
          <View style={[styles.empty, { width, height: 200 }]}>
            <Txt tone="dim" center>
              {kind === 'recap' ? 'Nothing to recap yet. Play a few hands today first.'
                : kind === 'live' ? 'Sit down at a table first, then tell your friends where you are.'
                  : 'Join a group or sit at a table to invite people to it.'}
            </Txt>
            {kind !== 'recap' ? <Button small label="Find a table" icon="play" onPress={() => router.replace('/home')} style={{ marginTop: space.md }} /> : null}
          </View>
        )}
      </View>

      {kind === 'hand' && picks.length > 0 ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} style={{ marginHorizontal: -space.lg }}>
            {picks.map((p) => (
              <HandChoice key={p.hand.handId} hand={p.hand} tag={p.tag} selected={p.hand.handId === handId} onPress={() => setHandId(p.hand.handId)}
                money={previewMoney(dollars ? 'exact' : 'bb', p.hand.stakes.bigBlind)} />
            ))}
          </ScrollView>
          <Toggle testID="post-dollars" label="Show dollar amounts" hint="Off: everything is in big blinds, and the stakes stay private" value={dollars} onChange={setDollars} />
          <Toggle testID="post-hide-names" label="Hide the other players' names" hint="They show as Player 1, Player 2" value={hideNames} onChange={setHideNames} />
        </>
      ) : null}

      {kind === 'text' ? (
        <>
          <TextInput testID="post-text" accessibilityLabel={poll ? 'Your question' : 'Your post'} value={text} onChangeText={setText} maxLength={MAX_STORY_TEXT} multiline editable={!textBlocked}
            placeholder={poll ? 'Ask your friends something' : 'What is on your mind?'} placeholderTextColor={colors.textFaint} style={styles.text} />
          <Row between>
            {!poll ? (
              <Row gap={space.sm}>
                {STORY_STYLES.map((name) => (
                  <Pressable key={name} testID={`post-sky-${name}`} accessibilityRole="button" accessibilityLabel={`${name} background`} accessibilityState={{ selected: sky === name }}
                    onPress={() => setSky(name)} style={[styles.swatch, sky === name && { borderColor: colors.accent }]}>
                    <StoryBackdrop look={name} radius={9} />
                  </Pressable>
                ))}
              </Row>
            ) : <View />}
            <Txt variant="tiny" tone="dim">{text.length}/{MAX_STORY_TEXT}</Txt>
          </Row>
          <Toggle testID="post-poll" label="Make it a poll" hint="Two answers; friends tap one" value={poll} onChange={setPoll} />
          {poll ? (
            <Row gap={space.sm}>
              {[0, 1].map((i) => (
                <TextInput key={i} testID={`post-option-${i}`} accessibilityLabel={`Answer ${i + 1}`} value={options[i as 0 | 1]} maxLength={MAX_POLL_OPTION}
                  onChangeText={(value) => setOptions((o) => (i === 0 ? [value, o[1]] : [o[0], value]))}
                  placeholder={i === 0 ? 'Call' : 'Fold'} placeholderTextColor={colors.textFaint} style={[styles.field, { flex: 1 }]} />
              ))}
            </Row>
          ) : null}
        </>
      ) : null}

      {kind === 'recap' && recap ? <Toggle testID="post-result" label="Show how I did" hint="Up or down, in big blinds. Never dollars" value={showResult} onChange={setShowResult} /> : null}

      {kind === 'invite' || kind === 'live' ? (
        <View style={styles.picker}>
          {seated.map((t) => {
            const on = kind === 'live' ? liveTable === t.id : invite?.tableId === t.id;
            return <Chip key={t.id} testID={`post-table-${t.id}`} label={t.config.name} selected={on} onPress={() => (kind === 'live' ? setLiveTable(t.id) : setInvite({ tableId: t.id }))} />;
          })}
          {kind === 'invite' ? (groups.data?.mine ?? []).map((g) => (
            <Chip key={g.id} testID={`post-group-${g.id}`} label={`${g.name} (group)`} selected={invite?.groupId === g.id} onPress={() => setInvite({ groupId: g.id })} />
          )) : null}
        </View>
      ) : null}

      {kind !== 'text' ? (
        <TextInput testID="post-caption" accessibilityLabel="Caption" value={caption} onChangeText={setCaption} maxLength={MAX_STORY_CAPTION}
          placeholder="Add a line (optional)" placeholderTextColor={colors.textFaint} style={styles.field} />
      ) : null}

      {/* Who sees it. */}
      <Txt variant="tiny" tone="dim" style={styles.label}>WHO SEES IT</Txt>
      <View style={styles.picker}>
        <Chip testID="post-audience-friends" label="Friends" selected={audience === 'friends'} onPress={() => setAudience('friends')} />
        <Chip testID="post-audience-close" label="★ Close friends" selected={audience === 'close'} onPress={() => setAudience('close')} />
        {(groups.data?.mine ?? []).map((g) => (
          <Chip key={g.id} testID={`post-audience-group-${g.id}`} label={g.name} selected={audience === 'group' && audienceGroup === g.id} onPress={() => { setAudience('group'); setAudienceGroup(g.id); }} />
        ))}
      </View>

      {kind === 'hand' && (friends.data ?? []).some((f) => f.state === 'friends') ? (
        <>
          <Txt variant="tiny" tone="dim" style={styles.label}>ALSO SEND IT TO</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.xs, paddingHorizontal: space.lg }} style={{ marginHorizontal: -space.lg }}>
            {sortFriends((friends.data ?? []).filter((f) => f.state === 'friends')).map((f) => {
              const on = to.includes(f.user.id);
              return (
                <Pressable key={f.user.id} testID={`post-to-${f.user.username}`} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={f.user.displayName}
                  onPress={() => toggleFriend(f.user.id)} style={[styles.friend, on && styles.choiceOn]}>
                  <Bust user={f.user} size={44} expression={on ? 'happy' : 'neutral'} />
                  <Txt variant="tiny" numberOfLines={1} style={{ maxWidth: 62, fontWeight: on ? '800' : '500' }}>{f.user.displayName}</Txt>
                  {on ? <View style={styles.tick}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900' }}>✓</Txt></View> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </>
      ) : null}

      <Button testID="post-send" icon="go" label={kind === 'hand' && to.length > 0 ? `Post and send to ${to.length}` : 'Post to my story'} onPress={post} busy={send.busy}
        disabled={!ready || !audienceReady || muted || textBlocked} style={{ marginTop: space.lg }} />
      <Txt variant="tiny" tone="dim" center style={{ marginTop: space.sm }}>
        {kind === 'hand' ? 'Friends see your cards and any cards shown at the table. Nobody sees folded cards. ' : ''}Stays up for 24 hours.
      </Txt>

      <Sheet visible={rules} title="Before your first post" onClose={() => setRules(false)}>
        <View style={{ gap: space.md }}>
          {RULES.map((rule, i) => (
            <Row key={rule} gap={space.md} style={{ alignItems: 'flex-start' }}>
              <View style={styles.number}><Txt variant="small" style={{ fontWeight: '800', color: colors.onAccent }}>{i + 1}</Txt></View>
              <Txt style={{ flex: 1 }}>{rule}</Txt>
            </Row>
          ))}
          <Button testID="rules-agree" label="I agree" onPress={agree} busy={send.busy} />
        </View>
      </Sheet>
    </Screen>
  );
}

const styles = StyleSheet.create({
  rail: { flexDirection: 'row', gap: space.sm },
  kind: { flex: 1, height: 58, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', gap: 3, overflow: 'hidden' },
  empty: { alignItems: 'center', justifyContent: 'center', padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border },
  caption: { position: 'absolute', top: 8, alignSelf: 'center', maxWidth: '86%', backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: space.lg, paddingVertical: 6 },
  strip: { gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  choice: { minWidth: 78, alignItems: 'center', gap: 4, paddingTop: 14, paddingBottom: 6, paddingHorizontal: 8, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  choiceOn: { borderColor: colors.accent, backgroundColor: colors.surfaceRaised },
  tag: { position: 'absolute', top: -8, alignSelf: 'center', backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 1, zIndex: 1 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 52, marginTop: space.sm },
  text: { minHeight: 76, marginTop: space.md, marginBottom: space.sm, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, color: colors.text, padding: space.md, fontSize: 17, fontWeight: '600', textAlignVertical: 'top' },
  field: { minHeight: 46, marginTop: space.md, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, color: colors.text, paddingHorizontal: space.lg, fontSize: 15 },
  swatch: { width: 34, height: 34, borderRadius: 11, borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' },
  label: { fontWeight: '800', letterSpacing: 1, marginTop: space.lg, marginBottom: space.sm },
  picker: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.xs },
  friend: { width: 72, alignItems: 'center', gap: 2, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: 1.5, borderColor: 'transparent' },
  tick: { position: 'absolute', top: 4, right: 6, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  number: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
});
