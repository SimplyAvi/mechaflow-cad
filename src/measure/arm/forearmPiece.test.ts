// @vitest-environment node
/* The captain's hand rule: the hand assist's forearm piece is one 3D-printed part. The arm assist builds that piece on its
 * turned side shell (docs/arm-assist-standard.md, decision 6), with a strap slot beside each of the shell's edges and the
 * spring housing standing past the back edge: with the real kernel, it still comes out as one solid on a left and a right arm. */
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluatePart } from '../../kernel/evaluate';
import type { OcctKernel } from 'occt-wasm';
import { ASSIST_DEFAULTS } from '../hand/assist';
import { loadKernel } from '../../test/sampleArmRun';
import { startingSettings } from '../cuff';
import { standardDesign } from '../hand/standard';
import { arm, measured } from '../hand/standardTestSupport';
import { forearmShelled } from './cuffs';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await loadKernel(); }, 120_000);

describe('the hand assist forearm piece on the arm assist\'s side shell', { timeout: 300_000 }, () => {
  it.each([['arm-12', 'left'], ['arm-03', 'right']] as const)('is one solid, with the strap slots and the spring housing, on %s (%s)', (id, side) => {
    const reference = measured(arm(id));
    expect(arm(id).side).toBe(side);
    const cuff = forearmShelled(startingSettings(reference), side);
    const piece = standardDesign({ reference, cuff, settings: ASSIST_DEFAULTS }).pieces.find(item => item.name === 'Forearm piece')!;
    // The kernel refuses a boss that does not touch the part and a cut that splits it, so a null failure is the one-solid proof.
    const { failure } = evaluatePart(kernel, structuredClone(piece.part));
    expect(failure).toBeNull();
    // A strap slot beside each edge of the turned shell, and the slot and cable holes the springs' housing carries.
    const slots = piece.part.features.filter(feature => /^Strap \d+ slot \d$/.test(feature.name));
    expect(slots).toHaveLength(2 * cuff.straps);
    expect(piece.part.features.some(feature => /cable hole/.test(feature.name))).toBe(true);
  });
});
