import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { formatCents, type Friend, type GroupSummary, type Me, type TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { FilterChoices, type LobbyControls } from '@/components/TableBrowser';
import { Button, Row, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { activeFilterCount, filterTables, friendsByTable } from '@/lib/lobby';
import { destinations, destinationOf, placeTables, startingHome, type Places, type Destination } from '@/lib/lake';
import { getItem, setItem } from '@/lib/storage';
import { useStore } from '@/lib/store';
import { colors, themeName } from '@/theme';
import { Snow } from '@/components/Weather';
import { useWeather } from '@/lib/weather';
import { MapViewport, Terrain, Travel, useTravel } from './Camera';
import { glass, LakeGame, SeatLink } from './LakeGame';

const PAGE = 4;
// Top-left of each 30%-wide label. Adjacent blind levels alternate shores.
const anchors = [[.48,.638],[.12,.57],[.445,.49],[.055,.419],[.39,.344],[.09,.268],[.47,.215]];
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

function LakeMap({ homes, mine, pick, clubs }: {
  homes: Destination[]; mine: string[]; pick: (d: Destination) => void; clubs: () => void;
}) {
  const cabins = homes.filter((h) => h.club);
  return <MapViewport>
    <Terrain detail={0} animate={false} />
    <View testID="lake-map" style={{ flex: 1 }}>
    {homes.filter((h) => !h.club).map((h) => {
      const [x,y] = anchors[h.rank] ?? anchors[0];
      return (
        <Pressable key={h.id} testID={'cove-' + h.id} accessibilityRole="button" onPress={() => pick(h)}
          style={[glass, styles.marker, { left: `${x * 100}%`, top: `${y * 100}%` }]}>
          <Txt variant="small" center style={styles.bold}>{h.title}</Txt>
          <Txt variant="tiny" tone="dim" center>{h.tables.length} {h.tables.length === 1 ? 'game' : 'games'}{h.tables.some((t) => mine.includes(t.id)) ? ' · You' : ''}</Txt>
          <View style={styles.pin} />
        </Pressable>
      );
    })}
    {cabins.length > 0 && <Pressable testID="lake-clubs" accessibilityRole="button" onPress={() => cabins.length === 1 ? pick(cabins[0]) : clubs()}
      style={[glass, styles.marker, { right: '2%', top: '43%' }]}>
      <Txt variant="small" center numberOfLines={1} style={styles.bold}>{cabins.length > 1 ? 'Club cabins' : cabins[0].title}</Txt>
      <Txt center variant="tiny" tone="dim">{cabins.length > 1 ? cabins.length + ' clubs' : cabins[0].tables.length + ' games'}</Txt>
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
  const watching = picked ? tables?.find((t) => t.id === picked) : undefined;
  const visible = invite ? [invite] : watching && !filtered.includes(watching) ? [...filtered, watching] : filtered;
  const homes = destinations(visible, main ?? '', config?.stakes ?? [], places);
  const chosen = invite ?? watching;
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
      const next = pages.indexOf(here) + by;
      if (next >= 0 && next < pages.length) setPage(pages[next]);
      else pick(homes[wrap(homes.indexOf(home) + by, homes.length)]);
    }
  };
  const back = () => {
    if (chosen && home && !invited) { setPreferred(home.id); setPage(here); }
    if (chosen || invited) clear(); else setWide(!map);
  };
  const level = map ? 0 : chosen ? 2 : 1;
  const loading = !tables || !groups.data || preferred === undefined;
  const failed = error || groups.error;
  const small = size.height < 365 || fontScale > 1.22;
  const cellHeight = Math.max(size.height / 2, 182 * Math.max(1, fontScale));
  const width = Math.min(size.width || screenWidth, 560);
  // Frame a quiet page when entering it. Never recenter a remaining game
  // because one of its neighbours just closed.
  const scene = JSON.stringify([home?.id, here, map, filters]);
  const [framing, setFraming] = useState({ scene, single: nearby.length === 1 });
  const entering = framing.scene !== scene;
  const lone = nearby.length === 1 && (entering || framing.single);
  if (entering || lone !== framing.single) setFraming({ scene, single: lone });
  const title = chosen ? 'Watching' : home?.title;
  const total = chosen ? visible.length : pages.length;
  const buy = home?.tables[0]?.config;
  const varies = home?.tables.some(({config: c}) => c.minBuyIn !== buy?.minBuyIn || c.maxBuyIn !== buy?.maxBuyIn);
  const anchor = home?.club ? [.71,.39] : anchors[home?.rank ?? 0] ?? anchors[0];
  const sub = invited ? 'Invitation' : chosen ? home.title : !home?.club && buy
    ? varies ? 'Buy-ins vary' : 'Buy-in ' + formatCents(buy.minBuyIn) + '–' + formatCents(buy.maxBuyIn)
    : home?.tables.length + (home?.tables.length === 1 ? ' game' : ' games');
  const goList = () => { clear(); list(); };
  return (
    <View style={{ flex: 1, overflow: 'hidden' }}>
      <Terrain detail={level} x={anchor[0] + .15} y={anchor[1] + .055} animate={animate} />
      {map && home && !failed && !loading && <View style={StyleSheet.absoluteFill}>
        <LakeMap homes={homes} mine={mineIds} pick={pick} clubs={() => setPanel('places')} />
      </View>}
      {weather && animate && foreground && themeName === 'light' && !chosen && <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Snow width={screenWidth} height={screenHeight} count={19} layered />
      </View>}
      <SafeAreaView pointerEvents="box-none" edges={['top', 'left', 'right']} style={styles.safe}>
        <View pointerEvents="box-none" style={styles.inner}>
          {header}
          <Row style={styles.searchRow} gap={6}>
            <Row gap={5} style={[glass, styles.search]}>
              <Icon name="search" size={16} color={colors.textDim} />
              <TextInput style={styles.input} testID="lake-search" accessibilityLabel="Search tables or groups" placeholder="Tables or groups"
                clearButtonMode="while-editing" placeholderTextColor={colors.textDim} value={filters.query} autoCapitalize="none" autoCorrect={false}
                onChangeText={(query) => { clear(); setWide(false); controls.change({query}); }} />
              <Pressable accessibilityRole="button" testID="lake-filter" onPress={() => setPanel('filters')} style={styles.control}>
                <Icon name="filter" size={15} color={colors.accent} /><Txt variant="small" tone="accent" style={styles.bold}>{count ? 'Filters ' + count : 'Filters'}</Txt>
              </Pressable>
            </Row>
            <Pressable accessibilityRole="button" testID="lake-list" style={[glass, styles.control]} onPress={goList}>
              <Icon name="menu" size={15} color={colors.text} /><Txt variant="small" style={styles.bold}>List {listCount}</Txt>
            </Pressable>
          </Row>
          {failed || loading || !home || (invited && !invite) ? (
            <View style={[glass, styles.empty]}>
              <Txt center>{failed || (loading ? 'Finding games…' : invited ? 'This game is closed or you need club access.' :
                tables?.length ? 'No matching games.' : 'The lake is quiet. Start a table with your friends.')}</Txt>
              {!loading || failed ? <Button small label={failed ? 'Retry' : invited ? 'Back to lake' : tables?.length ? 'Clear filters' : 'Start a table'}
                onPress={() => { if (failed) { retry(); void groups.reload(); } else if (invited) clear(); else if (tables?.length) controls.clear(); else router.push('/new-table'); }} /> : null}
            </View>
          ) : (
            <>
              {!map && <Row style={[glass, styles.strip]} gap={2}>
                <Pressable testID="lake-back" accessibilityRole="button" onPress={back} style={styles.control}>
                  <Icon name="back" color={colors.accent} size={15} /><Txt variant="small" tone="accent">{chosen ? 'Back' : 'Map'}</Txt>
                </Pressable>
                <Pressable testID="lake-destinations" style={{ flex: 1 }} accessibilityRole="button" onPress={() => setPanel('places')}>
                  <Txt variant="small" style={styles.bold} numberOfLines={1} center>{title} ⌄</Txt>
                  <Txt variant="tiny" tone="dim" numberOfLines={1} center>{sub}{!chosen && pages.length > 1 ? ' · ' + (pages.indexOf(here)+1) + '/' + pages.length : ''}</Txt>
                </Pressable>
                {[-1,1].map((by) => <Pressable testID={by > 0 ? 'lake-next' : 'lake-previous'} key={by}
                  accessibilityLabel={by > 0 ? 'Next' : 'Previous'} accessibilityRole="button" disabled={total < 2 && homes.length < 2}
                  onPress={() => step(by)} style={[styles.control, { opacity: total < 2 && homes.length < 2 ? .3 : 1 }]}>
                  <Icon name={by > 0 ? 'go' : 'back'} color={colors.accent} size={19} />
                </Pressable>)}
              </Row>}
              {map ? <View pointerEvents="none" style={styles.stage} /> : (
                <Travel step={step} closer={() => { if (!chosen && nearby[0]) focus(nearby[0]); }} farther={back}>
                  <View style={styles.stage} onLayout={(e) => resize(e.nativeEvent.layout)}>
                    <ScrollView scrollEnabled={!!chosen || small} contentContainerStyle={chosen ? undefined : { height: cellHeight * 2 }}
                      keyboardShouldPersistTaps="handled">
                      {(chosen ? [chosen] : nearby).map((t) => {
                        const slot = places[t.id] % PAGE;
                        const offset = slot % 2;
                        const top = Math.floor(slot / 2) * cellHeight;
                        const w = lone ? Math.min(width * .79, cellHeight * 1.2, 310) : Math.min(width * .48, (cellHeight - 70) / .54, 235);
                        return <View key={t.id} style={chosen ? styles.stage : lone ? { position: 'absolute', top: cellHeight - w * .27 - 40, width: '100%' } : {
                          position: 'absolute', left: width * (offset ? .51 : .01), top: top + (offset ? .77 : .2) * Math.max(0, cellHeight - w * .54 - 65), width: width * .48,
                        }}>
                          <LakeGame table={t} active={live} friends={friendIds} me={me} animate={animate} mine={mineIds.includes(t.id)}
                            showPrice={home.club || !!varies} width={chosen ? Math.min(width - 24, 392) : w} focused={!!chosen} onSelect={() => focus(t)} onClose={back} />
                        </View>;
                      })}
                    </ScrollView>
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
      <Sheet title="Coves & clubs" visible={panel === 'places'} onClose={() => setPanel(null)}>
        {homes.map((h) => <Pressable key={h.id} onPress={() => pick(h)} accessibilityRole="button" style={{ paddingVertical: 14 }}>
          <Row between><Txt variant="h3">{h.title}</Txt><Txt tone="dim">{h.tables.length} →</Txt></Row>
        </Pressable>)}
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, paddingBottom: 16 },
  inner: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center' },
  searchRow: { paddingHorizontal: 12, marginVertical: 8 },
  search: { paddingLeft: 10, flex: 1 },
  input: { flex: 1, minWidth: 0, fontSize: 14, color: colors.text, padding: 0, height: 42 },
  control: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 42, minWidth: 38, paddingHorizontal: 8 },
  strip: { marginHorizontal: 12, paddingVertical: 2, marginBottom: 6 },
  marker: { position: 'absolute', paddingHorizontal: 8, paddingVertical: 8, width: '30%', alignItems: 'center' },
  pin: { position: 'absolute', width: 10, height: 10, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.card.face, borderRadius: 5, bottom: -5 },
  bold: { fontWeight: '800' },
  stage: { flex: 1 },
  dock: { marginHorizontal: 12, marginTop: 4 },
  explore: { paddingHorizontal: 16, paddingVertical: 12, alignSelf: 'center', marginTop: 5 },
  empty: { margin: 24, padding: 20, gap: 12 },
});
