import { useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { Profile, StoryFeed } from '@poker/protocol';
import { Sky } from '@/components/Logo';
import { Person } from '@/components/Person';
import { MenuSheet, ReportSheet, type ReportSubject } from '@/components/story/SafetySheet';
import { StoryTile } from '@/components/story/StoryTile';
import { Banner, Button, Chip, Loading, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { lookOf } from '@/lib/look';
import { people, stories } from '@/lib/social';
import { notify } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** A number with its word under it. */
function Stat(props: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Txt variant="h2" center>{props.value.toLocaleString('en-US')}</Txt>
      <Txt variant="tiny" tone="dim" center style={{ fontWeight: '700' }}>{props.label}</Txt>
    </View>
  );
}

/**
 * Another player's page: their avatar under the sky, what you have in common, and the stories they
 * pinned. The main button is whatever comes next between you: add them, accept them, or message
 * them. A ring round the avatar means they have a story up today; tap it to watch. Blocking and
 * reporting are under the menu.
 */
export default function Player() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const window = useWindowDimensions();
  const profile = useLoad<Profile>(() => people.profile(id), [id]);
  const today = useLoad<StoryFeed | null>(() => stories.of(id).catch(() => null), [id]);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState<ReportSubject | null>(null);
  const action = useAction();
  const p = profile.data;

  if (!p) {
    return (
      <Screen title="Player" back>
        {profile.error ? <Banner tone="negative" text={profile.error} /> : <Loading />}
      </Screen>
    );
  }

  const user = p.user;
  const me = p.relation === 'me';
  const blocked = p.relation === 'blocked';
  const hasStory = (today.data?.items.length ?? 0) > 0;
  const fresh = !me && (today.data?.items.some((i) => !i.seen) ?? false);
  const run = (work: () => Promise<unknown>, done?: string) => action.run(async () => { await work(); if (done) notify(done); await profile.reload(); });
  const tile = Math.floor((Math.min(window.width, 560) - space.lg * 2 - space.sm * 2) / 3);

  return (
    <Screen title="" back backdrop={<Sky height={250} />}
      right={!me ? (
        <Pressable testID="player-menu" accessibilityRole="button" accessibilityLabel="More" hitSlop={10} onPress={() => setMenu(true)} style={styles.more}>
          <Txt variant="h2">⋯</Txt>
        </Pressable>
      ) : undefined}>
      <View style={{ alignItems: 'center' }}>
        <Pressable testID="player-avatar" accessibilityRole="button" disabled={!hasStory} accessibilityLabel={hasStory ? `Watch ${user.displayName}'s story` : `${user.displayName}'s avatar`}
          onPress={() => router.push(`/story/${user.id}`)} style={[styles.avatar, hasStory && { borderColor: fresh ? colors.accent : colors.border }]}>
          <Person look={lookOf(user)} size={150} expression={blocked ? 'neutral' : 'happy'} />
        </Pressable>
        <Row gap={6} style={{ marginTop: space.sm }}>
          <Txt testID="player-name" variant="h1" numberOfLines={1}>{user.displayName}</Txt>
          {p.closeFriend ? <Txt variant="h2" tone="accent">★</Txt> : null}
        </Row>
        <Row gap={6}>
          <Txt tone="dim">@{user.username}</Txt>
          {p.online && !blocked ? <><View style={styles.online} /><Txt variant="small" tone="positive" style={{ fontWeight: '700' }}>Online</Txt></> : null}
        </Row>
      </View>

      {action.error ? <Banner tone="negative" text={action.error} /> : null}

      <View style={styles.stats}>
        <Stat value={p.handsPlayed} label="HANDS" />
        <View style={styles.rule} />
        {me ? <Stat value={p.pinned.length} label="PINNED" /> : (
          <>
            <Stat value={p.mutualFriends} label="MUTUAL FRIENDS" />
            <View style={styles.rule} />
            <Stat value={p.groupsInCommon.length} label="SHARED GROUPS" />
          </>
        )}
      </View>

      <Row gap={space.sm} style={{ marginTop: space.md }}>
        {me ? (
          <>
            <Button testID="player-post" icon="plus" label="Post to my story" style={{ flex: 1 }} onPress={() => router.push('/post')} />
            <Button testID="player-edit" kind="secondary" label="Edit avatar" style={{ flex: 1 }} onPress={() => router.push('/avatar')} />
          </>
        ) : blocked ? (
          <Button testID="player-unblock" kind="secondary" label="Unblock" style={{ flex: 1 }} busy={action.busy} onPress={() => run(() => people.block(user.id, false), `${user.displayName} is unblocked.`)} />
        ) : p.relation === 'friends' ? (
          <>
            <Button testID="player-message" icon="chat" label="Message" style={{ flex: 1.3 }} onPress={() => router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`)} />
            <Button testID="player-close" kind={p.closeFriend ? 'primary' : 'secondary'} label={p.closeFriend ? '★ Close friend' : '☆ Close friend'} style={{ flex: 1 }} busy={action.busy}
              onPress={() => run(() => people.closeFriend(user.id, !p.closeFriend), p.closeFriend ? 'Taken off your close friends.' : `${user.displayName} sees your close-friends stories now.`)} />
          </>
        ) : p.relation === 'incoming' ? (
          <Button testID="player-accept" icon="plus" label="Accept friend request" style={{ flex: 1 }} busy={action.busy} onPress={() => run(() => api('POST', `/friends/${user.id}/accept`), `You and ${user.displayName} are friends.`)} />
        ) : p.relation === 'outgoing' ? (
          <Button testID="player-requested" kind="secondary" label="Request sent · Cancel" style={{ flex: 1 }} busy={action.busy} onPress={() => run(() => api('DELETE', `/friends/${user.id}`))} />
        ) : (
          <Button testID="player-add" icon="plus" label="Add friend" style={{ flex: 1 }} busy={action.busy} onPress={() => run(() => api('POST', '/friends', { username: user.username }), 'Friend request sent.')} />
        )}
      </Row>
      {blocked ? <Txt variant="small" tone="dim" center style={{ marginTop: space.sm }}>You blocked {user.displayName}. They cannot message you or see your stories, and you do not see theirs.</Txt> : null}

      {p.pinned.length > 0 ? (
        <>
          <Txt variant="tiny" tone="dim" style={styles.label}>PINNED</Txt>
          <View style={styles.grid}>
            {p.pinned.map((item, i) => (
              <StoryTile key={item.id} testID={`pinned-${item.id}`} item={{ ...item, seen: true }} user={user} width={tile} play={i < 3}
                onPress={() => router.push(`/story/${user.id}?pinned=${item.id}`)} />
            ))}
          </View>
        </>
      ) : me ? (
        <View style={styles.hint}><Txt tone="dim" center>Pin a story and it stays here after its day is over. Open one of yours and press Pin.</Txt></View>
      ) : null}

      {p.groupsInCommon.length > 0 ? (
        <>
          <Txt variant="tiny" tone="dim" style={styles.label}>GROUPS YOU ARE BOTH IN</Txt>
          <View style={styles.chips}>
            {p.groupsInCommon.map((g) => <Chip key={g.id} testID={`player-group-${g.id}`} label={g.name} onPress={() => router.push(`/group/${g.id}`)} />)}
          </View>
        </>
      ) : null}

      <MenuSheet visible={menu} title={user.displayName} onClose={() => setMenu(false)} items={[
        ...(p.relation === 'friends' ? [{ key: 'unfriend', label: 'Remove friend', onPress: () => { setMenu(false); void run(() => api('DELETE', `/friends/${user.id}`), 'Removed.'); } }] : []),
        { key: 'report', label: `Report ${user.displayName}`, danger: true, onPress: () => { setMenu(false); setReport({ kind: 'user', id: user.id, user }); } },
        blocked
          ? { key: 'unblock', label: 'Unblock', onPress: () => { setMenu(false); void run(() => people.block(user.id, false), `${user.displayName} is unblocked.`); } }
          : { key: 'block', label: `Block ${user.displayName}`, danger: true, onPress: () => { setMenu(false); void run(() => people.block(user.id, true), `${user.displayName} is blocked.`); } },
      ]} />
      <ReportSheet subject={report} onClose={() => setReport(null)} onBlocked={() => void profile.reload()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  more: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 172, height: 172, borderRadius: 86, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: 'transparent', overflow: 'hidden' },
  online: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.positive, marginLeft: 4 },
  stats: { flexDirection: 'row', alignItems: 'center', marginTop: space.lg, paddingVertical: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  stat: { flex: 1, alignItems: 'center' },
  rule: { width: 1, height: 30, backgroundColor: colors.border },
  label: { fontWeight: '800', letterSpacing: 1, marginTop: space.xl, marginBottom: space.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  hint: { marginTop: space.xl, padding: space.lg, borderRadius: radius.lg, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border },
});
