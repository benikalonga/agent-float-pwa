import { useLiveQuery } from 'dexie-react-hooks';
import { formatMinor } from '@agentfloat/shared';
import { Card, Empty, PendingTag } from '../components/ui';
import { db } from '../db/local';
import { useAgent } from '../hooks/useAgent';

const SIGN = { CASH_IN: '−', CASH_OUT: '+', FLOAT_TOPUP: '+', FLOAT_RETURN: '−' } as const;

export function History() {
  const { code, currency } = useAgent();
  const txns = useLiveQuery(() => db.txns.where('agentCode').equals(code).reverse().sortBy('capturedAt'), [code], []);
  return (
    <Card title="Transactions">
      {txns.length === 0 && <Empty>No transactions yet.</Empty>}
      <ul className="list">
        {txns.slice(0, 200).map((t) => (
          <li key={t.id}>
            <div>
              <strong>{t.type.replace('_', ' ')}</strong> <PendingTag pending={t._pending} />
              <p className="muted">{new Date(t.capturedAt).toLocaleString()} {t.walletRef ? `· ${t.walletRef.slice(0, 6)}…${t.walletRef.slice(-3)}` : ''}</p>
            </div>
            <div style={{ textAlign: 'right' }}>
              <strong>{SIGN[t.type]} {formatMinor(t.amount, currency)} float</strong>
              {t.fee > 0 && <p className="muted">fee {formatMinor(t.fee, currency)}</p>}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
