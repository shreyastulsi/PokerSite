import { createApp, type App } from './app';
import { loadConfig } from './config';
import { openDb, runMigrations } from './db';
import { MockPaymentAdapter } from './wallet';
import { createLedgerWallet } from './wallet-port';

/**
 * Start the server: open the database, apply migrations, build the ledger and
 * the app, and listen. With no settings at all this runs a play-money server
 * on an embedded database, which is what local development uses.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const db = await openDb();
  const migrated = await runMigrations(db);
  if (migrated.applied.length > 0) console.log(`Applied ${migrated.applied.length} database migration(s).`);

  // No payment processor is integrated in this build. Real money can only be switched on
  // together with the mock processor, for a sandbox; it refuses to start in production.
  const sandboxPayments = process.env.ALLOW_MOCK_PROCESSOR === 'true';
  if (config.realMoney && !sandboxPayments) {
    throw new Error('REAL_MONEY_ENABLED is set but no payment processor is configured. See apps/server/README.md.');
  }
  if (config.realMoney && !config.devMode) {
    throw new Error('The mock payment processor cannot run in production.');
  }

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

  app = await createApp({ db, config, wallet });
  await app.server.listen({ port: config.port, host: process.env.HOST ?? '0.0.0.0' });
  console.log(`${config.appName} server listening on port ${config.port} (${config.realMoney ? 'REAL MONEY SANDBOX' : 'play money'}, ${db.kind}).`);
  if (config.devMode) console.log(`Admin console: http://localhost:${config.port}/admin  (token: ${config.adminToken})`);

  // Payments whose outcome the processor had not confirmed are looked up again once a minute.
  const pendingSweep = config.realMoney
    ? setInterval(() => { wallet.service.reconcilePending().catch((error: unknown) => console.error('Pending-payment check failed', error)); }, 60_000)
    : null;

  let stopping = false;
  const stop = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: returning chips to wallets and stopping.`);
    if (pendingSweep) clearInterval(pendingSweep);
    try { await app?.stop(); await db.close(); } catch (error) { console.error('Shutdown failed', error); process.exitCode = 1; }
    process.exit();
  };
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
