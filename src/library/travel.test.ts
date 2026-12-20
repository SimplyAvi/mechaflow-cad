import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addLink, updateStandIn } from '../layout/edit';
import { layoutOf } from '../layout/geometry';
import { jointLoads } from '../layout/loads';
import { mountOn } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { newAssembly, type AssemblyDocument, type Mate } from '../precision/documents';
import { graspWorld, setGraspPoint } from '../precision/grasp';
import { addMate, driveMates, type MateInput } from '../precision/mates';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { judgeMotor, motorNeed, type MotorContext } from './motorCheck';
import { setMotorDrive, torqueNeed } from './motorTorque';
import { insertItem } from './part';
import { positionText } from './travel';
import { sharedView } from './view';

const context: MotorContext = {
  needs: new Map([['payload', { id: 'payload', value: 2.5, unit: 'kg' } as unknown as StatedNeed]]),
  rebuilt: () => null, library: sharedView, units: unitsFor('metric'), safetyFactor: 2,
};

type Slide = Pick<MateInput, 'kind' | 'axis' | 'limits' | 'motion'>;
const slider = (translationMm: [number, number] | null, more: Partial<Slide> = {}): Slide =>
  ({ kind: 'slider', axis: 'X', limits: translationMm && { translationMm, rotationRad: null }, ...more });

/** A shoulder with a 300 mm link along X and a geared motor, and a bearing sliding on the far end of the
 * link, made by hand. The payload hangs from the middle of the bearing. */
function arm(slide: Slide) {
  const first = addLink(newAssembly('Arm'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
  const made = turnIntoPart(updateStandIn(first.assembly, first.standInId, { massKg: 0.2 }), first.standInId);
  const motored = insertItem(made.assembly, 'motor-nema17-17hs19-2004s1'), motorId = motored.instances.at(-1)!.id;
  const mounted = mountOn(motored, motorId, layoutOf(motored).points[0]!.id, true);
  const tooled = insertItem(mounted, 'bearing-608zz'), toolId = tooled.instances.at(-1)!.id;
  const mated = addMate(tooled, { ...slide, base: { instanceId: made.instanceId, anchorId: '+X' }, moving: { instanceId: toolId, anchorId: '-X' } });
  const held = setGraspPoint(mated.assembly, { instanceId: toolId, atMm: [0, 0, 0], basis: 'entered' });
  return { assembly: setMotorDrive(held, motorId, { mateId: '', gearRatio: 10, efficiency: 0.9, checked: null }), motorId, mateId: mated.mateId };
}
const shoulder = (assembly: AssemblyDocument) => jointLoads(assembly, context)[0]!;
const judged = (assembly: AssemblyDocument, motorId: string) => judgeMotor(assembly, assembly.instances.find(item => item.id === motorId)!, context);
/** How far the grasp point is from the shoulder's axis, which runs along Y through (0, 0, 300), m. */
const outAt = (assembly: AssemblyDocument) => { const [x, , z] = graspWorld(assembly)!; return Math.hypot(x, z - 300) / 1000; };

describe('the torque of a design with a slide', () => {
  it('is worked out at the worst end of its travel, wherever the slide is dragged to', () => {
    const { assembly, motorId, mateId } = arm(slider([-300, 100]));
    const dragged = driveMates(assembly, { [mateId]: { tz: -250 } });
    // Read where it stands, the dragged design would ask a fraction of this: the tool is 250 mm nearer.
    expect(graspWorld(dragged)![0]).toBeCloseTo(graspWorld(assembly)![0] - 250, 6);
    for (const current of [assembly, dragged, driveMates(assembly, { [mateId]: { tz: 100 } })]) {
      const need = shoulder(current).need!;
      expect(need.payloadNm).toBeCloseTo(2.5 * STANDARD_GRAVITY * (outAt(assembly) + 0.1), 3);
      expect(need.totalNm).toBeCloseTo(shoulder(assembly).need!.totalNm, 9);
      expect(need.slides).toEqual([expect.objectContaining({ name: 'Slider 1', valueMm: 100, basis: 'limits' })]);
      expect(shoulder(current).state).toBe('fail');
      expect(judged(current, motorId).need!.totalNm).toBeCloseTo(need.totalNm, 9);
    }
    expect(positionText(shoulder(dragged).need!.slides, context.units)).toBe('Slider 1 at 100 mm (at the end of its travel limit)');
    expect(judged(dragged, motorId).why).toContain('with Slider 1 at 100 mm');
  });

  it('takes a slide with no travel limit as far as it stays on the part it slides on', () => {
    const { assembly, mateId } = arm(slider(null));
    const need = shoulder(assembly).need!;
    // Made with the tool's middle past the end of the 300 mm link, so where it was made is its farthest.
    expect(need.payloadNm).toBeCloseTo(2.5 * STANDARD_GRAVITY * outAt(assembly), 6);
    for (const tz of [-500, 400]) expect(shoulder(driveMates(assembly, { [mateId]: { tz } })).need!.totalNm).toBeCloseTo(need.totalNm, 9);
    expect(positionText(need.slides, context.units)).toBe('Slider 1 at 0 mm (no travel limit is set, so as far as it stays on Link 1)');
  });

  it('tries both ways a planar mate slides', () => {
    const { assembly, mateId } = arm({ kind: 'planar', axis: 'Z', limits: { translationMm: [-40, 60], rotationRad: null } });
    const need = shoulder(assembly).need!;
    for (const drive of [{ tx: -40, ty: -40 }, { tx: 20, ty: 55 }]) expect(shoulder(driveMates(assembly, { [mateId]: drive })).need!.totalNm).toBeCloseTo(need.totalNm, 9);
    // The plane's X points out along the arm: farthest out is where the payload weighs most.
    expect(need.slides.find(item => item.axis === 'X')!.valueMm).toBe(60);
  });

  it('leaves a slide that is held static where it is held', () => {
    const { assembly } = arm(slider([-300, 100], { motion: 'static' }));
    expect(shoulder(assembly).need!.slides).toEqual([]);
  });

  it('does the same for a joint made by mating parts', () => {
    let assembly = newAssembly('Mated');
    for (const item of ['motor-nema17-17hs19-2004s1', 'bearing-608zz', 'bearing-6000zz']) assembly = insertItem(assembly, item);
    const [motor, turned, tool] = assembly.instances.map(item => item.id) as [string, string, string];
    assembly = { ...assembly, instances: assembly.instances.map(item => item.id === motor ? { ...item, grounded: true } : item) };
    const hinge = addMate(assembly, { kind: 'revolute', axis: 'Y', limits: null, base: { instanceId: motor, anchorId: '+Z' }, moving: { instanceId: turned, anchorId: '-X' } });
    const slid = addMate(hinge.assembly, { ...slider([0, 200]), base: { instanceId: turned, anchorId: '+X' }, moving: { instanceId: tool, anchorId: '-X' } });
    const asked = (current: AssemblyDocument) => {
      const found = torqueNeed(current, hinge.mateId, context.needs, context.rebuilt, context.library, motor);
      if (!found.ok) throw new Error(found.why);
      return found.need;
    };
    const dragged = driveMates(slid.assembly, { [slid.mateId]: { tz: 30 } });
    expect(asked(dragged).totalNm).toBeCloseTo(asked(slid.assembly).totalNm, 9);
    expect(asked(dragged).slides).toEqual([expect.objectContaining({ valueMm: 200 })]);
    const found = motorNeed(dragged, dragged.instances[0]!, hinge.mateId, context);
    expect(found.ok && found.need.totalNm).toBeCloseTo(asked(dragged).totalNm, 9);
  });

  it('follows a slider on its pinion as far as the pinion turns', () => {
    const { assembly, motorId, mateId } = arm(slider(null));
    const added = insertItem(assembly, 'bearing-6000zz'), pinion = added.instances.at(-1)!.id;
    const geared = addMate(added, { kind: 'revolute', axis: 'Z', limits: { translationMm: null, rotationRad: [-1, 2] }, base: { instanceId: motorId, anchorId: '+Z' }, moving: { instanceId: pinion, anchorId: '-Z' } });
    const coupled = { ...geared.assembly, mates: geared.assembly.mates.map((mate: Mate) => mate.id === mateId ? { ...mate, coupling: { mateId: geared.mateId, pinionRadiusMm: 30 } } : mate) };
    const need = shoulder(coupled).need!;
    expect(need.slides).toEqual([expect.objectContaining({ valueMm: 60, basis: 'pinion' })]);
  });
});
