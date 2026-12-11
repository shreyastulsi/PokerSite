import { createHash, randomUUID } from 'node:crypto';
import type { Queryable } from '../db/types';
import { DuplicateError, InsufficientFundsError, InvalidStateError, ValidationError, WalletFrozenError } from './errors';
import type { AccountKind, Actor, Cents, Currency, Id, SystemAccountKind, TransferKind } from './types';

/**
 * The ledger core: accounts and the one function that moves money.
 *
 * Every function takes a `Queryable` and must be called inside a database
 * transaction (`db.tx`). `postTransfer` relies on the surrounding transaction
 * rolling back when it throws.
 */

/** A signed movement on one account: positive adds to the balance. */
export interface Leg {
  accountId: Id;
  amountCents: Cents;
}

export interface PostTransferInput {
  idempotencyKey: string;
  kind: TransferKind;
  currency: Currency;
  /** Must sum to zero. Legs on the same account are merged; zero legs are dropped. */
  legs: readonly Leg[];
  /**
   * The meaning of the request (ids and amounts). Hashed and stored; a later
   * call with the same key and a different fingerprint is refused.
   */
  fingerprint: Readonly<Record<string, unknown>>;
  causeType: string;
  causeId: string;
  actor: Actor;
  memo?: string;
  now: Date;
  /** Allow debiting a frozen player cash account (operator and processor-driven movements only). */
  allowFrozenDebit?: boolean;
  /** Allow a transfer with no entries (a hand in which no chips changed owner). */
  allowEmpty?: boolean;
  /**
   * For postings made by a state machine, where the row lock and status check
   * already guarantee the step runs once: finding the key already posted means
   * the books and the state disagree, so throw instead of treating it as a retry.
   */
  expectNew?: boolean;
}

export interface PostedTransfer {
  transferId: Id;
  /** True when the key had already been posted: nothing new was written. */
  replayed: boolean;
}

export interface AccountRow {
  id: Id;
  owner_type: 'user' | 'seat_session' | 'processor' | 'system';
  owner_ref: string;
  user_id: Id | null;
  kind: AccountKind;
  currency: Currency;
  balance_cents: number | bigint;
  allow_negative: boolean;
  status: 'open' | 'frozen' | 'closed';
}

const ACCOUNT_COLUMNS = 'id, owner_type, owner_ref, user_id, kind, currency, balance_cents, allow_negative, status';

/** Amounts above this are refused outright ($10 billion): keeps every sum a safe integer. */
export const MAX_AMOUNT_CENTS = 1_000_000_000_000;

/** Convert a bigint / numeric column value to a safe JS integer, or throw. */
export function toInt(value: unknown): number {
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value)) return value;
  } else if (typeof value === 'bigint') {
    const n = Number(value);
    if (Number.isSafeInteger(n)) return n;
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    const n = Number(value);
    if (Number.isSafeInteger(n)) return n;
  }
  throw new Error(`ledger: value is not a safe integer: ${String(value)}`);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function requestHash(kind: TransferKind, currency: Currency, fingerprint: Readonly<Record<string, unknown>>): string {
  return createHash('sha256').update(stableStringify({ kind, currency, fingerprint })).digest('hex');
}

function isoOf(date: Date): string {
  return date.toISOString();
}

interface TransferKeyRow {
  id: Id;
  request_hash: string;
  kind: TransferKind;
}

export class Ledger {
  /** System accounts are seeded by migration 001 and never change, so their ids can be cached. */
  private readonly systemAccountIds = new Map<string, Id>();

  async systemAccountId(q: Queryable, kind: SystemAccountKind, currency: Currency): Promise<Id> {
    const cacheKey = `${kind}:${currency}`;
    const cached = this.systemAccountIds.get(cacheKey);
    if (cached !== undefined) return cached;
    const res = await q.query<{ id: Id }>(
      `SELECT id FROM wallet_account WHERE owner_type = 'system' AND owner_ref = 'system' AND kind = $1 AND currency = $2`,
      [kind, currency],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error(`ledger: system account ${kind}/${currency} is missing; run migrations`);
    this.systemAccountIds.set(cacheKey, row.id);
    return row.id;
  }

  private async ensureAccount(
    q: Queryable,
    spec: {
      ownerType: AccountRow['owner_type'];
      ownerRef: string;
      userId: Id | null;
      kind: AccountKind;
      currency: Currency;
      allowNegative: boolean;
    },
    now: Date,
  ): Promise<Id> {
    await q.query(
      `INSERT INTO wallet_account (id, owner_type, owner_ref, user_id, kind, currency, allow_negative, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT ON CONSTRAINT wallet_account_owner_kind_currency_key DO NOTHING`,
      [randomUUID(), spec.ownerType, spec.ownerRef, spec.userId, spec.kind, spec.currency, spec.allowNegative, isoOf(now)],
    );
    const res = await q.query<{ id: Id }>(
      `SELECT id FROM wallet_account WHERE owner_type = $1 AND owner_ref = $2 AND kind = $3 AND currency = $4`,
      [spec.ownerType, spec.ownerRef, spec.kind, spec.currency],
    );
    const row = res.rows[0];
    if (row === undefined) throw new Error('ledger: account could not be created');
    return row.id;
  }

  /** The user's account of this kind, created on first use. */
  ensureUserAccount(
    q: Queryable,
    userId: Id,
    kind: 'player_cash' | 'player_held' | 'pending_withdrawals' | 'chargebacks_receivable',
    currency: Currency,
    now: Date,
  ): Promise<Id> {
    return this.ensureAccount(
      q,
      { ownerType: 'user', ownerRef: userId, userId, kind, currency, allowNegative: kind === 'chargebacks_receivable' },
      now,
    );
  }

  /** The USD clearing account of a processor, created on first use. */
  ensureProcessorClearing(q: Queryable, processor: string, now: Date): Promise<Id> {
    return this.ensureAccount(
      q,
      { ownerType: 'processor', ownerRef: processor, userId: null, kind: 'processor_clearing', currency: 'USD', allowNegative: true },
      now,
    );
  }

  /** The escrow account of one seat session. */
  ensureSeatEscrowAccount(q: Queryable, seatSessionId: Id, userId: Id, currency: Currency, now: Date): Promise<Id> {
    return this.ensureAccount(
      q,
      { ownerType: 'seat_session', ownerRef: seatSessionId, userId, kind: 'table_escrow', currency, allowNegative: false },
      now,
    );
  }

  /** Read (no lock, no create) a user's account. */
  async findUserAccount(q: Queryable, userId: Id, kind: AccountKind, currency: Currency): Promise<AccountRow | null> {
    const res = await q.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS} FROM wallet_account
        WHERE owner_type = 'user' AND owner_ref = $1 AND kind = $2 AND currency = $3`,
      [userId, kind, currency],
    );
    return res.rows[0] ?? null;
  }

  /** Lock accounts in id order (the global lock order for accounts) and return them. */
  async lockAccounts(q: Queryable, accountIds: readonly Id[]): Promise<Map<Id, AccountRow>> {
    const unique = [...new Set(accountIds)];
    const res = await q.query<AccountRow>(
      `SELECT ${ACCOUNT_COLUMNS} FROM wallet_account WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
      [unique],
    );
    const map = new Map<Id, AccountRow>();
    for (const row of res.rows) map.set(row.id, row);
    for (const id of unique) {
      if (!map.has(id)) throw new Error(`ledger: account ${id} does not exist`);
    }
    return map;
  }

  /** Lock one account and return its balance. */
  async lockedBalance(q: Queryable, accountId: Id): Promise<{ balanceCents: Cents; status: AccountRow['status'] }> {
    const row = (await this.lockAccounts(q, [accountId])).get(accountId) as AccountRow;
    return { balanceCents: toInt(row.balance_cents), status: row.status };
  }

  async setAccountStatus(q: Queryable, accountId: Id, status: AccountRow['status']): Promise<void> {
    await q.query('UPDATE wallet_account SET status = $2 WHERE id = $1', [accountId, status]);
  }

  /**
   * If `idempotencyKey` was already posted: return its transfer when the
   * request is the same one, throw `DuplicateError` when it is a different
   * one. Returns null when the key is new.
   *
   * Call this first in every operation, before any guard: a retry of a
   * request that already succeeded must succeed again even if the guards
   * would now refuse it.
   */
  async findReplay(
    q: Queryable,
    idempotencyKey: string,
    kind: TransferKind,
    currency: Currency,
    fingerprint: Readonly<Record<string, unknown>>,
  ): Promise<PostedTransfer | null> {
    const res = await q.query<TransferKeyRow>(
      'SELECT id, request_hash, kind FROM ledger_transfer WHERE idempotency_key = $1',
      [idempotencyKey],
    );
    const row = res.rows[0];
    if (row === undefined) return null;
    if (row.request_hash !== requestHash(kind, currency, fingerprint)) {
      throw new DuplicateError('idempotency key was already used for a different request', {
        idempotencyKey,
        existingKind: row.kind,
      });
    }
    return { transferId: row.id, replayed: true };
  }

  /**
   * Post one balanced transfer: the single way money moves.
   *
   * - Idempotent on `idempotencyKey` (see `findReplay`); a concurrent
   *   duplicate waits on the unique index and then resolves as a replay.
   * - Locks every touched account in id order, then checks that no
   *   player-facing account would go below zero (`InsufficientFundsError`)
   *   and that no frozen cash account is debited (`WalletFrozenError`).
   * - Inserts the entries; a database trigger applies them to the balances.
   */
  async postTransfer(q: Queryable, input: PostTransferInput): Promise<PostedTransfer> {
    const merged = new Map<Id, number>();
    let total = 0;
    for (const leg of input.legs) {
      if (!Number.isSafeInteger(leg.amountCents) || Math.abs(leg.amountCents) > MAX_AMOUNT_CENTS) {
        throw new ValidationError('amounts must be integer cents within range');
      }
      total += leg.amountCents;
      merged.set(leg.accountId, (merged.get(leg.accountId) ?? 0) + leg.amountCents);
    }
    if (total !== 0) {
      throw new ValidationError(`transfer does not balance: legs sum to ${total} cents`, { sumCents: total });
    }
    const legs = [...merged.entries()]
      .filter(([, amount]) => amount !== 0)
      .map(([accountId, amountCents]) => ({ accountId, amountCents }))
      .sort((a, b) => (a.accountId < b.accountId ? -1 : a.accountId > b.accountId ? 1 : 0));
    if (legs.length === 0 && input.allowEmpty !== true) {
      throw new ValidationError('transfer moves nothing');
    }

    const hash = requestHash(input.kind, input.currency, input.fingerprint);
    const transferId = randomUUID();
    const inserted = await q.query<{ id: Id }>(
      `INSERT INTO ledger_transfer
         (id, idempotency_key, kind, currency, request_hash, cause_type, cause_id, actor_type, actor_id, memo, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT ON CONSTRAINT ledger_transfer_idempotency_key_key DO NOTHING
       RETURNING id`,
      [
        transferId,
        input.idempotencyKey,
        input.kind,
        input.currency,
        hash,
        input.causeType,
        input.causeId,
        input.actor.type,
        input.actor.id ?? null,
        input.memo ?? null,
        isoOf(input.now),
      ],
    );
    if (inserted.rows.length === 0) {
      if (input.expectNew === true) {
        throw new InvalidStateError('this transfer was already posted', { idempotencyKey: input.idempotencyKey });
      }
      const replay = await this.findReplay(q, input.idempotencyKey, input.kind, input.currency, input.fingerprint);
      if (replay === null) throw new Error('ledger: idempotency conflict without a stored transfer');
      return replay;
    }
    if (legs.length === 0) return { transferId, replayed: false };

    const accounts = await this.lockAccounts(q, legs.map((l) => l.accountId));
    for (const leg of legs) {
      const account = accounts.get(leg.accountId) as AccountRow;
      if (account.currency !== input.currency) {
        throw new InvalidStateError('account currency does not match the transfer', { kind: account.kind });
      }
      if (account.status === 'closed') {
        throw new InvalidStateError('account is closed', { kind: account.kind });
      }
      if (leg.amountCents < 0) {
        if (account.status === 'frozen' && account.kind === 'player_cash' && input.allowFrozenDebit !== true) {
          throw new WalletFrozenError();
        }
        const balance = toInt(account.balance_cents);
        if (!account.allow_negative && balance + leg.amountCents < 0) {
          throw new InsufficientFundsError('insufficient funds', {
            accountKind: account.kind,
            availableCents: balance,
            requiredCents: -leg.amountCents,
          });
        }
      }
    }

    const values: string[] = [];
    const params: (string | number)[] = [transferId, isoOf(input.now)];
    for (const leg of legs) {
      params.push(leg.accountId, leg.amountCents);
      values.push(`($1, $${params.length - 1}, $${params.length}, $2)`);
    }
    await q.query(
      `INSERT INTO ledger_entry (transfer_id, account_id, amount_cents, created_at) VALUES ${values.join(', ')}`,
      params,
    );
    return { transferId, replayed: false };
  }
}
