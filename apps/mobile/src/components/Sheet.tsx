import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Txt } from '@/components/ui';
import { colors, radius, space } from '@/theme';

/**
 * A bottom sheet for short forms and menus. Its content scrolls unless `scroll` is false: pass false when the content
 * is itself a list that scrolls (the table chat), because a list inside a scroll view of the same direction loses
 * its windowing and React Native reports an error.
 */
export function Sheet(props: { visible: boolean; title: string; onClose: () => void; onDismiss?: () => void; children: ReactNode; scroll?: boolean }) {
  return (
    <Modal visible={props.visible} transparent animationType="slide" onRequestClose={props.onClose} onDismiss={props.onDismiss}>
      <Pressable style={styles.backdrop} onPress={props.onClose} accessibilityLabel="Close" />
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.header}>
          <Txt variant="h2" style={{ flex: 1 }}>{props.title}</Txt>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={props.onClose} hitSlop={12}>
            <Txt tone="dim" variant="h2">✕</Txt>
          </Pressable>
        </View>
        {props.scroll === false
          ? <View style={{ paddingBottom: space.xl }}>{props.children}</View>
          : <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: space.xl }}>{props.children}</ScrollView>}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.lg, maxHeight: '80%', borderTopWidth: 1, borderColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
});
