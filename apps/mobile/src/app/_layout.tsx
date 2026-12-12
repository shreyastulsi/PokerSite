import { useEffect } from 'react';
import { View } from 'react-native';
import { Stack, router, useSegments } from 'expo-router';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Loading } from '@/components/ui';
import { Toast } from '@/components/Toast';
import { bootstrap } from '@/lib/session';
import { useStore } from '@/lib/store';
import { colors, themeName } from '@/theme';

const PUBLIC_ROUTES = new Set(['welcome', 'sign-in', 'shared', 'invite']);

export default function RootLayout() {
  const ready = useStore((s) => s.ready);
  const signedIn = useStore((s) => s.me !== null);
  const segments = useSegments();

  useEffect(() => { void bootstrap(); }, []);

  // Send signed-out visitors to the welcome screen and signed-in ones away from it.
  useEffect(() => {
    if (!ready) return;
    const first = (segments[0] as string | undefined) ?? '';
    const isPublic = PUBLIC_ROUTES.has(first);
    if (!signedIn && !isPublic) router.replace('/welcome');
    else if (signedIn && (first === 'welcome' || first === 'sign-in' || first === '')) router.replace('/home');
  }, [ready, signedIn, segments]);

  return (
    <SafeAreaProvider>
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <StatusBar style={themeName === 'light' ? 'dark' : 'light'} />
        {ready
          ? <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'fade' }} />
          : <Loading />}
        <Toast />
      </View>
    </SafeAreaProvider>
  );
}
