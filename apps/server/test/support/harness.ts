import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import type { ApiError, Card, ClientCommand, Id, Me, ServerEvent, TableConfig, TableSummary, TableView } from '@poker/protocol';
import { createApp, type App } from '../../src/app';
import { US_STATES, defaultTableConfig, loadConfig, type ServerConfig } from '../../src/config';
import { openMemoryDb, runMigrations, type Db } from '../../src/db';
import type { WalletPort } from '../../src/ports';
import { MockPaymentAdapter } from '../../src/wallet';
import { createLedgerWallet } from '../../src/wallet-port';
import { createMemoryWallet } from './memory-wallet';

const here = path.dirname(fileURLToPath(import.meta.url));
export const MIGRATIONS_DIR = path.resolve(here, '../../migrations');

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
export type Command = DistributiveOmit<ClientCommand, 'id'>;

export interface TestApp {
  app: App;
  db: Db;
  config: ServerConfig;
  wallet: WalletPort;
  url: string;
  errors: string[];
  /** The stand-in payment processor (used only when real money is on). */
  processor: MockPaymentAdapter;
  /** Fix the deck of the next hand at a table. */
  decks: Map<Id, Card[]>;
  player(name: string, state?: string): Promise<Player>;
  api<T>(method: string, route: string, body?: unknown, headers?: Record<string, string>): Promise<T>;
  stop(): Promise<void>;
}

export interface TestOptions {
  config?: Partial<ServerConfig>;
  /** 'ledger' (default) is the real double-entry ledger; 'memory' is a small stand-in that isolates the table code. */
  wallet?: 'ledger' | 'memory';
  /** Lets a test move the server's clock: the server reads the time as the real time plus `ms`. */
  clock?: { ms: number };
  /** Start on a database the test prepared itself (already migrated), instead of a fresh one. */
  db?: Db;
}

let phoneCounter = 2_000_000_000 + Math.floor(Math.random() * 1_000_000) * 100;

/** A fast-clock configuration: hands follow each other at once and the action clock is one second. */
export function testConfig(overrides: Partial<ServerConfig> = {}): ServerConfig {
  const base = loadConfig({});
  return {
    ...base, trustProxy: true, betweenHandsMs: 40, runOut: { revealMs: 0, streetMs: 0 }, runItTwiceMs: 1500, actionSecondsOptions: [1, ...base.actionSecondsOptions],
    timeBank: { ...base.timeBank, initialSeconds: 0 }, ...overrides,
  };
}

export async function startTestApp(options: TestOptions = {}): Promise<TestApp> {
  const config = testConfig(options.config);
  const db = options.db ?? await openMemoryDb();
  if (!options.db) await runMigrations(db, { dir: MIGRATIONS_DIR });
  // With real money on, the ledger asks the accounts module before every movement, exactly as in src/main.ts.
  let appRef: App | null = null;
  const processor = new MockPaymentAdapter({ name: 'sandbox' });
  const wallet: WalletPort = options.wallet === 'memory' ? createMemoryWallet(config.playMoneyGrant) : createLedgerWallet({
    db, config, adapters: config.realMoney ? [processor] : [], allowMockAdapters: config.realMoney,
    eligibility: async (userId, action) => (appRef ? appRef.accounts.realMoneyRefusal(userId, action) : 'starting'),
  });
  const errors: string[] = [];
  const decks = new Map<Id, Card[]>();
  const app = await createApp({
    db, config, wallet,
    ...(options.clock ? { now: () => Date.now() + options.clock!.ms } : {}),
    log: (message, error) => { errors.push(`${message} ${error instanceof Error ? error.stack ?? error.message : String(error ?? '')}`); },
    deckFor: (tableId) => { const deck = decks.get(tableId) ?? null; decks.delete(tableId); return deck; },
    sms: { async sendCode() { /* the code comes back in the API response in development mode */ } },
  });
  appRef = app;
  await app.server.listen({ port: 0, host: '127.0.0.1' });
  const address = app.server.server.address();
  if (address === null || typeof address === 'string') throw new Error('no port');
  const url = `http://127.0.0.1:${address.port}`;
  const players: Player[] = [];

  async function api<T>(method: string, route: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
    const response = await fetch(url + route, {
      method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await response.json()) as T & { error?: ApiError };
    if (!response.ok) throw Object.assign(new Error(json.error?.message ?? `HTTP ${response.status}`), { code: json.error?.code ?? 'http', status: response.status });
    return json;
  }

  return {
    app, db, config, wallet, url, errors, decks, api, processor,
    async player(name, state = 'CA') {
      phoneCounter += 1;
      const ip = { 'x-forwarded-for': `10.${(phoneCounter >> 16) & 255}.${(phoneCounter >> 8) & 255}.${phoneCounter & 255}` };
      const started = await api<{ challengeId: Id; devCode: string }>('POST', '/auth/start', { phone: String(phoneCounter) }, ip);
      const verified = await api<{ token: string; me: Me }>('POST', '/auth/verify', {
        challengeId: started.challengeId, code: started.devCode, username: name, dateOfBirth: '1990-01-01',
      });
      const player = new Player(url, verified.token, verified.me, !config.realMoney, api);
      players.push(player);
      await player.locate(state).catch(() => undefined);
      if (!config.realMoney) await player.api('POST', '/wallet/grant');
      await player.connect();
      return player;
    },
    async stop() {
      players.forEach((p) => p.close());
      await app.stop();
      await db.close();
    },
  };
}

export class Player {
  readonly id: Id;
  readonly views = new Map<Id, TableView>();
  readonly events: ServerEvent[] = [];
  /** Every table view this player was ever sent, as text, for "did a card ever leak" checks. */
  readonly seen: string[] = [];
  private ws: WebSocket | null = null;
  private n = 0;
  private readonly acks = new Map<string, { resolve: () => void; reject: (error: Error) => void }>();
  private waiters: (() => void)[] = [];

  constructor(private readonly url: string, readonly token: string, readonly me: Me, private readonly declareLocation: boolean,
    private readonly rawApi: <T>(method: string, route: string, body?: unknown, headers?: Record<string, string>) => Promise<T>) {
    this.id = me.user.id;
  }

  api<T = unknown>(method: string, route: string, body?: unknown): Promise<T> {
    return this.rawApi<T>(method, route, body, { authorization: `Bearer ${this.token}` });
  }

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${this.url.replace('http', 'ws')}/ws?token=${this.token}`);
      this.ws = ws;
      ws.on('error', reject);
      ws.on('message', (data) => {
        const event = JSON.parse(data.toString()) as ServerEvent;
        this.events.push(event);
        if (event.type === 'hello') resolve();
        if (event.type === 'table.view') { this.views.set(event.table.id, event.table); this.seen.push(data.toString()); }
        if (event.type === 'ack') {
          const pending = this.acks.get(event.id);
          this.acks.delete(event.id);
          if (event.ok) pending?.resolve();
          else pending?.reject(Object.assign(new Error(event.error.message), { code: event.error.code }));
        }
        const waiting = this.waiters;
        this.waiters = [];
        waiting.forEach((wake) => wake());
      });
    });
  }

  close(): void { this.ws?.close(); this.ws = null; }

  /** Report a location in the middle of the given state. Play-money builds may simply declare it. */
  locate(state: string): Promise<Me> {
    const centre = US_STATES.find(([code]) => code === state);
    return this.api<Me>('POST', '/me/location', {
      latitude: centre?.[2] ?? 0, longitude: centre?.[3] ?? 0, accuracyMeters: 10, ...(this.declareLocation ? { devState: state } : {}),
    });
  }

  send(command: Command): Promise<void> {
    this.n += 1;
    const id = `c${this.n}`;
    return new Promise((resolve, reject) => {
      this.acks.set(id, { resolve, reject });
      this.ws!.send(JSON.stringify({ ...command, id }));
    });
  }

  view(tableId: Id): TableView {
    const view = this.views.get(tableId);
    if (!view) throw new Error('no view of that table yet');
    return view;
  }

  /** Wait until `check` returns something truthy, re-checking after every message from the server. */
  async until<T>(check: () => T | undefined | null | false, what = 'condition', timeoutMs = 8000): Promise<T> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const value = check();
      if (value) return value;
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`timed out waiting for ${what}`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, Math.min(left, 100));
        this.waiters.push(() => { clearTimeout(timer); resolve(); });
      });
    }
  }

  async sit(tableId: Id, seat: number, buyIn: number): Promise<void> {
    await this.send({ type: 'table.subscribe', tableId });
    await this.send({ type: 'table.sit', tableId, seat, buyIn });
  }
}

export async function newTable(t: TestApp, owner: Player, overrides: Partial<TableConfig> = {}): Promise<TableSummary> {
  const config: TableConfig = { ...defaultTableConfig(t.config), name: 'Test table', actionSeconds: 20, ...overrides };
  return owner.api<TableSummary>('POST', `/groups/${t.app.defaultGroupId}/tables`, config);
}

/** Whoever is to act plays `choose` (default: check when free, otherwise call) until the hand with this number is complete. */
export async function playOut(
  players: Player[], tableId: Id, handNumber: number,
  choose: (view: TableView, player: Player) => Command | null = () => null,
): Promise<TableView> {
  const first = players[0]!;
  for (let guard = 0; guard < 200; guard += 1) {
    const done = first.views.get(tableId);
    if (done?.hand && done.hand.handNumber === handNumber && done.hand.winners) return done;
    if (done && done.handsPlayed >= handNumber) return done;
    const actor = players.find((p) => {
      const v = p.views.get(tableId);
      return v?.hand?.handNumber === handNumber && v.me?.legal && !v.hand.winners;
    });
    if (!actor) { await first.until(() => true, 'any update', 50).catch(() => undefined); await new Promise((r) => setTimeout(r, 5)); continue; }
    const view = actor.view(tableId);
    const version = view.version;
    const command = choose(view, actor)
      ?? { type: 'table.action', tableId, handId: view.hand!.handId, action: { type: view.me!.legal!.canCheck ? 'check' : 'call' } };
    await actor.send(command);
    await actor.until(() => actor.view(tableId).version > version, 'the table to move on');
  }
  throw new Error('the hand did not finish');
}
