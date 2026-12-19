// @vitest-environment node
/* Counterbores, countersinks and countersunk screws, against the real OpenCascade build the app ships. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { holeDiameterMm, referenceFor, screwGeometry, screwItemId, seatDims } from '../library/standards';
import { libraryPartDocument } from '../library/part';
import { newPart, type ScrewHoleStandard, type ModifierFeature, type PartDocument, type PartFeature } from '../precision/documents';
import { volumeMm3, createGeometry } from '../precision/model';
import { extrudeSketch, featureName, putModifier, sketchOf } from '../precision/partAuthoring';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { evaluatePart } from './evaluate';
import { toFaceUV } from './references';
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
function drilled(standard: ScrewHoleStandard, depthMm: number | null = null, thickness = 10): PartDocument {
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
const counterbored = (thread: string): ScrewHoleStandard => ({ ...referenceFor('socket-head', thread), lengthMm: null, fit: 'normal', seat: 'counterbore' });
const countersunk = (thread: string): ScrewHoleStandard => ({ ...referenceFor('countersunk', thread), lengthMm: null, fit: 'normal', seat: 'countersink' });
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

  it('cuts a blind hole to the depth asked for, however little of it is past the seat', () => {
    const bored = counterbored('M5x0.8'), sunk = countersunk('M5x0.8'), seat = seatDims(sunk)!;
    expect(solidOf(drilled(bored, 6, 12)).volumeMm3).toBeCloseTo(19200 - cylinder(10, 5.4) - cylinder(5.5, 0.6), 3);
    expect(solidOf(drilled(sunk, 3, 12)).volumeMm3).toBeCloseTo(19200 - frustum(11.2, 5.5, seat.depthMm) - cylinder(5.5, 3 - seat.depthMm), 2);
    // 6 mm deep in 6.2 mm: it has a floor, so it does not break through.
    expect(faceNames(solidOf(drilled(bored, 6, 6.2)))).toContain('floor');
  });

  it('can be mirrored to the other end of its own hole, which is left between the two', () => {
    const part = drilled(countersunk('M5x0.8')), both = putModifier(
      { ...part, features: [...part.features, { id: 'middle', kind: 'plane', name: 'Middle', metadata: {}, definition: { kind: 'offset', from: { kind: 'face', face: { featureId: part.body!.featureId, face: 'end' } }, offsetMm: -5 } }] },
      { id: 'mirror', kind: 'pattern', name: 'Mirror', metadata: {}, sources: ['hole'], layout: { kind: 'mirror', about: { kind: 'plane', planeId: 'middle' } } });
    const seat = seatDims(countersunk('M5x0.8'))!;
    expect(solidOf(both).volumeMm3).toBeCloseTo(16000 - 2 * frustum(11.2, 5.5, seat.depthMm) - cylinder(5.5, 10 - 2 * seat.depthMm), 2);
  });

  it('says why a seat cannot be cut', () => {
    expect(build(drilled(counterbored('M5x0.8'), 5)).failure?.message).toMatch(/no deeper than its counterbore/);
    expect(build(drilled(counterbored('M8x1.25'), null, 6)).failure?.message).toMatch(/as deep as the part is thick/);
    expect(build(drilled(counterbored('M2x0.4'))).failure?.message).toMatch(/No counterbore is listed/);
  });

  it.each([['counterbore', 5.5], ['counterbore', 8], ['countersink', 5.5], ['countersink', 8]] as const)('says a hole is already there where a %s is added over one Ø%s mm across', (kind, diameterMm) => {
    const standard = kind === 'counterbore' ? counterbored('M5x0.8') : countersunk('M5x0.8'), blank = plate();
    const circled = addPoint(addPoint(newDraft(sketchOf(blank)!), [20, 20], 'circle'), [20 + diameterMm / 2, 20], 'circle').sketch;
    const made = putModifier(finishSketch(blank, circled), {
      id: 'hole', kind: 'hole', name: 'Hole', metadata: {}, face: { featureId: blank.body!.featureId, face: 'end' }, at: [20, 20], diameterMm: 5.5, depthMm: null, standard,
    });
    expect(build(made).failure).toMatchObject({ featureId: 'hole', message: expect.stringMatching(/already a hole/) });
    expect(build(made).failure!.message).not.toMatch(/thick/);
  });

  const added = (part: PartDocument, id: string, face: 'start' | 'end', diameterMm: number, depthMm: number | null, standard?: ScrewHoleStandard, at: [number, number] = [20, 20]): PartDocument =>
    putModifier(part, { id, kind: 'hole', name: id, metadata: {}, face: { featureId: part.body!.featureId, face }, at, diameterMm, depthMm, ...standard && { standard } });

  it.each([['counterbore', 5.5, 20], ['counterbore', 8, 20], ['counterbore', 8, 21], ['countersink', 5.5, 20], ['countersink', 8, 20], ['countersink', 8, 21]] as const)('says a hole is already there where a %s is added over a Ø%s mm hole feature, centered or at %s mm', (kind, diameterMm, x) => {
    const made = added(added(plate(), 'earlier', 'end', diameterMm, null), 'hole', 'end', 5.5, null, kind === 'counterbore' ? counterbored('M5x0.8') : countersunk('M5x0.8'), [x, 20]);
    expect(build(made).failure).toMatchObject({ featureId: 'hole', message: expect.stringMatching(/already a hole/) });
  });

  it.each([['counterbore', 6], ['countersink', 8]] as const)('says the part is too thin for a %s over a recess %s mm deep in the far side', (kind, depthMm) => {
    const far = build(plate()).solid!.faces.find(face => face.normal?.[2] === -1)!, recess = added(plate(), 'recess', 'start', 20, depthMm, undefined, toFaceUV([20, 20, 0], far.normal!));
    expect(solidOf(recess).volumeMm3).toBeCloseTo(16000 - cylinder(20, depthMm), 3);
    const made = added(recess, 'hole', 'end', 5.5, null, kind === 'counterbore' ? counterbored('M5x0.8') : countersunk('M5x0.8'));
    expect(build(made).failure).toMatchObject({ featureId: 'hole', message: expect.stringMatching(/as deep as the part is thick/) });
  });

  it('is refused where it takes the whole of the wall it starts in, though a wall further on is left', () => {
    /** A U with 4 mm ears, or `earMm`, drilled through both from outside one. */
    const fork = (standard: ScrewHoleStandard, earMm: number) => {
      const part = newPart('Fork'), inner = 20 - earMm;
      const points: [number, number][] = [[0, 0], [20, 0], [20, 20], [inner, 20], [inner, 4], [4, 4], [4, 20], [0, 20]];
      const draft = points.reduce((made, uv) => addPoint(made, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XZ')!.id)));
      const sketched = finishSketch(part, closeLoop(draft).sketch), body = extrudeSketch(sketched, sketchOf(sketched)!.id, 20);
      const ear = build(body).solid!.faces.filter(face => face.normal?.[0] === 1).sort((a, b) => b.center[0] - a.center[0])[0];
      const hole: HoleFeature = {
        id: 'hole', kind: 'hole', name: 'Hole', metadata: {}, face: ear.ref, at: [ear.center[1], 13], diameterMm: holeDiameterMm(standard)!, depthMm: null, standard,
      };
      return build(putModifier(body, hole)).failure;
    };
    // 5.4 mm deep for M5 (DIN 974-1), and 2.85 mm for a countersink from 11.2 to 5.5 mm at 90 degrees.
    expect(fork(counterbored('M5x0.8'), 4)?.message).toMatch(/counterbore is as deep as the part is thick/);
    expect(fork(counterbored('M5x0.8'), 6)).toBeNull();
    expect(fork(countersunk('M5x0.8'), 2.5)?.message).toMatch(/countersink is as deep as the part is thick/);
    expect(fork(countersunk('M5x0.8'), 4)).toBeNull();
  });

  it('is refused where a copy of it lands on a thinner part', () => {
    const stepped = (thinMm: number) => {
      const part = newPart('Step');
      // Flat on top, where the holes start, and `thinMm` thick at the far end.
      const points: [number, number][] = [[0, 10], [60, 10], [60, 0], [30, 0], [30, 10 - thinMm], [0, 10 - thinMm]];
      const draft = points.reduce((made, uv) => addPoint(made, uv, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === 'XZ')!.id)));
      const sketched = finishSketch(part, closeLoop(draft).sketch), body = extrudeSketch(sketched, sketchOf(sketched)!.id, 20);
      const flat = build(body).solid!.faces.filter(face => face.normal?.[2] === 1).sort((a, b) => b.center[2] - a.center[2])[0];
      const standard = counterbored('M5x0.8');
      const hole: HoleFeature = {
        id: 'hole', kind: 'hole', name: 'Hole', metadata: {}, face: flat.ref, at: [45, flat.center[1]], diameterMm: holeDiameterMm(standard)!, depthMm: null, standard,
      };
      return build(putModifier(putModifier(body, hole), {
        id: 'pattern', kind: 'pattern', name: 'Pattern', metadata: {}, sources: ['hole'], layout: { kind: 'linear', along: 'x', spacingMm: -30, count: 2 },
      } as ModifierFeature)).failure;
    };
    expect(stepped(4)).toMatchObject({ featureId: 'pattern', message: expect.stringMatching(/as deep as the part is thick/) });
    expect(stepped(6)).toBeNull();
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
