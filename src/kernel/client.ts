/* The renderer's side of the kernel worker. Requests are matched by id; a worker
 * that dies or hangs is discarded and the next request starts a fresh one.
 * The worker answers one request at a time, so it is given one at a time, in the order asked: each time limit then
 * runs from when the worker starts on that request, not while it waits behind other parts' builds, which on a slow
 * computer can together take longer than one limit. */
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
/** The hand assist's forearm piece, with a lane and a coil pocket cut for each finger, takes about 16 s on a laptop and
 * about twice that on a CI runner. */
export const EVALUATE_TIMEOUT_MS = 90_000;
/** Every pair of parts is compared, each on exact geometry. */
const ASSEMBLY_TIMEOUT_MS = 120_000;
const UNSUPPORTED = 'This browser cannot run the geometry kernel.';

export function createWorkerKernel(spawn: () => Worker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })): GeometryKernel {
  let worker: Worker | null = null;
  let loading: Promise<void> | null = null;
  let nextId = 0;
  /** Requests not answered yet, in the order asked; only the first is with the worker. */
  const pending = new Map<number, { start: () => void; settle: (response: KernelResponse) => void }>();
  let started: number | null = null;

  const startNext = () => {
    if (started !== null) return;
    const first = pending.entries().next();
    if (first.done) return;
    started = first.value[0];
    first.value[1].start();
  };

  const stop = (message: string) => {
    worker?.terminate();
    worker = null;
    loading = null;
    started = null;
    // Emptied first, so that settling one does not start the next on the stopped worker.
    const unanswered = [...pending];
    pending.clear();
    for (const [id, { settle }] of unanswered) settle({ id, ok: false, message });
  };

  const request = (body: Omit<KernelRequest, 'id'>, timeoutMs: number) => new Promise<Extract<KernelResponse, { ok: true }>>((resolve, reject) => {
    if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined') {
      reject(Error(UNSUPPORTED));
      return;
    }
    if (!worker) {
      worker = spawn();
      worker.onmessage = ({ data }: MessageEvent<KernelResponse>) => pending.get(data.id)?.settle(data);
      worker.onerror = () => stop('The geometry kernel stopped unexpectedly.');
    }
    const to = worker;
    const id = ++nextId;
    let timer: ReturnType<typeof setTimeout> | undefined;
    pending.set(id, {
      start: () => {
        timer = setTimeout(() => stop('The geometry kernel took too long and was restarted.'), timeoutMs);
        to.postMessage({ id, ...body } as KernelRequest);
      },
      settle: response => {
        clearTimeout(timer);
        pending.delete(id);
        if (started === id) started = null;
        if (response.ok) resolve(response);
        else reject(Error(response.message));
        startNext();
      },
    });
    startNext();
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

  return {
    load,
    // A print mesh asked while its part is being rebuilt is given to the worker after that build, and reads the solid
    // the build left there.
    evaluate: async (part, options) => {
      await load();
      const response = await request({ part, ...options }, EVALUATE_TIMEOUT_MS);
      return ('evaluation' in response ? response.evaluation : null)!;
    },
    evaluateAssembly: async (components, options) => {
      await load();
      const response = await request({ assembly: components, options }, ASSEMBLY_TIMEOUT_MS);
      if (!('assembly' in response)) throw Error('The geometry kernel answered with something else.');
      return response.assembly;
    },
    dispose: () => stop('The workspace closed.'),
  };
}
