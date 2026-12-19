// @vitest-environment node
/* Seal grooves cut by the real OpenCascade build the app ships: on a flat face, round a shaft and in a
 * bore, and refused where any of the groove would miss the part. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { judgeGroove } from '../library/seals';
import { planDimensions } from '../drawing/dimensions';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newPart, type GroovePlacement, type PartDocument, type SealGrooveFeature, type SealReference, type SketchFeature } from '../precision/documents';
import { extrudeSketch, featureName, putModifier, sketchOf } from '../precision/partAuthoring';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { geometryOf } from '../test/drawingParts';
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

it('saves a grooved part and opens it unchanged', () => {
  const part = disc();
  const grooved = groove(part, topOf(solidOf(part)), { series: 'cord', crossSectionMm: 3.55 },
    { ...onFace, path: { shape: 'circle', diameterMm: 40 } }, { depthMm: 2.6, squeeze: { minPercent: 20, maxPercent: 30 } });
  const opened = openDocument(JSON.parse(JSON.stringify(saveDocument(grooved)))).document as PartDocument;
  expect(opened.features).toEqual(grooved.features);
  expect(solidOf(opened).faces.map(face => faceKey(face.ref))).toContain('seal/floor');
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
});
