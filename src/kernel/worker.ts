/* The kernel's own thread: OpenCascade loads here on first use and every rebuild
 * runs here, so a slow or crashing operation never takes the window with it. */
import { OcctKernel } from 'occt-wasm';
import createModule from 'occt-wasm/dist/occt-wasm.js';
import wasmUrl from 'occt-wasm/dist/occt-wasm.wasm?url';
import { evaluateAssembly } from './assembly';
import { evaluatePart, type BuiltSolids } from './evaluate';
import type { KernelRequest, KernelResponse } from './types';

let kernel: Promise<{ instance: OcctKernel; loadMs: number }> | null = null;
/** The solids this worker has built, so a print file does not build its part again. */
const built: BuiltSolids = new Map();
const load = () => {
  if (!kernel) {
    const started = performance.now();
    kernel = OcctKernel.init({ createModule, wasm: wasmUrl }).then(instance => ({ instance, loadMs: performance.now() - started }));
    kernel.catch(() => { kernel = null; }); // the next request tries again
  }
  return kernel;
};
const send = (response: KernelResponse, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(response, transfer);

self.onmessage = async ({ data }: MessageEvent<KernelRequest>) => {
  try {
    const { instance, loadMs } = await load();
    const started = performance.now();
    if ('assembly' in data) {
      const assembly = evaluateAssembly(instance, data.assembly, data.options);
      send({ id: data.id, ok: true, assembly, loadMs, evaluateMs: performance.now() - started },
        [...assembly.overlaps, ...assembly.wireHits ?? []].flatMap(found => [found.positions.buffer, found.indices.buffer]));
      return;
    }
    const evaluation = data.part ? evaluatePart(instance, data.part, data, built) : null;
    const solid = evaluation?.solid;
    send({ id: data.id, ok: true, evaluation, loadMs, evaluateMs: performance.now() - started },
      solid ? [solid.positions.buffer, solid.normals.buffer, solid.indices.buffer] : []);
  } catch (cause) {
    send({ id: data.id, ok: false, message: cause instanceof Error ? cause.message : String(cause) });
  }
};
