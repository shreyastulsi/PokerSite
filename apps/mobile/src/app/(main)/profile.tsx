import { useState } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { router } from 'expo-router';
import type { Me, PlayerStats } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Avatar, Banner, Button, Card, Chip, ChipRow, Input, Row, Screen, Section, Tag, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { BEAR_COUNT } from '@/lib/bearLooks';
import { useAction, useLoad } from '@/lib/hooks';
import { signOut } from '@/lib/session';
import { setState, useStore } from '@/lib/store';
import { chooseTheme } from '@/lib/themeChoice';
import { setWeather } from '@/lib/weather';
import { colors, space, themeChoice, themeName } from '@/theme';

const IDENTITY_LABEL: Record<Me['identity'], string> = {
  none: 'Not verified', pending: 'Being checked', verified: 'Verified', failed: 'Could not be verified',
};

export default function Profile() {
  const me = useStore((s) => s.me);
  const [name, setName] = useState(me?.user.displayName ?? '');
  const save = useAction();
  const stats = useLoad(() => api<PlayerStats>('GET', '/me/stats'));
  const comparison = useStore((s) => s.config?.rakeComparison);
  const weatherOn = useStore((s) => s.weather);
  if (!me) return null;

  const update = (patch: { displayName?: string; avatar?: number }) => save.run(async () => {
    setState({ me: await api<Me>('POST', '/me/profile', patch) });
  });

  return (
    <Screen title="Me">
      <Card>
        <Row gap={space.md}>
          <Avatar user={me.user} size={64} />
          <View style={{ flex: 1 }}>
            <Row>
              <Txt variant="h2" numberOfLines={1}>{me.user.displayName}</Txt>
              {me.user.verified ? <Tag label="Verified" color={colors.info} /> : null}
            </Row>
            <Txt tone="dim">@{me.user.username} · phone ending {me.phoneLast4}</Txt>
          </View>
        </Row>
        <Txt variant="small" tone="dim" style={{ marginTop: space.lg, marginBottom: space.sm }}>Your bear</Txt>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingVertical: 2 }}>
          {/* Four rows that scroll sideways together: all 64 bears without a wall of them. */}
          {Array.from({ length: Math.ceil(BEAR_COUNT / 4) }, (_, column) => (
            <View key={column} style={{ gap: space.sm }}>
              {[0, 1, 2, 3].map((row) => column * 4 + row).filter((i) => i < BEAR_COUNT).map((i) => (
                <Pressable key={i} testID={`avatar-${i}`} accessibilityRole="button" accessibilityLabel={`Bear ${i + 1}`} accessibilityState={{ selected: me.user.avatar === i }}
                  onPress={() => update({ avatar: i })}>
                  <Avatar user={{ displayName: `Bear ${i + 1}`, avatar: i }} size={52} ring={me.user.avatar === i ? colors.accent : colors.border} />
                </Pressable>
              ))}
            </View>
          ))}
        </ScrollView>
        <View style={{ marginTop: space.lg }}>
          {save.error ? <Banner tone="negative" text={save.error} /> : null}
          <Input label="Display name" value={name} onChangeText={setName} maxLength={24} />
          <Button small kind="secondary" label="Save name" onPress={() => update({ displayName: name })} busy={save.busy}
            disabled={name.trim().length < 2 || name === me.user.displayName} />
        </View>
      </Card>

      <Section title="Appearance">
        <Card>
          <ChipRow>
            {(['system', 'dark', 'light'] as const).map((choice) => (
              <Chip key={choice} testID={`theme-${choice}`} selected={themeChoice === choice}
                label={choice === 'system' ? 'Match phone' : choice === 'dark' ? 'Northern Lights (dark)' : 'Glacier (light)'}
                onPress={() => { if (choice !== themeChoice) void chooseTheme(choice); }} />
            ))}
          </ChipRow>
          <Row between style={{ marginTop: space.md }}>
            <View style={{ flex: 1 }}>
              <Txt>Weather</Txt>
              <Txt variant="small" tone="dim">{themeName === 'dark' ? 'The northern lights move and the stars twinkle.' : 'Snow falls over the glacier and the table.'}</Txt>
            </View>
            <Switch testID="weather-switch" accessibilityLabel="Weather effects" value={weatherOn} onValueChange={setWeather} trackColor={{ true: colors.accent, false: colors.border }} />
          </Row>
        </Card>
      </Section>

      <Section title="Account checks">
        <Card onPress={() => router.push('/verify')} style={{ marginBottom: space.sm }}>
          <Row between>
            <Txt>Identity</Txt>
            <Txt tone={me.identity === 'verified' ? 'positive' : me.identity === 'failed' ? 'negative' : 'dim'}>{IDENTITY_LABEL[me.identity]} ›</Txt>
          </Row>
        </Card>
        <Card onPress={() => router.push('/location')}>
          <Row between>
            <Txt>Location</Txt>
            <Txt tone={me.eligibility.canPlay ? 'positive' : 'dim'}>{me.eligibility.state ?? 'Not checked'} ›</Txt>
          </Row>
        </Card>
      </Section>

      <Section title="Play">
        <Card testID="rake-saved" style={{ marginBottom: space.md }}>
          <Row between>
            <Txt>Hands played</Txt>
            <Txt>{stats.data ? stats.data.hands.toLocaleString('en-US') : '—'}</Txt>
          </Row>
          <Row between style={{ marginTop: space.sm }}>
            <Txt>Rake saved</Txt>
            <Txt tone="positive" style={{ fontWeight: '700' }}>{stats.data ? formatCents(stats.data.rakeSaved) : '—'}</Txt>
          </Row>
          {comparison ? (
            <Txt variant="small" tone="dim" style={{ marginTop: space.sm }}>
              An estimate: what a site taking {comparison.percentBps / 100}% of every pot that sees a flop (up to {formatCents(comparison.capCents)}) would have kept from the pots you won. Nothing is taken from pots here.
            </Txt>
          ) : null}
        </Card>
        <Row wrap>
          <Button small kind="secondary" label="Hand history" onPress={() => router.push('/hands')} />
          <Button small kind="secondary" label="Friends" onPress={() => router.replace('/social')} />
          <Button small kind="secondary" label="Limits and breaks" onPress={() => router.push('/limits')} />
        </Row>
      </Section>

      <Button testID="sign-out" kind="ghost" label="Sign out" onPress={() => void signOut().then(() => router.replace('/welcome'))} style={{ marginTop: space.xl }} />
    </Screen>
  );
}
