/* The suit the standard works out for a design, worked after the view has drawn so the panel says it is working first: a
 * whole-body suit takes several seconds. */
import { useEffect, useMemo, useState } from 'react';
import { attempt } from '../measure/StandardShell';
import { isSuitWorked, keyOf, suitFor } from './progress';
import type { SuitInputs } from './standard';
import { bodyFor } from './worn';

export function useSuitStandard(inputs: SuitInputs | null) {
  const key = useMemo(() => inputs ? keyOf(inputs) : null, [inputs]);
  const [failed, setFailed] = useState<{ key: string; problem: string } | null>(null);
  const [, setWorked] = useState(0);
  const ready = key !== null && isSuitWorked(key);
  useEffect(() => {
    if (!inputs || !key || ready) return;
    // Long enough for the panel to say it is working before the work holds up the page.
    const timer = setTimeout(() => {
      // The body it is drawn on is worked with it, so the view does not wait a second time.
      const result = attempt(() => bodyFor(suitFor(inputs, key)));
      if (result.problem) setFailed({ key, problem: result.problem });
      setWorked(count => count + 1);
    }, 30);
    return () => clearTimeout(timer);
  }, [key, ready]); // eslint-disable-line react-hooks/exhaustive-deps -- the key stands for the inputs: the same inputs under another object are the same work.
  const problem = failed && failed.key === key ? failed.problem : '';
  return { design: inputs && key && ready ? suitFor(inputs, key) : null, problem, working: Boolean(inputs && !ready && !problem) };
}
