// @vitest-environment node
/* A print file is meshed from the solid its part's rebuild already made, in the real kernel. */
import { OcctKernel } from 'occt-wasm';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { piece } from '../measure/cuffTestSupport';
import { meshTolerance } from '../print/printFile';
import { createWorkerKernel } from './client';
import { evaluatePart, type BuiltSolids } from './evaluate';
import { kernelPart, type KernelRequest, type KernelResponse } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A worker that does what `worker.ts` does, one request at a time, and notes the order of things. */
function worker(log: string[]) {
  const built: BuiltSolids = new Map();
  const port = {
    onmessage: null as ((event: { data: KernelResponse }) => void) | null,
    onerror: null,
    terminate() {},
    postMessage(request: KernelRequest) {
      const name = !('part' in request) || !request.part ? null : request.tolerance ? 'print' : 'rebuild';
      if (name) log.push(`asked ${name}`);
      setTimeout(() => {
        // Every cuff is built by lofting its sections, so a loft is a build.
        const lofts = vi.spyOn(kernel, 'loftWithHistory');
        const evaluation = 'part' in request && request.part ? evaluatePart(kernel, request.part, request, built) : null;
        if (name) log.push(`answered ${name}, ${lofts.mock.calls.length ? 'built' : 'not built'}`);
        lofts.mockRestore();
        port.onmessage?.({ data: { id: request.id, ok: true, evaluation, loadMs: 0, evaluateMs: 0 } });
      });
    },
  };
  return port as unknown as Worker;
}

// Each test builds a cuff in the real kernel once or twice, several seconds a build and more on a busy runner.
describe('a print file of a part already being built', { timeout: 60_000 }, () => {
  it('of a full-length cuff saved straight after it is opened waits for that build and only meshes it', async () => {
    vi.stubGlobal('Worker', class {});
    const log: string[] = [];
    const client = createWorkerKernel(() => worker(log));
    const shell = piece('shell');
    const rebuilt = client.evaluate(kernelPart(shell));
    const printed = client.evaluate(kernelPart(shell), { tolerance: meshTolerance(shell) });
    const [{ solid: shown }, { solid: meshed }] = await Promise.all([rebuilt, printed]);
    expect(log).toEqual(['asked rebuild', 'answered rebuild, built', 'asked print', 'answered print, not built']);
    expect(meshed!.indices.length).toBeGreaterThan(shown!.indices.length);
    expect(meshed!.volumeMm3).toBe(shown!.volumeMm3);
  });

  it('is the same as one built from the features', () => {
    // A shorter cuff, so there are fewer vents to cut.
    const shell = piece('shell', { toMm: 105 }), part = kernelPart(shell), tolerance = meshTolerance(shell);
    const fresh = evaluatePart(kernel, part, { tolerance });
    const built: BuiltSolids = new Map();
    evaluatePart(kernel, part, {}, built);
    const lofts = vi.spyOn(kernel, 'loftWithHistory');
    const reused = evaluatePart(kernel, part, { tolerance }, built);
    expect(lofts).not.toHaveBeenCalled();
    // Compared by number, since a normal along an axis may come back as -0.
    for (const array of ['positions', 'normals', 'indices'] as const) {
      const [from, to] = [reused.solid![array], fresh.solid![array]];
      expect(from.length === to.length && from.every((value, i) => value === to[i]), array).toBe(true);
    }
    const rest = ({ solid, ...evaluation }: typeof fresh) => ({ ...evaluation, solid: { ...solid!, positions: null, normals: null, indices: null } });
    expect(rest(reused)).toEqual(rest(fresh));
  });
});
