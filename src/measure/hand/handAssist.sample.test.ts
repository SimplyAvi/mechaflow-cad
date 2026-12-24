// @vitest-environment node
/// <reference types="node" />
/* The hand assist end to end on three simulated people: the smallest sample arm, a median one and the largest. Each
 * arm is measured from its three drawn photos as the app does it, given its hand's sizes and the forearm cuff open along
 * the palm side, then the hand assist is proposed, every group accepted and every part built by the real kernel. The
 * figures say plainly what passes, and what to change where something does not. Then the cup grab is played: the
 * springs hold the hand open, the wearer's grip closes it round the cup and letting go opens it, no bone passes through
 * the cup or the table, and the linings come out and go back in. */
import { beforeAll, describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import { evaluatePart } from '../../kernel/evaluate';
import type { KernelSolid } from '../../kernel/types';
import { judgePins, pinMisfits } from '../../library/pinCheck';
import { pinJointsOf, pinSpans, type PinJoint } from '../../library/pinJoints';
import { DEFAULT_SAFETY_FACTOR } from '../../library/selection';
import { findingsFor } from '../../precision/findings';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type MeasuredReference, type PartDocument, type Proposal } from '../../precision/documents';
import { poseMatrix } from '../../precision/mates';
import type { Rebuilt } from '../../precision/partSolid';
import { acceptProposals } from '../../precision/proposals';
import { loadKernel, loadOpenCv, measureSampleArm, proposeSampleCuff } from '../../test/sampleArmRun';
import { METRIC } from '../../units/units';
import { CUFF_MATERIALS } from '../cuff';
import { SAMPLE_ARMS, type SampleArm } from '../sample/arms';
import { ASSIST_DEFAULTS, type AssistFigures, type HandAssistSettings } from './assist';
import { PIECE, SHEAVE } from './device';
import { FINGERS, type HandModel, type PosedHand, type Segment } from './handShape';
import { assistFor, handAssistPlan, handAssistRecord, proposeHandAssist, SHEAVE_PIN_ITEM_ID } from './parts';
import { handScene, posedAssembly, simAt } from './sim';

interface Measured { reference: MeasuredReference; assembly: AssemblyDocument }
const runs = new Map<string, Promise<Measured>>();
/** An arm measured from its photos once, given its hand's sizes and an accepted cuff, however many tests read it. */
function measured(arm: SampleArm): Promise<Measured> {
  const run = runs.get(arm.id) ?? measureSampleArm(arm).then(({ reference }) => {
    reference.hand = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
    return { reference, assembly: proposeSampleCuff(arm, reference, { openOn: 'palm' }).assembly };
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

/** Whether a small pulley and its pin, the pin set `overMm` along its own line, slide `direction` clear of `holder`
 * placed as `at`: rays from round the pin along its length and from round the pulley's outer ring. A dowel runs back
 * along its own Z from its origin. */
function slidesOut(holder: KernelSolid, at: AssemblyInstance, { pin, reference }: PinJoint, overMm: number, direction: Vector3): boolean {
  const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(holder.positions, 3)).setIndex(new BufferAttribute(holder.indices, 1));
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ side: DoubleSide }));
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(poseMatrix(at));
  mesh.updateMatrixWorld(true);
  const pose = poseMatrix(pin), axis = new Vector3(0, 0, 1).transformDirection(pose);
  const middle = new Vector3(...pin.positionMm).addScaledVector(axis, -reference.lengthMm / 2);
  const side = new Vector3(0, 0, 1).projectOnPlane(axis).normalize(), across = axis.clone().cross(side);
  const round = (from: Vector3, radiusMm: number, count: number) => Array.from({ length: count }, (_, k) =>
    from.clone().addScaledVector(side, radiusMm * Math.cos(2 * Math.PI * k / count)).addScaledVector(across, radiusMm * Math.sin(2 * Math.PI * k / count)));
  const starts: Vector3[] = [];
  for (let along = -reference.lengthMm / 2 + 0.1; along < reference.lengthMm / 2; along += 0.5) {
    const at = middle.clone().addScaledVector(axis, along + overMm);
    starts.push(at, ...round(at, reference.diameterMm / 2 - 0.05, 8));
  }
  for (const along of [-1, 0, 1].map(share => share * (SHEAVE.widthMm / 2 - 0.05))) starts.push(...round(middle.clone().addScaledVector(axis, along), SHEAVE.outerMm / 2 - 0.05, 16));
  const ray = new Raycaster();
  return starts.every(start => { ray.set(start, direction); return !ray.intersectObject(mesh, false).length; });
}

const HANDS = [
  // The smallest arm too: with pulleys where its cables turn and middle rings three quarters of the bone long, the
  // lightest spring that opens its fingers keeps their skin within the limits.
  { id: 'arm-01', size: 'small', fails: [] },
  { id: 'arm-12', size: 'median', fails: [] },
  { id: 'arm-24', size: 'large', fails: [] },
] as const;

describe('the hand assist on a small, a median and a large simulated hand', () => {
  beforeAll(async () => { await loadOpenCv(); });

  it.each(HANDS)('$id ($size) is sized from its photos, proposed, accepted and built', async ({ id, fails }) => {
    const arm = SAMPLE_ARMS.find(item => item.id === id)!;
    const { assembly } = await measured(arm);
    const worn = accepted(assembly, ASSIST_DEFAULTS);
    // Every group went in, the linings each their own part, of a washable lining material.
    expect(handAssistPlan(worn, [], ASSIST_DEFAULTS)).toMatchObject({ stale: [], moved: [], missing: [], added: [] });
    const parts = new Map<string, PartDocument>();
    for (const instance of worn.instances) parts.set(instance.reference.versionId, resolvePart(worn, instance.reference));
    const kinds = [...parts.values()].map(part => handAssistRecord(part)?.piece ?? null);
    expect(new Set(kinds)).toEqual(new Set([null, 'anchor-ring', 'thumb-ring', 'ring-lining', 'hand-shell', 'cable-cover', 'hand-lining', 'forearm-piece', 'coil-carrier']));
    const linings = [...parts.values()].filter(part => handAssistRecord(part)?.piece.endsWith('lining'));
    expect(linings.length).toBeGreaterThan(FINGERS.length);
    // The cuff liner's material: soft, washable and not harmed by sweat.
    for (const lining of linings) expect(lining.material).toEqual({ materialId: CUFF_MATERIALS.tpu.materialId, name: CUFF_MATERIALS.tpu.name });
    // Nothing is powered: no motor, battery or controller anywhere.
    expect(worn.instances.map(instance => instance.name).join(' ')).not.toMatch(/motor|battery|controller|servo/i);

    // The figures, in plain words, with what fails at the defaults and what follows.
    const { figures } = assistFor(worn, ASSIST_DEFAULTS);
    expect(figures.checks.map(check => check.id)).toEqual(expect.arrayContaining(['springs-open', 'close-effort', 'cable-strength', 'finger-force', 'anchor-pressure', 'steady-pressure', 'palm-clear']));
    for (const check of figures.checks) expect(check.text).toMatch(/\w+ \w+ \w+/);
    expect(failing(figures)).toEqual(fails);
    // Where the lightest spring that opens the hand still presses too hard, each failing check says so rather than
    // offering anything else.
    for (const check of figures.checks.filter(item => !item.pass)) expect(check.text).toMatch(/(No lighter spring opens this hand|lightest spring in the library): a clinician should judge/);

    // Every part the kernel builds into a solid. Only the curved pieces, the forearm piece with the cuff's liner and the
    // back-of-hand shell, need support on a printer; the rings, the linings and the cover with its tines print without.
    const kernel = await loadKernel();
    const supported: string[] = [], solids = new Map<string, KernelSolid>();
    for (const part of parts.values()) {
      if (part.source.kind === 'library') continue;
      const { solid, failure } = evaluatePart(kernel, structuredClone(part));
      expect(failure?.message ?? null, part.name).toBeNull();
      expect(solid!.positions.length, part.name).toBeGreaterThan(0);
      solids.set(part.versionId, solid!);
      if (findingsFor(part, { mesh: solid!, faces: solid!.faces }).find(finding => finding.id === 'overhang')?.state !== 'ok') supported.push(part.name);
    }
    expect(supported.sort()).toEqual(['Back-of-hand shell', 'Cuff liner', 'Forearm piece']);

    // Each small pulley's pin goes through a hole made for it in both cheeks of its fork, so the pin's row in Checks
    // reads the two, and nothing there disagrees with the pin: the review chose the project's pin holes for them.
    const rebuilt: Rebuilt = part => solids.has(part.versionId) ? { solid: solids.get(part.versionId)!, revision: part.versionId } : null;
    const pins = pinJointsOf(worn, undefined, rebuilt).filter(joint => joint.item.itemId === SHEAVE_PIN_ITEM_ID);
    expect(pins).toHaveLength(2 * FINGERS.length);
    for (const joint of pins) {
      const holder = joint.pin.name.endsWith('bridge') ? 'Back-of-hand shell' : 'Cable cover';
      expect(pinSpans(joint).map(hole => hole.partName), joint.pin.name).toEqual([holder, holder]);
      expect(pinMisfits(joint), joint.pin.name).toEqual([]);
      if (holder === 'Cable cover') continue;
      // The bridge's forks stand closer together than a pin is long, so each pin goes in with its pulley from the
      // wrist end, set over a cheek's thickness to one side, before it is pressed across.
      const shell = joint.owners[0]!, solid = solids.get(shell.reference.versionId)!;
      const wristward = new Vector3(1, 0, 0).transformDirection(poseMatrix(shell));
      expect([1, -1].some(sign => slidesOut(solid, shell, joint, sign * PIECE.sheaveCheekMm, wristward)), joint.pin.name).toBe(true);
    }
    // And each of those rows passes, judged against the load stated on the pin's holes.
    const rows = judgePins(worn, { rebuilt, units: METRIC, safetyFactor: DEFAULT_SAFETY_FACTOR }).filter(row => pins.some(joint => row.id === `pin:${joint.id}`));
    expect(rows.map(row => row.state)).toEqual(pins.map(() => 'pass'));
  }, 120_000);

  it.each(HANDS)('$id ($size) is held open by its springs, closed round a cup by the grip and lifts it', async ({ id }) => {
    const arm = SAMPLE_ARMS.find(item => item.id === id)!;
    const settings = ASSIST_DEFAULTS;
    const worn = accepted((await measured(arm)).assembly, settings);
    const { layout, tables, figures } = assistFor(worn, settings), { model } = layout;
    const scene = handScene(model, layout, tables, figures, settings);
    expect(scene.steps.map(step => step.id)).toEqual(['worn', 'reach', 'close', 'lift', 'release', 'linings']);
    expect(scene.steps[0]!.caption).toMatch(/Nothing is powered/);

    const moment = (stepId: string, share: number) => {
      const step = scene.steps.find(item => item.id === stepId)!;
      return simAt(scene, step.fromS + (step.toS - step.fromS) * share);
    };
    // Open at rest and on the reach, closed round the cup as it is lifted, and open again once the wearer lets go.
    for (const finger of FINGERS) {
      expect(moment('worn', 0.5).pose.closure[finger]).toBeLessThan(0.05);
      expect(moment('reach', 1).pose.closure[finger]).toBeLessThan(0.05);
      expect(moment('lift', 0.95).pose.closure[finger]).toBeGreaterThan(0.25);
      expect(moment('release', 0.999).pose.closure[finger]).toBeLessThan(0.05);
    }
    expect(moment('lift', 0.95).cupAt.z).toBeGreaterThan(50);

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

  // The approved plan: a hand too stiff for the springs gets its figures shown plainly, with nothing powered offered.
  it('shows a hand too stiff for the springs its figures plainly, and adds nothing powered', async () => {
    const arm = SAMPLE_ARMS.find(item => item.id === 'arm-12')!;
    // A severely spastic knuckle: about 0.55 N·m (Shi et al., Front Bioeng Biotechnol 2020).
    const settings = { ...ASSIST_DEFAULTS, stiffnessNm: 0.55 };
    const worn = accepted((await measured(arm)).assembly, settings);
    const { figures } = assistFor(worn, settings);
    expect(failing(figures)).toContain('springs-open');
    expect(figures.spring.itemId).toBe(figures.springs.at(-1)!.spring.itemId);
    expect(figures.checks.find(check => check.id === 'springs-open')!.text).toMatch(/[\d.]+ N short of opening.*No spring in the library is strong enough/);
    expect(worn.instances.map(instance => instance.name).join(' ')).not.toMatch(/motor|battery|controller|servo/i);
  }, 120_000);
});
