import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { Me } from '@poker/protocol';
import { Person, PersonBadge } from '@/components/Person';
import { Banner, Button, Row, Screen, Txt } from '@/components/ui';
import { api } from '@/lib/api';
import { useAction } from '@/lib/hooks';
import {
  BACKDROPS, BEARDS, BROWS, CHEEKS, DYES, EYES, GLASSES, HAIRS, HAIR_COLORS, HATS, MOUTHS, OUTFITS, SKINS,
  encodeLook, lookOf, randomLook, type Expression, type Look, type SlotKey,
} from '@/lib/look';
import { setState, useStore } from '@/lib/store';
import { colors, radius, space } from '@/theme';

/** What a tab offers: a grid of shapes to choose from, a row of colours, or both. */
interface Tab { key: string; label: string; shapes?: { slot: SlotKey; names: readonly string[] }; colors?: { slot: SlotKey; values: readonly string[] } }

const NAMES: Record<string, string> = {
  none: 'None', crop: 'Crop', sweep: 'Sweep', buzz: 'Buzz', slick: 'Slick', curly: 'Curly', afro: 'Afro', long: 'Long', wavy: 'Wavy', bob: 'Bob', bun: 'Bun',
  ponytail: 'Ponytail', puffs: 'Puffs', mohawk: 'Mohawk', bald: 'Bald', dot: 'Dot', round: 'Round', lash: 'Lashes', sleepy: 'Sleepy', soft: 'Soft',
  straight: 'Straight', bold: 'Bold', high: 'High', smile: 'Smile', grin: 'Grin', smirk: 'Smirk', flat: 'Flat', open: 'Open', stubble: 'Stubble',
  moustache: 'Moustache', goatee: 'Goatee', full: 'Full beard', square: 'Square', shades: 'Shades', goggles: 'Goggles', beanie: 'Beanie', cap: 'Cap',
  ushanka: 'Fur hat', bearHood: 'Bear hood', headphones: 'Headphones', earmuffs: 'Earmuffs', crown: 'Crown', parka: 'Parka', hoodie: 'Hoodie',
  sweater: 'Sweater', blazer: 'Blazer', tee: 'T-shirt', puffer: 'Puffer', jersey: 'Jersey', blush: 'Blush', freckles: 'Freckles',
};

const TABS: Tab[] = [
  { key: 'skin', label: 'Skin', colors: { slot: 'skin', values: SKINS } },
  { key: 'hair', label: 'Hair', shapes: { slot: 'hair', names: HAIRS }, colors: { slot: 'hairColor', values: HAIR_COLORS } },
  { key: 'eyes', label: 'Eyes', shapes: { slot: 'eyes', names: EYES } },
  { key: 'brows', label: 'Brows', shapes: { slot: 'brows', names: BROWS } },
  { key: 'mouth', label: 'Mouth', shapes: { slot: 'mouth', names: MOUTHS } },
  { key: 'beard', label: 'Beard', shapes: { slot: 'beard', names: BEARDS } },
  { key: 'cheeks', label: 'Cheeks', shapes: { slot: 'cheeks', names: CHEEKS } },
  { key: 'glasses', label: 'Glasses', shapes: { slot: 'glasses', names: GLASSES } },
  { key: 'hat', label: 'Hat', shapes: { slot: 'hat', names: HATS }, colors: { slot: 'hatColor', values: DYES } },
  { key: 'outfit', label: 'Outfit', shapes: { slot: 'outfit', names: OUTFITS }, colors: { slot: 'outfitColor', values: DYES } },
  { key: 'backdrop', label: 'Backdrop', colors: { slot: 'backdrop', values: BACKDROPS } },
];

/** The faces shown under the avatar, so a player sees how theirs will look when the game gets going. */
const MOODS: { face: Expression; label: string }[] = [
  { face: 'happy', label: 'Win' }, { face: 'think', label: 'Thinking' }, { face: 'sad', label: 'Bad beat' }, { face: 'laugh', label: 'Ha!' }, { face: 'cool', label: 'Bluff' },
];

/**
 * Build your avatar: pick a part, see it on you at once, save when it looks like you. Nothing is
 * saved until Save is pressed, so trying things on costs nothing.
 */
export default function AvatarBuilder() {
  const me = useStore((s) => s.me);
  const [look, setLook] = useState<Look | null>(me ? lookOf(me.user) : null);
  const [tab, setTab] = useState(TABS[1]!.key);
  const [mood, setMood] = useState<Expression>('neutral');
  const save = useAction();
  if (!me || !look) return null;

  const current = TABS.find((t) => t.key === tab) ?? TABS[0]!;
  const choose = (slot: SlotKey, value: number) => { setLook({ ...look, [slot]: value }); setMood('neutral'); };
  const changed = encodeLook(look) !== me.user.look;
  const submit = () => save.run(async () => {
    setState({ me: await api<Me>('POST', '/me/profile', { look: encodeLook(look) }) });
    if (router.canGoBack()) router.back(); else router.replace('/profile');
  });

  return (
    <Screen title="Your avatar" back scroll={false} padded={false}>
      <View style={styles.stage}>
        <View style={[styles.halo, { backgroundColor: BACKDROPS[look.backdrop] }]} />
        <Pressable testID="avatar-preview" accessibilityRole="button" accessibilityLabel="Your avatar. Tap for a new face."
          onPress={() => setMood(MOODS[(MOODS.findIndex((m) => m.face === mood) + 1) % MOODS.length]!.face)}>
          <Person look={look} size={168} expression={mood} />
        </Pressable>
        <Pressable testID="avatar-random" accessibilityRole="button" accessibilityLabel="Surprise me" onPress={() => { setLook(randomLook()); setMood('neutral'); }} style={styles.dice}>
          <Txt style={{ fontSize: 20, lineHeight: 24 }}>🎲</Txt>
        </Pressable>
      </View>
      <Row gap={space.sm} style={styles.moods}>
        {MOODS.map((m) => (
          <Pressable key={m.face} accessibilityRole="button" accessibilityLabel={m.label} onPress={() => setMood(mood === m.face ? 'neutral' : m.face)} style={{ alignItems: 'center', gap: 2 }}>
            <View style={[styles.moodRing, mood === m.face && { borderColor: colors.accent }]}><PersonBadge look={look} size={42} expression={m.face} /></View>
            <Txt variant="tiny" tone="dim">{m.label}</Txt>
          </Pressable>
        ))}
      </Row>

      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
          {TABS.map((t) => (
            <Pressable key={t.key} testID={`avatar-tab-${t.key}`} accessibilityRole="tab" accessibilityState={{ selected: t.key === tab }} onPress={() => setTab(t.key)}
              style={[styles.tab, t.key === tab && { backgroundColor: colors.accent, borderColor: colors.accent }]}>
              <Txt variant="small" style={{ fontWeight: '700', color: t.key === tab ? colors.onAccent : colors.text }}>{t.label}</Txt>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.options}>
        {current.colors ? (
          <View style={styles.swatches}>
            {current.colors.values.map((value, i) => {
              const slot = current.colors!.slot;
              return (
                <Pressable key={value} testID={`avatar-${slot}-${i}`} accessibilityRole="button" accessibilityLabel={`Colour ${i + 1}`} accessibilityState={{ selected: look[slot] === i }}
                  onPress={() => choose(slot, i)} style={[styles.swatchRing, look[slot] === i && { borderColor: colors.accent }]}>
                  <View style={[styles.swatch, { backgroundColor: value }]} />
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {current.shapes ? (
          <View style={styles.grid}>
            {current.shapes.names.map((name, i) => {
              const slot = current.shapes!.slot;
              const selected = look[slot] === i;
              return (
                <Pressable key={name} testID={`avatar-${slot}-${i}`} accessibilityRole="button" accessibilityLabel={NAMES[name] ?? name} accessibilityState={{ selected }}
                  onPress={() => choose(slot, i)} style={[styles.tile, selected && { borderColor: colors.accent, backgroundColor: colors.surfaceRaised }]}>
                  <PersonBadge look={{ ...look, [slot]: i }} size={58} />
                  <Txt variant="tiny" tone={selected ? undefined : 'dim'} numberOfLines={1} style={{ fontWeight: '600' }}>{NAMES[name] ?? name}</Txt>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        {save.error ? <Banner tone="negative" text={save.error} /> : null}
        <Button testID="avatar-save" label={changed ? 'Save avatar' : 'Saved'} onPress={submit} busy={save.busy} disabled={!changed} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { height: 196, alignItems: 'center', justifyContent: 'flex-end' },
  halo: { position: 'absolute', bottom: 0, width: 190, height: 190, borderRadius: 95, opacity: 0.55 },
  dice: {
    position: 'absolute', right: space.lg, bottom: space.sm, width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface,
    borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center',
  },
  moods: { justifyContent: 'center', paddingVertical: space.sm },
  moodRing: { borderRadius: 25, borderWidth: 2, borderColor: 'transparent', padding: 2 },
  tabs: { gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  tab: { height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center' },
  options: { paddingHorizontal: space.md, paddingBottom: space.lg, gap: space.md },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  swatchRing: { width: 44, height: 44, borderRadius: 22, borderWidth: 2.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.border },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { width: 82, paddingVertical: space.sm, gap: 4, alignItems: 'center', borderRadius: radius.md, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface },
  footer: { padding: space.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, gap: space.sm },
});
