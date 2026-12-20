import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addBox, addCable, addLink, addPoint, updateStandIn } from '../layout/edit';
import { layoutOf } from '../layout/geometry';
import { jointLoads } from '../layout/loads';
import { mountOn } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { addMate, driveMates, setMateLimits } from '../precision/mates';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { unitsFor } from '../units/units';
import { itemById } from './catalog';
import { motorDriveOf } from './driveRecord';
import { judgeMotor, motorNeed, type MotorContext } from './motorCheck';
import { fingerprintOf, setMotorDrive } from './motorTorque';
import { insertItem } from './part';
import { sharedView } from './view';

const context: MotorContext = {
  needs: new Map([['payload', { id: 'payload', value: 0.5, unit: 'kg' } as unknown as StatedNeed]]),
  rebuilt: () => null, library: sharedView, units: unitsFor('metric'), safetyFactor: 2,
};

/** A design briefed as a hand, which is not worked out for a person lifting, so that only its own loads count. */
const ownLoads = (name: string): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });
/** A motor on the shoulder of a two-link arm, strung to a post. The upper link has a stated mass. */
function arm() {
  const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
  const second = addLink(first.assembly, { pointId: first.toId }, { atMm: [350, 0, 100] });
  const boxed = addBox(updateStandIn(second.assembly, first.standInId, { massKg: 2 }), { pointId: second.toId });
  const weighed = updateStandIn(boxed.assembly, boxed.standInId, { massKg: 0.05 });
  const post = addPoint(weighed, [0, 0, 400], { fixed: true });
  const cabled = addCable(post.assembly, [post.pointId, first.toId], 5).assembly;
  const shoulder = layoutOf(cabled).points[0]!.id;
  const added = insertItem(cabled, 'motor-nema17-17hs19-2004s1'), motorId = added.instances.at(-1)!.id;
  return { assembly: mountOn(added, motorId, shoulder, true), motorId, shoulder, upper: first.standInId };
}
/** A 608ZZ bearing, mated by hand to the end of the motor's shaft by its near face. */
function handMated(assembly: AssemblyDocument, motorId: string, kind: 'revolute' | 'fastened') {
  const added = insertItem(assembly, 'bearing-608zz'), partId = added.instances.at(-1)!.id;
  return { ...addMate(added, { kind, axis: 'Y', limits: null, base: { instanceId: motorId, anchorId: '+Z' }, moving: { instanceId: partId, anchorId: '-X' } }), partId };
}
const motorOf = (assembly: AssemblyDocument, id: string) => assembly.instances.find(item => item.id === id)!;
const panel = (assembly: AssemblyDocument, shoulder: string) => jointLoads(assembly, context).find(item => item.pointId === shoulder)!;

describe('the motor check of a joint of the layout', () => {
  it('asks what the Layout panel does, counting stated masses, stand-ins and cables', () => {
    const { assembly, motorId, shoulder, upper } = arm();
    const made = turnIntoPart(assembly, upper).assembly;
    const load = panel(made, shoulder), judged = judgeMotor(made, motorOf(made, motorId), context);
    expect(load.need!.cableNm).not.toBe(0);
    const { mateId: _mate, jointName: _name, ...asked } = judged.need!, { mateId: _none, jointName: _point, ...shown } = load.need!;
    expect(asked).toEqual(shown);
    // Turning the link into a part, with its own weight estimate, changes neither figure.
    expect(judged.need!.totalNm).toBeCloseTo(panel(assembly, shoulder).need!.totalNm, 9);
    expect(judged.why).toContain('Weighed from their size, as solid PLA: Link 2.');
    expect(judged.why).toContain('N·m held by Cable 1');
  });

  it('shows those figures for a motor on a joint with nothing mated to it yet, without recording them', () => {
    const { assembly, motorId, shoulder } = arm();
    expect(motorDriveOf(motorOf(assembly, motorId))).toBeFalsy();
    const judged = judgeMotor(assembly, motorOf(assembly, motorId), context);
    expect(judged).toMatchObject({ state: 'not-checked', why: expect.stringMatching(/^Not recorded yet/), fix: expect.stringMatching(/Turn a stand-in/) });
    expect(judged.need!.totalNm).toBe(panel(assembly, shoulder).need!.totalNm);
  });

  it('records a check of that figure that stays current', () => {
    const { assembly, motorId, shoulder, upper } = arm();
    const made = turnIntoPart(assembly, upper).assembly;
    const mateId = made.mates.find(mate => mate.metadata.layoutJoint === shoulder)!.id;
    const found = motorNeed(made, motorOf(made, motorId), mateId, context);
    if (!found.ok) throw new Error(found.why);
    const drive = { mateId, gearRatio: 30, efficiency: 0.9 };
    const fingerprint = fingerprintOf(found.need, drive, itemById('motor-nema17-17hs19-2004s1')!);
    const checked = setMotorDrive(made, motorId, { ...drive, checked: { fingerprint, requiredNm: found.need.totalNm * 2 } });
    expect(judgeMotor(checked, motorOf(checked, motorId), context).state).toBe('pass');
    const heavier = updateStandIn(checked, upper, { massKg: 4 });
    expect(judgeMotor(heavier, motorOf(heavier, motorId), context).state).toBe('out-of-date');
  });

  it.each([
    ['turned by a mate made by hand counts', 'revolute' as const, 0.0122],
    ['only fastened to the motor does not count', 'fastened' as const, 0],
  ])('asks the same as the Layout panel where a part %s', (_, kind, countedKg) => {
    const { assembly, motorId, shoulder } = arm();
    const { assembly: mated, mateId, partId } = handMated(assembly, motorId, kind);
    const { max } = componentBounds(mated, partId);
    const before = panel(assembly, shoulder).need!, shown = panel(mated, shoulder).need!;
    // NSK publishes 12.2 g for a 608ZZ. The shaft is at x = 0 and the part starts there, so its middle is half its length out.
    expect(shown.weightNm - before.weightNm).toBeCloseTo(countedKg * STANDARD_GRAVITY * max.x / 2000, 6);
    expect(shown.beyondKg - before.beyondKg).toBeCloseTo(countedKg, 9);
    if (kind === 'fastened') return;
    const found = motorNeed(mated, motorOf(mated, motorId), mateId, context);
    if (!found.ok) throw new Error(found.why);
    expect(found.need.totalNm).toBeCloseTo(shown.totalNm, 9);
    expect(found.need.beyond).toEqual(shown.beyond);
  });

  it.each([['at the joint', 0], ['at the joint beyond it', 1]])('asks the same after a part mated by hand %s is dragged to test it', (_, at) => {
    const { assembly, motorId, shoulder } = arm();
    const added = insertItem(assembly, 'motor-nema17-17hs19-2004s1'), elbowMotor = added.instances.at(-1)!.id;
    const both = mountOn(added, elbowMotor, layoutOf(added).points[1]!.id, true);
    const { assembly: mated, mateId, partId } = handMated(both, [motorId, elbowMotor][at]!, 'revolute');
    const dragged = driveMates(mated, { [mateId]: { rz: Math.PI } });
    expect(componentBounds(dragged, partId).max.x).toBeLessThan(componentBounds(mated, partId).max.x - 20);
    // The machine is the same one, so every joint asks for what it did.
    const before = panel(mated, shoulder).need!, after = panel(dragged, shoulder).need!;
    for (const key of ['weightNm', 'payloadNm', 'cableNm', 'accelerationNm', 'totalNm'] as const) expect(after[key]).toBeCloseTo(before[key], 9);
    const asked = (current: AssemblyDocument) => {
      const found = motorNeed(current, motorOf(current, [motorId, elbowMotor][at]!), mateId, context);
      if (!found.ok) throw new Error(found.why);
      return found.need.totalNm;
    };
    expect(asked(dragged)).toBeCloseTo(asked(mated), 9);
  });

  it('takes the swing from the mate asked about, so a check moved to another joint stays current', () => {
    const { assembly, motorId, shoulder, upper } = arm();
    const elbow = layoutOf(assembly).points[1]!.id, fore = layoutOf(assembly).standIns[1]!.id;
    const made = turnIntoPart(turnIntoPart(assembly, upper).assembly, fore).assembly;
    const mateAt = (pointId: string) => made.mates.find(mate => mate.metadata.layoutJoint === pointId)!.id;
    const limited = setMateLimits(setMateLimits(made, mateAt(shoulder), { translationMm: null, rotationRad: [-0.25, 0.25] }), mateAt(elbow), { translationMm: null, rotationRad: [-1, 1] });
    const gearing = { gearRatio: 100, efficiency: 0.9 };
    // Told it drives the elbow, a motor on the shoulder leaves the shoulder its own limits.
    const onElbow = setMotorDrive(limited, motorId, { mateId: mateAt(elbow), ...gearing, checked: null });
    expect(panel(onElbow, shoulder).need!.spanRad).toBeCloseTo(0.5, 9);
    expect(judgeMotor(onElbow, motorOf(onElbow, motorId), context).need!.spanRad).toBeCloseTo(2, 9);
    // Checked against the shoulder while the elbow is still what is recorded.
    const found = motorNeed(onElbow, motorOf(onElbow, motorId), mateAt(shoulder), context);
    if (!found.ok) throw new Error(found.why);
    expect(found.need.spanRad).toBeCloseTo(0.5, 9);
    const drive = { mateId: mateAt(shoulder), ...gearing };
    const fingerprint = fingerprintOf(found.need, drive, itemById('motor-nema17-17hs19-2004s1')!);
    const saved = setMotorDrive(onElbow, motorId, { ...drive, checked: { fingerprint, requiredNm: found.need.totalNm } });
    expect(judgeMotor(saved, motorOf(saved, motorId), context).state).toBe('pass');
  });

  it('takes the limits of a mate made by hand at the joint on its first check', () => {
    const { assembly, motorId } = arm();
    const { assembly: mated, mateId } = handMated(assembly, motorId, 'revolute');
    const limited = setMateLimits(mated, mateId, { translationMm: null, rotationRad: [-1, 1] });
    expect(motorNeed(limited, motorOf(limited, motorId), mateId, context)).toMatchObject({ ok: true, need: { spanRad: 2, span: 'limits' } });
  });
});
