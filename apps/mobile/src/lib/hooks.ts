import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { errorText } from './api';
import { REVEAL_AT, revealStep, type RevealStep } from './showdown';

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

/**
 * The step a showdown reveal has reached (see REVEAL_AT). `key` names the hand being revealed, or
 * is null when there is nothing to reveal. Two callers given the same key stay in step.
 */
export function useRevealStep(key: string | null, factor: number): RevealStep {
  const [state, setState] = useState<{ key: string | null; step: RevealStep }>({ key: null, step: 0 });
  useEffect(() => {
    if (key === null) { setState({ key: null, step: 0 }); return undefined; }
    const started = Date.now();
    const tick = () => setState({ key, step: revealStep(Date.now() - started, factor) });
    tick();
    if (factor === 0) return undefined;
    const timers = [REVEAL_AT.winner, REVEAL_AT.five, REVEAL_AT.win, REVEAL_AT.lift].map((at) => setTimeout(tick, at * factor + 8));
    return () => timers.forEach(clearTimeout);
  }, [key, factor]);
  // Until the clock has started for this hand, nothing has been revealed yet.
  return state.key === key ? state.step : 0;
}
