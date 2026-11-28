import { emit } from '../sync/engine';
import { agentChange, loadTiers } from '../domain/agents';
import { pool, withTx } from './pool';

/** Placeholder agent network: codes only, no names, phone numbers or locations. */
async function main(): Promise<void> {
  await withTx(async (conn) => {
    for (const [tier, maxTxn, daily, minFloat] of [['BRONZE', 500_00, 2_000_00, 20_00], ['SILVER', 1_500_00, 8_000_00, 50_00], ['GOLD', 5_000_00, 30_000_00, 100_00]] as const) {
      await conn.query('INSERT IGNORE INTO agent_tiers VALUES (?, ?, ?, ?)', [tier, maxTxn, daily, minFloat]);
    }
    const [{ n }] = await conn.query('SELECT COUNT(*) AS n FROM fee_tiers');
    if (Number(n) === 0) {
      // Illustrative tariff, USD minor units.
      const fees = [
        ['CASH_OUT', 1_00, 20_00, 25, 150], ['CASH_OUT', 20_01, 100_00, 1_00, 120], ['CASH_OUT', 100_01, 500_00, 3_50, 100], ['CASH_OUT', 500_01, 5_000_00, 10_00, 80],
        ['CASH_IN', 1_00, 5_000_00, 0, 40],
      ] as const;
      for (const [type, min, max, fee, bps] of fees) {
        await conn.query('INSERT INTO fee_tiers (currency, txn_type, min_amount, max_amount, fee, commission_bps) VALUES (?, ?, ?, ?, ?, ?)', ['USD', type, min, max, fee, bps]);
      }
    }
    const tiers = await loadTiers(conn, 'USD');
    await emit(conn, [{ entity: 'tariff', id: 'USD', data: { id: 'USD', currency: 'USD', tiers } }]);

    for (let i = 1; i <= 6; i++) {
      const code = `AGT_${String(i).padStart(4, '0')}`;
      const tier = (['BRONZE', 'SILVER', 'GOLD'] as const)[i % 3]!;
      await conn.query(
        'INSERT IGNORE INTO agents (code, label, tier, region_code, currency, float_balance, cash_balance) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [code, `AGENT_OUTLET_${String(i).padStart(4, '0')}`, tier, `REGION_${(i % 2) + 1}`, 'USD', 1_000_00 * i, 500_00 * i],
      );
      const [a] = await conn.query('SELECT a.*, t.max_per_txn, t.daily_volume, t.min_float FROM agents a JOIN agent_tiers t ON t.tier = a.tier WHERE a.code = ?', [code]);
      await emit(conn, [agentChange(a)]);
    }
  });
  console.log('Seed complete.');
  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
