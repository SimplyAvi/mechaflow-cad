import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addBox, addCable, addLink, addPoint, updatePoint, updateStandIn } from '../layout/edit';
import { layoutOf } from '../layout/geometry';
import { jointLoads } from '../layout/loads';
import { asDrawn, bodyOf, mountOn } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { newAssembly, type AssemblyDocument, type Mate } from '../precision/documents';
import { graspWorld, setGraspPoint } from '../precision/grasp';
import { addMate, driveMates, mateValues, removeMate, setMateLimits, type MateInput } from '../precision/mates';
import { setMateCoupling, setMateMotion } from '../precision/motion';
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

  /** The arm with a second bearing on the end of its link, and a pinion on the motor that drives the two sliders opposite ways. */
  function jaws(turn: [number, number] | null, first: [number, number] | null = null, second: [number, number] | null = null) {
    const { assembly, motorId, mateId } = arm(slider(first));
    const other = insertItem(assembly, 'bearing-608zz'), otherId = other.instances.at(-1)!.id, linkId = assembly.mates.find(mate => mate.id === mateId)!.ends[0].instanceId;
    const slid = addMate(other, { ...slider(second), base: { instanceId: linkId, anchorId: '+X' }, moving: { instanceId: otherId, anchorId: '-X' } });
    const added = insertItem(slid.assembly, 'bearing-6000zz'), pinion = added.instances.at(-1)!.id;
    const geared = addMate(added, { kind: 'revolute', axis: 'Z', limits: turn && { translationMm: null, rotationRad: turn }, base: { instanceId: motorId, anchorId: '+Z' }, moving: { instanceId: pinion, anchorId: '-Z' } });
    const led = setMateCoupling(geared.assembly, mateId, { mateId: geared.mateId, pinionRadiusMm: 30 });
    return { assembly: setMateCoupling(led, slid.mateId, { mateId: geared.mateId, pinionRadiusMm: 30, opposite: true }), turnId: geared.mateId };
  }
  const slidesOf = (assembly: AssemblyDocument) => shoulder(assembly).need!.slides.map(({ valueMm, basis, atEnd }) => ({ valueMm: Number(valueMm.toFixed(6)), basis, atEnd }));

  it('moves two sliders on one pinion together, so one goes in as the other goes out', () => {
    // The payload is on the first, so it goes out 30 mm × 2 rad and takes the second the same way in.
    expect(slidesOf(jaws([-1, 2]).assembly)).toEqual([{ valueMm: 60, basis: 'pinion', atEnd: true }, { valueMm: -60, basis: 'pinion', atEnd: true }]);
    // With no turn stated, the limits of the sliders say how far it goes.
    expect(slidesOf(jaws(null, [0, 20], [-20, 0]).assembly)).toEqual([{ valueMm: 20, basis: 'limits', atEnd: true }, { valueMm: -20, basis: 'limits', atEnd: true }]);
  });

  it('stops a slider on a pinion at its own limit, and tries where it stops', () => {
    const { assembly } = jaws([-1, 2], [-10, 40]);
    expect(slidesOf(assembly)).toEqual([{ valueMm: 40, basis: 'limits', atEnd: true }, { valueMm: -40, basis: 'pinion', atEnd: false }]);
    expect(positionText(shoulder(assembly).need!.slides, context.units)).toContain('(between the ends of its travel)');
  });

  it('holds the sliders of a pinion that is held static', () => {
    const { assembly, turnId } = jaws([-1, 2]);
    expect(slidesOf(setMateMotion(assembly, turnId, 'static'))).toEqual([]);
  });

  /** A weightless 300 mm link on a shoulder, a slide along X at its end, and a 100 mm link of `kg` beyond that. A cable runs
   * from a held point at `postMm` to the far end. */
  function strung(postMm: [number, number, number], kg: number, tensionN: number) {
    const first = addLink(newAssembly('Strung'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const second = addLink(updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }), { pointId: first.toId }, { atMm: [400, 0, 300] });
    const sliding = updatePoint(updateStandIn(second.assembly, second.standInId, { massKg: kg }), first.toId, { joint: { kind: 'slides', axis: [1, 0, 0] } });
    const post = addPoint(sliding, postMm, { fixed: true });
    let assembly = addCable(post.assembly, [post.pointId, second.toId], tensionN).assembly;
    for (const id of [first.standInId, second.standInId]) assembly = turnIntoPart(assembly, id).assembly;
    const slide = assembly.mates.find(mate => mate.kind === 'slider')!;
    return setMateLimits(assembly, slide.id, { translationMm: [-200, 100], rotationRad: null });
  }
  const bare = { ...context, needs: new Map<string, StatedNeed>() };

  it('moves the end of a tension cable with the slide it is beyond', () => {
    const { need, holds } = jointLoads(strung([0, 0, 600], 1, 5), bare)[0]!;
    expect(need!.slides).toEqual([expect.objectContaining({ valueMm: 100 })]);
    // 1 kg at 450 mm, less a cable from 300 mm above the shoulder to a point 500 mm out.
    const weightNm = STANDARD_GRAVITY * 0.45, leverM = 0.3 * 0.5 / Math.hypot(0.3, 0.5);
    expect(need!.totalNm - need!.accelerationNm).toBeCloseTo(weightNm - 5 * leverM, 4);
    expect(holds[0]!.tensionN).toBeCloseTo(weightNm / leverM, 3);
  });

  it('finds a cable pulling hardest between the ends, and does not call that an end', () => {
    // From 300 mm out and 100 mm up, the cable's lever is longest with its far end about 333 mm out.
    const { need } = jointLoads(strung([300, 0, 400], 1e-9, 10), bare)[0]!;
    expect(need!.slides).toEqual([expect.objectContaining({ valueMm: -50, atEnd: false })]);
    expect(need!.totalNm).toBeCloseTo(10 * 0.1 * 0.35 / Math.hypot(0.05, 0.1), 4);
    expect(positionText(need!.slides, context.units)).toMatch(/ at [-\u2212]50 mm \(between the ends of its travel; the worst of the places tried\)$/);
  });

  /** `count` more bearings, each on a slide of its own. */
  function withSlides(assembly: AssemblyDocument, on: string, count: number) {
    let next = assembly;
    for (let i = 0; i < count; i++) {
      next = insertItem(next, 'bearing-608zz');
      next = addMate(next, { ...slider([0, 10]), base: { instanceId: on, anchorId: '+X' }, moving: { instanceId: next.instances.at(-1)!.id, anchorId: '-X' } }).assembly;
    }
    return next;
  }

  it('does not work out a joint with more slides than it can try every combination of', () => {
    const { assembly, motorId, mateId } = arm(slider([0, 10]));
    const linkId = assembly.mates.find(mate => mate.id === mateId)!.ends[0].instanceId;
    const most = withSlides(assembly, linkId, 11), over = withSlides(most, linkId, 1);
    expect(shoulder(most).need!.slides.map(item => item.valueMm)).toEqual(Array(12).fill(10));
    expect(shoulder(over)).toMatchObject({ need: null, verdict: null, state: null, why: expect.stringContaining('Too many slides') });
    const told = { state: 'not-checked', why: expect.stringContaining('Too many slides'), fix: expect.stringContaining('to Static') };
    expect(judged(over, motorId)).toMatchObject(told);
    const named = setMotorDrive(over, motorId, { mateId: over.mates.find(mate => mate.kind === 'revolute')!.id, gearRatio: 10, efficiency: 0.9, checked: null });
    expect(judged(named, motorId)).toMatchObject(told);
  });

  it('does not judge a hand-made joint without its cable when the cable makes too many to try', () => {
    const link = addLink(newAssembly('Cabled'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] }), pointId = layoutOf(link.assembly).points[0]!.id;
    const post = addPoint(link.assembly, [0, 0, 600], { fixed: true });
    const motored = insertItem(addCable(post.assembly, [post.pointId, link.toId], 5).assembly, 'motor-nema17-17hs19-2004s1'), motorId = motored.instances.at(-1)!.id;
    const added = insertItem(mountOn(motored, motorId, pointId, true), 'bearing-6000zz'), turnedId = added.instances.at(-1)!.id;
    const hinge = addMate(added, { kind: 'revolute', axis: 'Y', limits: null, base: { instanceId: motorId, anchorId: 'center' }, moving: { instanceId: turnedId, anchorId: 'center' } });
    const asked = (current: AssemblyDocument) => motorNeed(current, current.instances.find(item => item.id === motorId)!, hinge.mateId, context);
    const few = asked(hinge.assembly);
    expect(few.ok && few.need.cables).toEqual(['Cable 1']);
    expect(asked(withSlides(hinge.assembly, turnedId, 6))).toMatchObject({ ok: false, why: expect.stringContaining('Too many slides') });
  });

  /** `assembly` with the mate the layout made for a part replaced by a slider along X, made by hand where the part is drawn. */
  function slidByHand(assembly: AssemblyDocument, baseId: string, movingId: string) {
    const made = assembly.mates.find(mate => mate.ends[1].instanceId === movingId)!;
    const at = (id: string) => assembly.instances.find(item => item.id === id)!.positionMm;
    const offsetMm = at(movingId).map((value, i) => value - at(baseId)[i]!) as unknown as MateInput['offsetMm'];
    const free = removeMate(assembly, made.id);
    const released = { ...free, instances: free.instances.map(item => item.id === movingId ? { ...item, grounded: false } : item) };
    const centred = (id: string) => ({ instanceId: id, anchorId: 'center' });
    const slid = addMate(released, { ...slider([0, 200]), base: centred(baseId), moving: centred(movingId), offsetMm });
    // Zero is where the part is drawn.
    const mate = slid.assembly.mates.find(item => item.id === slid.mateId)!, drawn = mateValues(asDrawn(slid.assembly), mate).tz;
    return setMateLimits(slid.assembly, slid.mateId, { translationMm: [drawn, drawn + 200], rotationRad: null });
  }
  const staticNm = (assembly: AssemblyDocument) => { const { need } = jointLoads(assembly, bare)[0]!; return need!.totalNm - need!.accelerationNm; };

  it('takes the mass stated for a stand-in along with its part on a slide made by hand', () => {
    const link = addLink(newAssembly('Boxed'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const box = addBox(updateStandIn(link.assembly, link.standInId, { massKg: 1e-9 }), { pointId: link.toId });
    let made = updateStandIn(box.assembly, box.standInId, { massKg: 1 });
    for (const id of [link.standInId, box.standInId]) made = turnIntoPart(made, id).assembly;
    const slid = slidByHand(made, bodyOf(made, link.standInId)!.id, bodyOf(made, box.standInId)!.id);
    expect(staticNm(made)).toBeCloseTo(STANDARD_GRAVITY * 0.3, 5);
    expect(staticNm(slid)).toBeCloseTo(STANDARD_GRAVITY * 0.5, 5);
  });

  it('takes what is drawn beyond a link along with it on a slide made by hand, a cable end included', () => {
    const first = addLink(newAssembly('Reaching'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const second = addLink(updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }), { pointId: first.toId }, { atMm: [400, 0, 300] });
    const box = addBox(updateStandIn(second.assembly, second.standInId, { massKg: 1e-9 }), { pointId: second.toId });
    const post = addPoint(updateStandIn(box.assembly, box.standInId, { massKg: 1 }), [0, 0, 600], { fixed: true });
    let made = addCable(post.assembly, [post.pointId, second.toId], 5).assembly;
    for (const id of [first.standInId, second.standInId]) made = turnIntoPart(made, id).assembly;
    const slid = slidByHand(made, bodyOf(made, first.standInId)!.id, bodyOf(made, second.standInId)!.id);
    // 1 kg drawn 400 mm out goes to 600 mm, with the cable from 300 mm above the shoulder on the same point.
    expect(staticNm(slid)).toBeCloseTo(STANDARD_GRAVITY * 0.6 - 5 * 0.3 * 0.6 / Math.hypot(0.3, 0.6), 4);
  });
});
