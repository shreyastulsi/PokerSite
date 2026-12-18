import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, Text, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import type { Friend, GroupSummary, Me, TableSummary } from '@poker/protocol';
import { api } from '@/lib/api';
import { getItem } from '@/lib/storage';
import { useLoad } from '@/lib/hooks';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { PokerFloor, type FloorActions } from '@/components/PokerFloor';
import { FilterChoices, useLobbyFilters } from '@/components/TableBrowser';
import { RidgeBackdrop, room } from './FloorSurface';
import { Portraits } from './FloorTable';
import { StakeButton, FloorControls, Formats, FloorTab } from './FloorControls';
import { GamePreview } from '@/components/TableCard';
import { SeatLink } from '@/components/lake/LakeGame';
import { useTravel } from '@/components/lake/Camera';
import { Avatar, Banner, Button, Row, Txt } from '@/components/ui';
import {
  NO_FILTERS,
  activeFilterCount,
  filterTables,
  friendsByTable,
  stakeLabel,
  stakeKey,
  type LobbyFilters,
} from '@/lib/lobby';
import {
  availability,
  buyIn,
  floorGroups,
  mountainName,
  type FloorGroup,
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
  header: React.ReactNode;
  search: boolean;
  stopSearch: () => void;
  openPeople: () => void;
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
  current,
  currentTitle,
  preview,
}: {
  players: ReturnType<typeof playingFriends>;
  current?: string;
  currentTitle: string;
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
  const here = players.filter((p) => p.games.some((t) => stakeKey(t.config) === current));
  const others = players.filter((p) => !here.includes(p));
  return (
    <View testID="playing-grid">
      {[
        { entries: here, label: 'At ' + currentTitle },
        { entries: others, label: 'Other stakes' },
      ].map(({ entries, label }) => {
        if (!entries.length) return null;
        return (
          <View key={label} style={{ marginBottom: 14 }}>
            <Row style={{ marginVertical: 10 }}>
              <Txt variant="small" style={styles.free}>
                {label} {entries.length}
              </Txt>
              <View style={{ flex: 1, height: 1, backgroundColor: room.edge }} />
            </Row>
            <View style={styles.grid}>
              {entries.map(({ friend, games }) => {
                const t = games[0];
                const several = games.length > 1;
                const game = t.config.game === 'PLO4' ? 'PLO' : 'Hold’em';
                const info = several
                  ? games.length + ' games'
                  : stakeKey(t.config) === current
                    ? game
                    : stakeLabel(t.config);
                const seats = t.config.seats - t.seated;
                return (
                  <Pressable
                    key={friend.user.id}
                    testID={'playing-' + friend.user.username}
                    accessibilityRole="button"
                    accessibilityLabel={
                      friend.user.displayName +
                      ', ' +
                      info +
                      (several ? ', choose game' : ', preview ' + game + ' at ' + stakeLabel(t.config))
                    }
                    style={({ pressed }) => [styles.tile, { opacity: pressed ? 0.65 : 1 }]}
                    onPress={() => (several ? setPicked(friend.user.id) : preview(t))}
                  >
                    <Avatar user={friend.user} ring={room.edge} size={72} expression="happy" />
                    <Txt variant="small" numberOfLines={1} style={styles.free}>
                      {friend.user.displayName}
                    </Txt>
                    <Txt variant="tiny" tone="dim" numberOfLines={1}>
                      {info}
                    </Txt>
                    <Text maxFontSizeMultiplier={1.2} style={styles.seats}>
                      {several ? 'Choose game' : seats > 0 ? seats + ' open' : 'Full'}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

function StakesGrid({
  levels,
  groups,
  friends,
  current,
  pick,
  people,
}: {
  levels: FloorGroup[];
  groups: FloorGroup[];
  friends: Friend[];
  current?: string;
  pick: (key: string) => void;
  people: () => void;
}) {
  return (
    <View style={[styles.grid, { justifyContent: 'space-between' }]}>
      {levels.map((level) => {
        const games = groups.find((g) => g.key === level.key)?.games ?? [];
        const portraits = playingFriends(friends, games).map((p) => p.friend);
        const active = level.key === current;
        const color = active ? room.contrast : room.ink;
        const count = games.length;
        return (
          <Pressable
            key={level.key}
            testID={'jump-' + level.key}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled: !count }}
            disabled={!count}
            onPress={() => pick(level.key)}
            style={({ pressed }) => [
              styles.level,
              {
                backgroundColor: active ? room.accent : room.pale,
                opacity: !count ? 0.48 : pressed ? 0.75 : 1,
              },
            ]}
          >
            <Text style={[styles.seats, { color }]}>
              {mountainName(level.key)}
              {active ? ' ✓' : ''}
            </Text>
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              maxFontSizeMultiplier={1.25}
              style={{ fontWeight: '800', fontSize: 19, color }}
            >
              {level.title}
            </Text>
            <Row between gap={1} style={{ height: 26 }}>
              <Text adjustsFontSizeToFit numberOfLines={1} style={[styles.seats, { color, flexShrink: 1 }]}>
                {count} {count === 1 ? 'game' : 'games'}
              </Text>
              <Portraits friends={portraits} size={23} />
            </Row>
          </Pressable>
        );
      })}
      <Pressable
        accessibilityRole="button"
        onPress={people}
        style={[styles.level, { alignItems: 'center', justifyContent: 'center' }]}
      >
        <Icon name="social" color={room.ink} size={22} />
        <Txt variant="small">Friends grid</Txt>
      </Pressable>
    </View>
  );
}

export function FloorDirectory(props: Props) {
  const { layout, me, invite } = props;
  const controls = useLobbyFilters();
  const { filters } = controls;
  const [sheet, setSheet] = useState<'filter' | 'jump'>();
  const [range, setRange] = useState('');
  const [friendFilter, setFriendFilter] = useState<Pick<LobbyFilters, 'game' | 'openOnly'>>({
    game: null,
    openOnly: false,
  });
  const [draft, setDraft] = useState(filters);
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
  const applied = sheet === 'jump' ? draft : filters;
  const matches = useMemo(() => {
    const ref = /^#(\d+)$/.exec(filters.query.trim());
    const tables = ref ? all.filter((t) => numbers.get(t.id) === '#' + ref[1].padStart(2, '0')) : all;
    return filterTables(tables, { ...filters, query: ref ? '' : filters.query }, friendsAt);
  }, [all, filters, friendsAt, numbers]);
  const players = useMemo(
    () =>
      playingFriends(
        props.friends,
        all.filter(
          (t) =>
            (!friendFilter.game || friendFilter.game === t.config.game) &&
            (!friendFilter.openOnly || t.seated < t.config.seats),
        ),
      ),
    [props.friends, all, friendFilter],
  );
  const gridGroups = useMemo(
    () => (sheet === 'jump' ? floorGroups(filterTables(all, applied, friendsAt)) : []),
    [sheet, all, applied, friendsAt],
  );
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
    setFriendFilter({ game: null, openOnly: false });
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
  const group = groups.find((g) => g.key === current);
  const currentTitle = levels.find((g) => g.key === current)?.title ?? 'Stakes';
  const price = group?.ranges.find((r) => r.label === range)?.label ?? group?.ranges[0]?.label;
  const choose = () => {
    setDraft(filters);
    setSheet('jump');
  };
  const inList = layout === 'list';
  const previewing = !!(invite || watch);
  return (
    <>
      <View>
        <RidgeBackdrop level={current} animate={animate && actions.active} />
        {props.search ? (
          <Row style={{ height: 50, paddingHorizontal: 12, backgroundColor: room.paper }}>
            <Icon name="search" color={room.muted} size={18} />
            <TextInput
              autoFocus
              testID="table-search"
              accessibilityLabel="Search tables, groups or friends"
              value={filters.query}
              onChangeText={(query) => controls.change({ query })}
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="Search tables, groups or friends"
              placeholderTextColor={room.muted}
              style={styles.input}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              testID="search-close"
              hitSlop={8}
              onPress={() => {
                controls.change({ query: '' });
                Keyboard.dismiss();
                props.stopSearch();
              }}
            >
              <Txt variant="small">Cancel</Txt>
            </Pressable>
          </Row>
        ) : (
          props.header
        )}
        <StakeButton
          level={current}
          title={inList ? 'Stakes' : currentTitle}
          detail={inList ? 'Jump to blinds' : price ? price + ' buy-in' : 'Choose stakes'}
          choose={choose}
        />
      </View>
      <FloorControls
        filters={filters}
        change={controls.change}
        filterCount={activeFilterCount({ ...filters, friendsOnly: false })}
        playing={playingFriends(props.friends, matches).length}
        more={() => setSheet('filter')}
      />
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
          <Button kind="secondary" small label="Choose stakes" onPress={choose} />
        </View>
      ) : (
        <PokerFloor {...actions} level={current ?? groups[0].key} visit={visit} onRange={setRange} />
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
        visible={previewing || props.people || sheet === 'jump'}
        title={
          previewing
            ? (selected?.config.name ?? (invite ? 'Game invitation' : 'Table preview'))
            : sheet === 'jump'
              ? 'Choose stakes'
              : 'Friends playing'
        }
        onClose={close}
        onDismiss={() => {
          if (pendingJump.current) chooseLevel(pendingJump.current);
          pendingJump.current = undefined;
        }}
      >
        {!previewing && sheet === 'jump' ? (
          <>
            <Formats prefix="grid-" game={draft.game} change={(patch) => setDraft({ ...draft, ...patch })}>
              <FloorTab
                label="Friends"
                selected={draft.friendsOnly}
                onPress={() => setDraft({ ...draft, friendsOnly: !draft.friendsOnly })}
              />
            </Formats>
            <StakesGrid
              levels={levels}
              groups={gridGroups}
              current={current}
              friends={props.friends}
              people={() => {
                setSheet(undefined);
                props.openPeople();
              }}
              pick={(key) => {
                controls.change(draft);
                if (Platform.OS === 'web') pendingJump.current = key;
                else chooseLevel(key);
                close();
              }}
            />
            {!gridGroups.length && (
              <Button small kind="ghost" label="Clear filters" onPress={() => setDraft(NO_FILTERS)} />
            )}
          </>
        ) : props.people && !previewing ? (
          <>
            <Formats
              prefix="people-"
              game={friendFilter.game}
              change={(patch) => setFriendFilter({ ...friendFilter, ...patch })}
            >
              <FloorTab
                label="Open seats"
                selected={friendFilter.openOnly}
                onPress={() => setFriendFilter({ ...friendFilter, openOnly: !friendFilter.openOnly })}
              />
            </Formats>
            {players.length ? (
              <FriendsGrid
                players={players}
                current={current}
                currentTitle={currentTitle}
                preview={actions.preview}
              />
            ) : (
              <Txt tone="dim" center>
                No friends at matching tables right now.
              </Txt>
            )}
            <Button
              label="See friends by stakes"
              onPress={() => {
                setDraft({ ...NO_FILTERS, ...friendFilter, friendsOnly: true });
                setSheet('jump');
              }}
            />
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
  seats: { fontSize: 12, fontWeight: '600', color: room.ink },
  level: {
    width: '48.5%',
    padding: 11,
    minHeight: 94,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: room.edge,
    gap: 4,
  },
  free: { fontWeight: '700' },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-start', rowGap: 12 },
  tile: { width: '33.333%', alignItems: 'center', paddingHorizontal: 2, paddingVertical: 6, gap: 4 },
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
