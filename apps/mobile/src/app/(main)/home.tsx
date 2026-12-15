import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { BearPeek } from '@/components/Bear';
import { FriendsStrip } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { Logo, Sky } from '@/components/Logo';
import { WeatherThrough } from '@/components/Weather';
import { MyTableCard, TableCard } from '@/components/TableCard';
import { Banner, Button, Card, Chip, ChipRow, Empty, GlassFace, Input, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { NO_FILTERS, activeFilterCount, filterTables, friendsByTable, seatsLabel, stakeKey, stakeLabel, type LobbyFilters } from '@/lib/lobby';
import { getItem, setItem } from '@/lib/storage';
import { useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { colors, radius, space, themeName } from '@/theme';

const SAVED_FILTERS = 'lobbyFilters';

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const me = useStore((s) => s.me);
  const config = useStore((s) => s.config);
  const [filters, setFilters] = useState<LobbyFilters>(NO_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const tables = useLoad(() => api<TableSummary[]>('GET', '/tables'), []);
  const mine = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), []);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  // Friends sit down and get up, and tables fill, without this screen doing anything.
  usePoll(() => { void friends.reload(); void tables.reload(); void mine.reload(); }, 8000);
  // The small tables are only followed while this screen is the one in front.
  const [inFront, setInFront] = useState(false);
  useFocusEffect(useCallback(() => { setInFront(true); return () => setInFront(false); }, []));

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

  const friendsAt = useMemo(() => friendsByTable(friends.data ?? []), [friends.data]);
  const myTables = useMemo(() => (mine.data ?? []).map((t) => t.id), [mine.data]);
  // A table I am sitting at is shown once, under "Your tables".
  const shown = useMemo(() => filterTables(tables.data ?? [], filters, friendsAt).filter((t) => !myTables.includes(t.id)), [tables.data, filters, friendsAt, myTables]);
  if (!me) return null;

  const total = (tables.data ?? []).filter((t) => !myTables.includes(t.id)).length;
  const filterCount = activeFilterCount(filters);
  const narrowed = filterCount > 0 || filters.game !== null || filters.query.trim() !== '';
  const toggleStake = (key: string) => change({ stakes: filters.stakes.includes(key) ? filters.stakes.filter((k) => k !== key) : [...filters.stakes, key] });

  return (
    <Screen backdrop={<><Sky height={300} through /><WeatherThrough /></>}>
      <Row between>
        <Logo size={34} />
        <Row gap={space.sm}>
        {/* Day and night: one tap swaps the glacier for the northern lights and back. It shows where a tap takes you. */}
        <Pressable testID="theme-toggle" accessibilityRole="button" accessibilityLabel={themeName === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          hitSlop={6} onPress={() => void chooseTheme(themeName === 'dark' ? 'light' : 'dark')}
          style={({ pressed }) => [{ width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' }, pressed && { transform: [{ scale: 0.94 }] }]}>
          <GlassFace />
          <Icon name={themeName === 'dark' ? 'sun' : 'moon'} color={colors.text} size={18} strokeWidth={2.2} />
        </Pressable>
        <Pressable testID="balance-pill" accessibilityRole="button" accessibilityLabel={`Balance ${formatCents(me.balance)}`}
          onPress={() => router.replace('/wallet')}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 7, borderRadius: radius.pill, paddingLeft: 10, paddingRight: 14, minHeight: 38 }, pressed && { transform: [{ scale: 0.97 }] }]}>
          <GlassFace />
          {/* A chip, in the colour money always has. */}
          <View>
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Circle cx={10} cy={10} r={9} fill={colors.table.chip} />
              <Circle cx={10} cy={10} r={7.6} fill="none" stroke={colors.card.face} strokeWidth={2.8} strokeDasharray="3.4 4.56" />
              <Circle cx={10} cy={10} r={3.8} fill="none" stroke={colors.card.face} strokeWidth={1.2} />
            </Svg>
          </View>
          <Txt style={{ fontWeight: '800' }}>{formatCents(me.balance)}</Txt>
        </Pressable>
        </Row>
      </Row>
      <Row between style={{ alignItems: 'flex-end', marginTop: space.md }}>
        <View style={{ flex: 1, paddingBottom: space.sm }}>
          <Txt tone="dim">{greeting()},</Txt>
          <Txt variant="h1" numberOfLines={1}>{me.user.displayName}</Txt>
        </View>
        <BearPeek width={132} />
      </Row>

      {me.restrictions.suspended || !me.eligibility.canPlay ? (
        <View style={{ marginTop: space.lg }}>
          {me.restrictions.suspended ? (
            <Banner tone="negative" text={`Your account is suspended. ${me.restrictions.suspensionReason ?? ''} You can still view your wallet and contact support.`} />
          ) : (
            <Banner tone="warning" text={me.eligibility.reason ?? 'Confirm your location to sit at a table.'}
              action={{ label: 'Check', onPress: () => router.push('/location') }} />
          )}
        </View>
      ) : null}

      <FriendsStrip friends={friends.data ?? []} myTables={myTables} />

      {mine.data && mine.data.length > 0 ? (
        <Section title={mine.data.length === 1 ? 'Your table' : 'Your tables'}>
          {mine.data.map((t) => <MyTableCard key={t.id} table={t} friends={friendsAt.get(t.id)} live={inFront} />)}
        </Section>
      ) : null}

      <Section title="Open tables" right={<Txt variant="small" tone="dim">{narrowed ? `${shown.length} of ${total}` : `${total}`}</Txt>}>
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Input testID="table-search" value={filters.query} onChangeText={(query) => setFilters({ ...filters, query })}
              placeholder="Search tables or groups" autoCapitalize="none" autoCorrect={false} returnKeyType="search"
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

        <ChipRow>
          <Chip testID="game-all" label="All" selected={filters.game === null} onPress={() => change({ game: null })} />
          <Chip testID="game-NLH" label="Hold'em" selected={filters.game === 'NLH'} onPress={() => change({ game: 'NLH' })} />
          <Chip testID="game-PLO4" label="Omaha" selected={filters.game === 'PLO4'} onPress={() => change({ game: 'PLO4' })} />
        </ChipRow>

        {showFilters ? (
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
              <Chip testID="friends-only" label="Friends playing" selected={filters.friendsOnly} onPress={() => change({ friendsOnly: !filters.friendsOnly })} />
            </ChipRow>
            {filterCount > 0 ? (
              <Button small kind="ghost" testID="filters-clear" label="Clear filters" style={{ marginTop: space.sm, alignSelf: 'flex-start' }}
                onPress={() => change({ stakes: [], seats: null, openOnly: false, friendsOnly: false })} />
            ) : null}
          </Card>
        ) : null}

        <View style={{ marginTop: space.md }}>
          {tables.error ? <Banner tone="negative" text={tables.error} action={{ label: 'Retry', onPress: () => void tables.reload() }} /> : null}
          {tables.data && total === 0 ? <Empty text="No open tables right now. Start one with the + button below and invite your group." /> : null}
          {tables.data && total > 0 && shown.length === 0 ? (
            <View style={{ alignItems: 'center' }}>
              <Empty text="No tables match. Try other blinds or another game." />
              <Button small kind="secondary" label="Show all tables" onPress={() => { setFilters(NO_FILTERS); void setItem(SAVED_FILTERS, null); }} />
            </View>
          ) : null}
          {shown.map((t, index) => <TableCard key={t.id} table={t} friends={friendsAt.get(t.id)} />)}
        </View>
      </Section>

      <Section title="More">
        <Row gap={space.sm} wrap>
          <Button small kind="secondary" icon="cards" label="Hand history" onPress={() => router.push('/hands')} />
          <Button small kind="secondary" icon="group" label="Find groups" onPress={() => router.replace('/social?tab=groups')} />
        </Row>
      </Section>
    </Screen>
  );
}
