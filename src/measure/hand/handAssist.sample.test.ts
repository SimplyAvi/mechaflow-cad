// @vitest-environment node
/// <reference types="node" />
/* The hand assist end to end on three simulated people: the smallest sample arm, a median one and the largest. Each
 * arm is measured from its three drawn photos as the app does it, given its hand's sizes and the forearm cuff, then
 * the hand assist is proposed, every group accepted and every part built by the real kernel. The figures say plainly
 * what passes, and what to change where something does not. Then the cup grab is played: the wrist alone opens and
 * closes the hand, no bone passes through the cup or the table, and the linings come out and go back in. */
import { beforeAll, describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { evaluatePart } from '../../kernel/evaluate';
import { findingsFor } from '../../precision/findings';
import { resolvePart, type AssemblyDocument, type MeasuredReference, type PartDocument, type Proposal } from '../../precision/documents';
import { acceptProposals } from '../../precision/proposals';
import { loadKernel, loadOpenCv, measureSampleArm, proposeSampleCuff } from '../../test/sampleArmRun';
import { CUFF_MATERIALS } from '../cuff';
import { SAMPLE_ARMS, type SampleArm } from '../sample/arms';
import { ASSIST_DEFAULTS, type AssistFigures, type HandAssistSettings } from './assist';
import { FINGERS, type HandModel, type PosedHand, type Segment } from './handShape';
import { assistFor, handAssistPlan, handAssistRecord, proposeHandAssist } from './parts';
import { handScene, posedAssembly, simAt } from './sim';

interface Measured { reference: MeasuredReference; assembly: AssemblyDocument }
const runs = new Map<string, Promise<Measured>>();
/** An arm measured from its photos once, given its hand's sizes and an accepted cuff, however many tests read it. */
function measured(arm: SampleArm): Promise<Measured> {
  const run = runs.get(arm.id) ?? measureSampleArm(arm).then(({ reference }) => {
    reference.hand = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
    return { reference, assembly: proposeSampleCuff(arm, reference).assembly };
  });
  runs.set(arm.id, run);
  return run;
}

/** The hand assist proposed on the arm and every group accepted. */
function accepted(assembly: AssemblyDocument, settings: HandAssistSettings): AssemblyDocument {
  const proposed = proposeHandAssist(assembly, settings);
  const pending = (proposed.proposals as Proposal[]).filter(item => item.status === 'pending');
  return acceptProposals(proposed, pending.map(item => item.id));
}

const failing = (figures: AssistFigures) => figures.checks.filter(check => !check.pass).map(check => check.id);

/** Every bone of the hand as points with a radius, a share of the way along it. */
function bones(model: HandModel, posed: PosedHand): { at: Vector3; radius: number }[] {
  const along = (frame: PosedHand['hand'], { lengthMm, widthMm, depthMm }: Segment) =>
    [0, 0.25, 0.5, 0.75, 1].map(share => ({ at: new Vector3(-share * lengthMm, 0, 0).applyMatrix4(frame), radius: (widthMm + depthMm) / 4 }));
  return [
    ...posed.thumb.flatMap((frame, i) => along(frame, model.thumb.segments[i]!)),
    ...FINGERS.flatMap(finger => posed.fingers[finger].flatMap((frame, i) => along(frame, model.fingers[finger].segments[i]!))),
  ];
}

const HANDS = [
  // The smallest arm: its rings are too small for the default pull; a lighter pull fits them.
  { id: 'arm-01', size: 'small', fails: ['anchor-pressure', 'middle-knuckle-pressure'], fix: { openPullN: 0.8 } },
  { id: 'arm-12', size: 'median', fails: [], fix: {} },
  // The largest: its long fingers open by the default raise, now the cable runs over the skin's own height at each knuckle.
  { id: 'arm-24', size: 'large', fails: [], fix: {} },
] as const;

describe('the hand assist on a small, a median and a large simulated hand', () => {
  beforeAll(async () => { await loadOpenCv(); });

  it.each(HANDS)('$id ($size) is sized from its photos, proposed, accepted and built', async ({ id, fails, fix }) => {
    const arm = SAMPLE_ARMS.find(item => item.id === id)!;
    const { assembly } = await measured(arm);
    const worn = accepted(assembly, ASSIST_DEFAULTS);
    // Every group went in, the linings each their own part, of a washable lining material.
    expect(handAssistPlan(worn, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], moved: [], missing: [] });
    const parts = new Map<string, PartDocument>();
    for (const instance of worn.instances) parts.set(instance.reference.versionId, resolvePart(worn, instance.reference));
    const kinds = [...parts.values()].map(part => handAssistRecord(part)?.piece ?? null);
    expect(new Set(kinds)).toEqual(new Set([null, 'guide-ring', 'anchor-ring', 'thumb-ring', 'ring-lining', 'hand-shell', 'cable-cover', 'hand-lining', 'spring-housing', 'end-cap', 'coil-axle']));
    const linings = [...parts.values()].filter(part => handAssistRecord(part)?.piece.endsWith('lining'));
    expect(linings.length).toBeGreaterThan(FINGERS.length);
    // The cuff liner's material: soft, washable and not harmed by sweat.
    for (const lining of linings) expect(lining.material).toEqual({ materialId: CUFF_MATERIALS.tpu.materialId, name: CUFF_MATERIALS.tpu.name });
    // Nothing is powered: no motor, battery or controller anywhere.
    expect(worn.instances.map(instance => instance.name).join(' ')).not.toMatch(/motor|battery|controller|servo/i);

    // The figures, in plain words, with what fails at the defaults and what fixes it.
    const { figures } = assistFor(worn, ASSIST_DEFAULTS);
    expect(figures.checks.map(check => check.id)).toEqual(expect.arrayContaining(['wrist-reach', 'cable-strength', 'finger-force', 'anchor-pressure', 'steady-pressure']));
    for (const check of figures.checks) expect(check.text).toMatch(/\w+ \w+ \w+/);
    expect(failing(figures)).toEqual(fails);
    expect(figures.perDegreeMm[0]).toBeGreaterThan(0.4);
    expect(figures.needsSensors).toBe(false);
    expect(failing(assistFor(worn, { ...ASSIST_DEFAULTS, ...fix }).figures)).toEqual([]);

    // Every part the kernel builds into a solid. Only the curved pieces, the cuff's and the back-of-hand shell and its
    // lining, need support on a printer; the rings, their linings, the cover and the housing print without.
    const kernel = await loadKernel();
    const supported: string[] = [];
    for (const part of parts.values()) {
      if (part.source.kind === 'library') continue;
      const { solid, failure } = evaluatePart(kernel, structuredClone(part));
      expect(failure?.message ?? null, part.name).toBeNull();
      expect(solid!.positions.length, part.name).toBeGreaterThan(0);
      if (findingsFor(part, { mesh: solid!, faces: solid!.faces }).find(finding => finding.id === 'overhang')?.state !== 'ok') supported.push(part.name);
    }
    expect(supported.sort()).toEqual(['Back-of-hand lining', 'Back-of-hand shell', 'Cuff liner', 'Forearm cuff shell']);
  }, 120_000);

  it.each(HANDS)('$id ($size) opens, grasps and lifts a cup by the wrist alone', async ({ id, fix }) => {
    const arm = SAMPLE_ARMS.find(item => item.id === id)!;
    const settings = { ...ASSIST_DEFAULTS, ...fix };
    const worn = accepted((await measured(arm)).assembly, settings);
    const { layout, tables, figures } = assistFor(worn, settings), { model } = layout;
    const scene = handScene(model, layout, tables, figures, settings);
    expect(scene.steps.map(step => step.id)).toEqual(['worn', 'open', 'reach', 'close', 'lift', 'hold', 'linings']);
    expect(scene.steps[0]!.caption).toMatch(/Nothing is powered/);

    const moment = (stepId: string, share: number) => {
      const step = scene.steps.find(item => item.id === stepId)!;
      return simAt(scene, step.fromS + (step.toS - step.fromS) * share);
    };
    // Stuck closed at rest, open with the wrist up, closed round the cup with it down and still holding it lifted.
    for (const finger of FINGERS) {
      expect(moment('worn', 0.5).pose.closure[finger]).toBeGreaterThan(0.95);
      expect(moment('open', 1).pose.closure[finger]).toBeLessThan(0.05);
      expect(moment('hold', 0.5).pose.closure[finger]).toBeGreaterThan(0.25);
    }
    expect(moment('hold', 0.5).cupAt.z).toBeGreaterThan(50);

    // No bone passes through the cup or the table at any moment.
    for (let t = 0; t < scene.durationS; t += 0.05) {
      const state = simAt(scene, t);
      for (const { at, radius } of bones(model, state.posed)) {
        expect(at.z - radius).toBeGreaterThan(0);
        if (state.step.id === 'linings' || at.z < state.cupAt.z || at.z > state.cupAt.z + scene.cup.heightMm) continue;
        expect(Math.hypot(at.x - state.cupAt.x, at.y - state.cupAt.y) - scene.cup.radiusMm - radius).toBeGreaterThan(-0.05);
      }
    }

    // The linings come out of their pieces and go back in, and the pieces ride the hand they are worn on.
    const out = moment('linings', 0.5), back = moment('linings', 0.999);
    expect(out.liningOutMm.ring).toBeGreaterThan(10);
    expect(back.liningOutMm.ring).toBeLessThan(0.5);
    const lining = worn.instances.find(instance => handAssistRecord(resolvePart(worn, instance.reference))?.piece === 'ring-lining')!;
    const at = (state: typeof out) => posedAssembly(scene, worn, state).instances.find(instance => instance.id === lining.id)!.positionMm;
    expect(Math.hypot(...at(out).map((value, i) => value - at(back)[i]!))).toBeGreaterThan(10);
  }, 120_000);

  it('opens on a hand too stiff for the wrist only with the motion sensors, and says so', async () => {
    const arm = SAMPLE_ARMS.find(item => item.id === 'arm-12')!;
    const worn = accepted((await measured(arm)).assembly, ASSIST_DEFAULTS);
    // A hand that needs a strong pull to open, and a wearer who can lift little with the wrist.
    const { figures } = assistFor(worn, { ...ASSIST_DEFAULTS, openPullN: 12, wristEffortNm: 0.3 });
    expect(failing(figures)).toContain('wrist-effort');
    expect(figures.needsSensors).toBe(true);
  }, 120_000);
});
