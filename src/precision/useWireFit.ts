import { useCallback, useState } from 'react';
import type { WireState } from '../checks/types';
import type { AssemblyDocument } from './documents';
import type { Rebuilt } from './partSolid';
import { checkWires, wireFingerprint, type WireFitResult, type WireKernel } from './wireFit';

/** Where each assembly's cables stand against its parts this session, by document id. A result is of the
 * assembly and wiring as they stood, so it is kept with what they were and read against what they are now. */
export function useWireFit(kernel: WireKernel, rebuilt: Rebuilt) {
  const [runs, setRuns] = useState<ReadonlyMap<string, WireFitResult>>(() => new Map());
  const [working, setWorking] = useState<ReadonlyMap<string, true | string>>(() => new Map());

  const check = useCallback(async (assembly: AssemblyDocument): Promise<WireFitResult | null> => {
    const note = (value: true | string | null) => setWorking(current => {
      const next = new Map(current);
      if (value === null) next.delete(assembly.id); else next.set(assembly.id, value);
      return next;
    });
    note(true);
    try {
      const result = await checkWires(kernel, assembly, rebuilt);
      setRuns(current => new Map(current).set(assembly.id, result));
      note(null);
      return result;
    } catch (cause) {
      // Said against the wiring it was asked of, so changing it asks again.
      note(`${wireFingerprint(assembly)}\n${cause instanceof Error ? cause.message : String(cause)}`);
      return null;
    }
  }, [kernel, rebuilt]);

  /** How the open assembly's cables stand, for the checks. */
  const stateOf = (assembly: AssemblyDocument): WireState => {
    const busy = working.get(assembly.id), current = wireFingerprint(assembly);
    const failed = typeof busy === 'string' && busy.startsWith(`${current}\n`) ? busy.slice(current.length + 1) : null;
    return { current, run: runs.get(assembly.id), running: busy === true, error: failed };
  };
  return { runs, check, stateOf };
}
export type WireFit = ReturnType<typeof useWireFit>;
