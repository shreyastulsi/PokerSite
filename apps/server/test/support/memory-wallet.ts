import type { DepositLimits, Id, WalletTransaction } from '@poker/protocol';
import { AppError } from '../../src/errors';
import type { TableStacks, WalletPort } from '../../src/ports';

/**
 * A stand-in for the ledger that keeps balances in memory. It exists so the
 * table runtime can be tested on its own; the real ledger has its own tests
 * and the end-to-end test runs the app against it.
 */
export function createMemoryWallet(grant = 100_00): WalletPort & { everything(): number; granted: number } {
  const cash = new Map<Id, number>();
  const seats = new Map<Id, { userId: Id; tableId: Id; amount: number }>();
  const settled = new Set<Id>();
  const suspended = new Set<Id>();
  const excluded = new Map<Id, number>();
  const log: (WalletTransaction & { userId: Id })[] = [];
  const noLimits: DepositLimits = { daily: null, weekly: null, monthly: null } as DepositLimits;
  let n = 0;
  const note = (userId: Id, kind: WalletTransaction['kind'], amount: number, description: string): void => {
    n += 1;
    log.unshift({ userId, id: String(n), kind, amount, fee: 0, status: 'completed', description, createdAt: Date.now() });
  };
  const zero = { percentBps: 0, minimum: 0 };
  const self = {
    granted: 0,
    fees: { deposit: { applePay: zero, card: zero, bank: zero, playMoney: zero }, withdrawal: { instant: zero, bank: zero } },
    everything: (): number => [...cash.values()].reduce((a, b) => a + b, 0) + [...seats.values()].reduce((a, s) => a + s.amount, 0),
    async ensureUser(userId: Id) { if (!cash.has(userId)) cash.set(userId, 0); },
    async balances(userId: Id) {
      const inPlay = [...seats.values()].filter((s) => s.userId === userId).reduce((a, s) => a + s.amount, 0);
      return { balance: cash.get(userId) ?? 0, inPlay, held: 0, withdrawable: cash.get(userId) ?? 0 };
    },
    async limits() { return noLimits; },
    async setLimits() { /* not needed by the table tests */ },
    async restrictions(userId: Id) {
      const until = excluded.get(userId) ?? null;
      return { excludedUntil: until === Infinity ? null : until, excludedPermanently: until === Infinity, awaitingReturn: false };
    },
    async exclude(userId: Id, period: string) { excluded.set(userId, period === 'permanent' ? Infinity : Date.now() + 86_400_000); },
    async setSuspended(userId: Id, value: boolean) { if (value) suspended.add(userId); else suspended.delete(userId); },
    async transactions(userId: Id, limit: number) { return log.filter((t) => t.userId === userId).slice(0, limit); },
    async grantPlayMoney(userId: Id) {
      cash.set(userId, (cash.get(userId) ?? 0) + grant);
      self.granted += grant;
      note(userId, 'grant', grant, 'Play money');
    },
    quoteDeposit(amount: number) { return { amount, fee: 0, total: amount, youReceive: amount }; },
    quoteWithdrawal(amount: number) { return { amount, fee: 0, total: amount, youReceive: amount }; },
    async deposit(): Promise<WalletTransaction> { throw new AppError('forbidden', 'Not available in tests.'); },
    async withdraw(): Promise<WalletTransaction> { throw new AppError('forbidden', 'Not available in tests.'); },
    async buyIn(userId: Id, tableId: Id, sessionId: Id, amount: number) {
      if (suspended.has(userId)) throw new AppError('suspended', 'Your account is suspended.');
      if ((cash.get(userId) ?? 0) < amount) throw new AppError('insufficientFunds', 'You do not have enough in your wallet.');
      cash.set(userId, (cash.get(userId) ?? 0) - amount);
      seats.set(sessionId, { userId, tableId, amount });
      note(userId, 'buyIn', -amount, 'Table buy-in');
    },
    async topUp(userId: Id, sessionId: Id, amount: number) {
      const held = seats.get(sessionId);
      if (!held || held.userId !== userId) throw new AppError('notFound', 'Seat not found.');
      if ((cash.get(userId) ?? 0) < amount) throw new AppError('insufficientFunds', 'You do not have enough in your wallet.');
      cash.set(userId, (cash.get(userId) ?? 0) - amount);
      held.amount += amount;
      note(userId, 'topUp', -amount, 'Added chips');
    },
    async settleHand(_tableId: Id, handId: Id, deltas: { sessionId: Id; delta: number }[]) {
      if (settled.has(handId)) return;
      if (deltas.reduce((a, d) => a + d.delta, 0) !== 0) throw new Error('hand deltas do not sum to zero');
      for (const d of deltas) {
        const held = seats.get(d.sessionId);
        if (!held) throw new Error('no such seat session');
        if (held.amount + d.delta < 0) throw new Error('a seat would go negative');
      }
      for (const d of deltas) seats.get(d.sessionId)!.amount += d.delta;
      settled.add(handId);
    },
    async cashOut(sessionId: Id) {
      const held = seats.get(sessionId);
      if (!held) return 0;
      seats.delete(sessionId);
      cash.set(held.userId, (cash.get(held.userId) ?? 0) + held.amount);
      note(held.userId, 'cashOut', held.amount, 'Left the table');
      return held.amount;
    },
    async recoverSeats() { return 0; },
    async endExclusion(userId: Id) { excluded.delete(userId); },
    async confirmLimits() { /* none */ },
    async adminWithdrawals() { return []; },
    async adminDecideWithdrawal() { /* none */ },
    async adminHold() { /* none */ },
    async adminReleaseHolds() { /* none */ },
    async adminAudit() { return []; },
    async audit() { /* none */ },
    async reconcile(tableStacks: TableStacks[]) {
      const problems: string[] = [];
      for (const t of tableStacks) {
        const ledger = [...seats.values()].filter((seat) => seat.tableId === t.tableId).reduce((a, seat) => a + seat.amount, 0);
        if (ledger !== t.total) problems.push(`table ${t.tableId}: ledger ${ledger}, table ${t.total}`);
        for (const seat of t.seats) if (seats.get(seat.sessionId)?.amount !== seat.stack) problems.push(`seat ${seat.sessionId} differs`);
      }
      if (self.everything() !== self.granted) problems.push(`money in the system ${self.everything()} does not equal money granted ${self.granted}`);
      return { ok: problems.length === 0, problems };
    },
  };
  return self;
}
