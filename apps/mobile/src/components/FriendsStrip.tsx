import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { Icon } from '@/components/Icons';
import { Bust, Row, Tag, Txt } from '@/components/ui';
import { sortFriends, stakeLabel } from '@/lib/lobby';
import { colors, radius, space } from '@/theme';

/** Where a tap on a friend goes: their table when you may sit there, the table's group when you must join it first. */
export function openFriend(friend: Friend): void {
  if (friend.playing) router.push(friend.playing.member ? `/table/${friend.playing.tableId}` : `/group/${friend.playing.groupId}`);
  else router.push(`/dm/${friend.user.id}?name=${encodeURIComponent(friend.user.displayName)}`);
}

/**
 * The first thing on the home screen: friends who are playing right now, each with their game and blinds,
 * then friends who are online, then the rest. One swipe along, one tap to join.
 */
export function FriendsStrip(props: { friends: Friend[] }) {
  const friends = sortFriends(props.friends);
  const playing = friends.filter((f) => f.playing);
  const others = friends.filter((f) => !f.playing);
  const requests = props.friends.filter((f) => f.state === 'incoming').length;
  const active = friends.filter((f) => f.online || f.playing).length;

  return (
    <View style={{ marginTop: space.lg }}>
      <Row between style={{ marginBottom: space.sm }}>
        <Row>
          <Txt variant="h3">Friends</Txt>
          {friends.length > 0 ? <Txt variant="small" tone={active > 0 ? 'positive' : 'dim'}>{active} active</Txt> : null}
          {requests > 0 ? <Tag label={`${requests} ${requests === 1 ? 'request' : 'requests'}`} color={colors.accent} /> : null}
        </Row>
        <Pressable testID="friends-see-all" accessibilityRole="button" hitSlop={10} onPress={() => router.replace('/social')}>
          <Txt variant="small" tone="accent" style={{ fontWeight: '700' }}>{friends.length > 0 ? `See all (${friends.length})` : 'Find people'}</Txt>
        </Pressable>
      </Row>

      {friends.length === 0 ? (
        <Pressable testID="friends-empty" accessibilityRole="button" onPress={() => router.replace('/social')} style={styles.emptyCard}>
          <Bear size={52} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '700' }}>Add your friends</Txt>
            <Txt variant="small" tone="dim">See who is playing and join their table in one tap.</Txt>
          </View>
        </Pressable>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} testID="friends-strip">
          {playing.map((f) => (
            <Pressable key={f.user.id} testID={`friend-playing-${f.user.username}`} accessibilityRole="button"
              accessibilityLabel={`${f.user.displayName} is playing ${f.playing!.game} ${stakeLabel(f.playing!)} at ${f.playing!.name}`}
              onPress={() => openFriend(f)} style={({ pressed }) => [styles.playingCard, pressed && { backgroundColor: colors.surfaceRaised }]}>
              <Row>
                <Bust user={f.user} size={50} expression="happy" dot={colors.positive} />
                <View style={{ flex: 1 }}>
                  <Txt numberOfLines={1} style={{ fontWeight: '700' }}>{f.user.displayName}</Txt>
                  <Txt variant="tiny" tone="positive">PLAYING NOW</Txt>
                </View>
              </Row>
              <Row style={{ marginTop: space.sm }} gap={space.xs}>
                <Tag label={f.playing!.game} color={colors.info} />
                <Txt variant="small" style={{ fontWeight: '700' }}>{stakeLabel(f.playing!)}</Txt>
              </Row>
              <Txt variant="small" tone="dim" numberOfLines={1} style={{ marginTop: 2 }}>{f.playing!.name}</Txt>
              <View style={styles.join}>
                <Txt variant="small" style={{ color: colors.onAccent, fontWeight: '800' }}>{f.playing!.member ? 'Join table' : `Join ${f.playing!.groupName}`}</Txt>
              </View>
            </Pressable>
          ))}
          {others.map((f) => (
            <Pressable key={f.user.id} testID={`friend-${f.user.username}`} accessibilityRole="button"
              accessibilityLabel={`${f.user.displayName}, ${f.online ? 'online' : 'offline'}`}
              onPress={() => openFriend(f)} style={[styles.tile, !f.online && { opacity: 0.6 }]}>
              <Bust user={f.user} size={56} expression={f.online ? 'neutral' : 'sleep'} dot={f.online ? colors.positive : undefined} />
              <Txt variant="small" numberOfLines={1} style={{ marginTop: space.xs, maxWidth: 72 }}>{f.user.displayName}</Txt>
              <Txt variant="tiny" tone={f.online ? 'positive' : 'faint'}>{f.online ? 'Online' : 'Offline'}</Txt>
            </Pressable>
          ))}
          <Pressable testID="friends-add" accessibilityRole="button" accessibilityLabel="Add friends" onPress={() => router.replace('/social')} style={styles.tile}>
            <View style={[styles.addCircle, { width: 48, height: 48, borderRadius: 24 }]}><Icon name="plus" color={colors.accent} size={22} /></View>
            <Txt variant="small" style={{ marginTop: space.xs }}>Add</Txt>
            <Txt variant="tiny" tone="faint"> </Txt>
          </Pressable>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { gap: space.sm, paddingRight: space.lg, alignItems: 'stretch' },
  playingCard: { width: 178, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.md },
  join: { marginTop: space.sm, backgroundColor: colors.accent, borderRadius: radius.sm, minHeight: 32, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  tile: { width: 76, alignItems: 'center', justifyContent: 'center', paddingVertical: space.sm },
  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg },
  addCircle: { width: 44, height: 44, borderRadius: 22, borderWidth: 1.5, borderColor: colors.accent, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
});
