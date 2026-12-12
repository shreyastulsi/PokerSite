import WebSocket from 'ws';
import type { ApiError, ClientCommand, Id, Me, ServerEvent, TableView } from '@poker/protocol';

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Command = DistributiveOmit<ClientCommand, 'id'>;

/** The server said no. `code` is one of the protocol's error codes, or 'http' / 'timeout' / 'closed'. */
export class Refused extends Error {
  constructor(message: string, readonly code: string) { super(message); }
}

export async function callApi<T>(url: string, method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(url + route, {
    method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await response.json().catch(() => ({}))) as T & { error?: ApiError };
  if (!response.ok) throw new Refused(json.error?.message ?? `HTTP ${response.status}`, json.error?.code ?? 'http');
  return json;
}

/**
 * One robot's connection. It signs in and talks to the server exactly as the
 * phone app does: the same HTTP routes and the same WebSocket messages.
 */
export class BotClient {
  readonly views = new Map<Id, TableView>();
  onView: (view: TableView) => void = () => {};
  onEvent: (event: ServerEvent) => void = () => {};
  /** Called once if the connection drops without `close()` being called. */
  onLost: () => void = () => {};
  private ws: WebSocket | null = null;
  private n = 0;
  private closing = false;
  private readonly acks = new Map<string, { resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();

  private constructor(private readonly url: string, private readonly token: string, readonly me: Me) {}

  get id(): Id { return this.me.user.id; }
  get name(): string { return this.me.user.username; }

  /** Sign in with a phone number, creating the account the first time. Needs a development server, which returns the code. */
  static async signIn(url: string, phone: string, username: string): Promise<BotClient> {
    const started = await callApi<{ challengeId: Id; devCode?: string }>(url, 'POST', '/auth/start', { phone });
    if (!started.devCode) {
      throw new Error('This server does not hand out sign-in codes, so robots cannot sign in. Robots only work against a development server.');
    }
    const verified = await callApi<{ token: string; me: Me }>(url, 'POST', '/auth/verify', {
      challengeId: started.challengeId, code: started.devCode, username, dateOfBirth: '1990-01-01',
    });
    return new BotClient(url, verified.token, verified.me);
  }

  api<T = unknown>(method: string, route: string, body?: unknown): Promise<T> {
    return callApi<T>(this.url, method, route, body, { authorization: `Bearer ${this.token}` });
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${this.url.replace(/^http/, 'ws')}/ws?token=${this.token}`);
      this.ws = ws;
      let open = false;
      ws.on('error', (error) => { if (!open) reject(error); });
      ws.on('close', () => {
        for (const [, pending] of this.acks) { clearTimeout(pending.timer); pending.reject(new Refused('The connection closed.', 'closed')); }
        this.acks.clear();
        if (open && !this.closing) this.onLost();
      });
      ws.on('message', (data) => {
        const event = JSON.parse(data.toString()) as ServerEvent;
        if (event.type === 'hello') { open = true; resolve(); }
        if (event.type === 'ack') {
          const pending = this.acks.get(event.id);
          if (pending) {
            this.acks.delete(event.id);
            clearTimeout(pending.timer);
            if (event.ok) pending.resolve(); else pending.reject(new Refused(event.error.message, event.error.code));
          }
          return;
        }
        if (event.type === 'table.view') { this.views.set(event.table.id, event.table); this.onView(event.table); return; }
        this.onEvent(event);
      });
    });
  }

  /** Send a command and wait for the server's answer. Rejects with `Refused` when the server says no. */
  send(command: Command): Promise<void> {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return Promise.reject(new Refused('Not connected.', 'closed'));
    this.n += 1;
    const id = `b${this.n}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { this.acks.delete(id); reject(new Refused('The server did not answer.', 'timeout')); }, 15_000);
      this.acks.set(id, { resolve, reject, timer });
      ws.send(JSON.stringify({ ...command, id }));
    });
  }

  close(): void {
    this.closing = true;
    this.ws?.close();
    this.ws = null;
  }
}
