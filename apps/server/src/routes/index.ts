import { Router } from 'express';
import { z } from 'zod';
import { pool } from '../db/pool';
import { ah, ctxOf, requireRole } from '../http/context';
import { DomainError } from '../errors';

export const domainRouter = Router();

const range = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

/** Agent statement with running balances (agents see only their own codes). */
domainRouter.get(
  '/agents/:code/statement',
  ah(async (req, res) => {
    const ctx = ctxOf(res);
    if (!ctx.roles.includes('SUPERVISOR') && !ctx.scopes.includes(req.params.code!)) throw new DomainError('Not your agent code', 'FORBIDDEN');
    const { from, to } = range.parse(req.query);
    const rows = await pool.query(
      `SELECT id, txn_type, amount, fee, commission, wallet_ref, float_after, cash_after, captured_at, posted_at
       FROM agent_transactions WHERE agent_code = ? AND business_date BETWEEN ? AND ? ORDER BY posted_at`,
      [req.params.code, from, to],
    );
    const [totals] = await pool.query(
      `SELECT COUNT(*) AS n, CAST(COALESCE(SUM(commission), 0) AS SIGNED) AS commission, CAST(COALESCE(SUM(fee), 0) AS SIGNED) AS fees
       FROM agent_transactions WHERE agent_code = ? AND business_date BETWEEN ? AND ?`,
      [req.params.code, from, to],
    );
    res.json({ agent: req.params.code, from, to, totals, rows });
  }),
);

/** Supervisor view: float/cash position of every agent with low-liquidity flags. */
domainRouter.get(
  '/reports/network-liquidity',
  requireRole('SUPERVISOR'),
  ah(async (_req, res) => {
    const rows = await pool.query(
      `SELECT a.code, a.region_code, a.tier, a.currency, a.float_balance, a.cash_balance, a.status,
              (a.float_balance < t.min_float * 3) AS low_float,
              (a.cash_balance < t.max_per_txn) AS low_cash
       FROM agents a JOIN agent_tiers t ON t.tier = a.tier ORDER BY a.region_code, a.code`,
    );
    res.json({ agents: rows });
  }),
);
