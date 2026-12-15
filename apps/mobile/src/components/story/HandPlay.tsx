import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type { HandHistory } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Felt } from '@/components/table/Felt';
import { PlayingCard } from '@/components/PlayingCard';
import { FELT_WIDTH, fitFelt } from '@/lib/multiTable';
import { moments, replayTable, type Moment } from '@/lib/replay';
import { storyPace, storyShares } from '@/lib/storyPlay';
import type { MotionSpeed } from '@/lib/tableMotion';
import { colors, radius } from '@/theme';

const NO_EMOTES: never[] = [];
const nothing = () => undefined;

export interface HandPlayState {
  /** The moment on screen now. */
  moment: Moment | null;
  index: number;
  count: number;
  /** How far through the hand this moment's end is, 0 to 1, and how long the moment lasts. */
  share: number;
  stepMs: number;
  done: boolean;
}

/**
 * A finished hand playing by itself, paced as a highlight (see storyPlay). `paused` holds it where it
 * is; `loop` starts it again a moment after it ends; `onDone` fires once when it reaches the end.
 * Give it a new `hand` and it starts from the deal.
 */
export function useHandPlay(hand: HandHistory | null, options: { paused?: boolean; loop?: boolean; onDone?: () => void; money?: (amount: number) => string } = {}) {
  const money = options.money ?? formatCents;
  const list = useMemo(() => (hand ? moments(hand, money) : []), [hand, money]);
  const pace = useMemo(() => storyPace(list), [list]);
  const shares = useMemo(() => storyShares(pace), [pace]);
  const [index, setIndex] = useState(0);
  const [motion, setMotion] = useState<MotionSpeed>('off');
  const last = Math.max(0, list.length - 1);
  const onDone = useRef(options.onDone);
  onDone.current = options.onDone;

  useEffect(() => { setIndex(0); setMotion('off'); }, [hand]);
  useEffect(() => {
    if (options.paused || list.length === 0) return;
    const timer = setTimeout(() => {
      if (index < last) { setMotion('normal'); setIndex(index + 1); }
      else if (options.loop) { setMotion('off'); setIndex(0); }
      else onDone.current?.();
    }, (pace[index] ?? 1000) + (index >= last && options.loop ? 1800 : 0));
    return () => clearTimeout(timer);
  }, [index, last, list.length, pace, options.paused, options.loop]);

  const moment = list[Math.min(index, last)] ?? null;
  const upNext = list[index + 1]?.kind === 'action' ? list[index + 1]!.seat : null;
  const table = useMemo(() => (hand && moment ? replayTable(hand, moment.end, upNext) : null), [hand, moment, upNext]);
  const state: HandPlayState = { moment, index, count: list.length, share: shares[index] ?? 0, stepMs: pace[index] ?? 0, done: index >= last };
  return { table, motion, state };
}

/**
 * The real table, shrunk to a box, showing a hand as it plays. Nothing on it can be pressed.
 * It only ever holds cards the server let this viewer see.
 */
export function HandStage(props: { play: ReturnType<typeof useHandPlay>; width: number; height: number; money?: (amount: number) => string; testID?: string }) {
  const fit = fitFelt(props.width, props.height);
  const { table, motion } = props.play;
  return (
    <View testID={props.testID} pointerEvents="none" style={{ width: props.width, height: props.height, overflow: 'hidden', borderRadius: radius.md, backgroundColor: colors.bg }}>
      {table && fit.scale > 0 ? (
        <View style={{ position: 'absolute', width: fit.width, height: fit.height, left: (props.width - fit.width) / 2, top: (props.height - fit.height) / 2, transform: [{ scale: fit.scale }] }}>
          <Felt table={table} now={0} money={props.money ?? ((cents) => formatCents(cents))} onSeatPress={nothing} emotes={NO_EMOTES} motion={motion} />
          {/* The table keeps the cards of whoever it is told from off the felt, so they are laid beside that seat here. */}
          {table.me && table.me.holeCards.length > 0 ? (
            <View testID="story-poster-cards" style={{ position: 'absolute', left: FELT_WIDTH / 2 + 46, bottom: 22, flexDirection: 'row' }}>
              {table.me.holeCards.map((card, i, all) => (
                <View key={card} style={{ marginLeft: i === 0 ? 0 : all.length > 2 ? -16 : -8, transform: [{ rotate: `${(i - (all.length - 1) / 2) * 6}deg` }] }}>
                  <PlayingCard card={card} width={all.length > 2 ? 36 : 42} />
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
