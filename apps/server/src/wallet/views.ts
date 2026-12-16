import { unclearedCents } from './cashier';
import { ValidationError } from './errors';
import { currencyOf, readUser, uuid, type Ctx } from './internal';
import { toInt } from './ledger';
import type {
  AccountKind,
  Currency,
  CurrencyBalance,
  Id,
  ListTransactionsInput,
  TransactionItem,
  TransactionPage,
  TransferKind,
  WalletBalance,
} from './types';

/** Read-only views: balance and transaction history. They never create rows and are never blocked. */

interface BalanceRow {
  kind: AccountKind;
  currency: Currency;
  status: 'open' | 'frozen' | 'closed';
  balance_cents: number | bigint;
}

function emptyBalance(currency: Currency): CurrencyBalance {
  return {
    currency,
    availableCents: 0,
    atTablesCents: 0,
    pendingWithdrawalCents: 0,
    heldCents: 0,
    unclearedCents: 0,
    withdrawableCents: 0,
    owedCents: 0,
    frozen: false,
  };
}

export async function getBalance(ctx: Ctx, userIdInput: Id): Promise<WalletBalance> {
  const userId = uuid(userIdInput, 'userId');
  const usd = emptyBalance('USD');
  const play = emptyBalance('PLAY');

  const accounts = await ctx.db.query<BalanceRow>(
    `SELECT kind, currency, status, balance_cents FROM wallet_account WHERE owner_type = 'user' AND owner_ref = $1`,
    [userId],
  );
  for (const row of accounts.rows) {
    const target = row.currency === 'USD' ? usd : play;
    const cents = toInt(row.balance_cents);
    if (row.kind === 'player_cash') {
      target.availableCents = cents;
      target.frozen = row.status === 'frozen';
    } else if (row.kind === 'player_held') target.heldCents = cents;
    else if (row.kind === 'pending_withdrawals') target.pendingWithdrawalCents = cents;
    else if (row.kind === 'chargebacks_receivable') target.owedCents = Math.max(0, -cents);
  }

  const seats = await ctx.db.query<{ currency: Currency; total: string | number }>(
    `SELECT a.currency, COALESCE(SUM(a.balance_cents), 0) AS total
       FROM seat_escrow s JOIN wallet_account a ON a.id = s.account_id
      WHERE s.user_id = $1 AND s.status = 'open'
      GROUP BY a.currency`,
    [userId],
  );
  for (const row of seats.rows) {
    (row.currency === 'USD' ? usd : play).atTablesCents = toInt(row.total);
  }

  usd.unclearedCents = Math.min(await unclearedCents(ctx.db, userId), usd.availableCents);
  usd.withdrawableCents = usd.frozen ? 0 : Math.max(0, usd.availableCents - usd.unclearedCents);
  // Play money can never be withdrawn.
  play.withdrawableCents = 0;

  const user = await readUser(ctx.db, userId);
  return { userId, usd, play, suspended: user?.suspended ?? false };
}

interface HistoryRow {
  id: number | bigint;
  transfer_id: Id;
  kind: TransferKind;
  currency: Currency;
  amount_cents: number | bigint;
  balance_after_cents: number | bigint;
  cause_type: string;
  cause_id: string;
  created_at: Date;
}

/**
 * The user's cash-account entries, newest first, with cursor pagination.
 * Chips won and lost at a table are not listed hand by hand: a session shows
 * as its buy-in, top-ups and cash-out.
 */
export async function listTransactions(ctx: Ctx, input: ListTransactionsInput): Promise<TransactionPage> {
  const userId = uuid(input.userId, 'userId');
  const currency = currencyOf(input.currency ?? 'USD');
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new ValidationError('limit must be between 1 and 200');

  const params: (string | number | readonly string[])[] = [userId, currency];
  let where = '';
  if (input.before !== undefined) {
    if (!/^\d{1,18}$/.test(input.before)) throw new ValidationError('before is not a valid cursor');
    params.push(Number(input.before));
    where += ` AND e.id < $${params.length}`;
  }
  if (input.kinds !== undefined && input.kinds.length > 0) {
    params.push([...input.kinds]);
    where += ` AND t.kind = ANY($${params.length}::text[])`;
  }
  if (input.excludeKinds !== undefined && input.excludeKinds.length > 0) {
    params.push([...input.excludeKinds]);
    where += ` AND t.kind <> ALL($${params.length}::text[])`;
  }
  params.push(limit + 1);

  const res = await ctx.db.query<HistoryRow>(
    `SELECT e.id, e.transfer_id, t.kind, t.currency, e.amount_cents, e.balance_after_cents, t.cause_type, t.cause_id, e.created_at
       FROM ledger_entry e
       JOIN ledger_transfer t ON t.id = e.transfer_id
       JOIN wallet_account a ON a.id = e.account_id
      WHERE a.owner_type = 'user' AND a.owner_ref = $1 AND a.kind = 'player_cash' AND a.currency = $2${where}
      ORDER BY e.id DESC
      LIMIT $${params.length}`,
    params,
  );
  const rows = res.rows.slice(0, limit);
  const items: TransactionItem[] = rows.map((r) => ({
    id: String(toInt(r.id)),
    transferId: r.transfer_id,
    kind: r.kind,
    currency: r.currency,
    amountCents: toInt(r.amount_cents),
    balanceAfterCents: toInt(r.balance_after_cents),
    causeType: r.cause_type,
    causeId: r.cause_id,
    createdAt: r.created_at,
  }));
  const last = items[items.length - 1];
  return { items, nextCursor: res.rows.length > limit && last !== undefined ? last.id : null };
}
