import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { errorText } from './api';

/** Load data when the screen gains focus; expose reload, loading and error. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const reload = useCallback(async () => {
    try {
      const value = await load();
      if (alive.current) { setData(value); setError(null); }
    } catch (e) {
      if (alive.current) setError(errorText(e));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, deps);
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  return { data, error, loading, reload, setData };
}

/** Call `reload` every so often while the screen is in front, so lists that change on their own (friends, tables) stay fresh. */
export function usePoll(reload: () => unknown, intervalMs: number): void {
  const latest = useRef(reload);
  latest.current = reload;
  useFocusEffect(useCallback(() => {
    const timer = setInterval(() => { void latest.current(); }, intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]));
}

/** Run an action with a busy flag and an error message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (fn: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true); setError(null);
    try { await fn(); return true; }
    catch (e) { setError(errorText(e)); return false; }
    finally { setBusy(false); }
  }, []);
  return { busy, error, run, setError };
}

/** A clock that ticks while mounted, corrected by the server's clock offset. */
export function useNow(intervalMs = 250): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
