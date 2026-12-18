/* The grip check: the force each jaw needs against what the servo gives through the pinion, and the jaws' travel. */
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import type { ChecksReport } from '../checks/types';
import { newAssembly, newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { addMate } from '../precision/mates';
import { setMateCoupling } from '../precision/motion';
import { STANDARD_GRAVITY } from '../precision/studies';
import { insertComponent } from '../precision/placeSources';
import { METRIC, US_CUSTOMARY, type Units } from '../units/units';
import { setGripCheck, GRIP_CHECK, gripCheckOf, gripperServo, jawForceN, judgeGrip, pinionRadiusFor, requiredJawForceN, servosThatCarry, type GripCheck } from './gripForce';
import { insertItem, standardInstances } from './part';
import { sharedView, type LibraryView } from './view';
import { recordDecision } from '../precision/decisions';
import { linkableCheck, readEvidence } from '../precision/evidence';
import { gripperOf } from '../precision/grasp';

const block = (name: string, size: [number, number, number]): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  return part;
};
const QUARTER = Math.PI / 2;

/** A parallel gripper with a library servo on its body: pinion on a revolute mate, two jaws on sliders that follow it. */
function gripper(servoId = 'servo-sg92r', radiusMm = 8, payloadKg = 1) {
  let assembly: AssemblyDocument = newAssembly('Gripper');
  const add = (name: string, size: [number, number, number]) => {
    const next = insertComponent(assembly, block(name, size));
    assembly = next.assembly;
    return next.instanceId;
  };
  const body = add('Gripper body', [60, 40, 30]), pinion = add('Drive pinion', [16, 16, 6]);
  const left = add('Left jaw', [50, 8, 10]), right = add('Right jaw', [50, 8, 10]);
  const mate = (base: string, baseAnchor: string, moving: string, movingAnchor: string, kind: 'revolute' | 'slider' | 'fastened', axis: 'Y' | 'Z', limits: NonNullable<AssemblyDocument['mates'][number]['limits']> | null) => {
    const next = addMate(assembly, { kind, axis, limits, motion: 'driven', base: { instanceId: base, anchorId: baseAnchor }, moving: { instanceId: moving, anchorId: movingAnchor } });
    assembly = next.assembly;
    return next.mateId;
  };
  const turn = mate(body, '+Z', pinion, '-Z', 'revolute', 'Z', { translationMm: null, rotationRad: [0, QUARTER] });
  const slideLeft = mate(body, '+Y', left, '-Y', 'slider', 'Y', { translationMm: [0, 20], rotationRad: null });
  const slideRight = mate(body, '-Y', right, '+Y', 'slider', 'Y', { translationMm: [-20, 0], rotationRad: null });
  assembly = setMateCoupling(assembly, slideLeft, { mateId: turn, pinionRadiusMm: radiusMm });
  assembly = setMateCoupling(assembly, slideRight, { mateId: turn, pinionRadiusMm: radiusMm, opposite: true });
  assembly = insertItem(assembly, servoId);
  const servo = assembly.instances.at(-1)!;
  assembly = addMate(assembly, { kind: 'fastened', axis: 'Z', limits: null, motion: 'static', base: { instanceId: body, anchorId: '+X' }, moving: { instanceId: servo.id, anchorId: '-X' } }).assembly;
  return {
    assembly: { ...assembly, brief: { statement: 'A pick-and-place gripper', templateId: null, requirements: [
      { id: 'payload', label: 'Payload', value: payloadKg, unit: 'kg', provenance: 'user-stated' as const },
      { id: 'reach', label: 'Reach', value: 0.5, unit: 'm', provenance: 'user-stated' as const },
    ] } },
    ids: { body, pinion, left, right, servo: servo.id }, mates: { turn, slideLeft, slideRight },
  };
}

const context = (assembly: AssemblyDocument, units: Units = METRIC, library: LibraryView = sharedView) =>
  ({ needs: statedNeeds(assembly, null), rebuilt: () => null, library, units, safetyFactor: 2 });
const grip = (friction: number | null = 0.3, more: Partial<GripCheck> = {}): GripCheck => ({ friction, efficiency: 0.7, stallShare: 0.5, partWidthMm: null, checked: null, ...more });
/** The grip as the form records it: saved, then worked out and its fingerprint kept. */
function checked(assembly: AssemblyDocument, servoId: string, record: GripCheck, units: Units = METRIC): AssemblyDocument {
  const draft = setGripCheck(assembly, servoId, record);
  const found = judgeGrip(draft, context(draft, units))!;
  return setGripCheck(draft, servoId, { ...record, checked: found.fingerprint ? { fingerprint: found.fingerprint, requiredN: found.requiredN!, travel: found.travelFingerprint } : null });
}
const report = (document: AssemblyDocument, units: Units = METRIC): ChecksReport => runChecks({
  document, units, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
});
const rowOf = (document: AssemblyDocument, prefix = 'grip-force:') => report(document).checks.find(check => check.id.startsWith(prefix));

describe('the grip arithmetic of the report', () => {
  // 1 kg, g = 9.81 m/s², a = 0.50 m/s², two jaws: 2 μ F ≥ SF m (g + a).
  const need = (friction: number, factor: number) => requiredJawForceN(1, 0.5, friction, factor, 9.81);
  const near = (value: number, expected: number) => expect(Math.abs(value / expected - 1)).toBeLessThan(0.01);

  it('needs 34 N per jaw at friction 0.3 and factor 2, 17 N at 0.6, 69 N and 34 N at a factor of 4', () => {
    near(need(0.3, 2), 2 * 10.31 / 0.6);
    near(need(0.6, 2), 2 * 10.31 / 1.2);
    near(need(0.3, 4), 4 * 10.31 / 0.6);
    near(need(0.6, 4), 4 * 10.31 / 1.2);
    expect([need(0.3, 2), need(0.6, 2), need(0.3, 4), need(0.6, 4)].map(Math.round)).toEqual([34, 17, 69, 34]);
  });

  it('gives 11, 24 and 40 N per jaw from the three servos at an 8 mm pinion and 0.7 efficiency, at their full torque', () => {
    const forces = [0.245, 0.539, 0.922].map(torque => jawForceN(torque, 0.7, 8));
    forces.forEach((force, index) => near(force, 0.7 * [0.245, 0.539, 0.922][index]! / 0.016));
    expect(forces.map(Math.round)).toEqual([11, 24, 40]);
  });

  it('runs both ways: the radius at which a torque just gives a force', () => {
    expect(jawForceN(0.4, 0.7, pinionRadiusFor(0.4, 0.7, 30))).toBeCloseTo(30, 9);
  });
});

describe('the grip of the servo on a gripper', () => {
  it('finds the library servo on the body and reads the pinion\u2019s radius from the jaws', () => {
    const { assembly, ids } = gripper();
    const found = gripperOf(assembly)!;
    expect(found.pinionRadiusMm).toBe(8);
    expect(gripperServo(assembly, found, sharedView)?.id).toBe(ids.servo);
    expect(standardInstances(assembly).filter(entry => entry.item?.itemId === 'servo-sg92r')).toHaveLength(1);
  });

  it('reads Fail with the SG92R at friction 0.3, 1 kg, factor 2: the force needed, the force it gives and the servos that carry it', () => {
    // A pinion of 4 mm is within reach of the strongest servo, so the list has something to say.
    const { assembly, ids } = gripper('servo-sg92r', 4);
    const row = rowOf(checked(assembly, ids.servo, grip()))!;
    // No joint swings the gripper, so only its weight is held: 2 × 1 kg × 9.80665 ÷ (2 × 0.3).
    const needed = 2 * STANDARD_GRAVITY / 0.6;
    expect(row.state).toBe('fail');
    expect(row.why).toContain(`Each jaw has to press with ${needed.toFixed(1)} N`);
    // The SG92R's 0.245 N·m is a stall rating, so half counts: 0.7 × 0.1225 ÷ (2 × 0.004).
    expect(row.why).toContain(`that is ${(0.7 * 0.1225 / 0.008).toFixed(1)} N on each jaw`);
    expect(row.why).toMatch(/short by \d+%/);
    expect(row.why).toMatch(/Library servos that carry it at these assumptions: MG996R/);
    expect(row.fix).toMatch(/Choose one of the 1 library servo that carry it \(MG996R/);
    expect(row.needs).toEqual(['grip-force', 'payload', 'safety-factor']);
  });

  it('reads Pass with a stronger servo, and carries the figures', () => {
    const { assembly, ids } = gripper('servo-mg996r', 4);
    const row = rowOf(checked(assembly, ids.servo, grip()))!;
    expect(row.state).toBe('pass');
    expect(row.why).toMatch(/to spare/);
    expect(row.why).toContain('stall rating that cannot be held, so 50% of it counts');
    // 0.7 × 0.461 ÷ 0.008 = 40.3 N against 32.7 N.
    expect(row.why).toContain('40.3 N on each jaw');
  });

  it('says the same arithmetic as the report where the stall share is set to the whole rating', () => {
    const { assembly, ids } = gripper('servo-mg996r', 8);
    const result = judgeGrip(checked(assembly, ids.servo, grip(0.3, { stallShare: 1 })), context(assembly))!;
    expect(result.availableN).toBeCloseTo(0.7 * 0.922 / 0.016, 6);
    // At the default half, the same servo is short at this radius.
    expect(judgeGrip(checked(assembly, ids.servo, grip()), context(assembly))!.force.state).toBe('fail');
  });

  it('is Not checked, never Pass, while the friction, the servo\u2019s rating or the radius is missing', () => {
    const { assembly, ids } = gripper('servo-mg996r', 4);
    // No grip recorded at all, and a record with no friction.
    expect(rowOf(assembly)!.state).toBe('not-checked');
    expect(rowOf(assembly)!.why).toMatch(/No pad friction is stated, and none is assumed in its place/);
    const noFriction = setGripCheck(assembly, ids.servo, grip(null));
    expect(rowOf(noFriction)!.state).toBe('not-checked');
    expect(rowOf(noFriction)!.needs).toEqual(['grip-force']);
    // The library has no torque for it.
    const bare: LibraryView = { ...sharedView, record: ref => {
      const record = sharedView.record(ref);
      return record?.tier === 'standard' ? { ...record, item: { ...record.item, ratings: record.item.ratings.filter(rating => rating.quantity !== 'torqueNm') } } : record;
    } };
    const noTorque = judgeGrip(checked(assembly, ids.servo, grip()), context(assembly, METRIC, bare))!;
    expect(noTorque.force.state).toBe('not-checked');
    expect(noTorque.force.why).toMatch(/no torque rating for MG996R/);
    // The jaws are on pinions of different radii, so the force each gets is not known.
    const uneven: AssemblyDocument = { ...assembly, mates: assembly.mates.map(mate => mate.id === assembly.mates.find(entry => entry.coupling?.opposite)!.id ? { ...mate, coupling: { ...mate.coupling!, pinionRadiusMm: 6 } } : mate) };
    const noRadius = judgeGrip(checked(uneven, ids.servo, grip()), context(uneven))!;
    expect(noRadius.force.state).toBe('not-checked');
    expect(noRadius.force.why).toMatch(/not on the same pinion radius/);
    // No payload stated.
    const none: AssemblyDocument = { ...assembly, brief: { ...assembly.brief!, requirements: [] } };
    expect(judgeGrip(checked(none, ids.servo, grip()), context(none))!.force.why).toMatch(/No payload is stated/);
  });

  it('turns Out of date when the payload or the jaw changes after it was checked, and Pass again once checked again', () => {
    const { assembly, ids, mates } = gripper('servo-mg996r', 4);
    const done = checked(assembly, ids.servo, grip());
    expect(rowOf(done)!.state).toBe('pass');
    // The payload doubles.
    const heavier: AssemblyDocument = { ...done, brief: { ...done.brief!, requirements: done.brief!.requirements.map(item => item.id === 'payload' ? { ...item, value: 1.2 } : item) } };
    expect(rowOf(heavier)!.state).toBe('out-of-date');
    expect(rowOf(heavier)!.why).toMatch(/It was worked out when each jaw had to press with 32\.7 N/);
    expect(rowOf(heavier)!.needs).toContain('payload');
    // The jaws' pinion radius changes.
    const smaller = setMateCoupling(setMateCoupling(done, mates.slideLeft, { mateId: mates.turn, pinionRadiusMm: 5 }), mates.slideRight, { mateId: mates.turn, pinionRadiusMm: 5, opposite: true });
    expect(rowOf(smaller)!.state).toBe('out-of-date');
    // A jaw's slider travel changes.
    const shorter: AssemblyDocument = { ...done, mates: done.mates.map(mate => mate.id === mates.slideLeft ? { ...mate, limits: { translationMm: [0, 10] as [number, number], rotationRad: null } } : mate) };
    expect(rowOf(shorter)!.state).toBe('out-of-date');
    // The safety factor only moves the verdict.
    expect(judgeGrip(done, { ...context(done), safetyFactor: 3 })!.force.state).toBe('fail');
    // Checking again records the new figures.
    expect(rowOf(checked(heavier, ids.servo, grip()))!.state).toBe('pass');
  });

  it('keeps what was stated on the servo\u2019s component, and ignores a record it cannot read', () => {
    const { assembly, ids } = gripper();
    const saved = setGripCheck(assembly, ids.servo, grip(0.3, { partWidthMm: 50 }));
    expect(gripCheckOf(saved.instances.find(entry => entry.id === ids.servo)!)).toMatchObject({ friction: 0.3, efficiency: 0.7, stallShare: 0.5, partWidthMm: 50 });
    const broken = { ...saved, instances: saved.instances.map(entry => entry.id === ids.servo ? { ...entry, metadata: { ...entry.metadata, [GRIP_CHECK]: { friction: 'lots', efficiency: -1 } } } : entry) };
    expect(gripCheckOf(broken.instances.find(entry => entry.id === ids.servo)!)).toMatchObject({ friction: null, efficiency: null });
    expect(rowOf(broken)!.state).toBe('not-checked');
    expect(gripCheckOf(setGripCheck(saved, ids.servo, null).instances.find(entry => entry.id === ids.servo)!)).toBeNull();
  });

  it('works out the acceleration from the stated reach when a joint swings the gripper', () => {
    const { assembly, ids } = gripper('servo-mg996r', 4);
    // An arm joint above the gripper body: the body is carried on a revolute joint of a grounded base.
    const arm = insertComponent(assembly, block('Base', [100, 100, 20]));
    const base = arm.instanceId;
    // The body hangs from the base through a turning joint, so the body is no longer the root.
    const hung = addMate(arm.assembly, { kind: 'revolute', axis: 'Z', limits: { translationMm: null, rotationRad: [0, QUARTER] }, motion: 'driven', base: { instanceId: base, anchorId: '+X' }, moving: { instanceId: ids.body, anchorId: '-X' } }).assembly;
    const grounded: AssemblyDocument = { ...hung, instances: hung.instances.map(entry => ({ ...entry, grounded: entry.id === base })) };
    const result = judgeGrip(checked(grounded, ids.servo, grip()), context(grounded))!;
    // A quarter turn in half of a 5 s cycle is 16 × (π/2) / 25 rad/s², at the stated 0.5 m reach.
    const alpha = 16 * QUARTER / 25;
    const expected = 2 * 1 * (STANDARD_GRAVITY + alpha * 0.5) / 0.6;
    expect(result.requiredN).toBeCloseTo(expected, 6);
    // The report's hand figure, a = 0.50 m/s², is this to within 1%.
    expect(Math.abs(alpha * 0.5 / 0.5 - 1)).toBeLessThan(0.01);
    expect(result.force.why).toMatch(/Each jaw has to press with 3[45]\.\d N/);
  });
});

describe('the jaws\u2019 travel against the width of the part', () => {
  // The jaws sit on the two sides of a 40 mm body, so they are 40 mm apart closed and 40 + 2 × 12.57 apart open at 8 mm.
  const travel = (width: number | null, radius = 8) => {
    const { assembly, ids } = gripper('servo-mg996r', radius);
    const done = checked(assembly, ids.servo, grip(0.3, { partWidthMm: width, stallShare: 1 }));
    return { done, row: rowOf(done, 'grip-travel:'), ids };
  };

  it('is not asked about until something is stated, and is Not checked with no part width', () => {
    const { assembly, ids } = gripper('servo-mg996r');
    expect(rowOf(assembly, 'grip-travel:')).toBeUndefined();
    expect(rowOf(setGripCheck(assembly, ids.servo, grip()), 'grip-travel:')!.state).toBe('not-checked');
    expect(rowOf(setGripCheck(assembly, ids.servo, grip()), 'grip-travel:')!.why).toMatch(/No part width is stated/);
  });

  it('passes for a part between the closed and the open gap, with both gaps in the working', () => {
    const { row } = travel(50);
    expect(row!.state).toBe('pass');
    expect(row!.why).toMatch(/jaws open to 65\.1 mm and close to 40 mm, around the 50 mm part/);
    expect(row!.working!.steps.join(' ')).toMatch(/Gap between the jaws at each limit of the pinion/);
    expect(row!.needs).toEqual([]);
  });

  it('reads the same gap when the whole gripper is turned out of line with the axes, as on an arm that has swung, and is not out of date for it', () => {
    const { assembly, ids } = gripper('servo-mg996r', 8);
    const swing = (document: AssemblyDocument): AssemblyDocument => ({
      ...document, instances: document.instances.map(item => item.id === ids.body ? { ...item, rotationRad: [0, 0, 0.61] as [number, number, number] } : item),
    });
    // The body is the anchor: turning it about the vertical carries the pinion, the jaws and the servo round with it.
    const record = grip(0.3, { partWidthMm: 50, stallShare: 1 });
    const row = rowOf(checked(swing(assembly), ids.servo, record), 'grip-travel:');
    expect(row!.state).toBe('pass');
    expect(row!.why).toMatch(/jaws open to 65\.1 mm and close to 40 mm, around the 50 mm part/);
    // Swinging the arm after the grip was checked changes nothing that the grip rests on.
    const swung = swing(checked(assembly, ids.servo, record));
    expect(rowOf(swung, 'grip-travel:')!.state).toBe('pass');
    expect(rowOf(swung, 'grip-force:')!.state).not.toBe('out-of-date');
  });

  it('fails when the part is wider than the jaws open, and when the jaws never close on it', () => {
    expect(travel(70).row).toMatchObject({ state: 'fail' });
    expect(travel(70).row!.why).toMatch(/does not fit: it is 70 mm wide and the jaws open to 65\.1 mm/);
    expect(travel(30).row!.state).toBe('fail');
    expect(travel(30).row!.why).toMatch(/do not reach it: .* close only to 40 mm/);
  });

  it('turns Out of date when the part\u2019s width or the jaws change', () => {
    const { done, ids } = travel(50);
    const wider = checked(done, ids.servo, grip(0.3, { partWidthMm: 55, stallShare: 1, checked: gripCheckOf(done.instances.find(entry => entry.id === ids.servo)!)!.checked }));
    // Recorded with its own width, the new one is checked at once; the stale record is the one carried over.
    expect(rowOf(wider, 'grip-travel:')!.state).toBe('pass');
    const stale = setGripCheck(done, ids.servo, { ...gripCheckOf(done.instances.find(entry => entry.id === ids.servo)!)!, partWidthMm: 55 });
    expect(rowOf(stale, 'grip-travel:')!.state).toBe('out-of-date');
  });

  it('is in the project\u2019s units', () => {
    const { done } = travel(50);
    const row = report(done, US_CUSTOMARY).checks.find(check => check.id.startsWith('grip-travel:'))!;
    expect(row.why).toMatch(/open to 2\.56 in and close to 1\.57 in, around the 1\.97 in part/);
    expect(row.why).not.toMatch(/\d mm\b/);
    const force = report(done, US_CUSTOMARY).checks.find(check => check.id.startsWith('grip-force:'))!;
    expect(force.why).toContain('lbf');
    expect(force.why).not.toMatch(/\d N\b/);
  });
});

describe('which library servos carry the grip', () => {
  it('lists those that press hard enough at the radius, strongest first, and none for an impossible grip', () => {
    expect(servosThatCarry(30, 4, 0.7, 0.5).map(entry => entry.item.itemId)).toEqual(['servo-mg996r']);
    expect(servosThatCarry(20, 4, 0.7, 1).map(entry => entry.item.itemId)).toEqual(['servo-mg996r', 'servo-sg5010', 'servo-sg92r']);
    expect(servosThatCarry(5000, 4, 0.7, 1)).toEqual([]);
  });
});

describe('the grip in the Checks panel and its needs', () => {
  it('lists grip force as a need once there is a gripper, judged by the grip check, and Not checked until it is', () => {
    const { assembly, ids } = gripper('servo-sg92r', 4);
    const before = report(assembly).needs.find(need => need.id === 'grip-force')!;
    expect(before).toMatchObject({ state: 'not-checked', basis: 'Worked out', stated: 'enough to hold the payload by friction' });
    expect(before.checks[0]).toMatch(/^grip-force:/);
    const failed = report(checked(assembly, ids.servo, grip())).needs.find(need => need.id === 'grip-force')!;
    expect(failed).toMatchObject({ state: 'fail' });
    expect(failed.why).toMatch(/Fails in .*grip force against the payload/);
    const strong = gripper('servo-mg996r', 4);
    expect(report(checked(strong.assembly, strong.ids.servo, grip())).needs.find(need => need.id === 'grip-force')).toMatchObject({ state: 'pass' });
    // The payload need is judged by it too, once it is worked out; the safety factor too.
    expect(report(checked(strong.assembly, strong.ids.servo, grip())).needs.find(need => need.id === 'payload')!.checks.some(id => id.startsWith('grip-force:'))).toBe(true);
  });

  it('judges a stated grip force too: the jaws must press with at least that', () => {
    const strong = gripper('servo-mg996r', 4);
    const asked: AssemblyDocument = { ...strong.assembly, brief: { ...strong.assembly.brief!, requirements: [
      ...strong.assembly.brief!.requirements, { id: 'grip-force', label: 'Grip force', value: 60, unit: 'N', provenance: 'user-stated' as const },
    ] } };
    const row = rowOf(checked(asked, strong.ids.servo, grip()))!;
    expect(row.state).toBe('fail');
    expect(row.why).toContain('you stated a grip force of 60 N, which is more');
    const need = report(checked(asked, strong.ids.servo, grip())).needs.find(item => item.id === 'grip-force')!;
    expect(need).toMatchObject({ stated: '60 N', basis: 'You said', state: 'fail' });
  });

  it('cites its sources in How it was worked out, and says it is an estimate', () => {
    const { assembly, ids } = gripper('servo-sg92r', 4);
    const row = rowOf(checked(assembly, ids.servo, grip()))!;
    const steps = row.working!.steps.join('\n');
    expect(row.working!.source).toMatch(/^Hand calculation, an estimate/);
    expect(steps).toContain('https://parker.com/parkerimages/automation/cat/English/1835cint.pdf');
    expect(steps).toContain('https://www.festo.com/fox/net/supportportal/Downloads/143032/26915/info_139_en.pdf');
    expect(steps).toMatch(/adafruit/);
    expect(steps).toMatch(/assumptions, not measurements/);
    expect(row.why).toMatch(/not a contact simulation/);
  });

  it('adds nothing for a design with no gripper', () => {
    expect(report(newAssembly('Empty')).checks.filter(check => check.id.startsWith('grip'))).toEqual([]);
    expect(report(newAssembly('Empty')).needs.some(need => need.id === 'grip-force')).toBe(false);
  });
});

describe('a decision that rests on the grip check', () => {
  const option = (id: string, label: string, rejectedReason: string | null) => ({ id, label, material: null, process: null, valueMm: null, metrics: [], rejectedReason });
  /** The servo decision linked to the grip row, read against the checks of `now`: the design as it was, or as it is. */
  function decisionOn(document: AssemblyDocument) {
    const entry = report(document).checks.find(check => check.id.startsWith('grip-force:'))!;
    return {
      entry,
      decided: recordDecision(document, {
        id: 'd-servo', kind: 'other', question: 'Which servo for the gripper?', instanceId: null, subject: document.name, parameter: null,
        options: [option('chosen', 'The servo', null), option('other', 'A smaller servo', 'Too weak for the payload.')], chosenId: 'chosen',
        reason: 'It holds the payload with a printed pad.', requirements: [{ documentId: document.id, requirementId: 'grip-force', label: 'Grip force', value: 'enough to hold the payload by friction' }],
        references: [], inputs: null, metadata: {},
        evidence: [{ id: 'link', kind: 'analysis', check: entry.id, title: entry.title, steps: [] }],
      }, '2026-12-17T10:00:00.000Z'),
    };
  }
  const reading = (decided: AssemblyDocument, now: AssemblyDocument = decided) => readEvidence(now, decided.decisions![0]!, report(now));

  it('can be linked, reads Approved for this use only while the grip passes and is current, and Contradicted when it fails', () => {
    const strong = gripper('servo-mg996r', 4);
    const passing = checked(strong.assembly, strong.ids.servo, grip());
    const { entry, decided } = decisionOn(passing);
    expect(linkableCheck(entry)).toBe(true);
    expect(reading(decided).standing).toBe('backed');
    expect(reading(decided).sentence).toMatch(/^Approved for this use: .*grip force against the payload passes and is current/);
    // The decision serves the grip force need, which this check judges.
    expect(reading(decided).needs).toEqual([expect.objectContaining({ id: 'grip-force', state: 'pass' })]);
    // It does not stand once the payload changes.
    const heavier: AssemblyDocument = { ...decided, brief: { ...decided.brief!, requirements: decided.brief!.requirements.map(item => item.id === 'payload' ? { ...item, value: 1.2 } : item) } };
    expect(reading(decided, heavier).standing).toBe('out-of-date');
    const weak = gripper('servo-sg92r', 4);
    expect(reading(decisionOn(checked(weak.assembly, weak.ids.servo, grip())).decided).standing).toBe('contradicted');
  });

  it('is not asked for: nothing about the grip prompts for analysis, with Learning on or off', () => {
    const weak = gripper('servo-sg92r', 4);
    const row = rowOf(weak.assembly)!;
    // The row waits quietly: it is Not checked, bears only on its own need, and the words are about what to state, never a push toward a study.
    expect(row.state).toBe('not-checked');
    expect(row.needs).toEqual(['grip-force']);
    expect(`${row.why} ${row.fix}`).not.toMatch(/\b(study|analy[sz]e|analysis)\b/i);
  });
});
