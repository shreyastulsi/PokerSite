import { View } from 'react-native';
import { Slot } from 'expo-router';
import { TabBar } from '@/components/TabBar';
import { colors } from '@/theme';

export default function MainLayout() {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1 }}><Slot /></View>
      <TabBar />
    </View>
  );
}
