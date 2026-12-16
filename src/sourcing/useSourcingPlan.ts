import { useCallback, useEffect, useState } from 'react';
import type { ProjectDirectory } from '../precision/projectDirectory';
import type { PartSourcing, SourcingPlan } from '../shops/schema';
import { newSourcing } from '../shops/schema';
import { sourcingStore } from '../shops/store';

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** What the open project needs of the user's shops, saved in the project as it is changed. */
export function useSourcingPlan(openProject: () => Promise<ProjectDirectory>) {
  const [plan, setPlan] = useState<SourcingPlan>({ parts: [] });
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const loaded = await sourcingStore(await openProject()).load();
        if (live) { setPlan(loaded); setStatus('ready'); }
      } catch (cause) {
        if (live) { setProblem(message(cause)); setStatus('unavailable'); }
      }
    })();
    return () => { live = false; };
  }, [openProject]);

  const change = useCallback(async (next: (value: SourcingPlan) => SourcingPlan) => {
    try {
      setPlan(await sourcingStore(await openProject()).change(next));
      setProblem('');
    } catch (cause) {
      setProblem(`Not saved. ${message(cause)}`);
    }
  }, [openProject]);

  const record = useCallback((partId: string): PartSourcing => plan.parts.find(item => item.partId === partId) ?? newSourcing(partId), [plan]);
  const changePart = useCallback((partId: string, patch: Partial<PartSourcing>) => change(value => {
    const current = value.parts.find(item => item.partId === partId);
    const next = { ...current ?? newSourcing(partId), ...patch };
    return { ...value, parts: current ? value.parts.map(item => item.partId === partId ? next : item) : [...value.parts, next] };
  }), [change]);

  return { plan, status, problem, record, change, changePart };
}
export type SourcingChoices = ReturnType<typeof useSourcingPlan>;
