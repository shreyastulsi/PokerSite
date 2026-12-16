import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WalletTransaction, WalletView } from '@poker/protocol';
import { newTable, playOut, startTestApp, type Player, type TestApp } from '../support/harness';

/**
 * The wallet screen lists money coming into the app and going out of it. Sitting down, adding chips and leaving a
 * table move chips inside the app and must not appear there, even though the ledger records each one.
 */
describe('the wallet history a player sees', () => {
  let t: TestApp;
  let alice: Player;
  let bob: Player;

  beforeAll(async () => {
    t = await startTestApp({ wallet: 'ledger' });
    alice = await t.player('alice');
    bob = await t.player('bob');
  });
  afterAll(async () => { await t.stop(); });

  it('leaves out buy-ins and cash-outs, and still adds up', async () => {
    const before = await alice.api<WalletTransaction[]>('GET', '/wallet/transactions');
    expect(before.map((x) => x.kind)).toEqual(['grant']);

    const table = await newTable(t, alice);
    await alice.sit(table.id, 0, 10_00);
    await bob.sit(table.id, 1, 10_00);
    await alice.until(() => alice.views.get(table.id)?.hand, 'the first hand');
    await bob.until(() => bob.views.get(table.id)?.hand, 'the first hand');
    await playOut([alice, bob], table.id, 1);

    // Seated: the chips are at the table, and the history has not grown.
    expect((await alice.api<WalletView>('GET', '/wallet')).inPlay).toBeGreaterThan(0);
    expect(await alice.api<WalletTransaction[]>('GET', '/wallet/transactions')).toEqual(before);

    await alice.send({ type: 'table.leave', tableId: table.id });
    await bob.send({ type: 'table.leave', tableId: table.id });
    for (let i = 0; i < 100; i += 1) {
      const [a, b] = await Promise.all([alice, bob].map((p) => p.api<WalletView>('GET', '/wallet')));
      if (a!.inPlay === 0 && b!.inPlay === 0) break;
      await new Promise((r) => setTimeout(r, 20));
    }

    for (const p of [alice, bob]) {
      const seen = await p.api<WalletTransaction[]>('GET', '/wallet/transactions');
      expect(seen.map((x) => x.kind)).toEqual(['grant']);
      expect(seen.some((x) => ['buyIn', 'topUp', 'cashOut'].includes(x.kind))).toBe(false);
    }
    // The ledger still has every table move, and the books still balance.
    const ledger = await t.wallet.reconcile(t.app.tables.totals());
    expect(ledger).toEqual({ ok: true, problems: [] });
    const a = await alice.api<WalletView>('GET', '/wallet');
    const b = await bob.api<WalletView>('GET', '/wallet');
    expect(a.balance + b.balance).toBe(2 * t.config.playMoneyGrant);
  });
});
