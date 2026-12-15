import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { HandHistory } from '@poker/protocol';
import { GAME_LABEL, formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { Breakdown } from '@/components/replay/Breakdown';
import { inBigBlinds, moneyOf } from '@/lib/social';
import { Timeline } from '@/components/replay/Timeline';
import { Felt } from '@/components/table/Felt';
import { Bust, Row, Txt } from '@/components/ui';
import { handName } from '@/lib/handOdds';
import { chancesAt, heroSeat, leadChanges, moments, replayTable } from '@/lib/replay';
import type { MotionSpeed } from '@/lib/tableMotion';
import { colors, radius, space } from '@/theme';

/** How long each moment stays up while the hand plays, at normal speed. */
const STEP_MS = 1150;
const NO_EMOTES: never[] = [];

/**
 * The hand replayer. The hand plays again on the real table: the same felt, the same avatars
 * pulling the same faces, chips and cards moving as they did. Under it, each shown hand's chance
 * to win as it stood at that moment, and the whole hand as one picture you can drag along.
 * Only cards this viewer may see are ever here; the server sends no others.
 */
export function Replayer(props: { hand: HandHistory; footer?: React.ReactNode }) {
  const { hand } = props;
  // A hand posted in big blinds is printed in big blinds everywhere, never dollars.
  const money = useMemo(() => moneyOf(hand), [hand]);
  const list = useMemo(() => moments(hand, money), [hand, money]);
  const turns = useMemo(() => leadChanges(hand, list), [hand, list]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [fast, setFast] = useState(false);
  // Chips and cards move when the hand goes forward one moment; a jump just shows the new position.
  const [motion, setMotion] = useState<MotionSpeed>('normal');
  const [details, setDetails] = useState(false);
  const last = Math.max(0, list.length - 1);
  const moment = list[Math.min(index, last)];

  useEffect(() => { setIndex(0); setPlaying(true); }, [hand.handId]);
  useEffect(() => {
    if (!playing) return;
    if (index >= last) { setPlaying(false); return; }
    const timer = setTimeout(() => { setMotion(fast ? 'fast' : 'normal'); setIndex((i) => Math.min(last, i + 1)); }, fast ? STEP_MS * 0.5 : STEP_MS);
    return () => clearTimeout(timer);
  }, [playing, index, last, fast]);

  const jump = (to: number) => { setPlaying(false); setMotion('off'); setIndex(Math.max(0, Math.min(last, to))); };
  const step = (by: number) => { setPlaying(false); setMotion(by === 1 ? 'normal' : 'off'); setIndex((i) => Math.max(0, Math.min(last, i + by))); };
  const toggle = () => {
    if (!playing && index >= last) { setMotion('off'); setIndex(0); }
    setPlaying((on) => !on);
  };

  const end = moment?.end ?? 0;
  const upNext = list[index + 1]?.kind === 'action' ? list[index + 1]!.seat : null;
  const table = useMemo(() => replayTable(hand, end, upNext), [hand, end, upNext]);
  const odds = useMemo(() => chancesAt(hand, end), [hand, end]);
  const hero = heroSeat(hand);
  const board = table.hand?.boards[0] ?? [];
  const holding = table.me && table.me.holeCards.length > 0 ? handName(hand.game, table.me.holeCards, board) : null;
  const player = (seat: number | null) => hand.players.find((p) => p.seat === seat) ?? null;
  const actor = moment && moment.seat !== null ? player(moment.seat) : null;
  const tints = [colors.accent, colors.positive, colors.mention, colors.warning, colors.negative, colors.info];
  // The hand's owner keeps the first colour whoever else is shown.
  const tintOf = (seat: number) => {
    const others = hand.players.filter((p) => p.seat !== hero).map((p) => p.seat);
    return seat === hero ? tints[0]! : tints[1 + (others.indexOf(seat) % (tints.length - 1))]!;
  };

  if (!moment) return <View style={styles.empty}><Txt tone="dim" center>Nothing was recorded for this hand.</Txt></View>;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        <Felt table={table} now={0} money={money} onSeatPress={() => undefined} emotes={NO_EMOTES} motion={motion} />
      </View>

      <View style={styles.panel}>
        <Row between style={styles.heroRow}>
          <Row gap={space.sm}>
            {table.me && table.me.holeCards.length > 0 ? (
              <Row gap={0}>
                {table.me.holeCards.map((card, i) => (
                  <View key={card} style={{ marginLeft: i === 0 ? 0 : -6, transform: [{ rotate: `${(i - (table.me!.holeCards.length - 1) / 2) * 5}deg` }] }}>
                    <PlayingCard card={card} width={table.me!.holeCards.length > 2 ? 32 : 38} />
                  </View>
                ))}
              </Row>
            ) : null}
            {holding ? <View style={styles.holding}><Txt testID="replay-holding" variant="small" tone="accent" style={{ fontWeight: '800' }}>{holding}</Txt></View> : null}
          </Row>
          {odds ? (
            <View style={styles.odds} testID="replay-odds" accessibilityLabel={`Chance to win: ${odds.chances.map((c) => `${player(c.seat)?.user.displayName} ${Math.round(c.share * 100)} percent`).join(', ')}`}>
              <Row between gap={space.sm}>
                {odds.chances.map((c) => (
                  <Row key={c.seat} gap={3}>
                    {player(c.seat) ? <Bust user={player(c.seat)!.user} size={22} /> : null}
                    <Txt variant="small" style={{ fontWeight: '800', color: tintOf(c.seat) }}>{Math.round(c.share * 100)}%</Txt>
                  </Row>
                ))}
              </Row>
              <View style={styles.oddsBar}>
                {odds.chances.map((c) => <View key={c.seat} style={{ flex: Math.max(0.0001, c.share), backgroundColor: tintOf(c.seat) }} />)}
              </View>
              <Txt variant="tiny" tone="dim" numberOfLines={1}>{odds.hidden > 0 ? `Chance to win · ${odds.hidden} hidden` : 'Chance to win'}</Txt>
            </View>
          ) : null}
        </Row>

        <Row between style={{ minHeight: 30 }}>
          <Row gap={space.sm} style={{ flex: 1 }}>
            {actor ? <Bust user={actor.user} size={26} /> : null}
            <Txt testID="replay-caption" numberOfLines={1} style={{ fontWeight: '700', flexShrink: 1 }}>{moment.label}</Txt>
            {turns.includes(index) ? <View testID="replay-turned" style={styles.turned}><Txt variant="tiny" style={{ color: colors.bg, fontWeight: '800' }}>NEW FAVOURITE</Txt></View> : null}
          </Row>
          <Txt variant="small" tone="dim">{index + 1} of {list.length}</Txt>
        </Row>

        <Timeline moments={list} index={index} onSeek={jump} turns={turns} />

        <Row gap={space.sm} style={{ marginTop: space.sm }}>
          <Pressable testID="replay-back" accessibilityRole="button" accessibilityLabel="Back one step" onPress={() => step(-1)} style={[styles.key, styles.square]}><Txt style={styles.glyph}>◀</Txt></Pressable>
          <Pressable testID="replay-play" accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : index >= last ? 'Play again' : 'Play'} onPress={toggle} style={[styles.key, styles.play]}>
            <Txt style={{ color: colors.onAccent, fontWeight: '800' }}>{playing ? 'Pause' : index >= last ? 'Play again' : 'Play'}</Txt>
          </Pressable>
          <Pressable testID="replay-next" accessibilityRole="button" accessibilityLabel="Forward one step" onPress={() => step(1)} style={[styles.key, styles.square]}><Txt style={styles.glyph}>▶</Txt></Pressable>
          <Pressable testID="replay-speed" accessibilityRole="button" accessibilityLabel={fast ? 'Speed: double. Switch to normal.' : 'Speed: normal. Switch to double.'} onPress={() => setFast((on) => !on)} style={[styles.key, styles.square, fast && { borderColor: colors.accent }]}>
            <Txt style={{ fontWeight: '800', color: fast ? colors.accent : colors.text }}>{fast ? '2×' : '1×'}</Txt>
          </Pressable>
          <Pressable testID="replay-details" accessibilityRole="button" accessibilityLabel="The whole hand at a glance" onPress={() => { setPlaying(false); setDetails(true); }} style={[styles.key, { paddingHorizontal: space.md }]}>
            <Txt style={{ fontWeight: '700' }}>Breakdown</Txt>
          </Pressable>
        </Row>
        <Txt variant="tiny" tone="dim" center style={{ marginTop: 6 }} numberOfLines={1}>
          {inBigBlinds(hand)
            ? `${GAME_LABEL[hand.game]} · amounts in big blinds`
            : `${GAME_LABEL[hand.game]} · ${formatCents(hand.stakes.smallBlind)}/${formatCents(hand.stakes.bigBlind)} · ${hand.tableName} · ${new Date(hand.playedAt).toLocaleDateString()}`}
        </Txt>
      </View>

      <Breakdown hand={hand} moments={list} index={index} visible={details} onClose={() => setDetails(false)}
        onSeek={(to) => { setDetails(false); jump(to); }} footer={props.footer} />
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, justifyContent: 'center', padding: space.xl },
  panel: { paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.md, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  heroRow: { minHeight: 58, marginBottom: 2 },
  holding: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.accent, paddingHorizontal: 10, paddingVertical: 2 },
  odds: { flex: 1, maxWidth: 190, marginLeft: space.md, gap: 3 },
  oddsBar: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.surfaceRaised, gap: 2 },
  key: { height: 44, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  square: { width: 44 },
  play: { flex: 1, backgroundColor: colors.accent, borderColor: colors.accent },
  turned: { backgroundColor: colors.positive, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  glyph: { fontSize: 14, color: colors.text },
});
