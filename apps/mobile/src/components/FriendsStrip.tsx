import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { Sheet } from '@/components/Sheet';
import { TableListCard, fromFriendTable } from '@/components/TableCard';
import { Button, GlassFace, Row, Tag, Txt, type AvatarUser } from '@/components/ui';
import { activeFriends, friendGrid, friendTables, friendsShown, sortFriends } from '@/lib/lobby';
import { lookOf, type Expression } from '@/lib/look';
import { getItem, setItem } from '@/lib/storage';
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
export function FriendSquare(props: { user: AvatarUser; size: number; lit?: boolean; dot?: boolean; expression?: Expression; count?: number }) {
  const { size } = props;
  const inner = Math.round(size * 0.92);
  return (
    <View style={{ width: size, height: size }}>
      <View style={[styles.square, { width: size, height: size, borderRadius: size * 0.26, borderColor: props.lit ? colors.accent : colors.border }]}>
        <View style={{ position: 'absolute', left: (size - inner) / 2 - 2, bottom: -inner * 0.14 }}>
          <Person look={lookOf(props.user)} size={inner} expression={props.expression} />
        </View>
      </View>
      {props.count && props.count > 1 ? (
        // At more than one table: the number of tables, where the dot would be.
        <View style={styles.count}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '800' }}>{props.count}</Txt></View>
      ) : props.dot ? <View style={styles.dot} /> : null}
    </View>
  );
}

/** One friend as a face with a name under it. */
function FriendTile(props: { friend: Friend; size: number; onPress: () => void }) {
  const f = props.friend;
  const tables = friendTables(f).length;
  const playing = tables > 0;
  return (
    <Pressable testID={playing ? `friend-playing-${f.user.username}` : `friend-${f.user.username}`} accessibilityRole="button"
      accessibilityLabel={`${f.user.displayName}, ${tables > 1 ? `at ${tables} tables` : playing ? 'at a table' : f.online ? 'online' : 'offline'}`}
      onPress={props.onPress} style={({ pressed }) => [{ width: props.size, alignItems: 'center' }, pressed && { opacity: 0.7 }, !playing && !f.online && { opacity: 0.55 }]}>
      <FriendSquare user={f.user} size={props.size} lit={playing} dot={playing || f.online} count={tables}
        expression={playing ? 'happy' : f.online ? 'neutral' : 'sleep'} />
      <Txt variant="small" numberOfLines={1} style={[styles.name, playing && { fontWeight: '800' }]}>{f.user.displayName}</Txt>
    </Pressable>
  );
}

/** One friend: who they are, and every table they are at. Each table has a Preview that opens it playing live, and a button to go there. */
function FriendDetail(props: { friend: Friend; myTables?: string[]; go: (action: () => void) => void }) {
  const { friend, go } = props;
  const tables = friendTables(friend);
  return (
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
              <TableListCard key={table.tableId} testID={`friend-table-${table.tableId}`} previewTestID={`friend-preview-${table.tableId}`} compact
                table={fromFriendTable(table)}
                // Only a table in one of your own groups can be watched before joining.
                canPreview={table.member}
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
  );
}

/**
 * The last place in the row: how many more friends there are, in the shape of a face tile but quieter
 * than one. Tapping it opens the row out to everyone; at the end of the opened grid it folds it back.
 */
function MoreTile(props: { size: number; open: boolean; hidden: number; total: number; onPress: () => void }) {
  const { size, open } = props;
  return (
    <Pressable testID="friends-toggle" accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={open ? 'Show fewer friends' : `Show all ${props.total} friends`} onPress={props.onPress}
      style={({ pressed }) => [{ width: size, alignItems: 'center' }, pressed && { opacity: 0.6 }]}>
      <View style={[styles.more, { width: size, height: size, borderRadius: size * 0.26 }]}>
        {open
          ? <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="back" color={colors.textDim} size={18} /></View>
          : <Txt tone="dim" style={{ fontWeight: '800', fontSize: 17 }}>+{props.hidden}</Txt>}
      </View>
      <Txt variant="small" tone="dim" numberOfLines={1} style={styles.name}>{open ? 'Less' : 'More'}</Txt>
    </Pressable>
  );
}

const TILE = 58;
const OPEN_KEY = 'friends.open';

/**
 * The first thing on the home screen: your friends as one row of faces and nothing else. Friends
 * at a table have a lit frame and come first, then friends who are online, then the rest, asleep
 * and faded. When there are more than fit, the last place in the row says how many; it opens the
 * row out to everyone and folds it back, and the choice is remembered. Tap a face to see the tables
 * that friend is at.
 */
export function FriendsStrip(props: { friends: Friend[]; myTables?: string[] }) {
  const [friendId, setFriendId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [width, setWidth] = useState(0);
  useEffect(() => { void getItem(OPEN_KEY).then((saved) => { if (saved === 'yes') setOpen(true); }); }, []);
  const toggle = () => { setOpen((was) => { void setItem(OPEN_KEY, was ? 'no' : 'yes'); return !was; }); };

  const all = sortFriends(props.friends);
  const active = activeFriends(props.friends).length;
  const grid = friendGrid(width, TILE);
  const { shown, hidden } = friendsShown(all, grid.columns, open);
  const requests = props.friends.filter((f) => f.state === 'incoming').length;
  // Looked up afresh each time, so the popout follows the friend as they sit down and get up.
  const friend = friendId ? props.friends.find((f) => f.user.id === friendId) ?? null : null;
  const close = () => setFriendId(null);
  const go = (action: () => void) => { close(); action(); };

  return (
    <View style={{ marginTop: space.lg }}>
      <Row between style={{ marginBottom: space.sm }}>
        <Row>
          <Txt variant="h3">Friends</Txt>
          {all.length > 0 ? <Txt variant="small" tone={active > 0 ? 'positive' : 'dim'}>{active} active</Txt> : null}
          {requests > 0 ? <Tag label={`${requests} ${requests === 1 ? 'request' : 'requests'}`} color={colors.accent} /> : null}
        </Row>
        <Pressable testID="friends-add" accessibilityRole="button" accessibilityLabel="Add friends" hitSlop={8} onPress={() => router.replace('/social')} style={styles.add}>
          <GlassFace lit />
          <Icon name="plus" color={colors.accent} size={16} strokeWidth={2.4} />
          <Txt variant="small" tone="accent" style={{ fontWeight: '800' }}>Add</Txt>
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
        <View testID="friends-strip" onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
          {width > 0 ? (
            <View style={[styles.grid, { columnGap: grid.gap }]}>
              {shown.map((f) => <FriendTile key={f.user.id} friend={f} size={TILE} onPress={() => setFriendId(f.user.id)} />)}
              {hidden > 0 ? <MoreTile size={TILE} open={open} hidden={hidden} total={all.length} onPress={toggle} /> : null}
            </View>
          ) : null}
        </View>
      )}

      <Sheet visible={friend !== null} title={friend?.user.displayName ?? ''} onClose={close}>
        {friend ? <FriendDetail friend={friend} myTables={props.myTables} go={go} /> : null}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  name: { marginTop: space.xs, maxWidth: 70, textAlign: 'center' },
  square: { backgroundColor: colors.surfaceRaised, borderWidth: 2, overflow: 'hidden' },
  dot: { position: 'absolute', right: -3, bottom: -3, width: 15, height: 15, borderRadius: 8, backgroundColor: colors.positive, borderWidth: 2.5, borderColor: colors.bg },
  count: { position: 'absolute', right: -5, bottom: -5, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32, paddingHorizontal: 12, borderRadius: radius.pill },
  // No fill and a faint edge: it is the least important thing in the row.
  more: { borderWidth: 1.5, borderColor: colors.border, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  emptyCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, padding: space.lg },
});
