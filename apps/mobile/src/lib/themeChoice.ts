import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { reloadAppAsync } from 'expo';

/** What the player picked under Me > Appearance. "system" follows the phone's light or dark setting. */
export type ThemeChoice = 'system' | 'dark' | 'light';
const KEY = 'theme';

/**
 * Read synchronously, because the palette is picked once, when the app starts,
 * before the first screen is drawn. Not a secret; SecureStore is simply the
 * storage the app already has on a phone.
 */
export function savedThemeChoice(): ThemeChoice {
  let raw: string | null = null;
  try { raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : SecureStore.getItem(KEY); } catch { /* storage unavailable */ }
  return raw === 'dark' || raw === 'light' ? raw : 'system';
}

/** Saves the choice and restarts the app's screens so every colour is drawn afresh. The player stays signed in. */
export async function chooseTheme(choice: ThemeChoice): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      if (choice === 'system') globalThis.localStorage?.removeItem(KEY);
      else globalThis.localStorage?.setItem(KEY, choice);
    } catch { /* storage unavailable */ }
    globalThis.location?.reload();
    return;
  }
  if (choice === 'system') await SecureStore.deleteItemAsync(KEY);
  else await SecureStore.setItemAsync(KEY, choice);
  await reloadAppAsync('Theme changed');
}
