import type { Queryable } from '../db/types';
import {
  DuplicateError,
  EscrowMismatchError,
  InvalidStateError,
  LimitExceededError,
  NotFoundError,
  ValidationError,
} from './errors';
import {
  activeRestrictions,
  assertCurrencyEnabled,
  assertNotSuspended,
  checkGate,
  currencyOf,
  excludedError,
  idempotencyKey,
  iso,
  lockUser,
  nonNegativeCents,
  notEligible,
  positiveCents,
  signedCents,
  uuid,
  type Ctx,
  type WalletUserRow,
} from './internal';
import { toInt } from './ledger';
import {
  SYSTEM_ACTOR,
  type BuyInInput,
  type CashOutInput,
  type CashOutResult,
  type Cents,
  type Currency,
  type GrantPlayMoneyInput,
  type GrantPlayMoneyResult,
  type Id,
  type OpenSeat,
  type SeatDelta,
  type SeatFundingResult,
  type SettleHandInput,
  type SettleHandResult,
  type TableEscrow,
  type TopUpInput,
} from './types';

/**
 * Table escrow (buy-in, top-up, hand settlement, cash-out) and the play-money
 * faucet. See README.md, "How the table server calls the wallet".
 */

interface SeatRow {
  seat_session_id: Id;
  table_id: Id;
  user_id: Id;
  account_id: Id;
  status: 'open' | 'closed';
  bought_in_cents: number | bigint;
  cashed_out_cents: number | bigint | null;
}

const SEAT_COLUMNS = 'seat_session_id, table_id, user_id, account_id, status, bought_in_cents, cashed_out_cents';

async function tableCurrency(q: Queryable, tableId: Id): Promise<Currency | null> {
  const res = await q.query<{ currency: Currency }>('SELECT currency FROM table_escrow WHERE table_id = $1', [tableId]);
  return res.rows[0]?.currency ?? null;
}

async function seatBalance(q: Queryable, accountId: Id): Promise<Cents> {
  const res = await q.query<{ balance_cents: number | bigint }>('SELECT balance_cents FROM wallet_account WHERE id = $1', [
    accountId,
  ]);
  const row = res.rows[0];
  if (row === undefined) throw new Error('wallet: seat escrow account is missing');
  return toInt(row.balance_cents);
}

/**
 * Guards shared by buy-in and top-up: suspension, self-exclusion and time-out.
 * `user` is the row returned by `lockUser` in this transaction.
 */
async function guardSeatFunding(
  ctx: Ctx,
  tx: Queryable,
  user: WalletUserRow,
  currency: Currency,
  now: Date,
): Promise<void> {
  assertNotSuspended(user);
  if (currency === 'USD' || ctx.config.responsiblePlay.exclusionBlocksPlayMoney) {
    const restrictions = await activeRestrictions(tx, user.user_id, now);
    if (restrictions.length > 0) throw excludedError(restrictions, now);
  }
}

export async function buyIn(ctx: Ctx, input: BuyInInput): Promise<SeatFundingResult> {
  const userId = uuid(input.userId, 'userId');
  const tableId = uuid(input.tableId, 'tableId');
  const seatSessionId = uuid(input.seatSessionId, 'seatSessionId');
  const amountCents = positiveCents(input.amountCents, 'amountCents');
  const currency = currencyOf(input.currency);
  const key = input.idempotencyKey === undefined ? `buy_in:${seatSessionId}` : idempotencyKey(input.idempotencyKey);
  const fingerprint = { userId, tableId, seatSessionId, amountCents };

  // A retry of a buy-in that already went through succeeds whatever has changed since.
  const early = await ctx.db.tx(async (tx) => {
    const replay = await ctx.ledger.findReplay(tx, key, 'buy_in', currency, fingerprint);
    if (replay === null) return null;
    const seat = await findSeat(tx, seatSessionId);
    return { ...replay, seatEscrowCents: seat === null ? 0 : await seatBalance(tx, seat.account_id) };
  });
  if (early !== null) return { ...early, seatSessionId, tableId, currency };

  assertCurrencyEnabled(ctx, currency);
  if (currency === 'USD') {
    const decision = await checkGate(ctx, userId, 'buy_in', amountCents);
    if (!decision.allowed) throw notEligible(decision);
  }

  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    // Lock the user first, then re-check for a replay: a concurrent duplicate
    // waits on the lock and must then see the first request's transfer.
    const user = await lockUser(tx, userId, now);
    const replay = await ctx.ledger.findReplay(tx, key, 'buy_in', currency, fingerprint);
    if (replay !== null) {
      const seat = await findSeat(tx, seatSessionId);
      const seatEscrowCents = seat === null ? 0 : await seatBalance(tx, seat.account_id);
      return { ...replay, seatSessionId, tableId, currency, seatEscrowCents };
    }

    await guardSeatFunding(ctx, tx, user, currency, now);

    await tx.query(
      `INSERT INTO table_escrow (table_id, currency, created_at) VALUES ($1, $2, $3) ON CONFLICT (table_id) DO NOTHING`,
      [tableId, currency, iso(now)],
    );
    const existingCurrency = await tableCurrency(tx, tableId);
    if (existingCurrency !== currency) {
      throw new InvalidStateError('table escrow is in a different currency', { tableCurrency: existingCurrency });
    }

    if ((await findSeat(tx, seatSessionId)) !== null) {
      throw new InvalidStateError('this seat session already has a buy-in; use topUp to add chips', { seatSessionId });
    }

    const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', currency, now);
    const escrowId = await ctx.ledger.ensureSeatEscrowAccount(tx, seatSessionId, userId, currency, now);
    await tx.query(
      `INSERT INTO seat_escrow (seat_session_id, table_id, user_id, account_id, status, bought_in_cents, opened_at)
       VALUES ($1, $2, $3, $4, 'open', $5, $6)`,
      [seatSessionId, tableId, userId, escrowId, amountCents, iso(now)],
    );

    const posted = await ctx.ledger.postTransfer(tx, {
      idempotencyKey: key,
      kind: 'buy_in',
      currency,
      legs: [
        { accountId: cashId, amountCents: -amountCents },
        { accountId: escrowId, amountCents },
      ],
      fingerprint,
      causeType: 'seat_session',
      causeId: seatSessionId,
      actor: { type: 'user', id: userId },
      now,
    });
    return { ...posted, seatSessionId, tableId, currency, seatEscrowCents: await seatBalance(tx, escrowId) };
  });
}

async function findSeat(q: Queryable, seatSessionId: Id, forUpdate = false): Promise<SeatRow | null> {
  const res = await q.query<SeatRow>(
    `SELECT ${SEAT_COLUMNS} FROM seat_escrow WHERE seat_session_id = $1${forUpdate ? ' FOR UPDATE' : ''}`,
    [seatSessionId],
  );
  return res.rows[0] ?? null;
}

export async function topUp(ctx: Ctx, input: TopUpInput): Promise<SeatFundingResult> {
  const userId = uuid(input.userId, 'userId');
  const seatSessionId = uuid(input.seatSessionId, 'seatSessionId');
  const amountCents = positiveCents(input.amountCents, 'amountCents');
  const key = idempotencyKey(input.idempotencyKey);
  const fingerprint = { userId, seatSessionId, amountCents };

  const lookup = await ctx.db.tx(async (tx) => {
    const seat = await findSeat(tx, seatSessionId);
    if (seat === null) throw new NotFoundError('no buy-in exists for this seat session', { seatSessionId });
    if (seat.user_id !== userId) throw new InvalidStateError('seat session belongs to another user');
    const currency = (await tableCurrency(tx, seat.table_id)) as Currency;
    const replay = await ctx.ledger.findReplay(tx, key, 'top_up', currency, fingerprint);
    const seatEscrowCents = replay === null ? 0 : await seatBalance(tx, seat.account_id);
    return { seat, currency, replay, seatEscrowCents };
  });
  const { currency } = lookup;
  const tableId = lookup.seat.table_id;
  if (lookup.replay !== null) {
    return { ...lookup.replay, seatSessionId, tableId, currency, seatEscrowCents: lookup.seatEscrowCents };
  }

  assertCurrencyEnabled(ctx, currency);
  if (currency === 'USD') {
    const decision = await checkGate(ctx, userId, 'buy_in', amountCents);
    if (!decision.allowed) throw notEligible(decision);
  }

  const now = ctx.clock.now();
  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const replay = await ctx.ledger.findReplay(tx, key, 'top_up', currency, fingerprint);
    if (replay !== null) {
      return { ...replay, seatSessionId, tableId, currency, seatEscrowCents: await seatBalance(tx, lookup.seat.account_id) };
    }

    await guardSeatFunding(ctx, tx, user, currency, now);

    const seat = await findSeat(tx, seatSessionId, true);
    if (seat === null || seat.status !== 'open') {
      throw new InvalidStateError('seat session is closed', { seatSessionId });
    }
    const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', currency, now);
    const posted = await ctx.ledger.postTransfer(tx, {
      idempotencyKey: key,
      kind: 'top_up',
      currency,
      legs: [
        { accountId: cashId, amountCents: -amountCents },
        { accountId: seat.account_id, amountCents },
      ],
      fingerprint,
      causeType: 'seat_session',
      causeId: seatSessionId,
      actor: { type: 'user', id: userId },
      now,
    });
    await tx.query('UPDATE seat_escrow SET bought_in_cents = bought_in_cents + $2 WHERE seat_session_id = $1', [
      seatSessionId,
      amountCents,
    ]);
    return { ...posted, seatSessionId, tableId, currency, seatEscrowCents: await seatBalance(tx, seat.account_id) };
  });
}

function normaliseDeltas(deltas: readonly SeatDelta[]): { seatSessionId: Id; deltaCents: Cents }[] {
  if (!Array.isArray(deltas)) throw new ValidationError('deltas must be an array');
  const seen = new Set<Id>();
  let sum = 0;
  const out: { seatSessionId: Id; deltaCents: Cents }[] = [];
  for (const delta of deltas as readonly SeatDelta[]) {
    const seatSessionId = uuid(delta.seatSessionId, 'deltas[].seatSessionId');
    const deltaCents = signedCents(delta.deltaCents, 'deltas[].deltaCents');
    if (seen.has(seatSessionId)) throw new ValidationError('a seat session appears twice in deltas', { seatSessionId });
    seen.add(seatSessionId);
    sum += deltaCents;
    out.push({ seatSessionId, deltaCents });
  }
  if (sum !== 0) {
    throw new ValidationError(`hand deltas must sum to zero; they sum to ${sum} cents`, { sumCents: sum });
  }
  out.sort((a, b) => (a.seatSessionId < b.seatSessionId ? -1 : 1));
  return out;
}

export async function settleHand(ctx: Ctx, input: SettleHandInput): Promise<SettleHandResult> {
  const tableId = uuid(input.tableId, 'tableId');
  const handId = uuid(input.handId, 'handId');
  const deltas = normaliseDeltas(input.deltas);
  const key = `hand:${handId}`;
  // Zero deltas carry no money and are not part of the request's identity.
  const fingerprint = { tableId, handId, deltas: deltas.filter((d) => d.deltaCents !== 0) };
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const table = await tx.query<{ currency: Currency }>(
      'SELECT currency FROM table_escrow WHERE table_id = $1 FOR UPDATE',
      [tableId],
    );
    const tableRow = table.rows[0];
    if (tableRow === undefined) throw new NotFoundError('table has no escrow (nobody has bought in)', { tableId });
    const currency = tableRow.currency;

    const replay = await ctx.ledger.findReplay(tx, key, 'hand_settlement', currency, fingerprint);
    if (replay !== null) return { ...replay, handId, tableId };

    const seatIds = deltas.map((d) => d.seatSessionId);
    const seats = await tx.query<SeatRow>(
      `SELECT ${SEAT_COLUMNS} FROM seat_escrow WHERE seat_session_id = ANY($1::uuid[]) ORDER BY seat_session_id FOR UPDATE`,
      [seatIds],
    );
    const bySeat = new Map<Id, SeatRow>();
    for (const row of seats.rows) bySeat.set(row.seat_session_id, row);

    const legs: { accountId: Id; amountCents: Cents }[] = [];
    for (const delta of deltas) {
      const seat = bySeat.get(delta.seatSessionId);
      if (seat === undefined) {
        throw new InvalidStateError('a seat session in deltas has no escrow', { seatSessionId: delta.seatSessionId });
      }
      if (seat.table_id !== tableId) {
        throw new InvalidStateError('a seat session in deltas is at another table', { seatSessionId: delta.seatSessionId });
      }
      if (seat.status !== 'open') {
        throw new InvalidStateError('a seat session in deltas is already cashed out', { seatSessionId: delta.seatSessionId });
      }
      if (delta.deltaCents !== 0) legs.push({ accountId: seat.account_id, amountCents: delta.deltaCents });
    }

    // Only seat escrow accounts of this table appear in the legs: by construction
    // nothing can leave the table here, and the database re-checks at commit.
    const posted = await ctx.ledger.postTransfer(tx, {
      idempotencyKey: key,
      kind: 'hand_settlement',
      currency,
      legs,
      fingerprint,
      causeType: 'hand',
      causeId: handId,
      actor: SYSTEM_ACTOR,
      now,
      allowEmpty: true,
    });
    if (posted.replayed) return { ...posted, handId, tableId };

    await tx.query(
      `INSERT INTO hand_settlement (hand_id, table_id, transfer_id, deltas, settled_at) VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [handId, tableId, posted.transferId, JSON.stringify(deltas), iso(now)],
    );
    await tx.query(
      `UPDATE table_escrow
          SET last_settled_hand_id = $2, last_settled_at = $3, hands_settled = hands_settled + 1
        WHERE table_id = $1`,
      [tableId, handId, iso(now)],
    );
    return { ...posted, handId, tableId };
  });
}

export async function cashOut(ctx: Ctx, input: CashOutInput): Promise<CashOutResult> {
  const seatSessionId = uuid(input.seatSessionId, 'seatSessionId');
  const amountCents = nonNegativeCents(input.amountCents, 'amountCents');
  const key = `cash_out:${seatSessionId}`;
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const seat = await findSeat(tx, seatSessionId, true);
    if (seat === null) throw new NotFoundError('no buy-in exists for this seat session', { seatSessionId });
    const userId = seat.user_id;

    if (seat.status === 'closed') {
      const paid = seat.cashed_out_cents === null ? 0 : toInt(seat.cashed_out_cents);
      if (paid !== amountCents) {
        throw new DuplicateError('seat session was already cashed out for a different amount', {
          seatSessionId,
          cashedOutCents: paid,
        });
      }
      const prior = await tx.query<{ id: Id }>('SELECT id FROM ledger_transfer WHERE idempotency_key = $1', [key]);
      return { transferId: prior.rows[0]?.id ?? null, replayed: true, seatSessionId, userId, amountCents };
    }

    const currency = (await tableCurrency(tx, seat.table_id)) as Currency;
    const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', currency, now);
    const accounts = await ctx.ledger.lockAccounts(tx, [seat.account_id, cashId]);
    const escrowCents = toInt(accounts.get(seat.account_id)?.balance_cents);
    if (escrowCents !== amountCents) {
      // The table and the ledger disagree. Pay nothing; this needs a human.
      throw new EscrowMismatchError('reported final stack does not equal the seat escrow', {
        seatSessionId,
        escrowCents,
        reportedCents: amountCents,
      });
    }

    let transferId: Id | null = null;
    if (amountCents > 0) {
      const posted = await ctx.ledger.postTransfer(tx, {
        idempotencyKey: key,
        kind: 'cash_out',
        currency,
        legs: [
          { accountId: seat.account_id, amountCents: -amountCents },
          { accountId: cashId, amountCents },
        ],
        fingerprint: { seatSessionId, userId, amountCents },
        expectNew: true,
        causeType: 'seat_session',
        causeId: seatSessionId,
        actor: SYSTEM_ACTOR,
        now,
      });
      transferId = posted.transferId;
    }
    await tx.query(
      `UPDATE seat_escrow SET status = 'closed', cashed_out_cents = $2, closed_at = $3 WHERE seat_session_id = $1`,
      [seatSessionId, amountCents, iso(now)],
    );
    // A closed account refuses further entries: no later settlement can credit this seat.
    await ctx.ledger.setAccountStatus(tx, seat.account_id, 'closed');
    return { transferId, replayed: false, seatSessionId, userId, amountCents };
  });
}

export async function getTableEscrow(ctx: Ctx, tableIdInput: Id): Promise<TableEscrow | null> {
  const tableId = uuid(tableIdInput, 'tableId');
  const table = await ctx.db.query<{ currency: Currency; last_settled_hand_id: Id | null; hands_settled: number | bigint }>(
    'SELECT currency, last_settled_hand_id, hands_settled FROM table_escrow WHERE table_id = $1',
    [tableId],
  );
  const tableRow = table.rows[0];
  if (tableRow === undefined) return null;
  const seats = await ctx.db.query<SeatRow & { balance_cents: number | bigint }>(
    `SELECT s.seat_session_id, s.table_id, s.user_id, s.account_id, s.status, s.bought_in_cents, s.cashed_out_cents,
            a.balance_cents
       FROM seat_escrow s JOIN wallet_account a ON a.id = s.account_id
      WHERE s.table_id = $1
      ORDER BY s.opened_at, s.seat_session_id`,
    [tableId],
  );
  let totalCents = 0;
  const seatViews = seats.rows.map((row) => {
    const balanceCents = toInt(row.balance_cents);
    totalCents += balanceCents;
    return {
      seatSessionId: row.seat_session_id,
      userId: row.user_id,
      status: row.status,
      balanceCents,
      boughtInCents: toInt(row.bought_in_cents),
      cashedOutCents: row.cashed_out_cents === null ? null : toInt(row.cashed_out_cents),
    };
  });
  return {
    tableId,
    currency: tableRow.currency,
    totalCents,
    seats: seatViews,
    lastSettledHandId: tableRow.last_settled_hand_id,
    handsSettled: toInt(tableRow.hands_settled),
  };
}

export async function listOpenSeats(ctx: Ctx, userIdInput: Id): Promise<OpenSeat[]> {
  const userId = uuid(userIdInput, 'userId');
  const res = await ctx.db.query<{ seat_session_id: Id; table_id: Id; currency: Currency; balance_cents: number | bigint }>(
    `SELECT s.seat_session_id, s.table_id, t.currency, a.balance_cents
       FROM seat_escrow s
       JOIN table_escrow t ON t.table_id = s.table_id
       JOIN wallet_account a ON a.id = s.account_id
      WHERE s.user_id = $1 AND s.status = 'open'
      ORDER BY s.opened_at`,
    [userId],
  );
  return res.rows.map((row) => ({
    seatSessionId: row.seat_session_id,
    tableId: row.table_id,
    currency: row.currency,
    balanceCents: toInt(row.balance_cents),
  }));
}

// ---------------------------------------------------------------------------
// Play-money faucet
// ---------------------------------------------------------------------------

const DAY_MS = 86_400_000;

export async function grantPlayMoney(ctx: Ctx, input: GrantPlayMoneyInput): Promise<GrantPlayMoneyResult> {
  const userId = uuid(input.userId, 'userId');
  const amountCents = positiveCents(input.amountCents ?? ctx.config.playMoney.grantCents, 'amountCents');
  const key = idempotencyKey(input.idempotencyKey);
  const fingerprint = { userId, amountCents };
  const cap = ctx.config.playMoney.dailyCapCents;
  const now = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    const user = await lockUser(tx, userId, now);
    const cashId = await ctx.ledger.ensureUserAccount(tx, userId, 'player_cash', 'PLAY', now);

    const grantedInWindow = async (): Promise<Cents> => {
      const res = await tx.query<{ total: string | number | null }>(
        `SELECT COALESCE(SUM(e.amount_cents), 0) AS total
           FROM ledger_entry e JOIN ledger_transfer t ON t.id = e.transfer_id
          WHERE e.account_id = $1 AND t.kind = 'play_grant' AND t.created_at > $2`,
        [cashId, iso(new Date(now.getTime() - DAY_MS))],
      );
      return toInt(res.rows[0]?.total ?? 0);
    };

    const replay = await ctx.ledger.findReplay(tx, key, 'play_grant', 'PLAY', fingerprint);
    if (replay !== null) {
      const balance = await ctx.ledger.lockedBalance(tx, cashId);
      return {
        ...replay,
        amountCents,
        balanceCents: balance.balanceCents,
        remainingTodayCents: Math.max(0, cap - (await grantedInWindow())),
      };
    }

    assertNotSuspended(user);
    if (ctx.config.responsiblePlay.exclusionBlocksPlayMoney) {
      const restrictions = await activeRestrictions(tx, userId, now);
      if (restrictions.length > 0) throw excludedError(restrictions, now);
    }

    const already = await grantedInWindow();
    if (already + amountCents > cap) {
      throw new LimitExceededError('play-money daily cap reached', {
        limit: 'play_money_daily',
        limitCents: cap,
        usedCents: already,
        remainingCents: Math.max(0, cap - already),
      });
    }

    const faucetId = await ctx.ledger.systemAccountId(tx, 'play_money_faucet', 'PLAY');
    const posted = await ctx.ledger.postTransfer(tx, {
      idempotencyKey: key,
      kind: 'play_grant',
      currency: 'PLAY',
      legs: [
        { accountId: faucetId, amountCents: -amountCents },
        { accountId: cashId, amountCents },
      ],
      fingerprint,
      causeType: 'play_grant',
      causeId: userId,
      actor: { type: 'user', id: userId },
      now,
    });
    const balance = await ctx.ledger.lockedBalance(tx, cashId);
    return {
      ...posted,
      amountCents,
      balanceCents: balance.balanceCents,
      remainingTodayCents: Math.max(0, cap - already - amountCents),
    };
  });
}
