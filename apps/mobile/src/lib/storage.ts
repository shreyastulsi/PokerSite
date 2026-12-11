import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/** Session token storage: Keychain on iOS, Keystore on Android, sessionStorage on web. */
export async function getItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try { return globalThis.sessionStorage?.getItem(key) ?? null; } catch { return null; }
  }
  return SecureStore.getItemAsync(key);
}
export async function setItem(key: string, value: string | null): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (value === null) globalThis.sessionStorage?.removeItem(key);
      else globalThis.sessionStorage?.setItem(key, value);
    } catch { /* storage unavailable */ }
    return;
  }
  if (value === null) await SecureStore.deleteItemAsync(key);
  else await SecureStore.setItemAsync(key, value);
}
