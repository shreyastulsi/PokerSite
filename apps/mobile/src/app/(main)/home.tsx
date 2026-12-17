import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { FloorDirectory } from '@/components/FloorDirectory';
import { MyTableCard } from '@/components/TableCard';
import { FriendsStrip } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { Logo, LogoMark } from '@/components/Logo';
import { WeatherThrough } from '@/components/Weather';
import { getItem, setItem } from '@/lib/storage';
import { Banner, Button, GlassFace, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { colors, radius, space, themeName } from '@/theme';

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

  const brand = (
    <Row between>
      {width < 380 || fontScale > 1.13 || me.balance >= 10000000 ? (
        <LogoMark size={30} />
      ) : (
        <Logo size={29} />
      )}
      <Row gap={4}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Friends and more"
          testID="lake-people"
          hitSlop={6}
          onPress={() => setMenu(true)}
          style={{ padding: 9, borderRadius: 19 }}
        >
          <GlassFace />
          <Icon name="social" color={colors.text} size={20} />
        </Pressable>
        {/* Day and night: one tap swaps the glacier for the northern lights and back. It shows where a tap takes you. */}
        <Pressable
          testID="theme-toggle"
          accessibilityRole="button"
          accessibilityLabel={themeName === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          hitSlop={6}
          onPress={() => void chooseTheme(themeName === 'dark' ? 'light' : 'dark')}
          style={({ pressed }) => [
            { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
            pressed && { transform: [{ scale: 0.94 }] },
          ]}
        >
          <GlassFace />
          <Icon
            name={themeName === 'dark' ? 'sun' : 'moon'}
            color={colors.text}
            size={18}
            strokeWidth={2.2}
          />
        </Pressable>
        <Pressable
          testID="balance-pill"
          accessibilityRole="button"
          accessibilityLabel={`Balance ${formatCents(me.balance)}`}
          onPress={() => router.replace('/wallet')}
          style={({ pressed }) => [
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              borderRadius: radius.pill,
              paddingLeft: 10,
              paddingRight: 12,
              minHeight: 38,
            },
            pressed && { transform: [{ scale: 0.97 }] },
          ]}
        >
          <GlassFace />
          {/* A chip, in the colour money always has. */}
          <View>
            <Svg width={20} height={20} viewBox="0 0 20 20">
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
          <Txt style={{ fontWeight: '800', color: themeName === 'dark' ? colors.positive : colors.text }}>
            {formatCents(me.balance)}
          </Txt>
        </Pressable>
      </Row>
    </Row>
  );
  return (
    <Screen scroll={false} padded={false} backdrop={<WeatherThrough />}>
      <View style={{ paddingHorizontal: 14, paddingVertical: 9 }}>{brand}</View>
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
        change={changeView}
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
