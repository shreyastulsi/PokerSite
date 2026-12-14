import type { WebSocket } from 'ws';
import type { ChatMessage, ClientCommand, Id, ServerEvent } from '@poker/protocol';
import type { Accounts } from './app/accounts';
import type { Social } from './app/social';
import { AppError } from './errors';
import type { Subscriber, TableManager } from './tables/types';

interface Conn extends Subscriber {
  socket: WebSocket;
  channels: Set<string>;
  alive: boolean;
}

export type Gateway = ReturnType<typeof createGateway>;

/** Realtime connections: one WebSocket per client, carrying table and chat traffic. */
export function createGateway(deps: {
  accounts: Accounts; social: () => Social; tables: () => TableManager;
  log: (message: string, error?: unknown) => void;
  /** A connected person is told "stories changed" at most once in this long. */
  storiesChangedMs?: number;
}) {
  const byUser = new Map<Id, Set<Conn>>();
  const byChannel = new Map<string, Set<Conn>>();

  const isOnline = (userId: Id): boolean => (byUser.get(userId)?.size ?? 0) > 0;

  function sendToUser(userId: Id, event: ServerEvent): void {
    byUser.get(userId)?.forEach((c) => c.send(event));
  }

  function publish(channel: string, event: ServerEvent): void {
    byChannel.get(channel)?.forEach((c) => c.send(event));
  }

  /** Hand a chat message to everyone connected who should see it. */
  function deliverChat(message: ChatMessage): void {
    publish(message.channel, { type: 'chat.message', message });
    // Direct messages reach the other person even if they do not have the conversation open.
    if (message.channel.startsWith('dm:')) {
      const [, a, b] = message.channel.split(':');
      for (const userId of [a, b]) {
        if (!userId) continue;
        byUser.get(userId)?.forEach((c) => { if (!c.channels.has(message.channel)) c.send({ type: 'chat.message', message }); });
      }
    }
  }

  /**
   * Tell people that the stories they can see have changed, so their app fetches the tray again. The caller has
   * already chosen who: only people who pass the audience check. The event carries nothing. However much changes,
   * one person gets at most one of these per interval: the first goes at once and anything after it waits.
   */
  const storiesGap = deps.storiesChangedMs ?? 10_000;
  const storiesSent = new Map<Id, number>();
  const storiesWaiting = new Map<Id, NodeJS.Timeout>();
  function storiesChanged(userIds: Id[]): void {
    const now = Date.now();
    for (const userId of new Set(userIds)) {
      if (!isOnline(userId) || storiesWaiting.has(userId)) continue;
      const wait = (storiesSent.get(userId) ?? 0) + storiesGap - now;
      const send = (): void => {
        storiesWaiting.delete(userId);
        if (!isOnline(userId)) { storiesSent.delete(userId); return; }
        storiesSent.set(userId, Date.now());
        sendToUser(userId, { type: 'stories.changed' });
      };
      if (wait <= 0) { send(); continue; }
      const timer = setTimeout(send, wait);
      timer.unref();
      storiesWaiting.set(userId, timer);
    }
  }
  const onlineUsers = (): Id[] => [...byUser.keys()];

  /** Push a fresh `me` (balance, eligibility, restrictions) to all of a user's devices. */
  async function pushMe(userId: Id): Promise<void> {
    if (!isOnline(userId)) return;
    try { sendToUser(userId, { type: 'me.changed', me: await deps.accounts.getMe(userId) }); }
    catch (error) { deps.log('pushMe failed', error); }
  }

  function toApiError(error: unknown): { code: AppError['code']; message: string } {
    if (error instanceof AppError) return { code: error.code, message: error.message };
    deps.log('command failed', error);
    return { code: 'internal', message: 'Something went wrong. Try again.' };
  }

  async function handle(conn: Conn, command: ClientCommand): Promise<void> {
    switch (command.type) {
      case 'ping': return;
      case 'table.subscribe': await deps.tables().subscribe(conn, command.tableId); return;
      case 'table.unsubscribe': deps.tables().unsubscribe(conn, command.tableId); return;
      case 'chat.subscribe': {
        await deps.social().assertChannel(conn.userId, command.channel);
        conn.channels.add(command.channel);
        if (!byChannel.has(command.channel)) byChannel.set(command.channel, new Set());
        byChannel.get(command.channel)!.add(conn);
        return;
      }
      case 'chat.unsubscribe':
        conn.channels.delete(command.channel);
        byChannel.get(command.channel)?.delete(conn);
        return;
      case 'chat.send': {
        const message = await deps.social().post(conn.userId, command.channel, command.text, command.replyTo);
        deliverChat(message);
        return;
      }
      default:
        await deps.tables().command(conn.userId, command);
    }
  }

  async function accept(socket: WebSocket, token: string | null): Promise<void> {
    const userId = await deps.accounts.authenticate(token);
    if (!userId) { socket.close(4401, 'unauthenticated'); return; }
    const conn: Conn = {
      userId, socket, channels: new Set(), alive: true,
      send(event) { if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(event)); },
    };
    const wasOnline = isOnline(userId);
    if (!byUser.has(userId)) byUser.set(userId, new Set());
    byUser.get(userId)!.add(conn);
    if (!wasOnline) deps.tables().setConnected(userId, true);
    conn.send({ type: 'hello', userId, serverTime: Date.now() });

    // Commands from one connection are handled strictly in order.
    let chain: Promise<void> = Promise.resolve();
    socket.on('message', (data) => {
      let command: ClientCommand;
      try {
        const text = data.toString();
        if (text.length > 4000) throw new Error('too long');
        command = JSON.parse(text) as ClientCommand;
        if (typeof command?.id !== 'string' || typeof command?.type !== 'string') throw new Error('malformed');
      } catch { return; }
      chain = chain.then(async () => {
        try { await handle(conn, command); conn.send({ type: 'ack', id: command.id, ok: true }); }
        catch (error) { conn.send({ type: 'ack', id: command.id, ok: false, error: toApiError(error) }); }
      });
    });
    socket.on('pong', () => { conn.alive = true; });
    socket.on('close', () => {
      byUser.get(userId)?.delete(conn);
      conn.channels.forEach((ch) => byChannel.get(ch)?.delete(conn));
      deps.tables().dropSubscriber(conn);
      if (!isOnline(userId)) { byUser.delete(userId); storiesSent.delete(userId); deps.tables().setConnected(userId, false); }
    });
    socket.on('error', () => socket.close());
  }

  // Drop connections that stop answering pings, so a dead phone is noticed within a minute.
  const heartbeat = setInterval(() => {
    byUser.forEach((set) => set.forEach((conn) => {
      if (!conn.alive) { conn.socket.terminate(); return; }
      conn.alive = false;
      try { conn.socket.ping(); } catch { /* closing */ }
    }));
  }, 25_000);
  heartbeat.unref();

  function closeUser(userId: Id): void { byUser.get(userId)?.forEach((c) => c.socket.close(4403, 'signed out')); }
  function stop(): void { clearInterval(heartbeat); storiesWaiting.forEach((timer) => clearTimeout(timer)); storiesWaiting.clear(); byUser.forEach((set) => set.forEach((c) => c.socket.close(1001, 'server stopping'))); }

  return { accept, isOnline, onlineUsers, sendToUser, publish, deliverChat, storiesChanged, pushMe, closeUser, stop };
}
