import type {
  Cents, DepositLimits, ExclusionPeriod, FeeSchedule, Id, Millis, MoneyStatus, PaymentMethod, Quote, SetLimitsRequest,
  WalletTransaction, WithdrawalSpeed,
} from '@poker/protocol';

/**
 * What the rest of the server needs from the money module. The ledger itself lives
 * in src/wallet; src/wallet-port.ts adapts it to this interface. Keeping the surface
 * narrow means table and account code cannot touch balances any other way.
 */
/** What a table holds, for checking against the ledger. */
export interface TableStacks { tableId: Id; total: Cents; seats: { sessionId: Id; stack: Cents }[] }

export interface WalletPort {
  /** The published fee schedule. All zero at launch: the platform takes nothing from pots, deposits or withdrawals. */
  readonly fees: FeeSchedule;
  ensureUser(userId: Id): Promise<void>;
  /** `withdrawable` can be less than `balance`: a bank deposit can be played with at once but not withdrawn until it clears. */
  balances(userId: Id): Promise<{ balance: Cents; inPlay: Cents; held: Cents; withdrawable: Cents }>;
  limits(userId: Id): Promise<DepositLimits>;
  setLimits(userId: Id, request: SetLimitsRequest): Promise<void>;
  restrictions(userId: Id): Promise<{ excludedUntil: Millis | null; excludedPermanently: boolean; awaitingReturn: boolean }>;
  exclude(userId: Id, period: ExclusionPeriod): Promise<void>;
  /** After a timed break has run out, the player confirms they want to play again. */
  endExclusion(userId: Id): Promise<void>;
  /** Put into force any limit increase whose waiting period is over. */
  confirmLimits(userId: Id): Promise<void>;
  setSuspended(userId: Id, suspended: boolean, reason: string, actor: string): Promise<void>;

  transactions(userId: Id, limit: number): Promise<WalletTransaction[]>;
  grantPlayMoney(userId: Id): Promise<void>;
  quoteDeposit(amount: Cents, method: PaymentMethod): Quote;
  quoteWithdrawal(amount: Cents, speed: WithdrawalSpeed): Quote;
  deposit(userId: Id, amount: Cents, method: PaymentMethod, idempotencyKey: string): Promise<WalletTransaction>;
  withdraw(userId: Id, amount: Cents, speed: WithdrawalSpeed, idempotencyKey: string): Promise<WalletTransaction>;

  /**
   * Move chips from the wallet to a new seat at a table. `sessionId` is a fresh id for this sit-down; it names the
   * seat's chips in the ledger until cash-out. Throws AppError on limits, exclusion, eligibility or funds.
   */
  buyIn(userId: Id, tableId: Id, sessionId: Id, amount: Cents): Promise<void>;
  topUp(userId: Id, sessionId: Id, amount: Cents, key: string): Promise<void>;
  /** Apply one hand's results inside the table's escrow. Deltas sum to zero. Idempotent on handId. */
  settleHand(tableId: Id, handId: Id, deltas: { sessionId: Id; delta: Cents }[]): Promise<void>;
  /**
   * Return a seat's whole stack to the wallet. `expected` is what the table thinks the seat holds; if the ledger
   * disagrees, the ledger's figure is paid and returned, so the caller can report the difference.
   */
  cashOut(sessionId: Id, expected: Cents): Promise<Cents>;
  /** Return the chips of every seat left open by a crash to its owner. Returns how many seats were closed. Start-up only. */
  recoverSeats(): Promise<number>;

  adminWithdrawals(status: MoneyStatus | null): Promise<{ id: Id; userId: Id; amount: Cents; fee: Cents; speed: WithdrawalSpeed; status: MoneyStatus; requestedAt: Millis; reviewReason: string | null }[]>;
  adminDecideWithdrawal(id: Id, approve: boolean, actor: string, reason: string): Promise<void>;
  adminHold(userId: Id, amount: Cents, reason: string, actor: string): Promise<void>;
  adminReleaseHolds(userId: Id, actor: string): Promise<void>;
  adminAudit(limit: number): Promise<{ id: Id; at: Millis; actor: string; action: string; target: string; detail: string }[]>;
  audit(actor: string, action: string, target: string, detail: string): Promise<void>;
  reconcile(tableStacks: TableStacks[]): Promise<{ ok: boolean; problems: string[] }>;
}
