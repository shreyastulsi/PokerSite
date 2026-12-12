import { callApi } from './client';
import { Crew } from './crew';

/**
 * npm run bots
 *
 * Fills the lobby of a running development server with ready-made tables of
 * robots, and keeps them playing until you press Ctrl+C. Sit down at any of
 * them from the app.
 *
 *   BOTS_URL=http://localhost:8787   the server to join (this is the default)
 */
const url = (process.env.BOTS_URL ?? 'http://localhost:8787').replace(/\/$/, '');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
let crew: Crew | null = null;
let quitting = false;

async function serverUp(): Promise<boolean> {
  try { return (await callApi<{ ok: boolean }>(url, 'GET', '/health')).ok === true; } catch { return false; }
}

async function session(): Promise<void> {
  const current = new Crew({
    url, mode: 'play', thinkMs: [1000, 3000], idleThinkMs: [4000, 8000], tickMs: 1500, actionSeconds: 20,
    sleepyOneIn: 40, wanderOneIn: 1_000_000, chatOneIn: 6, log: (line) => console.log(line),
  });
  crew = current;
  current.monitor.onProblem = (text) => console.log(`PROBLEM: ${text}`);
  console.log('Seating the robots:');
  await current.start();
  console.log('');
  console.log('The robots are playing. Open the app and sit down at any "Bots:" table.');
  console.log('They slow down while no person is seated. Press Ctrl+C to send them home.');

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
      if (!quitting) await sleep(5000);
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
