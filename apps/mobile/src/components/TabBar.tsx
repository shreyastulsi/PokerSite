import { Pressable, StyleSheet, Text, View } from 'react-native';
import { router, usePathname } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/Icons';
import Svg, { Circle } from 'react-native-svg';
import { useStore } from '@/lib/store';
import { room } from './FloorSurface';
import { colors, font } from '@/theme';

const TABS: { path: string; label: string; icon: IconName }[] = [
  { path: '/home', label: 'Play', icon: 'play' },
  { path: '/social', label: 'Social', icon: 'social' },
  { path: '/wallet', label: 'Wallet', icon: 'wallet' },
  { path: '/profile', label: 'Me', icon: 'me' },
];

/**
 * Four tabs with a chip button in the middle, where a thumb rests. On most tabs it starts a table;
 * on Social it posts to your story, because that is the thing to make there.
 */
export function TabBar() {
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const waiting = useStore((s) => s.socialWaiting);
  const home = pathname === '/home';
  const muted = home ? room.muted : colors.textFaint;
  const posting = pathname === '/social';
  const tab = (item: (typeof TABS)[number]) => {
    const active = pathname === item.path;
    const color = active ? (home ? (room.night ? room.gold : room.ink) : colors.accent) : muted;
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
    <View style={[styles.bar, home && {backgroundColor:room.paper,borderTopColor:room.edge}, { paddingBottom: Math.max(insets.bottom, 8) }]} accessibilityRole="tablist">
      {TABS.slice(0, 2).map(tab)}
      <View style={styles.centre}>
        <Pressable
          testID={posting ? 'new-post' : 'new-table'} accessibilityRole="button" accessibilityLabel={posting ? 'Post to your story' : 'Start a table'}
          hitSlop={6} onPress={() => router.push(posting ? '/post' : '/new-table')}
          style={({ pressed }) => [styles.start, pressed && { transform: [{ scale: 0.95 }] }]}>
          {home ? <View style={{width:30,height:30,borderRadius:15,borderWidth:1.5,borderColor:room.ink,alignItems:'center',justifyContent:'center'}}>
            <Icon name="plus" color={room.ink} size={17}/>
          </View> : <>
          <Svg width={34} height={34} style={StyleSheet.absoluteFill} viewBox="0 0 34 34">
            <Circle cx={17} cy={17} r={16} fill={colors.accent}/>
            <Circle cx={17} cy={17} r={13.7} stroke={colors.onAccent} strokeDasharray="5 5.76" strokeWidth={3} fill="none"/>
            <Circle cx={17} cy={17} r={10.6} stroke={colors.onAccent} strokeWidth={1} fill="none"/>
          </Svg>
          <Icon name="plus" color={colors.onAccent} size={16} strokeWidth={3}/>
          </>}
        </Pressable>
        <Text style={[font.tiny, { color: muted }]}>{posting ? 'Post' : 'New table'}</Text>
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
    width: 34, height: 34, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center',
  },
});
