import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AdminWithdrawalRow, Me, PlatformConfig, WalletTransaction, WalletView } from '@poker/protocol';
import type { LedgerWallet } from '../../src/wallet-port';
import { newTable, playOut, startTestApp, type Player, type TestApp } from '../support/harness';

const key = (): string => `test-${Math.random().toString(36).slice(2)}-${Date.now()}`;
const IDENTITY = { legalName: 'Test Person', dateOfBirth: '1990-01-01', addressLine: '1 Main St', state: 'CA', documentRef: 'doc' };

/**
 * Real money switched on, against a stand-in payment processor. This is the
 * sandbox configuration: it proves the gates and the cashier flow, not a
 * processor integration.
 */
describe('real-money sandbox', () => {
  let t: TestApp;
  let frank: Player;
  let gina: Player;
  let ginaDeposit = '';
  const admin = (): Record<string, string> => ({ 'x-admin-token': t.config.adminToken });

  beforeAll(async () => {
    t = await startTestApp({ config: { realMoney: true } });
    frank = await t.player('frank');
    gina = await t.player('gina');
  });
  afterAll(async () => { await t.stop(); });

  it('starts with every state switched off and no play money', async () => {
    const config = await t.api<PlatformConfig>('GET', '/config');
    expect(config.realMoney).toBe(true);
    expect(config.states.every((s) => !s.enabled)).toBe(true);
    await expect(frank.api('POST', '/wallet/grant')).rejects.toMatchObject({ code: 'forbidden' });
    expect((await frank.api<Me>('GET', '/me')).eligibility.canPlay).toBe(false);
  });

  it('refuses a deposit until identity is verified and the player is in a state that is switched on', async () => {
    const deposit = (): Promise<WalletTransaction> => frank.api('POST', '/wallet/deposits', { amount: 50_00, method: 'card', idempotencyKey: key() });
    await expect(deposit()).rejects.toMatchObject({ code: 'identityRequired' });
    expect((await frank.api<Me>('POST', '/me/identity', IDENTITY)).identity).toBe('verified');
    await expect(deposit()).rejects.toMatchObject({ code: 'notEligible' });

    await t.api('POST', '/admin/api/states/CA', { enabled: true }, admin());
    const me = await frank.locate('CA');
    expect(me.eligibility).toMatchObject({ canPlay: true, state: 'CA' });
    // Simply declaring a state is refused when real money is on, and being somewhere that is switched off blocks deposits.
    await expect(frank.api('POST', '/me/location', { latitude: 37.2, longitude: -119.4, accuracyMeters: 10, devState: 'CA' })).rejects.toMatchObject({ code: 'notEligible' });
    const elsewhere = await frank.locate('WA');
    expect(elsewhere.eligibility).toMatchObject({ canPlay: false, state: 'WA' });
    await expect(deposit()).rejects.toMatchObject({ code: 'notEligible' });
    await frank.locate('CA');

    const done = await deposit();
    expect(done).toMatchObject({ kind: 'deposit', amount: 50_00, fee: 0, status: 'completed' });
    expect((await frank.api<WalletView>('GET', '/wallet')).balance).toBe(50_00);
    expect(t.processor.calls.filter((c) => c.op === 'createDeposit')).toHaveLength(1);
  });

  it('charges nothing extra for a repeated request and holds the deposit limit', async () => {
    const same = key();
    await frank.api('POST', '/wallet/deposits', { amount: 10_00, method: 'applePay', idempotencyKey: same });
    await frank.api('POST', '/wallet/deposits', { amount: 10_00, method: 'applePay', idempotencyKey: same });
    expect((await frank.api<WalletView>('GET', '/wallet')).balance).toBe(60_00);

    const limited = await frank.api<Me>('POST', '/me/limits', { daily: 70_00, weekly: null, monthly: null });
    expect(limited.limits.daily).toBe(70_00);
    await expect(frank.api('POST', '/wallet/deposits', { amount: 20_00, method: 'card', idempotencyKey: key() })).rejects.toMatchObject({ code: 'limitExceeded' });
    expect((await frank.api<WalletView>('GET', '/wallet')).balance).toBe(60_00);
    // Raising a limit does not take effect at once.
    const raised = await frank.api<Me>('POST', '/me/limits', { daily: 500_00, weekly: null, monthly: null });
    expect(raised.limits.daily).toBe(70_00);
    expect(raised.limits.pending).toMatchObject({ daily: 500_00, confirmable: false });
  });

  it('plays a hand for real-money chips with no rake, then reviews the first withdrawal', async () => {
    await gina.api('POST', '/me/identity', IDENTITY);
    await gina.locate('CA');
    ginaDeposit = (await gina.api<WalletTransaction>('POST', '/wallet/deposits', { amount: 40_00, method: 'bank', idempotencyKey: key() })).id;

    const table = await newTable(t, frank);
    await frank.sit(table.id, 0, 10_00);
    await gina.sit(table.id, 1, 10_00);
    await frank.until(() => frank.views.get(table.id)?.hand, 'a hand');
    await playOut([frank, gina], table.id, 1);
    await frank.send({ type: 'table.leave', tableId: table.id });
    await gina.send({ type: 'table.leave', tableId: table.id });
    await frank.until(() => frank.view(table.id).seats.every((s) => s.user === null), 'both seats to empty');
    const f = await frank.api<WalletView>('GET', '/wallet');
    const g = await gina.api<WalletView>('GET', '/wallet');
    expect(f.balance + g.balance).toBe(60_00 + 40_00);
    expect(f.inPlay + g.inPlay).toBe(0);

    const before = f.balance;
    const asked = await frank.api<WalletTransaction>('POST', '/wallet/withdrawals', { amount: 20_00, speed: 'instant', idempotencyKey: key() });
    expect(asked).toMatchObject({ kind: 'withdrawal', amount: -20_00, status: 'review' });
    const during = await frank.api<WalletView>('GET', '/wallet');
    expect(during.balance).toBe(before - 20_00);
    expect(during.held).toBe(20_00);

    const queue = await t.api<AdminWithdrawalRow[]>('GET', '/admin/api/withdrawals', undefined, admin());
    expect(queue).toHaveLength(1);
    expect(queue[0]).toMatchObject({ amount: 20_00, user: { username: 'frank' } });
    await t.api('POST', `/admin/api/withdrawals/${queue[0]!.id}`, { approve: true, reason: 'first withdrawal checked' }, admin());
    expect(t.processor.calls.filter((c) => c.op === 'createPayout')).toHaveLength(1);
    expect(await t.api<AdminWithdrawalRow[]>('GET', '/admin/api/withdrawals', undefined, admin())).toHaveLength(0);
    await expect(frank.api('POST', '/wallet/withdrawals', { amount: 1000_00, speed: 'bank', idempotencyKey: key() })).rejects.toMatchObject({ code: 'insufficientFunds' });
  });

  it('blocks deposits and tables during a break but still lets the player withdraw', async () => {
    const me = await gina.api<Me>('POST', '/me/exclusion', { period: '24h' });
    expect(me.restrictions.excludedUntil).toBeGreaterThan(Date.now());
    expect(me.eligibility.canPlay).toBe(false);
    await expect(gina.api('POST', '/wallet/deposits', { amount: 10_00, method: 'card', idempotencyKey: key() })).rejects.toMatchObject({ code: 'excluded' });
    const table = await newTable(t, frank);
    await expect(gina.sit(table.id, 0, 10_00)).rejects.toMatchObject({ code: 'excluded' });
    // Her money came from a bank account that has not cleared yet: it can be played with but not withdrawn.
    const held = await gina.api<WalletView>('GET', '/wallet');
    // Only what she won at the table is hers to withdraw so far.
    expect(held.withdrawable).toBe(Math.max(0, held.balance - 40_00));
    await expect(gina.api('POST', '/wallet/withdrawals', { amount: 10_00, speed: 'bank', idempotencyKey: key() })).rejects.toMatchObject({ code: 'insufficientFunds' });
    await (t.wallet as LedgerWallet).service.handleProcessorEvent({ processor: 'sandbox', eventId: 'evt-1', type: 'deposit.cleared', objectId: ginaDeposit });
    expect((await gina.api<WalletView>('GET', '/wallet')).withdrawable).toBeGreaterThan(10_00);
    const out = await gina.api<WalletTransaction>('POST', '/wallet/withdrawals', { amount: 10_00, speed: 'bank', idempotencyKey: key() });
    expect(out.status).toBe('review');
  });

  it('keeps an operator hold out of reach and records every admin action', async () => {
    const before = (await frank.api<WalletView>('GET', '/wallet')).balance;
    await t.api('POST', `/admin/api/users/${frank.id}/hold`, { amount: 5_00, reason: 'collusion review' }, admin());
    expect((await frank.api<WalletView>('GET', '/wallet')).balance).toBe(before - 5_00);
    await t.api('POST', `/admin/api/users/${frank.id}/release`, {}, admin());
    expect((await frank.api<WalletView>('GET', '/wallet')).balance).toBe(before);

    const audit = await t.api<{ action: string }[]>('GET', '/admin/api/audit', undefined, admin());
    const actions = audit.map((a) => a.action);
    expect(actions).toContain('state.enable');
    expect(actions.some((a) => a.includes('hold'))).toBe(true);
    expect(await t.api('GET', '/admin/api/reconcile', undefined, admin())).toEqual({ ok: true, problems: [] });
    expect(t.errors).toEqual([]);
  });
});
