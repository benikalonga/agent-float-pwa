import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { checkTxn, formatMinor, priceTxn, TXN_TYPES, walletRefSchema, type TxnType } from '@agentfloat/shared';
import { Card, Field } from '../components/ui';
import { db, volumeOn, type Txn } from '../db/local';
import { useAgent } from '../hooks/useAgent';
import { syncManager } from '../sync/manager';

const TITLES: Record<TxnType, string> = { CASH_IN: 'Cash in', CASH_OUT: 'Cash out', FLOAT_TOPUP: 'Top up e-float', FLOAT_RETURN: 'Return e-float' };
const ENTITY_OP: Record<TxnType, [string, string]> = {
  CASH_IN: ['txn', 'cashIn'], CASH_OUT: ['txn', 'cashOut'], FLOAT_TOPUP: ['float', 'topup'], FLOAT_RETURN: ['float', 'return'],
};

export function Transact() {
  const params = useParams();
  const type = (TXN_TYPES as readonly string[]).includes(params.type ?? '') ? (params.type as TxnType) : 'CASH_IN';
  const nav = useNavigate();
  const { code, agent, balances, currency } = useAgent();
  const tariff = useLiveQuery(() => db.tariffs.get(currency), [currency]);
  const today = new Date().toISOString().slice(0, 10);
  const volume = useLiveQuery(() => volumeOn(code, today), [code, today], 0);
  const [digits, setDigits] = useState('');
  const [walletRef, setWalletRef] = useState('WLT_');
  const [confirming, setConfirming] = useState(false);

  const amount = Number(digits || 0);
  const isCustomer = type === 'CASH_IN' || type === 'CASH_OUT';
  let pricing = { fee: 0, commission: 0 };
  let problem: string | null = null;
  try {
    pricing = amount && tariff ? priceTxn(tariff.tiers, type, amount) : pricing;
  } catch (e) {
    problem = (e as Error).message;
  }
  if (!problem && amount && agent && balances) {
    problem = checkTxn(balances, type, amount, pricing.fee, { maxPerTxn: agent.maxPerTxn, dailyVolume: agent.dailyVolume, minFloat: agent.minFloat }, volume);
  }
  if (!problem && isCustomer && !walletRefSchema.safeParse(walletRef).success) problem = 'Enter the customer wallet reference (WLT_…)';
  if (!agent) problem = 'Agent data not synced yet - connect once to download your profile.';

  const press = (k: string) => {
    setConfirming(false);
    if (k === '⌫') setDigits(digits.slice(0, -1));
    else if (k === 'C') setDigits('');
    else if (digits.length < 10) setDigits((digits + k).replace(/^0+/, ''));
  };

  const submit = async () => {
    const id = crypto.randomUUID();
    const capturedAt = new Date().toISOString();
    const row: Txn = { id, agentCode: code, type, amount, fee: pricing.fee, commission: pricing.commission, currency, walletRef: isCustomer ? walletRef : null, capturedAt, businessDate: capturedAt.slice(0, 10), status: 'PENDING', _pending: 1 };
    const [entity, op] = ENTITY_OP[type];
    await db.transaction('rw', db.txns, db.outbox, async () => {
      await db.txns.put(row);
      await syncManager.enqueue(entity, op, { id, agentCode: code, amount, currency, walletRef: row.walletRef ?? undefined, capturedAt }, { table: 'txns', id });
    });
    nav('/history');
  };

  return (
    <Card title={TITLES[type]}>
      <div className="big-amount">{formatMinor(amount, currency)}</div>
      {isCustomer && (
        <Field label="Customer wallet reference" hint="Opaque token from the customer's app or card - never a phone number">
          <input value={walletRef} onChange={(e) => setWalletRef(e.target.value.toUpperCase())} autoCapitalize="characters" />
        </Field>
      )}
      <div className="keypad" style={{ marginTop: '0.75rem' }}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
          <button key={k} type="button" onClick={() => press(k)}>{k}</button>
        ))}
      </div>
      <div className="grid" style={{ marginTop: '0.75rem' }}>
        <div className="stat"><span>Customer fee</span><strong>{formatMinor(pricing.fee, currency)}</strong></div>
        <div className="stat"><span>Your commission</span><strong>{formatMinor(pricing.commission, currency)}</strong></div>
      </div>
      {type === 'CASH_OUT' && amount > 0 && <p className="muted">Collect the fee of {formatMinor(pricing.fee, currency)} and hand over {formatMinor(amount, currency)}.</p>}
      {problem && amount > 0 && <p className="error">{problem}</p>}
      {!confirming ? (
        <button className="primary" style={{ width: '100%', marginTop: '0.75rem' }} disabled={!amount || !!problem} onClick={() => setConfirming(true)}>Review</button>
      ) : (
        <div className="row" style={{ marginTop: '0.75rem' }}>
          <button onClick={() => setConfirming(false)} style={{ flex: 1 }}>Back</button>
          <button className="primary" onClick={() => void submit()} style={{ flex: 2 }}>Confirm {formatMinor(amount, currency)}</button>
        </div>
      )}
      <p className="muted">Offline transactions are provisional until synced. The server re-checks float, cash and limits and may reject them.</p>
    </Card>
  );
}
