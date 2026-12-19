// @vitest-environment node
/* Lofts, against the real OpenCascade build the app ships. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import loftedFile from '../../tests/fixtures/documents/lofted.mfpart.json';
import { holeCallouts } from '../library/joints';
import { referenceFor } from '../library/standards';
import { openDocument } from '../precision/documentFile';
import { newPart, type LoftFeature, type ModifierFeature, type PartDocument, type PlaneFeature, type SketchFeature } from '../precision/documents';
import { featureName, putBoss, putModifier, removeFeature, replaceSketch } from '../precision/partAuthoring';
import { addPoint, finishSketch, newDraft, newSketch, type DrawTool } from '../precision/sketchDraft';
import { evaluatePart } from './evaluate';
import { faceKey } from './references';
import { kernelPart, type KernelFace, type KernelSolid } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

type Point = [number, number];
/** An XY plane `offsetMm` up, added to the part. */
function raised(part: PartDocument, offsetMm: number): { part: PartDocument; planeId: string } {
  const planeId = crypto.randomUUID();
  const plane: PlaneFeature = { id: planeId, kind: 'plane', name: featureName(part, 'plane'), definition: { kind: 'offset', from: { kind: 'plane', planeId: part.datumPlanes[0].id }, offsetMm }, metadata: {} };
  return { part: putModifier(part, plane), planeId };
}
/** A sketch `z` up: a rectangle from two corners, or circles from a centre and a point on each. */
function profile(part: PartDocument, z: number, tool: DrawTool, ...points: Point[]): { part: PartDocument; id: string } {
  const at = z ? raised(part, z) : { part, planeId: part.datumPlanes[0].id };
  const fresh = newSketch(at.planeId);
  let draft = newDraft({ ...fresh, name: `Profile at ${z}` });
  for (const point of points) draft = addPoint(draft, point, tool);
  return { part: finishSketch(at.part, draft.sketch), id: fresh.id };
}
const square = (part: PartDocument, z: number, half: number) => profile(part, z, 'rectangle', [-half, -half], [half, half]);
const circle = (part: PartDocument, z: number, radius: number) => profile(part, z, 'circle', [0, 0], [radius, 0]);
/** Several profiles, one after another. */
function profiles(...make: ((part: PartDocument) => { part: PartDocument; id: string })[]): { part: PartDocument; ids: string[] } {
  return make.reduce((state, next) => {
    const made = next(state.part);
    return { part: made.part, ids: [...state.ids, made.id] };
  }, { part: newPart('Loft'), ids: [] as string[] });
}
const loft = (part: PartDocument, sketchIds: string[], id: string = crypto.randomUUID()): PartDocument =>
  putBoss(part, { id, kind: 'loft', name: 'Loft', sketchIds, metadata: {} });
const lofts = (part: PartDocument) => part.features.find((item): item is LoftFeature => item.kind === 'loft')!;
type New<K extends ModifierFeature['kind']> = Omit<Extract<ModifierFeature, { kind: K }>, 'id' | 'name' | 'kind' | 'metadata'>;
const add = <K extends ModifierFeature['kind']>(part: PartDocument, kind: K, values: New<K>): PartDocument =>
  putModifier(part, { id: crypto.randomUUID(), kind, name: featureName(part, kind), metadata: {}, ...values } as unknown as ModifierFeature);

const evaluate = (part: PartDocument) => evaluatePart(kernel, kernelPart(part));
function solidOf(part: PartDocument): KernelSolid {
  const { solid, failure } = evaluate(part);
  expect(failure).toBeNull();
  return solid!;
}
const named = (solid: KernelSolid, face: string): KernelFace => {
  const found = solid.faces.find(item => item.ref.face === face);
  expect(found, `no face ${face} among ${solid.faces.map(item => item.ref.face)}`).toBeDefined();
  return found!;
};
const names = (solid: KernelSolid) => solid.faces.map(face => faceKey(face.ref)).sort();

describe('lofts', () => {
  it('builds the saved lofted part, hole and all', () => {
    const solid = solidOf(openDocument(loftedFile).document as PartDocument);
    expect(solid.bounds[1][2]).toBeCloseTo(60);
    expect(named(solid, 'end').center[2]).toBeCloseTo(60);
  });

  it('blends two squares into a frustum with named caps and walls', () => {
    const { part, ids } = profiles(p => square(p, 0, 20), p => square(p, 30, 10));
    const solid = solidOf(loft(part, ids));
    // Frustum: h/3 (A + a + √(Aa)).
    expect(solid.volumeMm3).toBeCloseTo(10 * (1600 + 400 + 800), 3);
    expect(solid.faces).toHaveLength(6);
    expect(named(solid, 'start').center[2]).toBeCloseTo(0);
    expect(named(solid, 'end').center[2]).toBeCloseTo(30);
    // Each wall keeps the name of the side of the first profile it starts from.
    const sketch = part.features.find((item): item is SketchFeature => item.id === ids[0])!;
    for (const line of sketch.entities) {
      if (line.kind !== 'line') continue;
      const [a, b] = [line.start, line.end].map(id => sketch.points.find(point => point.id === id)!.uv);
      const middle: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const wall = named(solid, `side:${line.id}`);
      expect(wall.center[0] * middle[0] + wall.center[1] * middle[1]).toBeGreaterThan(0);
      expect(Math.abs(wall.center[0] * middle[1] - wall.center[1] * middle[0])).toBeLessThan(1e-6);
    }
  });

  it('blends smoothly through every profile, and a square into a circle', () => {
    const smooth = profiles(p => circle(p, 0, 20), p => circle(p, 30, 10), p => circle(p, 60, 15));
    const solid = solidOf(loft(smooth.part, smooth.ids));
    expect(solid.faces).toHaveLength(3);
    expect(solid.bounds[1][2]).toBeCloseTo(60);
    const mixed = profiles(p => square(p, 0, 20), p => circle(p, 40, 12));
    const blended = solidOf(loft(mixed.part, mixed.ids));
    expect(blended.volumeMm3).toBeGreaterThan(Math.PI * 144 * 40);
    expect(blended.volumeMm3).toBeLessThan(1600 * 40);
    expect(new Set(names(blended)).size).toBe(blended.faces.length);
  });

  it('carries the holes of the profiles through, one wall each', () => {
    const ring = (z: number, outer: number, inner: number) => (part: PartDocument) => {
      const made = circle(part, z, outer);
      const sketch = made.part.features.find((item): item is SketchFeature => item.id === made.id)!;
      const center = sketch.points[0].id;
      return { part: replaceSketch(made.part, { ...sketch, entities: [...sketch.entities, { id: `bore-${z}`, kind: 'circle', center, radius: inner }] }), id: made.id };
    };
    const { part, ids } = profiles(ring(0, 20, 15), ring(40, 20, 15));
    const solid = solidOf(loft(part, ids));
    expect(solid.volumeMm3).toBeCloseTo(Math.PI * (400 - 225) * 40, 3);
    expect(solid.faces).toHaveLength(4);
    expect(named(solid, 'side:bore-0').cylinder).toMatchObject({ internal: true, radiusMm: 15 });

    const uneven = profiles(ring(0, 20, 15), p => circle(p, 40, 20));
    expect(evaluate(loft(uneven.part, uneven.ids)).failure?.message).toBe('Every profile needs the same number of holes: Profile at 0 has 1 hole and Profile at 40 has no holes.');
  });

  it('runs each hole to its own place on the next profile, whatever order they were drawn in', () => {
    const bored = (z: number, ...centers: Point[]) => (part: PartDocument) => {
      const made = square(part, z, 30);
      const sketch = made.part.features.find((item): item is SketchFeature => item.id === made.id)!;
      const id = ([u, v]: Point) => `${z}:${u},${v}`;
      return {
        part: replaceSketch(made.part, {
          ...sketch,
          points: [...sketch.points, ...centers.map(uv => ({ id: `center-${id(uv)}`, uv }))],
          entities: [...sketch.entities, ...centers.map(uv => ({ id: `bore-${id(uv)}`, kind: 'circle' as const, center: `center-${id(uv)}`, radius: 3 }))],
        }),
        id: made.id,
      };
    };
    const along = (z: number, ...us: number[]) => bored(z, ...us.map((u): Point => [u, 0]));
    const volume = (...make: Parameters<typeof profiles>) => {
      const { part, ids } = profiles(...make);
      return solidOf(loft(part, ids)).volumeMm3;
    };
    // Holes that shift sideways together keep their area at every height, so the bores take πr²h each.
    const left = (bores: number) => 40 * (3600 - bores * Math.PI * 9);
    expect(volume(along(0, 0, 10), along(40, 8, 18))).toBeCloseTo(left(2), 2);
    expect(volume(along(0, 10, 0), along(40, 8, 18))).toBeCloseTo(left(2), 2);
    expect(volume(along(0, 10, 0), along(40, 18, 8))).toBeCloseTo(left(2), 2);
    expect(volume(along(0, 0, -20, -10), along(20, -12, 8, -2), along(40, 6, -4, 16))).toBeCloseTo(left(3), 2);

    // A quarter turn pairs equally well either way, and still does not follow the drawing order.
    const wall = (...starts: Point[]) => {
      const { part, ids } = profiles(bored(0, ...starts), bored(40, [0, 10], [0, -10]));
      return named(solidOf(loft(part, ids)), 'side:bore-0:10,0').center;
    };
    const [a, b] = [wall([10, 0], [-10, 0]), wall([-10, 0], [10, 0])];
    a.forEach((value, axis) => expect(b[axis]).toBeCloseTo(value, 6));
  });

  it('adds to a solid it touches', () => {
    const { part, ids } = profiles(p => square(p, 0, 20), p => square(p, 10, 20), p => square(p, 30, 10));
    const base = putBoss(part, { id: 'base', kind: 'extrude', name: 'Extrude', sketchId: ids[0], depthMm: 10, metadata: {} });
    const solid = solidOf(loft(base, ids.slice(1)));
    expect(solid.volumeMm3).toBeCloseTo(16000 + 20 / 3 * (1600 + 400 + 800), 3);
  });

  it('keeps later holes and cuts when the loft is edited', () => {
    const made = profiles(p => square(p, 0, 20), p => square(p, 30, 15));
    let part = loft(made.part, made.ids, 'loft');
    const first = solidOf(part);
    part = add(part, 'hole', { face: named(first, 'end').ref, at: [0, 0], diameterMm: 6, depthMm: null });
    // A cut from below, clear of the hole.
    const slot = profile(part, 0, 'rectangle', [8, -3], [14, 3]);
    part = add(slot.part, 'cut', { sketchId: slot.id, depthMm: 5 });
    const before = solidOf(part);
    const wall = names(before).filter(name => name.includes('side:'));

    // A section drawn after the loft joins it in the middle, and its history moves up to suit.
    const middle = square(part, 15, 25);
    part = loft(middle.part, [made.ids[0], middle.id, made.ids[1]], 'loft');
    expect(part.features.findIndex(item => item.id === middle.id)).toBeLessThan(part.features.findIndex(item => item.id === 'loft'));
    const after = solidOf(part);
    expect(after.volumeMm3).toBeGreaterThan(before.volumeMm3);
    expect(names(after).filter(name => name.includes('side:'))).toEqual(wall);

    // Changing a profile's size keeps them too.
    const sketch = part.features.find((item): item is SketchFeature => item.id === made.ids[1])!;
    const wider = replaceSketch(part, { ...sketch, points: sketch.points.map(point => ({ ...point, uv: [point.uv[0] * 1.2, point.uv[1] * 1.2] })) });
    expect(solidOf(wider).volumeMm3).toBeGreaterThan(after.volumeMm3);

    // So does moving the plane the end profile is on.
    const taller = { ...part, features: part.features.map(item => item.kind === 'plane' && item.definition.kind === 'offset' && item.definition.offsetMm === 30
      ? { ...item, definition: { ...item.definition, offsetMm: 45 } } : item) };
    expect(named(solidOf(taller), 'end').center[2]).toBeCloseTo(45);
    expect(lofts(part).sketchIds).toEqual([made.ids[0], middle.id, made.ids[1]]);
  });

  it('takes a counterbore and a countersink in its flat end, with their seats and their size on the drawing', () => {
    const { part, ids } = profiles(p => square(p, 0, 20), p => square(p, 30, 15));
    const body = loft(part, ids);
    const plain = solidOf(body), end = named(plain, 'end').ref;
    const round = (diameter: number, length: number) => Math.PI * diameter ** 2 / 4 * length;
    // ISO 4762 M5: a 10 mm counterbore 5.4 mm deep. ISO 10642 M5: a 90 degree cone 11.2 mm wide. Both over a 5.5 mm hole.
    const bored = add(body, 'hole', { face: end, at: [0, 0], diameterMm: 5.5, depthMm: null, standard: { ...referenceFor('socket-head', 'M5x0.8'), lengthMm: null, fit: 'normal', seat: 'counterbore' } });
    const sunk = add(body, 'hole', { face: end, at: [0, 0], diameterMm: 5.5, depthMm: null, standard: { ...referenceFor('countersunk', 'M5x0.8'), lengthMm: null, fit: 'normal', seat: 'countersink' } });
    const cone = (11.2 - 5.5) / 2;
    const made = solidOf(bored);
    expect(plain.volumeMm3 - made.volumeMm3).toBeCloseTo(round(10, 5.4) + round(5.5, 30 - 5.4), 2);
    expect(plain.volumeMm3 - solidOf(sunk).volumeMm3).toBeCloseTo(Math.PI * cone * (11.2 ** 2 + 11.2 * 5.5 + 5.5 ** 2) / 12 + round(5.5, 30 - cone), 1);
    expect(named(made, 'seat-floor').center[2]).toBeCloseTo(30 - 5.4);
    // The loft's own faces keep their names under the hole.
    expect(names(made)).toEqual(expect.arrayContaining(names(plain)));
    expect(holeCallouts(bored, 'mm')).toEqual(['Ø5.5 THRU, CBORE Ø10 × 5.4 DEEP']);
    expect(holeCallouts(sunk, 'mm')).toEqual(['Ø5.5 THRU, CSK Ø11.2 × 90°']);
  });

  it('can be added to a part that already has a counterbored hole, and keeps the seat', () => {
    const { part, ids } = profiles(p => square(p, 0, 20), p => square(p, 0, 5), p => square(p, -30, 3));
    let base = putBoss(part, { id: 'base', kind: 'extrude', name: 'Extrude', sketchId: ids[0], depthMm: 10, metadata: {} });
    base = add(base, 'hole', { face: named(solidOf(base), 'end').ref, at: [12, 12], diameterMm: 5.5, depthMm: null, standard: { ...referenceFor('socket-head', 'M5x0.8'), lengthMm: null, fit: 'normal', seat: 'counterbore' } });
    const before = solidOf(base), after = solidOf(loft(base, ids.slice(1)));
    expect(after.volumeMm3 - before.volumeMm3).toBeCloseTo(10 * (100 + 36 + 60), 2);
    expect(names(after)).toEqual(expect.arrayContaining(names(before).filter(name => name.includes('seat'))));
    expect(names(after).filter(name => name.includes('seat'))).toHaveLength(2);
  });

  it('keeps a keyway and a ring groove whether the loft is added to the shaft after them or before', () => {
    const { part, ids } = profiles(p => circle(p, 0, 10), p => circle(p, 60, 10), p => circle(p, 80, 5));
    const shaft = putBoss(part, { id: 'base', kind: 'extrude', name: 'Extrude', sketchId: ids[0], depthMm: 60, metadata: {} });
    const face = solidOf(shaft).faces.find(item => item.ref.face.startsWith('side:'))!.ref;
    const seated = (on: PartDocument) => add(
      add(on, 'keyway', { face, atMm: 20, angleDeg: 0, standard: { component: 'key', standard: 'din6885', form: 'B', lengthMm: 25, grade: 'C45+C' } }),
      'ring-groove', { face, atMm: 5, standard: { component: 'retaining-ring', standard: 'din471' } },
    );
    // On a 20 mm shaft, DIN 6885 cuts 6 mm wide to a floor 6.5 mm from the axis and DIN 471 cuts 1.3 mm wide to 19 mm.
    const key = (3 * Math.sqrt(91) + 100 * Math.asin(0.3) - 6.5 * 6) * 25, groove = Math.PI / 4 * (20 ** 2 - 19 ** 2) * 1.3;
    const cone = Math.PI * 20 / 3 * (100 + 25 + 50);
    for (const made of [loft(seated(shaft), ids.slice(1)), seated(loft(shaft, ids.slice(1)))]) {
      const solid = solidOf(made);
      expect(solid.volumeMm3).toBeCloseTo(Math.PI * 100 * 60 + cone - key - groove, 1);
      expect(solid.seats).toHaveLength(2);
    }
  });

  it('refuses profiles that share a plane or come out of order, and says which', () => {
    const flat = profiles(p => square(p, 0, 20), p => square(p, 0, 10));
    expect(evaluate(loft(flat.part, flat.ids)).failure?.message).toBe('Profile at 0 and Profile at 0 are on the same plane. Put each profile on its own plane.');
    const folded = profiles(p => circle(p, 0, 20), p => circle(p, 60, 10), p => circle(p, 30, 15));
    expect(evaluate(loft(folded.part, folded.ids)).failure?.message).toBe('Profile at 30 is out of order. List the profiles as their planes follow one another.');
    // Listed from the top down is in order too.
    expect(solidOf(loft(folded.part, [folded.ids[1], folded.ids[2], folded.ids[0]])).volumeMm3).toBeGreaterThan(0);
  });

  it('takes its profiles with it when it is removed, unless it is the first solid', () => {
    const made = profiles(p => square(p, 0, 20), p => square(p, 10, 20), p => square(p, 30, 10));
    const base = putBoss(made.part, { id: 'base', kind: 'extrude', name: 'Extrude', sketchId: made.ids[0], depthMm: 10, metadata: {} });
    const added = loft(base, made.ids.slice(1), 'loft');
    const removed = removeFeature(added, 'loft');
    expect(removed.features.filter(item => item.kind === 'sketch').map(item => item.id)).toEqual([made.ids[0]]);
    const alone = profiles(p => square(p, 0, 20), p => square(p, 30, 10));
    expect(() => removeFeature(loft(alone.part, alone.ids, 'loft'), 'loft')).toThrow(/Choose/);
  });
});
