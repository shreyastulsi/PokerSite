import { useState } from 'react';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import type { LocationReport, Me } from '@poker/protocol';
import { Banner, Button, Card, Chip, ChipRow, Screen, Section, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import { setState, useStore } from '@/lib/store';
import { space } from '@/theme';

/** Location check. Real builds use the device's position; development builds may declare a state. */
export default function LocationScreen() {
  const me = useStore((s) => s.me);
  const config = useStore((s) => s.config);
  const action = useAction();
  const [dev, setDev] = useState<string | null>(null);
  if (!me) return null;

  const report = (body: LocationReport) => action.run(async () => {
    setState({ me: await api<Me>('POST', '/me/location', body) });
  });

  const useDevice = () => action.run(async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) throw new Error('Location permission is needed to confirm where you are. You can turn it on in Settings.');
    const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    setState({
      me: await api<Me>('POST', '/me/location', {
        latitude: fix.coords.latitude, longitude: fix.coords.longitude, accuracyMeters: fix.coords.accuracy ?? 9999,
      } satisfies LocationReport),
    });
  });

  return (
    <Screen title="Location" back>
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      <Card>
        <Txt variant="h3">{me.eligibility.state ? `You are in ${me.eligibility.state}` : 'Not checked yet'}</Txt>
        <Txt tone={me.eligibility.canPlay ? 'positive' : 'dim'} style={{ marginTop: space.xs }}>
          {me.eligibility.canPlay ? 'You can sit at tables.' : me.eligibility.reason ?? 'Confirm your location to sit at a table.'}
        </Txt>
        {me.eligibility.checkedAt ? <Txt variant="small" tone="faint" style={{ marginTop: space.xs }}>Checked {new Date(me.eligibility.checkedAt).toLocaleString()}</Txt> : null}
        <Button testID="use-device-location" label="Use my current location" onPress={useDevice} busy={action.busy} style={{ marginTop: space.lg }} />
        <Txt variant="small" tone="faint" style={{ marginTop: space.sm }}>
          Your position is used only to confirm the state you are in. It is checked again when you sit down.
        </Txt>
      </Card>

      {!config?.realMoney ? (
        <Section title="Development: declare a state">
          <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>
            Play-money builds let you pick a state to test how blocking works{Platform.OS === 'web' ? ' (useful in a browser)' : ''}.
          </Txt>
          <ChipRow>
            {config?.states.map((s) => (
              <Chip key={s.code} testID={`dev-state-${s.code}`} label={`${s.code}${s.enabled ? '' : ' ✕'}`} selected={dev === s.code}
                onPress={() => { setDev(s.code); void report({ latitude: 0, longitude: 0, accuracyMeters: 0, devState: s.code }); }} />
            ))}
          </ChipRow>
        </Section>
      ) : null}
    </Screen>
  );
}
