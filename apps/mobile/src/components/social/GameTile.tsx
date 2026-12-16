import { Pressable, StyleSheet, View } from 'react-native';
import { openFriendTable } from '@/components/FriendsStrip';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { ScaledFelt } from '@/components/table/ScaledFelt';
import { Bust, Txt } from '@/components/ui';
import type { FriendGame } from '@/lib/feedWall';
import { useLiveTable } from '@/lib/liveTable';
import { stakeLabel } from '@/lib/lobby';
import { colors, radius } from '@/theme';

/**
 * One tile of the feed wall: a game a friend is sitting in, playing as it happens. It is the table as
 * anyone watching it sees it, so nobody's cards are face up until the table itself turns them over at
 * a showdown. `live` is set while the tile is on screen; off screen it follows nothing. A table in a
 * group I have not joined cannot be watched, so its tile says where it is instead. A tap opens the table.
 */
export function GameTile(props: { game: FriendGame; width: number; height: number; live: boolean }) {
  const { table, friends } = props.game;
  const { width, height } = props;
  const view = useLiveTable(table.tableId, props.live && table.member);
  const names = friends.map((f) => f.user.displayName);
  const who = names.length <= 2 ? names.join(' and ') : `${names[0]} and ${names.length - 1} more`;
  const faces = friends.slice(0, 2);
  return (
    <Pressable testID={`game-tile-${table.tableId}`} accessibilityRole="button"
      accessibilityLabel={`${who} at ${table.name}, ${stakeLabel(table)}. ${table.member ? 'Watch' : `Join ${table.groupName} to watch`}.`}
      onPress={() => openFriendTable(table)} style={({ pressed }) => [styles.tile, { width, height }, pressed && { opacity: 0.85 }]}>
      {table.member ? (
        <>
          <ScaledFelt view={view} width={width} height={height} />
          {view ? null : <View pointerEvents="none" style={styles.waiting}><Txt variant="tiny" tone="dim" center numberOfLines={2}>{table.name}</Txt></View>}
        </>
      ) : (
        <>
          <StoryBackdrop look="deep" />
          <View pointerEvents="none" style={styles.closed}>
            <View style={styles.bubble}>
              <Txt numberOfLines={2} style={styles.heavy}>{table.name}</Txt>
              <Txt variant="tiny" tone="dim" numberOfLines={2}>Join {table.groupName} to watch</Txt>
            </View>
          </View>
        </>
      )}
      <View pointerEvents="none" style={styles.stake}><Txt variant="tiny" numberOfLines={1} style={styles.heavy}>{stakeLabel(table)}</Txt></View>
      <View pointerEvents="none" style={styles.who}>
        {faces.map((f, i) => <View key={f.user.id} style={i > 0 && { marginLeft: -8 }}><Bust user={f.user} size={22} /></View>)}
        {friends.length > faces.length ? <Txt variant="tiny" style={[styles.heavy, { paddingHorizontal: 4 }]}>+{friends.length - faces.length}</Txt> : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  tile: { overflow: 'hidden', backgroundColor: colors.surfaceRaised },
  heavy: { fontWeight: '900' },
  waiting: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: 8 },
  closed: { flex: 1, padding: 8, paddingTop: 30 },
  bubble: { alignSelf: 'flex-start', maxWidth: '100%', backgroundColor: colors.surface, borderRadius: 14, padding: 6 },
  stake: { position: 'absolute', top: 5, left: 5, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2 },
  who: { position: 'absolute', left: 5, bottom: 5, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.pill, padding: 2 },
});
