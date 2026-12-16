import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import type { ChatMessage, Friend, PlayerAction, TableSummary, TableView } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { ChatPanel } from '@/components/ChatPanel';
import { Icon } from '@/components/Icons';
import { PlayingCard } from '@/components/PlayingCard';
import { ShareHandSheet } from '@/components/ShareHandSheet';
import { Sheet } from '@/components/Sheet';
import { TableBrowser } from '@/components/TableBrowser';
import { ACTION_ROW_HEIGHT, ActionRow, RaisePanel, useRaise } from '@/components/table/Controls';
import { Blizzard, SnowCap } from '@/components/Blizzard';
import { IceCave } from '@/components/IceCave';
import { DockMock, dockLook } from '@/components/table/DockVariants';
import { Felt, type SeatBubble } from '@/components/table/Felt';
import { LayoutToggle, TableHalves, TableTabs, type HalfHandlers, type TabTable } from '@/components/table/MultiTable';
import { Arrive, Pop } from '@/components/table/Motion';
import { Bust, Banner, Button, Input, Loading, Row, Txt } from '@/components/ui';
import { api, errorText } from '@/lib/api';
import { useLoad, useNow, usePoll, useRevealStep } from '@/lib/hooks';
import { useRunOut } from '@/lib/runOut';
import { setWeather } from '@/lib/weather';
import { QUICK_LINES, REACTIONS, THROWABLES } from '@/lib/reactions';
import { send, subscribeChat, subscribeTable } from '@/lib/socket';
import { previewText } from '@/lib/inbox';
import { stickerOf } from '@/lib/stickers';
import { getItem, setItem } from '@/lib/storage';
import { notify, setState, useStore, type TableEmote } from '@/lib/store';
import { offeredHand, shareableHand } from '@/lib/shareOffer';
import { revealOf } from '@/lib/showdown';
import { halvesShown, swapIn, tabIds, tableToJumpTo, tableToSwapIn, turnKey } from '@/lib/multiTable';
import { NO_OFFER, queue, resolve, stillStands, type Queued } from '@/lib/preAction';
import { MOTION_FACTOR, type MotionSpeed } from '@/lib/tableMotion';
import { colors, radius, space, themeName } from '@/theme';

const NO_EMOTES: TableEmote[] = [];
const NO_CHAT: ChatMessage[] = [];
/** How long a line of table chat stays up as a speech bubble by the speaker's seat. */
const BUBBLE_MS = 4500;
/** After a table comes to the front by itself, its buttons wait this long, so a tap meant for the table that was there cannot land on them. */
const JUMP_GUARD_MS = 600;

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
  const weatherOn = useStore((s) => s.weather);
  // The saved choice wins. With none saved, follow the phone's "reduce motion" setting.
  useEffect(() => {
    void (async () => {
      const saved = await getItem('motion');
      if (saved === 'normal' || saved === 'fast' || saved === 'off') setState({ motion: saved });
      else if (await AccessibilityInfo.isReduceMotionEnabled().catch(() => false)) setState({ motion: 'off' });
      if ((await getItem('share.ask')) === 'off') setState({ askShare: false });
      // Two tables share the page unless the player has chosen one at a time.
      if ((await getItem('tables.layout')) === 'one') setState({ tableLayout: 'one' });
      if ((await getItem('tables.jump')) === 'off') setState({ autoJump: false });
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
  const [reacting, setReacting] = useState(false);
  const [playerSeat, setPlayerSeat] = useState<number | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  // The menu that adds a table: the tables to choose from (null while it is shut), the friends shown in it,
  // and the table being bought into. Neither moves me off the table in front.
  const [adding, setAdding] = useState<TableSummary[] | null>(null);
  const [addFriends, setAddFriends] = useState<Friend[]>([]);
  const [joining, setJoining] = useState<TableSummary | null>(null);
  const [joinBuyIn, setJoinBuyIn] = useState('');
  // The last hand I was dealt into here can be shared from the menu. The offer under my cards shows only
  // from the end of that hand until the next deal, and not at all once the player has said not to ask.
  const lastHand = useStore((s) => s.lastHandNet[tableId] ?? null);
  const askShare = useStore((s) => s.askShare);
  const shownHand = table?.hand ? { handId: table.hand.handId, over: !!table.hand.winners } : null;
  const shareable = shareableHand(lastHand, shownHand);
  const offered = offeredHand(askShare, lastHand, shownHand);
  // When I win a showdown, the cards in my hand that play are picked out in step with the table.
  const reveal = useMemo(() => revealOf(table), [table]);
  const revealAt = useRevealStep(reveal && table?.hand ? table.hand.handId : null, MOTION_FACTOR[motion]);
  // What I am, or would be, offered at the table in front. The buttons are in the dock for the whole hand: on my
  // turn they send, before it they keep the move for when the turn arrives. Raise opens the sizing panel.
  const raise = useRaise(table);
  const offer = raise.offer;
  // The move kept at each of my tables. It is sent the moment that table's turn reaches me, if the
  // bet it answered has not changed; otherwise it is let go and I decide for myself.
  const [kept, setKept] = useState<Record<string, Queued>>({});
  const sentFor = useRef('');
  useEffect(() => {
    let next = kept;
    for (const [at, move] of Object.entries(kept)) {
      const view = allTables[at];
      const turn = !!view?.me?.legal;
      if (!turn && stillStands(move, view)) continue;
      next = { ...next };
      delete next[at];
      const action = turn ? resolve(move, view) : null;
      const key = `${at}:${view?.hand?.handId}:${view?.hand?.street}:${view?.hand?.currentBet}`;
      if (action && view?.hand && sentFor.current !== key) {
        sentFor.current = key;
        void send({ type: 'table.action', tableId: at, handId: view.hand.handId, action }).catch((e) => setError(errorText(e)));
      }
    }
    if (next !== kept) setKept(next);
  }, [allTables, kept]);
  // Every one of these names its table: a move is kept at, let go at, and sent to the table whose button was tapped.
  const keepAt = (at: string, kind: Queued['kind'], amount: number) => {
    const view = allTables[at];
    const move = view ? queue(view, kind, amount) : null;
    if (move) setKept((all) => ({ ...all, [at]: move }));
  };
  const letGoAt = (at: string) => setKept((all) => { if (!all[at]) return all; const next = { ...all }; delete next[at]; return next; });
  const chooseAskShare = (ask: boolean) => { setState({ askShare: ask }); void setItem('share.ask', ask ? 'on' : 'off'); };
  const stopAsking = () => { chooseAskShare(false); notify('Okay, no more asking. Share any hand from the table menu.'); };

  // The table chat is followed all the time the table is open, so what people say shows by their seats.
  const channel = `table:${tableId}`;
  const talk = useStore((s) => s.chat[channel] ?? NO_CHAT);
  useEffect(() => subscribeChat(channel), [channel]);
  // Messages newer than this count as unread on the chat button. Infinity while the chat is open.
  const [readUpTo, setReadUpTo] = useState(() => Date.now());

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
  // The table being bought into is followed while its buy-in is open, so an empty seat there is known.
  const joiningId = joining?.id ?? '';
  useEffect(() => (joiningId ? subscribeTable(joiningId) : undefined), [joiningId]);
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

  // ---- more than one table ----
  // The list of my tables follows my seat here, and is asked for again every few seconds in case a seat elsewhere was lost.
  const seatedHere = !!liveTable?.me;
  useEffect(() => { void mine.reload(); }, [seatedHere]); // eslint-disable-line react-hooks/exhaustive-deps
  usePoll(mine.reload, 5000);
  const layout = useStore((s) => s.tableLayout);
  const autoJump = useStore((s) => s.autoJump);
  const chooseLayout = (next: 'one' | 'all') => { setState({ tableLayout: next }); void setItem('tables.layout', next); };
  const chooseAutoJump = (on: boolean) => { setState({ autoJump: on }); void setItem('tables.jump', on ? 'on' : 'off'); };
  // Tables I asked to leave. The server holds the seat until the hand in progress ends; here the table is gone at once.
  const [left, setLeft] = useState<string[]>([]);
  // Tables I still hold a seat at. One whose live view says I have left drops out before the list catches up.
  const myIds = (mine.data ?? []).map((t) => t.id).filter((t) => !left.includes(t) && (t === tableId || !allTables[t] || !!allTables[t]!.me));
  // A decision I looked away from on purpose. It does not pull me back; the next one at that table does.
  const lookedAway = useRef<string | null>(null);
  // When the table in front last changed. Cards already in my hand are not dealt to me again just because I switched.
  const switchedAt = useRef(0);
  /** Brings another of my tables to the front, in place: same screen, nothing to load. */
  const go = (to: string, byItself = false) => {
    if (!to || to === tableId) return;
    if (!byItself) lookedAway.current = turnKey(allTables[tableId]);
    setError(null); setReacting(false); setPlayerSeat(null); setSitSeat(null); setReadUpTo(Date.now());
    switchedAt.current = Date.now();
    router.setParams({ id: to });
  };
  // When another table is waiting on me and this one is not, it comes forward by itself. Never while a
  // decision is open here, and never from under an open sheet.
  const jumpedAt = useRef(0);
  const sheetOpen = menu || chat || reacting || sitSeat !== null || playerSeat !== null || sharing !== null || adding !== null || joining !== null;
  // A table whose turn a kept move is about to answer does not need me.
  const answered = (t: string) => !!kept[t] && resolve(kept[t]!, allTables[t]) !== null;
  // Two tables on one page, each with its own buttons: only while I sit at the table in front and at another.
  const showAll = layout === 'all' && myIds.length > 1 && myIds.includes(tableId);
  const [pair, setPair] = useState<string[]>([]);
  const shown = showAll ? halvesShown(myIds, pair, tableId, allTables) : pair;
  const shownKey = shown.join(',');
  useEffect(() => { if (showAll && shownKey !== pair.join(',')) setPair(shownKey ? shownKey.split(',') : []); }, [showAll, shownKey]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Puts a table of mine that is off the page onto it, in place of the one that needs me least. */
  const bring = (to: string, byItself = false) => { setPair(swapIn(shown, to, allTables)); go(to, byItself); };
  // With one table on screen, the one that needs me comes forward. With two on the page, a third that needs me takes a place.
  const jumpTo = autoJump && !sheetOpen && !showAll ? tableToJumpTo(tableId, myIds.filter((t) => t === tableId || !answered(t)), allTables, lookedAway.current) : null;
  useEffect(() => { if (jumpTo) { jumpedAt.current = Date.now(); go(jumpTo, true); } }, [jumpTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const swapTo = autoJump && !sheetOpen && showAll ? tableToSwapIn(shown, myIds, allTables, answered) : null;
  useEffect(() => { if (swapTo) bring(swapTo, true); }, [swapTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const guarded = Date.now() - jumpedAt.current < JUMP_GUARD_MS || raise.guarded;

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

  // A move goes to the table whose button was tapped, for the hand that table is showing.
  const actAt = (at: string, action: PlayerAction) => {
    const handId = allTables[at]?.hand?.handId;
    if (!handId) return;
    run(() => send({ type: 'table.action', tableId: at, handId, action }));
  };
  const act = (action: PlayerAction) => actAt(tableId, action);
  const keep = (kind: Queued['kind'], amount: number) => keepAt(tableId, kind, amount);
  const letGo = () => letGoAt(tableId);
  const halfHandlers: HalfHandlers = {
    onAction: actAt, onKeep: keepAt, onLetGo: letGoAt,
    onRunItTwice: (at, accept) => { const handId = allTables[at]?.hand?.handId; if (handId) run(() => send({ type: 'table.runItTwice', tableId: at, handId, accept })); },
    onSitIn: (at) => run(() => send({ type: 'table.sitOut', tableId: at, sitOut: false })),
    onMenu: (at) => { go(at); setMenu(true); },
  };
  // Sizing a raise at the table in front: the same state feeds the sizes above the dock and the two buttons in it.
  const sizingRaise = raise.open && !!offer && !!hand && !!my;
  const raisePanel = sizingRaise ? {
    offer: offer!, currentBet: hand!.currentBet, bigBlind: bb, allIn: table.config.game !== 'PLO4', sizing: raise.sizing, money, typed: raise.typed, setTyped: raise.setTyped,
    busy: busy || guarded, onBack: () => raise.setOpen(false), onConfirm: act,
  } : null;
  const emptySeat = table.seats.find((seat) => !seat.user);
  // Seated with nothing to do for a while: sitting out, waiting for the next hand (or the big blind, after missing blinds), or alone at the table.
  // (Not simply "no hand": the table has none for a moment between hands, and the panel must not jump then.)
  const idle = !!my && my.holeCards.length === 0 && !my.legal && (
    mySeatView?.status === 'sittingOut' || !!mySeatView?.waiting
    || (!hand && table.seats.filter((seat) => seat.user && seat.status === 'seated').length < 2));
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
    run(async () => { await send({ type: 'table.sit', tableId, seat, buyIn: cents }); setLeft((ids) => ids.filter((t) => t !== tableId)); await mine.reload(); });
  };
  // Leaving one table of several goes to the next one, not out to the lobby.
  const leave = () => {
    setMenu(false);
    run(async () => {
      await send({ type: 'table.leave', tableId });
      const next = myIds.find((t) => t !== tableId);
      if (next) { setLeft((ids) => [...ids, tableId]); go(next); } else router.replace('/home');
    });
  };
  const summaries = new Map((mine.data ?? []).map((t) => [t.id, t.config]));
  const tabs: TabTable[] = tabIds(myIds, tableId).map((t) => {
    const c = t === tableId ? table.config : summaries.get(t) ?? allTables[t]?.config ?? table.config;
    return { id: t, name: c.name, game: GAME_LABEL[c.game], smallBlind: c.smallBlind, bigBlind: c.bigBlind, seats: c.seats };
  });
  const canAdd = myIds.length > 0 && myIds.length < (config?.maxTablesPerPlayer ?? 1);
  const openAdd = () => {
    setAdding([]);
    api<TableSummary[]>('GET', '/tables').then((all) => setAdding((open) => (open === null ? null : all))).catch((e) => { setAdding(null); setError(errorText(e)); });
    api<Friend[]>('GET', '/friends').then(setAddFriends).catch(() => undefined);
  };
  // "Join" in that menu goes straight to the buy-in for that table. I stay where I am until I am seated there.
  const startJoin = (t: TableSummary) => {
    if (!me?.eligibility.canPlay) { setAdding(null); setError(me?.eligibility.reason ?? 'Confirm your location before sitting down.'); return; }
    const preferred = Math.min(t.config.maxBuyIn, Math.max(t.config.minBuyIn, t.config.bigBlind * (config?.buyIn.defaultBigBlinds ?? 100)));
    setJoinBuyIn((Math.min(preferred, Math.max(me.balance, t.config.minBuyIn)) / 100).toFixed(2));
    setAdding(null);
    setJoining(t);
  };
  const joinSeat = joining ? allTables[joining.id]?.seats.find((seat) => !seat.user)?.seat : undefined;
  const confirmJoin = () => {
    const cents = Math.round(parseFloat(joinBuyIn) * 100);
    if (!joining || joinSeat === undefined || !Number.isFinite(cents)) return;
    const to = joining.id;
    setJoining(null);
    run(async () => {
      await send({ type: 'table.sit', tableId: to, seat: joinSeat, buyIn: cents });
      setLeft((ids) => ids.filter((t) => t !== to));
      await mine.reload();
      // Two on the page: the new table takes a place there. One at a time: it comes to the front.
      if (layout === 'all') bring(to); else go(to);
    });
  };

  const seatOfUser = new Map(table.seats.filter((s) => s.user).map((s) => [s.user!.id, s.seat]));
  const bubbles: SeatBubble[] = talk
    .filter((m) => now - m.sentAt < BUBBLE_MS && seatOfUser.has(m.from.id))
    .map((m) => ({ id: m.id, seat: seatOfUser.get(m.from.id)!, text: previewText(m.text), face: stickerOf(m.text)?.face }));
  const unread = talk.filter((m) => m.sentAt > readUpTo && m.from.id !== me?.user.id).length;
  const openChat = () => { setReacting(false); setReadUpTo(Infinity); setChat(true); };
  const closeChat = () => { setReadUpTo(now); setChat(false); };
  const react = (code: string) => { setReacting(false); void send({ type: 'table.emote', tableId, emote: code }).catch((e) => setError(errorText(e))); };
  const say = (text: string) => { setReacting(false); void send({ type: 'chat.send', channel, text }).catch((e) => setError(errorText(e))); };
  const throwAt = (seat: number, code: string) => {
    setPlayerSeat(null);
    void send({ type: 'table.emote', tableId, emote: code, target: seat }).catch((e) => setError(errorText(e)));
  };
  const player = playerSeat === null ? null : table.seats.find((s) => s.seat === playerSeat) ?? null;
  const addFriend = (username: string) => {
    setPlayerSeat(null);
    run(async () => { await api('POST', '/friends', { username }); notify(`Friend request sent to @${username}.`); });
  };
  const myHandSeat = my && hand ? hand.seats.find((s) => s.seat === my.seat) : undefined;
  const justSwitched = Date.now() - switchedAt.current < 500;
  const myFive = my ? reveal?.hole[my.seat] : undefined;

  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right', 'bottom']}>
      <Row style={styles.topBar} between>
        <Pressable testID="table-back" accessibilityRole="button" accessibilityLabel="Back to lobby" onPress={() => router.replace('/home')} style={styles.iconButton}>
          <Icon name="back" color={colors.text} size={22} />
        </Pressable>
        {showAll ? (
          // Each table names itself on its own half, so the bar only counts them.
          <View style={{ flex: 1 }}><Txt testID="tables-count" variant="h3" numberOfLines={1}>{myIds.length} tables</Txt></View>
        ) : (
          <View style={{ flex: 1 }}>
            <Txt variant="h3" numberOfLines={1}>{table.config.name}</Txt>
            <Txt variant="small" tone="dim" numberOfLines={1}>
              {GAME_LABEL[table.config.game]} · {formatCents(table.config.smallBlind)}/{formatCents(table.config.bigBlind)}
              {hand ? ` · Hand #${hand.handNumber}` : ''}
            </Txt>
          </View>
        )}
        {showAll ? <LayoutToggle all onToggle={() => chooseLayout('one')} /> : null}
        {canAdd ? (
          <Pressable testID="table-add" accessibilityRole="button" accessibilityLabel="Open another table" onPress={openAdd} style={styles.iconButton}>
            <Icon name="plus" color={colors.text} size={22} />
          </Pressable>
        ) : null}
        {showAll ? null : (
          <Pressable testID="table-menu" accessibilityRole="button" accessibilityLabel="Table menu" onPress={() => setMenu(true)} style={styles.iconButton}>
            <Icon name="menu" color={colors.text} size={22} />
          </Pressable>
        )}
      </Row>

      {tabs.length > 1 && !showAll ? (
        <TableTabs tabs={tabs} views={allTables} currentId={tableId} now={now} onSwitch={go}
          onShowTwo={myIds.length > 1 ? () => { chooseLayout('all'); if (!myIds.includes(tableId)) go(myIds[0]!); } : undefined} />
      ) : null}

      <View style={{ flex: 1 }}>
        <IceCave />
        <Blizzard />
        {showAll ? (
          <TableHalves tabs={tabs.filter((t) => myIds.includes(t.id))} shown={shown} views={allTables} now={now} kept={kept} busy={busy} inBigBlinds={inBigBlinds}
            onBring={bring} handlers={halfHandlers} />
        ) : (
          <>
        <Felt
          key={tableId} table={table} now={now} money={money} onSeatPress={openSit} emotes={emotes} bubbles={bubbles} motion={motion}
          onPlayerPress={(seat) => { if (my && seat === my.seat) setReacting(true); else setPlayerSeat(seat); }} />
        {/* Talking sits in the two bottom corners of the table, under the thumbs: chat on the left, reactions on the right. */}
        <Pressable testID="table-chat" accessibilityRole="button" accessibilityLabel={unread > 0 ? `Table chat, ${unread} new` : 'Table chat'} onPress={openChat} style={[styles.corner, { left: space.md }, dockLook() === 'c' && { transform: [{ translateY: -58 }] }]}>
          <Icon name="chat" color={colors.text} size={22} />
          {unread > 0 ? <View style={styles.badge}><Txt variant="tiny" style={{ color: colors.onNegative }}>{unread > 9 ? '9+' : unread}</Txt></View> : null}
        </Pressable>
        {my ? (
          <Pressable testID="table-react" accessibilityRole="button" accessibilityLabel="Reactions" onPress={() => setReacting((open) => !open)} style={[styles.corner, { right: space.md }, reacting && { borderColor: colors.accent }]}>
            <Icon name="smile" color={reacting ? colors.accent : colors.text} size={24} />
          </Pressable>
        ) : null}
        {reacting && my ? (
          <>
            <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close reactions" onPress={() => setReacting(false)} />
            <View style={styles.reactWrap} pointerEvents="box-none">
              <Pop still={MOTION_FACTOR[motion] === 0}>
                <View style={styles.reactPanel} testID="react-panel">
                  <View style={styles.reactGrid}>
                    {REACTIONS.map((r) => (
                      <Pressable key={r.code} testID={`react-${r.code}`} accessibilityRole="button" accessibilityLabel={r.label} onPress={() => react(r.code)}
                        style={({ pressed }) => [styles.reactButton, pressed && { backgroundColor: colors.border }]}>
                        <Txt style={styles.reactGlyph}>{r.glyph}</Txt>
                      </Pressable>
                    ))}
                  </View>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm, paddingTop: space.sm }}>
                    {QUICK_LINES.map((line) => (
                      <Pressable key={line} accessibilityRole="button" accessibilityLabel={`Say: ${line}`} onPress={() => say(line)}
                        style={({ pressed }) => [styles.quickLine, pressed && { backgroundColor: colors.border }]}>
                        <Txt variant="small" style={{ fontWeight: '600' }}>{line}</Txt>
                      </Pressable>
                    ))}
                  </ScrollView>
                </View>
              </Pop>
            </View>
          </>
        ) : null}
          </>
        )}
        <Blizzard front />
        {/* Messages lie over the top of the table instead of pushing it down. */}
        <View style={styles.banners} pointerEvents="box-none">
          {!connected ? <Banner tone="warning" text="Connection lost. Reconnecting… your seat is held." /> : null}
          {error ? <Banner tone="negative" text={error} action={{ label: 'OK', onPress: () => setError(null) }} /> : null}
          {table.status === 'closed' ? <Banner tone="warning" text="This table has closed. Your chips are back in your wallet." /> : null}
        </View>
        {/* Raise opens the sizes over the bottom of the table, just above the dock: the table never resizes, and my cards and stack in the dock stay on show. */}
        {!showAll && sizingRaise ? <RaisePanel part="sizes" {...raisePanel!} /> : null}
      </View>

      {showAll ? null : (
      <View style={styles.bottom}>
        <SnowCap deep />
        {my && idle ? (
          // Seated but not in a hand: one line, like watching, so the table gets the rest of the screen.
          <Row between style={styles.watching}>
            <View style={{ flex: 1 }}>
              <Txt testID="idle-status" style={{ fontWeight: '700' }} numberOfLines={1}>
                {mySeatView?.status === 'sittingOut' ? 'Sitting out' : mySeatView?.waiting ? (mySeatView.waitingForBigBlind ? "You're dealt in at the big blind" : "You're dealt in next hand") : 'Waiting for another player'}
              </Txt>
              <Txt variant="small" tone="dim">Stack {money(mySeatView?.stack ?? 0)}</Txt>
            </View>
            {offered ? <Button testID="share-last-hand" small kind="secondary" label="Share hand" onPress={() => setSharing(offered.handId)} /> : null}
            {mySeatView?.status === 'sittingOut' ? <Button testID="sit-in" small label="Deal me in" onPress={() => run(() => send({ type: 'table.sitOut', tableId, sitOut: false }))} /> : null}
          </Row>
        ) : my && dockLook() && !mustAnswerRit && !(offered && !offer) ? (
          <DockMock look={dockLook()!} cards={my.holeCards} folded={!!myHandSeat?.folded}
            offer={hand ? offer : null} live={raise.live} kept={kept[tableId] ?? null} money={money} sizing={raise.sizing}
            currentBet={hand?.currentBet ?? 0} bigBlind={bb} allIn={table.config.game !== 'PLO4'} busy={busy || guarded}
            onAction={act} onKeep={keep} onLetGo={letGo} />
        ) : my ? (
          <>
            <Row between style={styles.myCards}>
              <Row gap={0} style={{ paddingLeft: 4 }}>
                {my.holeCards.length > 0
                  ? my.holeCards.map((c, i) => (
                    // Held like a hand of cards: fanned a little, each one catching the light in turn.
                    <View key={`${hand?.handId}-${c}`} style={{ marginLeft: i === 0 ? 0 : my.holeCards.length > 2 ? -14 : -10, transform: [{ rotate: `${(i - (my.holeCards.length - 1) / 2) * 6}deg` }] }}>
                      <Arrive from="below" delay={justSwitched ? 0 : (180 + i * 90) * MOTION_FACTOR[motion]} duration={justSwitched ? 1 : Math.max(1, 240 * MOTION_FACTOR[motion])}>
                        <PlayingCard
                          card={c} width={my.holeCards.length > 2 ? 50 : 62}
                          dimmed={!!myHandSeat?.folded || (!!myFive && revealAt >= 3 && !myFive.includes(c))} highlight={!!myFive && revealAt >= 3 && myFive.includes(c)}
                          shine={MOTION_FACTOR[motion] === 0 || myHandSeat?.folded ? undefined : 'loop'} shineDelay={700 + i * 220} />
                      </Arrive>
                    </View>
                  ))
                  : <Txt tone="dim">{mySeatView?.status === 'sittingOut' ? 'Sitting out' : mySeatView?.waiting ? 'Waiting to be dealt in' : 'No cards this hand'}</Txt>}
              </Row>
              <View style={styles.beside}>
                {my.handStrength ? (
                  <View style={styles.strength}><Txt testID="hand-strength" tone="accent" style={{ fontWeight: '800' }} numberOfLines={1}>{my.handStrength}</Txt></View>
                ) : null}
                {hand?.winners && myNet !== null ? (
                  <Txt variant="h3" tone={myNet > 0 ? 'positive' : myNet < 0 ? 'negative' : 'dim'}>{formatCents(myNet, { sign: true })}</Txt>
                ) : null}
                {/* My chips, also when the sizes above cover my seat. */}
                <Txt testID="my-stack" variant={sizingRaise ? 'body' : 'small'} tone={sizingRaise ? 'default' : 'dim'} numberOfLines={1} style={sizingRaise ? { fontWeight: '800' } : undefined}>
                  Stack {money(mySeatView?.stack ?? 0)}
                </Txt>
              </View>
            </Row>
            <View style={styles.actions}>
            {sizingRaise ? (
              <RaisePanel part="buttons" {...raisePanel!} />
            ) : mustAnswerRit && hand ? (
              <Row>
                <Txt variant="small" style={{ flex: 1.2 }} numberOfLines={2}>All in. Run the board once or twice?</Txt>
                <Button testID="rit-once" kind="secondary" label="Once" style={{ flex: 1 }} disabled={guarded} onPress={() => run(() => send({ type: 'table.runItTwice', tableId, handId: hand.handId, accept: false }))} />
                <Button testID="rit-twice" label="Twice" style={{ flex: 1 }} disabled={guarded} onPress={() => run(() => send({ type: 'table.runItTwice', tableId, handId: hand.handId, accept: true }))} />
              </Row>
            ) : offer && hand ? (
              <ActionRow offer={offer} live={raise.live} kept={kept[tableId] ?? null} money={money}
                onAction={act} onKeep={keep} onLetGo={letGo} onRaise={() => raise.setOpen(true)} busy={busy || guarded} />
            ) : mySeatView?.status === 'sittingOut' ? (
              <Button testID="sit-in" label="I'm back: deal me in" onPress={() => run(() => send({ type: 'table.sitOut', tableId, sitOut: false }))} />
            ) : offered ? (
              // Right after a hand I played, until the next deal: one tap to send it to friends or my story.
              <Row>
                <Button testID="share-last-hand" style={{ flex: 1 }}
                  label={`Share hand${offered.net ? `  ${formatCents(offered.net, { sign: true })}` : ''}`} onPress={() => setSharing(offered.handId)} />
                <Button testID="share-dont-ask" kind="ghost" label="Don't ask" onPress={stopAsking} />
              </Row>
            ) : (
              // Nothing to decide (folded, all in, or between hands): the same buttons, dim, so the dock never changes shape.
              <ActionRow offer={NO_OFFER} live={false} kept={null} money={money} onAction={act} onKeep={keep} onLetGo={letGo} onRaise={() => undefined} busy off />
            )}
            </View>
          </>
        ) : (
          // Watching needs one line, so the table gets the rest of the screen.
          <Row between style={styles.watching}>
            <View style={{ flex: 1 }}>
              <Txt style={{ fontWeight: '700' }}>Watching</Txt>
              <Txt variant="small" tone="dim">Buy-in {formatCents(table.config.minBuyIn)} to {formatCents(table.config.maxBuyIn)}</Txt>
            </View>
            {emptySeat !== undefined
              ? <Button testID="watch-sit" small label="Sit down" onPress={() => openSit(emptySeat.seat)} />
              : <Txt variant="small" tone="dim">Table is full</Txt>}
          </Row>
        )}
      </View>
      )}

      <Sheet visible={sitSeat !== null} title="Buy in" onClose={() => setSitSeat(null)}>
        <Row between style={{ marginBottom: space.sm }}>
          <Txt variant="small" tone="dim">{formatCents(table.config.minBuyIn)} to {formatCents(table.config.maxBuyIn)}</Txt>
          <Txt variant="small" tone="dim">Balance {formatCents(me?.balance ?? 0)}</Txt>
        </Row>
        <Input testID="buyin-amount" accessibilityLabel="Amount in dollars" value={buyIn} onChangeText={setBuyIn} keyboardType="decimal-pad" />
        <Row style={{ marginBottom: space.md }}>
          {[table.config.minBuyIn, Math.round((table.config.minBuyIn + table.config.maxBuyIn) / 2), table.config.maxBuyIn].map((v) => (
            <Button key={v} small kind="secondary" label={formatCents(v)} onPress={() => setBuyIn((v / 100).toFixed(2))} style={{ flex: 1 }} />
          ))}
        </Row>
        <Button testID="confirm-sit" label="Sit down" onPress={confirmSit} />
        <Txt variant="tiny" tone="dim" center style={{ marginTop: space.sm }}>No rake. Your chips go back to your wallet when you leave.</Txt>
      </Sheet>

      <Sheet visible={menu} title={table.config.name} onClose={() => setMenu(false)}>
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
        <Row between style={styles.menuRow}>
          <Txt>{themeName === 'dark' ? 'Moving northern lights' : 'Falling snow'}</Txt>
          <Switch testID="menu-weather" accessibilityLabel="Weather effects" value={weatherOn} onValueChange={setWeather} trackColor={{ true: colors.accent, false: colors.border }} />
        </Row>
        <Row between style={styles.menuRow}>
          <Txt>Offer to share after each hand</Txt>
          <Switch testID="menu-ask-share" accessibilityLabel="Offer to share after each hand" value={askShare} onValueChange={chooseAskShare} trackColor={{ true: colors.accent, false: colors.border }} />
        </Row>
        {tabs.length > 1 ? (
          <Row between style={styles.menuRow}>
            <Txt style={{ flex: 1 }}>Bring a table forward when it is my turn</Txt>
            <Switch testID="menu-auto-jump" accessibilityLabel="Bring a table forward when it is my turn" value={autoJump} onValueChange={chooseAutoJump} trackColor={{ true: colors.accent, false: colors.border }} />
          </Row>
        ) : null}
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
          </>
        ) : null}
        <Txt variant="small" tone="dim" style={{ marginBottom: space.md }}>
          {table.config.seats} seats · {table.config.actionSeconds}s to act · time bank {table.config.timeBankSeconds}s (free)
          {table.config.straddle ? ' · straddle on' : ''}{table.config.bombPot.enabled ? ` · bomb pot every ${table.config.bombPot.everyHands} hands` : ''}
          {table.config.runItTwice === 'ask' ? ' · run it twice offered' : ''}
        </Txt>
        {shareable ? <Button testID="menu-share-hand" label="Share my last hand" onPress={() => { setMenu(false); setSharing(shareable.handId); }} style={{ marginBottom: space.sm }} /> : null}
        <Button kind="secondary" label="Hand history" onPress={() => { setMenu(false); router.push('/hands'); }} style={{ marginBottom: space.sm }} />
        {my ? <Button testID="leave-table" kind="danger" label="Leave table and cash out" onPress={leave} /> : null}
      </Sheet>

      <ShareHandSheet handId={sharing} onClose={() => setSharing(null)} />

      <Sheet visible={adding !== null} title="Add a table" onClose={() => setAdding(null)}>
        <View testID="add-table-menu">
          <TableBrowser tables={adding !== null && adding.length > 0 ? adding : null} friends={addFriends} exclude={myIds} onOpen={startJoin} friendFaces
            empty="No other open tables right now." />
          <Txt variant="tiny" tone="dim" center style={{ marginTop: space.sm }}>You can play up to {config?.maxTablesPerPlayer ?? 1} tables at once.</Txt>
        </View>
      </Sheet>

      <Sheet visible={joining !== null} title={joining ? `Buy in · ${joining.config.name}` : 'Buy in'} onClose={() => setJoining(null)}>
        {joining ? (
          <>
            <Row between style={{ marginBottom: space.sm }}>
              <Txt variant="small" tone="dim">{GAME_LABEL[joining.config.game]} · {formatCents(joining.config.smallBlind)}/{formatCents(joining.config.bigBlind)}</Txt>
              <Txt variant="small" tone="dim">Balance {formatCents(me?.balance ?? 0)}</Txt>
            </Row>
            <Input testID="join-amount" accessibilityLabel="Amount in dollars" value={joinBuyIn} onChangeText={setJoinBuyIn} keyboardType="decimal-pad" />
            <Row style={{ marginBottom: space.md }}>
              {[joining.config.minBuyIn, Math.round((joining.config.minBuyIn + joining.config.maxBuyIn) / 2), joining.config.maxBuyIn].map((v) => (
                <Button key={v} small kind="secondary" label={formatCents(v)} onPress={() => setJoinBuyIn((v / 100).toFixed(2))} style={{ flex: 1 }} />
              ))}
            </Row>
            <Button testID="confirm-join" label={allTables[joining.id] && joinSeat === undefined ? 'Table is full' : 'Sit down'} disabled={joinSeat === undefined} onPress={confirmJoin} />
            <Txt variant="tiny" tone="dim" center style={{ marginTop: space.sm }}>No rake. You keep your seat at the table you are playing.</Txt>
          </>
        ) : null}
      </Sheet>

      <Sheet visible={chat} title="Table chat" onClose={closeChat} scroll={false}>
        <View style={{ height: 380 }}><ChatPanel channel={channel} compact /></View>
      </Sheet>

      <Sheet visible={player !== null} title={player?.user?.displayName ?? 'Player'} onClose={() => setPlayerSeat(null)}>
        {player?.user ? (
          <>
            <Row gap={space.md} style={{ marginBottom: space.lg }}>
              <Bust user={player.user} size={72} />
              <View style={{ flex: 1 }}>
                <Txt tone="dim">@{player.user.username}</Txt>
                <Txt variant="h3">{money(player.stack)} at this table</Txt>
              </View>
            </Row>
            {my ? (
              <>
                <Txt variant="small" tone="dim" style={{ marginBottom: space.sm }}>Send across the table</Txt>
                <Row gap={space.sm} style={{ marginBottom: space.lg }}>
                  {THROWABLES.map((t) => (
                    <Pressable key={t.code} testID={`throw-${t.code}`} accessibilityRole="button" accessibilityLabel={`Send a ${t.label.toLowerCase()}`}
                      onPress={() => throwAt(player.seat, t.code)} style={({ pressed }) => [styles.throwButton, pressed && { backgroundColor: colors.border }]}>
                      <Txt style={styles.reactGlyph}>{t.glyph}</Txt>
                      <Txt variant="tiny" tone="dim" numberOfLines={1}>{t.label}</Txt>
                    </Pressable>
                  ))}
                </Row>
              </>
            ) : null}
            {player.user.id !== me?.user.id ? <Button kind="secondary" label="Add friend" onPress={() => addFriend(player.user!.username)} /> : null}
          </>
        ) : null}
      </Sheet>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  topBar: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  iconButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  corner: {
    position: 'absolute', bottom: space.md, width: 48, height: 48, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1.5, borderColor: colors.border,
    alignItems: 'center', justifyContent: 'center', boxShadow: '0 3px 10px rgba(0,0,0,0.3)',
  },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.negative, alignItems: 'center', justifyContent: 'center' },
  reactWrap: { position: 'absolute', left: space.md, right: space.md, bottom: 48 + space.md + space.sm, alignItems: 'flex-end' },
  reactPanel: {
    backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.border, padding: space.md, maxWidth: 366,
    boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
  },
  reactGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  reactButton: { width: 43, height: 43, borderRadius: 22, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  reactGlyph: { fontSize: 22, lineHeight: 28, textAlign: 'center' },
  quickLine: { paddingHorizontal: 12, height: 36, borderRadius: 18, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, justifyContent: 'center' },
  throwButton: { flex: 1, minHeight: 64, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', gap: 2 },
  strength: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.accent, paddingHorizontal: 12, paddingVertical: 2, flexShrink: 1 },
  bottom: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md, backgroundColor: colors.dock, borderTopWidth: 1, borderTopColor: colors.border },
  // While you are seated the bottom panel keeps one height whether it holds the betting controls, a
  // question or a line of text. Otherwise the table above it would resize every time the turn passes.
  // While you only watch it is a single slim row.
  myCards: { marginBottom: 6, height: 92 },
  // Beside my cards: what I hold and my stack, over the pot shortcuts.
  beside: { flex: 1, marginLeft: space.md, alignSelf: 'stretch', alignItems: 'flex-end', justifyContent: 'center', gap: 4 },
  actions: { height: ACTION_ROW_HEIGHT, justifyContent: 'center' },
  watching: { minHeight: 44, gap: space.md },
  banners: { position: 'absolute', left: space.md, right: space.md, top: 0, gap: space.sm },
  menuRow: { paddingVertical: space.sm, minHeight: 48 },
});
