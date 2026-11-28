import type { Table } from 'dexie';
import { applyTxn, type Balances, type CurrencyCode, type FeeTier, type TxnType } from '@agentfloat/shared';
import { BASE_STORES, BaseDb, type Pending } from './base';

export interface Agent {
  id: string;
  code: string;
  label: string;
  tier: string;
  regionCode: string;
  currency: CurrencyCode;
  float: number;
  cash: number;
  commissionAccrued: number;
  status: 'ACTIVE' | 'SUSPENDED';
  maxPerTxn: number;
  dailyVolume: number;
  minFloat: number;
}
export interface Txn extends Pending {
  id: string;
  agentCode: string;
  type: TxnType;
  amount: number;
  fee: number;
  commission: number;
  currency: CurrencyCode;
  walletRef: string | null;
  capturedAt: string;
  businessDate: string;
  status: 'POSTED' | 'PENDING';
}
export interface Closure extends Pending {
  id: string;
  agentCode: string;
  businessDate: string;
  expected: number;
  counted: number;
  variance: number;
  status: 'BALANCED' | 'SHORT' | 'OVER';
}
export interface Tariff { id: string; currency: CurrencyCode; tiers: FeeTier[] }

class AgentDb extends BaseDb {
  declare agents: Table<Agent, string>;
  declare txns: Table<Txn, string>;
  declare closures: Table<Closure, string>;
  declare tariffs: Table<Tariff, string>;

  constructor() {
    super('agent-float');
    this.version(1).stores({
      ...BASE_STORES,
      agents: 'id',
      txns: 'id, agentCode, businessDate, capturedAt, [agentCode+businessDate]',
      closures: 'id, [agentCode+businessDate]',
      tariffs: 'id',
    });
  }
}

export const db = new AgentDb();

export const ENTITY_TABLES: Record<string, string> = {
  agent: 'agents',
  txn: 'txns',
  closure: 'closures',
  tariff: 'tariffs',
};

/** Server-confirmed balances plus every not-yet-synced local transaction. */
export async function provisionalBalances(agentCode: string): Promise<{ agent?: Agent; balances: Balances; pendingCount: number }> {
  const agent = await db.agents.get(agentCode);
  const pending = (await db.txns.where('agentCode').equals(agentCode).toArray()).filter((t) => t._pending).sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
  let balances: Balances = { float: agent?.float ?? 0, cash: agent?.cash ?? 0 };
  for (const t of pending) balances = applyTxn(balances, t.type, t.amount, t.fee);
  return { agent, balances, pendingCount: pending.length };
}

export async function volumeOn(agentCode: string, date: string): Promise<number> {
  const txns = await db.txns.where('[agentCode+businessDate]').equals([agentCode, date]).toArray();
  return txns.filter((t) => t.type === 'CASH_IN' || t.type === 'CASH_OUT').reduce((a, t) => a + t.amount, 0);
}
