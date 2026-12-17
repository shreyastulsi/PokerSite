import { expect, it, vi } from 'vitest';
import { loadConfig, openMemoryDb, startServer } from '@poker/server';
import { BotClient, Refused } from '../src/client';
import { Crew } from '../src/crew';
import { botUsername } from '../src/tables';

it('keeps the lobby playing when a two-table friend reaches the daily cap', async () => {
  const db = await openMemoryDb();
  const server = await startServer({
    config: { ...loadConfig({}), betweenHandsMs: 30, runOut: { revealMs: 0, streetMs: 0 } },
    db, port: 0, host: '127.0.0.1', sms: { async sendCode() {} },
  });
  const crew = new Crew({
    url: `http://127.0.0.1:${server.port}`, mode: 'play', pace: 'fixed',
    thinkMs: [5, 20], idleThinkMs: [5, 20], tickMs: 100, actionSeconds: 20,
    sleepyOneIn: Infinity, wanderOneIn: Infinity, chatOneIn: Infinity, log: () => {},
  });
  const api = BotClient.prototype.api;
  let attempts = 0;
  const spy = vi.spyOn(BotClient.prototype, 'api').mockImplementation(async function (this: BotClient, method, route, body) {
    if (this.name === botUsername('ada') && route === '/wallet/grant') {
      attempts++;
      throw new Refused('Daily play-money limit', 'limitExceeded');
    }
    return api.call(this, method, route, body);
  });
  try {
    await crew.start();
    await vi.waitFor(() => {
      expect(crew.monitor.stats.handsByTable.get("Friday Night Hold'em")).toBeGreaterThan(0);
    }, { timeout: 15_000 });
    expect(attempts).toBe(1);
    expect(crew.monitor.problems).toEqual([]);
  } finally {
    spy.mockRestore();
    crew.close();
    await server.stop();
    await db.close();
  }
}, 30_000);
