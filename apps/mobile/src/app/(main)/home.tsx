import { useCallback, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import type { Friend, TableSummary } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { BearPeek } from '@/components/Bear';
import { CrevasseBackdrop } from '@/components/CrevasseBackdrop';
import { FriendsStrip } from '@/components/FriendsStrip';
import { Icon } from '@/components/Icons';
import { LakeTop, LakeTrail, LakeWhole, lakeLook } from '@/components/LakeMocks';
import { Logo } from '@/components/Logo';
import { WeatherThrough } from '@/components/Weather';
import { TableBrowser } from '@/components/TableBrowser';
import { MyTableCard } from '@/components/TableCard';
import { Banner, Button, GlassFace, Row, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useLoad, usePoll } from '@/lib/hooks';
import { friendsByTable } from '@/lib/lobby';
import { useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { colors, radius, space, themeName } from '@/theme';

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 5 ? 'Up late' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
}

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
  if (!me) return null;

  const glacier = themeName === 'light';
  // MOCKS ONLY: Home as a frozen lake.
  const lake = lakeLook();
  const lakeProps = { tables: tables.data ?? [], mine: mine.data ?? [], friends: friends.data ?? [] };
  const bar = (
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
  );
  if (lake === 'c') {
    return (
      <Screen scroll={false} padded={false} backdrop={<>{glacier ? <CrevasseBackdrop /> : null}</>}>
        <View style={{ paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm }}>{bar}</View>
        <LakeWhole {...lakeProps} />
      </Screen>
    );
  }
  if (lake === 'a' || lake === 'b') {
    return (
      <Screen backdrop={<>{glacier ? <CrevasseBackdrop /> : null}<WeatherThrough showWash={!glacier} /></>}>
        {bar}
        {lake === 'a' ? (
          <>
            <LakeTop {...lakeProps} />
            <TableBrowser tables={tables.data} error={tables.error} onRetry={() => void tables.reload()} friends={friends.data ?? []} exclude={myTables} />
          </>
        ) : (
          <>
            <FriendsStrip friends={friends.data ?? []} myTables={myTables} />
            <LakeTrail {...lakeProps} />
          </>
        )}
      </Screen>
    );
  }
  return (
    <Screen backdrop={<>{glacier ? <CrevasseBackdrop /> : null}<WeatherThrough showWash={!glacier} /></>}>
      {bar}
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

      <TableBrowser tables={tables.data} error={tables.error} onRetry={() => void tables.reload()} friends={friends.data ?? []} exclude={myTables} />

      <Section title="More">
        <Row gap={space.sm} wrap>
          <Button small kind="secondary" icon="cards" label="Hand history" onPress={() => router.push('/hands')} />
          <Button small kind="secondary" icon="group" label="Find groups" onPress={() => router.push('/people')} />
        </Row>
      </Section>
    </Screen>
  );
}
