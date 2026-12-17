import { callApi, Refused } from './client';
import { Crew } from './crew';

/**
 * npm run bots
 *
 * Fills the lobby of a running development server with ready-made tables of
 * robots, and keeps them playing until you press Ctrl+C. Sit down at any of
 * them from the app.
 *
 *   BOTS_URL=http://localhost:8787   the server to join (this is the default)
 *   BOTS_THINK_MS=250-700            makes every move take a time in this range, in milliseconds, instead of the
 *                                    human pace the robots keep by default (see pace.ts)
 *   ADMIN_TOKEN=dev-admin-token      the server's admin token, used to make some robots friends of each person who signs up
 */
const subset = process.argv.includes('--floor-ranges') ? 'ranges' : process.argv.includes('--floor-extra') ? 'extra' : undefined;
const floorOnly = !!subset || process.argv.includes('--floor');
const url = (process.env.BOTS_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
let thinkMs: [number, number] | null;
try { thinkMs = thinkRange(process.env.BOTS_THINK_MS); }
catch (error) { console.error((error as Error).message); process.exit(1); }
let crew: Crew | null = null;
let quitting = false;

/** Reads "250-700" (or a single number such as "500"). Nothing set means the human pace. */
function thinkRange(raw: string | undefined): [number, number] | null {
  if (raw === undefined || raw === '') return null;
  const match = /^(\d+)(?:-(\d+))?$/.exec(raw.trim());
  const lo = match ? Number(match[1]) : NaN;
  const hi = match ? Number(match[2] ?? match[1]) : NaN;
  if (!match || hi < lo || hi > 60_000) throw new Error('BOTS_THINK_MS must look like 250-700: the shortest and longest time a robot takes over a move, in milliseconds.');
  return [lo, hi];
}

async function serverUp(): Promise<boolean> {
  try { return (await callApi<{ ok: boolean }>(url, 'GET', '/health')).ok === true; } catch { return false; }
}

async function session(): Promise<void> {
  const current = new Crew({
    // At a fixed pace the robots take three times as long with nobody seated, so an idle server is not kept busy.
    // The human pace is the same everywhere: a table looked at from the lobby should move like one with people at it.
    url, floorOnly, subset, mode: 'play', pace: thinkMs ? 'fixed' : 'human',
    thinkMs: thinkMs ?? [250, 700], idleThinkMs: thinkMs ? [thinkMs[0] * 3, thinkMs[1] * 3] : [750, 2100], tickMs: 1000, actionSeconds: 20,
    // Nobody lets a clock run out here: to a person at the table it looks like the game has frozen.
    // The hands-off check still does it, to exercise the timeout rules.
    sleepyOneIn: Number.POSITIVE_INFINITY, wanderOneIn: 1_000_000, chatOneIn: 6, log: (line) => console.log(line),
    adminToken: process.env.ADMIN_TOKEN ?? 'dev-admin-token', groupChatEveryMs: 60_000, storyEveryMs: 150_000,
  });
  crew = current;
  current.monitor.onProblem = (text) => console.log(`PROBLEM: ${text}`);
  console.log('Seating the robots:');
  await current.start();
  console.log('');
  if (floorOnly) console.log('Additional floor games are running in the main room.');
  else {
    console.log('The robots are playing. Open the app: they are at tables in the main room and in three groups you can join,');
    console.log('and some of them are already your friends.');
  }
  console.log(thinkMs
    ? `They take ${thinkMs[0] / 1000} to ${thinkMs[1] / 1000} seconds over a move, and three times that while no person is seated.`
    : 'They play at a human pace: a second or two to fold, a few seconds to check or call, longer over a big bet. BOTS_THINK_MS=250-700 makes them quick.');
  console.log('Press Ctrl+C to send them home.');

  let reported = 0;
  await new Promise<void>((resolve) => {
    const status = setInterval(() => {
      const { hands } = current.monitor.stats;
      if (hands !== reported) {
        reported = hands;
        console.log(`${new Date().toLocaleTimeString()}  ${hands} hands played, ${current.monitor.problems.length} problems`);
      }
    }, 60_000);
    current.onLost = () => { clearInterval(status); resolve(); };
  });
  current.close();
}

async function main(): Promise<void> {
  process.on('SIGINT', () => void quit());
  process.on('SIGTERM', () => void quit());
  while (!quitting) {
    if (!(await serverUp())) {
      console.log(`Waiting for the server at ${url} (start it with: npm run server)`);
      while (!quitting && !(await serverUp())) await sleep(2000);
      if (quitting) return;
    }
    try {
      await session();
      if (!quitting) console.log('The server went away. The robots will rejoin when it is back.');
    } catch (error) {
      crew?.close();
      console.error(error instanceof Error ? error.message : error);
      // A throttled sign-in needs a quiet window. Retrying every five
      // seconds would keep the local lobby locked out of new sign-ins.
      if (!quitting) await sleep(error instanceof Refused && error.code === 'rateLimited' ? 600_000 : 5000);
    }
  }
}

async function quit(): Promise<void> {
  if (quitting) return;
  quitting = true;
  console.log('\nSending the robots home and returning their chips...');
  try { await crew?.leaveAll(); } catch { /* the server may already be gone */ }
  crew?.close();
  const problems = crew?.monitor.problems ?? [];
  console.log(problems.length === 0 ? 'Done. No problems were seen.' : `Done. ${problems.length} problem(s) were seen:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(problems.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
