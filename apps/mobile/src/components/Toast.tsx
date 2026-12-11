import { useEffect } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { setState, useStore } from '@/lib/store';
import { colors, font, radius, space } from '@/theme';

/** Shows the latest notice for a few seconds. Tap to dismiss. */
export function Toast() {
  const notice = useStore((s) => s.notice);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setState({ notice: null }), 5000);
    return () => clearTimeout(t);
  }, [notice]);
  if (!notice) return null;
  return (
    <Pressable
      accessibilityRole="alert" onPress={() => setState({ notice: null })}
      style={[styles.toast, { top: insets.top + space.sm, borderColor: notice.level === 'warning' ? colors.warning : colors.info }]}>
      <Text style={[font.small, { color: colors.text }]}>{notice.text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  toast: { position: 'absolute', left: space.lg, right: space.lg, backgroundColor: colors.surfaceRaised, borderWidth: 1, borderRadius: radius.md, padding: space.md, zIndex: 50 },
});
