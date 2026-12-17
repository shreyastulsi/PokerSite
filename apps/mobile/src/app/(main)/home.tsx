import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { MountainHorizon } from '@/components/MountainHorizon';
import { FriendsStrip } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { Logo, LogoMark } from '@/components/Logo';
import { WeatherThrough } from '@/components/Weather';
import { Lake } from '@/components/lake/Lake';
import { Sheet } from '@/components/Sheet';
import { getItem, setItem } from '@/lib/storage';
import { TableBrowser, useLobbyFilters } from '@/components/TableBrowser';
import { MyTableCard } from '@/components/TableCard';
import { Banner, Button, GlassFace, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { friendsByTable } from '@/lib/lobby';
import { useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { colors, radius, space, themeName } from '@/theme';

export default function Home() {
  const me = useStore((s) => s.me);
  const tables = useLoad(() => api<TableSummary[]>('GET', '/tables'), []);
  const mine = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), []);
  const friends = useLoad(() => api<Friend[]>('GET', '/friends'), []);
  // Friends sit down and get up, and tables fill, without this screen doing anything.
  usePoll(() => { void friends.reload(); void tables.reload(); void mine.reload(); }, 8000);
  // The small tables are only followed while this screen is the one in front.
  const [inFront, setInFront] = useState(false);
  useFocusEffect(useCallback(() => { setInFront(true); return () => setInFront(false); }, []));

  const friendsAt = useMemo(() => friendsByTable(friends.data ?? []), [friends.data]);
  const myTables = useMemo(() => (mine.data ?? []).map((t) => t.id), [mine.data]);
  const controls = useLobbyFilters();
  const { width, fontScale } = useWindowDimensions();
  const { invite, view } = useLocalSearchParams<{ invite?: string; view?: string }>();
  const [menu, setMenu] = useState(false);
  const [preference, setPreference] = useState<'list' | 'grid'>();
  const key = 'lobbyView.' + me?.user.id;
  useEffect(() => {
    let current = true;
    void getItem(key).then((v) => { if (current) setPreference(v === 'grid' ? 'grid' : 'list'); }).catch(() => { if (current) setPreference('list'); });
    return () => { current = false; };
  }, [key]);
  if (!me || (preference === undefined && !view && !invite)) return null;
  const changeView = (next: 'grid' | 'list') => {
    if (invite || view) router.setParams({ invite: '', view: '' });
    setPreference(next);
    void setItem(key, next).catch(() => {});
  };
  const lake = !!invite || view === 'lake';
  const layout = view === 'grid' || view === 'list' ? view : preference ?? 'list';
  const more = (
    <Sheet visible={menu} title="Friends & more" onClose={() => setMenu(false)}>
      <FriendsStrip friends={friends.data ?? []} myTables={myTables} />
      <Row wrap style={{ marginTop: space.lg }}>
        <Button small kind="secondary" icon="cards" label="Hand history" onPress={() => { setMenu(false); router.push('/hands'); }} />
        <Button small kind="secondary" icon="group" label="Find groups" onPress={() => { setMenu(false); router.push('/people'); }} />
        {!lake && <Button small kind="secondary" icon="play" label="Lake view" testID="open-lake" onPress={() => { setMenu(false); router.setParams({ view: 'lake' }); }} />}
      </Row>
    </Sheet>
  );

  const glacier = themeName === 'light';
  const brand = (
      <Row between>
        {width < 380 || fontScale > 1.13 || me.balance >= 10000000 ? <LogoMark size={30} /> : <Logo size={29} />}
        <Row gap={4}>
        <Pressable accessibilityRole="button" accessibilityLabel="Friends and more" testID="lake-people" hitSlop={6} onPress={() => setMenu(true)} style={{ padding: 9, borderRadius: 19 }}>
          <GlassFace />
          <Icon name="social" color={colors.text} size={20} />
        </Pressable>
        {/* Day and night: one tap swaps the glacier for the northern lights and back. It shows where a tap takes you. */}
        <Pressable testID="theme-toggle" accessibilityRole="button" accessibilityLabel={themeName === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'}
          hitSlop={6} onPress={() => void chooseTheme(themeName === 'dark' ? 'light' : 'dark')}
          style={({ pressed }) => [{ width: 38, height: 38, borderRadius: 19, backgroundColor: lake ? (glacier ? '#DFF1F5' : '#163341') : undefined, alignItems: 'center', justifyContent: 'center' }, pressed && { transform: [{ scale: 0.94 }] }]}>
          {!lake && <GlassFace />}
          <Icon name={themeName === 'dark' ? 'sun' : 'moon'} color={colors.text} size={18} strokeWidth={2.2} />
        </Pressable>
        <Pressable testID="balance-pill" accessibilityRole="button" accessibilityLabel={`Balance ${formatCents(me.balance)}`}
          onPress={() => router.replace('/wallet')}
          style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, paddingLeft: 10, paddingRight: 12, minHeight: lake ? 36 : 38 },
            lake && { borderRadius: 14, marginLeft: 3, backgroundColor: glacier ? '#073B46' : '#153341',
              borderWidth: 1, borderColor: glacier ? '#073B46' : '#305462' }, pressed && { transform: [{ scale: 0.97 }] }]}>
          {!lake && <GlassFace />}
          {/* A chip, in the colour money always has. */}
          <View>
            <Svg width={20} height={20} viewBox="0 0 20 20">
              <Circle cx={10} cy={10} r={9} fill={colors.table.chip} />
              <Circle cx={10} cy={10} r={7.6} fill="none" stroke={colors.card.face} strokeWidth={2.8} strokeDasharray="3.4 4.56" />
              <Circle cx={10} cy={10} r={3.8} fill="none" stroke={colors.card.face} strokeWidth={1.2} />
            </Svg>
          </View>
          <Txt style={lake ? { color: '#F1FBFD', fontSize: 14, fontWeight: '700' } : { fontWeight: '800' }}>{formatCents(me.balance)}</Txt>
        </Pressable>
        </Row>
      </Row>
  );
  if (lake) return (
    <>
      <Lake key={me.user.id} me={me} tables={tables.data} friends={friends.data ?? []} mine={mine.data ?? []}
        error={tables.error} retry={tables.reload} controls={controls} active={inFront && !menu}
        list={() => changeView('list')} invited={invite} clearInvite={() => router.setParams({ invite: '', view: 'lake' })}
        header={<View style={{ paddingHorizontal: 14, paddingVertical: 5 }}>{brand}</View>} />
      {more}
    </>
  );
  return (
    <Screen backdrop={<WeatherThrough />}>
      {brand}
      <MountainHorizon />
      {more}
      {me.restrictions.suspended || !me.eligibility.canPlay ? (
        <View style={{ marginTop: space.xs }}>
          {me.restrictions.suspended ? (
            <Banner tone="negative" text={`Your account is suspended. ${me.restrictions.suspensionReason ?? ''} You can still view your wallet and contact support.`} />
          ) : (
            <Banner tone="warning" text={me.eligibility.reason ?? 'Confirm your location to sit at a table.'}
              action={{ label: 'Check', onPress: () => router.push('/location') }} />
          )}
        </View>
      ) : null}

      {mine.data && mine.data.length > 0 ? (
        <Section title={mine.data.length === 1 ? 'Your table' : 'Your tables'}>
          {mine.data.map((t) => <MyTableCard key={t.id} table={t} friends={friendsAt.get(t.id)} live={inFront && !menu} />)}
        </Section>
      ) : null}

      <TableBrowser controls={controls} layout={layout} changeLayout={changeView} tables={tables.data} error={tables.error}
        onRetry={() => void tables.reload()} friends={friends.data ?? []} exclude={myTables} />
    </Screen>
  );
}
