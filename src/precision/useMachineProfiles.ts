import { useCallback, useEffect, useState } from 'react';
import type { MachineProfile } from './documents';
import { MachineProfileStore } from './machineProfiles';
import { builtInProfiles } from './processRules';
import type { ProjectDirectory } from './projectDirectory';

export interface MachineProfiles {
  status: 'loading' | 'ready' | 'unavailable';
  /** The user's own. */
  own: MachineProfile[];
  /** Built-in and own, for choosing from. */
  all: MachineProfile[];
  /** Why the saved ones could not be read. */
  problem: string;
  save: (profile: MachineProfile) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

export function useMachineProfiles(shared: (() => ProjectDirectory) | null): MachineProfiles {
  const [store] = useState(() => shared ? new MachineProfileStore(shared()) : null);
  const [status, setStatus] = useState<MachineProfiles['status']>(store ? 'loading' : 'unavailable');
  const [own, setOwn] = useState<MachineProfile[]>([]);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    store?.list().then(
      profiles => { if (live) { setOwn(profiles); setStatus('ready'); } },
      cause => { if (live) { setProblem(message(cause)); setStatus('unavailable'); } },
    );
    return () => { live = false; };
  }, [store]);

  const save = useCallback(async (profile: MachineProfile) => {
    if (!store) throw Error('Profiles cannot be kept here.');
    setOwn(await store.save(profile));
  }, [store]);
  const remove = useCallback(async (id: string) => {
    if (store) setOwn(await store.remove(id));
  }, [store]);

  return { status, own, all: [...builtInProfiles, ...own], problem, save, remove };
}
