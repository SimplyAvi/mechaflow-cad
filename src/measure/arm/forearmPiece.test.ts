// @vitest-environment node
/* The captain's hand rule: the hand assist's forearm piece is one 3D-printed part. The arm assist builds that piece on its
 * turned side shell (docs/arm-assist-standard.md, decision 6), with a strap slot beside each of the shell's edges and the
 * spring housing standing past the back edge: with the real kernel, it still comes out as one solid on a left and a right arm. */
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../../kernel/evaluate';
import type { KernelSolid } from '../../kernel/types';
import type { OcctKernel } from 'occt-wasm';
import { ASSIST_DEFAULTS } from '../hand/assist';
import { loadKernel } from '../../test/sampleArmRun';
import { startingSettings } from '../cuff';
import { standardDesign } from '../hand/standard';
import { arm, measured } from '../hand/standardTestSupport';
import { forearmShelled } from './cuffs';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await loadKernel(); }, 120_000);

/** How many separate lumps a mesh is, where vertices at one place are one vertex. */
function lumps(solid: KernelSolid): number {
  const key = (i: number) => [0, 1, 2].map(axis => Math.round(solid.positions[i * 3 + axis]! * 100)).join(',');
  const parent = new Map<string, string>();
  const find = (a: string): string => { while (parent.get(a) !== a) { parent.set(a, parent.get(parent.get(a)!)!); a = parent.get(a)!; } return a; };
  for (let t = 0; t < solid.indices.length; t += 3) {
    const corners = [0, 1, 2].map(k => key(solid.indices[t + k]!));
    for (const c of corners) if (!parent.has(c)) parent.set(c, c);
    for (const c of corners.slice(1)) parent.set(find(c), find(corners[0]!));
  }
  return new Set([...parent.keys()].map(find)).size;
}

describe('the hand assist forearm piece on the arm assist\'s side shell', { timeout: 300_000 }, () => {
  it.each([['arm-12', 'left'], ['arm-03', 'right']] as const)('is one solid, with the strap slots and the spring housing, on %s (%s)', (id, side) => {
    const reference = measured(arm(id));
    expect(arm(id).side).toBe(side);
    const cuff = forearmShelled(startingSettings(reference), side);
    const piece = standardDesign({ reference, cuff, settings: ASSIST_DEFAULTS }).pieces.find(item => item.name === 'Forearm piece')!;
    const { solid, failure } = evaluatePart(kernel, structuredClone(piece.part));
    expect(failure).toBeNull();
    expect(lumps(solid!)).toBe(1);
    // A strap slot beside each edge of the turned shell, and the slot and cable holes the springs' housing carries.
    const slots = piece.part.features.filter(feature => /^Strap \d+ slot \d$/.test(feature.name));
    expect(slots).toHaveLength(2 * cuff.straps);
    expect(piece.part.features.some(feature => /cable hole/.test(feature.name))).toBe(true);
  });
});
