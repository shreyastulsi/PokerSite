# Wallet

The money ledger for the poker server: a double-entry ledger in integer cents, table escrow, the cashier (deposits and withdrawals through payment adapters), responsible-play controls, admin operations with an audit log, and reconciliation.

This code moves money. Anything that changes it needs tests and the other founder's review before merge.

Nothing in this module is legal advice, and nothing here decides whether a feature may be offered. Limits, exclusion periods, review rules and fees are configuration; what they must be is a question for the gaming attorney.

Contents:

1. [Quick start](#1-quick-start)
2. [Conventions](#2-conventions)
3. [Guarantees](#3-guarantees)
4. [Account model](#4-account-model)
5. [How the table server calls the wallet](#5-how-the-table-server-calls-the-wallet)
6. [API reference](#6-api-reference)
7. [Deposits](#7-deposits)
8. [Withdrawals](#8-withdrawals)
9. [Payment adapters and fail-over](#9-payment-adapters-and-fail-over)
10. [Responsible play](#10-responsible-play)
11. [Admin operations and the audit log](#11-admin-operations-and-the-audit-log)
12. [The real-money switch](#12-the-real-money-switch)
13. [Reconciliation](#13-reconciliation)
14. [Errors](#14-errors)
15. [Configuration](#15-configuration)
16. [SQL schema](#16-sql-schema)
17. [Idempotency keys](#17-idempotency-keys)
18. [Rules for changing this module](#18-rules-for-changing-this-module)
19. [Choices made where the planning docs left it open](#19-choices-made-where-the-planning-docs-left-it-open)
20. [Not built](#20-not-built)
21. [Tests](#21-tests)

## 1. Quick start

```ts
import { openDb, runMigrations } from '../db';
import { createWalletService, systemClock } from '../wallet';

const db = await openDb();          // PGlite, or pg when DATABASE_URL is set
await runMigrations(db);            // applies apps/server/migrations/*.sql once each

// Default configuration: real money OFF, play money only, all fees zero.
const wallet = createWalletService({ db, clock: systemClock });

await wallet.grantPlayMoney({ userId, idempotencyKey: `grant:${userId}:${day}` });
await wallet.buyIn({ userId, tableId, seatSessionId, amountCents: 20_000, currency: 'PLAY' });
```

The factory:

```ts
function createWalletService(deps: WalletDeps): WalletService;

interface WalletDeps {
  db: Db;                                // opened and migrated
  config?: DeepPartial<WalletConfig>;    // merged onto DEFAULT_WALLET_CONFIG, then validated
  adapters?: readonly PaymentAdapter[];  // fail-over order; may be empty while real money is off
  clock?: Clock;                         // default systemClock; tests pass a ManualClock
  gate?: EligibilityGate;                // identity / age / location checks; required when real money is on
}
```

`createWalletService` throws `ValidationError` when the configuration is unsafe: an unknown or out-of-range config value; two adapters with the same name; or `realMoneyEnabled` with no `gate`, with no adapter, or with an adapter whose `mode` is `'mock'` (unless `allowMockAdapters` is also set, which only tests should do).

Import only from `src/wallet` (the `index.ts`). Everything else in the folder is internal, with one exception: `src/wallet-port.ts` imports `writeAudit` from `internal.ts`, so keep that function's signature stable.

## 2. Conventions

- **Money** is `Cents`: a JavaScript integer number of minor units. Never fractional, never a float of dollars. Every amount is validated as a safe integer no larger than 1,000,000,000,000 cents.
- **Currencies**: `'USD'` (real money) and `'PLAY'` (play money). Both live on the same ledger and go through the same code. They can never mix: an account has one currency, a transfer has one currency, a table has one currency, and a database trigger refuses an entry whose account currency differs from its transfer's.
- **Ids** are uuid strings (validated, lower-cased). Users are referenced by an opaque `userId` uuid; this module has no users table and no foreign key to one. The wallet creates its own per-user row (`wallet_user`) the first time a user does anything.
- **Time** comes only from the injected `Clock`. No wallet code calls `Date.now()`. All timestamps are stored as `timestamptz` and both database backends run in UTC.
- **Actors**: `{ type: 'user', id }`, `{ type: 'admin', id }` or `{ type: 'system' }`. Admin operations require an admin actor with an id and a non-empty reason.
- **Idempotency**: a retry of the same request returns the original result (`replayed: true` where the result has that field) and is never an error. The same key with different contents throws `DuplicateError`.
- **Payment details**: the wallet stores only the opaque processor token (`methodRef`) on the deposit or withdrawal row. The token is never returned, never written to the ledger, the audit log or status history, and the wallet contains no logging at all.

## 3. Guarantees

Each of these is enforced in the database as well as in code, and each has tests.

| Guarantee | How |
|---|---|
| Every movement is one zero-sum ledger transfer, written atomically | One database transaction per operation. A deferred constraint trigger (`ledger_transfer_check`) re-sums the transfer's entries at COMMIT and refuses anything but zero. |
| A balance changes only through a ledger entry | `wallet_account.balance_cents` is maintained by the `ledger_entry_apply` trigger. A direct `UPDATE` of a balance is rejected by `wallet_account_guard`. |
| The ledger is append-only | Triggers reject `UPDATE`, `DELETE` and `TRUNCATE` on `ledger_entry`, `ledger_transfer` and `audit_log`, and `UPDATE` / `DELETE` on `hand_settlement` and `payment_status_event`. Corrections are new entries. |
| No player-facing balance goes below zero | The application locks the accounts (`SELECT ... FOR UPDATE`, in id order) and checks before posting; the database has `CHECK (balance_cents >= 0 OR allow_negative)`, and player account kinds can never be `allow_negative`. |
| A request applied twice takes effect once | `ledger_transfer.idempotency_key` is unique; a request hash detects a key reused for something else. |
| Zero rake | A transfer that touches a `table_escrow` account may touch only `table_escrow` and `player_cash` accounts. The same commit-time trigger enforces it, so no code path can move table money to fee revenue or any operator account. |
| Real money and play money never mix | Currency check in the entry trigger; one currency per table. |

On real Postgres, concurrent requests for the same user are serialised by a row lock on `wallet_user`. See [section 18](#18-rules-for-changing-this-module) for the lock order.

## 4. Account model

Entries are **signed**: an entry's `amount_cents` is added to its account's balance (positive = balance goes up), and the entries of one transfer sum to zero. There is no separate debit/credit column. Consequently all account balances of one currency always sum to zero.

| Kind | Owner | One per | May be negative | Meaning |
|---|---|---|---|---|
| `player_cash` | user | user and currency | no | The spendable wallet balance. |
| `player_held` | user | user and currency | no | Money under an operator hold. |
| `pending_withdrawals` | user | user (USD) | no | Reserved for withdrawals that are requested, in review or sent. |
| `chargebacks_receivable` | user | user (USD) | yes | Negative = the player owes this after a chargeback or bank return. |
| `table_escrow` | seat session | seat session | no | The chips of one seat. A table's escrow is the sum of its seats. |
| `processor_clearing` | processor (adapter `name`) | processor (USD) | yes | Money in transit with a processor. Negative = the processor owes us (deposits not yet paid out to us). |
| `fee_revenue` | system | currency | yes | Cashier fee income. Never fed from a table. |
| `promo_funding` | system | currency | yes | Source of promotional credits. |
| `play_money_faucet` | system | currency | yes | Source of play-money grants. |
| `adjustments` | system | currency | yes | Counter-account for approved manual corrections. |
| `suspense` | system | currency | yes | Unexplained differences awaiting investigation. |

User accounts are created lazily. The ten system accounts (five kinds, two currencies) are seeded by migration 001. A `player_cash` account can be `frozen` (money cannot leave; credits still arrive). A seat's escrow account is `closed` at cash-out and then refuses any further entry.

What each transfer kind moves (amounts positive; `A -> B` means A goes down and B goes up):

| Kind | Movement |
|---|---|
| `play_grant` | `play_money_faucet -> player_cash` (PLAY) |
| `deposit` | `processor_clearing -> player_cash` for amount + fee |
| `deposit_fee` | `player_cash -> fee_revenue` for the fee (only when the fee is above zero) |
| `deposit_return` | `player_cash -> processor_clearing` for what the wallet still holds, `chargebacks_receivable -> processor_clearing` for the shortfall, `fee_revenue -> processor_clearing` for the fee |
| `refund` | `player_cash -> processor_clearing` for the amount, `fee_revenue -> processor_clearing` for the fee |
| `refund_reversal` | the exact opposite of `refund` |
| `chargeback` | `chargebacks_receivable -> processor_clearing` for amount + fee |
| `chargeback_reversal` | the exact opposite of `chargeback` |
| `chargeback_loss` | `player_held -> chargebacks_receivable` (the hold), `player_cash -> chargebacks_receivable` (any remaining cash up to the amount), `fee_revenue -> chargebacks_receivable` (the fee) |
| `withdrawal_request` | `player_cash -> pending_withdrawals` for the amount |
| `withdrawal_paid` | `pending_withdrawals -> processor_clearing` for amount minus fee |
| `withdrawal_fee` | `pending_withdrawals -> fee_revenue` for the fee (only when above zero) |
| `withdrawal_return` | `pending_withdrawals -> player_cash` for the amount. For a payout that bounces after it was paid: `processor_clearing -> player_cash` and `fee_revenue -> player_cash`, restoring the whole amount |
| `buy_in`, `top_up` | `player_cash -> table_escrow` (the seat's account) |
| `hand_settlement` | between the `table_escrow` accounts of one table only |
| `cash_out` | `table_escrow -> player_cash` for the seat's whole balance |
| `hold` / `hold_release` | `player_cash -> player_held` and back |
| `adjustment` | between `player_cash` and `adjustments` or `suspense`, either direction |
| `promo_credit` | `promo_funding -> player_cash` |

## 5. How the table server calls the wallet

The table server owns the hands; the wallet owns the money. The table never keeps a balance the wallet does not also hold in escrow.

**Ids the table server must generate**

- `tableId`: one uuid per table. The wallet learns of a table at its first buy-in and fixes its currency then.
- `seatSessionId`: a **new uuid each time a player sits down**. It identifies the seat's escrow account. Never reuse one, even for the same player at the same seat.
- `handId`: a **new uuid per hand**, generated once and stored with the hand before settlement is first attempted, so a retry after a crash sends the same id.

**The sequence**

1. **Sit down: `buyIn`** before giving the player any chips.

   ```ts
   const r = await wallet.buyIn({ userId, tableId, seatSessionId, amountCents, currency });
   // r.seatEscrowCents is the stack to give the player.
   ```

   Idempotent on the seat session (key `buy_in:<seatSessionId>`): retrying with the same arguments returns the original transfer with `replayed: true`. If it throws, give no chips. Table minimum and maximum buy-in are the table's rules and are not checked here.

2. **Add chips: `topUp`**, between hands only.

   ```ts
   await wallet.topUp({ userId, seatSessionId, amountCents, idempotencyKey: `top_up:${seatSessionId}:${n}` });
   ```

   The key is required; use a per-seat sequence number so a retry is recognised and a second genuine top-up is not.

3. **After every hand: `settleHand`**, before dealing the next one.

   ```ts
   await wallet.settleHand({ tableId, handId, deltas: [{ seatSessionId, deltaCents }, ...] });
   ```

   `deltaCents` is each seat's net result for the whole hand: final stack minus stack at the start of the hand (blinds, antes, calls and winnings all netted). The deltas **must sum to exactly zero**: with no rake, what the winners gain is what the others lost. Split-pot odd chips must already be assigned so the sum is zero. Seats with no change may be left out or sent as 0. Send it for every hand, including one where nothing changed, so `handsSettled` and `lastSettledHandId` stay true.

   Idempotent on `handId` (key `hand:<handId>`): the same hand with the same non-zero deltas returns `replayed: true` and moves nothing; the same hand with different deltas throws `DuplicateError`.

   If it fails with a network or database error, retry with the same `handId` until it succeeds or is refused, and do not deal the next hand at that table meanwhile. If it is refused (`ValidationError`, `InvalidStateError`, `InsufficientFundsError`), the table's state and the ledger disagree: stop the table and raise an alert; do not "fix" the deltas.

4. **Leave: `cashOut`** with the player's final stack.

   ```ts
   await wallet.cashOut({ seatSessionId, amountCents: finalStack });
   ```

   `amountCents` must equal the seat's escrow exactly. If it does not, the wallet throws `EscrowMismatchError` (details: `escrowCents`, `reportedCents`), pays nothing and leaves the seat open: the usual cause is a hand that was not settled. Settle the missing hand and retry. A busted player is cashed out with `amountCents: 0`, which closes the seat without a transfer (`transferId: null`). Idempotent on the seat session (key `cash_out:<seatSessionId>`). Cash-out is never blocked by suspension, self-exclusion, a frozen wallet or the real-money switch: chips at a table always go home.

**What blocks a buy-in or top-up** (each throws; no chips move)

| Error | When |
|---|---|
| `RealMoneyDisabledError` | `currency: 'USD'` while `realMoneyEnabled` is false |
| `NotEligibleError` | USD only: the eligibility gate refused or failed (`details.reasonCode`) |
| `SuspendedError` | the account is suspended |
| `ExcludedError` | a self-exclusion or time-out is in force (also for PLAY unless `exclusionBlocksPlayMoney` is false) |
| `WalletFrozenError` | the cash account is frozen |
| `InsufficientFundsError` | not enough spendable balance |
| `InvalidStateError` | buy-in: the table holds another currency, or the seat session already has a buy-in (use `topUp`). Top-up: the seat is closed, or belongs to another user |
| `NotFoundError` | top-up for a seat session that has no buy-in |
| `DuplicateError` | the idempotency key was used for a different request |

A time-out or self-exclusion that starts while a player is seated does not remove them: the next top-up is refused, and the table server should stand the player up at the next hand boundary and cash them out. `getResponsiblePlayStatus(userId).blocked` says whether a restriction is in force.

**Crash recovery.** On start, for each table the server intends to resume, compare its stacks with `getTableEscrow(tableId)` (per-seat balances, `lastSettledHandId`, `handsSettled`). If the last hand the table completed is not `lastSettledHandId`, settle it again with its stored `handId` and deltas (safe: idempotent). `listOpenSeats(userId)` lists a player's open seats.

**Periodic check.** Call `reconcile({ tables: [...], complete: true })` on a schedule with every live table's stacks, and alert when `ok` is false. See [section 13](#13-reconciliation).

**Concurrency.** Settlements, buy-ins, top-ups and cash-outs for one table may be sent in parallel; the wallet takes the locks it needs. Settle the hands of one table in order, one at a time, since each hand's deltas assume the previous hand's stacks.

## 6. API reference

All methods are on the object returned by `createWalletService`. All types are exported from `src/wallet` and defined in `types.ts`, `config.ts` and `adapters.ts`; this section gives the signatures and the contract. Every method validates its input and throws `ValidationError` for malformed ids or amounts.

### Viewing (never blocked, never creates rows)

```ts
getBalance(userId: Id): Promise<WalletBalance>
listTransactions(input: ListTransactionsInput): Promise<TransactionPage>
getDeposit(depositId: Id): Promise<Deposit | null>
getWithdrawal(withdrawalId: Id): Promise<Withdrawal | null>
getStatusHistory(objectType: 'deposit' | 'withdrawal', objectId: Id):
  Promise<{ from: string | null; to: string; reason: string | null; at: Date }[]>
getResponsiblePlayStatus(userId: Id): Promise<ResponsiblePlayStatus>
getTableEscrow(tableId: Id): Promise<TableEscrow | null>
listOpenSeats(userId: Id): Promise<OpenSeat[]>
listHolds(userId: Id): Promise<Hold[]>              // oldest first
getAdjustment(adjustmentId: Id): Promise<Adjustment | null>
listWithdrawalsInReview(): Promise<Withdrawal[]>    // the review queue, oldest first
listAuditLog(filter?: { subjectUserId?: Id; objectType?: string; objectId?: string; limit?: number }):
  Promise<AuditEntry[]>                             // newest first; limit 1 to 500, default 100
```

```ts
interface WalletBalance { userId: Id; usd: CurrencyBalance; play: CurrencyBalance; suspended: boolean }

interface CurrencyBalance {
  currency: Currency;
  availableCents: Cents;          // spendable now: the cash account
  atTablesCents: Cents;           // sum of the user's open seat escrow
  pendingWithdrawalCents: Cents;  // reserved for withdrawals requested, in review or sent
  heldCents: Cents;               // under an operator hold
  unclearedCents: Cents;          // part of availableCents from bank deposits not yet cleared
  withdrawableCents: Cents;       // max(0, available - uncleared); 0 when frozen; always 0 for PLAY
  owedCents: Cents;               // owed after a chargeback or bank return
  frozen: boolean;
}

interface ListTransactionsInput {
  userId: Id;
  currency?: Currency;              // default 'USD'
  limit?: number;                   // 1 to 200, default 50
  before?: string;                  // nextCursor of the previous page
  kinds?: readonly TransferKind[];  // only these kinds
  excludeKinds?: readonly TransferKind[];  // leave these kinds out
}
interface TransactionPage { items: TransactionItem[]; nextCursor: string | null }
interface TransactionItem {
  id: string;               // ledger entry id; also the cursor
  transferId: Id;
  kind: TransferKind;
  currency: Currency;
  amountCents: Cents;       // signed change to the cash balance; positive = money in
  balanceAfterCents: Cents;
  causeType: string;        // 'deposit' | 'withdrawal' | 'seat_session' | 'hold' | 'adjustment' | 'play_grant'
  causeId: string;          // the id of that deposit, withdrawal, seat session, hold, adjustment or user
  createdAt: Date;
}
```

`listTransactions` returns the entries of the user's **cash account** only, newest first. A table session therefore appears as its buy-in, top-ups and cash-out; hands are not listed one by one. A deposit with a fee appears as two items: `deposit` for amount + fee and `deposit_fee` for minus the fee. `nextCursor` is null on the last page. The app's own wallet screen asks for this list with `excludeKinds: ['buy_in', 'top_up', 'cash_out']`, so a player sees money coming into the app and going out of it, not chips moving to and from a table; the ledger itself still records every one of those moves.

### Fees

```ts
quote(input: QuoteInput): FeeQuote     // synchronous; moves nothing

type QuoteInput =
  | { direction: 'deposit'; rail: Rail; amountCents: Cents }
  | { direction: 'withdrawal'; speed: WithdrawalSpeed; amountCents: Cents };

interface FeeQuote {
  direction: 'deposit' | 'withdrawal';
  method: Rail | WithdrawalSpeed;
  amountCents: Cents;            // deposit: credited to the wallet. withdrawal: taken from the wallet
  feeCents: Cents;
  totalCents: Cents;             // deposit: charged to the payment method (amount + fee). withdrawal: = amountCents
  netCents: Cents;               // deposit: = amountCents. withdrawal: paid out (amount - fee)
  feeScheduleVersion: number;    // pass back to confirmDeposit / confirmWithdrawal
  expectedArrival: string;       // from config
}
```

`fee = max(flatCents + round_half_up(amount x bps / 10000), minCents)` per method, from `config.fees`. By default every rule is zero. `startDeposit` and `startWithdrawal` return the same quote and store its fee on the draft; what is later charged is exactly that stored fee.

### Play money

```ts
grantPlayMoney(input: { userId: Id; amountCents?: Cents; idempotencyKey: string }): Promise<GrantPlayMoneyResult>
// -> { transferId, replayed, amountCents, balanceCents, remainingTodayCents }
```

Credits PLAY from the faucet account. `amountCents` defaults to `playMoney.grantCents`. The total granted to one user in any rolling 24 hours cannot exceed `playMoney.dailyCapCents` (`LimitExceededError`, `details.limit: 'play_money_daily'`). Refused with `SuspendedError` or, unless `exclusionBlocksPlayMoney` is false, `ExcludedError`.

### Deposits and withdrawals

```ts
startDeposit(input: StartDepositInput): Promise<{ deposit: Deposit; quote: FeeQuote }>
confirmDeposit(input: { depositId: Id; userId: Id; quoteVersion: number }):
  Promise<{ deposit: Deposit; coolOffOffered: boolean }>

startWithdrawal(input: StartWithdrawalInput): Promise<{ withdrawal: Withdrawal; quote: FeeQuote }>
confirmWithdrawal(input: { withdrawalId: Id; userId: Id; quoteVersion: number }): Promise<Withdrawal>
cancelWithdrawal(input: { withdrawalId: Id; userId: Id }): Promise<Withdrawal>

handleProcessorEvent(event: ProcessorEvent): Promise<ProcessorEventResult>
reconcilePending(): Promise<ReconcilePendingReport>

interface StartDepositInput    { userId: Id; amountCents: Cents; rail: Rail; methodRef: string; idempotencyKey: string }
interface StartWithdrawalInput { userId: Id; amountCents: Cents; speed: WithdrawalSpeed; methodRef: string; idempotencyKey: string }
```

See [section 7](#7-deposits), [section 8](#8-withdrawals) and [section 9](#9-payment-adapters-and-fail-over).

### Tables

```ts
buyIn(input: BuyInInput): Promise<SeatFundingResult>
topUp(input: TopUpInput): Promise<SeatFundingResult>
settleHand(input: SettleHandInput): Promise<SettleHandResult>
cashOut(input: CashOutInput): Promise<CashOutResult>

interface BuyInInput { userId: Id; tableId: Id; seatSessionId: Id; amountCents: Cents; currency: Currency;
                       idempotencyKey?: string /* default `buy_in:<seatSessionId>` */ }
interface TopUpInput { userId: Id; seatSessionId: Id; amountCents: Cents; idempotencyKey: string }
interface SeatFundingResult { transferId: Id; replayed: boolean; seatSessionId: Id; tableId: Id;
                              currency: Currency; seatEscrowCents: Cents }

interface SettleHandInput  { tableId: Id; handId: Id; deltas: readonly { seatSessionId: Id; deltaCents: Cents }[] }
interface SettleHandResult { transferId: Id; replayed: boolean; handId: Id; tableId: Id }

interface CashOutInput  { seatSessionId: Id; amountCents: Cents }
interface CashOutResult { transferId: Id | null; replayed: boolean; seatSessionId: Id; userId: Id; amountCents: Cents }

interface TableEscrow { tableId: Id; currency: Currency; totalCents: Cents; seats: SeatEscrow[];
                        lastSettledHandId: Id | null; handsSettled: number }
interface SeatEscrow  { seatSessionId: Id; userId: Id; status: 'open' | 'closed'; balanceCents: Cents;
                        boughtInCents: Cents; cashedOutCents: Cents | null }
interface OpenSeat    { seatSessionId: Id; tableId: Id; currency: Currency; balanceCents: Cents }
```

`settleHand` throws: `NotFoundError` (the table has no escrow); `ValidationError` (deltas do not sum to zero, a seat appears twice, a non-integer delta); `InvalidStateError` (a seat has no escrow, is at another table, or is already cashed out); `InsufficientFundsError` (a seat would lose more than its escrow); `DuplicateError` (the hand id was settled with different deltas). On any error nothing is written. `cashOut` throws `NotFoundError`, `EscrowMismatchError`, or `DuplicateError` (already cashed out for a different amount). See [section 5](#5-how-the-table-server-calls-the-wallet) for how to call them.

### Responsible play

```ts
setDepositLimit(input: { userId: Id; window: LimitWindow; amountCents: Cents | null }): Promise<SetDepositLimitResult>
confirmDepositLimitIncrease(input: { userId: Id; window: LimitWindow }): Promise<DepositLimitView>
cancelDepositLimitIncrease(input: { userId: Id; window: LimitWindow }): Promise<DepositLimitView>
startCoolOff(input: { userId: Id; duration: CoolOffDuration; actor?: Actor; reason?: string }): Promise<Restriction>
selfExclude(input: { userId: Id; period: SelfExclusionPeriod; actor?: Actor; reason?: string }): Promise<Restriction>
acknowledgeExclusionEnd(input: { userId: Id }): Promise<ResponsiblePlayStatus>
```

See [section 10](#10-responsible-play).

### Admin

```ts
placeHold(input: PlaceHoldInput): Promise<Hold>
releaseHold(input: { holdId: Id; actor: Actor; reason: string }): Promise<Hold>
requestAdjustment(input: RequestAdjustmentInput): Promise<Adjustment>
approveAdjustment(input: { adjustmentId: Id; actor: Actor; reason: string }): Promise<Adjustment>
rejectAdjustment(input: { adjustmentId: Id; actor: Actor; reason: string }): Promise<Adjustment>
approveWithdrawal(input: { withdrawalId: Id; actor: Actor; reason: string }): Promise<Withdrawal>
rejectWithdrawal(input: { withdrawalId: Id; actor: Actor; reason: string; holdFunds?: boolean }): Promise<Withdrawal>
refundDeposit(input: { depositId: Id; actor: Actor; reason: string }): Promise<Deposit>
setSuspended(input: { userId: Id; suspended: boolean; actor: Actor; reason: string }): Promise<{ userId: Id; suspended: boolean }>
setWalletFrozen(input: { userId: Id; currency: Currency; frozen: boolean; actor: Actor; reason: string }):
  Promise<{ userId: Id; currency: Currency; frozen: boolean }>
setWithdrawalReviewRequired(input: { userId: Id; required: boolean; actor: Actor; reason: string }):
  Promise<{ userId: Id; required: boolean }>
```

See [section 11](#11-admin-operations-and-the-audit-log).

### Reconciliation

```ts
reconcile(input?: ReconcileInput): Promise<ReconcileReport>
```

See [section 13](#13-reconciliation).

## 7. Deposits

Two steps, so the player sees the fee before anything is charged: `startDeposit` creates a `draft` and returns the quote; `confirmDeposit` runs the guards, charges through the processors and credits the wallet.

```
draft --confirm, a guard fails--> blocked            (failureCode says why; typed error thrown; nothing charged)
draft --confirm--> submitted --authorised--> authorized --> credited          (card, Apple Pay)
                                                        --> credited_held     (pay_by_bank: playable, not withdrawable)
                   submitted --declined, or no processor available--> failed
                   submitted --outcome unknown--> stays submitted until reconcilePending() or a processor event
credited_held --deposit.cleared--> credited
credited / credited_held --deposit.returned--> returned
credited / credited_held --deposit.chargeback_opened--> disputed --chargeback_won--> credited
                                                                 --chargeback_lost--> refunded
credited --refundDeposit (admin)--> refunded          (back to credited if the processor rejects the refund)
failed --deposit.authorized (late)--> authorized --> credited
```

`Deposit.status` is one of `draft | blocked | submitted | authorized | credited | credited_held | failed | refunded | returned | disputed`. `authorized` exists only inside the crediting transaction (it appears in the status history, not as a resting state). `getStatusHistory('deposit', id)` returns every transition in order.

**`startDeposit`** validates the amount (`cashier.minDepositCents`, `maxDepositCents`), the rail (`cashier.depositRails`) and the token, and stores a draft with the fee of the current schedule. Throws `RealMoneyDisabledError`, `ValidationError`, `LimitExceededError` (`details.limit: 'max_deposit'`), `SuspendedError`, `DuplicateError`. Idempotent on `idempotencyKey`.

**`confirmDeposit`** on a draft checks, in this order, and on the first failure stores the deposit as `blocked` with the `failureCode` shown, commits, and throws the error (its `details.depositId` is set):

| failureCode | Error | Cause |
|---|---|---|
| `suspended` | `SuspendedError` | account suspended |
| `quote_expired` | `InvalidStateError` (`details.reason: 'quote_expired'`) | `quoteVersion` is not the draft's version, or the fee schedule changed since the draft |
| `not_eligible:<reasonCode>` | `NotEligibleError` | the eligibility gate refused, is missing, or threw |
| `excluded` | `ExcludedError` | self-exclusion or time-out |
| `below_minimum`, `above_maximum` | `ValidationError`, `LimitExceededError` | config changed since the draft |
| `no_processor` | `InvalidStateError` | no adapter supports the rail |
| `limit_exceeded` | `LimitExceededError` (`details`: `window`, `limitCents`, `usedCents`, `remainingCents`) | a deposit limit |

Otherwise it returns the deposit as `credited` / `credited_held`, `failed`, or still `submitted` (outcome unknown: show "processing", never "failed"). `coolOffOffered` is true when this was the `rapidDeposit.count`-th credited deposit within `rapidDeposit.windowMinutes`: offer the player a time-out. Calling `confirmDeposit` again for the same deposit never charges twice and returns the current state. A `blocked` deposit stays blocked: start a new one. `NotFoundError` when the deposit does not exist or belongs to another user.

**Fees.** A deposit fee is charged **on top**: the processor is asked for `amountCents + feeCents`, the wallet is credited `amountCents`, and the fee is its own `deposit_fee` transfer to `fee_revenue`.

**Bank deposits.** With `holdBankDepositsUntilCleared` (default true) a `pay_by_bank` deposit is `credited_held`: the balance can be played at once but counts as `unclearedCents` and cannot be withdrawn until the processor reports `deposit.cleared`.

**Returned.** `deposit.returned` takes back what the cash account still holds (up to the deposit amount) and gives the fee back. Any shortfall is booked on the user's `chargebacks_receivable` account (`owedCents`), the cash account is frozen, a `wallet.freeze` audit row is written, and the event result has `accountReviewRecommended: true`.

**Chargebacks.** `deposit.chargeback_opened` books the claw-back against `chargebacks_receivable` and places a system hold (`reasonCode: 'chargeback'`) on `min(cash, amount)`; the result has `accountReviewRecommended: true`. `chargeback_won` reverses the booking and releases the hold. `chargeback_lost` applies the hold and any remaining cash to the debt and returns the fee; a shortfall stays owed and freezes the wallet. A deposit can be disputed more than once.

**Refunds.** `refundDeposit` (admin only) debits the wallet first, then asks the processor to return `amount + fee`. If the processor accepts, `refundStatus` is `'accepted'`. If it definitively rejects, the debit is reversed and the deposit is `credited` again. If the outcome is unknown, the debit stays, `refundStatus` is `'unknown'`, and `reconcilePending()` lists it under `needsAttention`. Throws `InvalidStateError` unless the deposit is `credited`, and `InsufficientFundsError` if the wallet no longer holds the amount (nothing changes).

## 8. Withdrawals

`startWithdrawal` creates a `draft` and returns the quote; `confirmWithdrawal` runs the guards, reserves the funds, and either queues the withdrawal for review or sends it.

```
draft --confirm, a guard fails--> blocked              (typed error thrown; nothing reserved)
draft --confirm--> requested --a review rule fires--> in_review --approveWithdrawal--> sent_to_processor
                                                                --rejectWithdrawal--> rejected          (funds returned)
                                                                --cancelWithdrawal--> cancelled         (funds returned)
                   requested --no review needed--> sent_to_processor
                   requested / in_review(approved) --processor rejects, or none available--> failed_returned (funds returned)
sent_to_processor --paid--> paid
sent_to_processor --payout.failed / payout.returned--> failed_returned   (funds returned)
paid --payout.failed / payout.returned (late bounce)--> failed_returned  (whole amount, fee included, returned)
```

`Withdrawal.status` is one of `draft | blocked | requested | in_review | sent_to_processor | paid | failed_returned | cancelled | rejected`. `requested` is a resting state only while a send is in progress.

**Reservation.** On confirm the amount moves `player_cash -> pending_withdrawals`, so it is out of the spendable balance at once and cannot be bought in or withdrawn twice. It leaves the ledger only when the processor confirms the payout.

**`confirmWithdrawal`** on a draft checks, in order; the first failure stores `blocked` with the `failureCode` and throws (with `details.withdrawalId`):

| failureCode | Error | Cause |
|---|---|---|
| `suspended` | `SuspendedError` | account suspended |
| `quote_expired` | `InvalidStateError` | as for deposits |
| `not_eligible:<reasonCode>` | `NotEligibleError` | the eligibility gate refused (action `'withdraw'`) |
| `excluded` | `ExcludedError` | only when `withdrawalDuringExclusion` is false |
| `below_minimum` | `ValidationError` | below `cashier.minWithdrawalCents` |
| `amount_not_above_fee` | `ValidationError` | the fee would consume the whole amount |
| `no_processor` | `InvalidStateError` | no adapter supports the speed |
| `wallet_frozen` | `WalletFrozenError` | the cash account is frozen |
| `insufficient_funds` | `InsufficientFundsError` (`details`: `availableCents`, `unclearedCents`, `withdrawableCents`, `requiredCents`) | amount above `available - uncleared` |

It returns the withdrawal as `in_review`, `sent_to_processor`, `paid` (the processor confirmed in the same call) or `failed_returned`.

**Review.** A withdrawal goes to `in_review` when any rule in `cashier.reviewRules` fires; `reviewReasons` lists which:

| Reason | Fires when |
|---|---|
| `first_withdrawal` | the user has no `paid` withdrawal yet |
| `integrity_hold` | `setWithdrawalReviewRequired` is set for the user, or the user has an active hold |
| `method_mismatch` | no credited deposit of this user used the same `methodRef` |
| `velocity` | the user already has `velocity.maxWithdrawals` or more withdrawals requested within `velocity.windowHours` |

`approveWithdrawal` and `rejectWithdrawal` need an admin actor **other than the withdrawal's own user** (`ForbiddenError` otherwise; the database has the same check) and a reason, and write an audit row. Approval of a suspended user's withdrawal throws `SuspendedError`. `rejectWithdrawal` returns the funds to cash; with `holdFunds: true` it places them under an operator hold in the same transaction. Both are idempotent.

**`cancelWithdrawal`** (the player) works while the withdrawal is `in_review` with no decision and nothing was sent; otherwise `InvalidStateError`.

**Fees.** A withdrawal fee is **deducted**: the processor is asked to pay `amountCents - feeCents`. The fee is charged (`withdrawal_fee`) only when the payout is confirmed paid. A failed or returned payout costs the player nothing.

**Self-exclusion.** With `withdrawalDuringExclusion` (default true) a self-excluded or timed-out player can still withdraw their balance.

## 9. Payment adapters and fail-over

The wallet never imports a processor SDK. Each processor is wrapped in a `PaymentAdapter` (`adapters.ts`):

```ts
interface PaymentAdapter {
  readonly name: string;                    // stable; the clearing account and processor events are keyed by it
  readonly mode: 'mock' | 'sandbox' | 'live';
  supportsDeposit(rail: Rail): boolean;
  supportsPayout(speed: WithdrawalSpeed): boolean;
  createDeposit(r: { idempotencyKey: string; userId: Id; methodRef: string; rail: Rail; amountCents: Cents }): Promise<DepositOutcome>;
  createPayout(r: { idempotencyKey: string; userId: Id; methodRef: string; speed: WithdrawalSpeed; amountCents: Cents }): Promise<PayoutOutcome>;
  refund(r: { idempotencyKey: string; depositProcessorRef: string; amountCents: Cents }): Promise<RefundOutcome>;
  lookup(r: { kind: 'deposit' | 'payout'; idempotencyKey: string }): Promise<LookupOutcome>;
}

type DepositOutcome =
  | { status: 'authorized'; processorRef: string }
  | { status: 'declined'; processorRef?: string; code?: string }
  | { status: 'unavailable'; code?: string }
  | { status: 'unknown'; processorRef?: string };

type PayoutOutcome =
  | { status: 'accepted'; processorRef: string }   // confirmation follows by event or lookup
  | { status: 'paid'; processorRef: string }       // confirmed in the same call
  | { status: 'rejected'; processorRef?: string; code?: string }
  | { status: 'unavailable'; code?: string }
  | { status: 'unknown'; processorRef?: string };

type RefundOutcome = { status: 'accepted' } | { status: 'rejected'; code?: string } | { status: 'unknown' };

type LookupOutcome =
  | { status: 'authorized' | 'declined' | 'paid' | 'failed'; processorRef?: string; code?: string }
  | { status: 'pending'; processorRef?: string }
  | { status: 'not_found' }       // the processor has never seen this key
  | { status: 'unknown' };        // could not get an answer
```

The idempotency key sent to the processor is the deposit id, the withdrawal id, or `refund:<depositId>:<n>`. `amountCents` is what the processor should move: amount plus fee for a deposit, amount minus fee for a payout, amount plus fee for a refund.

**Contract for an adapter**

- Every call is idempotent on `idempotencyKey`.
- Return `'unavailable'` **only** when it is certain the processor did nothing (connection refused, circuit open).
- If the outcome is not known (timeout after sending, ambiguous response), return `'unknown'` or throw.
- `code` must be a short reason code (`[A-Za-z0-9_.:-]{1,64}`); anything else is replaced by a generic code. Never put payment details in it.
- Never log or return card numbers, bank credentials or the method token.

**Fail-over.** Adapters are tried in the order given to `createWalletService`, skipping those that do not support the rail or speed. The wallet moves to the next adapter **only** on `'unavailable'`. It never fails over after `'declined'` / `'rejected'` (a final answer) or after `'unknown'` / a throw (the first processor may have taken or sent the money, and trying another could charge or pay twice). When every adapter is unavailable, a deposit becomes `failed` (`processor_unavailable`) and a withdrawal becomes `failed_returned` with the funds back in the wallet.

**No processor call inside a database transaction.** Before each call the wallet commits a `payment_attempt` row with status `'started'`; after the call it records the outcome in a second transaction. A crash between the two leaves a visible `'started'` attempt that `reconcilePending()` resolves.

**`reconcilePending()`** asks the processors (`lookup`) about every deposit still `submitted` and every withdrawal in flight, and applies what they say. `not_found` after an unknown outcome means nothing happened: the deposit becomes `failed` (`not_taken`), the withdrawal `failed_returned` (`not_sent`). `not_found` with an attempt that was never sent (a crash before the call) sends it now. It returns `{ resolved, stillPending, needsAttention }`; `needsAttention` holds what needs a person (a refund with an unknown outcome, a payout the processor accepted but has no record of, an attempt on a processor that is no longer configured). Run it on a schedule and at start-up. It does nothing while real money is off.

**`handleProcessorEvent(event)`** applies one webhook that the adapter layer has already authenticated and parsed:

```ts
interface ProcessorEvent {
  processor: string;             // PaymentAdapter.name
  eventId: string;               // the processor's event id
  type: 'deposit.authorized' | 'deposit.declined' | 'deposit.cleared' | 'deposit.returned'
      | 'deposit.chargeback_opened' | 'deposit.chargeback_won' | 'deposit.chargeback_lost'
      | 'payout.paid' | 'payout.failed' | 'payout.returned';
  objectId?: Id;                 // our deposit or withdrawal id; or
  processorRef?: string;         // the processor's reference (objectId wins if both are given)
  code?: string;
}
interface ProcessorEventResult {
  outcome: 'applied' | 'noop' | 'duplicate';
  objectType: 'deposit' | 'withdrawal';
  objectId: Id;
  status: DepositStatus | WithdrawalStatus;
  accountReviewRecommended: boolean;    // chargeback opened, or a return / lost chargeback that left the wallet short
}
```

- Applied at most once per `(processor, eventId)`: a redelivery returns `'duplicate'`.
- An event reporting a state already reached returns `'noop'`.
- An event that does not fit the current state throws `InvalidStateError` and is **not recorded**, so the webhook endpoint should answer with an error and let the processor redeliver; it is then applied once the events it depends on have arrived. Events may therefore arrive out of order.
- An event from a processor that did not handle the object throws `InvalidStateError`. An unknown object throws `NotFoundError`.
- It works whatever `realMoneyEnabled` says, because it only records what a processor has already done and never calls one.

Verifying webhook signatures is the adapter layer's job, before this method is called.

**`MockPaymentAdapter`** is an in-memory processor for tests and play-money environments. Options: `name`, `mode`, `rails`, `speeds`, `deposit`, `payout`, `refund`, `delayMs`. Its public fields `deposit` (`'authorize' | 'decline' | 'unavailable' | 'unknown_taken' | 'unknown_not_taken' | 'throw'`), `payout` (`'accept' | 'pay' | 'reject' | 'unavailable' | 'unknown_sent' | 'unknown_not_sent' | 'throw'`), `refundBehaviour` (`'accept' | 'reject' | 'throw'`) and `delayMs` can be changed between calls. `enqueueDeposit(...)` / `enqueuePayout(...)` script the next calls one by one; `settlePayout(key, 'paid' | 'failed')` decides an accepted payout; `refFor(key)`, `calls` and `callCount(op)` inspect it. It is idempotent per key and its recorded calls never contain the method token.

## 10. Responsible play

**Deposit limits.** A player may set a limit per window: `daily` (rolling 24 hours), `weekly` (rolling 7 days), `monthly` (rolling 30 days). All set limits apply together.

- A first limit or a **lower** one applies immediately (`outcome: 'applied'`) and cancels any pending increase.
- A **higher** limit or a removal (`amountCents: null`) becomes `outcome: 'pending'` with `effectiveAt = now + limitIncreaseDelayHours`. The old limit stays in force. After `effectiveAt` the player must call `confirmDepositLimitIncrease`; before then it throws `InvalidStateError`. A newer request replaces the pending one and restarts the delay. `cancelDepositLimitIncrease` withdraws it.
- The amount must be within `depositLimitMinCents` .. `depositLimitMaxCents`.
- What counts in a window: the amounts of deposits submitted in the window that are `submitted`, `authorized`, `credited`, `credited_held` or `disputed` (blocked, failed, returned and refunded deposits do not count), minus, when `depositLimitNetOfWithdrawals` is true, withdrawals confirmed `paid` in the window. Never below zero.
- The check runs inside the confirming transaction under the user lock, so parallel deposits cannot slip past a limit.

```ts
interface SetDepositLimitResult { outcome: 'applied' | 'pending' | 'unchanged'; effectiveAt: Date | null; limit: DepositLimitView }
interface DepositLimitView {
  window: LimitWindow;
  amountCents: Cents | null;      // the limit in force
  usedCents: Cents;
  remainingCents: Cents | null;
  pending: { newAmountCents: Cents | null; requestedAt: Date; effectiveAt: Date; confirmable: boolean } | null;
}
```

**Time-out** (`startCoolOff`, durations `'1h' | '4h' | '24h'`). Blocks deposits, buy-ins, top-ups and play-money grants until it ends, then lifts by itself. It cannot be cancelled.

**Self-exclusion** (`selfExclude`, periods `'24h' | '1w' | '1m' | '6m' | '1y' | 'permanent'`). Blocks the same things for the whole period. It cannot be shortened or cancelled. When a timed exclusion has run its full length it **keeps blocking until the player calls `acknowledgeExclusionEnd`**; before the end that call throws `InvalidStateError`. A permanent exclusion never ends. Starting one cancels pending limit increases. Fixed lengths: `1w` = 7 days, `1m` = 31 days, `6m` = 184 days, `1y` = 366 days.

Both may be applied by staff on the player's behalf: pass an admin `actor` and a `reason`. Each start, and each acknowledgement, writes an audit row.

While a time-out or self-exclusion is in force: limits can be lowered but not raised; withdrawals stay possible (configurable); hand settlement and cash-out always complete.

```ts
interface ResponsiblePlayStatus {
  userId: Id;
  limits: Record<LimitWindow, DepositLimitView>;
  coolOffEndsAt: Date | null;
  selfExclusion: { active: boolean; permanent: boolean; endsAt: Date | null; awaitingAcknowledgement: boolean };
  blocked: boolean;      // deposits and buy-ins are blocked right now
}
```

**Suspension** (`setSuspended`, admin or system). While suspended the user can only view. Refused with `SuspendedError`: starting or confirming a deposit or withdrawal, cancelling a withdrawal, buy-in, top-up, play-money grant, and raising or removing a limit. Still possible: every viewing method, lowering a limit, starting a time-out or self-exclusion, and, so the books stay whole, hand settlement, cash-out and processor events. An admin can reject (not approve) a suspended user's withdrawal.

## 11. Admin operations and the audit log

Every admin operation needs `actor: { type: 'admin', id }` (some also accept `{ type: 'system' }`) and a non-empty `reason`, and writes exactly one `audit_log` row in the same transaction as its effect. A refused operation writes nothing. The audit log is append-only.

| Operation | Audit `action` | Notes |
|---|---|---|
| `placeHold` | `wallet.hold.place` | Moves `amountCents` (or `'all'`) from cash to held: a real ledger transfer. Idempotent on `idempotencyKey`. Works on a frozen wallet. `InsufficientFundsError` if the balance is smaller. Admin or system. |
| `releaseHold` | `wallet.hold.release` | Returns it. Idempotent. A hold forfeited to a lost chargeback cannot be released (`InvalidStateError`). |
| `requestAdjustment` | `ledger.adjust.request` (+ `ledger.adjust.post` when posted at once) | Signed amount, `counterAccount` `'adjustments'` (default), `'suspense'` or `'promo_funding'` (credits only; posts as `promo_credit`). Idempotent on `idempotencyKey`. |
| `approveAdjustment` | `ledger.adjust.approve` | Posts it. The approver must be a different admin from the requester and must not be the user being adjusted (`ForbiddenError`). A debit that would overdraw the player throws `InsufficientFundsError` and stays pending. Idempotent. |
| `rejectAdjustment` | `ledger.adjust.reject` | |
| `approveWithdrawal` | `withdrawal.approve` | Section 8. |
| `rejectWithdrawal` | `withdrawal.reject` | Section 8. |
| `refundDeposit` | `deposit.refund` (+ `deposit.refund_reversed` by the system if the processor rejects) | Section 7. |
| `setSuspended` | `account.suspend` / `account.unsuspend` | Admin or system. |
| `setWalletFrozen` | `wallet.freeze` / `wallet.unfreeze` | Per currency. Admin or system. |
| `setWithdrawalReviewRequired` | `wallet.review_flag.set` / `.clear` | Admin or system. |

**Adjustments need two people.** `adjustments.secondApprovalAboveCents` defaults to 0, so every adjustment waits as `pending_approval` until a second admin approves it. Raising the threshold lets adjustments at or below it post immediately (still audited). An adjustment is always a new ledger transfer carrying the reason as its memo; nothing is edited.

The system also writes audit rows: `wallet.freeze` after a shortfall, `deposit.chargeback_opened`, `deposit.refund_reversed`. Player actions with lasting effect are audited too: `responsible_play.cool_off.start`, `responsible_play.self_exclusion.start`, `responsible_play.self_exclusion.acknowledge_end`.

```ts
interface AuditEntry {
  id: string; actorType: 'admin' | 'system' | 'user'; actorId: Id | null;
  action: string; objectType: string; objectId: string; subjectUserId: Id | null;
  before: unknown; after: unknown; reason: string | null; createdAt: Date;
}
```

This module does not authenticate admins. The caller must establish who the admin is before passing an admin actor.

## 12. The real-money switch

`config.realMoneyEnabled` defaults to **false**. While it is false:

- `startDeposit`, `confirmDeposit`, `startWithdrawal`, `confirmWithdrawal`, `refundDeposit`, `approveWithdrawal`, any `buyIn` or `topUp` in USD, and any USD `requestAdjustment` / `approveAdjustment` throw `RealMoneyDisabledError`.
- No payment adapter is ever called, even if one is configured. `reconcilePending()` returns an empty report.
- The only way to put money in a wallet is `grantPlayMoney` (per-user daily cap). PLAY adjustments by two admins remain possible.
- Play money uses the same ledger, the same escrow and the same code path as USD; only the currency differs.

Still allowed while off, because they move nothing new in or only record facts: viewing, `cashOut`, `settleHand`, `cancelWithdrawal`, `rejectWithdrawal`, holds, and `handleProcessorEvent`.

When it is true, the factory requires an eligibility gate and at least one non-mock adapter. The gate is asked before every USD deposit, withdrawal and buy-in or top-up:

```ts
interface EligibilityGate {
  check(input: { userId: Id; action: 'deposit' | 'withdraw' | 'buy_in'; amountCents: Cents }):
    Promise<{ allowed: true } | { allowed: false; reasonCode: string }>;
}
```

If the gate refuses or throws, the action is refused with `NotEligibleError` (`details.reasonCode`; `eligibility_check_failed` when it threw, `no_eligibility_gate` when none was given). The gate is never asked for PLAY. Identity, age, location and state rules live behind it, in other modules.

Turning the switch on is a founder decision with legal prerequisites; this module only makes sure it cannot happen by accident.

## 13. Reconciliation

```ts
reconcile(input?: {
  tables?: readonly { tableId: Id; seats?: readonly { seatSessionId: Id; stackCents: Cents }[]; totalCents?: Cents }[];
  complete?: boolean;      // true when `tables` lists every live table
}): Promise<ReconcileReport>

interface ReconcileReport {
  ok: boolean;                               // no discrepancy of any kind
  checkedAt: Date;
  ledgerBalanced: boolean;
  sumByCurrency: Record<Currency, Cents>;    // must be { USD: 0, PLAY: 0 }
  tables: { tableId: Id; currency: Currency | null; escrowCents: Cents; reportedCents: Cents | null; matches: boolean | null }[];
  tablesMatch: boolean;
  discrepancies: Discrepancy[];
}
```

It reads one consistent snapshot (a `REPEATABLE READ READ ONLY` transaction) and checks:

| Discrepancy `type` | Meaning |
|---|---|
| `accounts_not_zero_sum` | all account balances of a currency do not sum to zero |
| `entries_not_zero_sum` | all entries of a currency do not sum to zero |
| `unbalanced_transfer` | one transfer's entries do not sum to zero |
| `account_balance_mismatch` | an account's stored balance differs from the sum of its entries |
| `negative_player_balance` | a player-facing account is below zero |
| `table_escrow_mismatch` | a table's escrow differs from the reported total |
| `seat_stack_mismatch` | a seat's escrow differs from the reported stack |
| `seat_not_in_escrow` | a reported seat has no escrow |
| `seat_not_reported` | a seat with escrow at a reported table was not reported |
| `unknown_table` | a reported table (with chips) has no escrow |
| `unreported_table_with_funds` | only with `complete: true`: escrow at a table nobody reported |
| `closed_seat_with_funds` | a cashed-out seat still holds escrow |

`ledgerBalanced` covers the first five; `tablesMatch` the rest. Give per-seat stacks where possible: a total can match while two seats are each wrong. `reconcile` only reports; it changes nothing. `unbalanced_transfer`, `account_balance_mismatch` and `negative_player_balance` are each capped at 100 rows per run.

It does not compare `processor_clearing` with processor settlement reports; that needs settlement files this module does not have yet.

## 14. Errors

Every error thrown on purpose extends `WalletError` and has a stable `code` and a `details` object holding numbers and ids only (never tokens or personal data). Use `isWalletError(err)` or `instanceof`.

| Class | `code` | Thrown when |
|---|---|---|
| `InsufficientFundsError` | `insufficient_funds` | a player-facing account cannot cover the debit |
| `LimitExceededError` | `limit_exceeded` | a deposit limit, the play-money daily cap, or the platform maximum deposit (`details.limit`: `'deposit'`, `'play_money_daily'`, `'max_deposit'`) |
| `ExcludedError` | `excluded` | a self-exclusion or time-out is in force (`details`: `restriction`, `permanent`, `endsAt`, `awaitingAcknowledgement`) |
| `SuspendedError` | `suspended` | the account is suspended |
| `WalletFrozenError` | `wallet_frozen` | money cannot leave a frozen cash account |
| `DuplicateError` | `duplicate` | an idempotency key was reused for a different request |
| `InvalidStateError` | `invalid_state` | the object's state does not allow the transition |
| `ValidationError` | `validation` | malformed input or unsafe configuration |
| `NotFoundError` | `not_found` | the deposit, withdrawal, seat, hold, adjustment or table does not exist (or belongs to someone else) |
| `ForbiddenError` | `forbidden` | wrong actor type, or approving one's own request |
| `RealMoneyDisabledError` | `real_money_disabled` | a real-money operation while the switch is off |
| `NotEligibleError` | `not_eligible` | the eligibility gate refused (`details.reasonCode`) |
| `EscrowMismatchError` | `escrow_mismatch` | the cash-out amount differs from the seat's escrow |

Anything else that escapes (a database error, a plain `Error` whose message starts with `wallet:`) is a bug or an infrastructure failure: the transaction was rolled back and nothing was written.

## 15. Configuration

`createWalletService({ config })` takes a `DeepPartial<WalletConfig>`: objects merge onto the defaults, arrays replace, unknown keys are rejected.

| Key | Default | Meaning |
|---|---|---|
| `realMoneyEnabled` | `false` | Section 12. |
| `allowMockAdapters` | `false` | Allow `mode: 'mock'` adapters with real money on. Tests only. |
| `fees.version` | `1` | Bump on every change; a quote from another version cannot be confirmed. |
| `fees.deposit.<rail>` | `{ flatCents: 0, bps: 0, minCents: 0 }` | Rails: `pay_by_bank`, `card`, `apple_pay`. |
| `fees.withdrawal.<speed>` | `{ flatCents: 0, bps: 0, minCents: 0 }` | Speeds: `instant`, `standard`. |
| `arrival.deposit.*`, `arrival.withdrawal.*` | text | Shown with quotes. |
| `cashier.minDepositCents` | `1000` | |
| `cashier.maxDepositCents` | `null` | No platform maximum. |
| `cashier.minWithdrawalCents` | `1000` | |
| `cashier.depositRails` | all three | |
| `cashier.withdrawalSpeeds` | both | |
| `cashier.holdBankDepositsUntilCleared` | `true` | |
| `cashier.reviewRules` | `first_withdrawal`, `integrity_hold`, `method_mismatch`, `velocity` | |
| `cashier.velocity` | `{ maxWithdrawals: 3, windowHours: 24 }` | |
| `responsiblePlay.depositLimitMinCents` / `MaxCents` | `1000` / `10000000` | |
| `responsiblePlay.depositLimitNetOfWithdrawals` | `true` | |
| `responsiblePlay.limitIncreaseDelayHours` | `24` | |
| `responsiblePlay.selfExclusionPeriods` | all six | |
| `responsiblePlay.coolOffOptions` | `1h`, `4h`, `24h` | |
| `responsiblePlay.withdrawalDuringExclusion` | `true` | |
| `responsiblePlay.exclusionBlocksPlayMoney` | `true` | |
| `responsiblePlay.rapidDeposit` | `{ count: 3, windowMinutes: 60 }` | |
| `playMoney.grantCents` | `1000000` | Default size of one grant (10,000.00). |
| `playMoney.dailyCapCents` | `1000000` | Per user per rolling 24 hours. |
| `adjustments.secondApprovalAboveCents` | `0` | Every adjustment needs a second admin. |

`computeFee(rule, amountCents)`, `resolveWalletConfig(overrides)` and `DEFAULT_WALLET_CONFIG` are exported.

## 16. SQL schema

Migrations `001` to `004` in `apps/server/migrations` are the wallet's. They run on Postgres 16 and on PGlite. No table has a foreign key to a users table.

**001_ledger_core**

- `wallet_account` (`id` uuid PK, `owner_type` user | seat_session | processor | system, `owner_ref` text, `user_id` uuid null, `kind`, `currency`, `balance_cents` bigint, `allow_negative`, `status` open | frozen | closed, `created_at`). Unique `(owner_type, owner_ref, kind, currency)`. Checks: balance not negative unless `allow_negative`; player kinds can never be `allow_negative`.
- `ledger_transfer` (`id` uuid PK, `idempotency_key` unique, `kind`, `currency`, `request_hash`, `cause_type`, `cause_id`, `actor_type`, `actor_id`, `memo`, `created_at`).
- `ledger_entry` (`id` bigserial PK, `transfer_id`, `account_id`, `amount_cents` bigint non-zero, `balance_after_cents`, `created_at`). Unique `(transfer_id, account_id)`: one leg per account per transfer.
- `audit_log` (`id` bigserial PK, `actor_type`, `actor_id`, `action`, `object_type`, `object_id`, `subject_user_id`, `before_state` jsonb, `after_state` jsonb, `reason`, `created_at`). Check: an admin row needs an actor id and a reason.
- Triggers: `ledger_entry_apply` (applies the entry to the balance, stamps `balance_after_cents`, refuses a wrong-currency or closed account); `wallet_account_guard` (no delete, no direct balance update, identity columns immutable); `ledger_transfer_check` (deferred to COMMIT: zero sum, and the zero-rake rule); append-only triggers on `ledger_entry`, `ledger_transfer`, `audit_log`.
- Seeds the ten system accounts.

**002_table_escrow**

- `table_escrow` (`table_id` PK, `currency`, `last_settled_hand_id`, `last_settled_at`, `hands_settled`, `created_at`).
- `seat_escrow` (`seat_session_id` PK, `table_id`, `user_id`, `account_id` unique, `status` open | closed, `bought_in_cents`, `cashed_out_cents`, `opened_at`, `closed_at`).
- `hand_settlement` (`hand_id` PK, `table_id`, `transfer_id`, `deltas` jsonb, `settled_at`). Append-only.

**003_cashier**

- `wallet_user` (`user_id` PK, `suspended`, `suspended_reason`, `suspended_at`, `withdrawal_review_required`, timestamps). Also the per-user lock row.
- `deposit` and `withdrawal`: the fields of the `Deposit` and `Withdrawal` types plus `idempotency_key` (unique), `method_ref`, and timestamps. Unique `(processor, processor_ref)`. `withdrawal` checks that the reviewer is not the requester.
- `payment_attempt` (`object_type` deposit | withdrawal | refund, `object_id`, `attempt_no`, `processor`, `status`, `processor_ref`, `result_code`, `started_at`, `finished_at`): one row per processor call, committed before the call.
- `payment_status_event`: every status change of a deposit or withdrawal. Append-only.
- `processor_event` (PK `(processor, event_id)`): the webhook inbox.
- `wallet_hold`, `ledger_adjustment`: the fields of `Hold` and `Adjustment` plus who placed, closed or decided them and the ledger transfers involved.

**004_responsible_play**

- `deposit_limit` (PK `(user_id, window_kind)`, `amount_cents`, `set_at`): the limits in force.
- `deposit_limit_change`: every requested change; at most one `pending` per user and window.
- `account_restriction` (`id`, `user_id`, `type`, `origin`, `reason_code`, `reason_shown`, `params`, `starts_at`, `ends_at` null = permanent, `acknowledged_at`, created and lifted fields). The wallet writes and reads `self_exclusion` and `cool_off`; the other types in its check constraint are reserved for the accounts area. Nothing in the wallet ever sets `lifted_at`.

Enforcement is by triggers and constraints only. The migrations create no database roles and grant or revoke nothing; restricting the application role from disabling triggers is a deployment task.

## 17. Idempotency keys

Caller-supplied keys (`startDeposit`, `startWithdrawal`, `topUp`, `grantPlayMoney`, `placeHold`, `requestAdjustment`) are 1 to 200 characters and should be generated by the client per intent. Derived keys:

| Ledger key | Posted by |
|---|---|
| `buy_in:<seatSessionId>` | `buyIn` (unless a key is given) |
| `hand:<handId>` | `settleHand` |
| `cash_out:<seatSessionId>` | `cashOut` |
| `deposit:<id>:credit`, `:fee`, `:return` | deposit crediting and bank return |
| `deposit:<id>:chargeback:<n>`, `:chargeback_won:<n>`, `:chargeback_lost:<n>` | the n-th dispute of a deposit |
| `deposit:<id>:refund:<n>`, `:refund_reversal:<n>` | the n-th refund attempt |
| `withdrawal:<id>:request`, `:paid`, `:fee`, `:return`, `:late_return` | withdrawal lifecycle |
| `hold:<holdId>:place`, `:release` | holds |
| `adjustment:<adjustmentId>` | adjustments |

Do not use these prefixes for caller-supplied keys.

## 18. Rules for changing this module

- **Lock order.** `wallet_user` row (`lockUser`), then `table_escrow` row, then `seat_escrow` rows (in id order), then the deposit, withdrawal, hold or adjustment row, then `wallet_account` rows in id order (`Ledger.lockAccounts`, which `postTransfer` calls). Taking locks in another order can deadlock on Postgres.
- **Post only through `Ledger.postTransfer`.** Never insert into `ledger_entry` or update a balance elsewhere.
- **Replay before guards.** For caller-keyed operations, take the user lock, then check for a replay, then run guards: a retry of something that already succeeded must succeed even if the user has since been suspended or run out of funds.
- **State-machine postings pass `expectNew: true`**, so a derived key that already exists is treated as an inconsistency, not silently replayed.
- **Never call a payment adapter inside `db.tx`.** Commit the intent, call, then record the outcome.
- **Never log, audit or return `methodRef`.**
- **Never edit an applied migration.** Add a higher-numbered file.
- **Use the injected clock** (`ctx.clock.now()`), never the system time.
- **Inside `db.tx(fn)` use only the `tx` passed in.** Using the outer `db` deadlocks on PGlite and escapes the transaction on pg.

## 19. Choices made where the planning docs left it open

These are implementation choices, not founder decisions. Each is a default that can be changed; several need a founder or the attorney to confirm.

1. **Signed entries, not debit/credit pairs.** A transfer is a set of signed legs summing to zero. This lets one hand settle as a single N-leg transfer.
2. **One escrow account per seat session**, with the table's escrow being their sum (the technical plan describes one escrow account per table). Per-seat accounts let the database itself prevent a seat from losing more than its stack and let reconciliation compare seat by seat.
3. **Fee direction.** A deposit fee is charged on top of the amount; a withdrawal fee is deducted from the amount. A withdrawal fee is taken only when the payout is confirmed, and returned if the payout later bounces. A deposit fee is returned on a bank return, a refund and a lost chargeback.
4. **Fee rounding.** The percentage part rounds half up to the cent; `minCents` is a floor on the whole fee.
5. **Limit windows are rolling**: 24 hours, 7 days, 30 days, not calendar days, weeks or months.
6. **Deposit limits count net of paid withdrawals** by default (`depositLimitNetOfWithdrawals`).
7. **A limit increase needs both the delay and a confirmation by the player** after it; it never takes effect by itself.
8. **Self-exclusion lengths**: `1m` = 31 days, `6m` = 184 days, `1y` = 366 days, so a period is never shorter than the calendar period it is named after.
9. **A timed self-exclusion must be acknowledged by the player after it ends** before access returns.
10. **Time-outs and self-exclusion also block play money** (grants and play buy-ins) by default (`exclusionBlocksPlayMoney`).
11. **Withdrawals stay possible during self-exclusion and time-outs** by default (`withdrawalDuringExclusion`).
12. **Suspension blocks user-initiated actions only.** Hand settlement, cash-out and processor events still complete, and protective actions (lower a limit, self-exclude) stay available.
13. **Holds are real ledger movements** (cash to held), not a subtraction computed at read time. Placing or releasing a hold needs one admin, not two.
14. **Every manual adjustment needs a second admin** by default, whatever its size.
15. **Bank deposits are playable at once but not withdrawable until cleared** (`holdBankDepositsUntilCleared`).
16. **Review rules** on by default: first withdrawal, integrity flag or active hold, destination that never funded the wallet, and more than three withdrawals in 24 hours.
17. **Rejecting a withdrawal returns the funds to the wallet** unless the admin asks to hold them (`holdFunds`).
18. **A shortfall after a bank return or lost chargeback** is recorded as owed (`chargebacks_receivable`), freezes the cash account, and is flagged for account review. Collecting it is not automated.
19. **Fail-over only on a certain "unavailable".** Never after a decline, an unknown outcome or a thrown error.
20. **`not_found` from the processor after an unknown outcome is treated as "nothing happened"** (deposit failed, withdrawal funds returned). If the processor later reports that it did authorise the deposit, the wallet is credited.
21. **Cash-out refuses a stack that differs from escrow** and pays nothing, rather than paying either number.
22. **With real money off, USD adjustments are refused too**, so there is no back door to funding a wallet with USD. PLAY adjustments remain available to two admins.
23. **With real money on, an eligibility gate is mandatory and fails closed, and mock adapters are refused** unless explicitly allowed.
24. **Processor events are applied even with real money off**, because they record what has already happened to a player's money.
25. **Play-money defaults**: one grant of 10,000.00 and a cap of 10,000.00 per rolling 24 hours.
26. **Platform defaults** follow the build spec where it gives a value: minimum deposit and withdrawal 10.00, deposit-limit range 10.00 to 100,000.00, a 24-hour limit-increase delay, a time-out offer after three deposits in 60 minutes.
27. **A deposit is blocked, not queued,** when a guard fails; the player starts a new one.
28. **USD only for real money.** Deposits and withdrawals are always USD.

## 20. Not built

- Operator-imposed deposit limits, loss limits and session limits (the restriction table reserves their types).
- Return-to-source rules (splitting a payout across the methods that funded the wallet).
- A stored list of a user's payment methods; the caller passes the processor token each time.
- Tax reporting thresholds and forms.
- Matching `processor_clearing` against processor settlement files.
- Automatic collection of an amount owed after a chargeback.
- Lifting a restriction early by staff (nothing sets `lifted_at`).
- Database roles and grants (see the end of section 16).
- A real payment adapter. Only `MockPaymentAdapter` exists.
- Authentication of admins and verification of webhook signatures (the callers' job).
- Scheduling: nothing calls `reconcilePending()` or `reconcile()` on a timer.
- Archiving or partitioning of the ledger tables.

## 21. Tests

From `apps/server`:

```
npx vitest run test/wallet test/db
```

| File | Covers |
|---|---|
| `test/wallet/ledger.test.ts` | zero-sum, idempotency, overdraft refusal, frozen accounts; the database triggers (append-only, guarded balances, commit-time balance check, currency) |
| `test/wallet/tables.test.ts` | buy-in, top-up, hand settlement, cash-out, idempotency, parallel overdraw, zero rake |
| `test/wallet/deposits.test.ts` | quotes and fees; every deposit transition including blocked, failed, returned, disputed and refunded; fail-over; unknown outcomes; processor events |
| `test/wallet/withdrawals.test.ts` | every withdrawal transition including blocked, review, rejection, cancel, failure and late return; fail-over; unknown outcomes |
| `test/wallet/responsible-play.test.ts` | limits per window, immediate decrease, delayed increase, time-out, self-exclusion, suspension |
| `test/wallet/admin.test.ts` | holds, two-person adjustments, freeze, one audit row per admin operation |
| `test/wallet/play-money.test.ts` | the real-money switch, the faucet and its cap, the eligibility gate, factory safety checks |
| `test/wallet/views.test.ts` | balance breakdown and paginated history |
| `test/wallet/reconcile.test.ts` | clean books, table mismatches, injected ledger damage, a randomised sequence that must always balance |
| `test/wallet/concurrency.test.ts` | many requests at once: overdraw, duplicates, limits, caps, a busy table, no deadlock |
| `test/db/*.test.ts` | the `Db` contract and the migration runner |

Most suites call `reconcile()` after every test and fail if the books do not balance.

**Against real Postgres.** By default the suites run on in-memory PGlite, which executes transactions one at a time. To run them truly in parallel against a server, set `WALLET_TEST_DATABASE_URL` to a connection string whose role may create databases:

```
WALLET_TEST_DATABASE_URL=postgres://user@localhost:5432/postgres npx vitest run test/wallet test/db
```

Each test file creates its own database and drops it afterwards. The tests that damage a private copy of the database (five of them) are skipped there because copying is a PGlite feature.
