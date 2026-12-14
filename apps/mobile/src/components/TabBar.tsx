import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/Icons';
import { IceFace, glow } from '@/components/ui';
import { colors, font } from '@/theme';

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/home', label: 'Play', icon: 'play' },
  { path: '/social', label: 'Social', icon: 'social' },
  { path: '/wallet', label: 'Wallet', icon: 'wallet' },
  { path: '/profile', label: 'Me', icon: 'me' },
];

/** Four tabs with "Start a table" as a raised button in the middle, where a thumb rests. */
export function TabBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const tab = (item: (typeof TABS)[number]) => {
    const active = pathname === item.path;
    const color = active ? colors.accent : colors.textFaint;
    return (
      <Pressable
        key={item.path} testID={`tab-${item.label.toLowerCase()}`}
        accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label}
        onPress={() => router.replace(item.path)} style={styles.tab}>
        <Icon name={item.icon} color={color} size={22} />
        <Text style={[font.tiny, { color }]}>{item.label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {TABS.slice(0, 2).map(tab)}
      <View style={styles.centre}>
        <Pressable
          testID="new-table" accessibilityRole="button" accessibilityLabel="Start a table"
          onPress={() => router.push('/new-table')}
          style={({ pressed }) => [styles.start, glow, pressed && { transform: [{ scale: 0.95 }] }]}>
          {({ pressed }) => (
            <>
              <IceFace pressed={pressed} />
              <Icon name="plus" color={colors.onAccent} size={28} strokeWidth={2.6} />
            </>
          )}
        </Pressable>
        <Text style={[font.tiny, { color: colors.textFaint }]}>New table</Text>
      </View>
      {TABS.slice(2).map(tab)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2, minHeight: 44 },
  start: {
    position: 'absolute', top: -30, width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
  },
});
