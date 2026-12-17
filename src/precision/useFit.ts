import { useCallback, useState } from 'react';
import type { FitState } from '../checks/types';
import { checkFit, fitFingerprint, type FitKernel, type FitResult } from './fit';
import type { AssemblyDocument } from './documents';
import type { Rebuilt } from './partSolid';

/** Whether an assembly's fit has been checked, and whether that still holds. */
export type FitStanding = 'pass' | 'fail' | 'not-checked' | 'out-of-date';
export function fitStanding(assembly: AssemblyDocument, run: FitResult | undefined): FitStanding {
  if (!run) return 'not-checked';
  if (run.fingerprint !== fitFingerprint(assembly)) return 'out-of-date';
  return run.findings.length ? 'fail' : run.unbuilt.length || run.unjudged.length ? 'not-checked' : 'pass';
}

/** The fit of each assembly worked out this session, by document id. A result is of the assembly
 * as it stood, so it is kept with what it was and read against what the assembly is now. */
export function useFit(kernel: FitKernel, rebuilt: Rebuilt) {
  const [runs, setRuns] = useState<ReadonlyMap<string, FitResult>>(() => new Map());
  const [working, setWorking] = useState<ReadonlyMap<string, true | string>>(() => new Map());

  const check = useCallback(async (assembly: AssemblyDocument): Promise<FitResult | null> => {
    const note = (value: true | string | null) => setWorking(current => {
      const next = new Map(current);
      if (value === null) next.delete(assembly.id); else next.set(assembly.id, value);
      return next;
    });
    note(true);
    try {
      const result = await checkFit(kernel, assembly, rebuilt);
      setRuns(current => new Map(current).set(assembly.id, result));
      note(null);
      return result;
    } catch (cause) {
      note(cause instanceof Error ? cause.message : String(cause));
      return null;
    }
  }, [kernel, rebuilt]);

  /** How the open assembly stands, for the checks. */
  const stateOf = (assembly: AssemblyDocument): FitState => {
    const busy = working.get(assembly.id);
    return { current: fitFingerprint(assembly), run: runs.get(assembly.id), running: busy === true, error: typeof busy === 'string' ? busy : null };
  };
  return { runs, check, stateOf };
}
export type Fit = ReturnType<typeof useFit>;
