import { useEffect, useMemo, useRef, useState } from 'react';
import { kernelPart, type KernelEvaluation, type KernelPart, type KernelSolid } from '../kernel/types';
import { solidToCheck, type CheckedSolid } from '../precision/findings';
import { needsKernel } from '../precision/partSolid';
import { kernelKey } from '../precision/useKernel';
import type { PartDocument } from '../precision/documents';
import { matchProblem, matchShops, type Matches } from '../shops/match';
import type { Coordinates, Handover, PartSourcing, Shop } from '../shops/schema';

export type PartState =
  | { state: 'building' }
  | { state: 'problem'; problem: string }
  | { state: 'matched'; matches: Matches };

export interface MatchRow { key: string; part: PartDocument; requirement: PartSourcing & { quantity: number } }

const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

/** A part's solid to check against machines, or why there is none. */
async function solidOf(part: PartDocument, evaluate: (part: KernelPart) => Promise<KernelEvaluation>): Promise<CheckedSolid> {
  const base = part.features.find(feature => feature.id === part.body?.featureId);
  let built: { solid: KernelSolid; revision: string } | null = null;
  if (base?.kind === 'extrude' || (base && needsKernel(part))) {
    const result = await evaluate(kernelPart(part));
    if (!result.solid || result.failure) throw Error(`${part.name} does not rebuild${result.failure ? `: ${result.failure.message}` : '.'}`);
    built = { solid: result.solid, revision: kernelKey(kernelPart(part)) };
  }
  const solid = solidToCheck(part, () => built);
  if ('problem' in solid) throw Error(solid.problem);
  if ('building' in solid) throw Error('This part’s solid cannot be built.');
  return solid;
}

/** Each part matched to the shops, one part at a time after the screen has been drawn,
 * since checking a solid against a machine's limits casts many rays. */
export function useMatches(rows: MatchRow[], shops: Shop[], location: Coordinates | null, today: string,
  evaluate: (part: KernelPart) => Promise<KernelEvaluation>, handover: Handover = 'deliver'): Map<string, PartState> {
  const shopsKey = useMemo(() => JSON.stringify([shops, location, today, handover]), [shops, location, today, handover]);
  const keys = rows.map(row => JSON.stringify([row.part.id, row.part.features, row.part.manufacturing, row.part.material?.materialId, row.part.source, row.requirement]));
  const [results, setResults] = useState<{ shopsKey: string; map: Map<string, PartState> }>({ shopsKey, map: new Map() });
  const solids = useRef(new Map<string, Promise<CheckedSolid>>());
  const current = results.shopsKey === shopsKey ? results.map : null;
  const next = keys.findIndex(key => !current?.has(key));
  const wanted = next < 0 ? null : keys[next];

  useEffect(() => {
    if (wanted === null) return;
    let live = true;
    const row = rows[next];
    const record = (state: PartState) => {
      if (live) setResults(value => ({ shopsKey, map: new Map(value.shopsKey === shopsKey ? value.map : []).set(wanted, state) }));
    };
    const timer = setTimeout(() => {
      void (async () => {
        const problem = matchProblem(row.part);
        if (problem) return record({ state: 'problem', problem });
        const solidKey = kernelKey(kernelPart(row.part));
        let solid = solids.current.get(solidKey);
        if (!solid) {
          solid = solidOf(row.part, evaluate);
          solids.current.set(solidKey, solid);
          // A kernel that would not start is asked again next time.
          solid.catch(() => solids.current.delete(solidKey));
        }
        const built = await solid;
        if (live) record({ state: 'matched', matches: matchShops({ part: row.part, solid: built, requirement: row.requirement, location, today, handover }, shops) });
      })().catch(cause => record({ state: 'problem', problem: message(cause) }));
    }, 0);
    return () => { live = false; clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by what the match reads.
  }, [wanted, shopsKey]);

  return new Map(rows.map((row, index) => [row.key, current?.get(keys[index]) ?? { state: 'building' }]));
}
