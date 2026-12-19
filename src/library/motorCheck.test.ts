import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addBox, addCable, addLink, addPoint, updateStandIn } from '../layout/edit';
import { layoutOf } from '../layout/geometry';
import { jointLoads } from '../layout/loads';
import { mountOn } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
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

/** A motor on the shoulder of a two-link arm, strung to a post. The upper link has a stated mass. */
function arm() {
  const first = addLink(newAssembly('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
  const second = addLink(first.assembly, { pointId: first.toId }, { atMm: [350, 0, 100] });
  const boxed = addBox(updateStandIn(second.assembly, first.standInId, { massKg: 2 }), { pointId: second.toId });
  const weighed = updateStandIn(boxed.assembly, boxed.standInId, { massKg: 0.05 });
  const post = addPoint(weighed, [0, 0, 400], { fixed: true });
  const cabled = addCable(post.assembly, [post.pointId, first.toId], 5).assembly;
  const shoulder = layoutOf(cabled).points[0]!.id;
  const added = insertItem(cabled, 'motor-nema17-17hs19-2004s1'), motorId = added.instances.at(-1)!.id;
  return { assembly: mountOn(added, motorId, shoulder, true), motorId, shoulder, upper: first.standInId };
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
});
