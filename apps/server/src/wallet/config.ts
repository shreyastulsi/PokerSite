import { z } from 'zod';
import { ValidationError } from './errors';
import type { Cents, CoolOffDuration, Rail, ReviewReason, SelfExclusionPeriod, WithdrawalSpeed } from './types';

/**
 * Wallet configuration. Defaults follow the build spec's `[OURS]` values;
 * where the spec leaves a value open the safer option is the default and the
 * choice is listed in README.md.
 */

/** fee = flatCents + round(amount x bps / 10000), raised to minCents if lower. All zero = free. */
export interface FeeRule {
  flatCents: Cents;
  /** Basis points: 100 bps = 1%. */
  bps: number;
  /** Minimum fee: the fee is never below this. */
  minCents: Cents;
}

export interface FeeSchedule {
  /** Bump on every change. A quote made under another version cannot be confirmed. */
  version: number;
  deposit: Record<Rail, FeeRule>;
  withdrawal: Record<WithdrawalSpeed, FeeRule>;
}

export interface WalletConfig {
  /**
   * Master switch for real money (USD). Default false. While false: deposits,
   * withdrawals, USD buy-ins and USD adjustments are refused, no payment
   * adapter is ever called, and the only way to fund a wallet is the
   * play-money faucet.
   */
  realMoneyEnabled: boolean;
  /**
   * Allow adapters whose `mode` is 'mock' while real money is enabled.
   * Default false, so a mock that "authorises" everything cannot mint USD in a
   * live deployment by accident. Tests set it to true.
   */
  allowMockAdapters: boolean;

  fees: FeeSchedule;
  /** Expected arrival text shown with each quote. */
  arrival: { deposit: Record<Rail, string>; withdrawal: Record<WithdrawalSpeed, string> };

  cashier: {
    minDepositCents: Cents;
    /** null = no platform maximum. */
    maxDepositCents: Cents | null;
    minWithdrawalCents: Cents;
    depositRails: Rail[];
    withdrawalSpeeds: WithdrawalSpeed[];
    /** Bank deposits are playable at once but not withdrawable until the processor reports them cleared. */
    holdBankDepositsUntilCleared: boolean;
    /** Which rules send a withdrawal to manual review. */
    reviewRules: ReviewReason[];
    /** 'velocity' fires when the user already has this many withdrawals in the window. */
    velocity: { maxWithdrawals: number; windowHours: number };
  };

  responsiblePlay: {
    /** Range a player may choose a deposit limit from. */
    depositLimitMinCents: Cents;
    depositLimitMaxCents: Cents;
    /** Count deposits minus paid withdrawals in the window (true) or deposits alone (false). */
    depositLimitNetOfWithdrawals: boolean;
    /** Cooling period before a limit increase or removal can be confirmed. */
    limitIncreaseDelayHours: number;
    selfExclusionPeriods: SelfExclusionPeriod[];
    coolOffOptions: CoolOffDuration[];
    /** A self-excluded or timed-out player can still withdraw an existing balance. */
    withdrawalDuringExclusion: boolean;
    /** Self-exclusion and time-outs also block play-money grants and play-money buy-ins. */
    exclusionBlocksPlayMoney: boolean;
    /** Offer a time-out after this many credited deposits inside the window. */
    rapidDeposit: { count: number; windowMinutes: number };
  };

  playMoney: {
    /** Default size of one faucet grant. */
    grantCents: Cents;
    /** Most play money one user can be granted in any rolling 24 hours. */
    dailyCapCents: Cents;
  };

  adjustments: {
    /**
     * A manual adjustment whose absolute amount is above this needs a second
     * admin to approve it. Default 0: every adjustment needs two people.
     */
    secondApprovalAboveCents: Cents;
  };
}

const ZERO_FEE: FeeRule = { flatCents: 0, bps: 0, minCents: 0 };

export const DEFAULT_WALLET_CONFIG: WalletConfig = {
  realMoneyEnabled: false,
  allowMockAdapters: false,
  fees: {
    version: 1,
    deposit: { pay_by_bank: { ...ZERO_FEE }, card: { ...ZERO_FEE }, apple_pay: { ...ZERO_FEE } },
    withdrawal: { instant: { ...ZERO_FEE }, standard: { ...ZERO_FEE } },
  },
  arrival: {
    deposit: { pay_by_bank: 'Available to play now', card: 'Instant', apple_pay: 'Instant' },
    withdrawal: { instant: 'Within minutes of approval', standard: '1 to 3 business days after approval' },
  },
  cashier: {
    minDepositCents: 1_000,
    maxDepositCents: null,
    minWithdrawalCents: 1_000,
    depositRails: ['pay_by_bank', 'card', 'apple_pay'],
    withdrawalSpeeds: ['instant', 'standard'],
    holdBankDepositsUntilCleared: true,
    reviewRules: ['first_withdrawal', 'integrity_hold', 'method_mismatch', 'velocity'],
    velocity: { maxWithdrawals: 3, windowHours: 24 },
  },
  responsiblePlay: {
    depositLimitMinCents: 1_000,
    depositLimitMaxCents: 10_000_000,
    depositLimitNetOfWithdrawals: true,
    limitIncreaseDelayHours: 24,
    selfExclusionPeriods: ['24h', '1w', '1m', '6m', '1y', 'permanent'],
    coolOffOptions: ['1h', '4h', '24h'],
    withdrawalDuringExclusion: true,
    exclusionBlocksPlayMoney: true,
    rapidDeposit: { count: 3, windowMinutes: 60 },
  },
  playMoney: {
    grantCents: 1_000_000,
    dailyCapCents: 1_000_000,
  },
  adjustments: {
    secondApprovalAboveCents: 0,
  },
};

const cents = z.number().int().nonnegative().max(1_000_000_000_000);
const feeRule = z.object({ flatCents: cents, bps: z.number().int().min(0).max(10_000), minCents: cents }).strict();
const railEnum = z.enum(['pay_by_bank', 'card', 'apple_pay']);
const speedEnum = z.enum(['instant', 'standard']);

const configSchema = z
  .object({
    realMoneyEnabled: z.boolean(),
    allowMockAdapters: z.boolean(),
    fees: z
      .object({
        version: z.number().int().positive(),
        deposit: z.object({ pay_by_bank: feeRule, card: feeRule, apple_pay: feeRule }).strict(),
        withdrawal: z.object({ instant: feeRule, standard: feeRule }).strict(),
      })
      .strict(),
    arrival: z
      .object({
        deposit: z.object({ pay_by_bank: z.string(), card: z.string(), apple_pay: z.string() }).strict(),
        withdrawal: z.object({ instant: z.string(), standard: z.string() }).strict(),
      })
      .strict(),
    cashier: z
      .object({
        minDepositCents: cents.positive(),
        maxDepositCents: cents.positive().nullable(),
        minWithdrawalCents: cents.positive(),
        depositRails: z.array(railEnum),
        withdrawalSpeeds: z.array(speedEnum),
        holdBankDepositsUntilCleared: z.boolean(),
        reviewRules: z.array(z.enum(['first_withdrawal', 'integrity_hold', 'method_mismatch', 'velocity'])),
        velocity: z
          .object({ maxWithdrawals: z.number().int().positive(), windowHours: z.number().positive() })
          .strict(),
      })
      .strict(),
    responsiblePlay: z
      .object({
        depositLimitMinCents: cents.positive(),
        depositLimitMaxCents: cents.positive(),
        depositLimitNetOfWithdrawals: z.boolean(),
        limitIncreaseDelayHours: z.number().nonnegative(),
        selfExclusionPeriods: z.array(z.enum(['24h', '1w', '1m', '6m', '1y', 'permanent'])),
        coolOffOptions: z.array(z.enum(['1h', '4h', '24h'])),
        withdrawalDuringExclusion: z.boolean(),
        exclusionBlocksPlayMoney: z.boolean(),
        rapidDeposit: z
          .object({ count: z.number().int().positive(), windowMinutes: z.number().positive() })
          .strict(),
      })
      .strict(),
    playMoney: z.object({ grantCents: cents.positive(), dailyCapCents: cents.positive() }).strict(),
    adjustments: z.object({ secondApprovalAboveCents: cents.max(Number.MAX_SAFE_INTEGER) }).strict(),
  })
  .strict();

export type DeepPartial<T> = T extends readonly unknown[]
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function deepMerge(base: unknown, override: unknown): unknown {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    out[key] = deepMerge(base[key], value);
  }
  return out;
}

/**
 * Merge overrides onto the defaults and validate. Arrays replace, objects
 * merge. Throws `ValidationError` on an unknown key or an out-of-range value.
 */
export function resolveWalletConfig(overrides: DeepPartial<WalletConfig> = {}): WalletConfig {
  const merged = deepMerge(structuredClone(DEFAULT_WALLET_CONFIG), overrides);
  const parsed = configSchema.safeParse(merged);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first !== undefined ? first.path.join('.') : '';
    const what = first !== undefined ? first.message : 'invalid';
    throw new ValidationError(`invalid wallet config at "${where}": ${what}`);
  }
  const config = parsed.data as WalletConfig;
  if (config.responsiblePlay.depositLimitMinCents > config.responsiblePlay.depositLimitMaxCents) {
    throw new ValidationError('invalid wallet config: depositLimitMinCents is above depositLimitMaxCents');
  }
  if (config.cashier.maxDepositCents !== null && config.cashier.maxDepositCents < config.cashier.minDepositCents) {
    throw new ValidationError('invalid wallet config: maxDepositCents is below minDepositCents');
  }
  return config;
}

/**
 * The fee for an amount under a rule, in whole cents.
 * Percentage part rounds half up. Uses BigInt so large amounts cannot lose precision.
 */
export function computeFee(rule: FeeRule, amountCents: Cents): Cents {
  const pct = (BigInt(amountCents) * BigInt(rule.bps) + 5_000n) / 10_000n;
  const raw = Number(pct) + rule.flatCents;
  return Math.max(raw, rule.minCents);
}
