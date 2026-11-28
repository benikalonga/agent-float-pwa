import { z } from 'zod';
import {
  checkTxn,
  closeDay,
  closureSchema,
  codeSchema,
  priceTxn,
  txnSchema,
  applyTxn,
  type FeeTier,
  type TxnType,
} from '@agentfloat/shared';
import type { Conn } from '../db/pool';
import { DomainError, NotFoundError, invariant } from '../errors';
import type { RequestContext } from '../http/context';
import type { Change, CommandRegistry } from '../sync/engine';

export function agentChange(a: Record<string, any>): Change {
  return {
    entity: 'agent',
    id: a.code,
    scope: a.code,
    data: {
      id: a.code,
      code: a.code,
      label: a.label,
      tier: a.tier,
      regionCode: a.region_code,
      currency: a.currency,
      float: a.float_balance,
      cash: a.cash_balance,
      commissionAccrued: a.commission_accrued,
      status: a.status,
      maxPerTxn: a.max_per_txn,
      dailyVolume: a.daily_volume,
      minFloat: a.min_float,
    },
  };
}

async function lockAgent(conn: Conn, code: string, ctx: RequestContext) {
  // A device may only act for the agent(s) in its scope (supervisors excepted).
  if (!ctx.roles.includes('SUPERVISOR') && !ctx.scopes.includes(code)) {
    throw new DomainError(`Device is not registered for agent ${code}`, 'FORBIDDEN');
  }
  const [a] = await conn.query(
    'SELECT a.*, t.max_per_txn, t.daily_volume, t.min_float FROM agents a JOIN agent_tiers t ON t.tier = a.tier WHERE a.code = ? FOR UPDATE',
    [code],
  );
  if (!a) throw new NotFoundError(`Agent ${code}`);
  return a;
}

export async function loadTiers(conn: Conn, currency: string): Promise<FeeTier[]> {
  const rows = await conn.query('SELECT * FROM fee_tiers WHERE currency = ? ORDER BY txn_type, min_amount', [currency]);
  return rows.map((r: any) => ({ type: r.txn_type, min: r.min_amount, max: r.max_amount, fee: r.fee, commissionBps: r.commission_bps }));
}

function txnHandler(type: TxnType) {
  return async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
    const t = txnSchema.parse(data);
    if (type === 'CASH_IN' || type === 'CASH_OUT') invariant(t.walletRef, 'Customer wallet reference is required');
    const agent = await lockAgent(conn, t.agentCode, ctx);
    invariant(agent.status === 'ACTIVE', `Agent ${agent.code} is ${agent.status}`);
    invariant(agent.currency === t.currency, `Agent operates in ${agent.currency}`);

    const businessDate = t.capturedAt.slice(0, 10);
    const [closed] = await conn.query('SELECT id FROM day_closures WHERE agent_code = ? AND business_date = ?', [agent.code, businessDate]);
    invariant(!closed, `Business day ${businessDate} is already closed`);

    let pricing;
    try {
      pricing = priceTxn(await loadTiers(conn, agent.currency), type, t.amount);
    } catch (err) {
      throw new DomainError((err as Error).message);
    }
    const [{ volume }] = await conn.query(
      "SELECT COALESCE(SUM(amount), 0) AS volume FROM agent_transactions WHERE agent_code = ? AND business_date = ? AND txn_type IN ('CASH_IN', 'CASH_OUT')",
      [agent.code, businessDate],
    );
    const balances = { float: agent.float_balance, cash: agent.cash_balance };
    const limits = { maxPerTxn: agent.max_per_txn, dailyVolume: agent.daily_volume, minFloat: agent.min_float };
    const violation = checkTxn(balances, type, t.amount, pricing.fee, limits, Number(volume));
    if (violation) throw new DomainError(violation, 'LIMIT');

    const next = applyTxn(balances, type, t.amount, pricing.fee);
    await conn.query(
      'UPDATE agents SET float_balance = ?, cash_balance = ?, commission_accrued = commission_accrued + ? WHERE code = ?',
      [next.float, next.cash, pricing.commission, agent.code],
    );
    await conn.query(
      `INSERT INTO agent_transactions (id, agent_code, txn_type, amount, fee, commission, currency, wallet_ref, float_after, cash_after, captured_at, business_date, device_id, operator_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [t.id, agent.code, type, t.amount, pricing.fee, pricing.commission, t.currency, t.walletRef ?? null, next.float, next.cash, t.capturedAt.slice(0, 23).replace('T', ' '), businessDate, ctx.deviceId, ctx.actorId],
    );
    const updated = await lockAgent(conn, agent.code, ctx);
    return [
      agentChange(updated),
      {
        entity: 'txn',
        id: t.id,
        scope: agent.code,
        data: { id: t.id, agentCode: agent.code, type, amount: t.amount, fee: pricing.fee, commission: pricing.commission, currency: t.currency, walletRef: t.walletRef ?? null, floatAfter: next.float, cashAfter: next.cash, capturedAt: t.capturedAt, businessDate, status: 'POSTED' },
      },
    ];
  };
}

const closureSubmit = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  const c = closureSchema.parse(data);
  const agent = await lockAgent(conn, c.agentCode, ctx);
  const [exists] = await conn.query('SELECT id FROM day_closures WHERE agent_code = ? AND business_date = ?', [agent.code, c.businessDate]);
  invariant(!exists, `Day ${c.businessDate} already closed`);
  const [later] = await conn.query('SELECT id FROM agent_transactions WHERE agent_code = ? AND business_date > ? LIMIT 1', [agent.code, c.businessDate]);
  invariant(!later, 'Cannot close a day after later transactions were posted');
  // Expected cash = drawer balance after the last transaction of that day (or current if none later).
  const result = closeDay(agent.cash_balance, c.denominations, 0);
  await conn.query(
    `INSERT INTO day_closures (id, agent_code, business_date, expected_cash, counted_cash, variance, closure_status, denominations, note, closed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [c.id, agent.code, c.businessDate, result.expected, result.counted, result.variance, result.status, JSON.stringify(c.denominations), c.note ?? null, ctx.actorId],
  );
  return [{ entity: 'closure', id: c.id, scope: agent.code, data: { id: c.id, agentCode: agent.code, businessDate: c.businessDate, ...result, note: c.note ?? null } }];
};

const agentSetStatus = async (conn: Conn, data: unknown, ctx: RequestContext): Promise<Change[]> => {
  invariant(ctx.roles.includes('SUPERVISOR'), 'Requires role SUPERVISOR');
  const { agentCode, status } = z.object({ agentCode: codeSchema, status: z.enum(['ACTIVE', 'SUSPENDED']) }).parse(data);
  await lockAgent(conn, agentCode, ctx);
  await conn.query('UPDATE agents SET status = ? WHERE code = ?', [status, agentCode]);
  return [agentChange(await lockAgent(conn, agentCode, ctx))];
};

export const agentCommands: CommandRegistry = {
  'txn.cashIn': txnHandler('CASH_IN'),
  'txn.cashOut': txnHandler('CASH_OUT'),
  'float.topup': txnHandler('FLOAT_TOPUP'),
  'float.return': txnHandler('FLOAT_RETURN'),
  'closure.submit': closureSubmit,
  'agent.setStatus': agentSetStatus,
};
