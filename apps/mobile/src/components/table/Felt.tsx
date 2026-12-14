import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import type { HandSeatView, SeatView, TableView } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { PlayingCard } from '@/components/PlayingCard';
import { ChipStack, TableArt } from '@/components/table/Art';
import { Person } from '@/components/Person';
import { Arrive, Burst, FlightLayer, Flip, FloatUp, Pop, StandOut, Throw, Veil } from '@/components/table/Motion';
import { Lights, Snow, Stars } from '@/components/Weather';
import { useRevealStep } from '@/lib/hooks';
import { lookOf, type Expression } from '@/lib/look';
import { reactionFace, reactionFor } from '@/lib/reactions';
import { REVEAL_AT, revealOf } from '@/lib/showdown';
import type { TableEmote } from '@/lib/store';
import { useWeather } from '@/lib/weather';
import { MOTION_FACTOR, changeFlights, dealPlan, type Flight, type Geometry, type MotionSpeed } from '@/lib/tableMotion';
import { colors, font, radius, themeName } from '@/theme';

/**
 * A seat is a "pod": the player's avatar standing behind a plate with their name and stack. There
 * is no frame round the avatar: it sits at the table as a person does, and its face follows the
 * game (pleased to win, asleep when sitting out, whatever reaction it just sent). The clock runs
 * round the edge of the plate. Every pod is one fixed size whatever it is showing, so nothing on
 * the table shifts when an action, a clock or a result comes and goes.
 */
const POD_W = 84;
const POD_H = 82;
const PLATE_TOP = 42;
const PLATE_H = POD_H - PLATE_TOP;
// The avatar: how wide it is drawn and how far its head rises above the pod.
const PERSON_W = 66;
const PERSON_RISE = 20;
// How far from the centre the seats sit, as a share of the space (see position()).
const SEAT_RX = 39;
const SEAT_RY = 39;
const BET_H = 22;
// Room for two rows of the smaller cards (a board run twice), kept even when one row or none is showing.
const BOARD_SLOT_H = 2 * Math.round(34 * 1.4) + 6;
// The centre of the table is a stack of fixed-height slots (see styles), so the pot pill sits this far above the middle.
const POT_ABOVE_CENTRE = (30 + 6 + BOARD_SLOT_H + 6 + 30) / 2 - 15;
// The clock is a line round the plate's edge.
const CLOCK_R = radius.md - 1;
const CLOCK_LENGTH = 2 * (POD_W - 2 - 2 * CLOCK_R) + 2 * (PLATE_H - 2 - 2 * CLOCK_R) + 2 * Math.PI * CLOCK_R;

/**
 * Seat positions round the table, as percentages. Offset 0 is the bottom centre (the viewer).
 * The oval is squared off a little, which moves the side seats towards the corners and leaves
 * room in front of them for their bets, clear of the pot and the board.
 */
function position(offset: number, count: number, rx: number, ry: number): { x: number; y: number } {
  let angle = Math.PI / 2 + (2 * Math.PI * offset) / count;
  // With four or eight round the table a seat would land exactly at each side, on top of the board.
  // Those two are lifted towards the corners. (Tables seat two, six or nine; a replay seats whoever was dealt in.)
  if (count % 4 === 0 && offset * 4 === count) angle += count === 4 ? Math.PI / 6 : Math.PI / 18;
  if (count % 4 === 0 && offset * 4 === count * 3) angle -= count === 4 ? Math.PI / 6 : Math.PI / 18;
  const up = Math.sin(angle);
  return { x: 50 + rx * Math.cos(angle), y: 50 + ry * Math.sign(up) * Math.abs(up) ** 0.7 };
}

/**
 * Where a seat's bet lies, in pixels from the middle of its pod: in front of the player, on the
 * side nearer the board. Seats in the top half bet below themselves (under the action tag), seats
 * in the bottom half above; side seats lean in a little.
 */
function betOffset(plate: { x: number; y: number }): { x: number; y: number } {
  const lean = plate.x < 45 ? 16 : plate.x > 55 ? -16 : 0;
  return plate.y < 52 ? { x: lean, y: POD_H / 2 + 27 } : { x: lean, y: -POD_H / 2 - PERSON_RISE - 14 };
}

const ACTION_LABEL: Record<string, string> = {
  fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', allIn: 'All in',
  smallBlind: 'SB', bigBlind: 'BB', straddle: 'Straddle', ante: 'Ante',
};
/** The colour of the small tag under a seat that says what the player last did. */
function actionTone(type: string): { bg: string; text: string } {
  if (type === 'bet' || type === 'raise') return { bg: colors.positive, text: colors.bg };
  if (type === 'allIn') return { bg: colors.negative, text: colors.onNegative };
  if (type === 'call' || type === 'check') return { bg: colors.accent, text: colors.onAccent };
  return { bg: colors.surfaceRaised, text: colors.textDim };
}

export interface SeatBubble {
  id: string; seat: number; text: string;
  /** The face the speaker's avatar pulls while the bubble shows (a sticker's face). */
  face?: Expression;
}

export function Felt(props: {
  table: TableView;
  now: number;
  money: (cents: number) => string;
  onSeatPress: (seat: number) => void;
  /** A tap on a seat somebody is in. */
  onPlayerPress?: (seat: number) => void;
  emotes: TableEmote[];
  /** What players just said in the table chat, drawn as speech bubbles by their seats. */
  bubbles?: SeatBubble[];
  motion: MotionSpeed;
}) {
  const { table, now, money } = props;
  const hand = table.hand;
  const count = table.seats.length;
  const mySeat = table.me?.seat ?? 0;
  const handSeat = (seat: number): HandSeatView | undefined => hand?.seats.find((s) => s.seat === seat);
  const boards = hand?.boards ?? [];
  const cardWidth = boards.length > 1 ? 34 : 42;
  const winnersBySeat = new Map<number, number>();
  hand?.winners?.forEach((w) => winnersBySeat.set(w.seat, (winnersBySeat.get(w.seat) ?? 0) + w.amount));
  const bigBlind = Math.max(1, table.config.bigBlind);

  // ---- motion: cards dealt round the table, bets going in, the pot collected and paid out ----
  const factor = MOTION_FACTOR[props.motion];
  const still = factor === 0;
  // The weather round the table follows its own switch, and stops with the rest when animations are off.
  const weather = useWeather() && !still;
  const dark = themeName === 'dark';
  const [size, setSize] = useState({ w: 0, h: 0 });
  const geometry = useMemo<Geometry>(() => {
    const at = (seat: number, rx: number, ry: number) => {
      const p = position((seat - mySeat + count) % count, count, rx, ry);
      return { x: (p.x / 100) * size.w, y: (p.y / 100) * size.h };
    };
    return {
      plate: (seat) => at(seat, SEAT_RX, SEAT_RY),
      seatCards: (seat) => {
        const p = at(seat, SEAT_RX, SEAT_RY);
        return { x: p.x + (p.x > size.w * 0.55 ? -30 : 30), y: p.y - POD_H / 2 + 22 };
      },
      bet: (seat) => {
        const p = at(seat, SEAT_RX, SEAT_RY);
        const offset = betOffset(position((seat - mySeat + count) % count, count, SEAT_RX, SEAT_RY));
        return { x: p.x + offset.x, y: p.y + offset.y };
      },
      pot: { x: size.w / 2, y: size.h / 2 - POT_ABOVE_CENTRE },
      deck: { x: size.w / 2, y: size.h / 2 },
    };
  }, [size.w, size.h, mySeat, count]);
  // A showdown is revealed in steps: the table goes dark, the winner's cards light up and stand out,
  // the five cards that play are picked out, then the win is celebrated and the lights come back up.
  const reveal = useMemo(() => revealOf(table), [table]);
  const step = useRevealStep(reveal && hand ? hand.handId : null, factor);
  const lightsDown = !!reveal && step >= 1 && step <= 4;
  const picked = !!reveal && step >= 3;
  const [flights, setFlights] = useState<Flight[]>([]);
  const landed = useCallback((id: string) => setFlights((list) => list.filter((flight) => flight.id !== id)), []);
  // No deal is played for the hand that was already under way when the table was opened.
  const opened = useRef(false);
  const deal = useMemo(
    () => (opened.current && size.w > 0 ? dealPlan(table, geometry, factor) : null),
    // Planned once per hand, from the first view of it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hand?.handId],
  );
  useEffect(() => { opened.current = true; }, []);
  useEffect(() => { if (deal) setFlights((list) => [...list, ...deal.flights].slice(-48)); }, [deal]);
  const before = useRef<TableView | null>(null);
  useEffect(() => {
    const was = before.current;
    before.current = table;
    if (!was || was.id !== table.id || size.w === 0) return;
    const added = changeFlights(was, table, geometry, factor, revealOf(table) ? REVEAL_AT.win * factor : 0);
    if (added.length > 0) setFlights((list) => [...list, ...added].slice(-48));
  }, [table, geometry, factor, size.w]);

  // How many cards of each board were already face up, so the cards of a flop turn over one after another.
  const shown = useRef<{ handId: string | null; counts: number[] }>({ handId: null, counts: [] });
  if (shown.current.handId !== (hand?.handId ?? null)) shown.current = { handId: hand?.handId ?? null, counts: [] };
  const alreadyShown = shown.current.counts;
  useEffect(() => { shown.current.counts = boards.map((board) => board.length); });

  // Reactions are stamped with this phone's clock when they arrive, so they are aged by it too.
  const clock = Date.now();
  const throws = props.emotes.filter((e) => e.target !== null && clock - e.at < 1400);

  // Where the seats are, so the table's decoration can keep clear of them.
  const seatPoints = useMemo(() => table.seats.map((seat) => geometry.plate(seat.seat)), [table.seats.length, geometry]); // eslint-disable-line react-hooks/exhaustive-deps

  const winnerSeats = [...winnersBySeat.keys()];
  const winnerLine = !hand?.winners || winnerSeats.length === 0 ? null
    : winnerSeats.length > 1 ? 'Split pot'
      : `${table.seats.find((s) => s.seat === winnerSeats[0])?.user?.displayName ?? 'Winner'} wins${hand.winners[0]?.handDescription ? ` · ${hand.winners[0].handDescription}` : ''}`;

  return (
    <View style={styles.wrap} onLayout={(e) => setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
      {/* Dark theme: the northern lights hang behind the far end of the table, with stars out at the edges. */}
      {weather && dark ? (
        <>
          <View style={styles.lights} pointerEvents="none"><Lights moving /></View>
          <Stars width={size.w} count={12} rim everyMs={13000} />
        </>
      ) : null}
      <TableArt width={size.w} height={size.h} moving={weather} seats={seatPoints} />
      {/* Light theme: snow drifts down across the felt, under the cards and the players. */}
      {weather && !dark ? <Snow width={size.w} height={size.h} count={22} /> : null}
      <View style={styles.watermark} pointerEvents="none"><Bear size={42} /></View>

      {/* Three slots of fixed height (pot, board, notes), so the pot and the board never move. */}
      <Veil on={lightsDown} duration={300 * factor} />
      {/* Once the five are picked out, the board stands above the dark with the cards that do not play dimmed. */}
      <View style={[styles.center, picked && { zIndex: 6 }]} pointerEvents="none">
        <View style={styles.potSlot}>
          {hand && hand.totalPot > 0 ? (
            <Pop key={hand.totalPot} still={still}>
              <View style={styles.pot} accessibilityLabel={`Pot ${money(hand.totalPot)}`}>
                <ChipStack bigBlinds={hand.totalPot / bigBlind} size={15} />
                <Text style={styles.potText}>{money(hand.totalPot)}</Text>
              </View>
            </Pop>
          ) : null}
        </View>
        <View style={styles.boardSlot}>
          {boards.map((board, b) => (
            <View key={b} style={[styles.board, { width: 5 * cardWidth + 4 * 4, height: Math.round(cardWidth * 1.4) }]} accessibilityLabel={boards.length > 1 ? `Board ${b + 1}` : 'Board'}>
              {board.map((card, i) => {
                const delay = Math.max(0, i - (alreadyShown[b] ?? 0)) * 130 * factor;
                const plays = picked && !!reveal?.board[b]?.includes(card);
                const face = (
                  <Flip
                    delay={delay} duration={still ? 1 : 340 * factor}
                    back={<PlayingCard card={null} width={cardWidth} />}
                    front={<PlayingCard card={card} width={cardWidth} shine={still ? undefined : 'once'} shineDelay={delay + 300 * factor} highlight={plays} dimmed={picked && !plays} />} />
                );
                // Always wrapped, so a card is not turned over again when the five are picked out.
                return <StandOut key={`${hand?.handId}-${card}`} on={plays} scale={1.07} dy={-7} duration={260 * factor}>{face}</StandOut>;
              })}
            </View>
          ))}
          {!hand ? <Text style={[font.small, { color: colors.table.onFelt, textAlign: 'center' }]}>Waiting for players…</Text> : null}
        </View>
        <View style={styles.noteSlot}>
          {winnerLine && (!reveal || picked) ? (
            <Pop still={still}><View style={styles.winnerPill}><Text style={styles.winnerText} numberOfLines={1}>{winnerLine}</Text></View></Pop>
          ) : (
            <>
              {hand?.isBombPot ? <Text style={[font.tiny, { color: colors.table.onFeltLoud }]}>BOMB POT</Text> : null}
              {hand && hand.pots.length > 1 ? (
                <Text style={[font.tiny, { color: colors.table.onFelt }]} numberOfLines={1}>
                  {hand.pots.map((p, i) => `${i === 0 ? 'Main' : `Side ${i}`} ${money(p.amount)}`).join(' · ')}
                </Text>
              ) : null}
            </>
          )}
        </View>
      </View>

      {table.seats.map((seat: SeatView) => {
        const offset = (seat.seat - mySeat + count) % count;
        const plate = position(offset, count, SEAT_RX, SEAT_RY);
        const chip = geometry.bet(seat.seat);
        const place = { left: `${plate.x}%` as const, top: `${plate.y}%` as const };
        // Cards and the dealer button sit on the side of the seat that faces the middle of the table.
        const cardsLeft = plate.x > 55;

        if (!seat.user) {
          const canSit = table.me === null;
          return (
            <Pressable
              key={seat.seat} testID={`seat-${seat.seat}`}
              accessibilityRole="button" accessibilityLabel={`Empty seat ${seat.seat + 1}`}
              disabled={!canSit}
              onPress={() => props.onSeatPress(seat.seat)}
              style={[styles.pod, place, styles.emptyPod, !canSit && { opacity: 0.45 }]}>
              <View style={styles.emptySeat}>
                {canSit ? <Text style={styles.emptyPlus}>+</Text> : null}
                <Text style={[font.tiny, { color: colors.textDim, fontWeight: '700' }]}>{canSit ? 'Sit here' : 'Empty'}</Text>
              </View>
            </Pressable>
          );
        }

        const hs = handSeat(seat.seat);
        // My own cards are held below the table, not drawn at my seat. Someone watching has no seat of their own.
        const mine = table.me?.seat === seat.seat;
        const acting = hand?.actingSeat === seat.seat;
        const isButton = hand?.buttonSeat === seat.seat;
        // At a showdown nobody is marked as the winner until the lights have gone down and their cards come up.
        const won = !reveal || step >= 2 ? winnersBySeat.get(seat.seat) : undefined;
        const lit = !!reveal && reveal.winners.includes(seat.seat) && step >= 2;
        const playing = reveal?.hole[seat.seat] ?? [];
        const emote = props.emotes.filter((e) => e.target === null && e.seat === seat.seat && clock - e.at < 3200).at(-1);
        const bubble = props.bubbles?.filter((b) => b.seat === seat.seat).at(-1);
        const deadline = hand?.actionDeadline ?? null;
        const total = table.config.actionSeconds * 1000;
        const remaining = acting && deadline ? Math.max(0, deadline - now) : 0;
        const fraction = acting && deadline ? Math.min(1, remaining / total) : 0;
        const clockColor = hand?.usingTimeBank || fraction < 0.25 ? colors.negative : fraction < 0.5 ? colors.warning : colors.table.plateActive;
        const edge = won ? colors.positive : acting ? colors.table.plateActive : colors.table.plateBorder;
        const faded = hs?.folded || seat.status === 'sittingOut' || seat.status === 'away';
        // No tag for an all-in: the stack line already says so, in red.
        const action = hs?.lastAction && !won && !hand?.winners && !hs.allIn && hs.lastAction.type !== 'allIn' ? hs.lastAction.type : null;
        const tone = action ? actionTone(action) : null;
        const stackLine = won ? `+${money(won)}` : hs?.allIn ? 'All in' : seat.status === 'sittingOut' ? 'Sitting out' : seat.disconnected ? 'Reconnecting…' : money(seat.stack);
        const bubbleBelow = plate.y < 24;
        // The face the avatar pulls: a reaction just sent comes first, then how the hand is going.
        const lost = !!hand?.winners && (!reveal || step >= 2) && !!hs?.inHand && !hs.folded && !won;
        const expression: Expression = emote ? reactionFace(emote.emote)
          : bubble?.face ? bubble.face
          : won ? 'happy'
            : seat.status === 'sittingOut' || seat.status === 'away' ? 'sleep'
              : lost ? 'sad'
                : acting && fraction < 0.5 ? 'think'
                  : 'neutral';

        return (
          <View key={seat.seat} style={[StyleSheet.absoluteFill, lit && lightsDown && { zIndex: 6 }]} pointerEvents="box-none">
            {hs && hs.bet > 0 && size.w > 0 ? (
              <View style={[styles.betSlot, { left: chip.x, top: chip.y }]} pointerEvents="none">
                <View style={styles.bet}>
                  <ChipStack bigBlinds={hs.bet / bigBlind} size={14} />
                  <Text style={styles.betText} numberOfLines={1}>{money(hs.bet)}</Text>
                </View>
              </View>
            ) : null}
            <Pressable
              testID={`seat-${seat.seat}`}
              accessibilityRole="button"
              accessibilityLabel={`${seat.user.displayName}, stack ${money(seat.stack)}${acting ? ', to act' : ''}${hs?.folded ? ', folded' : ''}`}
              onPress={() => props.onPlayerPress?.(seat.seat)}
              style={[styles.pod, place]}>
              <View style={[StyleSheet.absoluteFill, faded && { opacity: 0.5 }]}>
                {/* Face-down cards, tucked behind the player on the side facing the table. They appear as the dealt cards land. */}
                {hs?.inHand && !hs.folded && !hs.cards && !mine ? (
                  <View style={[styles.backs, cardsLeft ? { left: -2 } : { right: -2 }]}>
                    <Arrive key={hand?.handId} delay={deal?.arrive.get(seat.seat) ?? 0} duration={still ? 1 : 90 * factor} from="above">
                      <View style={{ flexDirection: 'row' }}>
                        {Array.from({ length: Math.min(4, hs.hiddenCards) }, (_, i) => (
                          <View key={i} style={{ marginLeft: i === 0 ? 0 : -9, transform: [{ rotate: `${(i - (Math.min(4, hs.hiddenCards) - 1) / 2) * 12}deg` }] }}>
                            <PlayingCard card={null} width={18} />
                          </View>
                        ))}
                      </View>
                    </Arrive>
                  </View>
                ) : null}

                <View style={styles.person} pointerEvents="none"><Person look={lookOf(seat.user)} size={PERSON_W} expression={expression} /></View>

                <View style={[styles.plate, { borderColor: edge }, acting ? styles.plateActing : null, won ? styles.plateWon : null]}>
                  <Text style={styles.name} numberOfLines={1}>{seat.user.displayName}</Text>
                  <Text style={[styles.stack, won ? { color: colors.text } : hs?.allIn ? { color: colors.negative } : null]} numberOfLines={1}>{stackLine}</Text>
                </View>
                {/* The clock: a line that runs out round the edge of the plate. */}
                {acting ? (
                  <Svg width={POD_W} height={PLATE_H} style={styles.clock} pointerEvents="none">
                    <Rect
                      x={1.75} y={1.75} width={POD_W - 3.5} height={PLATE_H - 3.5} rx={CLOCK_R} fill="none" stroke={clockColor} strokeWidth={3.5} strokeLinecap="round"
                      strokeDasharray={`${CLOCK_LENGTH} ${CLOCK_LENGTH}`} strokeDashoffset={CLOCK_LENGTH * (1 - fraction)} />
                  </Svg>
                ) : null}
                {isButton ? <View style={[styles.dealer, cardsLeft ? { right: -5 } : { left: -5 }]}><Text style={styles.dealerText}>D</Text></View> : null}
              </View>

              {/* Cards shown at showdown are turned face up beside the player, on the side facing the table. */}
              {/* My own cards are held under the table, except when they win a showdown: then they are shown here like anyone's. */}
              {hs?.inHand && !hs.folded && hs.cards && (!mine || lit) ? (
                <View style={[styles.shown, cardsLeft ? { right: POD_W - 22, justifyContent: 'flex-end' } : { left: POD_W - 22 }]}>
                  <StandOut on={lit} scale={1.5} dx={cardsLeft ? -12 : 12} dy={-8} duration={320 * factor}>
                    <View style={{ flexDirection: 'row' }}>
                      {hs.cards.map((card, i) => {
                        // First all of the winner's cards are lit; then only the ones that play.
                        const plays = playing.includes(card);
                        return (
                          <View key={card} style={{ marginLeft: i === 0 ? 0 : hs.cards!.length > 2 ? -12 : -4, transform: [{ rotate: `${(i - (hs.cards!.length - 1) / 2) * 7}deg` }] }}>
                            <Flip
                              delay={i * 90 * factor} duration={still ? 1 : 300 * factor}
                              back={<PlayingCard card={null} width={28} />}
                              front={<PlayingCard card={card} width={28} highlight={reveal ? lit && (!picked || plays) : !!won} dimmed={lit && picked && !plays} />} />
                          </View>
                        );
                      })}
                    </View>
                  </StandOut>
                </View>
              ) : null}

              {tone && action ? (
                <View style={styles.tagSlot} pointerEvents="none">
                  <Pop key={`${hand?.street}-${action}-${hs?.lastAction?.amount}`} still={still}>
                    <View style={[styles.tag, { backgroundColor: tone.bg }]}><Text style={[styles.tagText, { color: tone.text }]}>{ACTION_LABEL[action] ?? action}</Text></View>
                  </Pop>
                </View>
              ) : hs?.handDescription ? (
                <View style={styles.tagSlot} pointerEvents="none">
                  <View style={[styles.tag, { backgroundColor: won ? colors.positive : colors.surfaceRaised, maxWidth: POD_W + 24 }]}>
                    <Text style={[styles.tagText, { color: won ? colors.bg : colors.text }]} numberOfLines={1}>{hs.handDescription}</Text>
                  </View>
                </View>
              ) : null}

              {won && !still && (!reveal || step >= 4) ? (
                <View style={styles.winSlot} pointerEvents="none">
                  <Burst delay={reveal ? 0 : 420 * factor} />
                  <FloatUp key={hand?.handId} delay={reveal ? 0 : 420 * factor}><Text style={styles.winText}>+{money(won)}</Text></FloatUp>
                </View>
              ) : null}

              {emote ? (
                <View style={styles.emoteSlot} pointerEvents="none">
                  <Pop key={emote.id} still={still}>
                    <View style={styles.emote} accessibilityLabel={`${seat.user.displayName}: ${reactionFor(emote.emote).label}`}>
                      <Text style={styles.emoteGlyph}>{reactionFor(emote.emote).glyph}</Text>
                    </View>
                  </Pop>
                </View>
              ) : null}

              {bubble ? (
                <View
                  pointerEvents="none"
                  style={[
                    styles.bubbleSlot,
                    bubbleBelow ? { top: POD_H + 14 } : { bottom: POD_H - 6 },
                    plate.x < 35 ? { left: 0, alignItems: 'flex-start' } : plate.x > 65 ? { right: 0, alignItems: 'flex-end' } : { left: (POD_W - 150) / 2, alignItems: 'center' },
                  ]}>
                  <Pop key={bubble.id} still={still}>
                    <View style={styles.bubble}><Text style={styles.bubbleText} numberOfLines={2}>{bubble.text}</Text></View>
                  </Pop>
                </View>
              ) : null}
            </Pressable>
          </View>
        );
      })}

      {/* Chips in the air cross above the dark. */}
      <View style={[StyleSheet.absoluteFill, { zIndex: 7 }]} pointerEvents="none"><FlightLayer flights={flights} onDone={landed} /></View>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {size.w > 0 ? throws.map((e) => (
          <Throw key={e.id} from={geometry.plate(e.seat)} to={geometry.plate(e.target ?? e.seat)} glyph={reactionFor(e.emote).glyph} still={still} />
        )) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, minHeight: 340 },
  lights: { position: 'absolute', left: 0, right: 0, top: -6, height: '62%', opacity: 0.7 },
  // The mascot at the heart of the table: in the middle of the great snow crystal (light) or the star chart (dark). The board lies over it once it is dealt.
  watermark: { position: 'absolute', left: 0, right: 0, top: '50%', marginTop: -21, alignItems: 'center', opacity: 0.3 },
  center: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 6 },
  potSlot: { height: 30, alignItems: 'center', justifyContent: 'center' },
  boardSlot: { height: BOARD_SLOT_H, alignItems: 'center', justifyContent: 'center', gap: 6 },
  noteSlot: { height: 30, alignItems: 'center', justifyContent: 'flex-start', gap: 2 },
  pot: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 6, backgroundColor: colors.table.potPill, borderRadius: radius.pill,
    paddingHorizontal: 12, paddingVertical: 5, borderWidth: 1, borderColor: colors.table.chip,
  },
  potText: { fontSize: 13.5, lineHeight: 17, fontWeight: '800', color: colors.table.pot, fontVariant: ['tabular-nums'] },
  winnerPill: { backgroundColor: colors.table.potPill, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 4, borderWidth: 1, borderColor: colors.positive, maxWidth: 250 },
  winnerText: { fontSize: 12, fontWeight: '800', color: colors.table.pot },
  board: { flexDirection: 'row', gap: 4 },
  pod: { position: 'absolute', width: POD_W, height: POD_H, marginLeft: -POD_W / 2, marginTop: -POD_H / 2 },
  emptyPod: { alignItems: 'center', justifyContent: 'center' },
  // An empty seat is an empty plate with a dashed edge, where a player's plate would be.
  emptySeat: {
    width: POD_W - 8, height: PLATE_H - 4, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.table.plateBorder,
    backgroundColor: colors.table.plateEmpty, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center',
  },
  emptyPlus: { fontSize: 16, lineHeight: 18, fontWeight: '800', color: colors.textDim },
  person: { position: 'absolute', top: -PERSON_RISE, left: (POD_W - PERSON_W) / 2 },
  clock: { position: 'absolute', left: 0, top: PLATE_TOP },
  plateActing: { boxShadow: `0 0 14px ${colors.table.plateActive}` },
  plateWon: { boxShadow: `0 0 16px ${colors.positive}` },
  plate: {
    position: 'absolute', left: 0, right: 0, top: PLATE_TOP, height: POD_H - PLATE_TOP,
    backgroundColor: colors.table.plate, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.table.plateBorder,
    paddingTop: 5, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center',
    boxShadow: '0 3px 8px rgba(0,0,0,0.3)',
  },
  name: { fontSize: 10.5, lineHeight: 13, fontWeight: '600', color: colors.textDim, maxWidth: POD_W - 12 },
  stack: { fontSize: 13.5, lineHeight: 16, fontWeight: '800', color: colors.table.stack, fontVariant: ['tabular-nums'] },
  backs: { position: 'absolute', top: 8 },
  shown: { position: 'absolute', top: -2, flexDirection: 'row' },
  dealer: {
    position: 'absolute', top: PLATE_TOP - 9, width: 18, height: 18, borderRadius: 9, backgroundColor: colors.table.dealer,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.table.onDealer, boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
  },
  dealerText: { fontSize: 10, lineHeight: 12, fontWeight: '900', color: colors.table.onDealer },
  // The slot is centred on the bet's spot; the pill inside is as wide as its amount needs.
  betSlot: { position: 'absolute', width: 120, height: BET_H, marginLeft: -60, marginTop: -BET_H / 2, alignItems: 'center' },
  bet: {
    height: BET_H, borderRadius: BET_H / 2, backgroundColor: colors.table.betPill, borderWidth: 1, borderColor: colors.table.chip,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 7,
  },
  betText: { fontSize: 11.5, fontWeight: '700', color: colors.text, fontVariant: ['tabular-nums'] },
  // Hangs off the bottom edge of the pod rather than sitting inside it, so it adds no height.
  tagSlot: { position: 'absolute', left: -12, right: -12, top: POD_H - 3, alignItems: 'center' },
  tag: { borderRadius: radius.pill, paddingHorizontal: 8, height: 17, justifyContent: 'center', boxShadow: '0 1px 3px rgba(0,0,0,0.35)' },
  tagText: { fontSize: 10, lineHeight: 12, fontWeight: '800', letterSpacing: 0.3, textTransform: 'uppercase' },
  winSlot: { position: 'absolute', left: -30, right: -30, top: 8, alignItems: 'center' },
  winText: { fontSize: 18, fontWeight: '900', color: colors.positive, textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 4 },
  emoteSlot: { position: 'absolute', left: 0, right: 0, top: -30, alignItems: 'center' },
  emote: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: colors.surface, borderWidth: 2, borderColor: colors.accent,
    alignItems: 'center', justifyContent: 'center', boxShadow: '0 3px 8px rgba(0,0,0,0.35)',
  },
  emoteGlyph: { fontSize: 22, lineHeight: 28, textAlign: 'center' },
  bubbleSlot: { position: 'absolute', width: 150 },
  bubble: {
    backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1.5, borderColor: colors.accent, paddingHorizontal: 9, paddingVertical: 5,
    maxWidth: 150, boxShadow: '0 3px 8px rgba(0,0,0,0.35)',
  },
  bubbleText: { fontSize: 12.5, lineHeight: 16, fontWeight: '600', color: colors.text },
});
