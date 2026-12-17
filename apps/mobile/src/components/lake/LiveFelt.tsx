import { memo, useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { chairs, Furniture } from './Resort';
import { formatCents } from '@poker/protocol';
import { PlayingCard } from '@/components/PlayingCard';
import { ChipIcon } from '@/components/table/Art';
import { Arrive } from '@/components/table/Motion';
import { Avatar, Txt } from '@/components/ui';
import type { PublicTable } from '@/lib/lake';


const Face = memo(Avatar);

function Glow({ size, animate, flash = false }: { size: number; animate: boolean; flash?: boolean }) {
  const [alpha] = useState(() => new Animated.Value(1));
  useEffect(() => {
    const fade = (toValue: number, duration: number) => Animated.timing(alpha, {
      toValue, duration, useNativeDriver: Platform.OS !== 'web', isInteraction: false,
    });
    if (!animate) { alpha.setValue(flash ? 0 : 1); return; }
    const light = flash ? fade(0, 810) : Animated.loop(Animated.sequence([fade(.42, 840), fade(1, 840)]));
    light.start();
    return () => light.stop();
  }, [alpha, animate, flash]);
  return <Animated.View style={{ position: 'absolute', width: size, height: flash ? size*.43 : size, borderRadius: size,
    backgroundColor: flash ? '#CEFDF1' : '#FFDB91', opacity: alpha,
    boxShadow: flash ? '0px 7px 24px #ACFFF2' : '0px 0px 12px 3px #FFBD59' }} />;
}

function Bet({ x, y, size, animate }: { x: number; y: number; size: number; animate: boolean }) {
  const [progress] = useState(() => new Animated.Value(animate ? 0 : 1));
  useEffect(() => {
    if (!animate) { progress.setValue(1); return; }
    const move = Animated.timing(progress, { toValue: 1, duration: 250, useNativeDriver: Platform.OS !== 'web' });
    move.start();
    return () => move.stop();
  }, [animate, progress]);
  const slide = (d: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [0, d * .29] });
  return (
    <Animated.View style={{ position: 'absolute', margin: -size / 2, transform: [{ translateX: slide(x) }, { translateY: slide(y) }] }}>
      <ChipIcon size={size} />
    </Animated.View>
  );
}

export function LiveFelt({ data, width, friends, animate, count, omaha }: {
  data: PublicTable | null; width: number; friends: Set<string>; animate: boolean; count: number; omaha: boolean;
}) {
  const height = width * 120 / 220;
  const hand = data?.hand;
  const cardSize = Math.floor(width * ((hand?.boards.length ?? 0) > 1 ? .067 : .093));
  const size = Math.round(width * .104);
  return (
    <View pointerEvents="none" style={{ width, height, alignSelf: 'center' }}>
      {animate && hand && hand.boards[0]?.length > 0 && <View style={styles.board}>
        <Glow flash size={width*.82} animate key={hand.id + hand.boards[0].length} />
      </View>}
      <Furniture count={count} width={width} />
      {data?.seats.map((seat) => {
        const xy = chairs[count]?.[seat.seat];
        if (!xy || !seat.user) return null;
        const x = xy[0]/220, y = xy[1]/120;
        const player = hand?.seats.find((s) => s.seat === seat.seat);
        const turn = hand?.acting === seat.seat;
        const friend = !!seat.user && friends.has(seat.user.id);
        const win = hand?.winners?.some((w) => w.seat === seat.seat);
        const ring = turn || win ? '#FFDA88' : friend ? '#6FFFE6' : '#B7CFCE';
        return (
          <View key={seat.seat} style={{ position: 'absolute', left: x * width, top: y * height }}>
            <View style={[styles.chair, { width: size, height: size, top: -size/2, left: -size/2,
              opacity: player?.folded ? .67 : 1 }]}>
              {(turn || win) && <Glow size={size+3} animate={animate} />}
              <View style={{ borderRadius: size, borderWidth: friend ? 1.6 : 1, borderColor: ring,
                boxShadow: friend ? '0px 0px 6px #4EEDD8' : '0px 2px 4px #081616' }}>
                <Face user={seat.user} size={size - 2} />
              </View>
            </View>
            {player?.inHand && !player.folded && !hand?.winners ? (
              <View style={{ position: 'absolute', flexDirection: 'row', left: size * .14, top: size * .17 }}>
                {(omaha ? [0,1,2,3] : [0,1]).map((i) => <View key={i} style={[styles.back, { width: size*.21, height: size*.29,
                  marginLeft: -size*(omaha ? .123 : .07), transform: [{ rotate: (i - (omaha ? 1.5 : .5)) * 14 + 'deg' }] }]} />)}
              </View>
            ) : null}
            {player?.bet && !hand?.winners ? <Bet key={hand?.id + '-' + hand?.street + '-' + player.bet} animate={animate}
              x={(.5 - x) * width} y={(.5 - y) * height} size={11} /> : null}
          </View>
        );
      })}
      {data && !hand && <View style={styles.board}>
        <Txt style={styles.status}>WAITING</Txt>
      </View>}
      {hand ? <View style={[styles.board, { bottom: height*.03 }]}>
        {!hand.boards[0]?.length && <Txt style={styles.status}>PREFLOP</Txt>}
        {hand.boards.map((board, idx) => (
          <View key={idx} style={{ flexDirection: 'row', gap: 1 }}>
            {board.map((card) => animate
              ? <Arrive from="flip" key={hand.id + card}><PlayingCard card={card} width={cardSize} /></Arrive>
              : <PlayingCard key={card} card={card} width={cardSize} />)}
          </View>
        ))}
        {hand.boards.length === 1 ? <View style={styles.pot}>
          <Txt variant="small" center style={{ color: '#FFE3A6', fontSize: 15, lineHeight: 17, fontWeight: '800' }}>
            Pot {formatCents(hand.pot)}
          </Txt>
        </View> : null}
      </View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  chair: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  back: { borderRadius: 1.2, backgroundColor: '#1F565E', borderWidth: .7, borderColor: '#E6E3CF' },
  board: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 1 },
  status: { color: '#B4DAD1', fontSize: 10, fontWeight: '700', letterSpacing: 1.4 },
  pot: { paddingHorizontal: 4 },
});
