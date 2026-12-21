import { Euler, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { choosePart, nodeInstanceId, recordPlacement } from '../library/breakdown';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { markWorn } from '../measure/share';
import { parseDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, resolvePart, type AssemblyDocument, type PartDocument, type SketchFeature } from '../precision/documents';
import { addMate, driveMates, jointFrame, mateTree, mateValues, removeInstance, removeMate, setGrounded, setMateLimits } from '../precision/mates';
import { partExtent } from '../precision/partSolid';
import { acceptProposal, proposalsOf, reopenProposal } from '../precision/proposals';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { node, tree } from '../test/armFixtures';
import { addBox, addCable, addLink, addPoint, movePoint, removePoint, removeStandIn, reorderStandIn, setLinkLength, undrawnGroups, updateCable, updatePoint, updateStandIn } from './edit';
import { layoutOf, linkLengthMm, pointOf, standInOf, isLink } from './geometry';
import { jointLoads, setGearRatio, type LoadContext } from './loads';
import { bodyOf, mountOf, mountOn } from './mounts';
import { followParts, linkRecordOf, turnIntoPart } from './parts';
import { DEFAULT_LINK_MATERIAL_ID, materialById } from './hollow';
import { editDocument } from '../precision/documentFile';

const context = (stated: Record<string, [number, string]> = {}): LoadContext => ({
  needs: new Map(Object.entries(stated).map(([id, [value, unit]]) => [id, { id, value, unit } as unknown as StatedNeed])),
  rebuilt: () => null, library: sharedView, safetyFactor: 1,
});

/** A design briefed as a hand, which is not worked out for a person lifting, so that only its own loads count. */
const ownLoads = (name: string): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });
/** A straight arm along X at 100 mm up: a shoulder at the origin, an elbow and a tip. */
function arm(upper = 200, fore = 150) {
  const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [upper, 0, 100] });
  const second = addLink(first.assembly, { pointId: first.toId }, { atMm: [upper + fore, 0, 100] });
  const layout = layoutOf(second.assembly);
  return { assembly: second.assembly, upper: first.standInId, fore: second.standInId, shoulder: layout.points[0]!.id, elbow: first.toId, tip: second.toId };
}
const barKg = (lengthMm: number) => lengthMm * 40 * 10 * 1e-9 * materialById(DEFAULT_LINK_MATERIAL_ID)!.densityKgM3;
const load = (assembly: AssemblyDocument, pointId: string, given = context()) => jointLoads(assembly, given).find(item => item.pointId === pointId)!;

describe('drawing a layout', () => {
  it('fixes the first point and puts a joint where each link of a chain starts', () => {
    const { assembly, shoulder, elbow, tip } = arm();
    const layout = layoutOf(assembly);
    expect(pointOf(layout, shoulder)).toMatchObject({ name: 'Joint 1', fixed: true, joint: { kind: 'turns', axis: [0, 1, 0] } });
    expect(pointOf(layout, elbow)).toMatchObject({ name: 'Joint 2', joint: { kind: 'turns' } });
    expect(pointOf(layout, tip)!.joint).toBeUndefined();
    expect(layout.standIns.map(item => item.name)).toEqual(['Link 1', 'Link 2']);
  });

  it('saves and reads back the layout, and refuses a link to a point that is not there', () => {
    const { assembly } = arm();
    expect(parseDocument(JSON.stringify(saveDocument(assembly))).document).toEqual(assembly);
    const broken = structuredClone(assembly);
    broken.layout!.points.pop();
    expect(() => saveDocument(broken)).toThrow('two different points');
  });

  it('takes any number of joints', () => {
    let assembly = arm().assembly, from = layoutOf(assembly).points.at(-1)!.id;
    for (let i = 0; i < 5; i++) {
      const next = addLink(assembly, { pointId: from }, { atMm: [400 + 50 * i, 0, 100] });
      assembly = next.assembly;
      from = next.toId;
    }
    expect(jointLoads(assembly, context())).toHaveLength(7);
    expect(jointLoads(assembly, context()).every(item => item.why === null)).toBe(true);
  });

  it('removes a link with the points only it used, and keeps the rest', () => {
    const { assembly, fore, tip, elbow } = arm();
    const next = removeStandIn(assembly, fore);
    expect(pointOf(layoutOf(next), tip)).toBeUndefined();
    expect(pointOf(layoutOf(next), elbow)).toBeDefined();
    expect(removeStandIn(next, layoutOf(next).standIns[0]!.id).layout).toBeUndefined();
  });

  it('removes a point with what hangs on it, and reorders the plan', () => {
    const { assembly, fore, upper, elbow } = arm();
    expect(layoutOf(reorderStandIn(assembly, fore, -1)).standIns.map(item => item.id)).toEqual([fore, upper]);
    expect(removePoint(assembly, elbow).layout).toBeUndefined();
  });

  it('keeps a cable that ran out over a deleted pulley and back only while it still has two points', () => {
    const { assembly, shoulder, elbow, tip, fore } = arm();
    const looped = addCable(assembly, [shoulder, tip, shoulder, elbow]).assembly;
    expect(layoutOf(removePoint(looped, tip)).cables[0]!.via).toEqual([shoulder, elbow]);
    expect(layoutOf(removePoint(addCable(assembly, [shoulder, tip, shoulder]).assembly, tip)).cables).toEqual([]);
    expect(layoutOf(removeStandIn(looped, fore)).cables[0]!.via).toEqual([shoulder, tip, shoulder, elbow]);
  });

  it('fixes no later point to the ground, even while nothing is fixed', () => {
    const { assembly, shoulder, tip } = arm();
    const loose = updatePoint(assembly, shoulder, { fixed: false });
    const fixed = (current: AssemblyDocument) => layoutOf(current).points.filter(point => point.fixed);
    expect(fixed(addLink(loose, { pointId: tip }, { atMm: [500, 0, 100] }).assembly)).toEqual([]);
    expect(fixed(addBox(loose, { atMm: [0, 0, 400] }).assembly)).toEqual([]);
    expect(fixed(addBox(newAssembly('Machine'), { atMm: [0, 0, 50] }).assembly)).toHaveLength(1);
  });

  it('draws toward the chain too: the joint goes where the links meet, and a length moves the free end', () => {
    const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
    const second = addLink(first.assembly, { atMm: [350, 0, 100] }, { pointId: first.toId });
    const free = layoutOf(second.assembly).points.at(-1)!.id;
    expect(pointOf(layoutOf(second.assembly), first.toId)!.joint).toBeDefined();
    expect(pointOf(layoutOf(second.assembly), free)!.joint).toBeUndefined();
    const longer = layoutOf(setLinkLength(second.assembly, second.standInId, 250));
    expect(pointOf(longer, first.toId)!.atMm).toEqual([200, 0, 100]);
    expect(pointOf(longer, free)!.atMm).toEqual([450, 0, 100]);
    const anchored = updatePoint(second.assembly, free, { fixed: true });
    expect(() => setLinkLength(updatePoint(anchored, first.toId, { fixed: true }), second.standInId, 250)).toThrow('fixed to the ground');
  });

  it('lengthens a link about its first point and carries everything past its end', () => {
    const { assembly, upper, elbow, tip, fore } = arm();
    const next = layoutOf(setLinkLength(assembly, upper, 260));
    expect(pointOf(next, elbow)!.atMm).toEqual([260, 0, 100]);
    expect(pointOf(next, tip)!.atMm).toEqual([410, 0, 100]);
    const link = standInOf(next, fore)!;
    expect(isLink(link) && linkLengthMm(next, link)).toBe(150);
  });
});

describe('what each joint has to give', () => {
  it('adds the weight past a joint with the lever level', () => {
    const { assembly, shoulder, elbow } = arm();
    const atShoulder = load(assembly, shoulder), atElbow = load(assembly, elbow);
    expect(atShoulder.need!.weightNm).toBeCloseTo(STANDARD_GRAVITY * (barKg(200) * 0.1 + barKg(150) * 0.275), 6);
    expect(atElbow.need!.weightNm).toBeCloseTo(STANDARD_GRAVITY * barKg(150) * 0.075, 6);
    expect(atShoulder.estimated).toEqual(['Link 1', 'Link 2']);
    expect(atShoulder.reachMm).toBe(350);
  });

  it('holds the stated payload at the stated reach at the base joint only', () => {
    const { assembly, shoulder, elbow } = arm();
    const given = context({ payload: [0.5, 'kg'], reach: [500, 'mm'] });
    expect(load(assembly, shoulder, given).need).toMatchObject({ lever: 'stated reach', leverM: 0.5 });
    expect(load(assembly, elbow, given).need!.leverM).toBeCloseTo(0.15, 6);
  });

  it('is the same whichever way the arm is drawn, and changes live with its shape', () => {
    const { assembly, shoulder, elbow, tip } = arm();
    const level = load(assembly, shoulder).need!.weightNm;
    // Straight up is the same arm: the worst pose is still level.
    const upright = movePoint(movePoint(assembly, elbow, [0, 0, 300]), tip, [0, 0, 450]);
    expect(load(upright, shoulder).need!.weightNm).toBeCloseTo(level, 6);
    // Folding the forearm back over the shoulder brings its weight closer.
    expect(load(movePoint(assembly, tip, [50, 0, 100]), shoulder).need!.weightNm).toBeLessThan(level);
  });

  it('takes a stated mass and a box into the weight, and says when a box has none', () => {
    const { assembly, shoulder, tip } = arm();
    const boxed = addBox(assembly, { pointId: tip });
    expect(load(boxed.assembly, shoulder).need!.missing).toEqual(['Box 1']);
    const weighed = updateStandIn(boxed.assembly, boxed.standInId, { massKg: 1 });
    expect(load(weighed, shoulder).need!.weightNm - load(assembly, shoulder).need!.weightNm).toBeCloseTo(STANDARD_GRAVITY * 0.35, 5);
  });

  it('starts a link\u2019s part in the material set for the link, and a plain one in PLA', () => {
    const { assembly, fore } = arm();
    expect(turnIntoPart(assembly, fore).part.material).toMatchObject({ materialId: 'mat-pla-generic' });
    const aluminium = updateStandIn(assembly, fore, { materialId: 'mat-aluminum-6061-t6' });
    expect(turnIntoPart(aluminium, fore).part.material).toMatchObject({ materialId: 'mat-aluminum-6061-t6' });
  });

  it.each(['link', 'box'] as const)('keeps the stated mass of a %s when it becomes a part, until the part is weighed', kind => {
    const { assembly, fore, shoulder, tip } = arm();
    const boxed = addBox(assembly, { pointId: tip });
    const [id, start, middleMm] = kind === 'box' ? [boxed.standInId, boxed.assembly, 350] : [fore, assembly, 275];
    const bare = kind === 'box' ? barKg(200) * 0.1 + barKg(150) * 0.275 : barKg(200) * 0.1;
    const expected = (kg: number) => STANDARD_GRAVITY * (bare + kg * middleMm / 1000);
    const stated = turnIntoPart(updateStandIn(start, id, { massKg: 2 }), id).assembly;
    expect(load(stated, shoulder).need!.weightNm).toBeCloseTo(expected(2), 5);
    expect(load(updateStandIn(stated, id, { massKg: 5 }), shoulder).need!.weightNm).toBeCloseTo(expected(5), 5);
    const part = resolvePart(stated, bodyOf(stated, id)!.reference);
    expect(part.measuredMassKg).toBeUndefined();

    const onScales = editDocument(part, draft => { draft.measuredMassKg = 3; });
    const measured = followParts(stated, () => onScales).assembly;
    expect(load(measured, shoulder).need!.weightNm).toBeCloseTo(expected(3), 5);
  });

  it('lets a tension cable hold some of the load', () => {
    const { assembly, shoulder, elbow } = arm();
    const post = addPoint(assembly, [0, 0, 300], { fixed: true });
    const cabled = addCable(post.assembly, [post.pointId, elbow], 1);
    const before = load(assembly, shoulder), after = load(cabled.assembly, shoulder);
    // The cable runs from 200 mm above the shoulder to the elbow, 200 mm out: at 45 degrees it lifts 1/√2 N at 0.2 m.
    expect(after.cableNm).toBeCloseTo(-0.2 / Math.SQRT2, 4);
    expect(after.need!.totalNm).toBeCloseTo(before.need!.totalNm + after.cableNm, 6);
    expect(after.cables).toEqual(['Cable 1']);
    // Neither end of it moves with the elbow, so that joint does not feel it.
    expect(load(cabled.assembly, elbow).cableNm).toBe(0);
    // Pulled harder than the arm weighs, the motor has to hold the arm down against the cable.
    const tight = load(addCable(post.assembly, [post.pointId, elbow], 5).assembly, shoulder);
    expect(tight.need!.totalNm - tight.need!.accelerationNm).toBeCloseTo(1 / Math.SQRT2 - before.need!.weightNm, 4);
  });

  it('leaves what a joint needs alone while its cable is slack, and holds it without the payload too', () => {
    // A 1 kg counterweight 200 mm behind the shoulder, and a 0.5 kg payload held 400 mm in front of it.
    const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [400, 0, 100] });
    const shoulder = layoutOf(first.assembly).points[0]!.id, hand = first.toId;
    const weighed = updateStandIn(first.assembly, first.standInId, { massKg: 1e-9 });
    const back = addLink(weighed, { pointId: shoulder }, { atMm: [-200, 0, 100] });
    const loaded = addBox(updateStandIn(back.assembly, back.standInId, { massKg: 1e-9 }), { pointId: back.toId });
    const balanced = updateStandIn(loaded.assembly, loaded.standInId, { massKg: 1, sizeMm: [10, 10, 10] });
    const post = addPoint(balanced, [0, 0, 500], { fixed: true });
    const given = context({ payload: [0.5, 'kg'] });
    const held = (current: AssemblyDocument) => { const { need, cableNm } = load(current, shoulder, given); return { nm: need!.totalNm - need!.accelerationNm, cableNm }; };
    const g = STANDARD_GRAVITY, bare = held(post.assembly);
    expect(bare.nm).toBeCloseTo(0.2 * g + 0.5 * 0.4 * g, 6);
    const strung = (tensionN: number) => held(addCable(post.assembly, [post.pointId, hand], tensionN).assembly);
    expect(strung(0)).toEqual({ nm: bare.nm, cableNm: 0 });
    // At 45 degrees, 20 N lifts the hand with 20/√2 N at 0.4 m, the way the counterweight already pulls.
    expect(strung(20).nm).toBeCloseTo(0.2 * g + 0.4 * 20 / Math.SQRT2, 4);
  });

  it('keeps a slide’s force the same with a slack cable, and counts a cable that outpulls it empty', () => {
    const { assembly, shoulder, upper, fore, elbow } = arm();
    const lift = updatePoint(updateStandIn(updateStandIn(assembly, upper, { massKg: 1 }), fore, { massKg: 1 }), shoulder, { joint: { kind: 'slides', axis: [0, 0, 1] } });
    const post = addPoint(lift, [200, 0, 500], { fixed: true });
    const force = (tensionN: number) => load(addCable(post.assembly, [post.pointId, elbow], tensionN).assembly, shoulder, context({ payload: [3, 'kg'] })).forceN!;
    expect(force(0)).toBeCloseTo(5 * STANDARD_GRAVITY, 6);
    expect(force(5 * STANDARD_GRAVITY)).toBeCloseTo(3 * STANDARD_GRAVITY, 4);
  });

  it('says why a joint held from two sides, or by nothing, is not worked out', () => {
    const { assembly, shoulder, elbow, tip } = arm();
    expect(load(updatePoint(assembly, tip, { fixed: true }), elbow).why).toContain('held from more than one side');
    expect(load(updatePoint(assembly, shoulder, { fixed: false }), elbow).why).toContain('Fix a point');
  });

  it('judges the motor mounted on a joint and offers ones that would carry it', () => {
    const { assembly, shoulder } = arm();
    const item = 'motor-nema17-17hs19-2004s1';
    const with_ = insertItem(assembly, item);
    const mounted = mountOn(with_, with_.instances.at(-1)!.id, shoulder, true);
    const light = load(mounted, shoulder);
    expect(light.item?.itemId).toBe(item);
    expect(light.verdict?.passes).toBe(true);
    const heavy = load(mounted, shoulder, context({ payload: [5, 'kg'] }));
    expect(heavy.verdict?.passes).toBe(false);
    expect(heavy.candidates.length).toBeGreaterThan(0);
  });
});

const MOTOR = 'motor-nema17-17hs19-2004s1';
/** A library item put on a joint of the layout. */
function onJoint(assembly: AssemblyDocument, itemId: string, pointId: string) {
  const added = insertItem(assembly, itemId), id = added.instances.at(-1)!.id;
  return { assembly: mountOn(added, id, pointId, true), id };
}
/** A third link past the tip, and every link a part. */
function threeParts() {
  const { assembly, upper, fore, shoulder, elbow, tip } = arm();
  const third = addLink(assembly, { pointId: tip }, { atMm: [450, 0, 100] });
  const made = [upper, fore, third.standInId].reduce((current, id) => turnIntoPart(current, id).assembly, third.assembly);
  return { assembly: made, upper, fore, last: third.standInId, shoulder, elbow, wrist: tip };
}
const jointAt = (assembly: AssemblyDocument, pointId: string) => assembly.mates.find(mate => mate.metadata.layoutJoint === pointId)!;
/** Where a joint's two connectors are in the world: the same place when its pivot is on both parts. */
const pivots = (assembly: AssemblyDocument, pointId: string) => {
  const joint = mateTree(assembly).joints.find(item => item.mate.id === jointAt(assembly, pointId).id)!;
  return [false, true].map(reversed => jointFrame(assembly, { ...joint, reversed }).origin);
};

describe('what stands on the layout', () => {
  it('keeps every pivot on its parts, and every joint where it was dragged to, through other changes', () => {
    const { assembly, shoulder, elbow, wrist, upper } = threeParts();
    const cabled = addCable(assembly, [shoulder, wrist]);
    const limited = setMateLimits(cabled.assembly, jointAt(cabled.assembly, elbow).id, { translationMm: null, rotationRad: [-1, 2] });
    const dragged = driveMates(limited, { [jointAt(limited, elbow).id]: { rz: Math.PI / 2 } });
    const renamed = updateCable(dragged, cabled.cableId, { name: 'Tendon' });
    expect(mateValues(renamed, jointAt(renamed, elbow)).rz).toBeCloseTo(Math.PI / 2, 6);
    expect(jointAt(renamed, elbow).limits).toEqual({ translationMm: null, rotationRad: [-1, 2] });
    // A quarter turn about +Y takes the 150 mm forearm from +X to straight down from the elbow.
    for (const at of pivots(renamed, wrist)) [200, 0, -50].forEach((value, i) => expect(at[i]).toBeCloseTo(value, 5));
    const longer = setLinkLength(renamed, upper, 260);
    for (const at of pivots(longer, wrist)) [260, 0, -50].forEach((value, i) => expect(at[i]).toBeCloseTo(value, 5));
    // The drawing has not moved, so neither has what its joints need.
    expect(load(dragged, shoulder).need!.weightNm).toBeCloseTo(load(assembly, shoulder).need!.weightNm, 6);
    expect(load(dragged, shoulder).need!.leverM).toBeCloseTo(load(assembly, shoulder).need!.leverM, 6);
  });

  it('mates parts of links at any angle', () => {
    const { assembly, elbow, tip, upper, fore } = arm();
    const bent = movePoint(movePoint(assembly, elbow, [130, 0, 217]), tip, [251, 0, 133]);
    const both = turnIntoPart(turnIntoPart(bent, upper).assembly, fore).assembly;
    for (const at of pivots(both, elbow)) [130, 0, 217].forEach((value, i) => expect(at[i]).toBeCloseTo(value, 5));
    expect(mateValues(both, jointAt(both, elbow)).rz).toBeCloseTo(0, 6);
  });

  it('turns a part dropped on a joint, and counts it there', () => {
    const { assembly, shoulder } = arm();
    const motor = onJoint(assembly, MOTOR, shoulder);
    const dropped = onJoint(motor.assembly, 'bearing-608zz', shoulder);
    expect(dropped.assembly.mates).toMatchObject([{ kind: 'revolute', ends: [{ instanceId: motor.id }, { instanceId: dropped.id }] }]);
    const name = dropped.assembly.instances.at(-1)!.name;
    expect(load(dropped.assembly, shoulder).need!.beyond).toContain(name);
    expect(load(dropped.assembly, shoulder).need!.beyond).not.toContain(dropped.assembly.instances[0]!.name);
    // With no link there, the part is what the joint turns.
    const tipJoint = updatePoint(assembly, layoutOf(assembly).points.at(-1)!.id, { joint: { kind: 'turns', axis: [0, 1, 0] } });
    const tip = layoutOf(tipJoint).points.at(-1)!.id;
    expect(load(tipJoint, tip).why).toContain('Nothing hangs from');
    expect(load(onJoint(tipJoint, 'bearing-608zz', tip).assembly, tip).why).toBeNull();
  });

  it('does not say a motor holds while something it carries has no mass', () => {
    const { assembly, shoulder, tip } = arm();
    const boxed = addBox(assembly, { pointId: tip });
    const floor = load(onJoint(boxed.assembly, MOTOR, shoulder).assembly, shoulder);
    expect(floor).toMatchObject({ state: 'not-checked', missing: ['Box 1'] });
    expect(floor.candidates.length).toBeGreaterThan(0);
    const weighed = updateStandIn(boxed.assembly, boxed.standInId, { massKg: 0.001 });
    expect(load(onJoint(weighed, MOTOR, shoulder).assembly, shoulder).state).toBe('pass');
  });

  it('puts a second motor in place of the first, and keeps the joint it drives', () => {
    const { assembly, upper, shoulder } = arm();
    const first = onJoint(turnIntoPart(assembly, upper).assembly, MOTOR, shoulder);
    const limited = setMateLimits(first.assembly, jointAt(first.assembly, shoulder).id, { translationMm: null, rotationRad: [-1, 1] });
    const second = onJoint(limited, MOTOR, shoulder);
    expect(second.assembly.instances.map(item => item.id)).not.toContain(first.id);
    expect(load(second.assembly, shoulder).motor!.id).toBe(second.id);
    expect(jointAt(second.assembly, shoulder)).toMatchObject({ limits: { translationMm: null, rotationRad: [-1, 1] }, ends: [{ instanceId: second.id }, {}] });
  });

  it('has one reduction, the one in the motor’s own record', () => {
    const { assembly, upper, shoulder } = arm();
    const motor = onJoint(turnIntoPart(assembly, upper).assembly, MOTOR, shoulder);
    const geared = setGearRatio(motor.assembly, motor.id, 10);
    expect(geared.instances.at(-1)!.metadata.motorDrive).toMatchObject({ gearRatio: 10, mateId: jointAt(geared, shoulder).id });
    expect(load(geared, shoulder).gearRatio).toBe(10);
    expect(load(setGearRatio(geared, motor.id, 1), shoulder).gearRatio).toBe(1);
  });

  it('anchors the part again when its motor goes, and leaves alone what the user took off or released', () => {
    const { assembly, upper, elbow, shoulder } = threeParts();
    const motor = onJoint(assembly, MOTOR, shoulder);
    expect(bodyOf(motor.assembly, upper)!.grounded).toBe(false);
    const bare = removeInstance(motor.assembly, motor.id);
    expect(bodyOf(bare, upper)!.grounded).toBe(true);
    const changed = (current: AssemblyDocument) => addPoint(current, [0, 0, 400], { fixed: true }).assembly;
    const off = changed(removeMate(bare, jointAt(bare, elbow).id));
    expect(jointAt(off, elbow)).toBeUndefined();
    expect(bodyOf(changed(setGrounded(bare, bodyOf(bare, upper)!.id, false)), upper)!.grounded).toBe(false);
  });

  it('keeps each joint’s settings while nothing is fixed to the ground, and when the base is fixed again', () => {
    const { assembly, shoulder, elbow } = threeParts();
    const motor = onJoint(assembly, MOTOR, shoulder);
    const limited = [shoulder, elbow].reduce((current, at) => setMateLimits(current, jointAt(current, at).id, { translationMm: null, rotationRad: [-1, 1] }), motor.assembly);
    const set = setGearRatio(limited, motor.id, 10);
    const settings = (current: AssemblyDocument) => [current.mates, current.instances.find(item => item.id === motor.id)!.metadata.motorDrive];
    const loose = updatePoint(set, shoulder, { fixed: false });
    expect(settings(loose)).toEqual(settings(set));
    expect(settings(updatePoint(loose, shoulder, { fixed: true }))).toEqual(settings(set));
    // A part made while nothing is fixed is still mated on the side the chain already runs from.
    const released = updatePoint(removeMate(set, jointAt(set, elbow).id), shoulder, { fixed: false });
    expect(jointAt(released, shoulder)).toEqual(jointAt(set, shoulder));
  });

  it.each([MOTOR, 'servo-mg996r'])('mounts %s at the joint with its shaft along the axis', itemId => {
    const { assembly, shoulder } = arm();
    const { positionMm, rotationRad } = onJoint(assembly, itemId, shoulder).assembly.instances[0]!;
    expect(positionMm).toEqual([0, 0, 100]);
    const shaft = new Vector3(0, 0, 1).applyEuler(new Euler(...rotationRad));
    [0, 1, 0].forEach((value, i) => expect(shaft.getComponent(i)).toBeCloseTo(value, 6));
  });

  it('holds what stands mid-chain until there is something to mate it to', () => {
    const { assembly, elbow, upper, fore, tip } = arm();
    const held = (current: AssemblyDocument, id: string) => current.instances.find(item => item.id === id)!.grounded;
    for (const itemId of [MOTOR, 'bearing-608zz']) for (const pointId of [elbow, tip]) {
      const added = onJoint(assembly, itemId, pointId);
      expect(held(added.assembly, added.id)).toBe(true);
    }
    const motor = onJoint(assembly, MOTOR, elbow);
    const based = turnIntoPart(motor.assembly, upper).assembly;
    expect(held(based, motor.id)).toBe(false);
    expect(based.mates).toMatchObject([{ kind: 'fastened', ends: [{ instanceId: bodyOf(based, upper)!.id }, { instanceId: motor.id }] }]);
    const forearm = turnIntoPart(assembly, fore).assembly;
    expect(bodyOf(forearm, fore)!.grounded).toBe(true);
    expect(bodyOf(turnIntoPart(forearm, upper).assembly, fore)!.grounded).toBe(false);
  });

  it('tells a motor geared before there were parts which mate it drives', () => {
    const { assembly, upper, shoulder } = arm();
    const motor = onJoint(assembly, MOTOR, shoulder);
    const geared = setGearRatio(motor.assembly, motor.id, 10);
    expect(geared.mates).toEqual([]);
    const made = turnIntoPart(geared, upper).assembly;
    expect(made.instances.find(item => item.id === motor.id)!.metadata.motorDrive).toMatchObject({ gearRatio: 10, mateId: jointAt(made, shoulder).id });
  });

  it('gives a geared motor the new mate when the part it turns is made again', () => {
    const { assembly, upper, shoulder } = arm();
    const motor = onJoint(turnIntoPart(assembly, upper).assembly, MOTOR, shoulder);
    const geared = setGearRatio(motor.assembly, motor.id, 10), was = jointAt(geared, shoulder).id;
    const again = turnIntoPart(removeInstance(geared, bodyOf(geared, upper)!.id), upper).assembly;
    expect(jointAt(again, shoulder).id).not.toBe(was);
    const drive = (current: AssemblyDocument) => current.instances.find(item => item.id === motor.id)!.metadata.motorDrive;
    expect(drive(again)).toMatchObject({ gearRatio: 10, mateId: jointAt(again, shoulder).id });
    const stale = editDocument(again, draft => { (draft.instances.find(item => item.id === motor.id)!.metadata.motorDrive as { mateId: string }).mateId = was; });
    expect(drive(setGearRatio(stale, motor.id, 5))).toMatchObject({ gearRatio: 5, mateId: jointAt(again, shoulder).id });
  });

  it('moves a motor to another joint with its gear ratio, driving that joint and leaving the first', () => {
    const { assembly, upper, shoulder, elbow } = threeParts();
    const motor = onJoint(assembly, MOTOR, shoulder);
    const moved = mountOn(setGearRatio(motor.assembly, motor.id, 10), motor.id, elbow, true);
    const at = moved.instances.find(item => item.id === motor.id)!;
    expect(at.positionMm).toEqual([200, 0, 100]);
    expect(at.metadata.motorDrive).toMatchObject({ gearRatio: 10, mateId: moved.mates.find(mate => mate.kind === 'revolute' && mate.metadata.layoutJoint === elbow)!.id });
    expect(load(moved, shoulder).motor).toBeNull();
    expect(load(moved, elbow)).toMatchObject({ gearRatio: 10, motor: { id: motor.id } });
    expect(bodyOf(moved, upper)!.grounded).toBe(true);
    expect(mateTree(moved).loops).toEqual([]);
  });

  it.each([
    ['its motor is moved to another joint', (current: AssemblyDocument, motorId: string, elbow: string) => mountOn(current, motorId, elbow, true)],
    ['its motor is deleted', (current: AssemblyDocument, motorId: string) => removeInstance(current, motorId)],
  ])('holds a link where it is drawn once %s, with the joints beyond as they were dragged', (_, change) => {
    const { assembly, upper, shoulder, elbow, wrist } = threeParts();
    const motor = onJoint(assembly, MOTOR, shoulder), drawn = mountOf(bodyOf(motor.assembly, upper)!)!.drawn;
    const added = insertItem(motor.assembly, 'bearing-608zz'), plate = added.instances.at(-1)!.id;
    const bolted = addMate(added, {
      kind: 'fastened', axis: 'Z', limits: null, base: { instanceId: bodyOf(added, upper)!.id, anchorId: 'center' }, moving: { instanceId: plate, anchorId: 'center' },
    }).assembly;
    const at = (current: AssemblyDocument) => current.instances.find(item => item.id === plate)!.positionMm;
    const dragged = driveMates(bolted, { [jointAt(bolted, shoulder).id]: { rz: Math.PI / 6 }, [jointAt(bolted, wrist).id]: { rz: 0.4 } });
    const next = change(dragged, motor.id, elbow);
    expect(bodyOf(next, upper)).toMatchObject({ grounded: true, ...drawn });
    at(bolted).forEach((value, i) => expect(at(next)[i]).toBeCloseTo(value, 5));
    for (const found of pivots(next, wrist)) [350, 0, 100].forEach((value, i) => expect(found[i]).toBeCloseTo(value, 5));
    expect(mateValues(next, jointAt(next, wrist)).rz).toBeCloseTo(0.4, 6);
  });

  it('stands another part on a joint by its middle, without the limits of the joint it left', () => {
    const { assembly, shoulder, elbow } = threeParts();
    const bearing = onJoint(assembly, 'bearing-608zz', elbow);
    const mate = bearing.assembly.mates.find(item => item.ends[1].instanceId === bearing.id)!;
    const turned = driveMates(setMateLimits(bearing.assembly, mate.id, { translationMm: null, rotationRad: [-1, 1] }), { [mate.id]: { rz: 0.5 } });
    const motor = onJoint(turned, MOTOR, shoulder);
    const moved = mountOn(motor.assembly, bearing.id, shoulder, true);
    const { min, max } = componentBounds(moved, bearing.id);
    [0, 0, 100].forEach((value, i) => expect((min.getComponent(i) + max.getComponent(i)) / 2).toBeCloseTo(value, 3));
    expect(moved.mates.find(item => item.ends[1].instanceId === bearing.id)).toMatchObject({ kind: 'revolute', limits: null, ends: [{ instanceId: motor.id }, {}], metadata: { layoutJoint: shoulder } });
  });

  it('renames a mate with its joint, and leaves a name the user gave it', () => {
    const { assembly, elbow, wrist } = threeParts();
    const renamed = updatePoint(assembly, elbow, { name: 'Elbow' });
    expect([jointAt(renamed, elbow).name, jointAt(renamed, wrist).name]).toEqual(['Elbow', jointAt(assembly, wrist).name]);
    expect(jointAt(updatePoint(renamed, wrist, { name: 'Elbow' }), wrist).name).toBe('Elbow 2');
    const own = editDocument(assembly, draft => { draft.mates.find(mate => mate.metadata.layoutJoint === elbow)!.name = 'Mine'; });
    expect(jointAt(addPoint(own, [0, 0, 400], { fixed: true }).assembly, elbow).name).toBe('Mine');
  });

  it.each([
    ['as it was mounted', (current: AssemblyDocument) => current],
    ['after its part was swapped', (current: AssemblyDocument) => choosePart(current, node(current, 'Shoulder motor').id, 'motor-nema23-23hs22-2804s')],
    ['after the drawing moved', (current: AssemblyDocument) => movePoint(current, layoutOf(current).points[0]!.id, [0, 0, 160])],
  ])('gives back a tree node whose motor is on a joint %s', (_, after) => {
    const drawn = addLink(tree(), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
    const linked = turnIntoPart(drawn.assembly, drawn.standInId).assembly, shoulder = layoutOf(linked).points[0]!.id;
    const nodeId = node(linked, 'Shoulder motor').id, id = nodeInstanceId(nodeId);
    const mounted = after(mountOn(recordPlacement(choosePart(linked, nodeId, MOTOR), id), id, shoulder, true));
    expect(mounted.mates).toMatchObject([{ kind: 'revolute', ends: [{ instanceId: id }, {}] }]);
    expect(bodyOf(mounted, drawn.standInId)!.grounded).toBe(false);
    const proposal = proposalsOf(mounted).find(item => item.changes.some(change => change.collection === 'nodes' && change.after?.id === nodeId))!;
    const back = reopenProposal(mounted, proposal.id);
    expect(back.instances.map(item => item.id)).not.toContain(id);
    expect(back.mates).toEqual([]);
    expect(bodyOf(back, drawn.standInId)!.grounded).toBe(true);
    // Accepted again, it stands on the joint as that is now, in place of any motor put there since.
    const other = onJoint(movePoint(back, shoulder, [50, 0, 300]), MOTOR, shoulder);
    const again = acceptProposal(other.assembly, proposal.id);
    expect(again.instances.find(item => item.id === id)!.positionMm).toEqual([50, 0, 300]);
    expect(load(again, shoulder).motor!.id).toBe(id);
    expect(again.instances.map(item => item.id)).not.toContain(other.id);
    expect(reopenProposal(again, proposal.id).instances.map(item => item.id)).not.toContain(id);
  });

  it('leaves an anchored base it is mated to by hand where it is, and off the load', () => {
    const { assembly, upper, shoulder } = arm();
    const made = turnIntoPart(assembly, upper).assembly, body = bodyOf(made, upper)!.id;
    const added = insertItem(setGrounded(made, body, false), 'bearing-608zz'), plate = added.instances.at(-1)!.id;
    const mated = addMate(setGrounded(added, plate, true), {
      kind: 'fastened', axis: 'Z', limits: null, base: { instanceId: plate, anchorId: 'center' }, moving: { instanceId: body, anchorId: 'center' },
    }).assembly;
    const at = (current: AssemblyDocument) => current.instances.find(item => item.id === plate)!.positionMm;
    expect(load(mated, shoulder).need!.beyond).not.toContain(mated.instances.find(item => item.id === plate)!.name);
    expect(at(movePoint(mated, shoulder, [0, 0, 160]))).toEqual(at(mated));
  });

  it('draws a group of the part tree as a stand-in, and plans its part under that group', () => {
    const { assembly, upper } = arm();
    const grouped = editDocument(assembly, draft => {
      draft.nodes.push({ id: 'shoulder', parentId: null, kind: 'subassembly', name: 'Shoulder', role: 'Lifts the arm.', fidelity: 'approximate', fidelitySource: 'template', part: null, origin: null, metadata: {} });
    });
    expect(undrawnGroups(grouped).map(node => node.name)).toEqual(['Shoulder']);
    const linked = updateStandIn(grouped, upper, { nodeId: 'shoulder' });
    expect(standInOf(layoutOf(linked), upper)!.name).toBe('Shoulder');
    expect(undrawnGroups(linked)).toEqual([]);
    const made = turnIntoPart(linked, upper), body = bodyOf(made.assembly, upper)!;
    expect(made.assembly.nodes[1]).toMatchObject({ parentId: 'shoulder', kind: 'part', name: 'Shoulder', part: { documentId: made.part.id } });
    const renamed = updateStandIn(made.assembly, upper, { name: 'Upper arm' });
    expect(renamed.nodes.map(node => node.name)).toEqual(['Upper arm', 'Upper arm']);
    expect(removeInstance(made.assembly, body.id)).toMatchObject({ nodes: [{ id: 'shoulder' }], parts: [] });
  });
});

describe('turning a stand-in into a part', () => {
  const lengthOf = (part: PartDocument) => { const { min, max } = partExtent(part)!; return max[0] - min[0]; };

  it('seeds the part from the outline and places it on the stand-in, linked to it', () => {
    const { assembly, upper } = arm();
    const made = turnIntoPart(assembly, upper);
    expect(lengthOf(made.part)).toBeCloseTo(200, 6);
    expect(made.part.name).toBe('Link 1');
    expect(linkRecordOf(made.part)).toMatchObject({ standInId: upper, lengthMm: 200 });
    expect(standInOf(layoutOf(made.assembly), upper)!.partId).toBe(made.part.id);
    const body = bodyOf(made.assembly, upper)!;
    // Its thickness runs along the joint axis, centred on the drawing.
    expect(body).toMatchObject({ positionMm: [0, -5, 100], grounded: true });
    expect(mountOf(body)).toEqual({ standInId: upper, drawn: { positionMm: [0, -5, 100], rotationRad: body.rotationRad } });
    expect(() => turnIntoPart(made.assembly, upper)).toThrow('already has a part');
  });

  it('mates the parts at the joint between them, so the layout joint is a real one', () => {
    const { assembly, upper, fore, elbow } = arm();
    const both = turnIntoPart(turnIntoPart(assembly, upper).assembly, fore).assembly;
    expect(both.mates).toMatchObject([{ kind: 'revolute', name: 'Joint 2', metadata: { layoutJoint: elbow } }]);
    expect(mateTree(both).joints).toHaveLength(1);
    expect(bodyOf(both, fore)!.grounded).toBe(false);
  });

  it('follows the stand-in when it is lengthened, keeping what else was done to the part', () => {
    const { assembly, upper, fore } = arm();
    const made = turnIntoPart(turnIntoPart(assembly, upper).assembly, fore);
    const longer = setLinkLength(made.assembly, upper, 260);
    const followed = followParts(longer, () => null).assembly;
    const part = resolvePart(followed, bodyOf(followed, upper)!.reference);
    expect(lengthOf(part)).toBeCloseTo(260, 6);
    expect(linkRecordOf(part)!.lengthMm).toBe(260);
    expect((part.features[0] as SketchFeature).dimensions[0]).toMatchObject({ valueMm: 260 });
    // The forearm moved out with the elbow, and the joint between them with both.
    expect(bodyOf(followed, fore)!.positionMm[0]).toBeCloseTo(260, 6);
    expect(followed.mates[0]!.ends[0].frame!.originMm[0]).toBeCloseTo(260, 6);
    expect(followParts(followed, () => null).assembly).toBe(followed);
  });

  it('takes the part as it is being worked on into where it is placed', () => {
    const { assembly, upper } = arm();
    const made = turnIntoPart(assembly, upper);
    const thicker = editDocument(made.part, draft => { draft.features.forEach(feature => { if (feature.kind === 'extrude') feature.depthMm = 25; }); });
    const followed = followParts(made.assembly, () => thicker);
    expect(resolvePart(followed.assembly, bodyOf(followed.assembly, upper)!.reference)).toEqual(thicker);
    expect(followed.parts).toEqual([]);
  });

  it('keeps the worn mark of the copy placed, whether the part is the same or newer', () => {
    const { assembly, upper } = arm();
    const made = turnIntoPart(assembly, upper);
    const marked = { ...made.assembly, parts: made.assembly.parts.map(markWorn) };
    expect(followParts(marked, () => made.part).assembly).toBe(marked);

    const thicker = editDocument(made.part, draft => { draft.features.forEach(feature => { if (feature.kind === 'extrude') feature.depthMm = 25; }); });
    const followed = followParts(marked, () => thicker);
    const placed = resolvePart(followed.assembly, bodyOf(followed.assembly, upper)!.reference);
    expect(placed.features).toEqual(thicker.features);
    expect(placed.metadata.worn).toBe(true);
    expect(followed.parts).toEqual([]);
  });
});
