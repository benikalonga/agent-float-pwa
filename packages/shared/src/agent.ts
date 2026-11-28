import { z } from 'zod';
import { applyBps, CURRENCY_CODES, type CurrencyCode } from './money';
import { codeSchema, idSchema, isoDateSchema } from './sync';

export const TXN_TYPES = ['CASH_IN', 'CASH_OUT', 'FLOAT_TOPUP', 'FLOAT_RETURN'] as const;
export type TxnType = (typeof TXN_TYPES)[number];

/**
 * Agent balance semantics:
 *  - CASH_IN: customer hands cash, agent sends e-value  -> cash +, float -
 *  - CASH_OUT: agent pays cash, receives e-value        -> cash -, float +
 *  - FLOAT_TOPUP: agent converts cash to e-float        -> cash -, float +
 *  - FLOAT_RETURN: agent converts e-float to cash       -> cash +, float -
 * Customer fees on CASH_OUT are collected in cash on top of the amount.
 */
export interface Balances {
  float: number;
  cash: number;
}

export interface FeeTier {
  type: TxnType;
  min: number;
  max: number;
  /** Fee charged to the customer, minor units. */
  fee: number;
  /** Agent commission in basis points of the amount (paid by the operator). */
  commissionBps: number;
}

export interface TierLimits {
  maxPerTxn: number;
  dailyVolume: number;
  minFloat: number;
}

/** Opaque wallet token issued by the core platform - never a phone number. */
export const walletRefSchema = z.string().regex(/^WLT_[A-Z0-9]{6,24}$/, 'Wallet reference must look like WLT_XXXXXX (no phone numbers)');

export const txnSchema = z.object({
  id: idSchema,
  agentCode: codeSchema,
  amount: z.number().int().positive(),
  currency: z.enum(CURRENCY_CODES as [CurrencyCode, ...CurrencyCode[]]),
  walletRef: walletRefSchema.optional(),
  capturedAt: z.string().datetime(),
});
export type TxnInput = z.infer<typeof txnSchema>;

export const closureSchema = z.object({
  id: idSchema,
  agentCode: codeSchema,
  businessDate: isoDateSchema,
  /** Denomination value (minor units) -> count. */
  denominations: z.record(z.string().regex(/^\d+$/), z.number().int().nonnegative()),
  note: z.string().max(200).optional(),
});

export function findTier(tiers: FeeTier[], type: TxnType, amount: number): FeeTier | undefined {
  return tiers.find((t) => t.type === type && amount >= t.min && amount <= t.max);
}

export interface Pricing {
  fee: number;
  commission: number;
}

export function priceTxn(tiers: FeeTier[], type: TxnType, amount: number): Pricing {
  if (type === 'FLOAT_TOPUP' || type === 'FLOAT_RETURN') return { fee: 0, commission: 0 };
  const tier = findTier(tiers, type, amount);
  if (!tier) throw new RangeError(`No ${type} tariff covers amount ${amount}`);
  return { fee: tier.fee, commission: applyBps(amount, tier.commissionBps) };
}

export function applyTxn(b: Balances, type: TxnType, amount: number, fee: number): Balances {
  switch (type) {
    case 'CASH_IN':
      return { float: b.float - amount, cash: b.cash + amount };
    case 'CASH_OUT':
      return { float: b.float + amount, cash: b.cash - amount + fee };
    case 'FLOAT_TOPUP':
      return { float: b.float + amount, cash: b.cash - amount };
    case 'FLOAT_RETURN':
      return { float: b.float - amount, cash: b.cash + amount };
  }
}

/** Returns the first violated rule, or null when the transaction is allowed. */
export function checkTxn(
  b: Balances,
  type: TxnType,
  amount: number,
  fee: number,
  limits: TierLimits,
  volumeToday: number,
): string | null {
  const isCustomer = type === 'CASH_IN' || type === 'CASH_OUT';
  if (isCustomer && amount > limits.maxPerTxn) return `Amount exceeds the per-transaction limit of ${limits.maxPerTxn}`;
  if (isCustomer && volumeToday + amount > limits.dailyVolume) return 'Daily volume limit reached for this agent';
  const next = applyTxn(b, type, amount, fee);
  if (next.float < (type === 'CASH_IN' || type === 'FLOAT_RETURN' ? limits.minFloat : 0)) return 'Insufficient e-float';
  if (next.cash < 0) return 'Insufficient cash in drawer';
  return null;
}

export function countDenominations(d: Record<string, number>): number {
  return Object.entries(d).reduce((sum, [value, count]) => sum + Number(value) * count, 0);
}

export interface ClosureResult {
  expected: number;
  counted: number;
  variance: number;
  status: 'BALANCED' | 'SHORT' | 'OVER';
}

export function closeDay(expectedCash: number, denominations: Record<string, number>, tolerance = 0): ClosureResult {
  const counted = countDenominations(denominations);
  const variance = counted - expectedCash;
  return { expected: expectedCash, counted, variance, status: Math.abs(variance) <= tolerance ? 'BALANCED' : variance < 0 ? 'SHORT' : 'OVER' };
}

/** Common banknote values per currency in minor units (used by the cash counter). */
export const DENOMINATIONS: Record<CurrencyCode, number[]> = {
  USD: [10000, 5000, 2000, 1000, 500, 100],
  CDF: [2000000, 1000000, 500000, 100000, 50000, 20000, 10000, 5000],
  EUR: [50000, 20000, 10000, 5000, 2000, 1000, 500],
  XAF: [10000, 5000, 2000, 1000, 500],
};
