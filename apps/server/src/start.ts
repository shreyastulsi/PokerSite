import type { AddressInfo } from 'node:net';
import type { SmsAdapter } from './adapters';
import { createApp, type App } from './app';
import type { ServerConfig } from './config';
import { runMigrations, type Db } from './db';
import { MockPaymentAdapter } from './wallet';
import { createLedgerWallet, type LedgerWallet } from './wallet-port';

export interface StartOptions {
  config: ServerConfig;
  /** An open database. Migrations are applied to it here. */
  db: Db;
  /** Defaults to the config's port. 0 picks a free one. */
  port?: number;
  host?: string;
  /** True only for a sandbox: lets real-money mode start with the mock processor. Never in production. */
  allowMockProcessor?: boolean;
  /** Replaces the development stand-in that prints sign-in codes to the console. */
  sms?: SmsAdapter;
  /** Where server-side errors go. Defaults to the console. */
  log?: (message: string, error?: unknown) => void;
}

export interface RunningServer {
  app: App;
  wallet: LedgerWallet;
  config: ServerConfig;
  port: number;
  migrationsApplied: number;
  /** Return every seat's chips to its wallet and stop listening. Does not close the database. */
  stop(): Promise<void>;
}

/**
 * Apply migrations, build the ledger and the app, and listen. Used by `main.ts`
 * and by anything that needs a whole server in its own process, such as the robot check.
 */
export async function startServer(options: StartOptions): Promise<RunningServer> {
  const { config, db } = options;
  // No payment processor is integrated in this build. Real money can only be switched on
  // together with the mock processor, for a sandbox; it refuses to start in production.
  if (config.realMoney && options.allowMockProcessor !== true) {
    throw new Error('REAL_MONEY_ENABLED is set but no payment processor is configured. See apps/server/README.md.');
  }
  if (config.realMoney && !config.devMode) {
    throw new Error('The mock payment processor cannot run in production.');
  }

  const migrated = await runMigrations(db);

  let app: App | null = null;
  const wallet = createLedgerWallet({
    db, config,
    adapters: config.realMoney ? [new MockPaymentAdapter({ name: 'sandbox' })] : [],
    allowMockAdapters: config.realMoney,
    // The ledger asks before every real-money movement; the answer comes from the account's identity and location checks.
    eligibility: async (userId, action) => {
      if (!app) return 'starting';
      return app.accounts.realMoneyRefusal(userId, action);
    },
  });

  app = await createApp({ db, config, wallet, ...(options.log ? { log: options.log } : {}), ...(options.sms ? { sms: options.sms } : {}) });
  await app.server.listen({ port: options.port ?? config.port, host: options.host ?? '0.0.0.0' });
  const port = (app.server.server.address() as AddressInfo).port;

  // Payments whose outcome the processor had not confirmed are looked up again once a minute.
  const report = options.log ?? ((message: string, error?: unknown) => console.error(message, error ?? ''));
  const pendingSweep = config.realMoney
    ? setInterval(() => { wallet.service.reconcilePending().catch((error: unknown) => report('Pending-payment check failed', error)); }, 60_000)
    : null;

  const running = app;
  return {
    app: running, wallet, config, port, migrationsApplied: migrated.applied.length,
    async stop() {
      if (pendingSweep) clearInterval(pendingSweep);
      await running.stop();
    },
  };
}
