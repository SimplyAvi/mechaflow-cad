// @vitest-environment node
/* Seal grooves cut by the real OpenCascade build the app ships: on a flat face, round a shaft and in a
 * bore, and refused where any of the groove would miss the part. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { runChecks } from '../checks/run';
import { shearPlanesAsDrawn, holesOf } from '../library/fasteners';
import { judgeGroove } from '../library/seals';
import { referenceFor, seatDims } from '../library/standards';
import { sharedView } from '../library/view';
import { planDimensions } from '../drawing/dimensions';
import { makeDrawing } from '../drawing/drawing';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newPart, type GroovePlacement, type HoleStandard, type PartDocument, type SealGrooveFeature, type SealReference, type SketchFeature } from '../precision/documents';
import { extrudeSketch, featureName, putBoss, putModifier, sketchOf } from '../precision/partAuthoring';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { add, extruded, geometryOf, topFace } from '../test/drawingParts';
import { METRIC } from '../units/units';
import { evaluatePart } from './evaluate';
import { faceKey } from './references';
import { kernelPart, type KernelFace, type KernelSolid } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

/** A 60 mm disc, 20 thick, with a 30 mm bore through it when asked, `offset` from the middle. */
function disc(bore = false, offset = 0): PartDocument {
  let part = newPart('Disc');
  const draw = (radius: number, x = 0): SketchFeature => {
    const sketch = newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id);
    return addPoint(addPoint(newDraft(sketch), [x, 0], 'circle'), [x + radius, 0], 'circle').sketch;
  };
  part = finishSketch(part, draw(30));
  part = extrudeSketch(part, sketchOf(part)!.id, 20);
  if (bore) {
    part = finishSketch(part, draw(15, offset));
    part = putModifier(part, { id: 'bore', kind: 'cut', name: 'Bore', sketchId: part.features.at(-1)!.id, depthMm: null, metadata: {} });
  }
  return part;
}
function solidOf(part: PartDocument): KernelSolid {
  const { solid, failure } = evaluatePart(kernel, kernelPart(part));
  expect(failure).toBeNull();
  return solid!;
}
const topOf = (solid: KernelSolid): KernelFace => solid.faces.find(face => face.normal?.[2] === 1 && Math.abs(face.center[2] - 20) < 1e-6)!;
const roundOf = (solid: KernelSolid, internal: boolean): KernelFace => solid.faces.find(face => face.cylinder?.internal === internal)!;
const groove = (part: PartDocument, face: KernelFace, seal: SealReference, placement: GroovePlacement, extra: Partial<SealGrooveFeature> = {}): PartDocument =>
  putModifier(part, { id: 'seal', kind: 'seal-groove', name: featureName(part, 'seal-groove'), face: face.ref, seal, placement, metadata: {}, ...extra });
const baseId = (part: PartDocument) => part.features.find(item => item.kind === 'extrude')!.id;
/** A round boss on the disc's `face`, in the middle unless `at` says where. */
function boss(part: PartDocument, radius: number, face: string, depthMm: number, [u, v]: [number, number] = [0, 0]): PartDocument {
  const sketch = newSketch({ featureId: baseId(part), face });
  const drawn = finishSketch(part, addPoint(addPoint(newDraft(sketch), [u, v], 'circle'), [u + radius, v], 'circle').sketch);
  return extrudeSketch(drawn, drawn.features.at(-1)!.id, depthMm);
}
/** A slot 16 wide and 5 deep down the side of the 60 mm disc at +X. */
function keyway(part: PartDocument): PartDocument {
  const sketch = newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id);
  const drawn = finishSketch(part, addPoint(addPoint(newDraft(sketch), [25, -8], 'rectangle'), [40, 8], 'rectangle').sketch);
  return putModifier(drawn, { id: 'keyway', kind: 'cut', name: 'Keyway', sketchId: drawn.features.at(-1)!.id, depthMm: null, metadata: {} });
}
const onFace: GroovePlacement = { on: 'face', at: [0, 0], path: { shape: 'circle' }, pressure: 'internal' };
const removed = (part: PartDocument, before: PartDocument) => solidOf(before).volumeMm3 - solidOf(part).volumeMm3;
const ring = (outer: number, inner: number, height: number) => Math.PI / 4 * (outer ** 2 - inner ** 2) * height;

describe('a face seal groove', () => {
  const part = disc();
  const seal: SealReference = { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 };

  it('cuts the published depth and width where the ring wants it', () => {
    const grooved = groove(part, topOf(solidOf(part)), seal, onFace);
    // Outer wall at the ring's outside, 25.3; 3.8 wide, 2 deep.
    expect(removed(grooved, part)).toBeCloseTo(ring(25.3, 17.7, 2), 3);
    const floor = solidOf(grooved).faces.find(face => face.ref.featureId === 'seal' && face.ref.face.startsWith('floor'))!;
    expect(floor.center[2]).toBeCloseTo(18, 6);
  });

  it('follows the seal when it changes', () => {
    const thicker = groove(part, topOf(solidOf(part)), { series: 'metric', crossSectionMm: 3.55, insideDiameterMm: 20 }, onFace);
    expect(removed(thicker, part)).toBeCloseTo(ring(27.1, 17.1, 2.7), 3);
  });

  it('cuts a rounded rectangle for cord', () => {
    const grooved = groove(part, topOf(solidOf(part)), { series: 'cord', crossSectionMm: 2.65 }, { ...onFace, path: { shape: 'rectangle', lengthMm: 30, widthMm: 20, cornerRadiusMm: 6 } });
    // A uniform band takes its centre line times its width.
    expect(removed(grooved, part)).toBeCloseTo((2 * (30 + 20) - (8 - 2 * Math.PI) * 6) * 3.8 * 2, 3);
  });

  it.each([
    ['off the edge of the face', { at: [25, 0] as [number, number] }, {}],
    ['deeper than the part', {}, { depthMm: 25 }],
  ])('is refused %s', (name, placement, extra) => {
    const grooved = groove(part, topOf(solidOf(part)), seal, { ...onFace, ...placement } as GroovePlacement, extra);
    const { failure } = evaluatePart(kernel, kernelPart(grooved));
    expect(failure?.message).toBe(name === 'off the edge of the face'
      ? 'The groove runs off the face or is deeper than the part. Move it, make the part thicker or use a smaller seal.'
      : 'This would split the part into separate pieces. A part is one solid.');
  });
});

describe('a groove round a shaft or in a bore', () => {
  const seal: SealReference = { series: 'as568', dash: '227' };

  it('cuts round a shaft and reports the diameter it is judged against', () => {
    const part = disc();
    const grooved = groove(part, roundOf(solidOf(part), false), seal, { on: 'round', offsetMm: 10 });
    // 2.781 deep and 4.75 wide in a 60 mm shaft.
    expect(removed(grooved, part)).toBeCloseTo(ring(60, 60 - 2 * 2.781, 4.75), 2);
    const solid = solidOf(grooved);
    expect(solid.grooves).toEqual([{ featureId: 'seal', diameterMm: 60, internal: false }]);
    const floor = solid.faces.find(face => face.ref.featureId === 'seal' && face.cylinder)!;
    expect(floor.cylinder!.radiusMm * 2).toBeCloseTo(54.438, 6);
    const judged = judgeGroove(grooved.features.at(-1) as SealGrooveFeature, solid.grooves[0])!;
    expect(judged.state).toBe('pass');
  });

  it('cuts into the wall of a bore', () => {
    const part = disc(true);
    const grooved = groove(part, roundOf(solidOf(part), true), { series: 'as568', dash: '214' }, { on: 'round', offsetMm: 8, fromFarEnd: true });
    expect(removed(grooved, part)).toBeCloseTo(ring(30 + 2 * 2.781, 30, 4.75), 2);
    expect(solidOf(grooved).grooves).toEqual([{ featureId: 'seal', diameterMm: 30, internal: true }]);
  });

  it('is refused off the end of the face, and judges nothing then', () => {
    const part = disc();
    const grooved = groove(part, roundOf(solidOf(part), false), seal, { on: 'round', offsetMm: 1 });
    const { failure, solid } = evaluatePart(kernel, kernelPart(grooved));
    expect(failure?.message).toBe('The groove runs off the end of this 20 mm long face. Move it in from the end.');
    expect(solid!.grooves).toEqual([]);
  });

  it('is refused where it would break out of the wall round a bore', () => {
    // Off centre, the wall is 7 mm at its thinnest.
    const part = disc(true, 8);
    const grooved = groove(part, roundOf(solidOf(part), true), { series: 'as568', dash: '214' }, { on: 'round', offsetMm: 10 }, { depthMm: 9 });
    expect(evaluatePart(kernel, kernelPart(grooved)).failure?.message).toBe('The groove breaks out of the wall round this bore, or crosses another cut. Move it or use a thinner ring.');
  });
});

describe('a groove with no wall to hold its ring', () => {
  const wide: SealReference = { series: 'as568', dash: '227' };

  it('is refused flush with the open end of a shaft, and cut just inside it', () => {
    const part = disc(), side = roundOf(solidOf(part), false);
    // 4.75 wide: at 2.375 the groove's edge is the shaft's end, at 3 it leaves a wall 0.625 thick.
    for (const fromFarEnd of [false, true]) {
      const { failure, solid } = evaluatePart(kernel, kernelPart(groove(part, side, wide, { on: 'round', offsetMm: 2.375, fromFarEnd })));
      expect(failure?.message).toBe('The groove has no whole wall where this face ends. Move it in from the end.');
      expect(solid!.grooves).toEqual([]);
      solidOf(groove(part, side, wide, { on: 'round', offsetMm: 3, fromFarEnd }));
    }
  });

  it('is cut flush against a shoulder, which is its wall', () => {
    // A 40 mm boss on the 60 mm disc: the disc's top is the shoulder.
    const part = boss(disc(), 20, 'end', 15);
    const shaft = solidOf(part).faces.find(face => face.cylinder && Math.abs(face.cylinder.radiusMm - 20) < 1e-6)!;
    const grooved = groove(part, shaft, { series: 'as568', dash: '221' }, { on: 'round', offsetMm: 2.375, fromFarEnd: shaft.cylinder!.direction[2] < 0 });
    expect(removed(grooved, part)).toBeCloseTo(ring(40, 40 - 2 * 2.781, 4.75), 2);
  });

  it('is refused on a face where it would reach the rim', () => {
    const part = disc(), top = topOf(solidOf(part)), cord: SealReference = { series: 'cord', crossSectionMm: 2.65 };
    const at = (diameterMm: number) => evaluatePart(kernel, kernelPart(groove(part, top, cord, { ...onFace, path: { shape: 'circle', diameterMm } }))).failure;
    // 3.8 wide on a 60 mm face.
    expect(at(56.2)?.message).toContain('The groove runs off the face');
    expect(at(56)).toBeNull();
  });

  it('is refused over a hole far smaller than the groove', () => {
    const part = disc(), holed = add(part, 'hole', { face: topOf(solidOf(part)).ref, at: [21, 0], diameterMm: 0.3, depthMm: null });
    const grooved = groove(holed, topOf(solidOf(holed)), { series: 'cord', crossSectionMm: 2.65 }, { ...onFace, path: { shape: 'circle', diameterMm: 42 } });
    expect(evaluatePart(kernel, kernelPart(grooved)).failure?.message).toContain('The groove runs off the face');
  });
});

describe('a groove whose mouth is not open all the way round', () => {
  const closed = 'Part of this groove would be closed over by material, so no ring could be fitted. Choose a face that is clear all the way round, or move the groove.';
  const small: SealReference = { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 };
  const failureOf = (part: PartDocument) => evaluatePart(kernel, kernelPart(part)).failure?.message;

  it('is refused round the corner of a block', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 20);
    const corner = solidOf(block).edges.find(edge => Math.abs(edge.midpoint[0] - 60) < 1e-6 && Math.abs(edge.midpoint[1] - 60) < 1e-6)!;
    const rounded = add(block, 'fillet', { edges: [corner.ref], radiusMm: 12 });
    expect(failureOf(groove(rounded, roundOf(solidOf(rounded), false), { ...small, insideDiameterMm: 19.6 }, { on: 'round', offsetMm: 10 }))).toBe(closed);
  });

  it('is refused under a boss already on the face, and cut clear of it', () => {
    const part = boss(disc(), 4, 'end', 5, [10.75, 0]);
    const at = (u: number) => groove(part, topOf(solidOf(part)), small, { ...onFace, at: [u, 0] });
    expect(failureOf(at(0))).toBe(closed);
    expect(failureOf(at(-10))).toBeUndefined();
  });

  it('is refused through an arm already on the shaft, and cut clear of it', () => {
    const shaft = extruded('Shaft', { circle: 30 }, 60);
    const sketch = newSketch(shaft.datumPlanes.find(item => item.plane === 'XZ')!.id);
    const drawn = finishSketch(shaft, addPoint(addPoint(newDraft(sketch), [0, 45], 'circle'), [4, 45], 'circle').sketch);
    const part = extrudeSketch(drawn, drawn.features.at(-1)!.id, 50);
    const at = (heightMm: number) => {
      const side = solidOf(part).faces.find(face => face.cylinder && Math.abs(face.cylinder.radiusMm - 30) < 1e-6)!;
      return groove(part, side, { series: 'as568', dash: '227' }, { on: 'round', offsetMm: heightMm, fromFarEnd: side.cylinder!.direction[2] < 0 });
    };
    expect(failureOf(at(45))).toBe(closed);
    expect(failureOf(at(15))).toBeUndefined();
  });
});

describe('a groove a later feature reaches', () => {
  const seal: SealReference = { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 };
  // Center line 21.5 across, 3.8 wide and 2 deep.
  const grooved = () => { const part = disc(); return groove(part, topOf(solidOf(part)), seal, onFace); };
  const check = (part: PartDocument) => {
    const solid = solidOf(part);
    return runChecks({
      document: part, units: METRIC, library: sharedView, rebuilt: () => ({ solid, revision: '' }), safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(part, null),
      facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [{ part, instanceId: null }], partChecks: new Map(), unchosen: 0,
    }).checks.find(item => item.id.startsWith('seal-groove:'))!;
  };
  const drilled = (at: [number, number]) => {
    const part = grooved();
    return add(part, 'hole', { face: { featureId: baseId(part), face: 'start' }, at, diameterMm: 2, depthMm: null });
  };

  it('fails when a hole is drilled through its floor, and names the hole', () => {
    const found = check(drilled([10.75, 0]));
    expect(found.state).toBe('fail');
    expect(found.why).toContain('Hole 1 cuts into this groove');
    expect(found.fix).toBe('Move Hole 1 clear of the groove, or move the groove.');
  });

  it('fails when a hole only nicks its wall', () => {
    // The outer wall is at 12.65; this hole reaches in to 12.5.
    expect(check(drilled([13.5, 0])).state).toBe('fail');
  });

  it('passes beside a hole that stays clear of it', () => {
    expect(check(drilled([0, 0])).state).toBe('pass');
    expect(check(drilled([20, 0])).state).toBe('pass');
  });

  it('fails when a boss covers it', () => {
    expect(check(boss(grooved(), 20, 'end#1', 5)).state).toBe('fail');
  });

  /** A loft between two heights over the disc's middle, each profile drawn from circles of these radii. */
  const lofted = (part: PartDocument, sections: { z: number; radii: number[] }[]) => {
    const drawn = sections.reduce((state, { z, radii }) => {
      const planeId = `plane-${z}`;
      const onPlane = putModifier(state.part, { id: planeId, kind: 'plane', name: featureName(state.part, 'plane'), definition: { kind: 'offset', from: { kind: 'plane', planeId: part.datumPlanes.find(item => item.plane === 'XY')!.id }, offsetMm: z }, metadata: {} });
      const sketch = newSketch(planeId);
      const draft = radii.reduce((value, radius) => addPoint(addPoint(value, [0, 0], 'circle'), [radius, 0], 'circle'), newDraft(sketch));
      return { part: finishSketch(onPlane, draft.sketch), ids: [...state.ids, sketch.id] };
    }, { part, ids: [] as string[] });
    return putBoss(drawn.part, { id: 'loft', kind: 'loft', name: 'Loft 1', sketchIds: drawn.ids, metadata: {} });
  };

  it('fails when a loft covers it, and names the loft', () => {
    expect(check(lofted(grooved(), [{ z: 20, radii: [20] }, { z: 40, radii: [10] }]))).toMatchObject({ state: 'fail', why: expect.stringContaining('Loft 1') });
  });

  it('passes inside a hollow loft, whose own hole is cut before it joins the part', () => {
    // The groove reaches 12.65 out; the loft's material is from 14 to 28, and starts below the groove's floor.
    expect(check(lofted(grooved(), [{ z: 10, radii: [28, 14] }, { z: 40, radii: [28, 14] }])).state).toBe('pass');
  });

  it('passes while the feature that would break it does not build', () => {
    const part = grooved(), base = baseId(part);
    const first = add(part, 'hole', { face: { featureId: base, face: 'start' }, at: [0, 0], diameterMm: 2, depthMm: null });
    // The first copy goes through the groove's floor, and the second lands off the part.
    const failed = add(first, 'pattern', { sources: [first.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 10.75, count: 4 } });
    const { solid, failure } = evaluatePart(kernel, kernelPart(failed));
    expect(failure?.featureId).toBe(failed.features.at(-1)!.id);
    expect(solid!.brokenGrooves).toEqual([]);
    const copied = add(first, 'pattern', { sources: [first.features.at(-1)!.id], layout: { kind: 'linear', along: 'x', spacingMm: 10.75, count: 2 } });
    expect(check(copied)).toMatchObject({ state: 'fail', why: expect.stringContaining('Pattern 1 cuts into this groove') });
  });

  it('rebuilds a large grooved wheel with more holes without a long wait', () => {
    const plain = extruded('Wheel', { circle: 600 }, 20), solid = solidOf(plain);
    const faced = groove(plain, topOf(solid), { series: 'cord', crossSectionMm: 2.65 }, { ...onFace, path: { shape: 'circle', diameterMm: 900 } });
    const part = add(faced, 'seal-groove', { face: roundOf(solid, false).ref, seal: { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 1180 }, placement: { on: 'round', offsetMm: 10 } });
    const holed = [0, 20, 40, 60].reduce((value, x) => add(value, 'hole', { face: { featureId: baseId(plain), face: 'start' }, at: [x, 0], diameterMm: 4, depthMm: null }), part);
    expect(solidOf(holed).brokenGrooves).toEqual([]);
  }, 10_000);

  it('passes with its own edges rounded', () => {
    const part = grooved();
    const mouth = solidOf(part).edges.filter(edge => edge.ref!.faces.some(face => face.face.startsWith('wall')) && edge.ref!.faces.some(face => face.face.startsWith('end')));
    expect(mouth).toHaveLength(2);
    expect(check(add(part, 'fillet', { edges: mouth.map(edge => edge.ref), radiusMm: 0.2 })).state).toBe('pass');
  });

  it('fails round a shaft too, when a keyway crosses it', () => {
    const plain = disc(), part = groove(plain, roundOf(solidOf(plain), false), { series: 'as568', dash: '227' }, { on: 'round', offsetMm: 10 });
    expect(check(part).state).toBe('pass');
    expect(check(keyway(part))).toMatchObject({ state: 'fail', why: expect.stringContaining('Keyway') });
  });
});

it('cuts a groove in a shaft another hole crosses elsewhere', () => {
  const part = extruded('Shaft', { circle: 30 }, 60);
  const crossed = finishSketch(part, addPoint(addPoint(newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XZ')!.id)), [0, 45], 'circle'), [6, 45], 'circle').sketch);
  const holed = putModifier(crossed, { id: 'cross', kind: 'cut', name: 'Cross hole', sketchId: crossed.features.at(-1)!.id, depthMm: null, metadata: {} });
  const at = (offsetMm: number) => {
    const shaft = roundOf(solidOf(holed), false), up = shaft.cylinder!.direction[2] > 0;
    return evaluatePart(kernel, kernelPart(groove(holed, shaft, { series: 'as568', dash: '227' }, { on: 'round', offsetMm, fromFarEnd: !up })));
  };
  expect(at(15).failure).toBeNull();
  expect(at(40).failure?.message).toBe('The groove crosses another cut. Move it along the shaft.');
});

describe('a groove in the bore of a screw hole', () => {
  const hole = (part: PartDocument) => add(part, 'hole', { face: topOf(solidOf(part)).ref, at: [0, 0], diameterMm: 22, depthMm: null });
  const rebuilt = (part: PartDocument) => ({ solid: solidOf(part), revision: '' });

  it('leaves it one hole, cut by one shear plane', () => {
    const part = hole(disc());
    const grooved = groove(part, roundOf(solidOf(part), true), { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 }, { on: 'round', offsetMm: 10 });
    expect(solidOf(grooved).faces.filter(face => face.ref.face.startsWith('wall#'))).not.toHaveLength(0);
    expect(shearPlanesAsDrawn(grooved, grooved.features.at(-2)!.id, rebuilt)).toBe(1);
    const holes = holesOf(grooved, rebuilt);
    expect(holes).toHaveLength(1);
    expect(holes[0].lengthMm).toBeCloseTo(20, 6);
  });

  const bored = () => {
    const part = hole(disc());
    return groove(part, roundOf(solidOf(part), true), { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 }, { on: 'round', offsetMm: 10 });
  };
  /** The rims of the groove in the bore: its mouth at 11 from the axis, and its floor 2 deeper. */
  const rims = (part: PartDocument, radii: number[]) => solidOf(part).edges.filter(edge => edge.ref?.faces.some(face => face.featureId === 'seal')
    && radii.some(radius => Math.abs(Math.hypot(edge.points[0], edge.points[1]) - radius) < 1e-3)).map(edge => edge.ref!);

  it.each([
    ['a rounded mouth', 'fillet', [11], { radiusMm: 0.2 }],
    ['a chamfered mouth', 'chamfer', [11], { distanceMm: 0.2 }],
    ['a rounded mouth and floor', 'fillet', [11, 13], { radiusMm: 0.3 }],
  ] as const)('leaves it one hole with %s', (_, kind, radii, size) => {
    const part = bored(), edges = rims(part, [...radii]);
    expect(edges).toHaveLength(2 * radii.length);
    const blended = add(part, kind, { edges, ...size });
    expect(shearPlanesAsDrawn(blended, part.features.at(-2)!.id, rebuilt)).toBe(1);
    const holes = holesOf(blended, rebuilt);
    expect(holes).toHaveLength(1);
    expect(holes[0].lengthMm).toBeCloseTo(20, 6);
    const { callouts } = planDimensions({ geometry: geometryOf(kernel, blended), features: blended.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });
    expect(callouts.filter(item => item.text.includes('Ø22')).map(item => item.text)).toEqual(['Ø22 THRU']);
  });

  it('leaves a bore cut from a sketch one wall', () => {
    const part = disc(true);
    const grooved = groove(part, roundOf(solidOf(part), true), { series: 'as568', dash: '214' }, { on: 'round', offsetMm: 10 });
    for (const value of [part, grooved]) {
      const [bore] = holesOf(value, rebuilt);
      expect(bore.built!.map(({ fromMm, toMm }) => [fromMm, toMm].map(at => Number(at.toFixed(6))))).toEqual([[0, 20]]);
    }
  });

  it.each([[null, 'THRU'], [50, '× 50 DEEP']])('keeps its counterbore with a groove in the hole or the counterbore, %s deep', (depthMm, depth) => {
    // M20: a 22 hole under a counterbore in the top of a 60 block.
    const block = extruded('Block', { rectangle: [60, 60] }, 60);
    const standard: HoleStandard = { ...referenceFor('socket-head', 'M20x2.5'), lengthMm: null, fit: 'normal', seat: 'counterbore' };
    const seat = seatDims(standard)!;
    const part = add(block, 'hole', { face: topFace(kernel, block), at: [30, 30], diameterMm: 22, depthMm, standard });
    // In the middle of the hole's wall, and in the counterbore's, flush with its floor.
    for (const [name, insideDiameterMm, places] of [['wall', 20, 1], ['seat', 31.5, 0]] as const) {
      const face = solidOf(part).faces.find(item => item.cylinder && item.ref.face === name)!, { toMm, fromMm, direction } = face.cylinder!;
      const grooved = groove(part, face, { series: 'metric', crossSectionMm: 2.65, insideDiameterMm },
        { on: 'round', offsetMm: name === 'wall' ? (toMm - fromMm) / 2 : 1.8, fromFarEnd: direction[2] < 0 });
      const [plain] = holesOf(part, rebuilt), holes = holesOf(grooved, rebuilt);
      expect(holes).toHaveLength(1);
      expect(holes[0].lengthMm).toBeCloseTo(plain.lengthMm, 6);
      expect(holes[0].seat).toEqual(plain.seat);
      const { callouts, stations, findings } = planDimensions({ geometry: geometryOf(kernel, grooved), features: grooved.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });
      expect(callouts.map(item => item.text).sort()).toEqual([expect.stringMatching(/^SEAL GROOVE/), `Ø22 ${depth}, CBORE Ø${seat.diameterMm} × ${seat.depthMm} DEEP`]);
      // The bottom and top of the block, and one wall of a groove that no called-out depth already places.
      expect(stations[2]).toHaveLength(2 + places);
      expect(findings).toEqual([]);
    }
  });

  it('keeps the two ears of a bracket apart when one has a rounded groove', () => {
    // Ears 15 thick either side of a 20 gap, with one Ø22 hole through both.
    const bracket = extruded('Bracket', { loop: [[0, 0], [60, 0], [60, 50], [45, 50], [45, 10], [15, 10], [15, 50], [0, 50]] }, 60);
    const side = solidOf(bracket).faces.find(face => face.normal?.[0] === 1 && Math.abs(face.center[0] - 60) < 1e-6)!;
    const part = add(bracket, 'hole', { face: side.ref, at: [30, 30], diameterMm: 22, depthMm: null });
    const ear = solidOf(part).faces.find(face => face.cylinder?.internal && face.center[0] > 30)!;
    const grooved = groove(part, ear, { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 }, { on: 'round', offsetMm: 7.5 });
    const mouth = solidOf(grooved).edges.filter(edge => edge.ref?.faces.some(face => face.featureId === 'seal')
      && Math.abs(Math.hypot(edge.points[1] - 30, edge.points[2] - 30) - 11) < 1e-3);
    expect(mouth).toHaveLength(2);
    const blended = add(grooved, 'fillet', { edges: mouth.map(edge => edge.ref), radiusMm: 0.2 });
    expect(shearPlanesAsDrawn(blended, part.features.at(-1)!.id, rebuilt)).toBe(2);
    expect(holesOf(blended, rebuilt).map(item => Number(item.lengthMm.toFixed(6)))).toEqual([15, 15]);
  });
});

it('saves a grooved part and opens it unchanged', () => {
  const part = disc();
  const grooved = groove(part, topOf(solidOf(part)), { series: 'cord', crossSectionMm: 3.55 },
    { ...onFace, path: { shape: 'circle', diameterMm: 40 } }, { depthMm: 2.6, squeeze: { minPercent: 20 } });
  const opened = openDocument(JSON.parse(JSON.stringify(saveDocument(grooved)))).document as PartDocument;
  expect(opened.features).toEqual(grooved.features);
  expect(solidOf(opened).faces.map(face => faceKey(face.ref))).toContain('seal/floor');
});

describe('two grooves on one round face', () => {
  const pair = (part: PartDocument, internal: boolean, seal: SealReference, offsets: [number, number]) => offsets.reduce((value, offsetMm, i) =>
    putModifier(value, { id: `seal-${i}`, kind: 'seal-groove', name: `Seal groove ${i + 1}`, face: (i ? solidOf(value).faces.find(face => face.cylinder?.internal === internal && face.ref.featureId !== 'seal-0'
      && face.cylinder.toMm - face.cylinder.fromMm > 20)! : roundOf(solidOf(value), internal)).ref, seal, placement: { on: 'round', offsetMm }, metadata: {} }), part);
  const callouts = (part: PartDocument) => planDimensions({ geometry: geometryOf(kernel, part), features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text);

  it('leave a hole one wall, one shear plane and one callout', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 40);
    const part = add(block, 'hole', { face: topFace(kernel, block), at: [30, 30], diameterMm: 22, depthMm: null });
    const holeId = part.features.at(-1)!.id;
    const grooved = pair(part, true, { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 }, [8, 8]);
    const rebuilt = (value: PartDocument) => ({ solid: solidOf(value), revision: '' });
    expect(solidOf(grooved).faces.filter(face => face.ref.featureId === holeId)).toHaveLength(3);
    const holes = holesOf(grooved, rebuilt);
    expect(holes).toHaveLength(1);
    expect(holes[0].lengthMm).toBeCloseTo(40, 6);
    expect(shearPlanesAsDrawn(grooved, holeId, rebuilt)).toBe(1);
    expect(callouts(grooved).filter(text => text.includes('Ø22'))).toEqual(['Ø22 THRU']);
  });

  it('leave a shaft one diameter', () => {
    const grooved = pair(extruded('Shaft', { circle: 30 }, 40), false, { series: 'as568', dash: '227' }, [8, 8]);
    expect(callouts(grooved).filter(text => text.includes('Ø60'))).toEqual(['Ø60']);
  });
});

describe('a drawing of a grooved part', () => {
  const calloutsOf = (part: PartDocument) => {
    return planDimensions({ geometry: geometryOf(kernel, part), features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } }).callouts.map(item => item.text).sort();
  };

  it('calls out a face groove as a groove, not as a hole and a boss', () => {
    const part = disc();
    const grooved = groove(part, topOf(solidOf(part)), { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 }, onFace);
    expect(calloutsOf(grooved)).toEqual(['SEAL GROOVE Ø25.3 / Ø17.7 × 2 DEEP, O-ring 20 × 2.65 mm', 'Ø60']);
  });

  it('keeps a shaft with a groove round it as one diameter', () => {
    const part = disc();
    const grooved = groove(part, roundOf(solidOf(part), false), { series: 'as568', dash: '227' }, { on: 'round', offsetMm: 10 });
    expect(calloutsOf(grooved)).toEqual(['SEAL GROOVE Ø54.44 × 4.75 WIDE, AS568-227 O-ring', 'Ø60']);
  });

  it('keeps equal bores from either end apart, whichever has the groove', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 60), base = baseId(block);
    const part = ['start', 'end'].reduce((value, face) => add(value, 'hole', { face: { featureId: base, face }, at: [30, 30], diameterMm: 22, depthMm: 20 }), block);
    const bores = solidOf(part).faces.filter(face => face.cylinder?.internal);
    expect(bores).toHaveLength(2);
    const seal: SealReference = { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 };
    const inBore = (value: PartDocument, face: KernelFace) => add(value, 'seal-groove', { face: face.ref, seal, placement: { on: 'round', offsetMm: 10 } });
    for (const grooved of [inBore(part, bores[0]), inBore(part, bores[1]), bores.reduce(inBore, part)]) {
      expect(calloutsOf(grooved).filter(text => text.includes('Ø22'))).toEqual(['2× Ø22 × 20 DEEP']);
    }
  });

  const planOf = (part: PartDocument) => planDimensions({ geometry: geometryOf(kernel, part), features: part.features, units: 'mm', setup: { hidden: [], added: [], tolerances: [] } });
  const heightsOf = (part: PartDocument) => planOf(part).stations[2].map(item => Number(item.value.toFixed(3)));
  const small: SealReference = { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 20 };

  it('keeps a blind hole blind with a groove flush against its floor, rounded or not', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 40);
    const part = add(block, 'hole', { face: topFace(kernel, block), at: [30, 30], diameterMm: 22, depthMm: 20 });
    const wall = roundOf(solidOf(part), true);
    // 3.6 wide, so its middle is 1.8 from the hole's floor.
    const flush = groove(part, wall, small, { on: 'round', offsetMm: 1.8, fromFarEnd: wall.cylinder!.direction[2] < 0 });
    expect(solidOf(flush).faces.find(face => face.ref.featureId === 'seal' && face.cylinder)!.center[2]).toBeCloseTo(21.8, 6);
    const rim = (radius: number) => solidOf(flush).edges.filter(edge => edge.ref?.faces.some(face => face.featureId === 'seal')
      && Math.abs(Math.hypot(edge.points[0] - 30, edge.points[1] - 30) - radius) < 1e-3 && edge.points[2] > 20.1).map(edge => edge.ref!);
    const floorRim = solidOf(flush).edges.filter(edge => Math.abs(Math.hypot(edge.points[0] - 30, edge.points[1] - 30) - 13) < 1e-3 && Math.abs(edge.points[2] - 20) < 1e-3 && edge.ref).map(edge => edge.ref!);
    expect([rim(11), rim(13), floorRim].map(edges => edges.length)).toEqual([1, 1, 1]);
    const rounded = [flush, add(flush, 'fillet', { edges: rim(11), radiusMm: 0.2 }), add(flush, 'fillet', { edges: [...rim(11), ...rim(13), ...floorRim], radiusMm: 0.3 })];
    for (const grooved of rounded) {
      expect(holesOf(grooved, value => ({ solid: solidOf(value), revision: '' })).map(item => Number(item.lengthMm.toFixed(6)))).toEqual([20]);
      expect(calloutsOf(grooved).filter(text => text.includes('Ø22'))).toEqual(['Ø22 × 20 DEEP']);
      // The hole's depth and the groove's width are called out, so neither is dimensioned again.
      expect(heightsOf(grooved)).toEqual([0, 40]);
      expect(planOf(grooved).findings).toEqual([]);
    }
    // A boss anywhere joins the hole's floor and the groove's wall beside it into one face.
    for (const grooved of rounded) {
      const bossed = boss(grooved, 4, 'end', 5, [50, 50]);
      expect(calloutsOf(bossed).filter(text => text.includes('Ø22'))).toEqual(['Ø22 × 20 DEEP']);
      expect(heightsOf(bossed)).toEqual([0, 40, 45]);
      expect(planOf(bossed).findings).toEqual([]);
    }
  });

  it('places a groove round an island by the floor of its pocket, whose depth is called out', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 40);
    const outer = addPoint(addPoint(newDraft(newSketch(topFace(kernel, block))), [30, 30], 'circle'), [55, 30], 'circle');
    const drawn = finishSketch(block, addPoint(addPoint(outer, [30, 30], 'circle'), [41, 30], 'circle').sketch);
    const part = add(drawn, 'cut', { sketchId: drawn.features.at(-1)!.id, depthMm: 20 });
    expect(calloutsOf(part)).toEqual(['Ø22', 'Ø50 × 20 DEEP']);
    const island = roundOf(solidOf(part), false);
    const grooved = groove(part, island, { ...small, insideDiameterMm: 17.4 }, { on: 'round', offsetMm: 1.8, fromFarEnd: island.cylinder!.direction[2] < 0 });
    const [rim] = solidOf(grooved).faces.filter(face => face.normal?.[2] === 1 && Math.abs(face.center[2] - 40) < 1e-6).sort((a, b) => b.areaMm2 - a.areaMm2);
    for (const value of [grooved, boss(grooved, 2, rim.ref.face, 5, [4, 4])]) {
      expect(calloutsOf(value)).toEqual(expect.arrayContaining(['Ø22', 'Ø50 × 20 DEEP']));
      expect(heightsOf(value)).not.toContain(20);
      expect(heightsOf(value)).not.toContain(23.6);
      expect(planOf(value).findings).toEqual([]);
    }
  });

  it('places a groove round a shaft or bore by one wall, and gives its width once', () => {
    const block = extruded('Block', { rectangle: [60, 60] }, 40);
    const part = add(block, 'hole', { face: topFace(kernel, block), at: [30, 30], diameterMm: 22, depthMm: null });
    // 3.6 wide about the middle: walls at 18.2 and 21.8.
    expect(heightsOf(groove(part, roundOf(solidOf(part), true), small, { on: 'round', offsetMm: 20 }))).toEqual([0, 18.2, 40]);
    const shaft = disc();
    // 4.75 wide about 10.
    expect(heightsOf(groove(shaft, roundOf(solidOf(shaft), false), { series: 'as568', dash: '227' }, { on: 'round', offsetMm: 10 }))).toEqual([0, 7.625, 20]);
  });

  it('places a groove in a copied hole that ends level with another copy, as deep only there', () => {
    const block = extruded('Block', { rectangle: [100, 60] }, 40), top = topFace(kernel, block);
    const shallow = add(block, 'hole', { face: top, at: [20, 45], diameterMm: 8, depthMm: 10 });
    const deep = add(shallow, 'hole', { face: top, at: [20, 18], diameterMm: 22, depthMm: 20 });
    const copied = add(deep, 'pattern', { sources: [shallow, deep].map(part => part.features.at(-1)!.id), layout: { kind: 'linear', along: 'x', spacingMm: 50, count: 2 } });
    const wall = solidOf(copied).faces.find(face => face.cylinder && Math.abs(face.cylinder.radiusMm - 11) < 1e-6 && face.center[0] > 45)!;
    // 3.6 wide with its upper wall at 30, where the shallow holes end: the lower one is at 26.4.
    const grooved = groove(copied, wall, small, { on: 'round', offsetMm: 8.2, fromFarEnd: wall.cylinder!.direction[2] < 0 });
    expect(heightsOf(grooved)).toEqual([0, 26.4, 40]);
  });

  it('places a groove flush with a shoulder by the shoulder, not by an unrelated hole as deep', () => {
    const part = boss(disc(), 20, 'end', 15);
    const land = solidOf(part).faces.find(face => face.cylinder && Math.abs(face.cylinder.radiusMm - 20) < 1e-6)!;
    const at = (value: PartDocument, offsetMm: number) => groove(value, land, { series: 'as568', dash: '221' }, { on: 'round', offsetMm, fromFarEnd: land.cylinder!.direction[2] < 0 });
    expect(heightsOf(at(part, 2.375))).toEqual([0, 20, 35]);
    // A blind hole whose floor is level with the groove's lower wall at 25 does not place it.
    const top = solidOf(part).faces.find(face => face.normal?.[2] === 1 && Math.abs(face.center[2] - 35) < 1e-6)!;
    const holed = add(part, 'hole', { face: top.ref, at: [0, 0], diameterMm: 6, depthMm: 10 });
    expect(heightsOf(at(holed, 7.375))).toEqual([0, 20, 25, 35]);
  });

  it('keeps the diameters of a groove a keyway interrupts', () => {
    const part = disc(), solid = solidOf(part);
    const round = keyway(groove(part, roundOf(solid, false), { series: 'as568', dash: '227' }, { on: 'round', offsetMm: 10 }));
    expect(calloutsOf(round)).toContain('SEAL GROOVE Ø54.44 × 4.75 WIDE, AS568-227 O-ring');
    const face = keyway(groove(part, topOf(solid), { series: 'cord', crossSectionMm: 2.65 }, { ...onFace, path: { shape: 'circle', diameterMm: 50 } }));
    expect(calloutsOf(face)).toContain('SEAL GROOVE Ø53.8 / Ø46.2 × 2 DEEP, O-ring cord Ø2.65 mm');
  });

  it('gives the corner radii of a rectangular groove, and where its round ends are', () => {
    const part = disc(), top = topOf(solidOf(part)), cord: SealReference = { series: 'cord', crossSectionMm: 2.65 };
    const rectangle = groove(part, top, cord, { ...onFace, path: { shape: 'rectangle', lengthMm: 30, widthMm: 20, cornerRadiusMm: 6 } });
    expect(calloutsOf(rectangle)).toContain('SEAL GROOVE 3.8 WIDE × 2 DEEP, CORNERS R7.9 / R4.1, O-ring cord Ø2.65 mm');
    const slot = groove(part, top, cord, { ...onFace, path: { shape: 'rectangle', lengthMm: 30, widthMm: 12, cornerRadiusMm: 6 } });
    const across = (value: PartDocument) => planOf(value).stations.slice(0, 2).map(list => list.slice(1).map(item => Number(item.value.toFixed(3))));
    // The outer walls are half of 3.8 outside the path; the width in the callout gives the inner ones.
    expect(across(rectangle)).toEqual([[-16.9, 16.9], [-11.9, 11.9]]);
    expect(across(slot)).toEqual([[-9, 9], [-7.9, 7.9]]);
    for (const value of [rectangle, slot]) expect(planOf(value).findings).toEqual([]);
  });

  it('points a callout at the groove, whether or not a wall of it runs full circle', () => {
    const block = extruded('Block', { rectangle: [80, 60] }, 12), part = disc(), cord: SealReference = { series: 'cord', crossSectionMm: 2.65 };
    const blockTop = solidOf(block).faces.find(face => face.normal?.[2] === 1)!;
    const circle = groove(part, topOf(solidOf(part)), cord, { ...onFace, path: { shape: 'circle', diameterMm: 50 } });
    // Half the straight runs of each path, and its corner radius; a circle has no straight runs.
    for (const [value, [x, y], radius] of [
      [groove(block, blockTop, cord, { ...onFace, at: [40, 30], path: { shape: 'rectangle', lengthMm: 60, widthMm: 40, cornerRadiusMm: 8 } }), [22, 12], 8],
      [circle, [0, 0], 25],
      [keyway(circle), [0, 0], 25],
    ] as const) {
      const { scale, marks } = makeDrawing(value, geometryOf(kernel, value), '2026-01-02').sheet;
      const label = marks.flatMap(mark => mark.kind === 'text' && mark.text.startsWith('SEAL GROOVE') ? [mark] : [])[0];
      // The label's underline starts where the leader from the arrow's tip ends.
      const lines = marks.flatMap(mark => mark.kind === 'line' && mark.layer === 'dimension' ? [mark] : []);
      const underline = lines.find(({ a, b }) => a[1] === b[1] && a[0] < label.at[0] && b[0] > label.at[0] && Math.abs(a[1] - label.at[1]) < 1)!;
      const [tip] = lines.filter(line => line !== underline && line.b[0] === underline.a[0] && line.b[1] === underline.a[1]).map(line => line.a);
      const walls = marks.flatMap(mark => mark.kind === 'arc' && mark.layer === 'visible' && Math.abs(mark.r / scale - radius - 1.9) < 1e-3 ? [mark.c] : []);
      const middle = [0, 1].map(i => (Math.min(...walls.map(c => c[i])) + Math.max(...walls.map(c => c[i]))) / 2);
      // Both walls of the 3.8 wide groove are 1.9 from its path.
      const out = [x, y].map((half, i) => Math.abs(tip[i] - middle[i]) / scale - half);
      const fromPath = Math.hypot(...out.map(value => Math.max(value, 0))) + Math.min(Math.max(...out), 0) - radius;
      expect(Math.abs(fromPath)).toBeCloseTo(1.9, 3);
    }
  });
});
