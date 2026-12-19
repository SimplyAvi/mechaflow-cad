import { useEffect, useMemo, useRef, useState } from 'react';
import { createWorkerKernel, type GeometryKernel } from '../kernel/client';
import type { AssemblyComponent, AssemblyEvaluation, AssemblyOptions, KernelEvaluation, KernelPart, MeshTolerance } from '../kernel/types';

/** A part to rebuild, and whose picture it replaces while it is being rebuilt. */
export interface KernelJob { id: string; part: KernelPart }
/** A part's rebuild: under way, done, or impossible because the kernel failed.
 * While under way, `previous` is what `id` showed last. */
export type Rebuild =
  | { status: 'building'; previous?: KernelEvaluation }
  | { status: 'ready'; evaluation: KernelEvaluation }
  | { status: 'unavailable'; message: string };

/** How many rebuilds are kept besides those asked for now. */
const CACHE_LIMIT = 24;
export const kernelKey = (part: KernelPart): string => JSON.stringify(part);

/** Rebuilds for the given parts, cached by their features. The kernel is only
 * downloaded once something asks for it. */
export function useKernel(jobs: KernelJob[], create: () => GeometryKernel = createWorkerKernel) {
  const kernel = useRef<GeometryKernel | null>(null);
  const [factory] = useState(() => create);
  const get = () => kernel.current ??= factory();
  const [results, setResults] = useState<ReadonlyMap<string, Rebuild>>(() => new Map());
  const requested = useRef(new Set<string>());
  const inUse = useRef(new Set<string>());
  const [attempt, setAttempt] = useState(0);

  const keys = jobs.map(job => kernelKey(job.part));
  const wanted = JSON.stringify(keys);

  const [last, setLast] = useState<ReadonlyMap<string, KernelEvaluation>>(() => new Map());
  const stale = jobs.flatMap((job, i) => {
    const result = results.get(keys[i]);
    return result?.status === 'ready' && last.get(job.id) !== result.evaluation ? [[job.id, result.evaluation] as const] : [];
  });
  if (stale.length) setLast(current => new Map([...current, ...stale]));

  useEffect(() => () => {
    kernel.current?.dispose();
    kernel.current = null;
    requested.current.clear();
  }, []);

  const record = (key: string, result: Rebuild) => setResults(current => {
    const next = new Map(current);
    next.delete(key);
    next.set(key, result);
    for (const old of [...next.keys()].filter(item => !inUse.current.has(item)).slice(0, -CACHE_LIMIT)) {
      next.delete(old);
      requested.current.delete(old);
    }
    return next;
  });

  useEffect(() => {
    inUse.current = new Set(JSON.parse(wanted) as string[]);
    for (const key of inUse.current) {
      if (requested.current.has(key)) continue;
      requested.current.add(key);
      const owner = get();
      owner.evaluate(JSON.parse(key) as KernelPart).then(
        evaluation => { if (kernel.current === owner) record(key, { status: 'ready', evaluation }); },
        (cause: unknown) => { if (kernel.current === owner) record(key, { status: 'unavailable', message: cause instanceof Error ? cause.message : String(cause) }); },
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the features, not the array identity.
  }, [wanted, attempt]);

  const rebuild = ({ id, part }: KernelJob): Rebuild => results.get(kernelKey(part)) ?? { status: 'building', previous: last.get(id) };

  return useMemo(() => ({
    rebuild,
    /** The solid with its BREP text, built fresh for a solver. Not cached: the text is large. */
    exportSolid: (part: KernelPart): Promise<KernelEvaluation> => get().evaluate(part, { brep: true }),
    /** The solid meshed to a printer's tolerance, built fresh and not cached. */
    meshSolid: (part: KernelPart, tolerance: MeshTolerance): Promise<KernelEvaluation> => get().evaluate(part, { tolerance }),
    /** The solid with its projected views, built fresh for a drawing. */
    drawSolid: (part: KernelPart): Promise<KernelEvaluation> => get().evaluate(part, { drawing: true }),
    /** The solid with its views and its STEP file, built fresh for a quote packet. */
    packetSolid: (part: KernelPart): Promise<KernelEvaluation> => get().evaluate(part, { drawing: true, step: true }),
    /** An assembly built where its parts stand, compared or written out as one STEP file. Built fresh, not cached. */
    evaluateAssembly: (components: AssemblyComponent[], options: AssemblyOptions): Promise<AssemblyEvaluation> => get().evaluateAssembly(components, options),
    /** Check a candidate before it is applied to a document. */
    async check(part: KernelPart): Promise<KernelEvaluation> {
      const evaluation = await get().evaluate(part);
      const key = kernelKey(part);
      requested.current.add(key);
      record(key, { status: 'ready', evaluation });
      return evaluation;
    },
    retry() {
      setResults(current => {
        const next = new Map(current);
        for (const [key, result] of next) {
          if (result.status !== 'unavailable') continue;
          next.delete(key);
          requested.current.delete(key);
        }
        return next;
      });
      setAttempt(value => value + 1);
    },
  // eslint-disable-next-line react-hooks/exhaustive-deps -- get and record are stable in effect.
  }), [results, last]);
}
export type Kernel = ReturnType<typeof useKernel>;
