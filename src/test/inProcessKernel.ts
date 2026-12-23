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

/** The in-process kernel, whose answers can be held back. */
export function heldKernel() {
  let release = () => {}, held = Promise.resolve();
  const create = (): GeometryKernel => {
    const kernel = inProcessKernel();
    return { ...kernel, evaluate: async (part, options) => { await held; return kernel.evaluate(part, options); } };
  };
  return { create, hold: () => { held = new Promise<void>(resolve => { release = resolve; }); }, release: () => release() };
}
