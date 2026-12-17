import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Keyboard,
  Text,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { router } from 'expo-router';
import type { Friend, GroupSummary, Me, TableSummary } from '@poker/protocol';
import { api } from '@/lib/api';
import { getItem } from '@/lib/storage';
import { useLoad } from '@/lib/hooks';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { FloorBar, PokerFloor, type FloorActions } from '@/components/PokerFloor';
import { FilterChoices, useLobbyFilters } from '@/components/TableBrowser';
import { FriendSquare } from '@/components/FriendsStrip';
import { GamePreview } from '@/components/TableCard';
import { SeatLink } from '@/components/lake/LakeGame';
import { useTravel } from '@/components/lake/Camera';
import { Banner, Button, Row, Txt } from '@/components/ui';
import { activeFilterCount, filterTables, friendsByTable, stakeLabel } from '@/lib/lobby';
import {
  availability,
  buyIn,
  floorGroups,
  floorNumbers,
  startingStake,
  nearestStake,
  playingFriends,
  formatLabel,
  gameName,
} from '@/lib/floor';
import { colors, space, themeName } from '@/theme';

type Layout = 'floor' | 'list';

function CompactList({ groups, open, preview, mine, jump, animate, friendsAt, numbers }: FloorActions) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const anchors = useRef(new Map<string, number>());
  useEffect(() => {
    if (!jump) return;
    const y = anchors.current.get(jump.key);
    if (y !== undefined) scroll.current?.scrollTo({ y, animated: animate });
  }, [jump, animate]);
  return (
    <ScrollView
      ref={scroll}
      testID="table-list"
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.list}
    >
      {groups.map(({ key, title, ranges }) => (
        <View key={key} onLayout={(e) => anchors.current.set(key, e.nativeEvent.layout.y)}>
          <Row between wrap style={styles.listHead}>
            <Txt variant="h3" tone={themeName === 'dark' ? 'positive' : 'accent'}>
              {title}
            </Txt>
            {ranges.length === 1 && (
              <Txt variant="small" tone="dim">
                {ranges[0].label} buy-in
              </Txt>
            )}
          </Row>
          {ranges.map((range) => (
            <View key={range.key} testID={'list-range-' + range.key}>
              {ranges.length > 1 && (
                <Txt variant="small" tone="dim" style={styles.range}>
                  {range.label} buy-in
                </Txt>
              )}
              {range.games.map((t) => {
                const c = t.config;
                const openSeats = c.seats - t.seated;
                const friends = friendsAt.get(t.id) ?? [];
                const who = friends.map((f) => f.user.displayName).join(', ');
                const status = mine.has(t.id) ? 'My seat' : availability(t);
                return (
                  <View key={t.id} style={styles.line}>
                    <Pressable
                      accessibilityRole="button"
                      testID={'table-card-' + t.id}
                      style={({ pressed }) => [styles.textRow, { opacity: pressed ? 0.6 : 1 }]}
                      onPress={() => open(t)}
                      accessibilityLabel={`Open ${numbers.get(t.id)}, ${c.name}, ${t.groupName}, ${gameName(t)}, ${title}, ${status}, buy-in ${buyIn(t)}, ${who}`}
                    >
                      <View style={{ flex: 1, gap: 3 }}>
                        <Txt style={styles.gameName} numberOfLines={2}>
                          {numbers.get(t.id)} {c.name}
                        </Txt>
                        <Txt variant="small" tone="dim">
                          {formatLabel(t)}
                        </Txt>
                        {!!who && (
                          <Row gap={4}>
                            <Icon name="social" size={14} color={colors.accent} />
                            <Txt variant="small" tone="accent" style={{ flex: 1, fontWeight: '700' }}>
                              {who}
                            </Txt>
                          </Row>
                        )}
                      </View>
                      <Txt
                        variant="small"
                        style={styles.free}
                        tone={openSeats || mine.has(t.id) ? 'accent' : 'dim'}
                      >
                        {status}
                      </Txt>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={'Preview ' + c.name}
                      testID={'preview-' + t.id}
                      style={styles.icon}
                      onPress={() => preview(t)}
                    >
                      <Icon name="eye" size={19} color={colors.textDim} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

interface Props {
  people: boolean;
  closePeople: () => void;
  more: React.ReactNode;
  layout: Layout;
  change: (next: Layout) => void;
  active: boolean;
  me: Me;
  tables: TableSummary[] | null;
  mine: TableSummary[];
  friends: Friend[];
  error: string | null;
  retry: () => void;
  invite?: string;
  clearInvite: () => void;
}

function FriendsGrid({
  players,
  preview,
}: {
  players: ReturnType<typeof playingFriends>;
  preview: (table: TableSummary) => void;
}) {
  const [picked, setPicked] = useState<string>();
  const multi = players.find((p) => p.friend.user.id === picked);
  if (multi)
    return (
      <View style={{ gap: 10 }}>
        <Button small kind="ghost" label="All friends" onPress={() => setPicked(undefined)} />
        {multi.games.map((t) => (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            onPress={() => preview(t)}
            testID={'friend-game-' + t.id}
            style={styles.pick}
          >
            <Row between>
              <View style={{ flex: 1 }}>
                <Txt style={styles.gameName}>{t.config.name}</Txt>
                <Txt variant="small" tone="dim">
                  {formatLabel(t)} · {stakeLabel(t.config)}
                </Txt>
              </View>
              <Icon name="eye" size={19} color={colors.accent} />
              <Txt variant="small" tone="accent">
                Preview
              </Txt>
            </Row>
          </Pressable>
        ))}
      </View>
    );
  return (
    <View testID="playing-grid" style={styles.grid}>
      {players.map(({ friend, games }) => {
        const t = games[0];
        const several = games.length > 1;
        const info = several
          ? games.length + ' games'
          : (t.config.game === 'PLO4' ? 'PLO' : 'NLH') + ' · ' + stakeLabel(t.config);
        return (
          <Pressable
            key={friend.user.id}
            accessibilityRole="button"
            testID={'playing-' + friend.user.username}
            accessibilityLabel={
              friend.user.displayName + ', ' + info + (several ? ', choose game' : ', preview game')
            }
            style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.65 : 1 }]}
            onPress={() => (several ? setPicked(friend.user.id) : preview(t))}
          >
            <FriendSquare user={friend.user} lit size={54} expression="happy" />
            <Txt numberOfLines={1} variant="small" style={styles.free}>
              {friend.user.displayName}
            </Txt>
            <Txt variant="tiny" tone="dim" center>
              {info}
            </Txt>
            <Row gap={4}>
              <Icon name={several ? 'menu' : 'eye'} color={colors.accent} size={15} />
              <Txt variant="tiny" tone="accent">
                {several ? 'Games' : 'Preview'}
              </Txt>
            </Row>
          </Pressable>
        );
      })}
    </View>
  );
}

export function FloorDirectory(props: Props) {
  const { layout, change, me, invite } = props;
  const { width, fontScale } = useWindowDimensions();
  const controls = useLobbyFilters();
  const { filters } = controls;
  const [sheet, setSheet] = useState<'filter' | 'jump'>();
  const [search, setSearch] = useState(false);
  const [watch, setWatch] = useState<string>();
  const pendingJump = useRef<string | undefined>(undefined);
  const [jump, setJump] = useState<{ key: string }>();
  const animate = useTravel();
  const friendsAt = useMemo(() => friendsByTable(props.friends), [props.friends]);
  const mine = useMemo(() => new Set(props.mine.map((t) => t.id)), [props.mine]);
  const all = useMemo(() => {
    const open = new Map<string, TableSummary>();
    for (const t of [...props.mine, ...(props.tables ?? [])]) if (t.status === 'open') open.set(t.id, t);
    return [...open.values()];
  }, [props.mine, props.tables]);
  const numbers = useMemo(() => floorNumbers(all), [all]);
  const matches = useMemo(() => {
    const ref = /^#(\d+)$/.exec(filters.query.trim());
    const tables = ref ? all.filter((t) => numbers.get(t.id) === '#' + ref[1].padStart(2, '0')) : all;
    return filterTables(tables, { ...filters, query: ref ? '' : filters.query }, friendsAt);
  }, [all, filters, friendsAt, numbers]);
  const players = useMemo(() => playingFriends(props.friends, all), [props.friends, all]);
  const groups = useMemo(() => floorGroups(matches), [matches]);
  const count = groups.reduce((n, g) => n + g.games.length, 0);
  const levels = useMemo(() => floorGroups(all), [all]);
  const [level, visit] = useState<string>();
  // Pick a starting point once. Occupancy polls and filter changes must
  // never move a player to different blinds without an explicit gesture.
  useEffect(() => {
    if (!levels.length || level) return;
    let live = true;
    void getItem('floorStake.' + me.user.id)
      .catch(() => null)
      .then((saved) => {
        if (live) visit(startingStake(levels, saved)?.key);
      });
    return () => {
      live = false;
    };
  }, [levels, level, me.user.id]);
  const current = level ?? startingStake(levels)?.key;
  const chooseLevel = (key: string) => {
    visit(key);
    setJump({ key });
  };
  const missing = current && !groups.some((g) => g.key === current);
  const nearest = missing ? nearestStake(groups, current) : undefined;
  const selected = all.find((t) => t.id === (invite || watch));
  const close = () => {
    setSheet(undefined);
    setWatch(undefined);
    props.closePeople();
    if (invite) props.clearInvite();
  };
  const memberships = useLoad(() => api<{ mine: GroupSummary[] }>('GET', '/groups'), [me.user.id]);
  const actions = {
    showGame: filters.game === null,
    active: props.active && !sheet && !props.people && !watch && !invite,
    showName: (t: TableSummary) =>
      !!filters.query.trim() ||
      !!memberships.data?.mine.some((g) => g.id === t.groupId && g.privacy === 'private'),
    groups,
    friendsAt,
    numbers,
    mine,
    jump,
    animate,
    open: (t: TableSummary) => router.push(`/table/${t.id}`),
    preview: (t: TableSummary) => setWatch(t.id),
  };
  const compact = width / fontScale < 390;
  const tools = {
    filterCount: activeFilterCount({ ...filters, friendsOnly: false }),
    playing: playingFriends(props.friends, matches).length,
    showFilters: () => setSheet('filter'),
    showFriends: () => controls.change({ friendsOnly: !filters.friendsOnly }),
    choose: () => setSheet('jump'),
  };
  return (
    <>
      <Row between gap={3} style={styles.tools}>
        <Row gap={2} style={styles.switcher}>
          {(['floor', 'list'] as const).map((mode) => {
            const active = mode === layout;
            const label = mode === 'floor' ? 'Floor' : 'List';
            const color = active ? colors.onAccent : colors.textDim;
            return (
              <Pressable
                key={mode}
                accessibilityRole="button"
                testID={'tables-' + mode}
                accessibilityLabel={label + ' view'}
                accessibilityState={{ selected: active }}
                onPress={() => {
                  setJump(undefined);
                  change(mode);
                }}
                style={[
                  styles.mode,
                  compact && { paddingHorizontal: 8 },
                  active && { backgroundColor: colors.accent },
                ]}
              >
                {!compact && <Icon name={mode === 'floor' ? 'play' : 'menu'} size={16} color={color} />}
                <Txt variant="small" style={{ fontWeight: '700', color }}>
                  {label}
                </Txt>
              </Pressable>
            );
          })}
        </Row>
        <Row gap={6} style={styles.search}>
          <Icon name="search" color={colors.textDim} size={16} />
          <TextInput
            testID="table-search"
            accessibilityLabel="Search tables, groups or friends"
            value={filters.query}
            onChangeText={(query) => controls.change({ query })}
            onFocus={() => setSearch(true)}
            onBlur={() => setSearch(false)}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder={compact ? 'Search' : 'Search tables'}
            placeholderTextColor={colors.textDim}
            style={styles.input}
          />
          {(search || !!filters.query) && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              testID="search-close"
              hitSlop={8}
              onPress={() => {
                controls.change({ query: '' });
                Keyboard.dismiss();
              }}
            >
              <Txt variant="h3">×</Txt>
            </Pressable>
          )}
        </Row>
      </Row>
      <Row gap={2} between style={styles.filters}>
        {([null, 'NLH', 'PLO4'] as const).map((game) => {
          const selected = filters.game === game;
          const label = game === 'PLO4' ? 'PLO' : game === 'NLH' ? 'Hold’em' : 'All';
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={game === 'PLO4' ? 'PLO, Pot-Limit Omaha' : label}
              accessibilityState={{ selected }}
              testID={'format-' + (game ?? 'all')}
              onPress={() => controls.change({ game })}
              style={[styles.format, selected && styles.chosen]}
            >
              <Text maxFontSizeMultiplier={1.15} style={[styles.chip, selected && styles.chosenText]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
        <View style={styles.divider} />
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: filters.friendsOnly }}
          accessibilityLabel={'Only tables with friends, ' + tools.playing + ' friends playing'}
          testID="friends-filter"
          onPress={tools.showFriends}
          style={[styles.format, filters.friendsOnly && styles.chosen]}
        >
          <Text maxFontSizeMultiplier={1.12} style={[styles.chip, filters.friendsOnly && styles.chosenText]}>
            Friends {tools.playing}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          testID="filters-toggle"
          accessibilityLabel={'Filters, ' + tools.filterCount + ' active'}
          onPress={tools.showFilters}
          style={[styles.format, !!tools.filterCount && styles.chosen]}
        >
          {!compact && (
            <Icon name="filter" size={15} color={tools.filterCount ? colors.onAccent : colors.text} />
          )}
          <Text maxFontSizeMultiplier={1.12} style={[styles.chip, !!tools.filterCount && styles.chosenText]}>
            Filters{tools.filterCount ? ' ' + tools.filterCount : ''}
          </Text>
        </Pressable>
      </Row>
      {props.error ? (
        <Banner tone="negative" text={props.error} action={{ label: 'Retry', onPress: props.retry }} />
      ) : null}
      {!count ? (
        <View style={styles.empty}>
          <Txt center>
            {!props.tables
              ? 'Finding games…'
              : filters.friendsOnly
                ? 'No friends at these tables right now'
                : all.length
                  ? 'No matching tables'
                  : 'No open games yet'}
          </Txt>
          {props.tables && (
            <Button
              small
              label={
                filters.friendsOnly ? 'Turn off Friends filter' : all.length ? 'Clear filters' : 'New table'
              }
              onPress={() =>
                filters.friendsOnly
                  ? controls.change({ friendsOnly: false })
                  : all.length
                    ? controls.clear()
                    : router.push('/new-table')
              }
            />
          )}
        </View>
      ) : layout === 'list' ? (
        <CompactList {...actions} />
      ) : missing && nearest ? (
        <View style={styles.empty}>
          <Txt variant="h3" center>
            {levels.find((g) => g.key === current)?.title ?? 'This stake'}
          </Txt>
          <Txt center tone="dim">
            No matching games at these blinds
          </Txt>
          <Button label={'Go to ' + nearest.title} onPress={() => visit(nearest.key)} />
          <Button kind="ghost" label="Clear filters" onPress={controls.clear} />
          <Button kind="secondary" small label="Choose stakes" onPress={tools.choose} />
        </View>
      ) : (
        <PokerFloor {...actions} level={current ?? groups[0].key} visit={visit} choose={tools.choose} />
      )}
      {(layout === 'list' || !count) && (
        <View style={{ paddingVertical: 6 }}>
          <FloorBar choose={tools.choose}>
            {!count ? (
              <Button small kind="ghost" label="Reset" style={{ flex: 1 }} onPress={controls.clear} />
            ) : undefined}
          </FloorBar>
        </View>
      )}
      {props.mine.length > 0 && (
        <Row gap={5} style={styles.dock}>
          {props.mine.map((t) => (
            <SeatLink key={t.id} table={t} active={props.active} />
          ))}
        </Row>
      )}
      <Sheet visible={sheet === 'filter'} title="Filter tables" onClose={() => setSheet(undefined)}>
        <FilterChoices controls={controls} expanded advanced />
        <Row style={{ marginTop: 12 }}>
          <Button label="Reset" kind="secondary" small onPress={controls.clear} />
          <Button
            testID="apply-filters"
            label={'Show ' + count + (count === 1 ? ' game' : ' games')}
            small
            style={{ flex: 1 }}
            onPress={() => setSheet(undefined)}
          />
        </Row>
      </Sheet>
      <Sheet
        visible={sheet === 'jump'}
        title="Jump to stakes"
        onClose={() => setSheet(undefined)}
        onDismiss={() => {
          // Web restores focus to the old stake when the sheet unmounts.
          // Wait for it to finish before scrolling to the selected one.
          if (pendingJump.current) chooseLevel(pendingJump.current);
          pendingJump.current = undefined;
        }}
      >
        {groups.map((g) => (
          <Pressable
            key={g.key}
            testID={'jump-' + g.key}
            accessibilityRole="button"
            onPress={() => {
              if (Platform.OS === 'web') pendingJump.current = g.key;
              else chooseLevel(g.key);
              setSheet(undefined);
            }}
          >
            <Row between style={styles.pick}>
              <Txt style={styles.gameName}>{g.title}</Txt>
              <Txt tone="dim" variant="small">
                {g.games.length} {g.games.length === 1 ? 'game' : 'games'} →
              </Txt>
            </Row>
          </Pressable>
        ))}
      </Sheet>
      <Sheet
        visible={!!(invite || watch) || props.people}
        title={
          selected?.config.name ?? (invite ? 'Game invitation' : watch ? 'Table preview' : 'Friends playing')
        }
        onClose={close}
      >
        {props.people && !watch && !invite ? (
          <>
            {players.length ? (
              <FriendsGrid players={players} preview={actions.preview} />
            ) : (
              <Txt tone="dim" center>
                No friends are at tables you can preview right now.
              </Txt>
            )}
            <View style={{ marginTop: 16 }}>{props.more}</View>
            <Button
              small
              kind="ghost"
              label="Manage friends"
              onPress={() => {
                close();
                router.push('/people');
              }}
            />
          </>
        ) : selected ? (
          <>
            {props.people && (
              <Pressable
                accessibilityRole="button"
                testID="back-to-friends"
                style={{ paddingVertical: 8 }}
                onPress={() => setWatch(undefined)}
              >
                <Txt variant="small" tone="accent">
                  ‹ Friends playing
                </Txt>
              </Pressable>
            )}
            <GamePreview
              table={selected}
              me={me}
              mine={mine.has(selected.id)}
              active={props.active}
              onClose={close}
              hasBackLink={props.people}
            />
          </>
        ) : (
          <Txt center>{props.tables ? 'This game is closed or requires club access.' : 'Opening table…'}</Txt>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  tools: { paddingHorizontal: 12, paddingBottom: 5, gap: 10 },
  switcher: {
    padding: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  mode: {
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexDirection: 'row',
  },
  free: { fontWeight: '700' },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { paddingHorizontal: 10, paddingBottom: 3, minHeight: 42 },
  format: {
    minHeight: 34,
    minWidth: 37,
    paddingHorizontal: 6,
    flexDirection: 'row',
    gap: 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  divider: { width: 1, height: 15, backgroundColor: colors.border },
  chip: { fontWeight: '700', color: colors.text, fontSize: 12 },
  chosen: { backgroundColor: colors.accent },
  chosenText: { color: colors.onAccent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', rowGap: 12 },
  tile: { width: '33.333%', alignItems: 'center', paddingHorizontal: 2, paddingVertical: 6, gap: 4 },
  search: {
    flex: 1,
    paddingRight: 12,
    paddingLeft: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, minWidth: 0, height: 42, fontSize: 14, color: colors.text },
  dock: { padding: 6, backgroundColor: colors.surface },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.lg, gap: 12 },
  list: { paddingHorizontal: space.lg, paddingBottom: 24 },
  range: {
    fontWeight: '700',
    paddingVertical: 6,
    paddingHorizontal: 9,
    backgroundColor: colors.surfaceRaised,
    borderRadius: 7,
    marginTop: 5,
  },
  listHead: { paddingVertical: 10, marginTop: 5 },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  textRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 11 },
  gameName: { fontSize: 15, fontWeight: '700' },
  pick: {
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
});
