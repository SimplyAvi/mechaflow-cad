// @vitest-environment node
/* Counterbores, countersinks and countersunk screws, against the real OpenCascade build the app ships. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { holeDiameterMm, referenceFor, screwGeometry, screwItemId, seatDims } from '../library/standards';
import { libraryPartDocument } from '../library/part';
import { newPart, type HoleStandard, type ModifierFeature, type PartDocument, type PartFeature } from '../precision/documents';
import { volumeMm3, createGeometry } from '../precision/model';
import { extrudeSketch, featureName, putModifier, sketchOf } from '../precision/partAuthoring';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { evaluatePart } from './evaluate';
import { kernelPart, type KernelSolid } from './types';

type HoleFeature = Extract<ModifierFeature, { kind: 'hole' }>;
type FastenerFeature = Extract<PartFeature, { kind: 'fastener' }>;
let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

/** A 40 × 40 plate with a top face to drill. */
function plate(depth = 10): PartDocument {
  const part = newPart('Plate');
  const draft = [[0, 0], [40, 40]].reduce((made, uv) => addPoint(made, uv as [number, number], 'rectangle'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XY')!.id)));
  const sketched = finishSketch(part, draft.sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
}
function drilled(standard: HoleStandard, depthMm: number | null = null, thickness = 10): PartDocument {
  const part = plate(thickness);
  const hole: HoleFeature = {
    id: 'hole', kind: 'hole', name: featureName(part, 'hole'), metadata: {}, face: { featureId: part.body!.featureId, face: 'end' }, at: [20, 20],
    diameterMm: holeDiameterMm(standard)!, depthMm, standard,
  };
  return putModifier(part, hole);
}
const build = (part: PartDocument) => evaluatePart(kernel, kernelPart(part));
const solidOf = (part: PartDocument): KernelSolid => {
  const made = build(part);
  expect(made.failure).toBeFalsy();
  return made.solid!;
};
const faceNames = (solid: KernelSolid) => solid.faces.filter(face => face.ref.featureId === 'hole').map(face => face.ref.face).sort();
const counterbored = (thread: string): HoleStandard => ({ ...referenceFor('socket-head', thread), lengthMm: null, fit: 'normal', seat: 'counterbore' });
const countersunk = (thread: string): HoleStandard => ({ ...referenceFor('countersunk', thread), lengthMm: null, fit: 'normal', seat: 'countersink' });
const cylinder = (diameter: number, length: number) => Math.PI * diameter ** 2 / 4 * length;
const frustum = (big: number, small: number, length: number) => Math.PI * length * (big ** 2 + big * small + small ** 2) / 12;

describe('a hole with a seat', () => {
  it('cuts a counterbore of the size its screw is listed with', () => {
    const standard = counterbored('M5x0.8'), seat = seatDims(standard)!, bore = holeDiameterMm(standard)!;
    expect(seat).toMatchObject({ diameterMm: 10, depthMm: 5.4 });
    const solid = solidOf(drilled(standard));
    expect(solid.volumeMm3).toBeCloseTo(16000 - cylinder(10, seat.depthMm) - cylinder(bore, 10 - seat.depthMm), 3);
    expect(faceNames(solid)).toEqual(['seat', 'seat-floor', 'wall']);
  });

  it('cuts a countersink as wide as the head at 90 degrees, and at 82 for an inch screw', () => {
    for (const [thread, angle] of [['M5x0.8', 90], ['1/4-20 UNC', 82]] as const) {
      const standard = countersunk(thread), seat = seatDims(standard)!, bore = holeDiameterMm(standard)!;
      expect(seat.angleDeg).toBe(angle);
      expect((seat.diameterMm - bore) / 2 / seat.depthMm).toBeCloseTo(Math.tan(angle * Math.PI / 360), 3);
      const solid = solidOf(drilled(standard));
      expect(solid.volumeMm3).toBeCloseTo(16000 - frustum(seat.diameterMm, bore, seat.depthMm) - cylinder(bore, 10 - seat.depthMm), 2);
      expect(faceNames(solid)).toEqual(['seat', 'wall']);
    }
  });

  it('measures a blind depth from the face, seat included', () => {
    const standard = counterbored('M5x0.8'), bore = holeDiameterMm(standard)!;
    const solid = solidOf(drilled(standard, 8));
    expect(solid.volumeMm3).toBeCloseTo(16000 - cylinder(10, 5.4) - cylinder(bore, 2.6), 3);
    expect(faceNames(solid)).toContain('floor');
  });

  it('says why a seat cannot be cut', () => {
    expect(build(drilled(counterbored('M5x0.8'), 5)).failure?.message).toMatch(/no deeper than its counterbore/);
    expect(build(drilled(counterbored('M8x1.25'), null, 6)).failure?.message).toMatch(/as deep as the part is thick/);
    expect(build(drilled(counterbored('M2x0.4'))).failure?.message).toMatch(/No counterbore is listed/);
  });

  it('drops the seat from a hole typed to another size', () => {
    const part = drilled(counterbored('M5x0.8'));
    const typed = { ...part, features: part.features.map(feature => feature.id === 'hole' ? { ...feature, diameterMm: 7 } as HoleFeature : feature) };
    expect(solidOf(typed).volumeMm3).toBeCloseTo(16000 - cylinder(7, 10), 3);
  });
});

describe('a countersunk screw', () => {
  const reference = { ...referenceFor('countersunk', 'M5x0.8'), lengthMm: 16 };

  it('is its stated length overall, head included, with the head flush at its origin', () => {
    const feature: FastenerFeature = { id: 'screw', kind: 'fastener', name: 'Screw', standard: reference, metadata: {} };
    const made = evaluatePart(kernel, { ...kernelPart(newPart('Screw')), features: [feature], body: null } as never);
    const bounds = made.solid!.bounds;
    expect(bounds[0][2]).toBeCloseTo(-16, 6);
    expect(bounds[1][2]).toBeCloseTo(0, 6);
  });

  it('keeps the same volume as a part, a mesh and a sum of its sections', () => {
    const geometry = screwGeometry(reference);
    expect(geometry).toMatchObject({ kind: 'stack', baseMm: -16, sections: [{ sizeMm: 5 }, { fromSizeMm: 5 }] });
    const sections = geometry.kind === 'stack' ? geometry.sections : [];
    expect(sections[0].lengthMm + sections[1].lengthMm).toBeCloseTo(16, 6);
    const item = libraryPartDocument(screwItemId(reference));
    const mesh = createGeometry(geometry);
    mesh.computeBoundingBox();
    expect(mesh.boundingBox!.max.x).toBeCloseTo(sections[1].sizeMm / 2, 3);
    expect(item.features).toHaveLength(1);
    expect(volumeMm3(geometry)).toBeCloseTo(cylinder(5, sections[0].lengthMm) + frustum(sections[1].sizeMm, 5, sections[1].lengthMm), 6);
  });
});
