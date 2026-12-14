import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { Sheet } from '@/components/Sheet';
import { LiveTableCard, fromFriendTable } from '@/components/TableCard';
import { Button, Row, Tag, Txt, type AvatarUser } from '@/components/ui';
import { activeFriends, friendTables } from '@/lib/lobby';
import { lookOf, type Expression } from '@/lib/look';
import { colors, radius, space } from '@/theme';

/** Where a table a friend is at leads: the table when you may sit there, its group when you must join that first. */
export function openFriendTable(table: FriendTable): void {
  router.push(table.member ? `/table/${table.tableId}` : `/group/${table.groupId}`);
}
const messageFriend = (friend: Friend): void => router.push(`/dm/${friend.user.id}?name=${encodeURIComponent(friend.user.displayName)}`);

/** Where a tap on a friend goes from a plain list: their table, or a chat with them when they are not playing. */
export function openFriend(friend: Friend): void {
  if (friend.playing) openFriendTable(friend.playing);
  else messageFriend(friend);
}

/** A friend's avatar in a rounded square, cropped at the shoulders. The frame is lit when they are at a table. */
export function FriendSquare(props: { user: AvatarUser; size: number; lit?: boolean; dot?: boolean; expression?: Expression }) {
  const { size } = props;
  const inner = Math.round(size * 0.92);
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.square, { width: size, height: size, borderRadius: size * 0.26, borderColor: props.lit ? colors.accent : colors.border }]}>
        <View style={{ position: 'absolute', left: (size - inner) / 2 - 2, bottom: -inner * 0.14 }}>
          <Person look={lookOf(props.user)} size={inner} expression={props.expression} />
        </View>
      </View>
      {props.dot ? <View style={styles.dot} /> : null}
    </View>
  );
}

/**
 * The popout for one friend: who they are, and every table they are at, each one small and live.
 * Tap a table to go there.
 */
export function FriendSheet(props: { friend: Friend | null; myTables?: string[]; onClose: () => void }) {
  const friend = props.friend;
  const tables = friend ? friendTables(friend) : [];
  const go = (action: () => void) => { props.onClose(); action(); };
  return (
    <Sheet visible={!!friend} title={friend?.user.displayName ?? ''} onClose={props.onClose}>
      {friend ? (
        <View testID="friend-sheet">
          <Row gap={space.md}>
            <FriendSquare user={friend.user} size={84} lit={tables.length > 0} expression={tables.length > 0 ? 'happy' : 'neutral'} />
            <View style={{ flex: 1 }}>
              <Txt testID="friend-sheet-status" tone={tables.length > 0 || friend.online ? 'positive' : 'dim'} style={{ fontWeight: '700' }}>
                {tables.length > 1 ? `Playing at ${tables.length} tables` : tables.length === 1 ? 'Playing now' : friend.online ? 'Online' : 'Offline'}
              </Txt>
              <Button testID="friend-sheet-message" small label="Message" style={{ alignSelf: 'flex-start', marginTop: space.sm }}
                onPress={() => go(() => messageFriend(friend))} />
            </View>
          </Row>
          {tables.length > 0 ? (
            <View style={{ marginTop: space.lg }}>
              {tables.map((table) => {
                const mine = props.myTables?.includes(table.tableId) ?? false;
                return (
                  <LiveTableCard key={table.tableId} testID={`friend-table-${table.tableId}`} compact table={fromFriendTable(table)}
                    // Only a table in one of your own groups can be watched before joining.
                    live={table.member}
                    action={mine ? 'Back to my seat' : table.member ? `Join ${friend.user.displayName}` : `See ${table.groupName}`} quiet={mine || !table.member}
                    onPress={() => go(() => openFriendTable(table))} />
                );
              })}
            </View>
          ) : (
            <Txt tone="dim" style={{ marginTop: space.lg }}>
              {friend.online ? `${friend.user.displayName} is not at a table right now.` : `${friend.user.displayName} is not online.`}
            </Txt>
          )}
        </View>
      ) : null}
    </Sheet>
  );
}

/**
 * The first thing on the home screen: the friends who are around right now, as a row of faces and
 * nothing else. Friends at a table have a lit frame and come first. Tap a face to see their tables.
 */
export function FriendsStrip(props: { friends: Friend[]; myTables?: string[] }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const all = props.friends.filter((f) => f.state === 'friends');
  const active = activeFriends(props.friends);
  const requests = props.friends.filter((f) => f.state === 'incoming').length;
  // Looked up afresh each time, so the popout follows the friend as they sit down and get up.
  const open = openId ? props.friends.find((f) => f.user.id === openId) ?? null : null;

  return (
    <View style={{ marginTop: space.lg }}>
      <Row between style={{ marginBottom: space.sm }}>
        <Row>
          <Txt variant="h3">Friends</Txt>
          {all.length > 0 ? <Txt variant="small" tone={active.length > 0 ? 'positive' : 'dim'}>{active.length} active</Txt> : null}
          {requests > 0 ? <Tag label={`${requests} ${requests === 1 ? 'request' : 'requests'}`} color={colors.accent} /> : null}
        </Row>
        <Pressable testID="friends-see-all" accessibilityRole="button" hitSlop={10} onPress={() => router.replace('/social')}>
          <Txt variant="small" tone="accent" style={{ fontWeight: '700' }}>{all.length > 0 ? `See all (${all.length})` : 'Find people'}</Txt>
        </Pressable>
      </Row>

      {all.length === 0 ? (
        <Pressable testID="friends-empty" accessibilityRole="button" onPress={() => router.replace('/social')} style={styles.emptyCard}>
          <Bear size={52} />
          <View style={{ flex: 1 }}>
            <Txt style={{ fontWeight: '700' }}>Add your friends</Txt>
            <Txt variant="small" tone="dim">See who is playing and join their table in one tap.</Txt>
          </View>
        </Pressable>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} testID="friends-strip">
          {active.map((f) => {
            const playing = friendTables(f).length > 0;
            return (
              <Pressable key={f.user.id} testID={playing ? `friend-playing-${f.user.username}` : `friend-${f.user.username}`} accessibilityRole="button"
                accessibilityLabel={`${f.user.displayName}, ${playing ? 'at a table' : 'online'}`}
                onPress={() => setOpenId(f.user.id)} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}>
                <FriendSquare user={f.user} size={62} lit={playing} dot expression={playing ? 'happy' : 'neutral'} />
                <Txt variant="small" numberOfLines={1} style={[styles.name, playing && { fontWeight: '800' }]}>{f.user.displayName}</Txt>
              </Pressable>
            );
          })}
          {active.length === 0 ? <Txt variant="small" tone="dim" style={{ alignSelf: 'center', marginRight: space.sm }}>Nobody is on right now.</Txt> : null}
          <Pressable testID="friends-add" accessibilityRole="button" accessibilityLabel="Add friends" onPress={() => router.replace('/social')} style={styles.tile}>
            <View style={styles.add}><Icon name="plus" color={colors.accent} size={22} /></View>
            <Txt variant="small" style={styles.name}>Add</Txt>
          </Pressable>
        </ScrollView>
      )}
      <FriendSheet friend={open} myTables={props.myTables} onClose={() => setOpenId(null)} />
    </View>
  );
}

const styles = StyleSheet.create({
  strip: { gap: space.md, paddingRight: space.lg, alignItems: 'flex-start' },
  tile: { width: 62, alignItems: 'center' },
  name: { marginTop: space.xs, maxWidth: 66, textAlign: 'center' },
  square: { backgroundColor: colors.surfaceRaised, borderWidth: 2, overflow: 'hidden' },
  dot: { position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8, backgroundColor: colors.positive, borderWidth: 2.5, borderColor: colors.bg },
  add: { width: 62, height: 62, borderRadius: 16, borderWidth: 1.5, borderColor: colors.accent, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg },
});
