import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlatformConfig, TableView } from '@poker/protocol';
import { newTable, startTestApp, type Player, type TestApp } from '../support/harness';

/**
 * An all-in board is settled in one step and sent as a finished result. Clients then show it street by
 * street, so the server must leave that result up for the length of the show before the next hand.
 */
describe('holding the next hand back while an all-in board is shown', () => {
  const RUN_OUT = { revealMs: 300, streetMs: 200 };
  let t: TestApp;
  let alice: Player;
  let bob: Player;

  beforeAll(async () => {
    t = await startTestApp({ wallet: 'memory', config: { runOut: RUN_OUT } });
    alice = await t.player('alice');
    bob = await t.player('bob');
  });
  afterAll(async () => { await t.stop(); });

  /** Plays one heads-up hand with `first` as the opening move, and times how long the result stays up. */
  async function resultStaysUpFor(first: 'fold' | 'allIn'): Promise<{ ms: number; result: TableView; before: TableView }> {
    const table = await newTable(t, alice, { runItTwice: 'off' });
    const tableId = table.id;
    await alice.sit(tableId, 0, 10_00);
    await bob.sit(tableId, 1, 10_00);
    const players = [alice, bob];
    const opener = await alice.until(() => players.find((p) => p.views.get(tableId)?.me?.legal), 'someone to act');
    const handId = opener.view(tableId).hand!.handId;
    await opener.send({ type: 'table.action', tableId, handId, action: { type: first } });
    let before = opener.view(tableId);
    if (first === 'allIn') {
      const caller = players.find((p) => p !== opener)!;
      before = await caller.until(() => (caller.view(tableId).me?.legal ? caller.view(tableId) : null), 'the caller to act');
      await caller.send({ type: 'table.action', tableId, handId, action: { type: 'call' } });
    }
    const result = await alice.until(() => { const v = alice.view(tableId); return v.hand?.handId === handId && v.hand.winners ? v : null; }, 'the result');
    const shownAt = Date.now();
    await alice.until(() => alice.view(tableId).hand?.handId !== handId, 'the result to be cleared');
    const ms = Date.now() - shownAt;
    await alice.send({ type: 'table.leave', tableId });
    await bob.send({ type: 'table.leave', tableId });
    await alice.until(() => alice.view(tableId).seats.every((s) => s.user === null), 'both seats to empty');
    return { ms, result, before };
  }

  it('publishes the pacing to clients', async () => {
    const config = await t.api<PlatformConfig>('GET', '/config');
    expect(config.runOut).toEqual(RUN_OUT);
  });

  it('moves straight on after a hand that ends with a fold', async () => {
    const { ms, result } = await resultStaysUpFor('fold');
    expect(result.hand!.boards.flat()).toHaveLength(0);
    expect(ms).toBeLessThan(RUN_OUT.revealMs);
  });

  it('sends a pre-flop all-in as one finished result and leaves it up for the reveal plus three streets', async () => {
    const { ms, result, before } = await resultStaysUpFor('allIn');
    // Nothing was on the board when the betting ended, and the whole board arrives with the result.
    expect(before.hand!.boards.flat()).toHaveLength(0);
    expect(result.hand!.boards).toHaveLength(1);
    expect(result.hand!.boards[0]).toHaveLength(5);
    const show = RUN_OUT.revealMs + 3 * RUN_OUT.streetMs;
    expect(ms).toBeGreaterThanOrEqual(show - 20);
    expect(ms).toBeLessThan(show + 1500);
  });
});
