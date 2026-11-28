import { useLiveQuery } from 'dexie-react-hooks';
import { Link } from 'react-router-dom';
import { formatMinor } from '@agentfloat/shared';
import { Card, Stat } from '../components/ui';
import { db } from '../db/local';
import { useAgent } from '../hooks/useAgent';

export function Home() {
  const { code, agent, balances, pendingCount, currency } = useAgent();
  const today = new Date().toISOString().slice(0, 10);
  const stats = useLiveQuery(async () => {
    const t = await db.txns.where('[agentCode+businessDate]').equals([code, today]).toArray();
    return { count: t.length, commission: t.reduce((a, x) => a + x.commission, 0) };
  }, [code, today]);
  const fmt = (n: number) => formatMinor(n, currency);
  const lowFloat = agent && balances && balances.float < agent.minFloat * 3;

  return (
    <>
      <Card title={`${code}${agent ? ' · ' + agent.tier : ''}`}>
        <div className="grid">
          <Stat label="E-float" value={fmt(balances?.float ?? 0)} tone={lowFloat ? 'warn' : undefined} />
          <Stat label="Cash in drawer" value={fmt(balances?.cash ?? 0)} />
          <Stat label="Today's txns" value={stats?.count ?? 0} />
          <Stat label="Commission today" value={fmt(stats?.commission ?? 0)} tone="ok" />
        </div>
        {pendingCount ? <p className="muted">Includes {pendingCount} provisional transaction(s) waiting to sync.</p> : null}
        {agent?.status === 'SUSPENDED' && <p className="error">This agent is suspended. Contact your supervisor.</p>}
        {lowFloat && <p className="error">Low e-float: top up before serving more cash-in customers.</p>}
      </Card>
      <div className="grid">
        <Link to="/transact/CASH_IN"><button className="primary" style={{ width: '100%' }}>Cash in</button></Link>
        <Link to="/transact/CASH_OUT"><button className="primary" style={{ width: '100%' }}>Cash out</button></Link>
        <Link to="/transact/FLOAT_TOPUP"><button style={{ width: '100%' }}>Top up float</button></Link>
        <Link to="/transact/FLOAT_RETURN"><button style={{ width: '100%' }}>Return float</button></Link>
      </div>
    </>
  );
}
