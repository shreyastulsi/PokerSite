import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { PublicUser, SharedHand, StoryItem } from '@poker/protocol';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { HandStage, useHandPlay } from '@/components/story/HandPlay';
import { Person } from '@/components/Person';
import { Bust, Txt } from '@/components/ui';
import { lookOf } from '@/lib/look';
import { stakeLabel } from '@/lib/lobby';
import { moneyOf, storyHand, storyLine } from '@/lib/social';
import { bigBlinds } from '@/lib/storyPlay';
import { colors, radius, space } from '@/theme';

/** A posted hand, small, playing itself over and over. */
export function HandTile(props: { item: StoryItem; width: number; height: number; play: boolean }) {
  const [hand, setHand] = useState<SharedHand | null>(null);
  useEffect(() => {
    let alive = true;
    storyHand(props.item.id).then((h) => { if (alive) setHand(h); }).catch(() => undefined);
    return () => { alive = false; };
  }, [props.item.id]);
  const money = hand ? moneyOf(hand) : undefined;
  const play = useHandPlay(hand, { paused: !props.play, loop: true, money });
  return <HandStage play={play} width={props.width} height={props.height} money={money} />;
}

/**
 * One story at a glance, for the Now pane and for the stories pinned to a profile. A hand plays by
 * itself on the real table; everything else is drawn on a sky. The poster stands at the bottom.
 * `play` lets a hand tile move; only a few on a screen should, so the rest hold their first frame.
 */
export function StoryTile(props: { item: StoryItem; user: PublicUser; width: number; play?: boolean; onPress: () => void; testID?: string }) {
  const { item, user, width } = props;
  const height = Math.round(width * 1.42);
  const body = item.body;
  return (
    <Pressable testID={props.testID} accessibilityRole="button" accessibilityLabel={`${user.displayName}: ${storyLine(item)}`} onPress={props.onPress}
      style={({ pressed }) => [styles.tile, { width, height, borderColor: item.seen ? colors.border : colors.accent }, pressed && { transform: [{ scale: 0.98 }] }]}>
      {body.kind === 'hand' ? (
        <HandTile item={item} width={width - 4} height={height - 4} play={!!props.play} />
      ) : (
        <>
          <StoryBackdrop look={body.kind === 'text' ? body.style : body.kind === 'poll' ? 'dusk' : body.kind === 'recap' ? 'gold' : 'deep'} />
          <View style={styles.middle}>
            {body.kind === 'text' || body.kind === 'poll' ? (
              <View style={styles.bubble}><Txt center numberOfLines={5} style={{ fontWeight: '800' }}>{body.text}</Txt></View>
            ) : null}
            {body.kind === 'poll' ? (
              <View style={{ alignSelf: 'stretch', gap: 4, marginTop: space.sm }}>
                {body.options.map((option) => <View key={option} style={styles.option}><Txt variant="tiny" center numberOfLines={1} style={{ fontWeight: '800' }}>{option}</Txt></View>)}
              </View>
            ) : null}
            {body.kind === 'recap' ? (
              <View style={styles.bubble}>
                <Txt variant="h1" center>{body.hands}</Txt>
                <Txt variant="tiny" tone="dim" center>HANDS · {body.hours}H</Txt>
                <Txt variant="small" center style={{ fontWeight: '800', marginTop: 4 }}>Top pot {bigBlinds(body.biggestPotBb)}</Txt>
              </View>
            ) : null}
            {body.kind === 'live' || (body.kind === 'invite' && body.table) ? (
              <View style={styles.bubble}>
                <Txt variant="tiny" tone={body.kind === 'live' ? 'positive' : 'accent'} center style={{ fontWeight: '800' }}>{body.kind === 'live' ? 'PLAYING NOW' : 'COME PLAY'}</Txt>
                <Txt center numberOfLines={2} style={{ fontWeight: '800' }}>{body.table!.name}</Txt>
                <Txt variant="tiny" tone="dim" center>{body.table!.game} · {stakeLabel(body.table!)} · {body.table!.seated}/{body.table!.seats}</Txt>
              </View>
            ) : null}
            {body.kind === 'invite' && body.group ? (
              <View style={styles.bubble}>
                <Txt variant="tiny" tone="accent" center style={{ fontWeight: '800' }}>JOIN MY GROUP</Txt>
                <Txt center numberOfLines={2} style={{ fontWeight: '800' }}>{body.group.name}</Txt>
                <Txt variant="tiny" tone="dim" center>{body.group.memberCount} members</Txt>
              </View>
            ) : null}
          </View>
          <View pointerEvents="none" style={styles.stand}><Person look={lookOf(user)} size={Math.round(width * 0.42)} expression="happy" /></View>
        </>
      )}
      <View pointerEvents="none" style={styles.who}>
        {body.kind === 'hand' ? <Bust user={user} size={24} /> : null}
        <Txt variant="tiny" numberOfLines={1} style={{ fontWeight: '800', flexShrink: 1 }}>{user.displayName}</Txt>
      </View>
      {body.kind === 'hand' && item.caption ? (
        <View pointerEvents="none" style={styles.caption}><Txt variant="tiny" center numberOfLines={2} style={{ fontWeight: '800', color: colors.onAccent }}>{item.caption}</Txt></View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { borderRadius: radius.lg, borderWidth: 2, overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'flex-start', padding: space.sm, paddingTop: space.md },
  bubble: { alignSelf: 'stretch', backgroundColor: colors.surface, borderRadius: radius.md, paddingVertical: space.sm, paddingHorizontal: space.sm },
  option: { backgroundColor: colors.surface, borderRadius: radius.pill, paddingVertical: 4, paddingHorizontal: space.sm },
  stand: { position: 'absolute', right: 2, bottom: -6 },
  who: { position: 'absolute', left: 6, bottom: 6, maxWidth: '62%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface, borderRadius: radius.pill, paddingLeft: 4, paddingRight: 8, paddingVertical: 2 },
  caption: { position: 'absolute', top: 6, left: 6, right: 6, backgroundColor: colors.accent, borderRadius: radius.md, paddingHorizontal: 6, paddingVertical: 3 },
});
