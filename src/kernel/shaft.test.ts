// @vitest-environment node
/* Keyways and ring grooves against the real OpenCascade build: what they remove, worked by hand. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { billOfMaterials, bomCsv } from '../library/bom';
import { buildReport, toMarkdown } from '../report/rationale';
import { buyGroups } from '../sourcing/soldAt';
import { insertPart, newAssembly, newPart, type FaceReference, type ModifierFeature, type PartDocument, type SketchFeature } from '../precision/documents';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { draftOf, featureFrom, pickedFace, type FeatureDraft } from '../precision/featureDraft';
import { extrudeSketch, newShaftPart, putModifier, sketchOf } from '../precision/partAuthoring';
import { roundSurfaces } from '../precision/shaftSeat';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { geometryOf } from '../test/drawingParts';
import { evaluatePart } from './evaluate';
import { kernelPart, type KernelSolid } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

const evaluate = (part: PartDocument) => evaluatePart(kernel, kernelPart(part));
function solidOf(part: PartDocument): KernelSolid {
  const { solid, failure } = evaluate(part);
  expect(failure).toBeNull();
  return solid!;
}
/** The shaft's round face, by the name the kernel gives it. */
const surfaceOf = (part: PartDocument): FaceReference => roundSurfaces(solidOf(part), part)[0].ref;
type Keyway = Extract<ModifierFeature, { kind: 'keyway' }>;
type Groove = Extract<ModifierFeature, { kind: 'ring-groove' }>;
const keyway = (part: PartDocument, values: Partial<Keyway> = {}, standard: Partial<Keyway['standard']> = {}) => putModifier(part, {
  id: values.id ?? 'seat', kind: 'keyway', name: 'Keyway 1', face: values.face ?? surfaceOf(part), atMm: 20, angleDeg: 0,
  standard: { component: 'key', standard: 'din6885', form: 'B', lengthMm: 25, grade: 'C45+C', ...standard }, metadata: {}, ...values,
});
const groove = (part: PartDocument, values: Partial<Groove> = {}) => putModifier(part, {
  id: values.id ?? 'groove', kind: 'ring-groove', name: 'Ring groove 1', face: values.face ?? surfaceOf(part), atMm: 1.5,
  standard: { component: 'retaining-ring', standard: 'din471' }, metadata: {}, ...values,
});

/** The area a slot `width` wide cuts from a circle of `radius`, out to or in from a flat floor. */
const half = (radius: number, width: number) => {
  const t = width / 2;
  return t * Math.sqrt(radius ** 2 - t ** 2) + radius ** 2 * Math.asin(t / radius);
};
const resized = (part: PartDocument, diameterMm: number) => editDocument(part, draft => {
  const sketch = draft.features[0] as SketchFeature;
  sketch.entities = sketch.entities.map(entity => entity.kind === 'circle' ? { ...entity, radius: diameterMm / 2 } : entity);
  sketch.dimensions = sketch.dimensions.map(item => item.kind === 'diameter' ? { ...item, valueMm: diameterMm } : item);
});

describe('keyways', () => {
  it('cuts a square-ended seat to the DIN 6885 depth, measured from the end', () => {
    const shaft = newShaftPart('Shaft');
    const solid = solidOf(keyway(shaft));
    const removed = solidOf(shaft).volumeMm3 - solid.volumeMm3;
    // 6 wide, floor 3.5 below the top of a 20 mm shaft, 25 long.
    expect(removed).toBeCloseTo((half(10, 6) - 6.5 * 6) * 25, 2);
    expect(solid.seats).toEqual([{ featureId: 'seat', diameterMm: 20, surfaceLengthMm: expect.closeTo(100, 6), internal: false, faceKey: expect.any(String) }]);
    // The floor faces up, between 20 and 45 mm in from the end at x = 100.
    const floor = solid.faces.find(face => face.ref.featureId === 'seat' && face.normal && face.normal[2] > 0.99)!;
    expect(floor.center[0]).toBeCloseTo(67.5, 6);
    expect(floor.center[2]).toBeCloseTo(6.5, 6);
  });

  it('rounds the ends of a form A seat, and measures from the other end when asked', () => {
    const shaft = newShaftPart('Shaft');
    const square = solidOf(shaft).volumeMm3 - solidOf(keyway(shaft)).volumeMm3;
    const solid = solidOf(keyway(shaft, { fromFarEnd: true }, { form: 'A' }));
    const rounded = solidOf(shaft).volumeMm3 - solid.volumeMm3;
    expect(rounded).toBeLessThan(square);
    expect(rounded).toBeGreaterThan(square * 19 / 25);
    // From x = 0 this time: the floor's middle is 32.5 along.
    expect(solid.faces.find(face => face.ref.featureId === 'seat' && face.normal && face.normal[2] > 0.99)!.center[0]).toBeCloseTo(32.5, 6);
  });

  it('follows the shaft when its diameter changes', () => {
    const made = keyway(newShaftPart('Shaft'));
    const wider = resized(made, 30);
    expect(solidOf(resized(newShaftPart('Shaft'), 30)).volumeMm3 - solidOf(wider).volumeMm3).toBeCloseTo((half(15, 8) - 11 * 8) * 25, 2);
  });

  it('is cut through in the drawing of its shaft', () => {
    const shaft = newShaftPart('Shaft');
    expect(geometryOf(kernel, shaft).section).toBeNull();
    expect(geometryOf(kernel, keyway(shaft)).section).not.toBeNull();
  });

  it('says why a seat cannot be cut', () => {
    const shaft = newShaftPart('Shaft');
    expect(evaluate(keyway(shaft, { atMm: 90 })).failure?.message).toBe('The keyway ends 115 mm along a surface that is 100 mm long. Shorten the key or move it toward the end.');
    expect(evaluate(keyway(shaft, {}, { form: 'A', lengthMm: 6 })).failure?.message).toBe('A form A key is longer than it is wide: this one is 6 mm wide.');
    expect(evaluate(keyway(resized(shaft, 5))).failure?.message).toContain('DIN 6885 has no key for a 5 mm diameter');
  });

  it('broaches a hub keyseat the length of a bore', () => {
    const blank = newPart('Hub');
    const plane = blank.datumPlanes[0].id;
    const circle = addPoint(addPoint(newDraft(newSketch(plane)), [0, 0], 'circle'), [20, 0], 'circle');
    const sketched = finishSketch(blank, circle.sketch);
    const disc = extrudeSketch(sketched, sketchOf(sketched)!.id, 15);
    const bored = putModifier(disc, {
      id: 'bore', kind: 'hole', name: 'Hole 1', face: solidOf(disc).faces.find(face => face.normal?.[2] === 1)!.ref, at: [0, 0], diameterMm: 20, depthMm: null, metadata: {},
    });
    const bore = roundSurfaces(solidOf(bored), bored).find(item => item.cylinder.internal)!.ref;
    const hub = keyway(bored, { face: bore, bore: true, atMm: 0 }, { lengthMm: 15 });
    const solid = solidOf(hub);
    // Floor 2.8 beyond the bore, the whole 15 mm of it.
    expect(solidOf(bored).volumeMm3 - solid.volumeMm3).toBeCloseTo((12.8 * 6 - half(10, 6)) * 15, 2);
    expect(solid.seats![0]).toMatchObject({ internal: true, diameterMm: 20, surfaceLengthMm: expect.closeTo(15, 6) });
    expect(openDocument(saveDocument(hub)).document).toEqual(hub);
  });
});

describe('retaining ring grooves', () => {
  it('turns the DIN 471 groove at the margin asked for', () => {
    const shaft = newShaftPart('Shaft');
    const solid = solidOf(groove(shaft));
    expect(solidOf(shaft).volumeMm3 - solid.volumeMm3).toBeCloseTo(Math.PI * (10 ** 2 - 9.5 ** 2) * 1.3, 3);
    expect(solid.seats![0]).toMatchObject({ diameterMm: 20, internal: false });
    // 1.5 in from the end at x = 100, then 1.3 wide.
    const walls = solid.faces.filter(face => face.ref.featureId === 'groove' && face.normal).map(face => face.center[0]).sort((a, b) => a - b);
    expect(walls[0]).toBeCloseTo(97.2, 6);
    expect(walls[1]).toBeCloseTo(98.5, 6);
  });

  it('leaves the split shaft one surface for the next cut', () => {
    const shaft = groove(newShaftPart('Shaft'), { atMm: 10 });
    const surfaces = roundSurfaces(solidOf(shaft), shaft);
    expect(surfaces).toHaveLength(1);
    expect(surfaces[0].cylinder.toMm - surfaces[0].cylinder.fromMm).toBeCloseTo(100, 6);
    const both = keyway(shaft, { face: surfaces[0].ref, atMm: 30 });
    expect(solidOf(both).seats!.map(seat => seat.featureId)).toEqual(['groove', 'seat']);
    expect(solidOf(groove(both, { id: 'second', face: surfaces[0].ref, atMm: 1.5, fromFarEnd: true })).seats).toHaveLength(3);
  });

  it('says why a groove cannot be cut', () => {
    const shaft = newShaftPart('Shaft');
    expect(evaluate(groove(resized(shaft, 23))).failure?.message).toBe('DIN 471 has no ring for a 23 mm shaft in this table. The nearest sizes are 22 mm and 24 mm.');
    expect(evaluate(groove(shaft, { atMm: 99.5 })).failure?.message).toContain('The groove ends 100.8 mm');
  });
});

describe('the panel', () => {
  it('fills the standard sizes in from the shaft that is picked', () => {
    const shaft = newShaftPart('Shaft');
    const solid = solidOf(shaft);
    const face = solid.faces.find(item => item.cylinder)!;
    const make = (kind: 'keyway' | 'ring-groove') => {
      const picked = pickedFace(draftOf(kind, shaft, undefined, 'mm'), shaft, solid, face, 'mm') as { draft: FeatureDraft };
      return featureFrom(picked.draft, shaft, 'mm', new Map());
    };
    expect(make('keyway')).toMatchObject({ kind: 'keyway', name: 'Keyway 1', atMm: 3, angleDeg: 0, standard: { standard: 'din6885', form: 'A', lengthMm: 28, grade: 'C45+C' } });
    expect(make('keyway')).not.toHaveProperty('check');
    expect(make('keyway')).not.toHaveProperty('bore');
    expect(make('ring-groove')).toMatchObject({ kind: 'ring-groove', name: 'Ring groove 1', atMm: 1.5 });
  });

  it('keeps the standard sizes exact in an inch document', () => {
    const shaft = resized(newShaftPart('Shaft'), 25);
    const solid = solidOf(shaft), face = solid.faces.find(item => item.cylinder)!;
    const groove = pickedFace(draftOf('ring-groove', shaft, undefined, 'in'), shaft, solid, face, 'in') as { draft: FeatureDraft };
    expect(groove.draft).toMatchObject({ at: '0.0669' });
    expect(featureFrom(groove.draft, shaft, 'in', new Map())).toMatchObject({ atMm: 1.7 });
    const key = { ...draftOf('keyway', shaft, undefined, 'in'), keyStandard: 'din6885', length: '1.1024' } as FeatureDraft;
    const picked = pickedFace(key, shaft, solid, face, 'in') as { draft: FeatureDraft };
    expect(featureFrom(picked.draft, shaft, 'in', new Map())).toMatchObject({ standard: { lengthMm: 28 } });
  });
});

it('buys one key for each shaft keyway and one ring for each groove', () => {
  const shaft = groove(keyway(newShaftPart('Shaft')));
  const assembly = insertPart(insertPart(newAssembly('Drive'), shaft), shaft);
  const built = (part: PartDocument) => ({ solid: solidOf(part), revision: 'one' });
  const bought = billOfMaterials(assembly, undefined, built).lines.filter(line => line.kind === 'standard');
  expect(bought.map(line => [line.quantity, line.name, line.category])).toEqual([
    [2, '6 × 6 × 25 parallel key, DIN 6885 form B', 'key'],
    [2, 'DIN 471 - 20 × 1.2 retaining ring', 'retaining-ring'],
  ]);
  expect(bomCsv(billOfMaterials(assembly, undefined, built))).toContain('6 × 6 × 25 parallel key');
  expect(buyGroups(bought).map(group => [group.label, group.pieces])).toEqual([['Parallel keys', 2], ['Retaining rings', 2]]);
  const report = toMarkdown(buildReport({ project: 'Arm', purpose: '', accepted: [], standards: [], documents: [assembly], date: '2026-12-19', facesOf: () => ({ faces: [], known: { building: true } }), rebuilt: built }));
  expect(report).toContain('DIN 471 - 20 × 1.2 retaining ring');
  expect(report).toContain('Judged with its shaft');
  // Not built yet, the line is there and says its size is the shaft's to give.
  expect(billOfMaterials(assembly).lines.find(line => line.category === 'key')!.designation).toContain('sized by its shaft');
});
