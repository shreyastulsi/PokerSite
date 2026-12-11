import type { AuthVerifyResponse, Me, PlatformConfig } from '@poker/protocol';
import { api } from './api';
import { connect, disconnect } from './socket';
import { getItem, setItem } from './storage';
import { setState } from './store';

const TOKEN_KEY = 'session-token';

export async function loadConfig(): Promise<void> {
  const config = await api<PlatformConfig>('GET', '/config');
  setState({ config });
}

/** Called once at launch: restore a stored session if it is still valid. */
export async function bootstrap(): Promise<void> {
  try { await loadConfig(); } catch { /* shown as "cannot reach server" on the welcome screen */ }
  const token = await getItem(TOKEN_KEY);
  if (token) {
    setState({ token });
    try {
      const me = await api<Me>('GET', '/me');
      setState({ me });
      connect();
    } catch {
      await setItem(TOKEN_KEY, null);
      setState({ token: null, me: null });
    }
  }
  setState({ ready: true });
}

export async function signedIn(result: AuthVerifyResponse): Promise<void> {
  await setItem(TOKEN_KEY, result.token);
  setState({ token: result.token, me: result.me });
  connect();
}

export async function refreshMe(): Promise<void> {
  const me = await api<Me>('GET', '/me');
  setState({ me });
}

export async function signOut(): Promise<void> {
  try { await api('POST', '/auth/sign-out'); } catch { /* signing out locally regardless */ }
  disconnect();
  await setItem(TOKEN_KEY, null);
  setState({ token: null, me: null, tables: {}, chat: {} });
}
