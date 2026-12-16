import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import type { Friend, FriendTable, StoryPost } from '@poker/protocol';
import { GAME_LABEL } from '@poker/protocol';
import { openFriendTable } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { Person } from '@/components/Person';
import { StoryBackdrop } from '@/components/story/Backdrop';
import { HandTile } from '@/components/story/StoryTile';
import { ScaledFelt } from '@/components/table/ScaledFelt';
import { Bust, Txt } from '@/components/ui';
import { ago } from '@/lib/inbox';
import { useLiveTable } from '@/lib/liveTable';
import { friendTables, stakeLabel } from '@/lib/lobby';
import { lookOf } from '@/lib/look';
import { reactionFor } from '@/lib/reactions';
import { bigBlinds } from '@/lib/storyPlay';
import { colors, radius, space } from '@/theme';

/**
 * MOCKS ONLY. Other ways the Social feed could be laid out, switched by `feed` so they can be put side
 * by side (web: localStorage `feed` = b, c, d, e, f or g). Every tile is a real post or a real table.
 */
export type FeedLook = 'b' | 'c' | 'd' | 'e' | 'f' | 'g';

export function feedLook(): FeedLook | null {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('feed');
    if (saved === 'b' || saved === 'c' || saved === 'd' || saved === 'e' || saved === 'f' || saved === 'g') return saved;
  } catch { /* no storage: the feed as it is */ }
  return null;
}

type Cell = { key: string; post: StoryPost; live?: undefined } | { key: string; live: { friend: Friend; table: FriendTable }; post?: undefined };

/** Friends' live tables and their posts as one run of tiles: a live table leads, then one after every few posts. */
function cellsOf(posts: StoryPost[], friends: Friend[]): Cell[] {
  const live: Cell[] = [];
  const seen = new Set<string>();
  for (const friend of friends) {
    const table = friendTables(friend)[0];
    if (!table || !table.member || seen.has(table.tableId) || live.length >= 3) continue;
    seen.add(table.tableId);
    live.push({ key: `live-${table.tableId}`, live: { friend, table } });
  }
  const out: Cell[] = [];
  const shown = posts.slice(0, 18).filter((p) => p.item.body.kind === 'hand' || p.item.body.kind === 'text' || p.item.body.kind === 'recap' || p.item.body.kind === 'invite');
  if (live.length > 0) out.push(live.shift()!);
  shown.forEach((post, i) => {
    out.push({ key: post.item.id, post });
    if (i % 4 === 2 && live.length > 0) out.push(live.shift()!);
  });
  return out;
}

const open = (cell: Cell) => {
  if (cell.live) openFriendTable(cell.live.table);
  else router.push(`/story/${cell.post.user.id}?item=${cell.post.item.id}`);
};

function Kicker(props: { label: string; tone?: 'live' | 'accent' | 'gold' }) {
  const back = props.tone === 'live' ? colors.negative : props.tone === 'gold' ? colors.warning : colors.accent;
  return (
    <View style={[styles.kicker, { backgroundColor: back }]}>
      {props.tone === 'live' ? <View style={styles.liveDot} /> : null}
      <Txt variant="tiny" style={{ color: props.tone === 'live' ? colors.onNegative : colors.onAccent, fontWeight: '900', letterSpacing: 0.6 }}>{props.label}</Txt>
    </View>
  );
}

function LiveInside(props: { table: FriendTable; width: number; height: number }) {
  const view = useLiveTable(props.table.tableId, true);
  return <ScaledFelt view={view} width={props.width} height={props.height} />;
}

function Bubble(props: { children: ReactNode; width: number; tight?: boolean }) {
  return <View style={[styles.bubble, { maxWidth: props.width, padding: props.tight ? 6 : 10 }]}>{props.children}</View>;
}

/**
 * One tile: a hand playing on the real table, a friend's table live, or a line, a session or an
 * invitation on a sky with the poster standing in it. `bare` drops the words that do not fit a small tile.
 */
function Tile(props: { cell: Cell; width: number; height: number; play?: boolean; round?: number; bare?: boolean; plain?: boolean; ring?: boolean; onPress?: () => void; children?: ReactNode }) {
  const { cell, width, height, bare } = props;
  const round = props.round ?? radius.md;
  const user = cell.live ? cell.live.friend.user : cell.post.user;
  const body = cell.post?.item.body;
  const wide = width > height * 1.15;
  const unit = Math.max(0.62, Math.min(1.5, width / 170));
  const person = Math.round(Math.min(wide ? height * 0.86 : width * 0.56, height * 0.6));
  const textRoom = wide ? width - person * 0.8 - 16 : width - 16;
  let inside: ReactNode = null;
  let face: 'happy' | 'cool' | 'laugh' = 'happy';
  let sky = 'aurora';
  if (cell.live) {
    inside = <LiveInside table={cell.live.table} width={width} height={height} />;
  } else if (body?.kind === 'hand') {
    inside = <HandTile item={cell.post.item} width={width} height={height} play={!!props.play} />;
  } else if (body?.kind === 'text') {
    sky = body.style;
    face = 'laugh';
    inside = <Bubble width={textRoom} tight={bare}><Txt numberOfLines={bare ? 4 : 6} style={{ fontWeight: '900', fontSize: Math.round((body.text.length <= 40 ? 19 : 15) * unit), lineHeight: Math.round((body.text.length <= 40 ? 23 : 19) * unit) }}>{body.text}</Txt></Bubble>;
  } else if (body?.kind === 'recap') {
    sky = 'gold';
    face = 'cool';
    const net = body.result?.netBb ?? null;
    inside = (
      <Bubble width={textRoom} tight={bare}>
        <Txt variant="tiny" tone="dim" style={{ fontWeight: '800' }}>LAST {body.hours}H</Txt>
        <Txt style={{ fontWeight: '900', fontSize: Math.round(34 * unit), lineHeight: Math.round(38 * unit) }}>{net !== null ? `${net > 0 ? '▲' : net < 0 ? '▼' : ''}${bigBlinds(Math.abs(net)).replace(' BB', '')}` : body.hands}</Txt>
        <Txt variant="tiny" style={{ fontWeight: '800' }}>{net !== null ? `BB ${net >= 0 ? 'UP' : 'DOWN'} · ${body.hands} hands` : `HANDS · top pot ${bigBlinds(body.biggestPotBb)}`}</Txt>
      </Bubble>
    );
  } else if (body?.kind === 'invite') {
    sky = body.table ? 'deep' : 'dusk';
    const table = body.table;
    const openSeats = table ? Math.max(0, table.seats - table.seated) : 0;
    inside = (
      <Bubble width={textRoom} tight={bare}>
        <Txt variant="tiny" tone="accent" style={{ fontWeight: '900', letterSpacing: 0.6 }}>{table ? 'COME PLAY' : 'JOIN MY GROUP'}</Txt>
        <Txt numberOfLines={bare ? 2 : 1} style={{ fontWeight: '900', fontSize: Math.round(17 * unit), lineHeight: Math.round(21 * unit) }}>{table ? table.name : body.group?.name ?? 'Over'}</Txt>
        {table ? <Txt variant="tiny" tone="dim" numberOfLines={1}>{bare ? stakeLabel(table) : `${GAME_LABEL[table.game]} · ${stakeLabel(table)}`}</Txt> : null}
        {!table && body.group ? <Txt variant="tiny" tone="dim">{body.group.memberCount} members</Txt> : null}
        {table && !bare ? <View style={styles.seatPill}><Txt variant="tiny" style={{ color: colors.onAccent, fontWeight: '900' }}>{openSeats > 0 ? `${openSeats} ${openSeats === 1 ? 'seat' : 'seats'} open` : 'Watch'}</Txt></View> : null}
      </Bubble>
    );
  }
  const felt = !!cell.live || body?.kind === 'hand';
  const caption = cell.post?.item.caption;
  return (
    <Pressable testID={`tile-${cell.key}`} accessibilityRole="button" accessibilityLabel={`${user.displayName}`} onPress={props.onPress ?? (() => open(cell))}
      style={({ pressed }) => [{ width, height, borderRadius: round, overflow: 'hidden', backgroundColor: colors.surfaceRaised }, props.ring && { borderWidth: 3, borderColor: colors.accent }, pressed && { opacity: 0.85 }]}>
      {felt ? inside : (
        <>
          <StoryBackdrop look={sky} />
          <View pointerEvents="none" style={{ position: 'absolute', right: wide ? 4 : -4, bottom: -8 }}><Person look={lookOf(user)} size={person} expression={face} /></View>
          <View pointerEvents="none" style={{ flex: 1, padding: 8, justifyContent: wide ? 'center' : 'flex-start' }}>{inside}</View>
        </>
      )}
      {cell.live ? <View pointerEvents="none" style={styles.topLeft}><Kicker label="LIVE" tone="live" /></View> : null}
      {felt && caption && !bare ? <View pointerEvents="none" style={styles.caption}><Txt variant="small" numberOfLines={2} style={{ color: colors.onAccent, fontWeight: '900' }}>{caption}</Txt></View> : null}
      {props.plain ? null : (
        <View pointerEvents="none" style={styles.who}>
          {felt ? <Bust user={user} size={bare ? 22 : 26} /> : null}
          {bare && felt ? null : <Txt variant="tiny" numberOfLines={1} style={{ fontWeight: '900', flexShrink: 1 }}>{cell.live && !bare ? `${user.displayName} · ${cell.live.table.name}` : user.displayName}</Txt>}
        </View>
      )}
      {cell.post && !cell.post.item.seen ? <View pointerEvents="none" style={styles.fresh} /> : null}
      {props.children}
    </Pressable>
  );
}

const line = (cell: Cell) => (cell.live ? `is playing ${stakeLabel(cell.live.table)}` : `${cell.post.item.body.kind === 'hand' ? 'posted a hand' : cell.post.item.body.kind === 'invite' ? 'is inviting you' : cell.post.item.body.kind === 'recap' ? 'shared a session' : 'posted'} · ${ago(cell.post.item.postedAt)}`);

const QUICK = ['nh', 'fire', 'lol'] as const;
function Reactions(props: { upright?: boolean }) {
  return (
    <View style={{ flexDirection: props.upright ? 'column' : 'row', gap: 8 }}>
      {QUICK.map((code) => <View key={code} style={styles.reaction}><Txt style={{ fontSize: 18 }}>{reactionFor(code).glyph}</Txt></View>)}
      <View style={styles.reaction}><Icon name="chat" size={18} color={colors.text} /></View>
    </View>
  );
}

/** B. Wall: three across, edge to edge, no words. Everything moves at once. */
function Wall(props: { cells: Cell[]; full: number; pad: number }) {
  const gap = 2;
  const w = Math.floor((props.full - gap * 2) / 3);
  return (
    <View style={{ marginHorizontal: -props.pad, flexDirection: 'row', flexWrap: 'wrap', gap }}>
      {props.cells.map((cell, i) => <Tile key={cell.key} cell={cell} width={w} height={Math.round(w * 1.4)} round={0} bare play={i < 15} />)}
    </View>
  );
}

/** C. Mosaic: one big tile leads, then pairs of unequal width and rows of three. */
function Mosaic(props: { cells: Cell[]; width: number }) {
  const gap = 8;
  const W = props.width;
  const rows: ReactNode[] = [];
  let i = 0; let n = 0;
  const cells = props.cells;
  if (cells[0]) { rows.push(<Tile key="hero" cell={cells[0]} width={W} height={Math.round(W * 0.98)} round={22} play />); i = 1; }
  while (i < cells.length) {
    const kind = n % 3;
    if (kind === 2 && cells.length - i >= 3) {
      const w = Math.floor((W - gap * 2) / 3);
      rows.push(<View key={`r${n}`} style={{ flexDirection: 'row', gap }}>{cells.slice(i, i + 3).map((cell) => <Tile key={cell.key} cell={cell} width={w} height={Math.round(w * 1.35)} round={14} bare play />)}</View>);
      i += 3;
    } else {
      const big = Math.floor((W - gap) * 0.6); const small = W - gap - big;
      const pair = cells.slice(i, i + 2);
      rows.push(
        <View key={`r${n}`} style={{ flexDirection: 'row', gap }}>
          {pair.map((cell, j) => <Tile key={cell.key} cell={cell} width={pair.length === 1 ? W : (kind === 0 ? j === 0 : j === 1) ? big : small} height={224} round={18} bare={pair.length > 1 && !(kind === 0 ? j === 0 : j === 1)} play />)}
        </View>,
      );
      i += 2;
    }
    n += 1;
  }
  return <View style={{ gap }}>{rows}</View>;
}

/** D. Staggered: two columns of rounded tiles of different heights, each with its line underneath. */
function Staggered(props: { cells: Cell[]; width: number }) {
  const gap = 10;
  const w = Math.floor((props.width - gap) / 2);
  const cols: { height: number; items: ReactNode[] }[] = [{ height: 0, items: [] }, { height: 0, items: [] }];
  props.cells.forEach((cell, i) => {
    const kind = cell.live ? 'live' : cell.post.item.body.kind;
    const h = Math.round(w * (kind === 'hand' ? 1.45 : kind === 'live' ? 1.3 : kind === 'invite' ? 1.05 : kind === 'recap' ? 0.86 : 1));
    const col = cols[0]!.height <= cols[1]!.height ? cols[0]! : cols[1]!;
    const user = cell.live ? cell.live.friend.user : cell.post.user;
    col.items.push(
      <View key={cell.key}>
        <Tile cell={cell} width={w} height={h} round={20} plain play={i < 8} />
        <View style={styles.under}>
          <Bust user={user} size={24} />
          <View style={{ flexShrink: 1 }}>
            <Txt variant="small" numberOfLines={1} style={{ fontWeight: '800' }}>{user.displayName}</Txt>
            <Txt variant="tiny" tone="dim" numberOfLines={1}>{line(cell)}</Txt>
          </View>
        </View>
      </View>,
    );
    col.height += h + 44 + gap;
  });
  return <View style={{ flexDirection: 'row', gap }}>{cols.map((col, i) => <View key={i} style={{ width: w, gap }}>{col.items}</View>)}</View>;
}

/** E. Spotlight: one post plays large; the rest sit under it four across and swap in when tapped. */
function Spotlight(props: { cells: Cell[]; width: number }) {
  const [at, setAt] = useState(0);
  const gap = 6;
  const W = props.width;
  const cell = props.cells[Math.min(at, props.cells.length - 1)];
  if (!cell) return null;
  const user = cell.live ? cell.live.friend.user : cell.post.user;
  const w = Math.floor((W - gap * 3) / 4);
  return (
    <View>
      <Tile key={cell.key} cell={cell} width={W} height={Math.round(Math.min(W * 1.08, 400))} round={24} ring plain play />
      <View style={[styles.under, { marginTop: space.sm, marginBottom: space.md, justifyContent: 'space-between' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
          <Bust user={user} size={36} />
          <View style={{ flexShrink: 1 }}>
            <Txt numberOfLines={1} style={{ fontWeight: '900' }}>{user.displayName}</Txt>
            <Txt variant="tiny" tone="dim" numberOfLines={1}>{line(cell)}</Txt>
          </View>
        </View>
        <Reactions />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap }}>
        {props.cells.map((c, i) => <Tile key={c.key} cell={c} width={w} height={Math.round(w * 1.34)} round={12} bare ring={i === at} play={false} onPress={() => setAt(i)} />)}
      </View>
    </View>
  );
}

/** F. Shelves: a row for each kind of thing, each scrolling sideways. */
function Shelves(props: { cells: Cell[]; pad: number }) {
  const live = props.cells.filter((c) => c.live);
  const of = (...kinds: string[]) => props.cells.filter((c) => c.post && kinds.includes(c.post.item.body.kind));
  const shelf = (title: string, cells: Cell[], width: number, height: number, round: number, play: number) => (cells.length === 0 ? null : (
    <View key={title} style={{ marginBottom: space.lg }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginBottom: space.sm }}>
        <Txt variant="h3">{title}</Txt>
        <Txt variant="small" tone="dim" style={{ fontWeight: '700' }}>{cells.length}</Txt>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -props.pad }} contentContainerStyle={{ gap: 10, paddingHorizontal: props.pad }}>
        {cells.map((cell, i) => <Tile key={cell.key} cell={cell} width={width} height={height} round={round} play={i < play} />)}
      </ScrollView>
    </View>
  ));
  return (
    <View>
      {shelf('Live now', live, 236, 300, 22, 0)}
      {shelf('Hands', of('hand'), 164, 232, 18, 3)}
      {shelf('Come play', of('invite'), 250, 150, 18, 0)}
      {shelf('Friends are saying', of('text', 'recap'), 172, 190, 18, 0)}
    </View>
  );
}

/** G. One at a time: each post fills the screen, with the reactions down its side. */
function OneAtATime(props: { cells: Cell[]; width: number }) {
  const screen = useWindowDimensions();
  const h = Math.max(380, Math.round(screen.height - 372));
  return (
    <View style={{ gap: 12 }}>
      {props.cells.map((cell, i) => {
        const user = cell.live ? cell.live.friend.user : cell.post.user;
        return (
          <Tile key={cell.key} cell={cell} width={props.width} height={h} round={26} plain play={i < 2}>
            <View pointerEvents="none" style={styles.side}><Reactions upright /></View>
            <View pointerEvents="none" style={styles.nameBar}>
              <Bust user={user} size={34} />
              <View style={{ flexShrink: 1 }}>
                <Txt numberOfLines={1} style={{ fontWeight: '900' }}>{user.displayName}</Txt>
                <Txt variant="tiny" tone="dim" numberOfLines={1}>{line(cell)}</Txt>
              </View>
            </View>
          </Tile>
        );
      })}
    </View>
  );
}

export function FeedVariant(props: { look: FeedLook; posts: StoryPost[]; friends: Friend[]; width: number; pad: number }) {
  const cells = cellsOf(props.posts, props.friends);
  const inner = Math.max(0, props.width - props.pad * 2);
  if (inner <= 0) return null;
  if (props.look === 'b') return <Wall cells={cells} full={props.width} pad={props.pad} />;
  if (props.look === 'c') return <Mosaic cells={cells} width={inner} />;
  if (props.look === 'd') return <Staggered cells={cells} width={inner} />;
  if (props.look === 'e') return <Spotlight cells={cells} width={inner} />;
  if (props.look === 'f') return <Shelves cells={cells} pad={props.pad} />;
  return <OneAtATime cells={cells} width={inner} />;
}

const styles = StyleSheet.create({
  kicker: { flexDirection: 'row', alignItems: 'center', gap: 4, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 2 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.onNegative },
  bubble: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderRadius: 14 },
  seatPill: { alignSelf: 'flex-start', marginTop: 6, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 3 },
  topLeft: { position: 'absolute', top: 6, left: 6 },
  caption: { position: 'absolute', top: 6, left: 6, right: 6, backgroundColor: colors.accent, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  who: { position: 'absolute', left: 5, bottom: 5, maxWidth: '72%', flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surface, borderRadius: radius.pill, paddingLeft: 3, paddingRight: 8, paddingVertical: 2 },
  fresh: { position: 'absolute', top: 7, right: 7, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.surface },
  under: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  reaction: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border },
  side: { position: 'absolute', right: 10, bottom: 70 },
  nameBar: { position: 'absolute', left: 10, right: 64, bottom: 10, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: radius.pill, paddingLeft: 5, paddingRight: 14, paddingVertical: 5 },
});
