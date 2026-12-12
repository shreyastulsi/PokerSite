import { runCheck, seeded } from './soak';

/**
 * npm run bots:check
 *
 * Plays a few hundred hands with nobody watching and fails if anything is wrong.
 * By default it starts its own private server on a throwaway database, so it
 * neither needs nor touches the one you are developing against.
 *
 *   BOTS_HANDS=1000   how many hands to play (default 300)
 *   BOTS_SEED=42      repeat a run with the same random choices
 *   BOTS_URL=...      check a running server instead of a private one
 */
async function main(): Promise<void> {
  const hands = Number(process.env.BOTS_HANDS ?? 300);
  if (!Number.isInteger(hands) || hands < 1) throw new Error('BOTS_HANDS must be a whole number of hands.');
  const seed = process.env.BOTS_SEED ? Number(process.env.BOTS_SEED) : Math.floor(Math.random() * 1_000_000);
  const url = process.env.BOTS_URL;
  console.log(`Robot check: ${hands} hands on ${url ?? 'a private server'} (seed ${seed})`);
  const report = await runCheck({
    hands, rng: seeded(seed), log: (line) => console.log(line),
    ...(url ? { url } : {}), ...(process.env.ADMIN_TOKEN ? { adminToken: process.env.ADMIN_TOKEN } : {}),
  });
  console.log('');
  for (const line of report.lines) console.log(line);
  process.exit(report.ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
