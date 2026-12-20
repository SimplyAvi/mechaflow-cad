import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addBox, addCable, addLink, addPoint, updatePoint, updateStandIn } from '../layout/edit';
import { AXES, layoutOf } from '../layout/geometry';
import { jointLoads } from '../layout/loads';
import { bodyOf, mountOf, mountOn } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { newAssembly, newPart, type AssemblyDocument, type Mate } from '../precision/documents';
import { graspWorld, setGraspPoint } from '../precision/grasp';
import { addMate, driveMates, poseMatrix, removeMate, setMateLimits, type MateInput } from '../precision/mates';
import { setMateCoupling, setMateMotion } from '../precision/motion';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { judgeMotor, motorNeed, type MotorContext } from './motorCheck';
import { setMotorDrive, torqueNeed } from './motorTorque';
import { insertComponent } from '../precision/placeSources';
import { componentBounds } from '../precision/useAssembly';
import { insertItem } from './part';
import { positionText } from './travel';
import { sharedView } from './view';

const context: MotorContext = {
  needs: new Map([['payload', { id: 'payload', value: 2.5, unit: 'kg' } as unknown as StatedNeed]]),
  rebuilt: () => null, library: sharedView, units: unitsFor('metric'), safetyFactor: 2,
};

/** A design briefed as a hand, which is not worked out for a person lifting, so that only its own loads count. */
const ownLoads = (name: string): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });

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
    const first = addLink(ownLoads('Strung'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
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
    const at = (id: string) => componentBounds(assembly, id, () => null).getCenter(new Vector3());
    const offsetMm = at(movingId).sub(at(baseId)).toArray();
    const free = removeMate(assembly, made.id);
    const released = { ...free, instances: free.instances.map(item => item.id === movingId ? { ...item, grounded: false } : item) };
    const centred = (id: string) => ({ instanceId: id, anchorId: 'center' });
    return addMate(released, { ...slider([0, 200]), base: centred(baseId), moving: centred(movingId), offsetMm }).assembly;
  }
  const staticNm = (assembly: AssemblyDocument) => { const { need } = jointLoads(assembly, bare)[0]!; return need!.totalNm - need!.accelerationNm; };

  it('takes the mass stated for a stand-in along with its part on a slide made by hand', () => {
    const link = addLink(ownLoads('Boxed'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const box = addBox(updateStandIn(link.assembly, link.standInId, { massKg: 1e-9 }), { pointId: link.toId });
    let made = updateStandIn(box.assembly, box.standInId, { massKg: 1 });
    for (const id of [link.standInId, box.standInId]) made = turnIntoPart(made, id).assembly;
    const slid = slidByHand(made, bodyOf(made, link.standInId)!.id, bodyOf(made, box.standInId)!.id);
    expect(staticNm(made)).toBeCloseTo(STANDARD_GRAVITY * 0.3, 5);
    expect(staticNm(slid)).toBeCloseTo(STANDARD_GRAVITY * 0.5, 5);
  });

  it('takes what is drawn beyond a link along with it on a slide made by hand, a cable end included', () => {
    const first = addLink(ownLoads('Reaching'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const second = addLink(updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }), { pointId: first.toId }, { atMm: [400, 0, 300] });
    const box = addBox(updateStandIn(second.assembly, second.standInId, { massKg: 1e-9 }), { pointId: second.toId });
    const post = addPoint(updateStandIn(box.assembly, box.standInId, { massKg: 1 }), [0, 0, 600], { fixed: true });
    let made = addCable(post.assembly, [post.pointId, second.toId], 5).assembly;
    for (const id of [first.standInId, second.standInId]) made = turnIntoPart(made, id).assembly;
    const slid = slidByHand(made, bodyOf(made, first.standInId)!.id, bodyOf(made, second.standInId)!.id);
    // 1 kg drawn 400 mm out goes to 600 mm, with the cable from 300 mm above the shoulder on the same point.
    expect(staticNm(slid)).toBeCloseTo(STANDARD_GRAVITY * 0.6 - 5 * 0.3 * 0.6 / Math.hypot(0.3, 0.6), 4);
  });

  const slid = (assembly: AssemblyDocument, values: Partial<Record<'tx' | 'ty' | 'tz', number>>, name = 'Slider 1') =>
    driveMates(assembly, { [assembly.mates.find(mate => mate.name === name)!.id]: values });
  const weightNm = (assembly: AssemblyDocument) => jointLoads(assembly, bare)[0]!.need!.weightNm;

  /** A weightless 300 mm link on a shoulder and a 100 mm link of 1 kg drawn beyond it, with a bearing that slides on the first
   * between them: the second is fastened to the bearing. */
  function carriage(slide: Slide) {
    const first = addLink(ownLoads('Carriage'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const second = addLink(updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }), { pointId: first.toId }, { atMm: [400, 0, 300] });
    const post = addPoint(updateStandIn(second.assembly, second.standInId, { massKg: 1 }), [0, 0, 600], { fixed: true });
    let made = post.assembly;
    for (const id of [first.standInId, second.standInId]) made = turnIntoPart(made, id).assembly;
    const firstId = bodyOf(made, first.standInId)!.id, secondId = bodyOf(made, second.standInId)!.id;
    const free = insertItem(removeMate(made, made.mates.find(mate => mate.ends[1].instanceId === secondId)!.id), 'bearing-608zz'), bearingId = free.instances.at(-1)!.id;
    const loose = { ...free, instances: free.instances.map(item => item.id === secondId ? { ...item, grounded: false } : item) };
    const centred = (instanceId: string) => ({ instanceId, anchorId: 'center' });
    // The bearing is made in the middle of the first link, 150 mm out, and the second link's middle 250 mm past it.
    const slidden = addMate(loose, { ...slide, base: centred(firstId), moving: centred(bearingId) });
    const { assembly } = addMate(slidden.assembly, { kind: 'fastened', axis: 'X', limits: null, base: centred(bearingId), moving: centred(secondId), offsetMm: [250, 0, 0] });
    return { assembly, postId: post.pointId, tipId: second.toId, mateId: slidden.mateId };
  }

  it('reads the same with a part between two drawn links, wherever the slide under it is dragged', () => {
    const { assembly, postId, tipId } = carriage(slider([0, 200]));
    // The 1 kg is made 400 mm out and goes to 600 mm; the bearing, about 12 g, from 150 to 350 mm.
    expect(weightNm(assembly)).toBeGreaterThan(STANDARD_GRAVITY * 0.6);
    expect(weightNm(assembly)).toBeLessThan(STANDARD_GRAVITY * (0.6 + 0.02 * 0.35));
    const cabled = addCable(assembly, [postId, tipId], 5).assembly;
    for (const tz of [50, 150, 200]) {
      expect(weightNm(slid(assembly, { tz }))).toBeCloseTo(weightNm(assembly), 6);
      expect(jointLoads(slid(cabled, { tz }), context)[0]!.need!.totalNm).toBeCloseTo(jointLoads(cabled, context)[0]!.need!.totalNm, 6);
    }
    // The payload hangs from the far corner of what is carried, 50 mm past the middle of the second link.
    expect(jointLoads(slid(assembly, { tz: 150 }), context)[0]!.need!.leverM).toBeCloseTo(Math.hypot(0.65, 0.005), 2);
  });

  it('does the same on a planar mate', () => {
    const { assembly } = carriage({ kind: 'planar', axis: 'Z', limits: { translationMm: [-40, 60], rotationRad: null } });
    expect(weightNm(assembly)).toBeGreaterThan(STANDARD_GRAVITY * 0.46);
    for (const values of [{ tx: -40, ty: 30 }, { tx: 60, ty: -40 }]) expect(weightNm(slid(assembly, values, 'Planar 1'))).toBeCloseTo(weightNm(assembly), 6);
  });

  it('takes what a static slide carries where it is held, its drawn points and cable end too', () => {
    const { assembly, postId, tipId, mateId } = carriage(slider([0, 200]));
    const held = setMateMotion(slid(addCable(assembly, [postId, tipId], 5).assembly, { tz: 120 }), mateId, 'static');
    const { need } = jointLoads(held, bare)[0]!;
    expect(need!.slides).toEqual([]);
    const bearingNm = need!.weightNm - STANDARD_GRAVITY * 0.52;
    expect(bearingNm).toBeGreaterThan(0);
    expect(bearingNm).toBeLessThan(STANDARD_GRAVITY * 0.02 * 0.27);
    // The second link's far end is 50 mm past its middle, 570 mm out.
    expect(need!.totalNm - need!.accelerationNm).toBeCloseTo(need!.weightNm - 5 * 0.3 * 0.57 / Math.hypot(0.3, 0.57), 4);
  });

  /** A weightless 300 mm link, a joint that slides along X at its end, and beyond that a 100 mm link of 1 kg and a bearing on the joint. */
  function shared() {
    const first = addLink(newAssembly('Shared'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const second = addLink(updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }), { pointId: first.toId }, { atMm: [400, 0, 300] });
    let assembly = updatePoint(updateStandIn(second.assembly, second.standInId, { massKg: 1 }), first.toId, { joint: { kind: 'slides', axis: AXES.X } });
    for (const id of [first.standInId, second.standInId]) assembly = turnIntoPart(assembly, id).assembly;
    const added = insertItem(assembly, 'bearing-608zz'), bearingId = added.instances.at(-1)!.id;
    assembly = mountOn(added, bearingId, first.toId, true);
    const mateOf = (id: string) => assembly.mates.find(mate => mate.ends[1].instanceId === id)!;
    return { assembly, link: mateOf(bodyOf(assembly, second.standInId)!.id), bearing: mateOf(bearingId) };
  }

  it('moves each part of a sliding joint by its own slide, once', () => {
    const { assembly, link, bearing } = shared();
    const limited = (current: AssemblyDocument, mate: Mate) => setMateLimits(current, mate.id, { translationMm: [0, 100], rotationRad: null });
    const both = limited(limited(assembly, link), bearing), onlyBearing = limited(assembly, bearing);
    const near = (current: AssemblyDocument, middleM: number, leverM: number) => {
      const { need } = jointLoads(current, context)[0]!;
      // The bearing is about 12 g, at most 400 mm out.
      expect(need!.weightNm).toBeGreaterThan(STANDARD_GRAVITY * middleM);
      expect(need!.weightNm).toBeLessThan(STANDARD_GRAVITY * (middleM + 0.02 * 0.4));
      expect(need!.leverM).toBeCloseTo(leverM, 2);
    };
    for (const drive of [{}, { [link.id]: { tz: 100 } }, { [link.id]: { tz: 30 }, [bearing.id]: { tz: 80 } }]) {
      near(driveMates(both, drive), 0.45, 0.5);
      // With no travel stated for the link's own mate it stays where it is drawn, dragged or not. The rim of the bearing,
      // 22 mm across and 400 mm out, then reaches farthest.
      near(driveMates(onlyBearing, drive), 0.35, 0.411);
    }
  });

  interface Ridden { assembly: AssemblyDocument; slide: string; weightAt: (v: number) => number }

  /** A 1 kg, 300 mm link on a shoulder with its motor there, the motor on a slide on an anchored plate 100 mm aside. */
  function onRail(): Ridden {
    const link = addLink(ownLoads('Rail'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] }), shoulderId = layoutOf(link.assembly).points[0]!.id;
    const made = turnIntoPart(updateStandIn(link.assembly, link.standInId, { massKg: 1 }), link.standInId);
    const motored = insertItem(made.assembly, 'motor-nema17-17hs19-2004s1'), motorId = motored.instances.at(-1)!.id;
    const railed = insertItem(mountOn(motored, motorId, shoulderId, true), 'bearing-6000zz'), plateId = railed.instances.at(-1)!.id;
    const anchored = { ...railed, instances: railed.instances.map(item => item.id === plateId ? { ...item, grounded: true } : item.id === motorId ? { ...item, grounded: false } : item) };
    const { assembly, mateId } = addMate(anchored, { ...slider(null), base: { instanceId: plateId, anchorId: 'center' }, moving: { instanceId: motorId, anchorId: 'center' }, offsetMm: [100, 0, 0] });
    return { assembly, slide: mateId, weightAt: () => 0.15 };
  }
  /** The carriage, with the 1 kg made 400 mm out. */
  function onCarriage(): Ridden {
    const { assembly, mateId } = carriage(slider(null));
    return { assembly, slide: mateId, weightAt: v => 0.4 + v / 1000 };
  }
  /** A link, a sliding joint, a link with a part, a link with none, and at its end a box of 1 kg whose part is mated to nothing. */
  function onBareLink(): Ridden {
    let assembly = newAssembly('Bare'), at: Parameters<typeof addLink>[1] = { atMm: [0, 0, 300] };
    const links: string[] = [], ends: string[] = [];
    for (const x of [300, 400, 500]) {
      const next = addLink(assembly, at, { atMm: [x, 0, 300] });
      assembly = updateStandIn(next.assembly, next.standInId, { massKg: 1e-9 });
      links.push(next.standInId); ends.push(next.toId); at = { pointId: next.toId };
    }
    assembly = updatePoint(assembly, ends[0]!, { joint: { kind: 'slides', axis: AXES.X } });
    const box = addBox(assembly, { pointId: ends[2]! });
    assembly = updateStandIn(box.assembly, box.standInId, { massKg: 1 });
    for (const id of [links[0]!, links[1]!, box.standInId]) assembly = turnIntoPart(assembly, id).assembly;
    const boxId = bodyOf(assembly, box.standInId)!.id;
    expect(assembly.mates.some(mate => mate.ends.some(end => end.instanceId === boxId))).toBe(false);
    const bolted = insertItem(assembly, 'bearing-608zz'), bearingId = bolted.instances.at(-1)!.id;
    const fixed = addMate(bolted, { kind: 'fastened', axis: 'X', limits: null, base: { instanceId: boxId, anchorId: 'center' }, moving: { instanceId: bearingId, anchorId: 'center' } }).assembly;
    const gripped = setGraspPoint(fixed, { instanceId: boxId, atMm: [0, 0, 0], basis: 'entered' });
    return { assembly: gripped, slide: gripped.mates.find(mate => mate.kind === 'slider')!.id, weightAt: v => 0.5 + v / 1000 };
  }

  describe.each<[string, () => Ridden]>([
    ['an arm on a rail', onRail], ['an unmounted part on a carriage', onCarriage], ['a part mated to nothing beyond a link with none', onBareLink],
  ])('%s', (_name, make) => {
    it.each([0, 120, -70])('gives the same figures with its slide held at %d mm, however it got there', v => {
      const { assembly, slide, weightAt } = make();
      // A cable from 300 mm above the shoulder to the far end of the last link.
      const post = addPoint(assembly, [0, 0, 600], { fixed: true });
      const tipId = layoutOf(assembly).standIns.flatMap(item => item.shape.kind === 'link' ? [item.shape.to] : []).at(-1)!;
      const cabled = addCable(post.assembly, [post.pointId, tipId], 5).assembly;
      const drag = (current: AssemblyDocument, tz: number) => driveMates(current, { [slide]: { tz } });
      const limits = { translationMm: [v, v] as [number, number], rotationRad: null };
      const still = setMateMotion(drag(cabled, v), slide, 'static');
      const arrangements = [
        still, drag(still, 40), setMateMotion(drag(drag(cabled, 60), v), slide, 'static'),
        setMateLimits(cabled, slide, limits), setMateLimits(drag(cabled, 60), slide, limits), drag(setMateLimits(cabled, slide, limits), 40),
      ];
      const read = arrangements.map(current => jointLoads(current, context).map(({ need, cableNm }) => [need?.weightNm, need?.payloadNm, need?.totalNm, cableNm].map(value => Number((value ?? -1).toFixed(6)))));
      for (const figures of read) expect(figures).toEqual(read[0]);
      // 1 kg where the slide holds it, and at most two small bearings besides.
      const [shoulderNm] = read[0]!;
      expect(shoulderNm![0]).toBeGreaterThanOrEqual(STANDARD_GRAVITY * weightAt(v) - 1e-4);
      expect(shoulderNm![0]).toBeLessThan(STANDARD_GRAVITY * (weightAt(v) + 0.02 * 0.65));
    });
  });

  it('asks the same of an arm on a rail as of the arm alone, wherever the rail takes it', () => {
    const { assembly, slide } = onRail();
    const alone = jointLoads(removeMate(assembly, slide), context)[0]!.need!;
    expect(alone.weightNm).toBeCloseTo(STANDARD_GRAVITY * 0.15, 5);
    for (const current of [assembly, driveMates(assembly, { [slide]: { tz: 150 } }), setMateMotion(driveMates(assembly, { [slide]: { tz: 150 } }), slide, 'static')]) {
      const need = jointLoads(current, context)[0]!.need!;
      expect(need.totalNm).toBeCloseTo(alone.totalNm, 6);
      expect(need.leverM).toBeCloseTo(alone.leverM, 6);
    }
  });

  it('takes a cabled arm on a free rail where its cable helps least', () => {
    const { assembly, slide } = onRail();
    // The mate carried the motor, and the arm with it, to the plate: the post stands 300 mm above the shoulder there.
    const motor = assembly.instances.find(item => mountOf(item)?.pointId)!, drawn = mountOf(motor)!.drawn.positionMm;
    const [x, y, z] = motor.positionMm.map((value, i) => value - drawn[i]!) as [number, number, number];
    const post = addPoint(setMateLimits(assembly, slide, { translationMm: [-100, 100], rotationRad: null }), [x, y, z + 600], { fixed: true });
    const cabled = addCable(post.assembly, [post.pointId, layoutOf(post.assembly).points[1]!.id], 5).assembly;
    // From (0, 600) to the tip at (300 + s, 300), 300 mm from the shoulder: 90,000 over the cable's length is its lever.
    const restNm = STANDARD_GRAVITY * 0.15 - 5 * 0.09 / Math.hypot(0.4, 0.3);
    for (const tz of [0, -100, 100]) {
      const current = driveMates(cabled, { [slide]: { tz } });
      expect(staticNm(current)).toBeCloseTo(restNm, 4);
      expect(jointLoads(current, bare)[0]!.need!.slides).toEqual([expect.objectContaining({ valueMm: 100, atEnd: true })]);
    }
    // With no cable the rail changes nothing the shoulder holds.
    expect(jointLoads(post.assembly, bare)[0]!.need!.slides).toEqual([]);
  });

  it('tries a slide that moves only the fixed end of a cable', () => {
    const link = addLink(ownLoads('Anchor'), { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
    const post = addPoint(updateStandIn(link.assembly, link.standInId, { massKg: 1 }), [0, 0, 600], { fixed: true });
    const added = insertItem(addCable(post.assembly, [post.pointId, link.toId], 5).assembly, 'bearing-608zz'), holderId = added.instances.at(-1)!.id;
    const plated = insertItem(mountOn(added, holderId, post.pointId, true), 'bearing-6000zz'), plateId = plated.instances.at(-1)!.id;
    const anchored = { ...plated, instances: plated.instances.map(item => ({ ...item, grounded: item.id === plateId })) };
    const middle = (id: string) => componentBounds(anchored, id, () => null).getCenter(new Vector3());
    const offsetMm = middle(holderId).sub(middle(plateId)).toArray();
    const { assembly, mateId } = addMate(anchored, { ...slider([-100, 100]), base: { instanceId: plateId, anchorId: 'center' }, moving: { instanceId: holderId, anchorId: 'center' }, offsetMm });
    for (const tz of [0, -100, 100]) {
      const current = driveMates(assembly, { [mateId]: { tz } });
      expect(staticNm(current)).toBeCloseTo(STANDARD_GRAVITY * 0.15 - 5 * 0.09 / Math.hypot(0.4, 0.3), 4);
      expect(jointLoads(current, bare)[0]!.need!.slides).toEqual([expect.objectContaining({ valueMm: -100 })]);
    }
  });

  describe('a motor that turns a planar mate', () => {
    const planar = (axis: 'Y' | 'Z', translationMm: [number, number]): Slide => ({ kind: 'planar', axis, limits: { translationMm, rotationRad: null } });
    const places = [{ tx: 0, ty: 0 }, { tx: 100, ty: 0 }, { tx: -200, ty: 150 }];

    it.each(['parts mated to each other', 'a joint of a layout'])('tries that mate’s own slide, on %s', on => {
      let assembly = newAssembly('Turned');
      let pointId = '';
      if (on === 'a joint of a layout') {
        const link = addLink(assembly, { atMm: [0, 0, 300] }, { atMm: [50, 0, 300] });
        assembly = updateStandIn(link.assembly, link.standInId, { massKg: 1e-9 });
        pointId = layoutOf(assembly).points[0]!.id;
      }
      assembly = insertItem(assembly, 'motor-nema17-17hs19-2004s1');
      const motorId = assembly.instances.at(-1)!.id;
      assembly = pointId ? mountOn(assembly, motorId, pointId, true) : { ...assembly, instances: assembly.instances.map(item => ({ ...item, grounded: true })) };
      assembly = insertItem(assembly, 'bearing-608zz');
      const bearingId = assembly.instances.at(-1)!.id;
      const middle = componentBounds(assembly, bearingId, () => null).getCenter(new Vector3()).sub(new Vector3(...assembly.instances.at(-1)!.positionMm)).toArray();
      const mated = addMate(assembly, { ...planar(pointId ? 'Y' : 'Z', [-200, 200]), base: { instanceId: motorId, anchorId: 'center' }, moving: { instanceId: bearingId, anchorId: 'center' } });
      const driven = setMotorDrive(setGraspPoint(mated.assembly, { instanceId: bearingId, atMm: middle, basis: 'entered' }), motorId, { mateId: mated.mateId, gearRatio: 1, efficiency: 0.9, checked: null });
      // Both ways at once: 200 mm by 200 mm off the axis. Read where it is made, the payload would ask nothing.
      const payloadNm = 2.5 * STANDARD_GRAVITY * Math.hypot(0.2, 0.2);
      for (const place of places) {
        const judgement = judged(driveMates(driven, { [mated.mateId]: place }), motorId);
        expect(judgement.need!.payloadNm).toBeCloseTo(payloadNm, 4);
        expect(judgement.need!.slides.map(item => [item.axis, Math.abs(item.valueMm)])).toEqual([['X', 200], ['Y', 200]]);
        expect(judgement.verdict!.passes).toBe(false);
      }
    });

    /** An anchored motor, and a 1 kg, 300 mm link drawn from a joint `awayMm` along X from the motor's middle, put on it by hand. */
    function onAnchored(awayMm: number, rail: { heldMm: number; how: 'static' | 'limited' } | null, mate: Slide = planar('Y', [-100, 50]), bracket = false) {
      let assembly = insertItem(newAssembly('Anchored'), 'motor-nema17-17hs19-2004s1');
      const motorId = assembly.instances[0]!.id;
      const anchor = (current: AssemblyDocument, id: string, grounded: boolean) => ({ ...current, instances: current.instances.map(item => item.id === id ? { ...item, grounded } : item) });
      assembly = anchor(assembly, motorId, !rail);
      const [x, y, z] = componentBounds(assembly, motorId, () => null).getCenter(new Vector3()).toArray();
      if (rail) {
        const plated = insertItem(assembly, 'bearing-6000zz'), plateId = plated.instances.at(-1)!.id;
        const railed = addMate(anchor(plated, plateId, true), { ...slider(null), base: { instanceId: plateId, anchorId: 'center' }, moving: { instanceId: motorId, anchorId: 'center' } });
        assembly = rail.how === 'limited' ? setMateLimits(railed.assembly, railed.mateId, { translationMm: [rail.heldMm, rail.heldMm], rotationRad: null })
          : setMateMotion(driveMates(railed.assembly, { [railed.mateId]: { tz: rail.heldMm } }), railed.mateId, 'static');
      }
      const link = addLink(assembly, { atMm: [x! + awayMm, y!, z!] }, { atMm: [x! + awayMm + 300, y!, z!] });
      const made = turnIntoPart(updateStandIn(link.assembly, link.standInId, { massKg: 1 }), link.standInId);
      let current = anchor(made.assembly, made.instanceId, false), movingId = made.instanceId;
      if (bracket) {
        const added = insertItem(current, 'bearing-608zz');
        movingId = added.instances.at(-1)!.id;
        current = addMate(added, { kind: 'fastened', axis: 'Y', limits: null, base: { instanceId: movingId, anchorId: 'center' }, moving: { instanceId: made.instanceId, anchorId: '-X' } }).assembly;
      }
      const mated = addMate(current, { ...mate, base: { instanceId: motorId, anchorId: 'center' }, moving: { instanceId: movingId, anchorId: bracket ? 'center' : '-X' } });
      return { assembly: setMotorDrive(mated.assembly, motorId, { mateId: mated.mateId, gearRatio: 1, efficiency: 0.9, checked: null }), motorId, mateId: mated.mateId };
    }

    it.each<[string, number, Parameters<typeof onAnchored>[1], boolean]>([
      ['at the motor', 0, null, false], ['0.5 mm off it', 0.5, null, false], ['20 mm off it', 20, null, false], ['100 mm off it', -100, null, false],
      ['at a motor held static on a rail', 0, { heldMm: 120, how: 'static' }, false], ['at a motor limited to one place on a rail', 0, { heldMm: 120, how: 'limited' }, false],
      ['where that motor stands', 120, { heldMm: 120, how: 'limited' }, false], ['off a motor it is held to by a bracket', 20, null, true],
    ])('tries its slide with the joint drawn %s', (_name, awayMm, rail, bracket) => {
      const { assembly, motorId, mateId } = onAnchored(awayMm, rail, undefined, bracket);
      // The middle is made 150 mm out and goes 50 mm farther, and 100 mm down.
      const weight = STANDARD_GRAVITY * Math.hypot(0.2, 0.1);
      for (const place of [{}, { tx: -60, ty: -100 }, { tx: 50, ty: 20 }]) {
        const current = driveMates(assembly, { [mateId]: place }), need = shoulder(current).need!;
        // A bracket weighs about 12 g.
        expect(Math.abs(need.weightNm - weight)).toBeLessThan(bracket ? 0.03 : 1e-3);
        expect(need.slides).toHaveLength(2);
        expect(judged(current, motorId).need!.totalNm).toBeCloseTo(need.totalNm, 6);
      }
    });

    it('turns about the motor where the slide cannot come back to it', () => {
      for (const awayMm of [0, 60]) {
        const { assembly, motorId } = onAnchored(awayMm, null, planar('Y', [80, 100]));
        const { weightNm } = shoulder(assembly).need!;
        // The middle is made 150 mm out, and goes 100 mm farther and 100 mm across.
        expect(weightNm).toBeCloseTo(STANDARD_GRAVITY * Math.hypot(0.25, 0.1), 4);
        expect(judged(assembly, motorId).need!.weightNm).toBeCloseTo(weightNm, 6);
      }
    });

    it('reads a hinge the same wherever its joint is drawn', () => {
      for (const awayMm of [0, 100]) {
        const { assembly, motorId } = onAnchored(awayMm, null, { kind: 'revolute', axis: 'Y', limits: null });
        expect(shoulder(assembly).need!.weightNm).toBeCloseTo(STANDARD_GRAVITY * 0.15, 4);
        expect(judged(assembly, motorId).need!.weightNm).toBeCloseTo(STANDARD_GRAVITY * 0.15, 4);
      }
    });

    it('leaves the joint on what the mate is made on, where no motor is mounted there', () => {
      const based = insertItem(newAssembly('Table'), 'bearing-6000zz'), baseId = based.instances[0]!.id;
      const anchored = { ...based, instances: based.instances.map(item => ({ ...item, grounded: true })) };
      const [x, y, z] = componentBounds(anchored, baseId, () => null).getCenter(new Vector3()).toArray();
      const link = addLink(anchored, { atMm: [x, y, z] }, { atMm: [x + 300, y, z] });
      const made = turnIntoPart(updateStandIn(link.assembly, link.standInId, { massKg: 1 }), link.standInId);
      const free = { ...made.assembly, instances: made.assembly.instances.map(item => item.id === made.instanceId ? { ...item, grounded: false } : item) };
      const mated = addMate(free, { ...planar('Y', [-100, 50]), base: { instanceId: baseId, anchorId: 'center' }, moving: { instanceId: made.instanceId, anchorId: '-X' } });
      // The middle is made 150 mm out and goes 50 mm farther, and 100 mm down.
      for (const place of [{}, { ty: 50 }, { tx: -60, ty: -100 }]) {
        expect(weightNm(driveMates(mated.assembly, { [mated.mateId]: place }))).toBeCloseTo(STANDARD_GRAVITY * Math.hypot(0.2, 0.1), 4);
      }
      const still = setMateMotion(driveMates(mated.assembly, { [mated.mateId]: { tx: 0, ty: 50 } }), mated.mateId, 'static');
      expect(weightNm(still)).toBeCloseTo(STANDARD_GRAVITY * 0.2, 4);
    });
  });

  describe('a hinge made by hand with slides beside it', () => {
    type Held = 'static' | 'limited' | 'free';
    /** A motor on an anchored base at X 300 turns a 300 mm link of 1 kg, or a bearing, about Y. With `slides`, the motor
     * slides along X on its base, the load on a bracket the motor turns, or both. 2.5 kg hangs from the middle of the load. */
    function hinged(base: 'link' | 'plate', load: 'link' | 'bearing', slides: { base: boolean; moving: boolean }, held: Held, v: number) {
      let assembly = newAssembly('Hinged'), motorId = '', loadId = '';
      const last = () => assembly.instances.at(-1)!.id;
      const ground = (id: string, grounded: boolean) => { assembly = { ...assembly, instances: assembly.instances.map(item => item.id === id ? { ...item, grounded } : item) }; };
      const links: string[] = [];
      let from: Parameters<typeof addLink>[1] = { atMm: [300, 0, 300] }, baseId = '';
      if (base === 'link') {
        const first = addLink(assembly, { atMm: [0, 0, 300] }, { atMm: [300, 0, 300] });
        assembly = updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 }); links.push(first.standInId); from = { pointId: first.toId };
      }
      if (load === 'link') {
        const next = addLink(assembly, from, { atMm: [600, 0, 300] });
        assembly = updateStandIn(next.assembly, next.standInId, { massKg: 1 }); links.push(next.standInId);
      }
      const made = links.map(id => { const part = turnIntoPart(assembly, id); assembly = part.assembly; return part.instanceId; });
      for (const mate of assembly.mates) assembly = removeMate(assembly, mate.id);
      if (base === 'link') baseId = made[0]!;
      else { assembly = insertItem(assembly, 'bearing-6000zz'); baseId = last(); }
      if (load === 'link') loadId = made.at(-1)!;
      else { assembly = insertItem(assembly, 'bearing-608zz'); loadId = last(); }
      for (const { id } of assembly.instances) ground(id, id === baseId);
      assembly = insertItem(assembly, 'motor-nema17-17hs19-2004s1'); motorId = last(); ground(motorId, false);
      assembly = insertItem(assembly, 'bearing-608zz'); const bracketId = last(); ground(bracketId, false);
      const slid: string[] = [];
      const join = (on: string, onAt: string, id: string, at: string, slide: boolean) => {
        const mated = addMate(assembly, { ...slide ? slider(held === 'limited' ? [v, v] : [-100, 100]) : { kind: 'fastened', axis: 'X', limits: null } as Slide, base: { instanceId: on, anchorId: onAt }, moving: { instanceId: id, anchorId: at } });
        assembly = mated.assembly;
        if (slide) slid.push(mated.mateId);
      };
      join(baseId, base === 'link' ? '+X' : 'center', motorId, 'center', slides.base);
      const hinge = addMate(assembly, { kind: 'revolute', axis: 'Y', limits: null, base: { instanceId: motorId, anchorId: 'center' }, moving: { instanceId: bracketId, anchorId: 'center' } });
      assembly = hinge.assembly;
      join(bracketId, 'center', loadId, load === 'link' ? '-X' : 'center', slides.moving);
      for (const id of slid) {
        assembly = driveMates(assembly, { [id]: { tz: v } });
        if (held === 'static') assembly = setMateMotion(assembly, id, 'static');
      }
      const { positionMm, rotationRad } = assembly.instances.find(({ id }) => id === loadId)!;
      const middle = componentBounds(assembly, loadId, () => null).getCenter(new Vector3()).applyMatrix4(poseMatrix({ positionMm, rotationRad }).invert()).toArray();
      assembly = setGraspPoint(assembly, { instanceId: loadId, atMm: middle, basis: 'entered' });
      return { assembly: setMotorDrive(assembly, motorId, { mateId: hinge.mateId, gearRatio: 1, efficiency: 0.9, checked: null }), motorId };
    }

    describe.each<['link' | 'plate', 'link' | 'bearing']>([['link', 'link'], ['plate', 'link'], ['link', 'bearing'], ['plate', 'bearing']])('on a %s, turning a %s', (base, load) => {
      it.each([
        ['under the hinge', { base: true, moving: false }], ['beyond the hinge', { base: false, moving: true }], ['on both sides', { base: true, moving: true }], ['on neither', { base: false, moving: false }],
      ])('has the lever of its own place with a slide %s', (_name, slides) => {
        const out = load === 'link' ? 0.15 : 0;
        for (const held of ['static', 'limited', 'free'] as const) for (const v of [50, 0, -50]) {
          const { assembly, motorId } = hinged(base, load, slides, held, v);
          // Only a slide beyond the hinge changes its lever: where it is held, or 100 mm out where it is free.
          const lever = out + (!slides.moving ? 0 : held === 'free' ? 0.1 : v / 1000);
          const label = `${held} at ${v}`, need = judged(assembly, motorId).need!;
          expect(need.payloadNm, label).toBeCloseTo(2.5 * STANDARD_GRAVITY * Math.abs(lever), 4);
          // The load's 1 kg is stated for its stand-in; the bracket and a bearing are about 12 g each.
          if (load === 'link') expect(Math.abs(need.weightNm - STANDARD_GRAVITY * lever), label).toBeLessThan(0.03);
          const atJoint = jointLoads(assembly, context).find(item => item.need && Math.abs(item.need.payloadNm - need.payloadNm) < 1e-6);
          if (load === 'link') expect(atJoint, label).toBeDefined();
        }
      });
    });
  });

  it('keeps a load rigid with the bracket it is fastened to, whatever angle the hinge is held at', () => {
    const bar = newPart('Bracket');
    bar.features = [{ id: 'bar', kind: 'imported-primitive', name: 'Bar', primitive: { kind: 'box', size: [100, 20, 10] }, metadata: {} }];
    bar.body = { id: 'bar-body', featureId: 'bar', color: '#356caa' };
    let assembly = insertItem(ownLoads('Bracket'), 'motor-nema17-17hs19-2004s1');
    const motorId = assembly.instances[0]!.id;
    const [x, y, z] = componentBounds(assembly, motorId, () => null).getCenter(new Vector3()).toArray();
    const link = addLink(assembly, { atMm: [x, y, z] }, { atMm: [x + 400, y, z] });
    const made = turnIntoPart(updateStandIn(link.assembly, link.standInId, { massKg: 1 }), link.standInId);
    const added = insertComponent(made.assembly, bar);
    assembly = { ...added.assembly, instances: added.assembly.instances.map(item => ({ ...item, grounded: item.id === motorId })) };
    const hinge = addMate(assembly, { kind: 'revolute', axis: 'Y', limits: null, base: { instanceId: motorId, anchorId: 'center' }, moving: { instanceId: added.instanceId, anchorId: '-X' } });
    // The bracket reaches 100 mm out from the hinge, and the middle of the link is fastened 100 mm past that.
    const free = addMate(hinge.assembly, { kind: 'fastened', axis: 'X', limits: null, base: { instanceId: added.instanceId, anchorId: '+X' }, moving: { instanceId: made.instanceId, anchorId: 'center' }, offsetMm: [100, 0, 0] }).assembly;
    const turned = driveMates(free, { [hinge.mateId]: { rz: Math.PI / 2 } });
    const limits = { translationMm: null, rotationRad: [Math.PI / 2, 2 * Math.PI / 3] as [number, number] };
    for (const current of [free, turned, setMateLimits(free, hinge.mateId, limits), setMateMotion(turned, hinge.mateId, 'static')]) {
      const need = jointLoads(current, context)[0]!.need!;
      expect(need.weightNm).toBeCloseTo(STANDARD_GRAVITY * 0.2, 4);
      // The far end of the link, 400 mm out, with half its width and thickness.
      expect(need.leverM).toBeGreaterThanOrEqual(0.4);
      expect(need.leverM).toBeLessThan(0.41);
    }
  });
});
