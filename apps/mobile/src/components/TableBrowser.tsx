import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import type { Friend, TableSummary } from '@poker/protocol';
import { Icon } from '@/components/Icons';
import { TableGrid } from '@/components/TableGrid';
import { TableCard } from '@/components/TableCard';
import { Avatar, Banner, Button, Card, Chip, ChipRow, Empty, GlassFace, Input, Row, Section, Txt } from '@/components/ui';
import { NO_FILTERS, activeFilterCount, filterTables, friendTables, friendsByTable, seatsLabel, sortFriends, stakeKey, stakeLabel, type LobbyFilters } from '@/lib/lobby';
import { getItem, setItem } from '@/lib/storage';
import { useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

const SAVED_FILTERS = 'lobbyFilters';

export function useLobbyFilters() {
  const [filters, setFilters] = useState<LobbyFilters>(NO_FILTERS);
  // The blinds, table size and seat filters are a standing preference, so they are remembered. The search box is not.
  useEffect(() => {
    void getItem(SAVED_FILTERS).then((raw) => {
      if (!raw) return;
      try { setFilters({ ...NO_FILTERS, ...(JSON.parse(raw) as Partial<LobbyFilters>), query: '' }); } catch { /* an old or damaged value */ }
    });
  }, []);
  const change = (patch: Partial<LobbyFilters>) => {
    const next = { ...filters, ...patch };
    setFilters(next);
    void setItem(SAVED_FILTERS, JSON.stringify({ ...next, query: '' }));
  };
  return { filters, change, clear: () => change(NO_FILTERS) };
}

export type LobbyControls = ReturnType<typeof useLobbyFilters>;

export function FilterChoices({ controls, expanded, advanced = false }: { controls: LobbyControls; expanded: boolean; advanced?: boolean }) {
  const config = useStore((s) => s.config);
  const { filters, change } = controls;
  const filterCount = activeFilterCount(advanced ? {...filters, friendsOnly:false} : filters);
  const toggleStake = (key: string) => change({ stakes: filters.stakes.includes(key) ? filters.stakes.filter((k) => k !== key) : [...filters.stakes, key] });
  return (
    <>
      {!advanced && <ChipRow>
        <Chip testID="game-all" label="All" selected={filters.game === null} onPress={() => change({ game: null })} />
        <Chip testID="game-NLH" label="Hold'em" selected={filters.game === 'NLH'} onPress={() => change({ game: 'NLH' })} />
        <Chip testID="game-PLO4" label="PLO · Omaha" selected={filters.game === 'PLO4'} onPress={() => change({ game: 'PLO4' })} />
      </ChipRow>}
      {expanded ? (
        <Card testID="filters-panel" style={{ marginTop: space.md }}>
          <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>Blinds</Txt>
          <ChipRow>
            <Chip testID="stake-any" label="Any" selected={filters.stakes.length === 0} onPress={() => change({ stakes: [] })} />
            {(config?.stakes ?? []).map((stake) => (
              <Chip key={stakeKey(stake)} testID={`stake-${stakeKey(stake)}`} label={stakeLabel(stake)}
                selected={filters.stakes.includes(stakeKey(stake))} onPress={() => toggleStake(stakeKey(stake))} />
            ))}
          </ChipRow>
          <Txt variant="small" tone="dim" style={{ marginTop: space.md, marginBottom: space.sm }}>Table size</Txt>
          <ChipRow>
            <Chip testID="seats-any" label="Any" selected={filters.seats === null} onPress={() => change({ seats: null })} />
            {(config?.seatOptions ?? []).map((seats) => (
              <Chip key={seats} testID={`seats-${seats}`} label={seatsLabel(seats)} selected={filters.seats === seats} onPress={() => change({ seats })} />
            ))}
          </ChipRow>
          <Txt variant="small" tone="dim" style={{ marginTop: space.md, marginBottom: space.sm }}>Show only</Txt>
          <ChipRow>
            <Chip testID="open-only" label="Open seats" selected={filters.openOnly} onPress={() => change({ openOnly: !filters.openOnly })} />
            {!advanced && <Chip testID="friends-only" label="Friends playing" selected={filters.friendsOnly} onPress={() => change({ friendsOnly: !filters.friendsOnly })} />}
          </ChipRow>
          {filterCount > 0 ? (
            <Button small kind="ghost" testID="filters-clear" label="Clear filters" style={{ marginTop: space.sm, alignSelf: 'flex-start' }}
              onPress={() => change({ stakes: [], seats: null, openOnly: false, friendsOnly: advanced && filters.friendsOnly })} />
          ) : null}
        </Card>
      ) : null}
    </>
  );
}

/**
 * The tables to choose from, the same wherever a table is chosen: the home screen, and the menu
 * that adds a table while you are playing. A search box, the game, the filters (blinds, table
 * size, open seats, friends playing), and each table as the same card with its live preview.
 *
 * `friendFaces` puts the friends who are at a table in a row above the list; a tap on a face
 * shows only that friend's tables. The home screen has its own, fuller friends row and leaves it out.
 */
export function TableBrowser(props: {
  tables: TableSummary[] | null; error?: string | null; onRetry?: () => void; friends: Friend[];
  /** Tables I already sit at: never offered again. */
  exclude: string[];
  /** What choosing a table does. Left out, the table opens. */
  onOpen?: (table: TableSummary) => void;
  friendFaces?: boolean; title?: string; empty?: string;
  controls?: LobbyControls;
  layout?: 'list' | 'grid';
  changeLayout?: (next: 'list' | 'grid') => void;
}) {
  return props.controls ? <Browser {...props} controls={props.controls} /> : <StandaloneBrowser {...props} />;
}

type BrowserProps = Parameters<typeof TableBrowser>[0];
function StandaloneBrowser(props: BrowserProps) {
  const controls = useLobbyFilters();
  return <Browser {...props} controls={controls} />;
}

function Browser(props: BrowserProps & { controls: LobbyControls }) {
  const { filters } = props.controls;
  const { width, fontScale } = useWindowDimensions();
  const [showFilters, setShowFilters] = useState(false);
  const [friendId, setFriendId] = useState<string | null>(null);

  const friendsAt = useMemo(() => friendsByTable(props.friends), [props.friends]);
  const offered = useMemo(() => (props.tables ?? []).filter((t) => t.status === 'open' && !props.exclude.includes(t.id)), [props.tables, props.exclude]);
  // Friends at a table I could add, most reachable first.
  const faces = useMemo(
    () => (props.friendFaces ? sortFriends(props.friends).filter((f) => friendTables(f).some((at) => offered.some((t) => t.id === at.tableId))) : []),
    [props.friendFaces, props.friends, offered],
  );
  const picked = faces.find((f) => f.user.id === friendId) ?? null;
  const shown = useMemo(
    () => filterTables(offered, filters, friendsAt).filter((t) => !picked || (friendsAt.get(t.id) ?? []).some((f) => f.user.id === picked.user.id)),
    [offered, filters, friendsAt, picked],
  );

  const total = offered.length;
  const filterCount = activeFilterCount(filters);
  const narrowed = filterCount > 0 || filters.game !== null || filters.query.trim() !== '' || picked !== null;

  const count = narrowed ? `${shown.length} of ${total}` : `${total}`;
  const picker = props.changeLayout ? (
    <Row gap={2} style={{ backgroundColor: colors.surface, borderRadius: radius.md, padding: 3, borderWidth: 1, borderColor: colors.border }}>
      {(['list', 'grid'] as const).map(mode => {
        const selected = props.layout === mode;
        const label = mode === 'list' ? 'List' : 'Grid';
        return (
          <Pressable key={mode} testID={'tables-' + mode} accessibilityRole="button" accessibilityLabel={label + ' view'}
            accessibilityState={{ selected }} onPress={() => props.changeLayout?.(mode)}
            style={{ minHeight: 36, paddingHorizontal: 10, borderRadius: radius.sm, flexDirection: 'row', alignItems: 'center',
              gap: 4, backgroundColor: selected ? colors.accent : 'transparent' }}>
            <Icon name={mode === 'list' ? 'menu' : 'grid'} size={16} color={selected ? colors.onAccent : colors.textDim} />
            <Txt variant="small" style={{ fontWeight: '700', color: selected ? colors.onAccent : colors.textDim }}>{label}</Txt>
          </Pressable>
        );
      })}
    </Row>
  ) : <Txt variant="small" tone="dim">{count}</Txt>;

  return (
    <>
      {faces.length > 0 ? (
        <View testID="browser-friends">
          <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>Friends playing now</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingBottom: space.xs }}>
            {faces.map((f) => {
              const on = picked?.user.id === f.user.id;
              return (
                <Pressable key={f.user.id} testID={`browser-friend-${f.user.username}`} accessibilityRole="button" accessibilityState={{ selected: on }}
                  accessibilityLabel={`${f.user.displayName}: show their tables`} onPress={() => setFriendId(on ? null : f.user.id)} style={{ width: 64, alignItems: 'center' }}>
                  <Avatar user={f.user} size={52} ring={on ? colors.accent : undefined} />
                  <Txt variant="tiny" numberOfLines={1} style={{ marginTop: 4, fontWeight: on ? '800' : '600' }} tone={on ? 'accent' : 'default'}>{f.user.displayName.split(' ')[0]}</Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <Section title={props.changeLayout ? 'Tables · ' + count : props.title ?? 'Open tables'} right={picker}>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Input testID="table-search" value={filters.query} onChangeText={(query) => props.controls.change({ query })}
              accessibilityLabel="Search tables or groups" placeholder={width / fontScale < 365 ? "Search" : "Search tables or groups"} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
              style={{ borderRadius: radius.pill, paddingHorizontal: space.lg }} />
          </View>
          <Pressable testID="filters-toggle" accessibilityRole="button" accessibilityState={{ expanded: showFilters }}
            accessibilityLabel={filterCount > 0 ? `Filters, ${filterCount} on` : 'Filters'} onPress={() => setShowFilters(!showFilters)}
            style={({ pressed }) => [
              { minHeight: 48, paddingHorizontal: space.lg, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: space.xs },
              pressed && { transform: [{ scale: 0.97 }] },
            ]}>
            <GlassFace lit={filterCount > 0 || showFilters} />
            <Icon name="filter" size={18} color={filterCount > 0 || showFilters ? colors.accent : colors.text} />
            <Txt variant="small" tone={filterCount > 0 || showFilters ? 'accent' : 'default'} style={{ fontWeight: '700' }}>
              {filterCount > 0 ? `Filters · ${filterCount}` : 'Filters'}
            </Txt>
          </Pressable>
        </Row>

        <FilterChoices controls={props.controls} expanded={showFilters} />

        <View style={{ marginTop: space.md }}>
          {props.error ? <Banner tone="negative" text={props.error} action={props.onRetry ? { label: 'Retry', onPress: props.onRetry } : undefined} /> : null}
          {props.tables && total === 0 ? <Empty text={props.empty ?? 'No open tables right now. Start one with the + button below and invite your group.'} /> : null}
          {props.tables && total > 0 && shown.length === 0 ? (
            <View style={{ alignItems: 'center' }}>
              <Empty text="No tables match. Try other blinds or another game." />
              <Button small kind="secondary" label="Show all tables" onPress={() => { props.controls.clear(); setFriendId(null); }} />
            </View>
          ) : null}
          {props.layout === 'grid' ? <TableGrid tables={shown} friendsAt={friendsAt} /> : shown.map((t) => <TableCard key={t.id} table={t} friends={friendsAt.get(t.id)} onOpen={props.onOpen ? () => props.onOpen!(t) : undefined} />)}
        </View>
      </Section>
    </>
  );
}
