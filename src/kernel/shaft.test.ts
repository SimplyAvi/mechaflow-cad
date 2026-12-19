// @vitest-environment node
/* Keyways and ring grooves against the real OpenCascade build: what they remove, worked by hand. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { METRIC } from '../units/units';
import { billOfMaterials, bomCsv } from '../library/bom';
import { sharedView } from '../library/view';
import { buildReport, toMarkdown } from '../report/rationale';
import { buyGroups } from '../sourcing/soldAt';
import { insertPart, newAssembly, newPart, type FaceReference, type ModifierFeature, type PartDocument, type SketchFeature } from '../precision/documents';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { draftOf, featureFrom, pickedFace, type FeatureDraft } from '../precision/featureDraft';
import { extrudeSketch, newShaftPart, putModifier, sketchOf } from '../precision/partAuthoring';
import { roundSurfaces } from '../precision/shaftSeat';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { add, extruded, geometryOf } from '../test/drawingParts';
import { faceKey, toFaceUV } from './references';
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
const spans = (...ends: [number, number][]) => ends.map(([from, to]) => ({ fromMm: expect.closeTo(from, 6), toMm: expect.closeTo(to, 6) }));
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
    expect(solid.seats).toEqual([{ featureId: 'seat', diameterMm: 20, material: [{ fromMm: expect.closeTo(0, 6), toMm: expect.closeTo(100, 6) }], internal: false, faceKey: expect.any(String) }]);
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

  const boredHub = () => {
    const blank = newPart('Hub');
    const plane = blank.datumPlanes[0].id;
    const circle = addPoint(addPoint(newDraft(newSketch(plane)), [0, 0], 'circle'), [20, 0], 'circle');
    const sketched = finishSketch(blank, circle.sketch);
    const disc = extrudeSketch(sketched, sketchOf(sketched)!.id, 15);
    const bored = putModifier(disc, {
      id: 'bore', kind: 'hole', name: 'Hole 1', face: solidOf(disc).faces.find(face => face.normal?.[2] === 1)!.ref, at: [0, 0], diameterMm: 20, depthMm: null, metadata: {},
    });
    return { bored, bore: roundSurfaces(solidOf(bored), bored).find(item => item.cylinder.internal)!.ref };
  };

  it('broaches a hub keyseat the length of a bore', () => {
    const { bored, bore } = boredHub();
    const hub = keyway(bored, { face: bore, bore: true, atMm: 0 }, { lengthMm: 15 });
    const solid = solidOf(hub);
    // Floor 2.8 beyond the bore, the whole 15 mm of it.
    expect(solidOf(bored).volumeMm3 - solid.volumeMm3).toBeCloseTo((12.8 * 6 - half(10, 6)) * 15, 2);
    expect(solid.seats![0]).toMatchObject({ internal: true, diameterMm: 20, material: [{ fromMm: expect.closeTo(0, 6), toMm: expect.closeTo(15, 6) }] });
    expect(openDocument(saveDocument(hub)).document).toEqual(hub);
  });

  it('cuts a second keyseat in a hub, whichever way round the first is', () => {
    const { bored, bore } = boredHub();
    for (const angleDeg of [90, 180]) {
      const one = keyway(bored, { face: bore, bore: true, atMm: 0, angleDeg }, { lengthMm: 15 });
      const two = keyway(one, { id: 'second', face: bore, bore: true, atMm: 0, angleDeg: 0 }, { lengthMm: 15 });
      expect(solidOf(bored).volumeMm3 - solidOf(two).volumeMm3).toBeCloseTo(2 * (12.8 * 6 - half(10, 6)) * 15, 2);
    }
  });

  it('takes a second cut in a shaft keyed from end to end', () => {
    const shaft = newShaftPart('Shaft'), face = surfaceOf(shaft);
    const keyed = keyway(shaft, { face, atMm: 0, angleDeg: 180 }, { lengthMm: 100 });
    const twice = keyway(keyed, { id: 'second', face }, {});
    expect(solidOf(shaft).volumeMm3 - solidOf(twice).volumeMm3).toBeCloseTo((half(10, 6) - 6.5 * 6) * 125, 2);
    const ringed = solidOf(groove(keyway(shaft, { face, atMm: 0, angleDeg: 45 }, { lengthMm: 100 }), { face, atMm: 10 }));
    expect(ringed.seats!.find(seat => seat.featureId === 'seat')!.material).toEqual(spans([0, 10], [11.3, 100]));
  });

  it('still refuses the rounded corners of a block, which make no shaft', () => {
    const block = extruded('Block', { rectangle: [40, 40] }, 30), edges = solidOf(block).edges.filter(edge => Math.abs(edge.midpoint[2] - 15) < 1e-6).map(edge => edge.ref);
    expect(edges).toHaveLength(4);
    const rounded = add(block, 'fillet', { edges, radiusMm: 10 });
    const corner = solidOf(rounded).faces.find(face => face.cylinder)!.ref;
    expect(evaluate(keyway(rounded, { face: corner, atMm: 2 })).failure?.message).toBe('This goes on a round shaft or bore.');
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
    const all = groove(both, { id: 'second', face: surfaces[0].ref, atMm: 1.5, fromFarEnd: true }), solid = solidOf(all);
    expect(solid.seats).toHaveLength(3);
    expect(solid.seats!.find(seat => seat.featureId === 'seat')!.material).toEqual(spans([0, 10], [11.3, 97.2], [98.5, 100]));
    expect(roundSurfaces(solid, all)).toHaveLength(1);
  });

  it('shares a shaft with a seal groove', () => {
    const shaft = newShaftPart('Shaft');
    const sealed = putModifier(shaft, {
      id: 'seal', kind: 'seal-groove', name: 'Seal groove 1', face: surfaceOf(shaft), seal: { series: 'metric', crossSectionMm: 2.65, insideDiameterMm: 15 },
      placement: { on: 'round', offsetMm: 30 }, metadata: {},
    });
    const solid = solidOf(sealed), [surface, ...others] = roundSurfaces(solid, sealed);
    // The floor of the seal groove is no shaft to key or groove, and the shaft either side of it is one surface.
    expect(others).toEqual([]);
    expect(surface.cylinder.toMm - surface.cylinder.fromMm).toBeCloseTo(100, 6);
    const floor = solid.faces.find(face => face.ref.featureId === 'seal' && face.cylinder)!;
    for (const kind of ['keyway', 'ring-groove'] as const) {
      expect(pickedFace(draftOf(kind, sealed, undefined, 'mm'), sealed, solid, floor, 'mm')).toEqual({ problem: 'Click the round surface of the shaft or bore itself.' });
    }
    // A ring groove clear of the seal leaves it whole; one that reaches into it is reported.
    const centre = floor.cylinder!, middle = centre.point[0] + centre.direction[0] * (centre.fromMm + centre.toMm) / 2;
    expect(solidOf(groove(sealed, { face: surface.ref })).brokenGrooves).toEqual([]);
    const across = solidOf(groove(sealed, { face: surface.ref, atMm: 100 - middle - 2.5 }));
    expect(across.brokenGrooves).toEqual([{ featureId: 'seal', brokenBy: 'groove' }]);
  });

  it('takes a key and a third groove between two end grooves', () => {
    const shaft = newShaftPart('Shaft'), face = surfaceOf(shaft);
    const ringed = groove(groove(shaft, { face }), { id: 'far', face, fromFarEnd: true });
    const solid = solidOf(ringed), [surface, ...others] = roundSurfaces(solid, ringed);
    expect(others).toEqual([]);
    expect(surface.ref).toEqual(face);
    const keyed = solidOf(keyway(ringed, { face: surface.ref }));
    expect(solid.volumeMm3 - keyed.volumeMm3).toBeCloseTo((half(10, 6) - 6.5 * 6) * 25, 2);
    const third = solidOf(groove(ringed, { id: 'third', face: surface.ref, atMm: 50 }));
    expect(solidOf(shaft).volumeMm3 - third.volumeMm3).toBeCloseTo(3 * Math.PI * (10 ** 2 - 9.5 ** 2) * 1.3, 3);
  });

  it('says why a groove cannot be cut', () => {
    const shaft = newShaftPart('Shaft');
    expect(evaluate(groove(resized(shaft, 23))).failure?.message).toBe('DIN 471 has no ring for a 23 mm shaft in this table. The nearest sizes are 22 mm and 24 mm.');
    expect(evaluate(groove(shaft, { atMm: 99.5 })).failure?.message).toContain('The groove ends 100.8 mm');
  });
});

describe('a round surface with a gap in it', () => {
  const checked = (part: PartDocument) => runChecks({
    document: part, units: METRIC, library: sharedView, rebuilt: item => ({ solid: evaluate(item).solid!, revision: 'one' }),
    safetyFactor: { value: 1, basis: 'set' }, stated: new Map(), facesOf: () => ({ faces: [], solid: null, known: { building: true } }),
    solvedRun: () => undefined, parts: [{ part, instanceId: null }], partChecks: new Map(), unchosen: 0,
  }).checks;
  const entry = (part: PartDocument) => checked(part).find(check => check.id.startsWith('shaft-loads:') && check.id.endsWith(':seat') || check.id.endsWith(':second'));
  const row = (part: PartDocument, name: string) => entry(part)!.figures!.rows.find(item => item.name === name)!;
  const bored = (part: PartDocument) => {
    const face = solidOf(part).faces.filter(item => item.normal && item.normal[0] > 0.99).sort((a, b) => b.center[0] - a.center[0])[0];
    return add(part, 'hole', { id: 'bore', face: face.ref, at: toFaceUV([50, face.center[1], 40], face.normal!), diameterMm: 20, depthMm: null });
  };
  // Two ears 10 mm thick, 30 mm apart, one 20 mm bore through both.
  const ears = () => bored(extruded('Hinge', { loop: [[0, 0], [50, 0], [50, 60], [40, 60], [40, 20], [10, 20], [10, 60], [0, 60]] }, 40, 'XZ'));
  const bore: FaceReference = { featureId: 'bore', face: 'wall' };
  const hubKey = (part: PartDocument, lengthMm: number) => keyway(part, { face: bore, bore: true, atMm: 0, check: { torqueNm: 150, strengthMpa: 250 } }, { lengthMm });

  it('judges a key through two ears over the ears', () => {
    // 2.5 mm of key on 20 mm of ear at 250 MPa and a 10 mm radius: 125 N·m. Over the whole 50 mm it would be 312.5.
    const hinge = hubKey(ears(), 50);
    expect(entry(hinge)).toMatchObject({ state: 'fail' });
    expect(row(hinge, 'Hub keyseat bearing').share).toBeCloseTo(150 / 125, 6);
    // 25 mm of key cannot reach both ears: 62.5 N·m on one.
    expect(row(hubKey(ears(), 25), 'Hub keyseat bearing').share).toBeCloseTo(150 / 62.5, 6);
  });

  it('judges it the same when the gap is cut after the keyway', () => {
    const block = hubKey(bored(extruded('Hinge', { rectangle: [50, 60] }, 40, 'XZ')), 50);
    const corners = [[10, 20], [40, 60]] as [number, number][];
    const sketched = finishSketch(block, corners.reduce((draft, uv) => addPoint(draft, uv, 'rectangle'), newDraft(newSketch(block.datumPlanes.find(item => item.plane === 'XZ')!.id))).sketch);
    const slotted = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
    expect(row(block, 'Hub keyseat bearing').share).toBeCloseTo(150 / 312.5, 6);
    expect(row(slotted, 'Hub keyseat bearing').share).toBeCloseTo(150 / 125, 6);
  });

  it('starts a key no longer than one ear can use', () => {
    const part = ears(), solid = solidOf(part), face = solid.faces.find(item => item.ref.featureId === 'bore' && item.cylinder)!;
    const picked = pickedFace(draftOf('keyway', part, undefined, 'mm'), part, solid, face, 'mm');
    // 10 mm straight and two 3 mm rounded ends.
    expect(picked).toMatchObject({ draft: { bore: true, length: '16' } });
  });

  it('leaves the width of a ring groove out of the key that crosses it', () => {
    const check = { torqueNm: 100 }, shaft = newShaftPart('Shaft'), face = surfaceOf(shaft);
    // 25 mm of square key from 20, less the 1.3 mm groove at 30: 23.7 mm in shear at 0.577 of 565 MPa.
    const limit = 0.577 * 565 * 6 * 23.7 * 10 / 1000;
    expect(row(keyway(groove(shaft, { atMm: 30 }), { face, check }), 'Key shear').share).toBeCloseTo(100 / limit, 6);
    expect(row(groove(keyway(shaft, { face, check }), { face, atMm: 30 }), 'Key shear').share).toBeCloseTo(100 / limit, 6);
  });

  it('judges a key the same with a ring at each end of its shaft', () => {
    const shaft = newShaftPart('Shaft'), face = surfaceOf(shaft);
    const keyed = keyway(shaft, { face, check: { torqueNm: 40 } }, { form: 'A', lengthMm: 28 });
    const ringed = groove(groove(keyed, { face }), { id: 'far', face, fromFarEnd: true });
    // 28 mm less two 3 mm rounded ends: 22 mm in shear at 0.577 of 565 MPa.
    const share = 40 / (0.577 * 565 * 6 * 22 * 10 / 1000);
    for (const part of [keyed, ringed]) {
      expect(entry(part)).toMatchObject({ state: 'pass' });
      expect(row(part, 'Key shear').share).toBeCloseTo(share, 6);
    }
  });

  it('shows each cut by a face the finished solid has', () => {
    const shaft = newShaftPart('Shaft'), face = surfaceOf(shaft), axialN = 100;
    const ringed = groove(shaft, { face, check: { axialN, abutment: 'sharp' } });
    const keyed = groove(groove(keyway(shaft, { face, check: { torqueNm: 40 } }), { face }), { id: 'far', face, fromFarEnd: true });
    const full = keyway(shaft, { face, atMm: 0, angleDeg: 180, check: { torqueNm: 40 } }, { lengthMm: 100 });
    for (const part of [ringed, keyed, full]) {
      const solid = solidOf(part);
      for (const seat of solid.seats!) expect(solid.faces.find(item => faceKey(item.ref) === seat.faceKey)?.ref.featureId).toBe(seat.featureId);
    }
    // The floor of a keyseat 20 to 45 mm in from the end at x = 100, 6.5 up from the axis.
    const solid = solidOf(keyed), floor = solid.faces.find(item => faceKey(item.ref) === solid.seats!.find(seat => seat.featureId === 'seat')!.faceKey)!;
    [67.5, 0, 6.5].forEach((value, i) => expect(floor.center[i]).toBeCloseTo(value, 6));
    const hub = hubKey(ears(), 50), hinge = solidOf(hub);
    expect(hinge.faces.find(item => faceKey(item.ref) === hinge.seats![0].faceKey)?.ref.featureId).toBe('seat');
  });

  it('shows a cut that is not built by the shaft it was placed on', () => {
    const shaft = newShaftPart('Shaft'), face = surfaceOf(shaft);
    const part = keyway(groove(shaft, { face }), { face, atMm: 90, check: { torqueNm: 40 } });
    const { solid, failure } = evaluate(part), row = entry(part)!;
    expect(failure?.featureId).toBe('seat');
    expect(row.state).toBe('not-checked');
    const { faceKey: shown } = row.show as { faceKey: string };
    expect(solid!.faces.find(item => faceKey(item.ref) === shown)?.cylinder).toMatchObject({ radiusMm: 10 });
  });

  it('asks for the edge margin beside an earlier groove too', () => {
    const second = (atMm: number) => {
      const shaft = groove(newShaftPart('Shaft'), { atMm: 10 });
      return entry(groove(shaft, { id: 'second', face: surfaceOf(shaft), atMm }));
    };
    // The first ends at 11.3. DIN 471 asks for 1.5 mm on a 20 mm shaft: 12 leaves 0.7, 12.8 leaves it all.
    expect(second(12)).toMatchObject({ state: 'fail', why: expect.stringContaining('0.7 mm from the next gap') });
    expect(second(7.5)).toMatchObject({ state: 'fail', why: expect.stringContaining('1.2 mm from the next gap') });
    expect(second(12.8)).toBeUndefined();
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
