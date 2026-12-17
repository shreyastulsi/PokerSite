import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { type Friend, type GroupSummary, type Me, type TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { FilterChoices, type LobbyControls } from '@/components/TableBrowser';
import { Button, Row, Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { activeFilterCount, filterTables, friendsByTable } from '@/lib/lobby';
import { destinationInfo, neighbor, destinations, destinationOf, placeTables, startingHome, sceneSlots, lakeSpots, type Places, type Destination } from '@/lib/lake';
import { getItem, setItem } from '@/lib/storage';
import { useStore } from '@/lib/store';
import { colors, themeName } from '@/theme';
import { Snow } from '@/components/Weather';
import { useWeather } from '@/lib/weather';
import { projectDock, MapViewport, Terrain, Travel, useTravel } from './Camera';
import { IllustratedTable } from '@/components/IllustratedTable';
import { finishFor } from '@/lib/tableIllustration';
import { LakeWorld } from './world/LakeWorld';
import { StakeControl, StakesMenu, Chevron } from './Stakes';
import { Paths } from './Resort';
import { glass, LakeGame, SeatLink } from './LakeGame';

const PAGE = 4;
// Fixed centers within the space between the masthead and the dock.
// Leave the right shoreline beside the cabin free for club access.
const anchors = [[.34,.878],[.727,.835],[.3,.634],[.702,.59],[.26,.39],[.314,.15],[.726,.125]];
const wrap = (n: number, length: number) => (n + length) % length;

function useLocations(user: string, inventory: TableSummary[] | null, main?: string) {
  const key = 'lakeSlots.' + user;
  const [saved, save] = useState<Places | null>(null);
  useEffect(() => {
    void getItem(key).then((value) => {
      const result = JSON.parse(value || '{}');
      save(result && typeof result === 'object' ? result : {});
    }).catch(() => save({}));
  }, [key]);
  const places = useMemo(() => placeTables(inventory ?? [], main ?? '', saved ?? {}), [inventory, main, saved]);
  useEffect(() => {
    if (!saved || !main || !inventory || JSON.stringify(saved) === JSON.stringify(places)) return;
    let current = true;
    void setItem(key, JSON.stringify(places)).catch(() => {}).then(() => { if (current) save(places); });
    return () => { current = false; };
  }, [saved, places, main, inventory, key]);
  return places;
}

function LakeMap({ homes, mine, pick, clubs, area }: {
  homes: Destination[]; mine: string[]; pick: (d: Destination) => void; clubs: () => void;
  area: { y: number; width: number; height: number };
}) {
  const cabins = homes.filter((h) => h.club);
  const inset = useSafeAreaInsets();
  const {width, height} = area;
  const size = Math.max(0, Math.min(width * .36, (height * .23 - 26) / .66));
  return <MapViewport>
    <Terrain detail={0} animate={false} />
    <View testID="lake-map" style={{ alignSelf: 'center', width, height, marginTop: area.y + inset.top }}>
      {homes.filter(h => !h.club).map(h => {
        const [x, y] = anchors[h.rank] ?? anchors[0];
        const seated = h.tables.find(t => mine.includes(t.id));
        const game = seated ?? h.tables[0];
        const c = game.config;
        const summit = finishFor(c.bigBlind) === 'summit';
        const count = h.tables.length;
        const more = count > 1 ? ' ×' + count : '';
        const markerWidth = width * .38;
        return (
          <Pressable key={h.id} testID={'cove-' + h.id} accessibilityRole="button" onPress={() => pick(h)}
            accessibilityLabel={h.title + ', ' + count + (count === 1 ? ' game' : ' games') + (seated ? ', your seat' : '')}
            style={[styles.marker, { width: markerWidth, left: x*width-markerWidth/2, top: y*height-size*.33-13 }]}>
            {size > 0 && <IllustratedTable id={game.id} seats={c.seats} occupied={game.seated} bigBlind={c.bigBlind} width={size} />}
            <View style={[glass, styles.plaque, summit && styles.summit]}>
              <Txt numberOfLines={1} style={[styles.amount, summit && { color: '#FFE1A1' }]}>
                {h.title}{more}{seated ? ' · You' : ''}
              </Txt>
            </View>
          </Pressable>
        );
      })}
      {cabins.length > 0 && <Pressable testID="lake-clubs" accessibilityRole="button" onPress={() => cabins.length === 1 ? pick(cabins[0]) : clubs()}
        style={[glass, styles.marker, { right: '3%', top: '35%', maxWidth: '42%', paddingHorizontal: 12 }]}>
        <Txt variant="small" center numberOfLines={1} style={styles.bold}>{cabins.length > 1 ? 'Club cabins · ' + cabins.length : cabins[0].title}</Txt>
      </Pressable>}
    </View>
  </MapViewport>;
}

interface LakeProps {
  header: ReactNode; controls: LobbyControls; me: Me; tables: TableSummary[] | null; error: string | null;
  mine: TableSummary[]; friends: Friend[]; active: boolean; list: () => void; retry: () => void;
  invited?: string; clearInvite: () => void;
}

export function Lake({ header, controls, me, tables, error, mine, friends, active, list, retry, invited, clearInvite }: LakeProps) {
  const groups = useLoad(() => api<{ mine: GroupSummary[] }>('GET', '/groups'));
  usePoll(groups.reload, 16000);
  const main = groups.data?.mine.find((g) => g.isDefault)?.id;
  const config = useStore((s) => s.config);
  const [panel, setPanel] = useState<'filters' | 'places' | null>(null);
  const [preferred, setPreferred] = useState<string>();
  const [wide, setWide] = useState<boolean>();
  const [picked, select] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const [size, resize] = useState({ width: 0, height: 0 });
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const animate = useTravel();
  const weather = useWeather();
  const live = active && foreground && !panel;
  const prefKey = 'lakeHome.' + me.user.id;
  useEffect(() => {
    void getItem(prefKey).then((v) => setPreferred((prev) => prev ?? v ?? '')).catch(() => setPreferred(''));
    const sub = AppState.addEventListener('change', (s) => setForeground(s === 'active'));
    return () => sub.remove();
  }, [prefKey]);
  const places = useLocations(me.user.id, tables, main);
  const { filters } = controls;
  const friendIds = useMemo(() => new Set(friends.filter((f) => f.state === 'friends').map((f) => f.user.id)), [friends]);
  const filtered = useMemo(() => filterTables(tables ?? [], filters, friendsByTable(friends)), [tables, filters, friends]);
  const invite = invited ? tables?.find((t) => t.id === invited) : undefined;
  // Finishing a hand or losing the last open seat can change the filter
  // results. Keep the table being watched until the viewer navigates away.
  const chosen = picked && (!invited || picked === invited) ? tables?.find((t) => t.id === picked) : undefined;
  const visible = invite ? [invite] : chosen && !filtered.includes(chosen) ? [...filtered, chosen] : filtered;
  const homes = destinations(visible, main ?? '', config?.stakes ?? [], places);
  const home = startingHome(homes, chosen ? destinationOf(chosen, main ?? '') : preferred);
  // Lock the first destination once data arrives. Seat changes must not pan the camera.
  if (preferred === '' && home && main && !invited) setPreferred(home.id);
  const map = !invited && !chosen && (wide ?? mine.length > 0);
  const pages = [...new Set(home?.tables.map((t) => Math.floor(places[t.id] / PAGE)))];
  const here = chosen ? Math.floor(places[chosen.id] / PAGE) : pages.includes(page) ? page : pages[0];
  const nearby = home?.tables.filter((t) => Math.floor(places[t.id] / PAGE) === here) ?? [];
  const mineIds = mine.map((t) => t.id);
  const listCount = filtered.filter((t) => !mineIds.includes(t.id)).length;
  const count = activeFilterCount(filters) + Number(!!filters.game);
  const clear = () => { select(null); if (invited) clearInvite(); };
  const pick = (next: Destination) => {
    setPanel(null); clear(); setWide(false); setPage(0); setPreferred(next.id);
    void setItem(prefKey, next.id).catch(() => {});
  };
  const focus = (t: TableSummary) => { setWide(false); select(t.id); setPage(Math.floor(places[t.id]/PAGE)); };
  const step = (by: number) => {
    if (!home || invited) return;
    if (chosen) {
      const all = homes.flatMap((h) => h.tables);
      focus(all[wrap(all.indexOf(chosen) + by, all.length)]);
    } else if (map) pick(home);
    else {
      const next = neighbor(homes, home, by);
      if (next) pick(next);
    }
  };
  const back = () => {
    if (chosen && invite) { select(null); return; }
    if (chosen && home && !invited) { setPreferred(home.id); setPage(here); }
    if (chosen || invited) clear(); else setWide(!map);
  };
  const level = map ? 0 : chosen ? 2 : 1;
  const loading = !tables || !groups.data || preferred === undefined;
  const failed = error || groups.error;
  const width = Math.min(size.width || screenWidth, 560);
  const [search, setSearch] = useState(false);
  const compact = width < 410 || fontScale > 1.12;
  const [area, setArea] = useState({ y: 0, width: 0, height: 0 });
  const [worldHeight, setWorldHeight] = useState(screenHeight);
  const scene = JSON.stringify([home?.id, here, filters]);
  const [framing, setFraming] = useState<{ scene: string; slots: Places; capacity: number }>({ scene, slots: {}, capacity: 0 });
  const slots = sceneSlots(nearby.map(t => t.id), framing.scene === scene ? framing.slots : {});
  const capacity = scene === framing.scene && framing.capacity && nearby.length ? framing.capacity : nearby.length;
  if (scene !== framing.scene || JSON.stringify(slots) !== JSON.stringify(framing.slots)) setFraming({ scene, slots, capacity });
  const { spots, stage } = lakeSpots(slots, width, size.height, fontScale, capacity);
  const useWorld = size.width > 0 && size.height > 0 && fontScale <= 1.28 && size.height >= 420;
  const info = home && destinationInfo(home);
  const target = (by: number) => {
    if (!home || invited) return;
    if (chosen) return visible.length > 1 ? (by > 0 ? 'Next table' : 'Previous table') : undefined;
    const next = neighbor(homes, home, by);
    return next && ('Go to ' + next.title);
  };
  const anchor = home?.club ? [.81,.39] : anchors[home?.rank ?? 0] ?? anchors[0];
  const dock = projectDock(anchor[0], anchor[1], screenWidth, worldHeight);
  const title = chosen ? 'Watching' : invited ? 'Invitation' : (home?.title ?? '');
  const expanded = !chosen && (search || !!filters.query || map || !home);
  const goList = () => { clear(); list(); };
  return (
    <View style={{ flex: 1, overflow: 'hidden' }} onLayout={e => setWorldHeight(e.nativeEvent.layout.height)}>
      {(!map || !home || !!failed || loading) && <Terrain detail={level} x={anchor[0]} y={anchor[1]} animate={animate} />}
      {map && home && !failed && !loading && <View style={StyleSheet.absoluteFill}>
        <LakeMap area={area} homes={homes} mine={mineIds} pick={pick} clubs={() => setPanel('places')} />
      </View>}
      {weather && animate && foreground && themeName === 'light' && (map || !useWorld) && !chosen && <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Snow width={screenWidth} height={screenHeight} count={19} layered />
      </View>}
      <SafeAreaView pointerEvents="box-none" edges={['top', 'left', 'right']} style={[styles.safe, useWorld && !map && { paddingBottom: 0 }]}>
        <View pointerEvents="box-none" style={styles.inner}>
          <View style={[styles.masthead, useWorld && !map && { marginBottom:0,borderBottomLeftRadius:0,borderBottomRightRadius:0 }]}>
            <View pointerEvents="none" style={styles.crown} />
            {header}
            <Row style={styles.tools} gap={0}>
              {!map && <Pressable testID="lake-back" accessibilityLabel={chosen ? 'Back to games' : 'Map'} accessibilityRole="button" onPress={() => { setSearch(false); back(); }} style={styles.control}>
                {chosen || invited ? <Icon name="back" color={colors.text} size={17} />
                  : <Txt variant="small" style={styles.bold}>Map</Txt>}
              </Pressable>}
              {expanded ? (
                <Row style={styles.search} gap={6}>
                  <Icon name="search" size={16} color={colors.textDim} />
                  <TextInput style={styles.input} testID="lake-search" accessibilityLabel="Search tables or groups"
                    placeholder="Tables or groups" autoFocus={search} placeholderTextColor={colors.textDim} value={filters.query}
                    autoCapitalize="none" autoCorrect={false} onChangeText={(query) => { clear(); setWide(false); controls.change({query}); }} />
                  {(search || !!filters.query) && <Pressable style={styles.control} testID="lake-clear" accessibilityRole="button"
                    accessibilityLabel="Close search" onPress={() => { setSearch(false); controls.change({ query: '' }); }}>
                    <Txt style={{ fontSize: 21 }}>×</Txt>
                  </Pressable>}
                </Row>
              ) : (
                <>
                  <StakeControl title={title} detail={chosen ? undefined : info?.buyIn}
                    previous={target(-1)} next={target(1)} step={step}
                    open={invited ? undefined : () => setPanel('places')} />
                  <Pressable accessibilityRole="button" testID="lake-find" accessibilityLabel="Search tables or groups"
                    onPress={() => { clear(); setSearch(true); }} style={styles.control}><Icon name="search" size={18} color={colors.text} /></Pressable>
                </>
              )}
              <Pressable accessibilityRole="button" accessibilityLabel={'Filters, ' + count + ' active'} testID="lake-filter"
                onPress={() => setPanel('filters')} style={styles.control}>
                <Icon name="filter" size={18} color={colors.text} />{count > 0 && <View style={styles.badge}><Txt style={{ fontSize: 10, color: colors.onAccent, fontWeight: '800' }}>{count}</Txt></View>}
              </Pressable>
              <Pressable accessibilityRole="button" testID="lake-list" accessibilityLabel={'List, ' + listCount + ' games'} style={styles.control} onPress={goList}>
                {!compact && <Icon name="menu" size={17} color={colors.text} />}<Txt variant="small" style={styles.bold}>List</Txt>
              </Pressable>
            </Row>
          </View>
          {failed || loading || !home || (invited && !invite) ? (
            <View style={[glass, styles.empty]}>
              <Txt center>{failed || (loading ? 'Finding games…' : invited ? 'This game is closed or you need club access.' :
                tables?.length ? 'No matching games.' : 'The lake is quiet. Start a table with your friends.')}</Txt>
              {!loading || failed ? <Button small label={failed ? 'Retry' : invited ? 'Back to lake' : tables?.length ? 'Clear filters' : 'Start a table'}
                onPress={() => { if (failed) { retry(); void groups.reload(); } else if (invited) clear(); else if (tables?.length) controls.clear(); else router.push('/new-table'); }} /> : null}
            </View>
          ) : (
            <>
              {map ? <View pointerEvents="none" style={styles.stage} onLayout={e => setArea(e.nativeEvent.layout)} /> : (
                <Travel step={step} farther={back}>
                  <View style={styles.stage} onLayout={(e) => resize(e.nativeEvent.layout)}>
                    {useWorld ? <LakeWorld showPrice={home.club || expanded || !!invited} stakeRank={home.rank} width={width} height={size.height} active={live} animate={animate} weather={weather}
                      tables={nearby} slots={slots} capacity={capacity} chosen={chosen?.id} select={focus} mine={mineIds}>
                      {chosen && <ScrollView keyboardShouldPersistTaps="handled">
                        <LakeGame table={chosen} active={live} friends={friendIds} me={me} animate={animate} mine={mineIds.includes(chosen.id)}
                          width={width-24} worldHeight={size.height} focused onSelect={()=>focus(chosen)} onClose={back} />
                      </ScrollView>}
                    </LakeWorld> : (
                      <ScrollView scrollEnabled={!!chosen || stage > size.height} contentContainerStyle={chosen ? undefined : { height: stage }}
                        keyboardShouldPersistTaps="handled">
                        {!chosen && <Paths width={width} height={stage} spots={spots}
                          dockX={width/2 + dock.dx} dockY={size.height + 16 - dock.fromBottom + (mine.length ? 52 : 0)} />}
                        {(chosen ? [chosen] : nearby).map((t) => {
                          const spot = spots.find(s => s.id === t.id)!;
                          return <View key={t.id} style={chosen ? styles.stage : {
                            position: 'absolute', left: spot.x - spot.w/2, top: spot.top, width: spot.w,
                          }}>
                            <LakeGame table={t} active={live} friends={friendIds} me={me} animate={animate} mine={mineIds.includes(t.id)}
                              width={chosen ? Math.min(width - 24, 392) : spot.w} focused={!!chosen} onSelect={() => focus(t)} onClose={back} />
                          </View>;
                        })}
                      </ScrollView>
                    )}
                    {!chosen && pages.length > 1 && <Row gap={0} style={[glass, styles.pager]}>
                      <Pressable testID="lake-page-prev" accessibilityLabel="Previous page of tables" accessibilityRole="button"
                        onPress={() => setPage(pages[wrap(pages.indexOf(here)-1,pages.length)])} style={styles.control}>
                        <Chevron direction="left"/>
                      </Pressable>
                      <Txt variant="small">{pages.indexOf(here)+1} / {pages.length}</Txt>
                      <Pressable testID="lake-page-next" accessibilityLabel="Next page of tables" accessibilityRole="button"
                        onPress={() => setPage(pages[wrap(pages.indexOf(here)+1,pages.length)])} style={styles.control}>
                        <Chevron direction="right"/>
                      </Pressable>
                    </Row>}
                  </View>
                </Travel>
              )}
            </>
          )}
          {mine.length > 0 && <Row style={styles.dock} gap={5}>
            {mine.map((t) => <SeatLink key={t.id} table={t} active={active && foreground} />)}
          </Row>}
          {map && home && <Pressable testID="lake-explore" accessibilityRole="button" onPress={() => pick(home)} style={[glass, styles.explore]}>
            <Txt variant="small" style={styles.bold}>Explore {home.title} →</Txt>
          </Pressable>}
        </View>
      </SafeAreaView>
      <Sheet title="Find a game" visible={panel === 'filters'} onClose={() => setPanel(null)}>
        <FilterChoices controls={controls} expanded />
        <Row style={{ marginTop: 16 }}>
          <Button label="Clear" small kind="secondary" onPress={controls.clear} />
          <Button testID="lake-apply" label={'Show ' + filtered.length + ' games'} small style={{ flex: 1 }} onPress={() => { clear(); setWide(false); setPanel(null); }} />
        </Row>
      </Sheet>
      <Sheet title="Stakes & clubs" visible={panel === 'places'} onClose={() => setPanel(null)}>
        {filters.stakes.length > 0 && <Row between style={{ marginBottom: 12 }}>
          <Txt variant="small" tone="dim" style={{ flex: 1 }}>Blinds filtered</Txt>
          <Button small kind="secondary" testID="lake-all-stakes" label="Show all stakes"
            onPress={() => controls.change({ stakes: [] })} />
        </Row>}
        <StakesMenu homes={homes} current={map ? undefined : home?.id} pick={pick} />
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingBottom: 16 },
  inner: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  crown: { position: 'absolute', left: 0, right: 0, bottom: '100%', height: 120,
    backgroundColor: alpha(themeName === 'light' ? '#F1FDFF' : '#041C2A', .93) },
  masthead: { backgroundColor: alpha(themeName === 'light' ? '#F1FDFF' : '#041C2A', .93),
    borderBottomLeftRadius: 23, borderBottomRightRadius: 23, marginBottom: 8,
    boxShadow: '0 4px 15px rgba(0,26,37,.14)' },
  tools: { marginHorizontal: 9, marginTop: 2, marginBottom: 9 },
  pager: { position:'absolute', top:5, right:8, borderRadius:16 },
  search: { flex:1, paddingLeft:10, marginHorizontal:4, borderRadius:14, backgroundColor:alpha(colors.text,.07) },
  input: { flex: 1, minWidth: 0, fontSize: 14, color: colors.text, padding: 0, height: 42 },
  badge: { position: 'absolute', right: 0, top: 4, minWidth: 15, height: 15, paddingHorizontal: 2, borderRadius: 9,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  control: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 44, minWidth: 40, paddingHorizontal: 5 },
  marker: { position: 'absolute', minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  plaque: { paddingHorizontal: 9, height: 26, maxWidth: '100%', justifyContent: 'center' },
  amount: { fontSize: 12, fontWeight: '800', fontVariant: ['tabular-nums'] },
  summit: { borderColor: '#F0C278', backgroundColor: '#302319', boxShadow: '0 2px 10px #CB913F88' },
  bold: { fontWeight: '700' },
  stage: { flex: 1 },
  dock: { marginHorizontal: 12, marginTop: 4 },
  explore: { paddingHorizontal: 16, paddingVertical: 12, alignSelf: 'center', marginTop: 5 },
  empty: { margin: 24, padding: 20, gap: 12 },
});
