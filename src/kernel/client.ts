/* The renderer's side of the kernel worker. Requests are matched by id; a worker
 * that dies or hangs is discarded and the next request starts a fresh one. */
import type { AssemblyComponent, AssemblyEvaluation, AssemblyOptions, EvaluateOptions, KernelEvaluation, KernelPart, KernelRequest, KernelResponse } from './types';

export interface GeometryKernel {
  /** Download and start the kernel. Safe to call again; rejects if it cannot run. */
  load(): Promise<void>;
  /** `brep` also returns the solid as BREP text, `drawing` its projected views, and
   * `tolerance` meshes it for a print file, finer than for display and without faces or edges. */
  evaluate(part: KernelPart, options?: EvaluateOptions): Promise<KernelEvaluation>;
  /** Build the components where they stand, then compare them or write them out as one STEP file. */
  evaluateAssembly(components: AssemblyComponent[], options: AssemblyOptions): Promise<AssemblyEvaluation>;
  dispose(): void;
}

/** Includes downloading the binary on a slow connection. */
const LOAD_TIMEOUT_MS = 120_000;
export const EVALUATE_TIMEOUT_MS = 30_000;
/** Every pair of parts is compared, each on exact geometry. */
const ASSEMBLY_TIMEOUT_MS = 120_000;
const UNSUPPORTED = 'This browser cannot run the geometry kernel.';

export function createWorkerKernel(spawn: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })): GeometryKernel {
  let worker: Worker | null = null;
  let loading: Promise<void> | null = null;
  let nextId = 0;
  const pending = new Map<number, (response: KernelResponse) => void>();
  /** Rebuilds under way, by part. */
  const rebuilding = new Map<string, Promise<unknown>>();
  let disposed = false;

  const stop = (message: string) => {
    worker?.terminate();
    worker = null;
    loading = null;
    for (const [id, settle] of [...pending]) settle({ id, ok: false, message });
  };

  const request = (body: Omit<KernelRequest, 'id'>, timeoutMs: number) => new Promise<Extract<KernelResponse, { ok: true }>>((resolve, reject) => {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
      reject(Error(UNSUPPORTED));
      return;
    }
    if (!worker) {
      worker = spawn();
      worker.onmessage = ({ data }: MessageEvent<KernelResponse>) => pending.get(data.id)?.(data);
      worker.onerror = () => stop('The geometry kernel stopped unexpectedly.');
    }
    const id = ++nextId;
    const timer = setTimeout(() => stop('The geometry kernel took too long and was restarted.'), timeoutMs);
    pending.set(id, response => {
      clearTimeout(timer);
      pending.delete(id);
      if (response.ok) resolve(response);
      else reject(Error(response.message));
    });
    worker.postMessage({ id, ...body } as KernelRequest);
  });

  const load = () => {
    loading ??= request({ part: null }, LOAD_TIMEOUT_MS).then(() => undefined, (cause: unknown) => {
      stop('The geometry kernel did not start.');
      if (cause instanceof Error && cause.message === UNSUPPORTED) throw cause;
      // Whatever broke while starting, the download is what a person can do something about.
      throw Error('It could not be loaded. Check the connection, then retry.', { cause });
    });
    return loading;
  };

  const evaluate = async (part: KernelPart, options: EvaluateOptions | undefined, key: string) => {
    await load();
    // A print mesh is made from the solid its part's rebuild leaves in the worker, so it is not asked for until that
    // rebuild is done: its time limit then covers the mesh, not the build ahead of it.
    if (options?.tolerance && rebuilding.has(key)) {
      await rebuilding.get(key)!.catch(() => {});
      if (disposed) throw Error('The workspace closed.');
      await load();
    }
    const response = await request({ part, ...options }, EVALUATE_TIMEOUT_MS);
    return ('evaluation' in response ? response.evaluation : null)!;
  };

  return {
    load,
    evaluate: (part, options) => {
      const key = JSON.stringify(part);
      const result = evaluate(part, options, key);
      if (!options) {
        rebuilding.set(key, result);
        const done = () => { if (rebuilding.get(key) === result) rebuilding.delete(key); };
        result.then(done, done);
      }
      return result;
    },
    evaluateAssembly: async (components, options) => {
      await load();
      const response = await request({ assembly: components, options }, ASSEMBLY_TIMEOUT_MS);
      if (!('assembly' in response)) throw Error('The geometry kernel answered with something else.');
      return response.assembly;
    },
    dispose: () => {
      disposed = true;
      stop('The workspace closed.');
    },
  };
}
