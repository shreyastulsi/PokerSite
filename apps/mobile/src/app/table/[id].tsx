import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import type { PlayerAction, TableSummary, TableView } from '@poker/protocol';
import { EMOTES, GAME_LABEL, formatCents } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { PlayingCard } from '@/components/PlayingCard';
import { Sheet } from '@/components/Sheet';
import { Controls } from '@/components/table/Controls';
import { Felt } from '@/components/table/Felt';
import { Arrive } from '@/components/table/Motion';
import { Banner, Button, Input, Loading, Row, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useLoad, useNow } from '@/lib/hooks';
import { useRunOut } from '@/lib/runOut';
import { send, subscribeTable } from '@/lib/socket';
import { getItem, setItem } from '@/lib/storage';
import { setState, useStore } from '@/lib/store';
import { MOTION_FACTOR, type MotionSpeed } from '@/lib/tableMotion';
import { colors, radius, space } from '@/theme';

const NO_EMOTES: { seat: number; emote: string; at: number }[] = [];

export default function TableScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const tableId = id ?? '';
  const liveTable = useStore((s) => s.tables[tableId]) as TableView | undefined;
  const allTables = useStore((s) => s.tables);
  const emotes = useStore((s) => s.emotes[tableId] ?? NO_EMOTES);
  const connected = useStore((s) => s.connected);
  const me = useStore((s) => s.me);
  const config = useStore((s) => s.config);
  // What is drawn: the live table, except that an all-in board is shown a street at a time.
  const table = useRunOut(liveTable, config?.runOut);
  const mine = useLoad(() => api<TableSummary[]>('GET', '/tables/mine'), [tableId]);
  const myNet = useStore((s) => s.lastHandNet[tableId]?.net ?? null);
  const motion = useStore((s) => s.motion);
  // The saved choice wins. With none saved, follow the phone's "reduce motion" setting.
  useEffect(() => {
    void (async () => {
      const saved = await getItem('motion');
      if (saved === 'normal' || saved === 'fast' || saved === 'off') setState({ motion: saved });
      else if (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)) setState({ motion: 'off' });
    })();
  }, []);
  const chooseMotion = (speed: MotionSpeed) => { setState({ motion: speed }); void setItem('motion', speed); };

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [inBigBlinds, setInBigBlinds] = useState(false);
  const [sitSeat, setSitSeat] = useState<number | null>(null);
  const [buyIn, setBuyIn] = useState('');
  const [menu, setMenu] = useState(false);
  const [chat, setChat] = useState(false);
  const [topUp, setTopUp] = useState('');

  // Server clock minus device clock, refreshed with every view, so timers are right on any phone.
  const skew = useRef(0);
  useEffect(() => { if (liveTable) skew.current = liveTable.serverTime - Date.now(); }, [liveTable?.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useNow(200) + skew.current;

  // A tap on the wrist when it is your turn, and another when you win a pot. Phones only.
  const myTurn = !!liveTable?.me?.legal;
  const wonHand = !!table?.hand?.winners && myNet !== null && myNet > 0;
  useEffect(() => {
    if (myTurn && Platform.OS !== 'web') void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
  }, [myTurn]);
  useEffect(() => {
    if (wonHand && Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
  }, [wonHand]);

  useEffect(() => subscribeTable(tableId), [tableId]);
  // Keep every table the player is seated at subscribed, for the switcher along the top.
  const otherIds = (mine.data ?? []).map((t) => t.id).filter((t) => t !== tableId).join(',');
  useEffect(() => {
    const unsubs = otherIds ? otherIds.split(',').map((t) => subscribeTable(t)) : [];
    return () => unsubs.forEach((u) => u());
  }, [otherIds]);

  const run = (fn: () => Promise<void>) => {
    setBusy(true); setError(null);
    fn().catch((e) => setError(errorText(e))).finally(() => setBusy(false));
  };

  if (!table) {
    return (
      <SafeAreaView style={styles.screen}>
        <Row style={styles.topBar}><Button small kind="secondary" label="Back" onPress={() => router.back()} /></Row>
        {connected ? <Loading /> : <View style={{ padding: space.lg }}><Banner tone="warning" text="Connecting to the table…" /></View>}
      </SafeAreaView>
    );
  }

  const bb = table.config.bigBlind;
  const money = (cents: number) => (inBigBlinds ? `${(cents / bb).toFixed(cents % bb === 0 ? 0 : 1)} BB` : formatCents(cents));
  const hand = table.hand;
  const my = table.me;
  const mySeatView = my ? table.seats.find((s) => s.seat === my.seat) : undefined;
  const rit = hand?.runItTwice ?? null;
  const mustAnswerRit = !!(rit && my && rit.seats.includes(my.seat) && rit.votes[my.seat] === null);

  const act = (action: PlayerAction) => {
    if (!hand) return;
    run(() => send({ type: 'table.action', tableId, handId: hand.handId, action }));
  };
  const openSit = (seat: number) => {
    if (!me?.eligibility.canPlay) { setError(me?.eligibility.reason ?? 'Confirm your location before sitting down.'); return; }
    const preferred = Math.min(table.config.maxBuyIn, Math.max(table.config.minBuyIn, bb * (config?.buyIn.defaultBigBlinds ?? 100)));
    setBuyIn((Math.min(preferred, Math.max(me.balance, table.config.minBuyIn)) / 100).toFixed(2));
    setSitSeat(seat);
  };
  const confirmSit = () => {
    const cents = Math.round(parseFloat(buyIn) * 100);
    if (sitSeat === null || !Number.isFinite(cents)) return;
    const seat = sitSeat;
    setSitSeat(null);
    run(async () => { await send({ type: 'table.sit', tableId, seat, buyIn: cents }); await mine.reload(); });
  };
  const leave = () => { setMenu(false); run(async () => { await send({ type: 'table.leave', tableId }); router.replace('/home'); }); };

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <Row style={styles.topBar} between>
        <Pressable testID="table-back" accessibilityRole="button" accessibilityLabel="Back to lobby" onPress={() => router.replace('/home')} style={styles.iconButton}>
          <Txt variant="h2">‹</Txt>
        </Pressable>
        <View style={{ flex: 1 }}>
          <Txt variant="h3" numberOfLines={1}>{table.config.name}</Txt>
          <Txt variant="small" tone="dim" numberOfLines={1}>
            {GAME_LABEL[table.config.game]} · {formatCents(table.config.smallBlind)}/{formatCents(table.config.bigBlind)}
            {hand ? ` · Hand #${hand.handNumber}` : ''}
          </Txt>
        </View>
        <Pressable testID="table-chat" accessibilityRole="button" accessibilityLabel="Table chat" onPress={() => setChat(true)} style={styles.iconButton}><Txt>💬</Txt></Pressable>
        <Pressable testID="table-menu" accessibilityRole="button" accessibilityLabel="Table menu" onPress={() => setMenu(true)} style={styles.iconButton}><Txt variant="h3">≡</Txt></Pressable>
      </Row>

      {(mine.data ?? []).length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: space.md, gap: space.sm }}>
          {(mine.data ?? []).map((t) => {
            const view = allTables[t.id];
            const myTurn = !!view?.me?.legal;
            return (
              <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`Switch to ${t.config.name}${myTurn ? ', your turn' : ''}`}
                onPress={() => router.replace(`/table/${t.id}`)}
                style={[styles.switcher, t.id === tableId && { borderColor: colors.accent }, myTurn && { backgroundColor: colors.accent }]}>
                <Row gap={2}>{(view?.me?.holeCards ?? []).map((c) => <PlayingCard key={c} card={c} width={16} />)}</Row>
                <Txt variant="tiny" style={{ color: myTurn ? colors.onAccent : colors.text }}>{t.config.game} {formatCents(t.config.bigBlind)}</Txt>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}

      <View style={{ flex: 1 }}>
        <Felt table={table} now={now} money={money} onSeatPress={openSit} emotes={emotes} motion={motion} />
        {/* Messages lie over the top of the table instead of pushing it down. */}
        <View style={styles.banners} pointerEvents="box-none">
          {!connected ? <Banner tone="warning" text="Connection lost. Reconnecting… your seat is held." /> : null}
          {error ? <Banner tone="negative" text={error} action={{ label: 'OK', onPress: () => setError(null) }} /> : null}
          {table.status === 'closed' ? <Banner tone="warning" text="This table has closed. Your chips are back in your wallet." /> : null}
        </View>
      </View>

      <View style={styles.bottom}>
        {my ? (
          <>
            <Row between style={styles.myCards}>
              <Row gap={4} >
                {my.holeCards.length > 0
                  ? my.holeCards.map((c, i) => (
                    <Arrive key={`${hand?.handId}-${c}`} from="below" delay={(180 + i * 90) * MOTION_FACTOR[motion]} duration={Math.max(1, 220 * MOTION_FACTOR[motion])}>
                      <PlayingCard card={c} width={my.holeCards.length > 2 ? 40 : 48} />
                    </Arrive>
                  ))
                  : <Txt tone="dim">{mySeatView?.status === 'sittingOut' ? 'Sitting out' : mySeatView?.waiting ? 'Waiting to be dealt in' : 'No cards this hand'}</Txt>}
              </Row>
              <View style={{ alignItems: 'flex-end', flex: 1 }}>
                {my.handStrength ? <Txt testID="hand-strength" tone="accent" style={{ fontWeight: '700' }} numberOfLines={1}>{my.handStrength}</Txt> : null}
                <Txt variant="small" tone="dim">Stack {money(mySeatView?.stack ?? 0)}</Txt>
                {hand?.winners && myNet !== null ? (
                  <Txt variant="small" tone={myNet > 0 ? 'positive' : myNet < 0 ? 'negative' : 'dim'}>This hand {formatCents(myNet, { sign: true })}</Txt>
                ) : null}
              </View>
            </Row>
            <View style={styles.actions}>
            {mustAnswerRit && hand ? (
              <View>
                <Txt center style={{ marginBottom: space.sm }}>Everyone is all-in. Run the rest of the board once or twice?</Txt>
                <Row>
                  <Button testID="rit-once" kind="secondary" label="Once" style={{ flex: 1 }} onPress={() => run(() => send({ type: 'table.runItTwice', tableId, handId: hand.handId, accept: false }))} />
                  <Button testID="rit-twice" label="Twice" style={{ flex: 1 }} onPress={() => run(() => send({ type: 'table.runItTwice', tableId, handId: hand.handId, accept: true }))} />
                </Row>
              </View>
            ) : my.legal && hand ? (
              <Controls hand={hand} legal={my.legal} bigBlind={bb} money={money} onAction={act} busy={busy} />
            ) : mySeatView?.status === 'sittingOut' ? (
              <Button testID="sit-in" label="I'm back: deal me in" onPress={() => run(() => send({ type: 'table.sitOut', tableId, sitOut: false }))} />
            ) : (
              <Txt tone="dim" center style={{ paddingVertical: space.md }}>
                {mySeatView?.waiting ? 'New players are dealt in when the big blind reaches their seat.'
                  : hand?.actingSeat != null ? 'Waiting for the other players…'
                    : hand?.winners ? 'Next hand starting…'
                      : rit ? 'The all-in players are choosing: run the board once or twice.'
                        : hand ? 'All in. Dealing the rest of the board…'
                          : 'Waiting for another player to sit down.'}
              </Txt>
            )}
            </View>
          </>
        ) : (
          <View style={styles.watching}>
            <Txt tone="dim" center style={{ paddingVertical: space.md }}>
              You are watching. Tap an empty seat to sit down (buy-in {formatCents(table.config.minBuyIn)} to {formatCents(table.config.maxBuyIn)}).
            </Txt>
          </View>
        )}
      </View>

      <Sheet visible={sitSeat !== null} title="Buy in" onClose={() => setSitSeat(null)}>
        <Txt tone="dim" style={{ marginBottom: space.md }}>
          Between {formatCents(table.config.minBuyIn)} and {formatCents(table.config.maxBuyIn)}. Your balance is {formatCents(me?.balance ?? 0)}.
          Chips go back to your wallet when you leave. Nothing is taken from any pot.
        </Txt>
        <Input testID="buyin-amount" label="Amount in dollars" value={buyIn} onChangeText={setBuyIn} keyboardType="decimal-pad" />
        <Row style={{ marginBottom: space.md }}>
          {[table.config.minBuyIn, Math.round((table.config.minBuyIn + table.config.maxBuyIn) / 2), table.config.maxBuyIn].map((v) => (
            <Button key={v} small kind="secondary" label={formatCents(v)} onPress={() => setBuyIn((v / 100).toFixed(2))} style={{ flex: 1 }} />
          ))}
        </Row>
        <Button testID="confirm-sit" label="Sit down" onPress={confirmSit} />
      </Sheet>

      <Sheet visible={menu} title="Table" onClose={() => setMenu(false)}>
        <Row between style={styles.menuRow}>
          <Txt>Show amounts in big blinds</Txt>
          <Switch accessibilityLabel="Show amounts in big blinds" value={inBigBlinds} onValueChange={setInBigBlinds} trackColor={{ true: colors.accent, false: colors.border }} />
        </Row>
        <Row between style={styles.menuRow}>
          <Txt>Animations</Txt>
          <Row gap={space.sm}>
            {([['normal', 'Full'], ['fast', 'Fast'], ['off', 'Off']] as const).map(([speed, label]) => (
              <Button key={speed} testID={`motion-${speed}`} small kind={motion === speed ? 'primary' : 'secondary'} label={label} onPress={() => chooseMotion(speed)} />
            ))}
          </Row>
        </Row>
        {my ? (
          <>
            <Row between style={styles.menuRow}>
              <Txt>Sit out next hand</Txt>
              <Switch testID="menu-sitout" accessibilityLabel="Sit out next hand" value={my.sittingOutNextHand}
                onValueChange={(v) => run(() => send({ type: 'table.sitOut', tableId, sitOut: v }))} trackColor={{ true: colors.accent, false: colors.border }} />
            </Row>
            {table.config.straddle ? (
              <Row between style={styles.menuRow}>
                <Txt>Straddle when it is my turn to</Txt>
                <Switch accessibilityLabel="Straddle" value={my.straddleNextHand}
                  onValueChange={(v) => run(() => send({ type: 'table.straddle', tableId, straddle: v }))} trackColor={{ true: colors.accent, false: colors.border }} />
              </Row>
            ) : null}
            <Txt variant="small" tone="dim" style={{ marginTop: space.md }}>Add chips (applied between hands, up to the table maximum)</Txt>
            <Row>
              <View style={{ flex: 1 }}><Input value={topUp} onChangeText={setTopUp} keyboardType="decimal-pad" placeholder="Dollars" /></View>
              <Button small kind="secondary" label="Add" style={{ marginBottom: space.md }}
                onPress={() => { const cents = Math.round(parseFloat(topUp) * 100); if (Number.isFinite(cents) && cents > 0) { setTopUp(''); run(() => send({ type: 'table.topUp', tableId, amount: cents })); } }} />
            </Row>
            <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>Quick reactions</Txt>
            <Row wrap style={{ marginBottom: space.lg }}>
              {EMOTES.map((e) => (
                <Button key={e} small kind="secondary" label={e} onPress={() => { setMenu(false); void send({ type: 'table.emote', tableId, emote: e }).catch(() => {}); }} />
              ))}
            </Row>
          </>
        ) : null}
        <Txt variant="small" tone="dim" style={{ marginBottom: space.md }}>
          {table.config.seats} seats · {table.config.actionSeconds}s to act · time bank {table.config.timeBankSeconds}s (free)
          {table.config.straddle ? ' · straddle on' : ''}{table.config.bombPot.enabled ? ` · bomb pot every ${table.config.bombPot.everyHands} hands` : ''}
          {table.config.runItTwice === 'ask' ? ' · run it twice offered' : ''}
        </Txt>
        <Button kind="secondary" label="Hand history" onPress={() => { setMenu(false); router.push('/hands'); }} style={{ marginBottom: space.sm }} />
        {my ? <Button testID="leave-table" kind="danger" label="Leave table and cash out" onPress={leave} /> : null}
      </Sheet>

      <Sheet visible={chat} title="Table chat" onClose={() => setChat(false)} scroll={false}>
        <View style={{ height: 380 }}><ChatPanel channel={`table:${tableId}`} compact /></View>
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  iconButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  switcher: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, borderWidth: 2, borderColor: colors.border, alignItems: 'center', gap: 2, minWidth: 70 },
  bottom: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  // The bottom panel keeps one height whether it holds the betting controls, a question or a line of
  // text. Otherwise the table above it would resize every time the turn passes.
  myCards: { marginBottom: space.sm, minHeight: 68 },
  actions: { minHeight: 146, justifyContent: 'center' },
  watching: { minHeight: 68 + space.sm + 146, justifyContent: 'center' },
  banners: { position: 'absolute', left: space.md, right: space.md, top: 0, gap: space.sm },
  menuRow: { paddingVertical: space.sm, minHeight: 48 },
});
