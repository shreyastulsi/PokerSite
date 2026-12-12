import { describe, expect, it } from 'vitest';
import { runCheck, seeded } from '../src/soak';

describe('robots playing against a private server', () => {
  it('plays a run of hands on all four tables with nothing out of place', async () => {
    const report = await runCheck({ hands: 60, rng: seeded(1), timeoutMs: 100_000 });
    expect(report.problems).toEqual([]);
    expect(report.ok).toBe(true);
    expect(report.hands).toBeGreaterThanOrEqual(60);
    // The report says the chips and the ledger were checked, not only that nothing crashed.
    expect(report.lines.some((line) => line.startsWith('Chips in equal chips out: yes'))).toBe(true);
    expect(report.lines.some((line) => line.startsWith('Ledger check: every account balances'))).toBe(true);
  }, 120_000);
});
