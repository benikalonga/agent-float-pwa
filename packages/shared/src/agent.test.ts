import { describe, expect, it } from 'vitest';
import { applyTxn, checkTxn, closeDay, priceTxn, walletRefSchema, type FeeTier } from './agent';

const tiers: FeeTier[] = [
  { type: 'CASH_OUT', min: 1, max: 10_000, fee: 100, commissionBps: 100 },
  { type: 'CASH_OUT', min: 10_001, max: 100_000, fee: 500, commissionBps: 80 },
  { type: 'CASH_IN', min: 1, max: 100_000, fee: 0, commissionBps: 50 },
];
const limits = { maxPerTxn: 100_000, dailyVolume: 150_000, minFloat: 1_000 };

describe('pricing', () => {
  it('selects the tier by amount', () => {
    expect(priceTxn(tiers, 'CASH_OUT', 5_000)).toEqual({ fee: 100, commission: 50 });
    expect(priceTxn(tiers, 'CASH_OUT', 50_000)).toEqual({ fee: 500, commission: 400 });
    expect(() => priceTxn(tiers, 'CASH_OUT', 500_000)).toThrow();
    expect(priceTxn(tiers, 'FLOAT_TOPUP', 500_000)).toEqual({ fee: 0, commission: 0 });
  });
});

describe('balances', () => {
  it('moves cash and float in opposite directions', () => {
    expect(applyTxn({ float: 10_000, cash: 0 }, 'CASH_IN', 4_000, 0)).toEqual({ float: 6_000, cash: 4_000 });
    expect(applyTxn({ float: 0, cash: 10_000 }, 'CASH_OUT', 4_000, 100)).toEqual({ float: 4_000, cash: 6_100 });
  });

  it('enforces float, cash and limits', () => {
    expect(checkTxn({ float: 4_000, cash: 0 }, 'CASH_IN', 3_500, 0, limits, 0)).toMatch(/e-float/);
    expect(checkTxn({ float: 0, cash: 1_000 }, 'CASH_OUT', 5_000, 100, limits, 0)).toMatch(/cash/);
    expect(checkTxn({ float: 1e9, cash: 1e9 }, 'CASH_IN', 200_000, 0, limits, 0)).toMatch(/per-transaction/);
    expect(checkTxn({ float: 1e9, cash: 1e9 }, 'CASH_IN', 60_000, 0, limits, 100_000)).toMatch(/Daily/);
    expect(checkTxn({ float: 10_000, cash: 0 }, 'CASH_IN', 5_000, 0, limits, 0)).toBeNull();
  });
});

describe('closeDay', () => {
  it('counts denominations and reports variance', () => {
    expect(closeDay(15_000, { '10000': 1, '5000': 1 })).toMatchObject({ counted: 15_000, status: 'BALANCED' });
    expect(closeDay(15_000, { '10000': 1 })).toMatchObject({ variance: -5_000, status: 'SHORT' });
  });
});

describe('walletRef', () => {
  it('rejects phone-number-like references', () => {
    expect(walletRefSchema.safeParse('WLT_AB12CD34').success).toBe(true);
    expect(walletRefSchema.safeParse('0000000000').success).toBe(false);
  });
});
