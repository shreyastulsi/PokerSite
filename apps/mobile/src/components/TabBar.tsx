import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '@/theme';

const TABS = [
  { path: '/home', label: 'Play', glyph: '♠' },
  { path: '/groups', label: 'Groups', glyph: '◎' },
  { path: '/wallet', label: 'Wallet', glyph: '$' },
  { path: '/profile', label: 'Me', glyph: '☺' },
] as const;

export function TabBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {TABS.map((tab) => {
        const active = pathname === tab.path;
        return (
          <Pressable
            key={tab.path} testID={`tab-${tab.label.toLowerCase()}`}
            accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={tab.label}
            onPress={() => router.replace(tab.path)} style={styles.tab}>
            <Text style={[styles.glyph, { color: active ? colors.accent : colors.textFaint }]}>{tab.glyph}</Text>
            <Text style={[font.tiny, { color: active ? colors.accent : colors.textFaint }]}>{tab.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  glyph: { fontSize: 20, fontWeight: '700' },
});
