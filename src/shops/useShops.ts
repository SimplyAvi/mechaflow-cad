import { useCallback, useEffect, useState } from 'react';
import type { ProjectDirectory } from '../precision/projectDirectory';
import type { ShopDirectory } from './schema';
import { shopStore } from './store';

export interface Shops extends ShopDirectory {
  status: 'loading' | 'ready' | 'unavailable';
  /** Why the saved ones could not be read. */
  problem: string;
  change: (change: (directory: ShopDirectory) => ShopDirectory) => Promise<void>;
}

/** The workspace's shops, read afresh by whoever shows them, and again for a new `revision`. */
export function useShops(shared: (() => ProjectDirectory) | null, revision = 0): Shops {
  const [store] = useState(() => shared ? shopStore(shared()) : null);
  const [status, setStatus] = useState<Shops['status']>(store ? 'loading' : 'unavailable');
  const [directory, setDirectory] = useState<ShopDirectory>({ location: null, shops: [] });
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    store?.load().then(
      value => { if (live) { setDirectory(value); setStatus('ready'); } },
      cause => { if (live) { setProblem(cause instanceof Error ? cause.message : String(cause)); setStatus('unavailable'); } },
    );
    return () => { live = false; };
  }, [store, revision]);

  const change = useCallback(async (next: (value: ShopDirectory) => ShopDirectory) => {
    if (!store) throw Error('Shops cannot be kept here.');
    setDirectory(await store.change(next));
  }, [store]);

  return { ...directory, status, problem, change };
}
