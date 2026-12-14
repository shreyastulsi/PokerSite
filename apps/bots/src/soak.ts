import { loadConfig, openMemoryDb, startServer, type RunningServer, type ServerConfig } from '@poker/server';
import { formatCents } from '@poker/protocol';
import { callApi } from './client';
import { Crew } from './crew';
import type { Rng } from './brain';

export interface CheckOptions {
  /** Stop once this many hands have been played across all tables. */
  hands: number;
  /**
   * A running server to check against. When left out, a private server is started
   * on a throwaway in-memory database, which is the only setting in which the
   * "chips in equals chips out" check can be made (nobody else is playing).
   */
  url?: string;
  /** Admin token of the server at `url`, for its ledger check. */
  adminToken?: string;
  /** Give up after this long, in milliseconds. */
  timeoutMs?: number;
  rng?: Rng;
  log?: (line: string) => void;
}

export interface CheckReport {
  ok: boolean;
  hands: number;
  seconds: number;
  problems: string[];
  /** One line per fact, ready to print. */
  lines: string[];
}

/** Server settings for the private server: the same rules, with short clocks so hundreds of hands take seconds. */
function fastConfig(): ServerConfig {
  const base = loadConfig({});
  return {
    ...base,
    betweenHandsMs: 30,
    runOut: { revealMs: 0, streetMs: 0 },
    runItTwiceMs: 2000,
    actionSecondsOptions: [2, ...base.actionSecondsOptions],
    timeBank: { initialSeconds: 0, refillEveryHands: 1000, refillSeconds: 0, maxSeconds: 0 },
  };
}

/** A small seeded random-number generator, so a failing run can be repeated with the same seed. */
export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Play hands with nobody watching and report anything that went wrong. */
export async function runCheck(options: CheckOptions): Promise<CheckReport> {
  const log = options.log ?? (() => {});
  const started = Date.now();
  const serverErrors: string[] = [];
  let server: RunningServer | null = null;
  let closeDb: (() => Promise<void>) | null = null;
  let url = options.url;
  let adminToken = options.adminToken ?? 'dev-admin-token';
  let actionSeconds = 20;

  if (!url) {
    const config = fastConfig();
    const db = await openMemoryDb();
    closeDb = () => db.close();
    server = await startServer({
      config, db, port: 0, host: '127.0.0.1',
      sms: { async sendCode() { /* the code comes back in the sign-in response in development mode */ } },
      log: (message, error) => { serverErrors.push(`${message} ${error instanceof Error ? error.message : String(error ?? '')}`.trim()); },
    });
    url = `http://127.0.0.1:${server.port}`;
    adminToken = config.adminToken;
    actionSeconds = 2;
  }
  const closedWorld = server !== null;

  const crew = new Crew({
    url, mode: 'check', pace: 'fixed', thinkMs: [5, 40], idleThinkMs: [5, 40], tickMs: 150, actionSeconds,
    sleepyOneIn: 25, wanderOneIn: 80, chatOneIn: 12, log, ...(options.rng ? { rng: options.rng } : {}),
  });
  const problems = crew.monitor.problems;
  let lost = false;
  crew.onLost = () => { lost = true; };

  try {
    log('Seating the robots:');
    await crew.start();
    const deadline = started + (options.timeoutMs ?? 10 * 60_000);
    const smallest = (): number => Math.min(...crew.tableNames.map((name) => crew.monitor.stats.handsByTable.get(name) ?? 0));
    let lastNote = 0;
    // Enough hands in total, and no table left out: each must have played at least a tenth of the target.
    while (crew.monitor.stats.hands < options.hands || smallest() < Math.ceil(options.hands / 10)) {
      if (lost) { crew.monitor.problem('The connection to the server was lost.'); break; }
      if (Date.now() > deadline) { crew.monitor.problem(`Only ${crew.monitor.stats.hands} of ${options.hands} hands were played before the time limit.`); break; }
      if (problems.length >= 20) break;
      if (crew.monitor.stats.hands - lastNote >= 100) { lastNote = crew.monitor.stats.hands; log(`  ${lastNote} hands played`); }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }

    await crew.leaveAll();
    const lines: string[] = [];
    const stats = crew.monitor.stats;
    const seconds = Math.round((Date.now() - started) / 1000);
    lines.push(`${stats.hands} hands on ${crew.tableNames.length} tables with ${crew.robotCount} robots in ${seconds} seconds`);
    lines.push(crew.tableNames.map((name) => `${name} ${stats.handsByTable.get(name) ?? 0}`).join(' · '));
    lines.push([
      `${stats.actions} moves accepted`, `${stats.showdowns} showdowns`, `${stats.allInHands} all-in hands`, `${stats.sidePotHands} with side pots`,
      `${stats.twoBoardHands} run twice`, `${stats.bombPots} bomb pots`,
    ].join(' · '));
    lines.push([
      `${stats.clockRunOuts} clocks run out on purpose`, `${stats.rebuys} rebuys`, `${stats.cashOuts} cash-outs`, `${stats.chatLines} chat lines and emotes`,
    ].join(' · '));

    // With nobody else playing, the robots' money can only move between robots.
    const wallets = await crew.wallets();
    if (wallets.inPlay !== 0) crew.monitor.problem(`${formatCents(wallets.inPlay)} was still at the tables after every robot had left.`);
    if (closedWorld) {
      const expected = crew.startingMoney + crew.granted;
      if (wallets.balance === expected) lines.push(`Chips in equal chips out: yes (${formatCents(expected)} given to the robots, ${formatCents(wallets.balance)} in their wallets at the end)`);
      else crew.monitor.problem(`The robots were given ${formatCents(expected)} in total but hold ${formatCents(wallets.balance)} at the end.`);
    } else {
      lines.push('Chips in equal chips out: not checked, because other people may be playing on this server');
    }

    // The server's own books: every posting balances and matches the tables.
    try {
      const ledger = await callApi<{ ok: boolean; problems: string[] }>(url, 'GET', '/admin/api/reconcile', undefined, { 'x-admin-token': adminToken });
      if (ledger.ok) lines.push('Ledger check: every account balances');
      else for (const problem of ledger.problems) crew.monitor.problem(`Ledger check: ${problem}`);
    } catch (error) {
      lines.push(`Ledger check: not run (${(error as Error).message})`);
    }
    for (const error of serverErrors) crew.monitor.problem(`The server logged an error: ${error}`);

    lines.push(problems.length === 0 ? 'Problems: none' : `Problems: ${problems.length}`);
    for (const problem of problems) lines.push(`  - ${problem}`);
    return { ok: problems.length === 0, hands: stats.hands, seconds, problems: [...problems], lines };
  } finally {
    crew.close();
    if (server) await server.stop();
    if (closeDb) await closeDb();
  }
}
