import { ResortCover } from '@/components/IllustratedTable';
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Banner, Button, Card, Chip, ChipRow, Screen, Section, Txt } from '@/components/ui';
import { LogoMark, Sky } from '@/components/Logo';
import { loadConfig } from '@/lib/session';
import { useStore } from '@/lib/store';
import { APP_NAME, space } from '@/theme';

/**
 * First screen for a signed-out visitor. It answers "can I play where I live?"
 * before asking for anything, so nobody signs up only to be blocked later.
 */
export default function Welcome() {
  const config = useStore((s) => s.config);
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const states = config?.states ?? [];
  const chosen = states.find((s) => s.code === picked) ?? null;
  const visible = showAll ? states : states.filter((s) => s.enabled);

  return (
    <Screen backdrop={<Sky height={300} />}>
      <View style={{ marginTop: space.md, marginBottom: space.xl }}>
        <ResortCover scene="welcome" />
        <View style={{flexDirection:'row', alignItems:'center', gap:12}}>
          <LogoMark size={44} />
          <Txt variant="h1">{APP_NAME}</Txt>
        </View>
        <Txt tone="dim" style={{ marginTop: space.sm }}>
          Poker with your own groups. Every pot is paid out in full: nothing is taken from the table.
        </Txt>
      </View>

      {!config ? (
        <Banner tone="negative" text="Cannot reach the server." action={{ label: 'Retry', onPress: () => void loadConfig() }} />
      ) : null}

      <Card>
        <Txt variant="h3">Where can I play?</Txt>
        <Txt variant="small" tone="dim" style={{ marginTop: space.xs, marginBottom: space.md }}>
          {config?.realMoney
            ? 'Pick your state to see whether tables are open there.'
            : 'This build runs on play money. Pick your state to see how availability will look.'}
        </Txt>
        <ChipRow>
          {visible.map((s) => (
            <Chip key={s.code} testID={`state-${s.code}`} label={s.code} selected={picked === s.code} onPress={() => setPicked(s.code)} />
          ))}
          <Chip label={showAll ? 'Fewer' : 'All states'} onPress={() => setShowAll(!showAll)} />
        </ChipRow>
        {chosen ? (
          <Txt style={{ marginTop: space.md }} tone={chosen.enabled ? 'positive' : 'negative'}>
            {chosen.enabled
              ? `${chosen.name}: tables are open.`
              : `${chosen.name}: tables are not open yet. You can still create an account, join groups and chat.`}
          </Txt>
        ) : null}
      </Card>

      <Section title="How it works">
        <Txt tone="dim">1. Create an account with your phone number.</Txt>
        <Txt tone="dim">2. Join the main room or start a private group with friends.</Txt>
        <Txt tone="dim">3. Sit down. Fees, if any, are shown before you confirm anything.</Txt>
      </Section>

      <Button testID="get-started" label="Get started" onPress={() => router.push('/sign-in')} style={{ marginTop: space.xl }} />
      <Txt variant="small" tone="faint" center style={{ marginTop: space.md }}>
        18 and over only. Play within your limits.
      </Txt>
    </Screen>
  );
}
