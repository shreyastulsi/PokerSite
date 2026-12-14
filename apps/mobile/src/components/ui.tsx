import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import type { PublicUser } from '@poker/protocol';
import { Bear } from '@/components/Bear';
import { Person, PersonBadge } from '@/components/Person';
import { lookOf, type Expression } from '@/lib/look';
import { colors, font, radius, space } from '@/theme';

export function Screen(props: {
  children: ReactNode; title?: string; back?: boolean; right?: ReactNode; scroll?: boolean; padded?: boolean;
  /** Something drawn behind the top of the screen, such as the sky glow. */
  backdrop?: ReactNode;
}) {
  const body = props.scroll === false
    ? <View style={[styles.flex, props.padded !== false && styles.padded]}>{props.children}</View>
    : (
      <ScrollView
        style={styles.flex}
        contentContainerStyle={[props.padded !== false && styles.padded, { paddingBottom: space.xxl }]}
        keyboardShouldPersistTaps="handled">
        {props.children}
      </ScrollView>
    );
  return (
    <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
      {props.backdrop}
      {(props.title || props.back) && (
        <View style={styles.header}>
          {props.back ? (
            <Pressable
              accessibilityRole="button" accessibilityLabel="Back" hitSlop={12}
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
              style={styles.backButton}>
              <Text style={styles.backGlyph}>‹</Text>
            </Pressable>
          ) : null}
          <Text style={styles.headerTitle} numberOfLines={1}>{props.title}</Text>
          <View style={styles.headerRight}>{props.right}</View>
        </View>
      )}
      {body}
    </SafeAreaView>
  );
}

type Tone = 'default' | 'dim' | 'faint' | 'accent' | 'positive' | 'negative';
const toneColor: Record<Tone, string> = {
  default: colors.text, dim: colors.textDim, faint: colors.textFaint,
  accent: colors.accent, positive: colors.positive, negative: colors.negative,
};
export function Txt(props: {
  children: ReactNode; variant?: 'h1' | 'h2' | 'h3' | 'body' | 'small' | 'tiny'; tone?: Tone;
  style?: StyleProp<TextStyle>; numberOfLines?: number; center?: boolean; selectable?: boolean; testID?: string;
}) {
  return (
    <Text
      testID={props.testID}
      selectable={props.selectable}
      numberOfLines={props.numberOfLines}
      style={[font[props.variant ?? 'body'], { color: toneColor[props.tone ?? 'default'] }, props.center && { textAlign: 'center' }, props.style]}>
      {props.children}
    </Text>
  );
}

export function Button(props: {
  label: string; onPress: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost';
  disabled?: boolean; busy?: boolean; small?: boolean; style?: StyleProp<ViewStyle>; testID?: string;
}) {
  const kind = props.kind ?? 'primary';
  const disabled = props.disabled || props.busy;
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed }) => [
        styles.button, props.small && styles.buttonSmall,
        kind === 'primary' && { backgroundColor: pressed ? colors.accentPressed : colors.accent },
        kind === 'secondary' && { backgroundColor: pressed ? colors.border : colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
        kind === 'danger' && { backgroundColor: pressed ? colors.negativePressed : colors.negative },
        kind === 'ghost' && { backgroundColor: pressed ? colors.surfaceRaised : 'transparent' },
        disabled && { opacity: 0.45 },
        props.style,
      ]}>
      {props.busy
        ? <ActivityIndicator color={kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.onNegative : colors.text} />
        : (
          <Text style={[styles.buttonLabel, props.small && { fontSize: 13 }, { color: kind === 'primary' ? colors.onAccent : kind === 'danger' ? colors.onNegative : kind === 'ghost' ? colors.accent : colors.text }]}>
            {props.label}
          </Text>
        )}
    </Pressable>
  );
}

export function Card(props: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; testID?: string }) {
  if (props.onPress) {
    return (
      <Pressable testID={props.testID} accessibilityRole="button" onPress={props.onPress}
        style={({ pressed }) => [styles.card, pressed && { backgroundColor: colors.surfaceRaised }, props.style]}>
        {props.children}
      </Pressable>
    );
  }
  return <View testID={props.testID} style={[styles.card, props.style]}>{props.children}</View>;
}

export function Input(props: TextInputProps & { label?: string; error?: string | null }) {
  const { label, error, style, ...rest } = props;
  return (
    <View style={{ marginBottom: space.md }}>
      {label ? <Txt variant="small" tone="dim" style={{ marginBottom: space.xs }}>{label}</Txt> : null}
      <TextInput
        placeholderTextColor={colors.textFaint}
        accessibilityLabel={label}
        style={[styles.input, error ? { borderColor: colors.negative } : null, style]}
        {...rest}
      />
      {error ? <Txt variant="small" tone="negative" style={{ marginTop: space.xs }}>{error}</Txt> : null}
    </View>
  );
}

export function Chip(props: { label: string; selected?: boolean; onPress?: () => void; testID?: string }) {
  return (
    <Pressable
      testID={props.testID}
      accessibilityRole="button" accessibilityState={{ selected: !!props.selected }}
      onPress={props.onPress}
      style={[styles.chip, props.selected && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
      <Text style={[font.small, { fontWeight: '600', color: props.selected ? colors.onAccent : colors.text }]}>{props.label}</Text>
    </Pressable>
  );
}

export function ChipRow(props: { children: ReactNode }) {
  return <View style={styles.chipRow}>{props.children}</View>;
}

/**
 * A player's avatar standing free, with no frame: head and shoulders, as they sit at the table.
 * `dot` adds a small status light at the shoulder (a friend who is online or playing).
 */
export function Bust(props: { user: AvatarUser; size?: number; expression?: Expression; dot?: string }) {
  const size = props.size ?? 52;
  return (
    <View accessibilityLabel={`${props.user.displayName}'s avatar`} style={{ width: size, height: size * 1.1 }}>
      <Person look={lookOf(props.user)} size={size} expression={props.expression} />
      {props.dot ? <View style={{ position: 'absolute', right: 0, bottom: 2, width: 14, height: 14, borderRadius: 7, backgroundColor: props.dot, borderWidth: 2.5, borderColor: colors.bg }} /> : null}
    </View>
  );
}

/** Whoever is shown: enough to find the avatar they built, or to make one up for them. */
export type AvatarUser = { displayName: string; id?: string; username?: string; look?: string };

/** A player's avatar in a round frame. `expression` makes it pull a face. */
export function Avatar(props: { user: AvatarUser | null; size?: number; ring?: string; expression?: Expression }) {
  const size = props.size ?? 40;
  const user = props.user;
  // A ring sits outside a thin gap, so it shows whatever colours the avatar has.
  const inner = props.ring ? size - 8 : size;
  const face = (
    <View
      accessibilityLabel={user ? `${user.displayName}'s avatar` : undefined}
      style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.surfaceRaised, overflow: 'hidden' }}>
      {user ? <PersonBadge look={lookOf(user)} size={inner} expression={props.expression} /> : null}
    </View>
  );
  if (!props.ring) return face;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: props.ring, alignItems: 'center', justifyContent: 'center' }}>
      {face}
    </View>
  );
}

export function Row(props: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number; between?: boolean; wrap?: boolean }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: props.gap ?? space.sm }, props.between && { justifyContent: 'space-between' }, props.wrap && { flexWrap: 'wrap' }, props.style]}>
      {props.children}
    </View>
  );
}

export function Section(props: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ marginTop: space.xl }}>
      <Row between style={{ marginBottom: space.sm }}>
        <Txt variant="h3">{props.title}</Txt>
        {props.right}
      </Row>
      {props.children}
    </View>
  );
}

export function Banner(props: { text: string; tone?: 'info' | 'warning' | 'negative' | 'positive'; action?: { label: string; onPress: () => void } }) {
  const tone = props.tone ?? 'info';
  const color = tone === 'info' ? colors.info : tone === 'warning' ? colors.warning : tone === 'negative' ? colors.negative : colors.positive;
  return (
    <View style={[styles.banner, { borderColor: color }]} accessibilityRole="alert">
      <Txt variant="small" style={{ flex: 1 }}>{props.text}</Txt>
      {props.action ? <Button small kind="ghost" label={props.action.label} onPress={props.action.onPress} /> : null}
    </View>
  );
}

/** Shown where a list has nothing in it. The bear keeps an empty screen from feeling broken. */
export function Empty(props: { text: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: space.xl }}>
      <Bear size={56} />
      <Txt tone="dim" center style={{ marginTop: space.sm }}>{props.text}</Txt>
    </View>
  );
}

export function Loading() {
  return <View style={styles.loading}><ActivityIndicator color={colors.accent} /></View>;
}

export function Tag(props: { label: string; color?: string }) {
  const c = props.color ?? colors.textDim;
  return (
    <View style={{ borderWidth: 1, borderColor: c, borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Text style={[font.tiny, { color: c }]}>{props.label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.bg },
  padded: { padding: space.lg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  headerTitle: { ...font.h2, color: colors.text, flex: 1 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  backButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceRaised, alignItems: 'center', justifyContent: 'center' },
  backGlyph: { color: colors.text, fontSize: 26, lineHeight: 28, marginTop: -2 },
  button: { minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.lg },
  buttonSmall: { minHeight: 36, paddingHorizontal: space.md, borderRadius: radius.sm },
  buttonLabel: { fontSize: 16, fontWeight: '700' },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: space.lg, borderWidth: 1, borderColor: colors.border },
  input: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, color: colors.text, paddingHorizontal: space.md, minHeight: 48, fontSize: 16 },
  chip: { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderColor: colors.border },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  banner: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderRadius: radius.md, padding: space.md, backgroundColor: colors.surface, marginBottom: space.md },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.xxl },
});
