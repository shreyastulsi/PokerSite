import type { ClientCommand, ServerEvent } from '@poker/protocol';
import { WS_URL } from './config';
import { ApiFailure } from './api';
import { previewText } from './inbox';
import { addChat, getState, notify, setState } from './store';

type Pending = { resolve: () => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;
export type CommandBody = DistributiveOmit<ClientCommand, 'id'>;

let socket: WebSocket | null = null;
let wanted = false;
let attempt = 0;
let counter = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
const pending = new Map<string, Pending>();
let emoteCounter = 0;
// Counted, because the lobby's small live tables and an open table screen can want the same table at once.
const tableSubs = new Map<string, number>();
// A cached snapshot alone does not authorize a new preview. Wait for a view
// on the current connection after subscribing or reconnecting.
const fresh = new Set<string>();
export function hasCurrentView(id: string) { return fresh.has(id); }
// Counted, because two parts of a screen can want the same channel (the table's speech bubbles and its chat sheet).
const chatSubs = new Map<string, number>();

function open(): void {
  const token = getState().token;
  if (!wanted || !token || socket) return;
  const ws = new WebSocket(`${WS_URL}?token=${encodeURIComponent(token)}`);
  socket = ws;
  ws.onopen = () => {
    attempt = 0;
    setState({ connected: true });
    // Restore every subscription after a reconnect; the server re-sends full views.
    tableSubs.forEach((_count, tableId) => void send({ type: 'table.subscribe', tableId }).catch(() => {}));
    chatSubs.forEach((_count, channel) => void send({ type: 'chat.subscribe', channel }).catch(() => {}));
  };
  ws.onmessage = (ev) => {
    if (socket !== ws) return;
    let event: ServerEvent;
    try { event = JSON.parse(String(ev.data)) as ServerEvent; } catch { return; }
    handle(event);
  };
  ws.onclose = () => {
    if (socket && socket !== ws) return;
    fresh.clear();
    if (socket === ws) socket = null;
    setState({ connected: false });
    pending.forEach((p) => { clearTimeout(p.timer); p.reject(new Error('Connection lost.')); });
    pending.clear();
    if (wanted) {
      attempt += 1;
      const delay = Math.min(8000, 400 * 2 ** Math.min(attempt, 5));
      reconnectTimer = setTimeout(open, delay);
    }
  };
  ws.onerror = () => { /* onclose follows */ };
}

function handle(event: ServerEvent): void {
  switch (event.type) {
    case 'ack': {
      const p = pending.get(event.id);
      if (!p) return;
      pending.delete(event.id);
      clearTimeout(p.timer);
      if (event.ok) p.resolve(); else p.reject(new ApiFailure(event.error));
      return;
    }
    case 'table.view':
      if (tableSubs.has(event.table.id)) fresh.add(event.table.id);
      setState((s) => {
        const prev = s.tables[event.table.id];
        if (prev && prev.version > event.table.version) return {};
        return { tables: { ...s.tables, [event.table.id]: event.table } };
      });
      return;
    case 'table.closed':
      fresh.delete(event.tableId);
      setState((s) => {
        const table = s.tables[event.tableId];
        return table ? { tables: { ...s.tables, [event.tableId]: { ...table, status: 'closed' } } } : {};
      });
      notify(`Table closed: ${event.reason}`, 'warning');
      return;
    case 'table.emote':
      setState((s) => ({
        emotes: {
          ...s.emotes,
          [event.tableId]: [
            ...(s.emotes[event.tableId] ?? []).slice(-11),
            { id: ++emoteCounter, seat: event.seat, emote: event.emote, target: event.target ?? null, at: Date.now() },
          ],
        },
      }));
      return;
    case 'hand.finished':
      setState((s) => ({ lastHandNet: { ...s.lastHandNet, [event.tableId]: { handId: event.handId, net: event.myNet } } }));
      return;
    case 'chat.message': {
      const { message } = event;
      // A direct message that arrives while its conversation is closed is announced at the top of the screen.
      if (message.channel.startsWith('dm:') && !chatSubs.has(message.channel) && message.from.id !== getState().me?.user.id) {
        notify(`${message.from.displayName}: ${previewText(message.text)}`);
        setState((s) => ({ socialWaiting: s.socialWaiting + 1 }));
      }
      addChat(message);
      return;
    }
    case 'wallet.balance':
      setState((s) => (s.me ? { me: { ...s.me, balance: event.balance } } : {}));
      return;
    case 'me.changed': setState({ me: event.me }); return;
    case 'notice': notify(event.text, event.level); return;
    case 'stories.changed': setState((s) => ({ storiesVersion: s.storiesVersion + 1 })); return;
    case 'hello': return;
  }
}

export function connect(): void { wanted = true; open(); }
export function disconnect(): void {
  wanted = false;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  fresh.clear(); tableSubs.clear(); chatSubs.clear();
  socket?.close();
  socket = null;
}

export function send(body: CommandBody): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) { reject(new Error('Not connected. Reconnecting…')); return; }
    const id = `c${++counter}`;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('The server did not answer.')); }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ ...body, id }));
  });
}

export function subscribeTable(tableId: string): () => void {
  const holders = tableSubs.get(tableId) ?? 0;
  tableSubs.set(tableId, holders + 1);
  if (holders === 0) void send({ type: 'table.subscribe', tableId }).catch(() => {});
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (tableSubs.get(tableId) ?? 1) - 1;
    if (left > 0) { tableSubs.set(tableId, left); return; }
    tableSubs.delete(tableId);
    fresh.delete(tableId);
    void send({ type: 'table.unsubscribe', tableId }).catch(() => {});
  };
}
export function subscribeChat(channel: string): () => void {
  const holders = chatSubs.get(channel) ?? 0;
  chatSubs.set(channel, holders + 1);
  if (holders === 0) void send({ type: 'chat.subscribe', channel }).catch(() => {});
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const left = (chatSubs.get(channel) ?? 1) - 1;
    if (left > 0) { chatSubs.set(channel, left); return; }
    chatSubs.delete(channel);
    void send({ type: 'chat.unsubscribe', channel }).catch(() => {});
  };
}
