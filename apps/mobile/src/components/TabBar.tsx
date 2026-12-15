import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/Icons';
import { IceFace, glow } from '@/components/ui';
import { useStore } from '@/lib/store';
import { colors, font } from '@/theme';

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/home', label: 'Play', icon: 'play' },
  { path: '/social', label: 'Social', icon: 'social' },
  { path: '/wallet', label: 'Wallet', icon: 'wallet' },
  { path: '/profile', label: 'Me', icon: 'me' },
];

/**
 * Four tabs with a raised button in the middle, where a thumb rests. On most tabs it starts a table;
 * on Social it posts to your story, because that is the thing to make there.
 */
export function TabBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const waiting = useStore((s) => s.socialWaiting);
  const posting = pathname === '/social';
  const tab = (item: (typeof TABS)[number]) => {
    const active = pathname === item.path;
    const color = active ? colors.accent : colors.textFaint;
    return (
      <Pressable
        key={item.path} testID={`tab-${item.label.toLowerCase()}`}
        accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={item.label}
        onPress={() => router.replace(item.path)} style={styles.tab}>
        <View>
          <Icon name={item.icon} color={color} size={22} />
          {item.path === '/social' && waiting > 0 && !active ? <View testID="social-dot" style={styles.dot} /> : null}
        </View>
        <Text style={[font.tiny, { color }]}>{item.label}</Text>
      </Pressable>
    );
  };
  return (
    <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {TABS.slice(0, 2).map(tab)}
      <View style={styles.centre}>
        <Pressable
          testID={posting ? 'new-post' : 'new-table'} accessibilityRole="button" accessibilityLabel={posting ? 'Post to your story' : 'Start a table'}
          onPress={() => router.push(posting ? '/post' : '/new-table')}
          style={({ pressed }) => [styles.start, glow, pressed && { transform: [{ scale: 0.95 }] }]}>
          {({ pressed }) => (
            <>
              <IceFace pressed={pressed} />
              <Icon name="plus" color={colors.onAccent} size={28} strokeWidth={2.6} />
            </>
          )}
        </Pressable>
        <Text style={[font.tiny, { color: colors.textFaint }]}>{posting ? 'Post' : 'New table'}</Text>
      </View>
      {TABS.slice(2).map(tab)}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 8 },
  tab: { flex: 1, alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  dot: { position: 'absolute', right: -5, top: -3, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.negative, borderWidth: 2, borderColor: colors.surface },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 2, minHeight: 44 },
  start: {
    position: 'absolute', top: -30, width: 56, height: 56, borderRadius: 28,
    alignItems: 'center', justifyContent: 'center',
  },
});
