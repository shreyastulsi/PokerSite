import { useSyncExternalStore } from 'react';
import type { ChatMessage, Id, Me, PlatformConfig, TableView } from '@poker/protocol';
import type { MotionSpeed } from './tableMotion';

export interface TableEmote { id: number; seat: number; emote: string; target: number | null; at: number }

export interface AppState {
  /** False until the stored session has been checked. */
  ready: boolean;
  token: string | null;
  me: Me | null;
  config: PlatformConfig | null;
  connected: boolean;
  tables: Record<Id, TableView>;
  chat: Record<string, ChatMessage[]>;
  /** Reactions seen lately at each table. `target` is set when one player sent something across the table to another. */
  emotes: Record<Id, TableEmote[]>;
  notice: { text: string; level: 'info' | 'warning'; at: number } | null;
  lastHandNet: Record<Id, { handId: Id; net: number | null }>;
  /** How much moves at the table: dealt cards, chips, the pot. Set from the table menu. */
  motion: MotionSpeed;
  /** Whether the sky moves: falling snow in the light theme, shifting northern lights in the dark one. Set under Me > Appearance or in the table menu. */
  weather: boolean;
  /** Whether the table offers to share a hand right after it ends. Set from the table menu, or by "Don't ask" on the offer. */
  askShare: boolean;
  /** With more than one table open: two of them on one page, each with its own buttons ('all', the usual), or one at a time behind tabs. Set by the layout button. */
  tableLayout: 'one' | 'all';
  /** Whether the table that is waiting on you comes to the front by itself. Set from the table menu. */
  autoJump: boolean;
  /** Goes up by one each time the server says a story the player can see was posted or taken down. */
  storiesVersion: number;
  /** Unread conversations plus friend requests: the dot on the Social tab. */
  socialWaiting: number;
}

let state: AppState = {
  ready: false, token: null, me: null, config: null, connected: false,
  tables: {}, chat: {}, emotes: {}, notice: null, lastHandNet: {}, motion: 'normal', weather: true, askShare: true, tableLayout: 'all', autoJump: true,
  storiesVersion: 0, socialWaiting: 0,
};
const listeners = new Set<() => void>();

export function getState(): AppState { return state; }
export function setState(patch: Partial<AppState> | ((s: AppState) => Partial<AppState>)): void {
  const next = typeof patch === 'function' ? patch(state) : patch;
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}
function subscribe(l: () => void): () => void { listeners.add(l); return () => listeners.delete(l); }

/** The selector must return a value that is stable when the state has not changed. */
export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(subscribe, () => selector(state), () => selector(state));
}

export function notify(text: string, level: 'info' | 'warning' = 'info'): void {
  setState({ notice: { text, level, at: Date.now() } });
}

export function addChat(message: ChatMessage): void {
  setState((s) => {
    const list = s.chat[message.channel] ?? [];
    if (list.some((m) => m.id === message.id)) return {};
    return { chat: { ...s.chat, [message.channel]: [...list, message].slice(-300) } };
  });
}
export function setChat(channel: string, messages: ChatMessage[]): void {
  setState((s) => ({ chat: { ...s.chat, [channel]: messages } }));
}
