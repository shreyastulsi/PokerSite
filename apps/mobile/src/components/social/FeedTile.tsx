import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { StoryPost } from '@poker/protocol';
import { Person } from '@/components/Person';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { HandTile } from '@/components/story/StoryTile';
import { Bust, Txt } from '@/components/ui';
import { stakeLabel } from '@/lib/lobby';
import { lookOf, type Expression } from '@/lib/look';
import { storyLine } from '@/lib/social';
import { bigBlinds } from '@/lib/storyPlay';
import { colors, radius } from '@/theme';

function Bubble(props: { children: ReactNode }) {
  return <View style={styles.bubble}>{props.children}</View>;
}

/**
 * One tile of the feed wall. A hand plays by itself on the real table while `play` is set; a line, a
 * session or an invitation is written on a sky with the poster standing in it. There is no room for
 * buttons on a tile this size, so a tap opens the post, where the reactions, the reply and the seat are.
 */
export function FeedTile(props: { post: StoryPost; width: number; height: number; play: boolean }) {
  const { user, item } = props.post;
  const { width, height } = props;
  const body = item.body;
  // Words are sized to the tile, so a narrow phone and a wide one show the same picture.
  const unit = Math.max(0.62, Math.min(1.2, width / 170));
  const size = (points: number) => ({ fontSize: Math.round(points * unit), lineHeight: Math.round(points * unit * 1.22) });
  const person = Math.round(Math.min(width * 0.56, height * 0.6));
  let sky = 'aurora';
  let face: Expression = 'happy';
  let words: ReactNode = null;
  if (body.kind === 'text') {
    sky = body.style;
    face = 'laugh';
    words = <Bubble><Txt numberOfLines={4} style={[styles.heavy, size(body.text.length <= 40 ? 19 : 15)]}>{body.text}</Txt></Bubble>;
  } else if (body.kind === 'recap') {
    sky = 'gold';
    face = 'cool';
    const net = body.result?.netBb ?? null;
    const figure = net !== null ? `${net > 0 ? '▲' : net < 0 ? '▼' : ''}${bigBlinds(Math.abs(net)).replace(' BB', '')}` : String(body.hands);
    words = (
      <Bubble>
        <Txt variant="tiny" tone="dim" style={styles.heavy}>LAST {body.hours}H</Txt>
        <Txt numberOfLines={1} style={[styles.heavy, size(figure.length > 4 ? 22 : figure.length > 3 ? 27 : 34)]}>{figure}</Txt>
        <Txt variant="tiny" numberOfLines={2} style={styles.heavy}>{net !== null ? `BB ${net >= 0 ? 'UP' : 'DOWN'} · ${body.hands} hands` : 'HANDS'}</Txt>
      </Bubble>
    );
  } else if (body.kind === 'invite') {
    sky = body.table ? 'deep' : 'dusk';
    words = (
      <Bubble>
        <Txt variant="tiny" tone="accent" style={[styles.heavy, { letterSpacing: 0.6 }]}>{body.table ? 'COME PLAY' : body.group ? 'JOIN MY GROUP' : 'OVER'}</Txt>
        {body.table || body.group ? <Txt numberOfLines={2} style={[styles.heavy, size(17)]}>{body.table ? body.table.name : body.group!.name}</Txt> : null}
        {body.table ? <Txt variant="tiny" tone="dim" numberOfLines={1}>{stakeLabel(body.table)}</Txt> : null}
        {!body.table && body.group ? <Txt variant="tiny" tone="dim" numberOfLines={1}>{body.group.memberCount} {body.group.memberCount === 1 ? 'member' : 'members'}</Txt> : null}
      </Bubble>
    );
  }
  return (
    <Pressable testID={`feed-tile-${item.id}`} accessibilityRole="button" accessibilityLabel={`${user.displayName}: ${storyLine(item)}`}
      onPress={() => router.push(`/story/${user.id}?item=${item.id}`)}
      style={({ pressed }) => [styles.tile, { width, height }, pressed && { opacity: 0.85 }]}>
      {body.kind === 'hand' ? (
        <View testID={`feed-hand-${item.id}`}><HandTile item={item} width={width} height={height} play={props.play} /></View>
      ) : (
        <>
          <StoryBackdrop look={sky} />
          <View pointerEvents="none" style={styles.stand}><Person look={lookOf(user)} size={person} expression={face} /></View>
          <View pointerEvents="none" style={styles.words}>{words}</View>
        </>
      )}
      <View pointerEvents="none" style={styles.who}>
        {body.kind === 'hand' ? <Bust user={user} size={22} /> : <Txt variant="tiny" numberOfLines={1} style={[styles.heavy, styles.name]}>{user.displayName}</Txt>}
      </View>
      {item.seen ? null : <View pointerEvents="none" accessibilityLabel="New" style={styles.fresh} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  heavy: { fontWeight: '900' },
  bubble: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: colors.surface, borderRadius: 14, padding: 6 },
  words: { flex: 1, padding: 8 },
  stand: { position: 'absolute', right: -4, bottom: -8 },
  who: { position: 'absolute', left: 5, bottom: 5, maxWidth: '72%', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 2 },
  name: { paddingHorizontal: 6 },
  fresh: { position: 'absolute', top: 7, right: 7, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.surface },
});
