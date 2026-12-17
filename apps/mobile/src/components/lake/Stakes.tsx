import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Row, Txt } from '@/components/ui';
import { alpha } from '@/lib/colorMix';
import { destinationInfo, type Destination } from '@/lib/lake';
import { colors, themeName } from '@/theme';

const dark = themeName === 'dark';
const ink = dark ? '#98F4DD' : '#00635E';

export function Chevron({ direction }: { direction: 'left' | 'right' | 'down' }) {
  return (
    <Svg width={15} height={15} viewBox="0 0 16 16">
      <Path
        d={direction === 'down' ? 'M4 6L8 10L12 6' : direction === 'left' ? 'M10 3L5 8L10 13' : 'M6 3L11 8L6 13'}
        fill="none"
        stroke={ink}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
      />
    </Svg>
  );
}

export function StakeControl({
  title,
  detail,
  previous,
  next,
  step,
  open,
}: {
  title: string;
  detail?: string;
  previous?: string;
  next?: string;
  step: (by: number) => void;
  open?: () => void;
}) {
  const arrow = (by: number, destination?: string) => (
    <Pressable
      testID={by > 0 ? 'lake-next' : 'lake-previous'}
      accessibilityLabel={destination ?? (by > 0 ? 'Last option' : 'First option')}
      accessibilityRole="button"
      disabled={!destination}
      accessibilityState={{ disabled: !destination }}
      onPress={() => step(by)}
      style={({ pressed }) => [styles.arrow, { opacity: !destination ? 0.22 : pressed ? 0.5 : 1 }]}
    >
      <Chevron direction={by > 0 ? 'right' : 'left'} />
    </Pressable>
  );
  const { width, fontScale } = useWindowDimensions();
  const arrows = (!!previous || !!next) && width >= 360 && fontScale <= 1.2;
  return (
    <View style={styles.switcher}>
      {arrows && arrow(-1, previous)}
      <Pressable
        testID="lake-destinations"
        disabled={!open}
        accessibilityRole={open ? 'button' : 'text'}
        accessibilityLabel={[open && 'Choose stakes or club', title, detail].filter(Boolean).join(', ')}
        onPress={open}
        style={({ pressed }) => [styles.center, pressed && { opacity: 0.62 }]}
      >
        <Row gap={2} style={{ maxWidth: '100%' }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.76}
            style={[styles.blinds, { fontSize: width < 385 ? 13 : 14 }]}
          >
            {title}
          </Text>
          {open && <Chevron direction="down" />}
        </Row>
        {!!detail && (
          <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.78} style={styles.detail}>
            {detail}
          </Text>
        )}
      </Pressable>
      {arrows && arrow(1, next)}
    </View>
  );
}

export function StakesMenu({
  homes,
  current,
  pick,
}: {
  homes: Destination[];
  current?: string;
  pick: (h: Destination) => void;
}) {
  return (
    <>
      {[false, true].map((club) => {
        const group = homes.filter((h) => h.club === club);
        if (!group.length) return null;
        return (
          <View key={String(club)} style={{ gap: 5, marginBottom: 12 }}>
            <Txt variant="tiny" tone="dim" style={{ letterSpacing: 1.4, marginBottom: 4 }}>
              {club ? 'PRIVATE CLUBS' : 'BLINDS'}
            </Txt>
            {group.map((h) => {
              const { buyIn, open, games } = destinationInfo(h);
              const selected = h.id === current;
              return (
                <Pressable
                  key={h.id}
                  onPress={() => pick(h)}
                  accessibilityRole="button"
                  testID={'lake-pick-' + h.id}
                  accessibilityState={{ selected }}
                  style={({ pressed }) => [
                    styles.option,
                    selected && styles.selected,
                    pressed && { opacity: 0.65 },
                  ]}
                >
                  <View style={{ flex: 1, gap: 3 }}>
                    <Txt style={{ fontWeight: '700', fontVariant: ['tabular-nums'] }}>{h.title}</Txt>
                    <Txt variant="small" tone="dim">
                      {buyIn}
                    </Txt>
                  </View>
                  <View style={{ alignItems: 'flex-end', gap: 3 }}>
                    <Txt variant="small" style={{ fontWeight: '700', color: open ? ink : colors.textDim }}>
                      {open ? open + ' seat' + (open === 1 ? '' : 's') + ' open' : 'Full'}
                    </Txt>
                    <Txt variant="small" tone="dim">
                      {games}
                    </Txt>
                  </View>
                  <View style={[styles.radio, selected && { borderColor: ink }]}>
                    {selected && <View style={styles.dot} />}
                  </View>
                </Pressable>
              );
            })}
          </View>
        );
      })}
    </>
  );
}

const styles = StyleSheet.create({
  switcher: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    backgroundColor: dark ? '#123C45' : '#D2F0ED',
    borderRadius: 14,
    borderColor: alpha(ink, 0.22),
    borderWidth: 1,
    marginHorizontal: 4,
  },
  arrow: { minHeight: 44, width: 36, justifyContent: 'center', alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center', flex: 1, minHeight: 44, paddingVertical: 4 },
  blinds: {
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -0.3,
    flexShrink: 1,
    color: ink,
  },
  detail: { fontSize: 11, fontWeight: '500', color: dark ? '#C4E5E6' : '#27585E', marginTop: 1 },
  option: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
    backgroundColor: alpha(colors.text, 0.04),
    borderRadius: 14,
  },
  selected: { borderColor: alpha(ink, 0.65), backgroundColor: alpha(ink, 0.1) },
  radio: {
    alignItems: 'center',
    justifyContent: 'center',
    height: 17,
    width: 17,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.textDim,
  },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: ink },
});
