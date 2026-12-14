import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Card, Id, TableSummary } from '@poker/protocol';
import { ADMIN_PAGE } from './admin-page';
import { ConsoleSmsAdapter, MockIdentityAdapter, MockLocationAdapter, type IdentityAdapter, type LocationAdapter, type SmsAdapter } from './adapters';
import { createAccounts, type Accounts } from './app/accounts';
import { createGroups } from './app/groups';
import { createHistory } from './app/history';
import { createProfiles } from './app/profiles';
import { createReports } from './app/reports';
import { createSafety } from './app/safety';
import { createSnapshots } from './app/snapshots';
import { createSocial } from './app/social';
import { createStories, type Stories } from './app/stories';
import type { ServerConfig } from './config';
import type { Db } from './db';
import { AppError } from './errors';
import { createGateway } from './gateway';
import { registerHttp } from './http';
import type { WalletPort } from './ports';
import { createTableManager } from './tables/manager';
import type { TableManager } from './tables/types';

export interface AppDeps {
  db: Db; config: ServerConfig; wallet: WalletPort;
  sms?: SmsAdapter; identity?: IdentityAdapter; location?: LocationAdapter;
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
  /** Test hook: fix the deck for a hand instead of shuffling. Never set outside tests. */
  deckFor?: (tableId: Id, handNumber: number) => Card[] | null;
}

export interface App {
  server: FastifyInstance;
  accounts: Accounts;
  tables: TableManager;
  /** Stories, for the expiry sweep: a timer calls it here, and tests call it with their own clock. */
  stories: Pick<Stories, 'sweep'>;
  defaultGroupId: Id;
  stop(): Promise<void>;
}

/** Wire every module together. Migrations must already have been applied to `db`. */
export async function createApp(deps: AppDeps): Promise<App> {
  const { db, config, wallet } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((message, error) => console.error(message, error ?? ''));

  // The gateway, tables and services refer to each other; late binding breaks the cycle.
  let tables: TableManager;
  const accounts = createAccounts({
    db, config, wallet, now,
    sms: deps.sms ?? new ConsoleSmsAdapter(config.devMode ? (line) => console.log(line) : undefined),
    identity: deps.identity ?? new MockIdentityAdapter(),
    location: deps.location ?? new MockLocationAdapter(),
  });
  const gateway = createGateway({ accounts, social: () => social, tables: () => tables, log, storiesChangedMs: config.social.changedEventMs });
  const groups = createGroups({
    db, defaultGroupName: 'Main Room',
    presence: { isOnline: gateway.isOnline, tablesInGroup: (groupId): TableSummary[] => tables.tablesInGroup(groupId) },
  });
  const history = createHistory({ db });
  const social = createSocial({
    db, groups, isOnline: gateway.isOnline,
    playingTables: (userId) => tables.playingTables(userId), tableGroup: (tableId) => tables.groupOf(tableId),
    tableSummary: (tableId) => tables.summaryOf(tableId),
    storyRefs: (viewerId, storyIds) => stories.refs(viewerId, storyIds),
  });
  const safety = createSafety({ db, config, now });
  const snapshots = createSnapshots({ db, history, now, log });
  const stories: Stories = createStories({
    db, config, snapshots, social, groups, safety, now, deliver: gateway.deliverChat,
    playingTables: (userId) => tables.playingTables(userId), tableGroup: (tableId) => tables.groupOf(tableId),
    online: gateway.onlineUsers, notify: gateway.storiesChanged,
  });
  const reports = createReports({ db, stories, social, safety, now, audit: (actor, action, target, detail) => wallet.audit(actor, action, target, detail) });
  const profiles = createProfiles({ db, stories, isOnline: gateway.isOnline });

  await accounts.seedStates();
  const defaultGroupId = await groups.ensureDefaultGroup();
  let stopping = false;
  const background = new Set<Promise<void>>();
  // Hands shared before frozen copies existed get their copy now, so no reader route ever opens a hand record.
  await snapshots.backfill();
  tables = await createTableManager({
    db, config, wallet, accounts, groups, history, gateway, now, log, ...(deps.deckFor ? { deckFor: deps.deckFor } : {}),
    onSeatLeft: (userId, tableId) => {
      // On the way down every seat is given up at once; the stories end by themselves, because reads check the seat.
      if (stopping) return;
      const work = stories.leftTable(userId, tableId).catch((error) => log('ending a table story failed', error)).finally(() => { background.delete(work); });
      background.add(work);
    },
  });
  const sweeper = setInterval(() => { stories.sweep().catch((error) => log('story sweep failed', error)); }, config.social.sweepMs);
  sweeper.unref();

  const server = Fastify({ logger: false, bodyLimit: 64 * 1024, trustProxy: config.trustProxy });
  await server.register(cors, { origin: true, methods: ['GET', 'POST', 'PUT', 'DELETE'] });
  await server.register(websocket, { options: { maxPayload: 8 * 1024 } });

  server.setErrorHandler((error, _req, reply) => {
    if (error instanceof AppError) {
      void reply.status(error.httpStatus).send({ error: { code: error.code, message: error.message } });
      return;
    }
    const status = (error as { statusCode?: number }).statusCode;
    if (status && status >= 400 && status < 500) {
      void reply.status(status).send({ error: { code: 'invalid', message: 'That request could not be read.' } });
      return;
    }
    log('request failed', error);
    void reply.status(500).send({ error: { code: 'internal', message: 'Something went wrong. Try again.' } });
  });
  server.setNotFoundHandler((_req, reply) => { void reply.status(404).send({ error: { code: 'notFound', message: 'Not found.' } }); });

  registerHttp(server, { config, accounts, groups, social, history, stories, safety, reports, profiles, wallet, tables, gateway });
  server.get('/admin', async (_req, reply) => reply.type('text/html').header('cache-control', 'no-store').send(ADMIN_PAGE));
  server.get('/ws', { websocket: true }, (socket, req) => {
    const token = (req.query as { token?: string }).token ?? null;
    void gateway.accept(socket, token);
  });

  return {
    server, accounts, tables, stories, defaultGroupId,
    async stop() {
      stopping = true;
      clearInterval(sweeper);
      await Promise.allSettled([...background]);
      await tables.shutdown('The server is restarting. Your chips are back in your wallet.');
      gateway.stop();
      await server.close();
    },
  };
}
