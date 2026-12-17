/* The real kernel without its worker, for tests that drive the workspace. */
import { OcctKernel } from 'occt-wasm';
import type { GeometryKernel } from '../kernel/client';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';

let shared: Promise<OcctKernel> | null = null;
export function inProcessKernel(): GeometryKernel {
  shared ??= OcctKernel.init();
  return {
    load: async () => { await shared; },
    evaluate: async (part, options) => evaluatePart(await shared!, structuredClone(part), options),
    evaluateAssembly: async (components, options) => evaluateAssembly(await shared!, structuredClone(components), options),
    dispose() {},
  };
}
