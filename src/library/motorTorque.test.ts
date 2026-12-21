import { Vector3 } from 'three';
/* The torque a motor has to give at the joint it drives, against a hand calculation. */
import { describe, expect, it } from 'vitest';
import materials from '../../schema/materials.json';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { markedComponents, runChecks } from '../checks/run';
import type { CheckInput } from '../checks/types';
import { openDocument, saveDocument } from '../precision/documentFile';
import { graspWorld, localPoint, setGraspPoint } from '../precision/grasp';
import { newAssembly, newPart, type AssemblyDocument, type DesignBrief, type PartDocument } from '../precision/documents';
import { addMate, jointFrame, mateTree } from '../precision/mates';
import { componentBounds } from '../precision/useAssembly';
import { insertComponent } from '../precision/placeSources';
import { METRIC, US_CUSTOMARY, type Units } from '../units/units';
import { itemById } from './catalog';
import { judgeMotor } from './motorCheck';
import { motorDriveOf, type MotorDrive } from './driveRecord';
import {
  candidates, capacityOf, fingerprintOf, GEAR_RATIOS, judge, needText, setMotorDrive, torqueNeed, turningMates,
} from './motorTorque';
import { insertItem } from './part';
import { sharedView } from './view';

const MOTOR = 'motor-nema17-17hs19-2004s1';
const PLA = materials.find(item => /pla/i.test(item.name)) ?? materials[0];
const G = 9.80665;

const bar = (name: string, made = false): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  if (made) part.material = { materialId: PLA.materialId, name: PLA.name };
  return part;
};
const stated = (id: string, label: string, value: number, unit: string | null): DesignBrief['requirements'][number] =>
  ({ id, label, value, unit, provenance: 'user-stated' });
/** Briefed as a hand, which is not worked out for a person lifting, so that only the design's own loads count. */
const brief = (...requirements: DesignBrief['requirements']): DesignBrief => ({ statement: 'A gripper on an arm', templateId: 'hand-robot', requirements });

/** A grounded base, an arm hanging from it by a revolute joint about `axis`, and a motor not yet attached to anything. */
function arm(options: { made?: boolean; axis?: 'X' | 'Y' | 'Z'; requirements?: DesignBrief['requirements'] } = {}) {
  let assembly = newAssembly('Arm');
  const base = insertComponent(assembly, bar('Base'));
  assembly = base.assembly;
  const link = insertComponent(assembly, bar('Link', options.made));
  assembly = link.assembly;
  const joined = addMate(assembly, {
    kind: 'revolute', axis: options.axis ?? 'Y', limits: null, motion: 'driven',
    base: { instanceId: base.instanceId, anchorId: '+X' }, moving: { instanceId: link.instanceId, anchorId: '-X' },
  });
  assembly = insertItem(joined.assembly, MOTOR);
  assembly = { ...assembly, brief: brief(...options.requirements ?? [stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 5, 's')]) };
  return { assembly, mate: joined.mateId, motor: assembly.instances[assembly.instances.length - 1].id, link: link.instanceId };
}
const needs = (assembly: AssemblyDocument) => statedNeeds(assembly, null);
const need = (assembly: AssemblyDocument, mate: string, driver?: string) => {
  const found = torqueNeed(assembly, mate, needs(assembly), () => null, undefined, driver);
  if (!found.ok) throw Error(found.why);
  return found.need;
};
const context = (assembly: AssemblyDocument, units: Units = METRIC) => ({
  needs: needs(assembly), rebuilt: () => null, library: sharedView, units, safetyFactor: 2,
});
const drive = (mateId: string, gearRatio = 1, efficiency = 0.9): MotorDrive => ({ mateId, gearRatio, efficiency, checked: null });
/** The motor said to drive the joint, and checked now. */
function checked(assembly: AssemblyDocument, motorId: string, mateId: string, gearRatio = 1, efficiency = 0.9): AssemblyDocument {
  const item = itemById(MOTOR)!;
  const worked = need(assembly, mateId, motorId);
  return setMotorDrive(assembly, motorId, { mateId, gearRatio, efficiency, checked: { fingerprint: fingerprintOf(worked, { mateId, gearRatio, efficiency }, item), requiredNm: worked.totalNm } });
}

describe('the torque a joint needs', () => {
  it('matches the hand calculation: 1 kg at 0.5 m needs about 4.9 N·m for the payload alone', () => {
    const { assembly, mate } = arm();
    const worked = need(assembly, mate);
    expect(worked.payloadNm).toBeCloseTo(1 * G * 0.5, 6);
    expect(worked.payloadNm).toBeCloseTo(4.9, 1);
    expect(worked.leverM).toBe(0.5);
    expect(worked.lever).toBe('stated reach');
    // The link has no material yet, so it is left out and named, never counted as nothing.
    expect(worked.weightNm).toBe(0);
    expect(worked.missing).toEqual(['Link']);
  });

  it('adds the weight beyond the joint at the worst pose: the arm\'s own mass at its middle', () => {
    const { assembly, mate } = arm({ made: true });
    const worked = need(assembly, mate);
    // 100 × 20 × 10 mm of PLA, its middle 50 mm from the joint.
    const kg = 100 * 20 * 10 * 1e-6 * (PLA as { densityKgM3?: number }).densityKgM3! / 1000;
    expect(worked.beyondKg).toBeCloseTo(kg, 6);
    expect(worked.weightNm).toBeCloseTo(kg * G * 0.05, 6);
    expect(worked.missing).toEqual([]);
    expect(worked.totalNm).toBeCloseTo(worked.weightNm + worked.payloadNm + worked.accelerationNm, 9);
  });

  it('allows for speeding the move up inside the cycle: a quarter turn in half of 5 s', () => {
    const { assembly, mate } = arm();
    const worked = need(assembly, mate);
    expect(worked.span).toBe('assumed');
    expect(worked.cycle).toBe('stated');
    // 4 × (π/2) / 2.5² rad/s², acting on 1 kg at 0.5 m.
    expect(worked.accelerationRadS2).toBeCloseTo(4 * (Math.PI / 2) / 6.25, 9);
    expect(worked.accelerationNm).toBeCloseTo(0.25 * worked.accelerationRadS2, 9);
    expect(worked.speedRpm).toBeCloseTo(2 * (Math.PI / 2) / 2.5 * 60 / (2 * Math.PI), 6);
  });

  it('says so when it assumes the cycle time or the span, and uses the drive\'s when it has one', () => {
    const { assembly, mate } = arm({ requirements: [stated('payload', 'Payload', 1, 'kg')] });
    expect(need(assembly, mate)).toMatchObject({ cycle: 'assumed', cycleS: 5, lever: 'modeled' });
    const driven = { ...assembly, mates: assembly.mates.map(item => ({ ...item, drive: { rotationRadPerS: 2, translationMmPerS: null, rotationRad: [0, 1] as [number, number], translationMm: null } })) };
    expect(need(driven, mate)).toMatchObject({ span: 'drive', spanRad: 1, speed: 'stated' });
    expect(need(driven, mate).speedRpm).toBeCloseTo(2 * 60 / (2 * Math.PI), 6);
  });

  it('takes the payload in pounds and the reach in inches', () => {
    const { assembly, mate } = arm({ requirements: [stated('payload', 'Payload', 5, 'lb'), stated('reach', 'Reach', 20, 'in')] });
    expect(need(assembly, mate).payloadNm).toBeCloseTo(5 * 0.45359237 * G * 0.508, 6);
  });

  it('keeps the worst pose when the axis is drawn vertical, and says it', () => {
    const { assembly, mate } = arm({ axis: 'Z' });
    const worked = need(assembly, mate);
    expect(worked.vertical).toBe(true);
    expect(worked.payloadNm).toBeCloseTo(G * 0.5, 6);
  });

  it('refuses what it cannot work out, with the reason', () => {
    const { assembly } = arm();
    expect(torqueNeed(assembly, 'gone', needs(assembly), () => null)).toEqual({ ok: false, why: 'The joint it drives is no longer in the assembly.' });
    const fastened = addMate(assembly, {
      kind: 'fastened', axis: 'Z', limits: null,
      base: { instanceId: assembly.instances[1].id, anchorId: '+X' }, moving: { instanceId: assembly.instances[2].id, anchorId: '-X' },
    });
    const found = torqueNeed(fastened.assembly, fastened.mateId, needs(assembly), () => null);
    expect(found).toMatchObject({ ok: false });
    expect(turningMates(fastened.assembly).map(item => item.kind)).toEqual(['revolute']);
  });
});

describe('a motor through a gear ratio', () => {
  const item = itemById(MOTOR)!;

  it('gives its rated torque times the ratio and the gearbox efficiency, and none of the efficiency when direct', () => {
    expect(capacityOf(item, 1, 0.9)).toMatchObject({ ratedNm: 0.59, outputNm: 0.59, efficiency: 1 });
    expect(capacityOf(item, 30, 0.9)).toMatchObject({ outputNm: 0.59 * 30 * 0.9, efficiency: 0.9, speedRpm: null });
    const servo = capacityOf(itemById('servo-mg996r')!, 2, 0.5)!;
    expect(servo.speedRpm).toBeCloseTo(29.4, 6);
  });

  it('fails the direct NEMA 17 with its numbers', () => {
    const { assembly, mate, motor } = arm();
    const made = checked(assembly, motor, mate);
    const judged = judgeMotor(made, made.instances.find(entry => entry.id === motor)!, context(made));
    expect(judged.state).toBe('fail');
    const worked = judged.need!;
    expect(judged.verdict).toMatchObject({ torque: false, safetyFactor: 2 });
    expect(judged.verdict!.requiredNm).toBeCloseTo(worked.totalNm * 2, 9);
    expect(judged.why).toContain('needs');
    expect(judged.why).toContain('4.9 N·m for the 1 kg payload at 500 mm, the stated reach');
    expect(judged.why).toMatch(/× safety factor 2 = \d+(\.\d+)? N·m, against the motor's holding torque of 0\.59 N·m, driven direct: 0\.59 N·m, short by \d+%/);
    expect(judged.fix).toMatch(/Use a reduction of at least \d+:1/);
  });

  it('passes through a reduction that carries it, and says what it gives', () => {
    const { assembly, mate, motor } = arm({ made: true });
    const made = checked(assembly, motor, mate, 30);
    const judged = judgeMotor(made, made.instances.find(entry => entry.id === motor)!, context(made));
    expect(judged.state).toBe('pass');
    expect(judged.why).toMatch(/through 30:1 at 90% efficiency: 15\.9 N·m, \d+% to spare/);
  });

  it('holds the motor of an arm to lifting 25 lb, whether or not a brief says it is one', () => {
    const { assembly, mate, motor } = arm({ made: true });
    for (const templateId of [null, 'arm-industrial', 'arm-human']) {
      const lifting = { ...assembly, brief: { ...assembly.brief!, templateId } };
      const made = checked(lifting, motor, mate, 30), judged = judgeMotor(made, made.instances.find(entry => entry.id === motor)!, context(made));
      // 25 lb at the stated half metre is 55.6 N·m before the arm, against the 15.9 N·m that carries the 1 kg payload.
      expect(judged.need!.lift!.loadNm).toBeCloseTo(25 * 0.45359237 * G * 0.5, 6);
      expect(judged.state).toBe('fail');
      expect(judged.lines.join(' ')).toContain('No measured arm, so a 70 kg, 1.7 m adult is assumed.');
      // Before the joint modules joined the library no motor carried this through 100:1; now the RobStride RS03 does, its speed
      // not checked as none under load is published. The AK80-64 is held to its 24 V speed with no pack in the design, and falls short.
      expect(judged.fix).toMatch(/^Use a reduction of at least 2\d\d:1, or choose one of the \d+ library motors? that carry it\./);
      expect(judged.candidates!.map(entry => entry.item.itemId)).toContain('motor-robstride-rs03');
      expect(judged.candidates!.map(entry => entry.item.itemId)).not.toContain('motor-cubemars-ak80-64');
    }
  });

  it('asks for the smallest reduction that would carry it', () => {
    const { assembly, mate, motor } = arm();
    const worked = need(assembly, mate);
    const verdict = judge(worked, itemById(MOTOR)!, { gearRatio: 1, efficiency: 0.9 }, 2)!;
    expect(verdict.ratioNeeded).toBeCloseTo(worked.totalNm * 2 / (0.59 * 0.9), 9);
    const through = judge(worked, itemById(MOTOR)!, { gearRatio: Math.ceil(verdict.ratioNeeded), efficiency: 0.9 }, 2)!;
    expect(through.torque).toBe(true);
    expect(judge(worked, itemById(MOTOR)!, { gearRatio: Math.floor(verdict.ratioNeeded) - 1, efficiency: 0.9 }, 2)!.torque).toBe(false);
    expect(motor).toBeTruthy();
  });

  it('lists the library motors and ratios that pass, with the speed they give', () => {
    const { assembly, mate } = arm();
    const list = candidates(need(assembly, mate), 0.9, 2);
    expect(list.length).toBeGreaterThan(0);
    for (const entry of list) {
      const verdict = judge(need(assembly, mate), entry.item, { gearRatio: entry.ratio, efficiency: 0.9 }, 2)!;
      expect(verdict.passes).toBe(true);
      expect(GEAR_RATIOS).toContain(entry.ratio);
      // The next smaller ratio did not.
      const smaller = GEAR_RATIOS[GEAR_RATIOS.indexOf(entry.ratio) - 1];
      if (smaller) expect(judge(need(assembly, mate), entry.item, { gearRatio: smaller, efficiency: 0.9 }, 2)!.passes).toBe(false);
      expect(entry.speedRpm === null || entry.speedRpm >= need(assembly, mate).speedRpm).toBe(true);
    }
    const nema = list.find(entry => entry.item.itemId === MOTOR)!;
    expect(nema.ratio).toBeGreaterThan(1);
    expect(nema.speedRpm).toBeNull();
    // Rated speeds first, fastest first.
    const rated = list.filter(entry => entry.speedRpm !== null).map(entry => entry.speedRpm!);
    expect(rated).toEqual([...rated].sort((a, b) => b - a));
    expect(list.findIndex(entry => entry.speedRpm === null)).toBeGreaterThanOrEqual(rated.length);
  });

  it('turns the safety factor into a harder test, not a different calculation', () => {
    const { assembly, mate } = arm();
    const worked = need(assembly, mate);
    const direct = (factor: number) => judge(worked, itemById(MOTOR)!, { gearRatio: 30, efficiency: 0.9 }, factor)!;
    expect(direct(2).passes).toBe(true);
    expect(direct(2).requiredNm).toBeCloseTo(worked.totalNm * 2, 9);
    expect(direct(5).passes).toBe(false);
  });
});

describe('the check over time', () => {
  it('is Not checked until the motor says which joint it drives, and until it is checked', () => {
    const { assembly, mate, motor } = arm();
    const instance = (document: AssemblyDocument) => document.instances.find(entry => entry.id === motor)!;
    expect(judgeMotor(assembly, instance(assembly), context(assembly))).toMatchObject({ state: 'not-checked', why: expect.stringMatching(/does not say which joint it drives/) });
    const said = setMotorDrive(assembly, motor, drive(mate));
    const judged = judgeMotor(said, instance(said), context(said));
    expect(judged.state).toBe('not-checked');
    expect(judged.why).toMatch(/^Not worked out yet\./);
    expect(judged.verdict).toBeDefined();
  });

  it('goes Out of date when the payload, the weight beyond the joint or the gearing change', () => {
    const { assembly, mate, motor } = arm({ made: true });
    const made = checked(assembly, motor, mate, 30);
    const state = (document: AssemblyDocument) => judgeMotor(document, document.instances.find(entry => entry.id === motor)!, context(document));
    expect(state(made).state).toBe('pass');

    const heavier = { ...made, brief: brief(stated('payload', 'Payload', 2, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 5, 's')) };
    expect(state(heavier).state).toBe('out-of-date');
    expect(state(heavier).why).toMatch(/It was worked out when the joint needed 5\.\d+ N·m\. .* it needs 10\.\d+ N·m now\./);

    const longer = { ...made, brief: brief(stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.8, 'm'), stated('cycle-time', 'Cycle time', 5, 's')) };
    expect(state(longer).state).toBe('out-of-date');

    const faster = { ...made, brief: brief(stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 2, 's')) };
    expect(state(faster).state).toBe('out-of-date');

    const regeared = setMotorDrive(made, motor, { ...motorDriveOf(made.instances.find(entry => entry.id === motor)!)!, gearRatio: 20 });
    expect(state(regeared).state).toBe('out-of-date');

    // A longer link: the geometry changed, so its weight and where it acts did.
    const stretched = { ...made, parts: made.parts.map(part => part.id === made.instances.find(entry => entry.name === 'Link')!.reference.documentId
      ? { ...part, features: part.features.map(feature => feature.kind === 'imported-primitive' && feature.primitive.kind === 'box' ? { ...feature, primitive: { ...feature.primitive, size: [200, 20, 10] as [number, number, number] } } : feature) } : part) };
    expect(state(stretched).state).toBe('out-of-date');

    // A link that was weighed and found heavier.
    const link = made.instances.find(entry => entry.name === 'Link')!;
    const weighed = { ...made, parts: made.parts.map(part => part.id === link.reference.documentId ? { ...part, measuredMassKg: 0.6 } : part) };
    expect(state(weighed).state).toBe('out-of-date');
  });

  it('survives a save and a reopen', () => {
    const { assembly, mate, motor } = arm();
    const made = checked(assembly, motor, mate, 30);
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(made)))).document as AssemblyDocument;
    expect(reopened).toEqual(made);
    expect(motorDriveOf(reopened.instances.find(entry => entry.id === motor)!)).toEqual(motorDriveOf(made.instances.find(entry => entry.id === motor)!));
  });

  it('does not call a pass a pass while a part beyond the joint has no weight', () => {
    const { assembly, mate, motor } = arm();
    const made = checked(assembly, motor, mate, 100);
    const judged = judgeMotor(made, made.instances.find(entry => entry.id === motor)!, context(made));
    expect(judged.verdict!.passes).toBe(true);
    expect(judged.state).toBe('not-checked');
    expect(judged.why).toMatch(/Holds so far, but the total is only a floor\./);
    expect(judged.why).toContain('Left out, no mass yet: Link.');
    // With the link weighed it passes.
    const made2 = arm({ made: true });
    const done = checked(made2.assembly, made2.motor, made2.mate, 100);
    expect(judgeMotor(done, done.instances.find(entry => entry.id === made2.motor)!, context(done)).state).toBe('pass');
  });

  it('shows in US customary units', () => {
    const { assembly, mate, motor } = arm();
    const made = checked(assembly, motor, mate);
    const judged = judgeMotor(made, made.instances.find(entry => entry.id === motor)!, context(made, US_CUSTOMARY));
    expect(judged.why).toMatch(/lbf·in/);
    expect(judged.why).not.toMatch(/N·m/);
    expect(judged.why).toContain('2.2 lb payload');
  });
});

const inputOf = (document: AssemblyDocument): CheckInput => ({
    document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
    stated: statedNeeds(document, null), facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
  });

describe('in the Checks panel', () => {
  const input = (document: AssemblyDocument): CheckInput => ({
    document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null),
    stated: statedNeeds(document, null), facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
  });

  it('fails the direct motor, marks it, and judges the payload and the cycle time', () => {
    const { assembly, mate, motor } = arm();
    const report = runChecks(input(checked(assembly, motor, mate)));
    const entry = report.checks.find(item => item.id === `motor:${motor}`)!;
    expect(entry).toMatchObject({ state: 'fail', components: [motor], show: { kind: 'motor', instanceId: motor }, needs: ['payload', 'cycle-time', 'safety-factor'] });
    expect(entry.title).toBe('NEMA 17 stepper motor, 0.59 N·m (17HS19-2004S1): torque for the joint it drives');
    expect(report.toFix).toBe(1);
    expect(markedComponents(report).get(motor)).toMatchObject({ state: 'fail' });
    expect(report.needs.find(item => item.id === 'cycle-time')).toMatchObject({ state: 'fail', checks: [entry.id] });
    expect(report.needs.find(item => item.id === 'payload')).toMatchObject({ state: 'fail' });
  });

  it('reads Out of date after the design changes, and Pass through a reduction', () => {
    const { assembly, mate, motor } = arm({ made: true });
    expect(runChecks(input(checked(assembly, motor, mate, 100))).checks.find(item => item.id === `motor:${motor}`)!.state).toBe('pass');
    const changed = { ...checked(assembly, motor, mate, 100), brief: brief(stated('payload', 'Payload', 3, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 5, 's')) };
    const report = runChecks(input(changed));
    expect(report.checks.find(item => item.id === `motor:${motor}`)).toMatchObject({ state: 'out-of-date', fix: 'Check the motor again in Standard parts, Check.' });
    expect(report.toFix).toBe(1);
  });

  it('is Not checked and judges no need when the motor drives nothing, and the need still reads Not checked', () => {
    const { assembly, motor } = arm();
    const report = runChecks(input(assembly));
    expect(report.checks.find(item => item.id === `motor:${motor}`)).toMatchObject({ state: 'not-checked', needs: [] });
    expect(report.needs.find(item => item.id === 'cycle-time')).toMatchObject({ state: 'not-checked' });
  });
});

/** A pick-and-place arm in a line along X: a grounded base, the shoulder, an upper arm, the elbow, a forearm, and a gripper body
 * fastened to the end of it. Each link is a 100 mm bar of PLA, so every figure can be worked by hand. */
function pickAndPlace(options: { gripper?: boolean; grasp?: boolean; motors?: boolean; shoulderMotorOn?: 'base' | 'upper' } = {}) {
  const { gripper = true, grasp = true, motors = true, shoulderMotorOn = 'base' } = options;
  let assembly = newAssembly('Pick and place');
  const place = (name: string) => {
    const next = insertComponent(assembly, bar(name, true));
    assembly = next.assembly;
    return next.instanceId;
  };
  const join = (kind: 'revolute' | 'fastened', base: string, moving: string, anchors: [string, string] = ['+X', '-X']) => {
    const next = addMate(assembly, {
      kind, axis: 'Y', limits: null, motion: kind === 'revolute' ? 'driven' : undefined,
      base: { instanceId: base, anchorId: anchors[0] }, moving: { instanceId: moving, anchorId: anchors[1] },
    });
    assembly = next.assembly;
    return next.mateId;
  };
  const ids = { base: place('Base'), upper: place('Upper arm'), forearm: place('Forearm') };
  const shoulder = join('revolute', ids.base, ids.upper);
  const elbow = join('revolute', ids.upper, ids.forearm);
  const hand = gripper ? place('Gripper body') : '';
  if (gripper) join('fastened', ids.forearm, hand);
  assembly = { ...assembly, brief: brief(stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.5, 'm'), stated('cycle-time', 'Cycle time', 5, 's')) };
  const motorOf = (name: string, to: string) => {
    assembly = insertItem(assembly, MOTOR);
    const id = assembly.instances[assembly.instances.length - 1].id;
    assembly = { ...assembly, instances: assembly.instances.map(item => item.id === id ? { ...item, name } : item) };
    join('fastened', to, id, ['+Z', '-Z']);
    return id;
  };
  const motor = motors ? { shoulder: motorOf('Shoulder motor', shoulderMotorOn === 'base' ? ids.base : ids.upper), elbow: motorOf('Elbow motor', ids.upper) } : null;
  if (gripper && grasp) {
    // The point the jaws close on, 40 mm beyond the end of the gripper body.
    const box = componentBounds(assembly, hand), middle = box.getCenter(new Vector3());
    const world = [box.max.x + 40, middle.y, middle.z] as [number, number, number];
    assembly = setGraspPoint(assembly, { instanceId: hand, atMm: localPoint(assembly, hand, world), basis: 'entered' });
  }
  return { assembly, ids: { ...ids, hand }, mates: { shoulder, elbow }, motor };
}
/** The assembly with a component and the mates on it taken out. */
const without = (assembly: AssemblyDocument, id: string): AssemblyDocument => ({
  ...assembly, graspPoint: assembly.graspPoint?.instanceId === id ? undefined : assembly.graspPoint,
  instances: assembly.instances.filter(item => item.id !== id),
  mates: assembly.mates.filter(item => !item.ends.some(end => end.instanceId === id)),
});
/** Where the grasp point is from a joint's axis, in metres, across the axis. */
function reachFrom(assembly: AssemblyDocument, mateId: string): number {
  const joint = mateTree(assembly).joints.find(item => item.mate.id === mateId)!;
  const { origin, axis } = jointFrame(assembly, joint);
  const arm = new Vector3(...graspWorld(assembly)!).sub(new Vector3(...origin));
  const along = new Vector3(...axis).normalize();
  return arm.addScaledVector(along, -arm.dot(along)).length() / 1000;
}

describe('the motor check with the gripper and the payload', () => {
  const PLA_KG = 100 * 20 * 10 * 1e-6 * (PLA as { densityKgM3?: number }).densityKgM3! / 1000;

  it('adds the gripper to the base joint: the figure is higher, by exactly the added mass at its lever', () => {
    // With no grasp point yet, so the payload is held at the same lever in both.
    const built = pickAndPlace({ motors: false, grasp: false });
    const bare = without(built.assembly, built.ids.hand);
    const before = need(bare, built.mates.shoulder), after = need(built.assembly, built.mates.shoulder);
    expect(after.beyondKg).toBeCloseTo(before.beyondKg + PLA_KG, 9);
    expect(after.weightNm).toBeGreaterThan(before.weightNm);
    // The gripper body is 300 mm from the base's centre and the shoulder is at its +X face, 50 mm: the lever is 250 mm.
    expect(after.weightNm - before.weightNm).toBeCloseTo(PLA_KG * G * 0.25, 9);
    expect(after.totalNm).toBeGreaterThan(before.totalNm);
    expect(after.totalNm - before.totalNm).toBeCloseTo(after.weightNm - before.weightNm + after.accelerationNm - before.accelerationNm, 9);
    // The elbow carries it as well, 150 mm out.
    const elbow = need(built.assembly, built.mates.elbow), elbowBare = need(bare, built.mates.elbow);
    expect(elbow.weightNm - elbowBare.weightNm).toBeCloseTo(PLA_KG * G * 0.15, 9);
  });

  it('reads the payload lever at the base as the larger of the stated reach and the grasp point, as the grip check does', () => {
    const { assembly, mates } = pickAndPlace({ motors: false });
    const shoulder = need(assembly, mates.shoulder), elbow = need(assembly, mates.elbow);
    // The point is 40 mm past the body's far face: 350 + 40 - 50 from the shoulder, 390 - 150 from the elbow.
    expect(reachFrom(assembly, mates.shoulder)).toBeCloseTo(0.34, 6);
    expect(reachFrom(assembly, mates.elbow)).toBeCloseTo(0.24, 6);
    // The model is shorter than the 0.5 m asked for: the base joint holds the payload at the stated reach, and says the grasp point was shorter.
    expect(shoulder).toMatchObject({ lever: 'stated reach', leverM: 0.5, payloadOnJoint: true });
    expect(shoulder.graspM).toBeCloseTo(0.34, 6);
    expect(shoulder.payloadNm).toBeCloseTo(G * 0.5, 6);
    expect(needText(shoulder, METRIC)).toContain('for the 1 kg payload at 500 mm, the stated reach, longer than the 340 mm to the grasp point on Gripper body');
    // Only the base of the chain is measured by the stated reach: the elbow reads its own grasp point distance.
    expect(elbow).toMatchObject({ lever: 'grasp point', graspM: expect.closeTo(0.24, 6) });
    expect(elbow.leverM).toBeCloseTo(0.24, 6);
    expect(needText(elbow, METRIC)).toContain('payload at 240 mm, read from the grasp point on Gripper body');
    // A grasp point past the stated reach is what the base joint holds the payload at, and moving it moves the torque.
    const past = setGraspPoint(assembly, { ...assembly.graspPoint!, atMm: [assembly.graspPoint!.atMm[0] + 200, ...assembly.graspPoint!.atMm.slice(1)] as [number, number, number] });
    expect(need(past, mates.shoulder)).toMatchObject({ lever: 'grasp point', payloadOnJoint: true });
    expect(need(past, mates.shoulder).leverM).toBeCloseTo(0.54, 6);
    expect(need(past, mates.shoulder).payloadNm).toBeGreaterThan(shoulder.payloadNm);
    // A shorter stated reach than the model leaves the grasp point as the lever.
    const brief3 = { ...assembly, brief: brief(stated('payload', 'Payload', 1, 'kg'), stated('reach', 'Reach', 0.3, 'm'), stated('cycle-time', 'Cycle time', 5, 's')) };
    expect(need(brief3, mates.shoulder)).toMatchObject({ lever: 'grasp point' });
    expect(need(brief3, mates.shoulder).leverM).toBeCloseTo(0.34, 6);
    // With no reach stated the grasp point is the lever.
    const none = { ...assembly, brief: brief(stated('payload', 'Payload', 1, 'kg'), stated('cycle-time', 'Cycle time', 5, 's')) };
    expect(need(none, mates.shoulder)).toMatchObject({ lever: 'grasp point' });
  });

  it('keeps the stated reach for a design with no grasp point, as before', () => {
    const { assembly, mates } = pickAndPlace({ motors: false, grasp: false });
    expect(need(assembly, mates.shoulder)).toMatchObject({ lever: 'stated reach', leverM: 0.5, payloadOnJoint: true });
    // Only the base of the chain is measured by the stated reach.
    expect(need(assembly, mates.elbow).lever).toBe('modeled');
  });

  it('puts the payload on the joints between the base and the gripper only', () => {
    const { assembly, mates, ids } = pickAndPlace({ motors: false });
    // A grasp point on the base is not beyond the shoulder: the payload hangs from something that does not turn on it.
    const onBase = setGraspPoint(assembly, { instanceId: ids.base, atMm: [0, 0, 0], basis: 'entered' });
    const worked = need(onBase, mates.shoulder);
    expect(worked).toMatchObject({ payloadOnJoint: false, payloadNm: 0, graspName: 'Base' });
    expect(needText(worked, METRIC)).toContain('none for the 1 kg payload, which hangs from the grasp point on Base, not beyond this joint');
  });

  it('gives each joint its own motor, with its own row in the Checks panel, and says what each was worked from', () => {
    const { assembly, mates, motor } = pickAndPlace();
    let made = checked(assembly, motor!.shoulder, mates.shoulder, 100);
    made = checked(made, motor!.elbow, mates.elbow, 100);
    const report = runChecks(inputOf(made));
    const rows = report.checks.filter(item => item.id.startsWith('motor:'));
    expect(rows.map(item => item.id).sort()).toEqual([`motor:${motor!.shoulder}`, `motor:${motor!.elbow}`].sort());
    const shoulder = rows.find(item => item.id === `motor:${motor!.shoulder}`)!, elbow = rows.find(item => item.id === `motor:${motor!.elbow}`)!;
    expect(shoulder.state).toBe('pass');
    expect(elbow.state).toBe('pass');
    // Each row's own figure: the shoulder at the stated 500 mm, longer than the 340 mm to the grasp point, the elbow at its own 240 mm.
    expect(shoulder.why).toContain('payload at 500 mm, the stated reach, longer than the 340 mm to the grasp point on Gripper body');
    expect(elbow.why).toContain('payload at 240 mm, read from the grasp point on Gripper body');
    expect(shoulder.why).not.toBe(elbow.why);
    expect(shoulder.components).toEqual([motor!.shoulder]);
    expect(elbow.components).toEqual([motor!.elbow]);
  });

  it('counts a motor beyond the joint, and says which, but not the one that drives the joint', () => {
    const { assembly, mates, motor } = pickAndPlace();
    // The elbow motor sits on the upper arm, beyond the shoulder, so the shoulder carries it; the shoulder motor is on the base.
    const shoulder = need(assembly, mates.shoulder, motor!.shoulder);
    expect(shoulder.motorsBeyond).toEqual(['Elbow motor']);
    expect(shoulder.beyondKg - need(without(assembly, motor!.elbow), mates.shoulder, motor!.shoulder).beyondKg).toBeGreaterThan(0);
    expect(need(assembly, mates.elbow, motor!.elbow).motorsBeyond).toEqual([]);
    const made = checked(assembly, motor!.shoulder, mates.shoulder, 100);
    const judged = judgeMotor(made, made.instances.find(entry => entry.id === motor!.shoulder)!, context(made));
    expect(judged.why).toContain('counting the weight of Elbow motor');
    expect(judged.why).toContain('The motor\u2019s own weight is not added to the joint it drives; another motor beyond the joint is.');

    // The shoulder motor mated to the upper arm instead is beyond its own joint: it is the driver, and still adds nothing to it.
    const odd = pickAndPlace({ shoulderMotorOn: 'upper' });
    const driving = need(odd.assembly, odd.mates.shoulder, odd.motor!.shoulder);
    const counted = need(odd.assembly, odd.mates.shoulder);
    expect(driving.motorsBeyond).toEqual(['Elbow motor']);
    expect(counted.motorsBeyond).toEqual(['Shoulder motor', 'Elbow motor']);
    expect(counted.weightNm).toBeGreaterThan(driving.weightNm);
    // The elbow motor is on the near side of the elbow, so the elbow does not carry it.
    expect(need(odd.assembly, odd.mates.elbow, odd.motor!.elbow).motorsBeyond).toEqual([]);
  });

  it('turns Out of date when the grasp point moves past what the row was worked from', () => {
    const { assembly, mates, motor } = pickAndPlace();
    const made = checked(assembly, motor!.shoulder, mates.shoulder, 100);
    const row = (document: AssemblyDocument) => runChecks(inputOf(document)).checks.find(item => item.id === `motor:${motor!.shoulder}`)!;
    expect(row(made).state).toBe('pass');
    // The shoulder holds the payload at the longer of the stated reach and the grasp point: 60 mm more is still inside 500 mm.
    const within = setGraspPoint(made, { ...made.graspPoint!, atMm: [made.graspPoint!.atMm[0] + 60, ...made.graspPoint!.atMm.slice(1)] as [number, number, number] });
    expect(row(within).state).toBe('pass');
    const moved = setGraspPoint(made, { ...made.graspPoint!, atMm: [made.graspPoint!.atMm[0] + 200, ...made.graspPoint!.atMm.slice(1)] as [number, number, number] });
    expect(row(moved).state).toBe('out-of-date');
  });
});
