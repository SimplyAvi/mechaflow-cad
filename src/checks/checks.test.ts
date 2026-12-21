/* The Checks panel's model: every need and check as Pass, Fail, Not checked or Out of date. */
import { describe, expect, it } from 'vitest';
import { faceKey } from '../kernel/references';
import { kernelPart } from '../kernel/types';
import { setDemand } from '../library/part';
import { insertItem } from '../library/part';
import { proposeStandardParts } from '../library/fasteners';
import { proposeFastenerSizing } from '../library/sizing';
import { sharedView } from '../library/view';
import {
  newAssembly, newPart, referenceTo, type AssemblyDocument, type CadDocument, type DesignBrief, type FaceReference, type PartDocument,
} from '../precision/documents';
import { extrudeSketch } from '../precision/partAuthoring';
import { acceptProposal, acceptProposals, pendingProposals, proposeDocument } from '../precision/proposals';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { createStudy, putFixture, putLoad, studyFor, type KnownFaces } from '../precision/studies';
import { faceLabels } from '../precision/topologyLabels';
import { solverResult } from '../solver/testResult';
import { prepareStudy, type StudyFaces } from '../solver/spec';
import { inProcessKernel } from '../test/inProcessKernel';
import materials from '../../schema/materials.json';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { addBox, addLink, updateStandIn } from '../layout/edit';
import { massBudget } from '../layout/massBudget';
import { addStarter } from '../layout/starter';
import { starterBrief } from '../intent/brief';
import { proposeSystemTree } from '../precision/systemTree';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { markedComponents, runChecks } from './run';
import { registerChecks } from './registry';
import type { CheckInput } from './types';
import { withRequiredSafetyFactor, newCharter } from '../workspace/charter';

const MOTOR = 'motor-nema17-17hs19-2004s1';
const PLA = materials.find(item => /pla/i.test(item.name)) ?? materials[0];

const brief = (...requirements: DesignBrief['requirements']): DesignBrief => ({ statement: 'A pick-and-place arm', templateId: null, requirements });
const stated = (id: string, label: string, value: number, unit: string | null): DesignBrief['requirements'][number] =>
  ({ id, label, value, unit, provenance: 'user-stated' });

const noFaces = (): StudyFaces => ({ faces: [], known: { keys: new Set() }, solid: null });
function input(document: CadDocument, extra: Partial<CheckInput> = {}): CheckInput {
  const charter = null;
  return {
    document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(charter),
    stated: statedNeeds(document, charter), facesOf: noFaces, solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, ...extra,
  };
}

/** A design with one motor, asked for `torqueNm` of it. */
function withMotor(torqueNm: number | undefined, requirements: DesignBrief['requirements'] = []): AssemblyDocument {
  let assembly = insertItem(newAssembly('Arm'), MOTOR);
  assembly = { ...assembly, brief: brief(...requirements) };
  if (torqueNm !== undefined) assembly = setDemand(assembly, assembly.instances[0].id, { safetyFactor: 1.5, torqueNm });
  return assembly;
}

describe('a standard part with no rating', () => {
  it('is not asked for a load, since there is nothing to compare one with', () => {
    let assembly = insertItem(newAssembly('Stand'), 'extrusion-2020-300');
    assembly = insertItem(assembly, 'plunger-ball-m5x12');
    expect(runChecks(input(assembly)).checks.find(item => item.id === 'rating:none')).toBeUndefined();
    expect(runChecks(input(insertItem(assembly, MOTOR))).checks.find(item => item.id === 'rating:none')!.title).toBe('1 standard part with no load stated');
  });
});

describe('the motor of the episode', () => {
  it('fails a 5 N·m demand with its numbers, marks the component and counts it', () => {
    const assembly = withMotor(5, [stated('payload', 'Payload', 1, 'kg')]);
    const report = runChecks(input(assembly));
    const motor = report.checks.find(item => item.id === `rating:${assembly.instances[0].id}`)!;
    expect(motor.state).toBe('fail');
    expect(motor.why).toMatch(/torque 5 N·m × safety factor 2 = 10 N·m, against holding torque 0\.59 N·m: uses 1,695%, short by 94%\./);
    expect(motor.fix).toMatch(/Choose a motor rated for more torque/);
    expect(report.toFix).toBe(1);
    expect(report.checks[0]).toBe(motor);
    expect(markedComponents(report).get(assembly.instances[0].id)).toEqual({ state: 'fail', titles: [motor.title] });
    expect(report.needs.find(need => need.id === 'safety-factor')).toMatchObject({ state: 'fail', checks: [motor.id] });
  });

  it('says the same in US customary units', () => {
    const report = runChecks(input(withMotor(5), { units: US_CUSTOMARY }));
    expect(report.checks[0].why).toMatch(/torque 44\.3 lbf·in × safety factor 2 = 88\.5 lbf·in, against holding torque 5\.22 lbf·in/);
    // Compared figures share one unit, however large the factored one grows.
    const heavy = runChecks(input(withMotor(50), { units: US_CUSTOMARY })).checks[0].why;
    expect(heavy).not.toMatch(/lbf·ft/);
  });

  it('passes a demand the motor holds, at the project safety factor', () => {
    const assembly = withMotor(0.25);
    expect(runChecks(input(assembly)).checks.find(item => item.id.startsWith('rating:'))!.state).toBe('pass');
    const strict = runChecks(input(assembly, { safetyFactor: { value: 3, basis: 'set' } }));
    expect(strict.checks.find(item => item.id.startsWith('rating:'))!.state).toBe('fail');
    // A part may have been asked for more than the project requires, never less.
    const own = setDemand(assembly, assembly.instances[0].id, { safetyFactor: 3, torqueNm: 0.25 });
    expect(runChecks(input(own)).checks.find(item => item.id.startsWith('rating:'))!.state).toBe('fail');
  });
});

describe('needs', () => {
  it('lists every stated need, and a need nothing checks is Not checked, never Pass', () => {
    const assembly = withMotor(undefined, [
      stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 5, 's'), stated('budget', 'Budget', 300, 'EUR'),
    ]);
    const { needs } = runChecks(input(assembly));
    expect(needs.map(need => [need.id, need.state])).toEqual([
      ['payload', 'not-checked'], ['reach', 'not-checked'], ['cycle-time', 'not-checked'], ['budget', 'not-checked'], ['safety-factor', 'not-checked'],
    ]);
    expect(needs.map(need => need.stated)).toEqual(['1 kg', '500 mm', '5 s', '300 EUR', 'at least 2']);
    expect(needs.every(need => need.why.length > 0)).toBe(true);
  });

  it('judges the safety factor by every check that works one out, and the weight limit by the placed parts', () => {
    const light = runChecks(input(withMotor(0.25, [stated('mass-budget', 'Weight limit', 2, 'kg')])));
    expect(light.needs.find(need => need.id === 'safety-factor')!.state).toBe('pass');
    // One motor of 390 g: weighed, but nothing in the tree is left unweighed.
    expect(light.needs.find(need => need.id === 'weight-limit')).toMatchObject({ state: 'pass', stated: '2 kg' });
    const heavy = runChecks(input(withMotor(0.25, [stated('mass-budget', 'Weight limit', 300, 'g')])));
    expect(heavy.needs.find(need => need.id === 'weight-limit')).toMatchObject({ state: 'fail', stated: '300 g' });
    expect(heavy.checks.find(item => item.id === 'weight:limit')!.why).toMatch(/390 g, already over the limit of 300 g/);
  });

  it('weighs the whole drawn machine against the weight limit, or the 5 kg of a wearable arm, not the placed parts alone', () => {
    const drawn = (requirements: DesignBrief['requirements'] = [], templateId: string | null = null): AssemblyDocument => {
      const link = addLink({ ...newAssembly('Arm'), brief: { ...brief(...requirements), templateId } }, { atMm: [0, 0, 100] }, { atMm: [316, 0, 100] });
      const battery = addBox(link.assembly, { atMm: [0, 0, 0] });
      return updateStandIn(updateStandIn(battery.assembly, link.standInId, { kgPerMetre: 0.214 }), battery.standInId, { massKg: 0.63, allowance: true });
    };
    const weight = (document: AssemblyDocument) => runChecks(input(document)).checks.find(item => item.id === 'weight:limit');
    // 0.214 kg/m over 316 mm and a 630 g allowance: 698 g in all.
    expect(weight(drawn([stated('mass-budget', 'Weight limit', 1, 'kg')]))).toMatchObject({ state: 'pass', why: expect.stringMatching(/machine weighs 698 g, 302 g under the target of 1 kg; 67.6 g of it on the moving arm/) });
    expect(weight(drawn([stated('mass-budget', 'Weight limit', 600, 'g')]))).toMatchObject({ state: 'fail', why: expect.stringMatching(/698 g, over the target of 600 g by 97.6 g/) });
    // A wearable arm is held to 5 kg with nothing stated; a machine on its own has no limit to be judged by.
    expect(weight(drawn([], 'arm-human'))).toMatchObject({ state: 'pass', why: expect.stringMatching(/target of 5 kg/) });
    expect(weight(drawn())).toBeUndefined();
    // An envelope with no mass makes the total only a floor.
    const unweighed = addBox(drawn([stated('mass-budget', 'Weight limit', 1, 'kg')]), { atMm: [100, 0, 0] }).assembly;
    expect(weight(unweighed)).toMatchObject({ state: 'not-checked', why: expect.stringMatching(/Box 2 has no mass, so the total is only a floor/) });
  });

  it('counts the planned parts under a group a stand-in stands for as weighed, as the Machine mass panel does', () => {
    const plain = starterBrief('arm', 'industrial');
    const briefed = { ...newAssembly('Arm'), brief: { ...plain, requirements: [...plain.requirements, stated('mass-budget', 'Weight limit', 10, 'kg')] } };
    const proposed = proposeSystemTree(briefed);
    const planned = acceptProposals(proposed, pendingProposals(proposed).map(proposal => proposal.id));
    const made = addStarter(planned, 'arm-industrial');
    expect(made.assembly.layout!.standIns.every(item => item.nodeId)).toBe(true);
    // Six stand-ins of 500 g each, tied to the plan's groups, with nothing placed: 3 kg, 7 kg under the 10 kg limit.
    const weighed = made.standInIds.reduce((assembly, id) => updateStandIn(assembly, id, { massKg: 0.5 }), made.assembly);
    const budget = massBudget(weighed, { needs: statedNeeds(weighed, null), rebuilt: () => null, library: sharedView });
    expect(budget.gaps).toEqual([]);
    expect(budget.marginKg).toBeCloseTo(7);
    const weight = runChecks(input(weighed)).checks.find(item => item.id === 'weight:limit');
    expect(weight).toMatchObject({ state: 'pass', why: expect.stringMatching(/machine weighs 3 kg, 7 kg under the target of 10 kg/) });
  });

  it('holds a standard part with no stated load Not checked, not Pass', () => {
    const assembly = withMotor(undefined);
    const report = runChecks(input(assembly));
    // The motor also says it has no joint: what it must deliver is not worked out.
    expect(report.checks.map(item => [item.id, item.state])).toEqual([['rating:none', 'not-checked'], [`motor:${assembly.instances[0].id}`, 'not-checked']]);
    expect(report.toFix).toBe(0);
  });
});

describe('out of date', () => {
  const plate = (): PartDocument => {
    const document = proposeDocument('mounting-plate', 'plate 80 x 60 x 5 mm with M5 holes', 'Plate') as PartDocument;
    return { ...acceptProposal(document, document.proposals[0].id), material: { materialId: PLA.materialId, name: PLA.name } };
  };
  const place = (part: PartDocument, id: string, name: string, z: number, grounded = false) =>
    ({ id, name, reference: referenceTo(part), positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded, metadata: {} });
  /** Two plates screwed together, with the screws sized and accepted. */
  const sized = (): AssemblyDocument => {
    const part = plate();
    const bolted = acceptProposals(proposeStandardParts({ ...newAssembly('Stack'), parts: [part], instances: [place(part, 'base', 'Base', 0, true), place(part, 'top', 'Top', 5)] }),
      []);
    const withHardware = acceptProposals(bolted, pendingProposals(bolted).map(item => item.id));
    const proposed = proposeFastenerSizing(withHardware);
    return acceptProposals(proposed, pendingProposals(proposed).map(item => item.id));
  };
  const screws = (assembly: AssemblyDocument) => assembly.instances.filter(instance => /socket head/.test(instance.name));
  const stateOf = (report: ReturnType<typeof runChecks>, id: string) => report.checks.find(item => item.id === `rating:${id}`)!.state;

  it('calls the loads out of date once a part is dragged to a new place, and not before', () => {
    const current = sized();
    const [screw] = screws(current);
    expect(stateOf(runChecks(input(current)), screw.id)).toBe('pass');
    // Moving the top plate sideways, as dragging a part does, changes what the screws hold.
    const moved = { ...current, instances: current.instances.map(instance => instance.id === 'top' ? { ...instance, positionMm: [40, 0, 5] as [number, number, number] } : instance) };
    expect(stateOf(runChecks(input(moved)), screw.id)).toBe('out-of-date');
  });

  it('keeps the loads of sized screws current until the design changes, then calls them out of date', () => {
    const current = sized();
    expect(screws(current).every(screw => screw.demand?.axialN !== undefined)).toBe(true);
    const fresh = runChecks(input({ ...current, brief: brief(stated('payload', 'Payload', 1, 'kg')) }));
    // The loads were worked out with no payload, so a stated payload makes them out of date.
    const [screw] = screws(current);
    expect(stateOf(fresh, screw.id)).toBe('out-of-date');
    expect(fresh.checks.find(item => item.id === `rating:${screw.id}`)!.fix).toMatch(/Run Size fasteners again/);
    expect(fresh.toFix).toBeGreaterThan(0);
    expect(fresh.needs.find(need => need.id === 'payload')).toMatchObject({ state: 'out-of-date' });
    expect(markedComponents(fresh).get(screw.id)).toMatchObject({ state: 'out-of-date' });

    // Unchanged, the same loads still pass.
    expect(stateOf(runChecks(input(current)), screw.id)).toBe('pass');
  });

  it('never calls a load typed by hand out of date', () => {
    const current = sized();
    const [screw] = screws(current);
    const typed = setDemand(current, screw.id, { safetyFactor: 1.5, axialN: 1, shearN: 1 });
    const report = runChecks(input({ ...typed, brief: brief(stated('payload', 'Payload', 5, 'kg')) }));
    expect(stateOf(report, screw.id)).toBe('pass');
  });
});

describe('a study', () => {
  const kernel = inProcessKernel();
  function bar(): PartDocument {
    let part = newPart('Bar');
    let draft = newDraft(newSketch(part.datumPlanes[0].id));
    for (const uv of [[0, 0], [100, 0], [100, 20], [0, 20]] as [number, number][]) draft = addPoint(draft, uv, 'line');
    const { sketch } = closeLoop(draft);
    part = extrudeSketch(finishSketch(part, sketch), sketch.id, 10);
    return { ...part, material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
  }
  async function studied(force: number) {
    const part = bar();
    const { solid } = await kernel.evaluate(kernelPart(part));
    const faces = faceLabels(solid!, part);
    const known: KnownFaces = { keys: new Set(faces.map(face => face.key)) };
    const study: StudyFaces = { faces, known, solid };
    const face = (label: string): FaceReference => faces.find(item => item.label === label)!.item.ref;
    let document: CadDocument = createStudy(part, null).document;
    const { id } = studyFor(document, null)!;
    document = putFixture(document, id, { id: 'fix', name: 'Held', target: { kind: 'face', face: face('Left face') }, provenance: 'user-stated', reason: 'Set by you.' });
    document = putLoad(document, id, { id: 'push', name: 'Push', kind: 'force', target: { kind: 'face', face: face('Right face') }, forceN: [0, 0, -force], provenance: 'user-stated', reason: 'Set by you.' });
    return { document, study, id, faceKey };
  }
  const run = (document: CadDocument, study: StudyFaces, factor: number | null, fingerprint?: string) => {
    const spec = prepareStudy(document, studyFor(document, null)!, study);
    const result = solverResult();
    result.summary.min_safety_factor = factor;
    return runChecks(input(document, {
      facesOf: () => study,
      solvedRun: () => ({ fingerprint: fingerprint ?? (spec && 'spec' in spec ? spec.spec.fingerprint : ''), result }),
    })).checks.find(item => item.id.startsWith('study:'))!;
  };

  it('passes at or above the required safety factor and fails below it', async () => {
    const { document, study } = await studied(12);
    expect(run(document, study, 2.4)).toMatchObject({ state: 'pass', why: expect.stringContaining('Safety factor 2.4 against the 2 required') });
    expect(run(document, study, 1.38)).toMatchObject({ state: 'fail', why: expect.stringContaining('Safety factor 1.38 against the 2 required'), fix: expect.stringMatching(/solve again/i) });
  });

  it('is out of date once the part or its loads change after the solve', async () => {
    const { document, study } = await studied(12);
    const spec = prepareStudy(document, studyFor(document, null)!, study);
    const old = 'spec' in spec! ? spec.spec.fingerprint : '';
    const target = studyFor(document, null)!.loads[0];
    const harder = putLoad(document, studyFor(document, null)!.id, { ...target, forceN: [0, 0, -24] } as typeof target);
    const check = run(harder, study, 3, old);
    expect(check.state).toBe('out-of-date');
    expect(check.fix).toBe('Solve the study again.');
  });

  it('is Not checked before it is solved, and when the solver gave no safety factor', async () => {
    const { document, study } = await studied(12);
    const unsolved = runChecks(input(document, { facesOf: () => study })).checks.find(item => item.id.startsWith('study:'))!;
    expect(unsolved).toMatchObject({ state: 'not-checked', why: 'The study is defined but has not been solved.' });
    expect(run(document, study, null).state).toBe('not-checked');
  });
});

describe('the registry', () => {
  it('shows what a later check registers, and one that throws never reads as Pass', () => {
    registerChecks({
      id: 'fit-test', run: () => [{ id: 'fit:1', title: 'Parts fit', state: 'pass', why: 'Nothing overlaps.', show: { kind: 'design' }, needs: ['safety-factor'], components: [], source: 'Test' }],
    });
    registerChecks({ id: 'broken-test', run: () => { throw Error('boom'); } });
    const report = runChecks(input(withMotor(undefined)));
    expect(report.checks.find(item => item.id === 'fit:1')!.state).toBe('pass');
    expect(report.checks.find(item => item.id === 'broken-test:error')).toMatchObject({ state: 'not-checked', why: 'boom' });
    expect(report.needs.find(need => need.id === 'safety-factor')!.state).toBe('pass');
    // Take them out again so nothing else in this file sees them.
    registerChecks({ id: 'fit-test', run: () => [] });
    registerChecks({ id: 'broken-test', run: () => [] });
  });
});

describe('the required safety factor', () => {
  it('is 2 unless the project sets it, and is kept on the charter', () => {
    expect(requiredSafetyFactor(null)).toEqual({ value: 2, basis: 'default' });
    const charter = withRequiredSafetyFactor(newCharter('A pick-and-place arm for a classroom, 3D printed.', 'typed'), 3);
    expect(requiredSafetyFactor(charter)).toEqual({ value: 3, basis: 'set' });
    expect(requiredSafetyFactor(withRequiredSafetyFactor(charter, 2))).toEqual({ value: 2, basis: 'default' });
  });
});
