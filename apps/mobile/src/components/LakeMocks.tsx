import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle, Defs, Ellipse, G, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { BearPeek } from '@/components/Bear';
import { Bust, Button, Row, Txt } from '@/components/ui';
import { friendGames } from '@/lib/feedWall';
import { friendsByTable, seatsLabel, stakeLabel } from '@/lib/lobby';
import { colors, radius, space, themeName } from '@/theme';

/**
 * MOCKS ONLY, not for merging. Home as a place: a frozen lake with the games standing on it.
 * On the web build, localStorage lake = a, b or c picks one.
 *   a  lake on top, list below: the lake shows my games and my friends' games; open tables stay a list
 *   b  the trail: one page to scroll, drawn as a route across the ice with a camp for each level of blinds
 *   c  the whole lake: the lake is the lobby, a card for the chosen table along the bottom
 */
export function lakeLook(): 'a' | 'b' | 'c' | null {
  try {
    const saved = (globalThis as { localStorage?: { getItem(key: string): string | null } }).localStorage?.getItem('lake');
    if (saved === 'a' || saved === 'b' || saved === 'c') return saved;
  } catch { /* no storage */ }
  return null;
}

const NIGHT = themeName === 'dark';
const ICE = NIGHT
  ? { shore: '#141E44', edge: '#2A4696', mid: '#1C3180', core: '#111F5E', ring: '#9CC8FF', ringOpacity: 0.26, lip: '#3A55A8', pine: '#0C1434', pineLit: '#16214E', snow: '#C9D8FF', label: 'rgba(10,20,58,0.9)' }
  : { shore: '#F6FBFE', edge: '#C3E6F8', mid: '#74C0EC', core: '#2E7FD2', ring: '#FFFFFF', ringOpacity: 0.6, lip: '#FFFFFF', pine: '#2D638D', pineLit: '#4486B4', snow: '#FFFFFF', label: 'rgba(255,255,255,0.94)' };

/** A game standing on the lake. */
interface Spot {
  id: string; name: string; game: string; smallBlind: number; bigBlind: number; seats: number; seated: number;
  friends: Friend[]; mine: boolean; go: string;
}

/** My tables, then my friends' games, then the fullest open tables, up to `max`; placed smallest blinds first. */
function spots(tables: TableSummary[], mine: TableSummary[], friends: Friend[], max: number): Spot[] {
  const at = friendsByTable(friends);
  const out: Spot[] = [];
  const have = new Set<string>();
  const add = (spot: Spot) => { if (!have.has(spot.id) && out.length < max) { have.add(spot.id); out.push(spot); } };
  const fromSummary = (t: TableSummary, isMine: boolean): Spot => ({
    id: t.id, name: t.config.name, game: t.config.game, smallBlind: t.config.smallBlind, bigBlind: t.config.bigBlind,
    seats: t.config.seats, seated: t.seated, friends: at.get(t.id) ?? [], mine: isMine, go: `/table/${t.id}`,
  });
  for (const t of mine) add(fromSummary(t, true));
  for (const game of friendGames(friends, mine.map((t) => t.id))) {
    const t = game.table;
    add({ id: t.tableId, name: t.name, game: t.game, smallBlind: t.smallBlind, bigBlind: t.bigBlind, seats: t.seats, seated: t.seated, friends: game.friends, mine: false, go: t.member ? `/table/${t.tableId}` : `/group/${t.groupId}` });
  }
  for (const t of [...tables].filter((x) => x.status === 'open' && x.seated < x.config.seats).sort((x, y) => y.seated - x.seated)) add(fromSummary(t, false));
  return out.sort((x, y) => x.bigBlind - y.bigBlind || x.name.localeCompare(y.name));
}

const actionFor = (spot: Spot): string => (spot.mine ? 'Back to table' : spot.seated >= spot.seats ? 'Watch' : 'Join');

/** The outline of the lake: a rounded shape with an uneven shore, `k` of full size. */
function shorePath(width: number, height: number, k: number, seed: number): string {
  const cx = width / 2, cy = height / 2, rx = width * 0.47 * k, ry = height * 0.455 * k, n = 30;
  const points: [number, number][] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (2 * Math.PI * i) / n, c = Math.cos(a), s = Math.sin(a);
    const wobble = 1 + 0.045 * Math.sin(3 * a + seed) + 0.03 * Math.sin(5 * a + seed * 2.3) + 0.02 * Math.sin(9 * a + seed * 0.7);
    points.push([cx + rx * wobble * Math.sign(c) * Math.abs(c) ** 0.62, cy + ry * wobble * Math.sign(s) * Math.abs(s) ** 0.62]);
  }
  const mid = (p: [number, number], q: [number, number]) => `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`;
  let d = `M ${mid(points[n - 1]!, points[0]!)}`;
  for (let i = 0; i < n; i += 1) d += ` Q ${points[i]![0].toFixed(1)} ${points[i]![1].toFixed(1)} ${mid(points[i]!, points[(i + 1) % n]!)}`;
  return `${d} Z`;
}

function Pine(props: { x: number; y: number; size: number }) {
  const { x, y, size: s } = props;
  const tier = (top: number, half: number, bottom: number) => `${x},${y - top * s} ${x - half * s},${y - bottom * s} ${x + half * s},${y - bottom * s}`;
  return (
    <G>
      <Rect x={x - 0.06 * s} y={y - 0.16 * s} width={0.12 * s} height={0.18 * s} fill={ICE.pine} />
      <Polygon points={tier(0.62, 0.36, 0.12)} fill={ICE.pine} />
      <Polygon points={tier(0.84, 0.28, 0.4)} fill={ICE.pineLit} />
      <Polygon points={tier(1, 0.19, 0.64)} fill={ICE.pineLit} />
      {/* Snow lying on each tier. */}
      <Polygon points={`${x},${y - s} ${x - 0.1 * s},${y - 0.8 * s} ${x + 0.02 * s},${y - 0.84 * s} ${x + 0.1 * s},${y - 0.78 * s}`} fill={ICE.snow} opacity={0.95} />
      <Polygon points={`${x},${y - 0.84 * s} ${x - 0.17 * s},${y - 0.55 * s} ${x - 0.02 * s},${y - 0.62 * s} ${x + 0.12 * s},${y - 0.56 * s}`} fill={ICE.snow} opacity={0.8} />
      <Polygon points={`${x - 0.04 * s},${y - 0.6 * s} ${x - 0.26 * s},${y - 0.27 * s} ${x - 0.06 * s},${y - 0.36 * s} ${x + 0.1 * s},${y - 0.3 * s}`} fill={ICE.snow} opacity={0.7} />
    </G>
  );
}

/** The lake itself: snow shore, ice that deepens to the middle, depth rings, cracks, pines in the corners. */
function LakeArt(props: { width: number; height: number; id: string }) {
  const { width: w, height: h, id } = props;
  const rings = useMemo(() => [0.8, 0.6, 0.41, 0.23].map((k, i) => shorePath(w, h, k, 1.7 + i)), [w, h]);
  const shore = useMemo(() => shorePath(w, h, 1, 0.6), [w, h]);
  const pine = Math.max(30, Math.min(54, h * 0.13));
  return (
    <Svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={StyleSheet.absoluteFill}>
      <Defs>
        <RadialGradient id={`lake${id}`} cx="0.5" cy="0.46" rx="0.56" ry="0.56">
          <Stop offset="0" stopColor={ICE.core} stopOpacity={1} />
          <Stop offset="0.55" stopColor={ICE.mid} stopOpacity={1} />
          <Stop offset="1" stopColor={ICE.edge} stopOpacity={1} />
        </RadialGradient>
        <RadialGradient id={`sun${id}`} cx="0.86" cy="0.08" rx="0.5" ry="0.4">
          <Stop offset="0" stopColor={NIGHT ? '#7BE0C8' : '#FFFFFF'} stopOpacity={NIGHT ? 0.35 : 0.75} />
          <Stop offset="1" stopColor={NIGHT ? '#8A6BFF' : '#FFFFFF'} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect x={0} y={0} width={w} height={h} fill={ICE.shore} />
      {/* The snow lip where the shore meets the ice, then the ice. */}
      <Path d={shore} fill={ICE.lip} stroke={ICE.lip} strokeWidth={10} strokeLinejoin="round" opacity={NIGHT ? 0.5 : 1} />
      <Path d={shore} fill={`url(#lake${id})`} stroke={NIGHT ? '#4C6BC4' : '#7FC4EA'} strokeWidth={1.2} />
      {rings.map((d, i) => <Path key={i} d={d} fill="none" stroke={ICE.ring} strokeWidth={1.3} opacity={ICE.ringOpacity * (1 - i * 0.12)} />)}
      {/* Cracks in the ice. */}
      <Path d={`M ${w * 0.18} ${h * 0.62} L ${w * 0.3} ${h * 0.58} L ${w * 0.36} ${h * 0.66} M ${w * 0.3} ${h * 0.58} L ${w * 0.33} ${h * 0.5}`} stroke={ICE.ring} strokeWidth={1} fill="none" opacity={0.5} />
      <Path d={`M ${w * 0.62} ${h * 0.3} L ${w * 0.74} ${h * 0.34} L ${w * 0.8} ${h * 0.28} M ${w * 0.74} ${h * 0.34} L ${w * 0.76} ${h * 0.43}`} stroke={ICE.ring} strokeWidth={1} fill="none" opacity={0.5} />
      <Path d={`M ${w * 0.44} ${h * 0.84} L ${w * 0.55} ${h * 0.8} L ${w * 0.64} ${h * 0.86}`} stroke={ICE.ring} strokeWidth={1} fill="none" opacity={0.45} />
      <Rect x={0} y={0} width={w} height={h} fill={`url(#sun${id})`} />
      {/* Drifts and pines on the shore, in the corners the lake leaves free. */}
      <Ellipse cx={w * 0.08} cy={h * 0.985} rx={w * 0.2} ry={h * 0.05} fill={ICE.snow} opacity={NIGHT ? 0.18 : 1} />
      <Ellipse cx={w * 0.93} cy={h * 0.99} rx={w * 0.22} ry={h * 0.055} fill={ICE.snow} opacity={NIGHT ? 0.18 : 1} />
      <Pine x={w * 0.07} y={h * 0.13} size={pine} />
      <Pine x={w * 0.15} y={h * 0.075} size={pine * 0.74} />
      <Pine x={w * 0.035} y={h * 0.96} size={pine * 0.9} />
      <Pine x={w * 0.95} y={h * 0.955} size={pine} />
      <Pine x={w * 0.87} y={h * 0.99} size={pine * 0.7} />
    </Svg>
  );
}

/** A table seen from above: a rail of ice, the felt, and a chair per seat, filled when someone is in it. */
function TableArt(props: { spot: Spot; width: number; picked?: boolean }) {
  const { spot } = props;
  const w = props.width, h = w * 0.66;
  return (
    <Svg width={w} height={h} viewBox="0 0 80 53">
      <Ellipse cx={40} cy={31} rx={35} ry={17} fill="#08224F" opacity={0.25} />
      {props.picked ? <Ellipse cx={40} cy={26} rx={38.5} ry={24.5} fill="none" stroke={colors.table.plateActive} strokeWidth={2.4} /> : null}
      {Array.from({ length: spot.seats }, (_, i) => {
        const a = (2 * Math.PI * i) / spot.seats - Math.PI / 2;
        const taken = i < spot.seated;
        return <Circle key={i} cx={40 + 35 * Math.cos(a)} cy={26 + 21 * Math.sin(a)} r={4.1} fill={taken ? colors.accent : colors.surface} stroke={taken ? colors.surface : colors.border} strokeWidth={1.2} />;
      })}
      <Ellipse cx={40} cy={26} rx={29} ry={15.5} fill={colors.table.frost} stroke={colors.table.rail} strokeWidth={1.2} />
      <Ellipse cx={40} cy={26} rx={24} ry={11.5} fill={colors.table.felt} />
      <Ellipse cx={40} cy={25} rx={15} ry={6.5} fill={colors.table.feltCore} opacity={0.75} />
      {spot.mine ? <Circle cx={40} cy={26} r={4.2} fill={colors.table.chip} stroke={colors.card.face} strokeWidth={1.1} /> : null}
    </Svg>
  );
}

function Faces(props: { friends: Friend[]; size: number }) {
  const shown = props.friends.slice(0, 3);
  if (shown.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
      {shown.map((f, i) => <View key={f.user.id} style={{ marginLeft: i === 0 ? 0 : -props.size * 0.3 }}><Bust user={f.user} size={props.size} /></View>)}
      {props.friends.length > shown.length ? <Txt style={{ fontSize: 10, fontWeight: '800', marginLeft: 2 }}>+{props.friends.length - shown.length}</Txt> : null}
    </View>
  );
}

const MARKER = 112;
/** One game on the lake: friends standing at it, the table, its name and blinds. */
function Marker(props: { spot: Spot; x: number; y: number; picked: boolean; onPress: () => void }) {
  const { spot } = props;
  return (
    <Pressable testID={`lake-table-${spot.id}`} accessibilityRole="button"
      accessibilityLabel={`${spot.name}, ${stakeLabel(spot)}, ${spot.seated} of ${spot.seats} seated`}
      onPress={props.onPress}
      style={{ position: 'absolute', left: props.x - MARKER / 2, top: props.y - 46, width: MARKER, alignItems: 'center', transform: [{ scale: props.picked ? 1.08 : 1 }] }}>
      <View style={{ height: 22, justifyContent: 'flex-end', marginBottom: -9, zIndex: 2 }}><Faces friends={spot.friends} size={24} /></View>
      <TableArt spot={spot} width={78} picked={props.picked} />
      <View style={{ marginTop: -3, backgroundColor: ICE.label, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 2, alignItems: 'center', maxWidth: MARKER, borderWidth: spot.mine ? 1.5 : 0, borderColor: colors.table.plateActive }}>
        <Txt numberOfLines={1} style={{ fontSize: 11, fontWeight: '800', lineHeight: 14 }}>{spot.mine ? 'Your seat' : spot.name}</Txt>
        <Txt numberOfLines={1} style={{ fontSize: 10, fontWeight: '700', lineHeight: 12, color: colors.accent }}>{stakeLabel(spot)}</Txt>
      </View>
    </Pressable>
  );
}

/** Where the i-th of n games stands: small blinds near the bottom shore, bigger games further out, left and right in turn. */
function place(n: number, i: number, width: number, height: number, top: number, bottom: number): { x: number; y: number } {
  const lean = [0.3, 0.71, 0.36, 0.69, 0.27, 0.66, 0.34, 0.72];
  const y = n === 1 ? (top + bottom) / 2 : bottom - ((bottom - top) * i) / (n - 1);
  return { x: width * (lean[i % lean.length] ?? 0.5), y: height * y };
}

/** The chosen game: what it is, who is there, and the one thing to do. */
function LakeCard(props: { spot: Spot }) {
  const { spot } = props;
  const open = spot.seats - spot.seated;
  return (
    <View testID="lake-card" style={styles.card}>
      <TableArt spot={spot} width={56} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt numberOfLines={2} style={{ fontSize: 15, lineHeight: 18, fontWeight: '800' }}>{spot.name}</Txt>
        <Txt numberOfLines={1} style={{ fontWeight: '800', color: colors.accent, fontSize: 13 }}>{stakeLabel(spot)} <Txt tone="dim" style={{ fontSize: 12, fontWeight: '400' }}>· {spot.game}</Txt></Txt>
        <Row gap={6} style={{ marginTop: 3, alignItems: 'center' }}>
          <View style={{ backgroundColor: colors.surfaceRaised, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
            <Txt style={{ fontSize: 11, fontWeight: '700' }}>{open > 0 ? `${open} ${open === 1 ? 'seat' : 'seats'} open` : 'Full'}</Txt>
          </View>
          <Faces friends={spot.friends} size={22} />
        </Row>
      </View>
      <Button small testID="lake-go" label={actionFor(spot)} onPress={() => router.push(spot.go as never)} />
    </View>
  );
}

/** Friends who are online and not at a table: standing on the shore. */
function OnShore(props: { friends: Friend[]; max: number }) {
  const idle = props.friends.filter((f) => f.state === 'friends' && f.online && f.tables.length === 0).slice(0, props.max);
  if (idle.length === 0) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
      {idle.map((f) => <Bust key={f.user.id} user={f.user} size={30} />)}
    </View>
  );
}

function useSize(): [{ width: number; height: number }, (e: { nativeEvent: { layout: { width: number; height: number } } }) => void] {
  const [size, setSize] = useState({ width: 0, height: 0 });
  return [size, (e) => setSize({ width: Math.round(e.nativeEvent.layout.width), height: Math.round(e.nativeEvent.layout.height) })];
}

interface LakeProps { tables: TableSummary[]; mine: TableSummary[]; friends: Friend[] }

/** A: the lake at the top of Home with my games and my friends' games on it. The list of open tables follows it. */
export function LakeTop(props: LakeProps) {
  const [size, onLayout] = useSize();
  const list = useMemo(() => spots([], props.mine, props.friends, 5), [props.mine, props.friends]);
  const filled = useMemo(() => (list.length >= 3 ? list : spots(props.tables, props.mine, props.friends, 4)), [list, props.tables, props.mine, props.friends]);
  const [pickedId, setPicked] = useState<string | null>(null);
  const picked = filled.find((s) => s.id === pickedId) ?? filled.find((s) => s.mine) ?? filled[0] ?? null;
  return (
    <View testID="lake-top" style={{ marginTop: space.md }}>
      <View onLayout={onLayout} style={styles.panel}>
        {size.width > 0 ? <LakeArt width={size.width} height={size.height} id="a" /> : null}
        <View style={{ position: 'absolute', right: 6, top: -4 }}><BearPeek width={92} /></View>
        {size.width > 0 ? filled.map((s, i) => {
          const at = place(filled.length, i, size.width, size.height, 0.23, 0.7);
          return <Marker key={s.id} spot={s} x={at.x} y={at.y} picked={picked?.id === s.id} onPress={() => setPicked(s.id)} />;
        }) : null}
        <View style={{ position: 'absolute', right: 46, bottom: 22 }}><OnShore friends={props.friends} max={3} /></View>
      </View>
      {picked ? <View style={{ marginTop: -22, marginHorizontal: 10 }}><LakeCard spot={picked} /></View> : null}
    </View>
  );
}

/** C: the lake is the lobby. Every game that fits stands on it; the chosen one has its card along the bottom. */
export function LakeWhole(props: LakeProps) {
  const [size, onLayout] = useSize();
  const list = useMemo(() => spots(props.tables, props.mine, props.friends, 8), [props.tables, props.mine, props.friends]);
  const [pickedId, setPicked] = useState<string | null>(null);
  const picked = list.find((s) => s.id === pickedId) ?? list.find((s) => s.mine) ?? list[0] ?? null;
  return (
    <View testID="lake-whole" onLayout={onLayout} style={{ flex: 1, overflow: 'hidden' }}>
      {size.width > 0 ? <LakeArt width={size.width} height={size.height} id="c" /> : null}
      <View style={{ position: 'absolute', right: 10, top: 0 }}><BearPeek width={96} /></View>
      <View style={{ position: 'absolute', left: 0, right: 0, top: 10, alignItems: 'center' }}>
        <View style={{ backgroundColor: ICE.label, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 4 }}>
          <Txt style={{ fontSize: 12, fontWeight: '800' }}>Open tables</Txt>
        </View>
      </View>
      <View style={{ position: 'absolute', left: 12, top: 8 }}><Button small kind="secondary" icon="cards" label="List" onPress={() => undefined} /></View>
      {size.width > 0 ? list.map((s, i) => {
        const at = place(list.length, i, size.width, size.height, 0.16, 0.66);
        return <Marker key={s.id} spot={s} x={at.x} y={at.y} picked={picked?.id === s.id} onPress={() => setPicked(s.id)} />;
      }) : null}
      <View style={{ position: 'absolute', left: 12, right: 12, bottom: 10 }}>
        {picked ? <LakeCard spot={picked} /> : null}
        <View style={{ marginTop: 6, backgroundColor: ICE.label, borderRadius: radius.lg, paddingHorizontal: 10, paddingTop: 2, minHeight: 40, justifyContent: 'center' }}>
          <OnShore friends={props.friends} max={7} />
        </View>
      </View>
    </View>
  );
}

const STOP = 104, FLAG = 46;
/** B: one page to scroll, drawn as a route over the ice. A flag for each level of blinds, its tables along the trail. */
export function LakeTrail(props: LakeProps) {
  const [size, onLayout] = useSize();
  const list = useMemo(() => spots(props.tables, props.mine, props.friends, 40), [props.tables, props.mine, props.friends]);
  const rows = useMemo(() => {
    const out: ({ kind: 'flag'; label: string; count: number; y: number } | { kind: 'stop'; spot: Spot; y: number; left: boolean })[] = [];
    let y = 8, n = 0, last = '';
    for (const spot of list) {
      const label = stakeLabel(spot);
      if (label !== last) { out.push({ kind: 'flag', label, count: list.filter((s) => stakeLabel(s) === label).length, y }); y += FLAG; last = label; }
      out.push({ kind: 'stop', spot, y, left: n % 2 === 0 }); y += STOP; n += 1;
    }
    return { out, height: y + 8 };
  }, [list]);
  const w = size.width;
  const centre = (row: (typeof rows.out)[number]): [number, number] => (row.kind === 'flag' ? [w / 2, row.y + FLAG / 2] : [w * (row.left ? 0.17 : 0.83), row.y + STOP / 2 - 6]);
  const trail = useMemo(() => {
    if (w === 0 || rows.out.length === 0) return '';
    let d = '';
    rows.out.forEach((row, i) => {
      const [x, y] = centre(row);
      if (i === 0) { d = `M ${x} ${y}`; return; }
      const [px, py] = centre(rows.out[i - 1]!);
      d += ` C ${px} ${(py + y) / 2} ${x} ${(py + y) / 2} ${x} ${y}`;
    });
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, w]);
  return (
    <View testID="lake-trail" onLayout={onLayout} style={{ height: rows.height, marginTop: space.md }}>
      {w > 0 ? (
        <Svg width={w} height={rows.height} style={StyleSheet.absoluteFill}>
          <Path d={trail} stroke={ICE.snow} strokeWidth={16} strokeLinecap="round" fill="none" opacity={NIGHT ? 0.16 : 0.95} />
          <Path d={trail} stroke={NIGHT ? '#9CC8FF' : '#7FC4EA'} strokeWidth={2} strokeDasharray="2 9" strokeLinecap="round" fill="none" />
        </Svg>
      ) : null}
      {w > 0 ? rows.out.map((row) => (row.kind === 'flag' ? (
        <View key={`flag-${row.label}`} style={{ position: 'absolute', left: 0, right: 0, top: row.y, height: FLAG, alignItems: 'center', justifyContent: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 5 }}>
            <Txt style={{ color: colors.onAccent, fontWeight: '800', fontSize: 13 }}>{row.label}</Txt>
            <Txt style={{ color: colors.onAccent, fontSize: 11, opacity: 0.85 }}>{row.count} {row.count === 1 ? 'table' : 'tables'}</Txt>
          </View>
        </View>
      ) : (
        <Pressable key={row.spot.id} testID={`trail-stop-${row.spot.id}`} accessibilityRole="button" onPress={() => router.push(row.spot.go as never)}
          style={{ position: 'absolute', left: 0, right: 0, top: row.y, height: STOP - 8, flexDirection: row.left ? 'row' : 'row-reverse', alignItems: 'center', gap: 8 }}>
          <View style={{ width: w * 0.34, alignItems: 'center' }}>
            <View style={{ height: 20, justifyContent: 'flex-end', marginBottom: -8, zIndex: 2 }}><Faces friends={row.spot.friends} size={24} /></View>
            <TableArt spot={row.spot} width={96} picked={row.spot.mine} />
          </View>
          <View style={[styles.stop, { flex: 1 }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt numberOfLines={2} style={{ fontWeight: '800', lineHeight: 18 }}>{row.spot.name}</Txt>
              <Txt numberOfLines={1} tone="dim" style={{ fontSize: 12 }}>{row.spot.game} · {seatsLabel(row.spot.seats)} · {row.spot.seats - row.spot.seated} open</Txt>
            </View>
            <Button small label={actionFor(row.spot)} onPress={() => router.push(row.spot.go as never)} />
          </View>
        </Pressable>
      ))) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { height: 344, borderRadius: 26, overflow: 'hidden', borderWidth: 1.5, borderColor: colors.surface },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
    paddingHorizontal: 10, paddingVertical: 10, boxShadow: '0 6px 18px rgba(8,34,79,0.18)',
  },
  stop: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 8 },
});
