import { loadConfig } from './config';
import { openDb } from './db';
import { startServer, type RunningServer } from './start';

/**
 * Start the server from the environment. With no settings at all this runs a
 * play-money server on an embedded database, which is what local development uses.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const db = await openDb();
  const server: RunningServer = await startServer({
    config, db, allowMockProcessor: process.env.ALLOW_MOCK_PROCESSOR === 'true', ...(process.env.HOST ? { host: process.env.HOST } : {}),
  });
  if (server.migrationsApplied > 0) console.log(`Applied ${server.migrationsApplied} database migration(s).`);
  console.log(`${config.appName} server listening on port ${server.port} (${config.realMoney ? 'REAL MONEY SANDBOX' : 'play money'}, ${db.kind}).`);
  if (config.devMode) console.log(`Admin console: http://localhost:${server.port}/admin  (token: ${config.adminToken})`);

  let stopping = false;
  const stop = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    console.log(`${signal}: returning chips to wallets and stopping.`);
    try { await server.stop(); await db.close(); } catch (error) { console.error('Shutdown failed', error); process.exitCode = 1; }
    process.exit();
  };
  process.on('SIGINT', () => void stop('SIGINT'));
  process.on('SIGTERM', () => void stop('SIGTERM'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
