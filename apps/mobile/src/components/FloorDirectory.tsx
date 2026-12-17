import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import type { Friend, Me, TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { PokerFloor, type FloorActions } from '@/components/PokerFloor';
import { FilterChoices, useLobbyFilters } from '@/components/TableBrowser';
import { LakeGame, SeatLink } from '@/components/lake/LakeGame';
import { useTravel } from '@/components/lake/Camera';
import { Banner, Button, Row, Txt } from '@/components/ui';
import { activeFilterCount, filterTables, friendsByTable, type LobbyFilters } from '@/lib/lobby';
import { availability, buyIn, floorGroups, floorNumbers, formatLabel, gameName } from '@/lib/floor';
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

function filterLabel(filters: LobbyFilters) {
  const count = activeFilterCount(filters) + Number(filters.game !== null);
  return count ? 'Filters, ' + count + ' active' : 'Filters';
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
    return filterTables(tables, { ...filters, query: ref ? '' : filters.query, friendsOnly: false }, friendsAt);
  }, [all, filters, friendsAt, numbers]);
  const withFriends = useMemo(() => matches.filter((t) => friendsAt.has(t.id)), [matches, friendsAt]);
  const groups = useMemo(
    () => floorGroups(filters.friendsOnly ? withFriends : matches),
    [filters.friendsOnly, withFriends, matches],
  );
  const count = groups.reduce((n, g) => n + g.games.length, 0);
  const selected = all.find((t) => t.id === (invite || watch));
  const close = () => {
    setWatch(undefined);
    if (invite) props.clearInvite();
  };
  const actions = {
    groups,
    friendsAt,
    numbers,
    mine,
    jump,
    animate,
    open: (t: TableSummary) => router.push(`/table/${t.id}`),
    preview: (t: TableSummary) => setWatch(t.id),
  };
  const filtering = activeFilterCount(filters) > Number(filters.friendsOnly) || filters.game !== null;
  const compact = width / fontScale < (layout === 'list' ? 430 : 370);
  const showFriendLabel = layout === 'floor' || width / fontScale >= 370;
  const friendColor = filters.friendsOnly ? colors.onAccent : colors.text;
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
        <Row gap={0}>
          <Pressable
            testID="friends-playing"
            accessibilityRole="button"
            accessibilityLabel={`Friends playing, ${withFriends.length} matching games`}
            accessibilityState={{ selected: filters.friendsOnly }}
            style={[
              styles.mode,
              { paddingHorizontal: compact ? 6 : 9, minHeight: 40 },
              filters.friendsOnly && { backgroundColor: colors.accent },
            ]}
            onPress={() => controls.change({ friendsOnly: !filters.friendsOnly })}
          >
            {(!compact || layout === 'floor' || !showFriendLabel) && (
              <Icon name="social" size={17} color={friendColor} />
            )}
            {showFriendLabel && (
              <Txt variant="small" style={{ fontWeight: '700', color: friendColor }}>
                Friends
              </Txt>
            )}
            {withFriends.length > 0 && (
              <Txt
                variant="small"
                style={{ fontWeight: '800', color: filters.friendsOnly ? friendColor : colors.accent }}
              >
                {withFriends.length}
              </Txt>
            )}
          </Pressable>
          {layout === 'list' && (
            <Pressable
              testID="jump-stakes"
              accessibilityRole="button"
              accessibilityLabel="Jump to stakes"
              disabled={!count}
              style={[styles.mode, compact && { paddingHorizontal: 5 }]}
              onPress={() => setSheet('jump')}
            >
              <Txt variant="small" style={styles.free}>
                Stakes ⌄
              </Txt>
            </Pressable>
          )}
          <Pressable
            testID="find-tables"
            accessibilityLabel="Search tables, groups or friends"
            accessibilityRole="button"
            style={styles.icon}
            onPress={() => setSearch(!search)}
          >
            <Icon name="search" color={search || filters.query ? colors.accent : colors.text} size={20} />
          </Pressable>
          <Pressable
            testID="filters-toggle"
            accessibilityLabel={filterLabel(filters)}
            accessibilityRole="button"
            style={styles.icon}
            onPress={() => setSheet('filter')}
          >
            <Icon name="filter" color={filtering ? colors.accent : colors.text} size={20} />
            {filtering && <View style={styles.dot} />}
          </Pressable>
        </Row>
      </Row>
      {(search || filters.query.length > 0) && (
        <Row style={styles.search}>
          <TextInput
            testID="table-search"
            accessibilityLabel="Search tables, groups or friends"
            autoFocus={search}
            value={filters.query}
            onChangeText={(query) => controls.change({ query })}
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="Tables, groups or friends"
            placeholderTextColor={colors.textFaint}
            style={styles.input}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            testID="search-close"
            style={styles.icon}
            onPress={() => {
              controls.change({ query: '' });
              setSearch(false);
            }}
          >
            <Txt variant="h2">×</Txt>
          </Pressable>
        </Row>
      )}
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
              label={filters.friendsOnly ? 'Turn off Friends filter' : all.length ? 'Clear filters' : 'New table'}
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
      ) : (
        <PokerFloor {...actions} choose={() => setSheet('jump')} />
      )}
      {props.mine.length > 0 && (
        <Row gap={5} style={styles.dock}>
          {props.mine.map((t) => (
            <SeatLink key={t.id} table={t} active={props.active} />
          ))}
        </Row>
      )}
      <Sheet visible={sheet === 'filter'} title="Filter tables" onClose={() => setSheet(undefined)}>
        <FilterChoices controls={controls} expanded />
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
          if (pendingJump.current) setJump({ key: pendingJump.current });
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
              else setJump({ key: g.key });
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
      <Sheet visible={!!(invite || watch)} title={invite ? 'Game invitation' : 'Table preview'} onClose={close}>
        {selected ? (
          <LakeGame
            key={selected.id}
            table={selected}
            width={Math.min(width - 56, 390)}
            friends={new Set(props.friends.map((f) => f.user.id))}
            me={me}
            focused
            animate={animate}
            active={props.active}
            onClose={close}
            onSelect={() => {}}
            mine={mine.has(selected.id)}
          />
        ) : (
          <Txt center>{props.tables ? 'This game is closed or requires club access.' : 'Opening table…'}</Txt>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  tools: { paddingHorizontal: 12, paddingBottom: 9, flexWrap: 'wrap' },
  switcher: {
    padding: 3,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  mode: {
    minHeight: 36,
    paddingHorizontal: 11,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    flexDirection: 'row',
  },
  free: { fontWeight: '700' },
  icon: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute',
    top: 7,
    right: 6,
    width: 7,
    height: 7,
    borderRadius: 5,
    backgroundColor: colors.accent,
  },
  search: {
    marginHorizontal: 12,
    marginBottom: 8,
    paddingLeft: 12,
    borderRadius: 14,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  input: { flex: 1, height: 42, fontSize: 15, color: colors.text },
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
  pick: { paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
});
