import { IllustratedTable } from '@/components/IllustratedTable';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import type { GameType, GroupSummary, RunItTwiceMode, TableConfig, TableSummary } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { Banner, Button, Chip, ChipRow, Input, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction, useLoad } from '@/lib/hooks';
import { useStore } from '@/lib/store';
import { colors, space } from '@/theme';

function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: space.lg }}>
      <Txt variant="small" tone="dim" style={{ marginBottom: space.xs }}>{props.label}</Txt>
      {props.children}
      {props.hint ? <Txt variant="small" tone="faint" style={{ marginTop: space.xs }}>{props.hint}</Txt> : null}
    </View>
  );
}

function Toggle(props: { label: string; hint: string; value: boolean; onChange: (v: boolean) => void; testID?: string }) {
  return (
    <Row between style={{ marginBottom: space.lg }}>
      <View style={{ flex: 1 }}>
        <Txt>{props.label}</Txt>
        <Txt variant="small" tone="faint">{props.hint}</Txt>
      </View>
      <Switch testID={props.testID} accessibilityLabel={props.label} value={props.value} onValueChange={props.onChange}
        trackColor={{ true: colors.accent, false: colors.border }} />
    </Row>
  );
}

export default function NewTable() {
  const params = useLocalSearchParams<{ groupId?: string }>();
  const config = useStore((s) => s.config);
  const groups = useLoad(() => api<{ mine: GroupSummary[] }>('GET', '/groups'), []);
  const [selectedGroupId, setGroupId] = useState<string | null>(params.groupId ?? null);
  const d = config?.defaults;
  const [name, setName] = useState('');
  const [game, setGame] = useState<GameType>(d?.game ?? 'NLH');
  const [stake, setStake] = useState(0);
  const [range, setRange] = useState(1);
  const [seats, setSeats] = useState(d?.seats ?? 6);
  const [straddle, setStraddle] = useState(d?.straddle ?? false);
  const [bombPot, setBombPot] = useState(d?.bombPot.enabled ?? false);
  const [bombEvery, setBombEvery] = useState(d?.bombPot.everyHands ?? 10);
  const [rit, setRit] = useState<RunItTwiceMode>(d?.runItTwice ?? 'ask');
  const [actionSeconds, setActionSeconds] = useState(d?.actionSeconds ?? 20);
  const action = useAction();

  const groupId = selectedGroupId ?? groups.data?.mine[0]?.id;

  if (!config || !d) return <Screen title="Start a table" back><Banner tone="negative" text="Cannot reach the server." /></Screen>;
  const blinds = config.stakes[stake] ?? config.stakes[0]!;
  const limits = [[20, 50], [config.buyIn.minBigBlinds, config.buyIn.maxBigBlinds], [100, 300]].map(([min, max]) => ({
    minBuyIn: min * blinds.bigBlind, maxBuyIn: max * blinds.bigBlind,
  }));
  const { minBuyIn, maxBuyIn } = limits[range];

  const create = () => action.run(async () => {
    if (!groupId) throw new Error('Pick a group first.');
    const body: TableConfig = {
      name: name.trim() || `${formatCents(blinds.smallBlind)}/${formatCents(blinds.bigBlind)} ${game}`,
      game, smallBlind: blinds.smallBlind, bigBlind: blinds.bigBlind, ante: 0,
      minBuyIn, maxBuyIn, seats, straddle,
      bombPot: { enabled: bombPot, everyHands: bombEvery, anteBigBlinds: d.bombPot.anteBigBlinds },
      runItTwice: rit, actionSeconds, timeBankSeconds: d.timeBankSeconds,
    };
    const table = await api<TableSummary>('POST', `/groups/${groupId}/tables`, body);
    router.replace(`/table/${table.id}`);
  });

  return (
    <Screen title="Start a table" back>
      {action.error ? <Banner tone="negative" text={action.error} /> : null}
      <Field label="Group" hint="Every table belongs to a group. Only its members can sit.">
        <ChipRow>
          {groups.data?.mine.map((g) => <Chip key={g.id} label={g.name} selected={groupId === g.id} onPress={() => setGroupId(g.id)} />)}
        </ChipRow>
      </Field>
      <Input testID="table-name" label="Table name (optional)" value={name} onChangeText={setName} maxLength={30} />
      <Field label="Game">
        <ChipRow>
          {config.games.map((g) => <Chip key={g} testID={`game-${g}`} label={GAME_LABEL[g]} selected={game === g} onPress={() => setGame(g)} />)}
        </ChipRow>
      </Field>
      <Field label="Blinds">
        <ChipRow>
          {config.stakes.map((s, i) => (
            <Chip key={i} testID={`stake-${i}`} label={`${formatCents(s.smallBlind)} / ${formatCents(s.bigBlind)}`} selected={stake === i} onPress={() => setStake(i)} />
          ))}
        </ChipRow>
      </Field>
      <Field label="Buy-in range">
        <ChipRow>
          {limits.map((limit, i) => (
            <Chip key={i} testID={`buy-in-range-${i}`} label={`${formatCents(limit.minBuyIn)}–${formatCents(limit.maxBuyIn)}`}
              selected={range === i} onPress={() => setRange(i)} />
          ))}
        </ChipRow>
      </Field>
      <Row between wrap>
        <Field label="Seats">
          <ChipRow>
            {config.seatOptions.map((n) => <Chip key={n} testID={`seats-${n}`} label={String(n)} selected={seats === n} onPress={() => setSeats(n)} />)}
          </ChipRow>
        </Field>
        <IllustratedTable id="new" width={104} seats={seats} occupied={0} bigBlind={blinds.bigBlind} />
      </Row>
      <Field label="Time to act">
        <ChipRow>
          {config.actionSecondsOptions.map((n) => <Chip key={n} label={`${n}s`} selected={actionSeconds === n} onPress={() => setActionSeconds(n)} />)}
        </ChipRow>
      </Field>
      <Toggle testID="toggle-straddle" label="Straddle" hint="The player after the big blind may post double the big blind and act last before the flop." value={straddle} onChange={setStraddle} />
      <Toggle testID="toggle-bomb" label="Bomb pots" hint={`Every ${bombEvery} hands everyone antes ${d.bombPot.anteBigBlinds} big blinds and the hand starts on the flop.`} value={bombPot} onChange={setBombPot} />
      {bombPot ? (
        <Field label="Bomb pot every">
          <ChipRow>
            {[5, 10, 20].map((n) => <Chip key={n} label={`${n} hands`} selected={bombEvery === n} onPress={() => setBombEvery(n)} />)}
          </ChipRow>
        </Field>
      ) : null}
      <Toggle testID="toggle-rit" label="Run it twice" hint="When everyone left is all-in, players are asked whether to deal the rest of the board twice." value={rit === 'ask'} onChange={(v) => setRit(v ? 'ask' : 'off')} />
      <Button testID="create-table" label="Start table" onPress={create} busy={action.busy} disabled={!groupId} />
    </Screen>
  );
}
