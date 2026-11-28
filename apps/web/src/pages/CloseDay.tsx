import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { closeDay, DENOMINATIONS, formatMinor } from '@agentfloat/shared';
import { Card, Stat } from '../components/ui';
import { db } from '../db/local';
import { useAgent } from '../hooks/useAgent';
import { syncManager } from '../sync/manager';

export function CloseDay() {
  const { code, balances, pendingCount, currency } = useAgent();
  const today = new Date().toISOString().slice(0, 10);
  const existing = useLiveQuery(() => db.closures.where('[agentCode+businessDate]').equals([code, today]).first(), [code, today]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const result = closeDay(balances?.cash ?? 0, counts);
  const fmt = (n: number) => formatMinor(n, currency);

  const submit = async () => {
    if (!confirm('Close today? No more transactions can be posted for this business day.')) return;
    const id = crypto.randomUUID();
    await db.transaction('rw', db.closures, db.outbox, async () => {
      await db.closures.put({ id, agentCode: code, businessDate: today, ...result, _pending: 1 });
      await syncManager.enqueue('closure', 'submit', { id, agentCode: code, businessDate: today, denominations: counts }, { table: 'closures', id });
    });
  };

  if (existing) {
    return (
      <Card title={`Day ${today} closed`}>
        <div className="grid">
          <Stat label="Expected" value={fmt(existing.expected)} />
          <Stat label="Counted" value={fmt(existing.counted)} />
          <Stat label="Variance" value={fmt(existing.variance)} tone={existing.status === 'BALANCED' ? 'ok' : 'danger'} />
        </div>
      </Card>
    );
  }

  return (
    <Card title="Count your cash drawer">
      {pendingCount ? <p className="error">Sync your {pendingCount} pending transaction(s) before closing the day.</p> : null}
      <table>
        <tbody>
          {DENOMINATIONS[currency].map((d) => (
            <tr key={d}>
              <td>{fmt(d)}</td>
              <td className="num">
                <input type="number" min={0} inputMode="numeric" value={counts[d] ?? ''} onChange={(e) => setCounts({ ...counts, [d]: Math.max(0, Number(e.target.value)) })} style={{ width: '6rem', textAlign: 'right' }} />
              </td>
              <td className="num">{fmt(d * (counts[d] ?? 0))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid" style={{ marginTop: '0.75rem' }}>
        <Stat label="Expected" value={fmt(result.expected)} />
        <Stat label="Counted" value={fmt(result.counted)} />
        <Stat label={result.status} value={fmt(result.variance)} tone={result.status === 'BALANCED' ? 'ok' : 'danger'} />
      </div>
      <button className="primary" style={{ width: '100%', marginTop: '0.75rem' }} disabled={!!pendingCount} onClick={() => void submit()}>Submit closure</button>
    </Card>
  );
}
