import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { FloorDirectory } from '@/components/FloorDirectory';
import { MyTableCard } from '@/components/TableCard';
import { FriendsStrip } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { Sheet } from '@/components/Sheet';
import { room } from '@/components/FloorSurface';
import { playingFriends } from '@/lib/floor';
import { getItem, setItem } from '@/lib/storage';
import { Banner, Button, Row, Screen } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { colors, space, themeName } from '@/theme';

export default function Home() {
  const me = useStore((s) => s.me);
  const tables = useLoad(() => api<TableSummary[]>('GET', '/tables'), []);
  const mine = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), []);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  // Friends sit down and get up, and tables fill, without this screen doing anything.
  usePoll(() => {
    void friends.reload();
    void tables.reload();
    void mine.reload();
  }, 8000);
  // The small tables are only followed while this screen is the one in front.
  const [inFront, setInFront] = useState(false);
  useFocusEffect(
    useCallback(() => {
      setInFront(true);
      return () => setInFront(false);
    }, []),
  );

  const myTables = useMemo(() => (mine.data ?? []).map((t) => t.id), [mine.data]);
  const { width, fontScale } = useWindowDimensions();
  const { invite, view } = useLocalSearchParams<{ invite?: string; view?: string }>();
  const [views, setViews] = useState(false);
  const [search, setSearch] = useState(false);
  const players = useMemo(
    () =>
      playingFriends(friends.data ?? [], [...(tables.data ?? []), ...(mine.data ?? [])]).map((p) => p.friend),
    [friends.data, tables.data, mine.data],
  );
  const [menu, setMenu] = useState(false);
  const [preference, setPreference] = useState<'list' | 'floor'>();
  const key = 'floorView.' + me?.user.id;
  useEffect(() => {
    let current = true;
    void getItem(key)
      .then((v) => {
        if (current) setPreference(v === 'list' ? 'list' : 'floor');
      })
      .catch(() => {
        if (current) setPreference('floor');
      });
    return () => {
      current = false;
    };
  }, [key]);
  if (!me || (preference === undefined && !view && !invite)) return null;
  const changeView = (next: 'floor' | 'list') => {
    if (invite || view) router.setParams({ invite: '', view: '' });
    setPreference(next);
    void setItem(key, next).catch(() => {});
  };
  const layout = view === 'list' ? 'list' : view ? 'floor' : (preference ?? 'floor');
  const more = (
    <>
      {menu && mine.data?.map((table) => <MyTableCard key={table.id} table={table} live={inFront} />)}
      <FriendsStrip friends={(friends.data ?? []).filter((f) => !f.playing)} myTables={myTables} />
      <Row wrap style={{ marginTop: space.lg }}>
        <Button
          small
          kind="secondary"
          icon="cards"
          label="Hand history"
          onPress={() => {
            setMenu(false);
            router.push('/hands');
          }}
        />
        <Button
          small
          kind="secondary"
          icon="group"
          label="Find groups"
          onPress={() => {
            setMenu(false);
            router.push('/people');
          }}
        />
      </Row>
    </>
  );

  const compact = width < 375 || fontScale > 1.2;
  const brand = (
    <Row between gap={2} style={{ paddingHorizontal: compact ? 10 : 16, height: 50 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Choose Floor or List view"
        onPress={() => setViews(true)}
        style={{ flexShrink: 1 }}
      >
        <Row gap={4} style={{ height: 44 }}>
          <Svg viewBox="0 0 32 22" width={26} height={20}>
            <Path
              d="M0 20 12 1l5 8 4-6 11 17H15l-3-5h5L12 7 4 20Zm19-8 3 5h4l-5-8Z"
              fill={room.night ? room.gold : room.ink}
            />
          </Svg>
          {width >= 350 && (
            <Text
              adjustsFontSizeToFit
              numberOfLines={1}
              style={{
                fontWeight: '700',
                color: room.ink,
                fontSize: 15.5,
                letterSpacing: -0.4,
                flexShrink: 1,
              }}
            >
              Polar Poker
            </Text>
          )}
          <View style={{ transform: [{ rotate: '90deg' }] }}>
            <Icon name="go" color={room.ink} size={12} />
          </View>
        </Row>
      </Pressable>
      <Row gap={0}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={players.length + ' friends playing. Friends and more'}
          testID="lake-people"
          onPress={() => setMenu(true)}
        >
          <Row gap={3} style={{ height: 44, minWidth: 38, justifyContent: 'center' }}>
            {players.length ? (
              <>
                <Icon name="social" color={room.ink} size={17} />
                <Text
                  maxFontSizeMultiplier={1.2}
                  style={{ fontSize: 12, color: room.ink, fontWeight: '700' }}
                >
                  {players.length}
                </Text>
              </>
            ) : (
              <Icon name="social" color={room.ink} size={19} />
            )}
          </Row>
        </Pressable>
        {/* Day and night: one tap swaps the glacier for the northern lights and back. It shows where a tap takes you. */}
        <Pressable
          testID="theme-toggle"
          accessibilityRole="button"
          accessibilityLabel={themeName === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          onPress={() => void chooseTheme(themeName === 'dark' ? 'light' : 'dark')}
          style={({ pressed }) => [
            { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
        >
          <Icon name={themeName === 'dark' ? 'sun' : 'moon'} color={room.ink} size={18} strokeWidth={2.2} />
        </Pressable>
        <Pressable
          testID="open-search"
          accessibilityRole="button"
          accessibilityLabel="Search tables"
          onPress={() => setSearch(true)}
          style={{ width: 34, height: 44, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon name="search" color={room.ink} size={18} />
        </Pressable>
        <Pressable
          testID="balance-pill"
          accessibilityRole="button"
          accessibilityLabel={`Balance ${formatCents(me.balance)}`}
          onPress={() => router.replace('/wallet')}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingLeft: 4 }}
        >
          {/* A chip, in the colour money always has. */}
          <View>
            <Svg width={18} height={18} viewBox="0 0 20 20">
              <Circle cx={10} cy={10} r={9} fill={colors.table.chip} />
              <Circle
                cx={10}
                cy={10}
                r={7.6}
                fill="none"
                stroke={colors.card.face}
                strokeWidth={2.8}
                strokeDasharray="3.4 4.56"
              />
              <Circle cx={10} cy={10} r={3.8} fill="none" stroke={colors.card.face} strokeWidth={1.2} />
            </Svg>
          </View>
          <Text
            maxFontSizeMultiplier={1.15}
            adjustsFontSizeToFit
            numberOfLines={1}
            style={{ maxWidth: compact ? 72 : 91, fontSize: 12.5, fontWeight: '700', color: room.ink }}
          >
            {formatCents(me.balance)}
          </Text>
        </Pressable>
      </Row>
    </Row>
  );
  return (
    <Screen
      scroll={false}
      padded={false}
      backdrop={<View style={[StyleSheet.absoluteFill, { backgroundColor: room.paper }]} />}
    >
      <Sheet visible={views} title="Browse tables" onClose={() => setViews(false)}>
        <Row>
          {(['floor', 'list'] as const).map((mode) => (
            <Button
              key={mode}
              testID={'tables-' + mode}
              icon={mode === 'floor' ? 'play' : 'menu'}
              label={mode === 'floor' ? 'Floor' : 'List'}
              kind={mode === layout ? 'primary' : 'secondary'}
              style={{ flex: 1 }}
              onPress={() => {
                setViews(false);
                changeView(mode);
              }}
            />
          ))}
        </Row>
      </Sheet>
      {me.restrictions.suspended || !me.eligibility.canPlay ? (
        <View style={{ marginHorizontal: space.md }}>
          {me.restrictions.suspended ? (
            <Banner
              tone="negative"
              text={`Your account is suspended. ${me.restrictions.suspensionReason ?? ''} You can still view your wallet and contact support.`}
            />
          ) : (
            <Banner
              tone="warning"
              text={me.eligibility.reason ?? 'Confirm your location to sit at a table.'}
              action={{ label: 'Check', onPress: () => router.push('/location') }}
            />
          )}
        </View>
      ) : null}

      <FloorDirectory
        layout={layout}
        header={brand}
        search={search}
        stopSearch={() => setSearch(false)}
        openPeople={() => setMenu(true)}
        me={me}
        invite={invite}
        clearInvite={() => router.setParams({ invite: '' })}
        active={inFront}
        people={menu}
        closePeople={() => setMenu(false)}
        more={more}
        tables={tables.data}
        mine={mine.data ?? []}
        friends={friends.data ?? []}
        error={tables.error}
        retry={() => void tables.reload()}
      />
    </Screen>
  );
}
