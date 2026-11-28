import { useLiveQuery } from 'dexie-react-hooks';
import { provisionalBalances } from '../db/local';
import { useSession } from '../sync/session';

export function useAgent() {
  const { scope } = useSession();
  const code = scope.split(',')[0] || 'AGT_0001';
  const data = useLiveQuery(() => provisionalBalances(code), [code]);
  return { code, ...data, currency: data?.agent?.currency ?? 'USD' };
}
