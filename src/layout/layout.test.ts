import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { parseDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, resolvePart, type AssemblyDocument, type PartDocument, type SketchFeature } from '../precision/documents';
import { mateTree } from '../precision/mates';
import { partExtent } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { addBox, addCable, addLink, addPoint, movePoint, removePoint, removeStandIn, reorderStandIn, setLinkLength, updatePoint, updateStandIn } from './edit';
import { layoutOf, linkLengthMm, pointOf, standInOf, isLink } from './geometry';
import { jointLoads, type LoadContext } from './loads';
import { bodyOf, MOUNT, mountOf, syncJoints } from './mounts';
import { followParts, linkRecordOf, STAND_IN_MATERIAL, turnIntoPart } from './parts';
import { editDocument } from '../precision/documentFile';

const context = (stated: Record<string, [number, string]> = {}): LoadContext => ({
  needs: new Map(Object.entries(stated).map(([id, [value, unit]]) => [id, { id, value, unit } as unknown as StatedNeed])),
  rebuilt: () => null, library: sharedView, safetyFactor: 1,
});

/** A straight arm along X at 100 mm up: a shoulder at the origin, an elbow and a tip. */
function arm(upper = 200, fore = 150) {
  const first = addLink(newAssembly('Machine'), { atMm: [0, 0, 100] }, { atMm: [upper, 0, 100] });
  const second = addLink(first.assembly, { pointId: first.toId }, { atMm: [upper + fore, 0, 100] });
  const layout = layoutOf(second.assembly);
  return { assembly: second.assembly, upper: first.standInId, fore: second.standInId, shoulder: layout.points[0]!.id, elbow: first.toId, tip: second.toId };
}
const barKg = (lengthMm: number) => lengthMm * 40 * 10 * 1e-9 * STAND_IN_MATERIAL.densityKgM3;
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

  it('says why a joint held from two sides, or by nothing, is not worked out', () => {
    const { assembly, shoulder, elbow, tip } = arm();
    expect(load(updatePoint(assembly, tip, { fixed: true }), elbow).why).toContain('held from more than one side');
    expect(load(updatePoint(assembly, shoulder, { fixed: false }), elbow).why).toContain('Fix a point');
  });

  it('judges the motor mounted on a joint and offers ones that would carry it', () => {
    const { assembly, shoulder } = arm();
    const item = 'motor-nema17-17hs19-2004s1';
    const with_ = insertItem(assembly, item);
    const mounted = editDocument(with_, draft => {
      const instance = draft.instances.at(-1)!;
      instance.metadata[MOUNT] = { pointId: shoulder };
      syncJoints(draft, draft.layout!);
    });
    const light = load(mounted, shoulder);
    expect(light.item?.itemId).toBe(item);
    expect(light.verdict?.passes).toBe(true);
    const heavy = load(mounted, shoulder, context({ payload: [5, 'kg'] }));
    expect(heavy.verdict?.passes).toBe(false);
    expect(heavy.candidates.length).toBeGreaterThan(0);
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
    expect(mountOf(body)).toEqual({ standInId: upper, body: true });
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
});
