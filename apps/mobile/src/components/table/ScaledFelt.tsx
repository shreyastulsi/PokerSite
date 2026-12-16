import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type { TableView } from '@poker/protocol';
import { formatCents } from '@poker/protocol';
import { Felt } from '@/components/table/Felt';
import { useNow } from '@/lib/hooks';
import { fitFelt, fitWideFelt } from '@/lib/multiTable';
import { useRunOut } from '@/lib/runOut';
import { useStore, type TableEmote } from '@/lib/store';
import { colors, radius } from '@/theme';

const NO_EMOTES: TableEmote[] = [];
const money = (cents: number) => formatCents(cents);
const nothing = () => undefined;

/**
 * The real table, drawn small: the same felt, seats, cards, chips and motion as the table screen,
 * laid out at a phone's size and shrunk as one picture to fit the box. It shows exactly what the
 * table screen would show this viewer, and nothing in it can be tapped.
 */
export function ScaledFelt(props: { view: TableView | null | undefined; width: number; height: number; testID?: string }) {
  const config = useStore((s) => s.config);
  // An all-in board is paced here as it is on the table screen, so a small table never gives the ending away early.
  const shown = useRunOut(props.view ?? undefined, config?.runOut);
  return <FeltPicture view={shown} width={props.width} height={props.height} testID={props.testID} />;
}

/**
 * The picture itself, for a view that is already paced. `wide` lays the table out to the shape of
 * the box (two tables sharing a page) instead of upright with empty space either side.
 */
export function FeltPicture(props: { view: TableView | null | undefined; width: number; height: number; wide?: boolean; testID?: string }) {
  const motion = useStore((s) => s.motion);
  const shown = props.view;
  const emotes = useStore((s) => (shown ? s.emotes[shown.id] : undefined) ?? NO_EMOTES);
  const skew = useRef(0);
  const version = shown?.version;
  useEffect(() => { if (shown) skew.current = shown.serverTime - Date.now(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps
  const now = useNow(250) + skew.current;
  const fit = props.wide ? fitWideFelt(props.width, props.height) : fitFelt(props.width, props.height);
  return (
    <View testID={props.testID} pointerEvents="none" style={{ width: props.width, height: props.height, overflow: 'hidden', borderRadius: radius.md, backgroundColor: colors.bg }}>
      {shown && fit.scale > 0 ? (
        <View style={{ position: 'absolute', width: fit.width, height: fit.height, left: (props.width - fit.width) / 2, top: (props.height - fit.height) / 2, transform: [{ scale: fit.scale }] }}>
          <Felt key={shown.id} table={shown} now={now} money={money} onSeatPress={nothing} emotes={emotes} motion={motion} />
        </View>
      ) : null}
    </View>
  );
}
