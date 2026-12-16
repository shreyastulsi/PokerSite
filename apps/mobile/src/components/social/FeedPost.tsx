import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { FriendTable, StoryPost } from '@poker/protocol';
import { GAME_LABEL } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { HandTile } from '@/components/story/StoryTile';
import { Bust, Button, Txt } from '@/components/ui';
import { ago } from '@/lib/inbox';
import { stakeLabel } from '@/lib/lobby';
import { lookOf, type Expression } from '@/lib/look';
import { reactionFor } from '@/lib/reactions';
import { stories } from '@/lib/social';
import { bigBlinds } from '@/lib/storyPlay';
import { colors, radius, space } from '@/theme';

/** The reactions one tap away under a post. The story itself offers the rest. */
const QUICK = ['nh', 'fire', 'lol'] as const;

/** Seats round a table as dots: filled for a player, hollow for an open seat. */
function SeatDots(props: { seats: number; seated: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 4 }} accessibilityLabel={`${props.seated} of ${props.seats} seats taken`}>
      {Array.from({ length: props.seats }, (_, i) => <View key={i} style={[styles.seat, i < props.seated && { backgroundColor: colors.accent, borderColor: colors.accent }]} />)}
    </View>
  );
}

/** The poster on a sky, saying what is in the bubble beside them. */
function Says(props: { post: StoryPost; look: string; face: Expression; children: ReactNode }) {
  return (
    <View style={styles.says}>
      <StoryBackdrop look={props.look} radius={radius.md} />
      <View style={styles.bubble}>{props.children}</View>
      <View pointerEvents="none" style={styles.speaker}><Person look={lookOf(props.post.user)} size={104} expression={props.face} /></View>
    </View>
  );
}

function TableInvite(props: { table: FriendTable; id: string }) {
  const { table } = props;
  const open = Math.max(0, table.seats - table.seated);
  return (
    <>
      <Txt variant="tiny" tone="accent" style={styles.kicker}>COME PLAY</Txt>
      <Txt variant="h3" numberOfLines={1}>{table.name}</Txt>
      <Txt variant="small" tone="dim" numberOfLines={1}>{GAME_LABEL[table.game]} · {stakeLabel(table)}</Txt>
      <View style={styles.seats}>
        <SeatDots seats={table.seats} seated={table.seated} />
        <Txt variant="small" style={{ fontWeight: '700' }}>{open > 0 ? `${open} open` : 'Full'}</Txt>
      </View>
      <Button small testID={`feed-join-${props.id}`} icon="go" label={open > 0 ? 'Take a seat' : 'Watch'} onPress={() => router.push(`/table/${table.tableId}`)} style={styles.act} />
    </>
  );
}

/**
 * One post in the feed: who posted it and when, then the post itself, then a few reactions and a way
 * to answer. A hand plays on the real table when `play` is set (only the one in view should). An
 * invitation carries its own button, so a friend is one tap from the seat or the group.
 */
export function FeedPost(props: { post: StoryPost; width: number; play: boolean }) {
  const { user, item } = props.post;
  const [mine, setMine] = useState(item.myReaction);
  const body = item.body;
  const inner = Math.max(0, props.width - 2);
  const openStory = () => router.push(`/story/${user.id}?item=${item.id}`);
  const react = (code: string) => {
    const next = mine === code ? null : code;
    setMine(next);
    stories.react(item.id, next).catch(() => setMine(mine));
  };
  return (
    <View testID={`feed-post-${item.id}`} style={[styles.post, { width: props.width }]}>
      <View style={styles.head}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${user.displayName}'s profile`} onPress={() => router.push(`/player/${user.id}`)} style={styles.who}>
          <Bust user={user} size={40} />
          <View style={{ flexShrink: 1 }}>
            <Txt numberOfLines={1} style={{ fontWeight: '800' }}>{user.displayName}</Txt>
            <Txt variant="tiny" tone="dim">{body.kind === 'invite' ? 'is inviting you' : body.kind === 'hand' ? 'posted a hand' : body.kind === 'recap' ? 'shared a session' : 'posted'} · {ago(item.postedAt)}</Txt>
          </View>
        </Pressable>
        {item.seen ? null : <View style={styles.fresh} accessibilityLabel="New" />}
      </View>
      {item.caption ? <Txt style={styles.caption} numberOfLines={3}>{item.caption}</Txt> : null}

      {body.kind === 'hand' ? (
        <Pressable testID={`feed-hand-${item.id}`} accessibilityRole="button" accessibilityLabel={`Watch ${user.displayName}'s hand`} onPress={openStory}>
          <HandTile item={item} width={inner} height={Math.round(inner * 1.22)} play={props.play} />
        </Pressable>
      ) : null}
      {body.kind === 'invite' ? (
        <Says post={props.post} look="ice" face="happy">
          {body.table ? <TableInvite table={body.table} id={item.id} /> : null}
          {body.group ? (
            <>
              <Txt variant="tiny" tone="accent" style={styles.kicker}>JOIN MY GROUP</Txt>
              <Txt variant="h3" numberOfLines={1}>{body.group.name}</Txt>
              <Txt variant="small" tone="dim">{body.group.memberCount} {body.group.memberCount === 1 ? 'member' : 'members'} · {body.group.privacy === 'private' ? 'Invite only' : 'Open'}</Txt>
              <Button small testID={`feed-group-${item.id}`} icon="group" label={body.group.member ? 'Open the chat' : 'Join the group'} style={styles.act}
                onPress={() => router.push(body.group!.member ? `/group/${body.group!.id}` : `/invite/${encodeURIComponent(body.group!.inviteCode)}?groupId=${body.group!.id}`)} />
            </>
          ) : null}
          {!body.table && !body.group ? <Txt tone="dim">This invite is over.</Txt> : null}
        </Says>
      ) : null}
      {body.kind === 'text' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={body.text} onPress={openStory}>
          <Says post={props.post} look={body.style} face="happy">
            <Txt style={{ fontWeight: '800', fontSize: body.text.length <= 40 ? 20 : 17, lineHeight: body.text.length <= 40 ? 25 : 22 }}>{body.text}</Txt>
          </Says>
        </Pressable>
      ) : null}
      {body.kind === 'recap' ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`${body.hands} hands`} onPress={openStory}>
          <Says post={props.post} look="gold" face="cool">
            <Txt variant="tiny" tone="accent" style={styles.kicker}>LAST {body.hours} {body.hours === 1 ? 'HOUR' : 'HOURS'}</Txt>
            <View style={{ flexDirection: 'row', gap: space.lg }}>
              <View><Txt variant="h2">{body.hands}</Txt><Txt variant="tiny" tone="dim">HANDS</Txt></View>
              <View><Txt variant="h2">{bigBlinds(body.biggestPotBb).replace(' BB', '')}</Txt><Txt variant="tiny" tone="dim">BB TOP POT</Txt></View>
              {body.result ? (
                <View>
                  <Txt variant="h2" tone={body.result.netBb > 0 ? 'positive' : 'default'}>{body.result.netBb > 0 ? '▲' : body.result.netBb < 0 ? '▼' : ''}{bigBlinds(Math.abs(body.result.netBb)).replace(' BB', '')}</Txt>
                  <Txt variant="tiny" tone="dim">BB {body.result.netBb >= 0 ? 'UP' : 'DOWN'}</Txt>
                </View>
              ) : null}
            </View>
          </Says>
        </Pressable>
      ) : null}

      <View style={styles.foot}>
        {QUICK.map((code) => (
          <Pressable key={code} testID={`feed-react-${code}-${item.id}`} accessibilityRole="button" accessibilityLabel={`React: ${reactionFor(code).label}`} accessibilityState={{ selected: mine === code }}
            onPress={() => react(code)} style={({ pressed }) => [styles.reaction, mine === code && styles.reactionOn, pressed && { transform: [{ scale: 0.92 }] }]}>
            <Txt style={{ fontSize: 18 }}>{reactionFor(code).glyph}</Txt>
          </Pressable>
        ))}
        <View style={{ flex: 1 }} />
        <Pressable testID={`feed-reply-${item.id}`} accessibilityRole="button" accessibilityLabel={`Message ${user.displayName}`}
          onPress={() => router.push(`/dm/${user.id}?name=${encodeURIComponent(user.displayName)}`)} style={({ pressed }) => [styles.reply, pressed && { opacity: 0.7 }]}>
          <Icon name="chat" size={18} color={colors.text} />
          <Txt variant="small" style={{ fontWeight: '700' }}>Message</Txt>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  post: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, overflow: 'hidden', marginBottom: space.md },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: space.md, paddingTop: space.md, paddingBottom: space.sm },
  who: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexShrink: 1 },
  fresh: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent },
  caption: { paddingHorizontal: space.md, paddingBottom: space.sm, fontWeight: '600' },
  says: { flexDirection: 'row', alignItems: 'flex-end', minHeight: 132, paddingLeft: space.md, paddingTop: space.md, marginHorizontal: space.sm, borderRadius: radius.md, overflow: 'hidden' },
  bubble: { flex: 1, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, paddingVertical: space.md, paddingHorizontal: space.md, marginBottom: space.md },
  speaker: { width: 104, marginLeft: -6, marginBottom: -8 },
  kicker: { fontWeight: '800', letterSpacing: 1, marginBottom: 2 },
  seats: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.sm },
  seat: { width: 10, height: 10, borderRadius: 5, borderWidth: 1.5, borderColor: colors.textFaint },
  act: { marginTop: space.md, alignSelf: 'flex-start' },
  foot: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  reaction: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceRaised, borderWidth: 1.5, borderColor: colors.border },
  reactionOn: { borderColor: colors.accent, backgroundColor: colors.button.glass },
  reply: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: space.md, borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
});
