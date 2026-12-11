import { nonNegativeCents, uuid, type Ctx } from './internal';
import { toInt } from './ledger';
import type { AccountKind, Cents, Currency, Discrepancy, Id, ReconcileInput, ReconcileReport } from './types';

/**
 * Reconciliation: prove the books balance and that table escrow equals the
 * stacks the table server holds. Read-only; runs on one consistent snapshot.
 */

interface TableSeatRow {
  table_id: Id;
  table_currency: Currency;
  seat_session_id: Id | null;
  status: 'open' | 'closed' | null;
  balance_cents: number | bigint | null;
}

export async function reconcile(ctx: Ctx, input: ReconcileInput = {}): Promise<ReconcileReport> {
  const reported = (input.tables ?? []).map((t) => {
    const tableId = uuid(t.tableId, 'tables[].tableId');
    const seats =
      t.seats === undefined
        ? null
        : t.seats.map((s) => ({
            seatSessionId: uuid(s.seatSessionId, 'tables[].seats[].seatSessionId'),
            stackCents: nonNegativeCents(s.stackCents, 'tables[].seats[].stackCents'),
          }));
    const totalCents = t.totalCents === undefined ? null : nonNegativeCents(t.totalCents, 'tables[].totalCents');
    return { tableId, seats, totalCents };
  });
  const checkedAt = ctx.clock.now();

  return ctx.db.tx(async (tx) => {
    await tx.exec('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const discrepancies: Discrepancy[] = [];

    // 1. Every currency's account balances sum to zero.
    const sumByCurrency: Record<Currency, Cents> = { USD: 0, PLAY: 0 };
    const sums = await tx.query<{ currency: Currency; total: string | number }>(
      'SELECT currency, COALESCE(SUM(balance_cents), 0) AS total FROM wallet_account GROUP BY currency',
    );
    for (const row of sums.rows) sumByCurrency[row.currency] = toInt(row.total);
    for (const currency of ['USD', 'PLAY'] as const) {
      if (sumByCurrency[currency] !== 0) {
        discrepancies.push({ type: 'accounts_not_zero_sum', currency, sumCents: sumByCurrency[currency] });
      }
    }

    // 2. All entries sum to zero per currency, and every transfer balances on its own.
    const entrySums = await tx.query<{ currency: Currency; total: string | number }>(
      `SELECT t.currency, COALESCE(SUM(e.amount_cents), 0) AS total
         FROM ledger_entry e JOIN ledger_transfer t ON t.id = e.transfer_id GROUP BY t.currency`,
    );
    for (const row of entrySums.rows) {
      const total = toInt(row.total);
      if (total !== 0) discrepancies.push({ type: 'entries_not_zero_sum', currency: row.currency, sumCents: total });
    }
    const unbalanced = await tx.query<{ transfer_id: Id; total: string | number }>(
      `SELECT transfer_id, SUM(amount_cents) AS total FROM ledger_entry
        GROUP BY transfer_id HAVING SUM(amount_cents) <> 0 ORDER BY transfer_id LIMIT 100`,
    );
    for (const row of unbalanced.rows) {
      discrepancies.push({ type: 'unbalanced_transfer', transferId: row.transfer_id, sumCents: toInt(row.total) });
    }

    // 3. Every stored balance equals the sum of its entries (the full recompute).
    const drift = await tx.query<{ id: Id; kind: AccountKind; balance_cents: number | bigint; entries_sum: string | number }>(
      `SELECT a.id, a.kind, a.balance_cents, COALESCE(SUM(e.amount_cents), 0) AS entries_sum
         FROM wallet_account a LEFT JOIN ledger_entry e ON e.account_id = a.id
        GROUP BY a.id, a.kind, a.balance_cents
       HAVING a.balance_cents <> COALESCE(SUM(e.amount_cents), 0)
        ORDER BY a.id LIMIT 100`,
    );
    for (const row of drift.rows) {
      discrepancies.push({
        type: 'account_balance_mismatch',
        accountId: row.id,
        kind: row.kind,
        balanceCents: toInt(row.balance_cents),
        entriesSumCents: toInt(row.entries_sum),
      });
    }

    // 4. No player-facing account is below zero.
    const negative = await tx.query<{ id: Id; kind: AccountKind; balance_cents: number | bigint }>(
      `SELECT id, kind, balance_cents FROM wallet_account
        WHERE balance_cents < 0 AND NOT allow_negative ORDER BY id LIMIT 100`,
    );
    for (const row of negative.rows) {
      discrepancies.push({ type: 'negative_player_balance', accountId: row.id, kind: row.kind, balanceCents: toInt(row.balance_cents) });
    }

    // 5. Table escrow against the stacks the caller reports.
    const seatRows = await tx.query<TableSeatRow>(
      `SELECT t.table_id, t.currency AS table_currency, s.seat_session_id, s.status, a.balance_cents
         FROM table_escrow t
         LEFT JOIN seat_escrow s ON s.table_id = t.table_id
         LEFT JOIN wallet_account a ON a.id = s.account_id
        ORDER BY t.table_id, s.seat_session_id`,
    );
    interface TableState {
      currency: Currency;
      escrowCents: Cents;
      seats: Map<Id, { balanceCents: Cents; open: boolean }>;
    }
    const escrow = new Map<Id, TableState>();
    for (const row of seatRows.rows) {
      let state = escrow.get(row.table_id);
      if (state === undefined) {
        state = { currency: row.table_currency, escrowCents: 0, seats: new Map() };
        escrow.set(row.table_id, state);
      }
      if (row.seat_session_id === null) continue;
      const balanceCents = toInt(row.balance_cents ?? 0);
      state.escrowCents += balanceCents;
      state.seats.set(row.seat_session_id, { balanceCents, open: row.status === 'open' });
      if (row.status !== 'open' && balanceCents !== 0) {
        discrepancies.push({
          type: 'closed_seat_with_funds',
          tableId: row.table_id,
          seatSessionId: row.seat_session_id,
          escrowCents: balanceCents,
        });
      }
    }

    const tables: ReconcileReport['tables'] = [];
    const reportedIds = new Set<Id>();
    for (const table of reported) {
      reportedIds.add(table.tableId);
      const state = escrow.get(table.tableId);
      const seatsTotal = table.seats === null ? null : table.seats.reduce((sum, s) => sum + s.stackCents, 0);
      const reportedCents = table.totalCents ?? seatsTotal ?? 0;
      if (state === undefined) {
        if (reportedCents !== 0) discrepancies.push({ type: 'unknown_table', tableId: table.tableId, reportedCents });
        tables.push({ tableId: table.tableId, currency: null, escrowCents: 0, reportedCents, matches: reportedCents === 0 });
        continue;
      }
      let matches = true;
      if (table.totalCents !== null && table.totalCents !== state.escrowCents) {
        matches = false;
        discrepancies.push({
          type: 'table_escrow_mismatch',
          tableId: table.tableId,
          escrowCents: state.escrowCents,
          reportedCents: table.totalCents,
        });
      }
      if (table.seats !== null) {
        if (seatsTotal !== state.escrowCents && table.totalCents === null) {
          matches = false;
          discrepancies.push({
            type: 'table_escrow_mismatch',
            tableId: table.tableId,
            escrowCents: state.escrowCents,
            reportedCents: seatsTotal ?? 0,
          });
        }
        const seenSeats = new Set<Id>();
        for (const seat of table.seats) {
          seenSeats.add(seat.seatSessionId);
          const held = state.seats.get(seat.seatSessionId);
          if (held === undefined) {
            matches = false;
            discrepancies.push({
              type: 'seat_not_in_escrow',
              tableId: table.tableId,
              seatSessionId: seat.seatSessionId,
              reportedCents: seat.stackCents,
            });
          } else if (held.balanceCents !== seat.stackCents) {
            matches = false;
            discrepancies.push({
              type: 'seat_stack_mismatch',
              tableId: table.tableId,
              seatSessionId: seat.seatSessionId,
              escrowCents: held.balanceCents,
              reportedCents: seat.stackCents,
            });
          }
        }
        for (const [seatSessionId, held] of state.seats) {
          if (!seenSeats.has(seatSessionId) && held.balanceCents !== 0) {
            matches = false;
            discrepancies.push({ type: 'seat_not_reported', tableId: table.tableId, seatSessionId, escrowCents: held.balanceCents });
          }
        }
      }
      tables.push({ tableId: table.tableId, currency: state.currency, escrowCents: state.escrowCents, reportedCents, matches });
    }

    for (const [tableId, state] of escrow) {
      if (reportedIds.has(tableId) || state.escrowCents === 0) continue;
      if (input.complete === true) {
        discrepancies.push({ type: 'unreported_table_with_funds', tableId, escrowCents: state.escrowCents });
      }
      tables.push({
        tableId,
        currency: state.currency,
        escrowCents: state.escrowCents,
        reportedCents: null,
        matches: input.complete === true ? false : null,
      });
    }

    const ledgerTypes = new Set<Discrepancy['type']>([
      'accounts_not_zero_sum',
      'entries_not_zero_sum',
      'unbalanced_transfer',
      'account_balance_mismatch',
      'negative_player_balance',
    ]);
    return {
      ok: discrepancies.length === 0,
      checkedAt,
      ledgerBalanced: !discrepancies.some((d) => ledgerTypes.has(d.type)),
      sumByCurrency,
      tables,
      tablesMatch: tables.every((t) => t.matches !== false),
      discrepancies,
    };
  });
}
