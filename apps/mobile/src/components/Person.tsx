import { useId, useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { encodeLook, type Expression, type Look } from '@/lib/look';
import { personBadgeSvg, personSvg } from '@/lib/personArt';

/** Each picture on the screen needs its own names for the shapes it cuts with. */
function useArtId(): string {
  return `pa${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/**
 * A player's avatar standing free: head and shoulders with nothing behind, to stand at a table or
 * on a profile. `size` is its width; it is a tenth taller than it is wide.
 */
export function Person(props: { look: Look; size: number; expression?: Expression }) {
  const id = useArtId();
  const code = encodeLook(props.look);
  const xml = useMemo(() => personSvg(props.look, { expression: props.expression, id }), [code, props.expression, id]); // eslint-disable-line react-hooks/exhaustive-deps
  // A size worked out from a measured box can be below nothing until that box has been laid out.
  const size = Math.max(0, props.size);
  return <SvgXml xml={xml} width={size} height={size * 1.1} />;
}

/** A player's avatar in a round frame on its own backdrop, for lists, chat and anywhere small. */
export function PersonBadge(props: { look: Look; size: number; expression?: Expression }) {
  const id = useArtId();
  const code = encodeLook(props.look);
  const xml = useMemo(() => personBadgeSvg(props.look, { expression: props.expression, id }), [code, props.expression, id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={{ width: props.size, height: props.size, borderRadius: props.size / 2, overflow: 'hidden' }}>
      <SvgXml xml={xml} width={props.size} height={props.size} />
    </View>
  );
}
