// @vitest-environment node
/* Planes, mirrors, patterns, polygons and threads against the real OpenCascade build. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import referenced from '../../tests/fixtures/documents/referenced.mfpart.json';
import { holesOf } from '../library/fasteners';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newPart, type ModifierFeature, type PartDocument, type PatternLayout, type PlaneDefinition } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { extrudeSketch, featureName, putModifier, removeFeature, sketchOf } from '../precision/partAuthoring';
import { addPoint, finishSketch, newDraft, newSketch, type DrawTool, type PolygonShape } from '../precision/sketchDraft';
import { toolCount } from '../precision/patterns';
import { normalFrame } from '../precision/planes';
import { portFrame } from '../precision/portFrames';
import { loadSketchSolver } from '../precision/sketchSolver';
import { fittingThreads, tapDrillMm, threadFits, threadSize, threadSizes } from '../precision/threads';
import { evaluatePart } from './evaluate';
import { faceKey } from './references';
import { kernelPart, type KernelFace, type KernelSolid } from './types';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

type Point = [number, number];
const datum = (part: PartDocument, name: 'XY' | 'XZ' | 'YZ') => part.datumPlanes.find(item => item.plane === name)!.id;
const drawn = (planeId: string, points: Point[], tool: DrawTool, polygon?: PolygonShape) =>
  points.reduce((draft, uv) => addPoint(draft, uv, tool, polygon), newDraft(newSketch(planeId)));
const add = (part: PartDocument, kind: ModifierFeature['kind'], values: object, id: string = crypto.randomUUID()): PartDocument =>
  putModifier(part, { id, kind, name: featureName(part, kind), metadata: {}, ...values } as ModifierFeature);
const plane = (part: PartDocument, definition: PlaneDefinition, id = 'plane') =>
  putModifier(part, { id, kind: 'plane', name: featureName(part, 'plane'), definition, metadata: {} });

/** An 80 × 40 × 10 plate with a corner at the origin. */
function plate(): PartDocument {
  const part = newPart('Plate');
  const sketched = finishSketch(part, drawn(datum(part, 'XY'), [[0, 0], [80, 40]], 'rectangle').sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
}
const evaluate = (part: PartDocument) => evaluatePart(kernel, kernelPart(part));
function solidOf(part: PartDocument): KernelSolid {
  const { solid, failure } = evaluate(part);
  expect(failure).toBeNull();
  return solid!;
}
const faceAlong = (solid: KernelSolid, normal: Vec3): KernelFace => {
  const found = solid.faces.filter(face => face.normal?.every((value, i) => Math.abs(value - normal[i]) < 1e-9));
  expect(found).toHaveLength(1);
  return found[0];
};
/** The plate with a 4 mm through hole at (10, 10), feature id "hole". */
function drilled(diameterMm = 4, at: Point = [10, 10], depthMm: number | null = null): PartDocument {
  const part = plate();
  return add(part, 'hole', { face: faceAlong(solidOf(part), [0, 0, 1]).ref, at, diameterMm, depthMm }, 'hole');
}
const pattern = (part: PartDocument, layout: PatternLayout, sources = ['hole'], id = 'pattern') =>
  putModifier(part, { id, kind: 'pattern', name: featureName(part, layout.kind), metadata: {}, sources, layout });
const walls = (solid: KernelSolid) => solid.faces.filter(face => face.cylinder);
/** Where each round face's axis crosses the XY plane. */
const centres = (solid: KernelSolid) => walls(solid).map(face => face.cylinder!.point.slice(0, 2).map(value => Math.round(value * 1e6) / 1e6 + 0))
  .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const circle = (d: number) => Math.PI * d * d / 4;
const reopened = (part: PartDocument) => openDocument(JSON.parse(JSON.stringify(saveDocument(part)))).document as PartDocument;

it('builds the fixture the backend reads', () => {
  const part = openDocument(referenced).document as PartDocument;
  const solid = solidOf(part);
  expect(solid.threads).toMatchObject([{ featureId: 'thread', majorMm: 5, lengthMm: 6 }]);
  // The hole and its five copies; the slot, its mirror and its turned copy.
  expect(walls(solid)).toHaveLength(9);
});

describe('planes of the user’s own', () => {
  it('offsets from a datum plane and takes a sketch that cuts back toward the solid', () => {
    const base = plate();
    const raised = plane(base, { kind: 'offset', from: { kind: 'plane', planeId: datum(base, 'XY') }, offsetMm: 10 });
    expect(evaluate(raised).planes.plane).toMatchObject({ origin: [0, 0, 10], n: [0, 0, 1] });
    const sketched = finishSketch(raised, drawn('plane', [[20, 10], [40, 30]], 'rectangle').sketch);
    const cut = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: 4, reversed: true });
    expect(solidOf(cut).volumeMm3).toBeCloseTo(80 * 40 * 10 - 20 * 20 * 4, 6);
    // The other way, it would be cutting air.
    const away = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: 4 });
    expect(evaluate(away).failure?.message).toMatch(/does not reach into the solid/);
    expect(reopened(cut)).toEqual(cut);
  });

  it('offsets from a face, and follows it when the depth changes', () => {
    const base = plate();
    const made = plane(base, { kind: 'offset', from: { kind: 'face', face: faceAlong(solidOf(base), [0, 0, 1]).ref }, offsetMm: -3 });
    expect(evaluate(made).planes.plane).toMatchObject({ origin: [0, 0, 7], n: [0, 0, 1] });
    const deeper = { ...made, features: made.features.map(item => item.kind === 'extrude' ? { ...item, depthMm: 25 } : item) };
    expect(evaluate(deeper).planes.plane).toMatchObject({ origin: [0, 0, 22] });
  });

  it('draws the sketch of a plane on a back face unmirrored', () => {
    const base = plate();
    const made = plane(base, { kind: 'offset', from: { kind: 'face', face: faceAlong(solidOf(base), [0, 1, 0]).ref }, offsetMm: 0 });
    // Seen from behind, U runs toward -X and V up.
    expect(evaluate(made).planes.plane).toMatchObject({ u: [-1, 0, 0], v: [0, 0, 1], n: [0, 1, 0] });
  });

  it('goes through three corners of the solid', () => {
    const base = plate();
    const corners = solidOf(base).corners;
    const at = (point: Vec3) => {
      const found = corners.find(corner => corner.point.every((value, i) => Math.abs(value - point[i]) < 1e-6))!;
      return { kind: 'corner' as const, faces: found.faces, index: found.index };
    };
    const slanted = plane(base, { kind: 'points', points: [at([0, 0, 10]), at([0, 40, 10]), at([80, 0, 0])] });
    const frame = evaluate(slanted).planes.plane;
    const height = Math.hypot(1, 8);
    frame.n.forEach((value, i) => expect(value).toBeCloseTo([1 / height, 0, 8 / height][i], 9));
    const inLine = plane(base, { kind: 'points', points: [at([0, 0, 0]), at([80, 0, 0]), at([0, 0, 0])] });
    expect(evaluate(inLine).failure?.message).toMatch(/straight line/);
  });

  it('keeps a plane while something is built on it, and refuses a plane offset from a curved face', () => {
    const part = drilled();
    const wall = walls(solidOf(part))[0].ref;
    expect(evaluate(plane(part, { kind: 'offset', from: { kind: 'face', face: wall }, offsetMm: 1 })).failure?.message).toBe('A plane is offset from a flat face.');
    const raised = plane(part, { kind: 'offset', from: { kind: 'plane', planeId: datum(part, 'XY') }, offsetMm: 20 });
    const sketched = finishSketch(raised, drawn('plane', [[0, 0], [5, 5]], 'rectangle').sketch);
    expect(() => removeFeature(sketched, 'plane')).toThrow(/Remove .* first: it is built on Plane 1/);
    expect(removeFeature(raised, 'plane').features).toEqual(part.features);
  });

  it('finds the holes and caps of a part extruded from a plane of its own', () => {
    const base = newPart('Raised plate');
    const raised = plane(base, { kind: 'offset', from: { kind: 'plane', planeId: datum(base, 'XY') }, offsetMm: 10 });
    const sketched = finishSketch(raised, drawn('plane', [[0, 0], [80, 40]], 'rectangle').sketch);
    const extruded = extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
    const top = faceAlong(solidOf(extruded), [0, 0, 1]).ref;
    expect(top.face).toBe('end');
    const part = add(extruded, 'hole', { face: top, at: [10, 10], diameterMm: 4, depthMm: null }, 'hole');
    // The plate spans z = 10 to 20, so the hole runs up from (10, 10, 10).
    expect(holesOf(part)).toEqual([{ from: [10, 10, 10], axis: [0, 0, 1], lengthMm: 10, diameterMm: 4, ref: { kind: 'hole', featureId: 'hole' } }]);
    const port = { id: 'port', name: 'Port', kind: 'electrical' as const, pins: [], face: top, metadata: {}, frame: { originMm: [20, 20, 20] as Vec3, zAxis: [0, 0, 1] as Vec3, xAxis: [1, 0, 0] as Vec3 } };
    const taller = { ...part, features: part.features.map(item => item.kind === 'extrude' ? { ...item, depthMm: 15 } : item) };
    expect(portFrame(taller, port)).toMatchObject({ originMm: [20, 20, 25], zAxis: [0, 0, 1] });
  });
});

describe('mirrors and patterns', () => {
  const hole = circle(4) * 10;

  it('repeats a hole along two directions', () => {
    const made = pattern(drilled(), { kind: 'linear', along: 'x', spacingMm: 20, count: 4, second: { along: 'y', spacingMm: 20, count: 2 } });
    const solid = solidOf(made);
    expect(solid.volumeMm3).toBeCloseTo(32000 - 8 * hole, 4);
    expect(centres(solid)).toEqual([[10, 10], [10, 30], [30, 10], [30, 30], [50, 10], [50, 30], [70, 10], [70, 30]]);
    // Every copy's faces are its own, named after it and what it copies.
    expect(new Set(solid.faces.map(face => faceKey(face.ref))).size).toBe(solid.faces.length);
    expect(walls(solid).map(face => face.ref.face)).toContain('wall@1.hole');
    expect(reopened(made)).toEqual(made);
  });

  it('tells the material side of every pocket edge, with work in proportion to the edges', () => {
    const base = plate();
    const sketched = finishSketch(base, drawn(datum(base, 'XY'), [[2, 2], [4, 4]], 'rectangle').sketch);
    const pocket = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null }, 'pocket');
    const measure = (count: number) => {
      const made = pattern(pocket, { kind: 'linear', along: 'x', spacingMm: 4, count, second: { along: 'y', spacingMm: 4, count: 4 } }, ['pocket']);
      const reads = vi.spyOn(kernel, 'getSubShapes');
      const solid = solidOf(made);
      const edgeHandles = reads.mock.results.reduce((sum, result, i) => sum + (reads.mock.calls[i][1] === 'edge' ? (result.value as unknown[]).length : 0), 0);
      reads.mockRestore();
      return { solid, edgeHandles };
    };
    const few = measure(2), many = measure(8);
    const face = faceAlong(many.solid, [0, 0, 1]);
    const rims = many.solid.edges.filter(({ midpoint: [x, y, z] }) => Math.abs(z - 10) < 1e-6 && x > 1 && x < 79 && y > 1 && y < 39);
    expect(rims).toHaveLength(8 * 4 * 4);
    for (const { midpoint: [x, y], materialSides } of rims) {
      // Pockets are 2 wide, centred 4 apart from (3, 3): the material is away from the nearest centre.
      const away = [x, y].map(value => value - (Math.round((value - 3) / 4) * 4 + 3));
      const inward = materialSides!.find(item => faceKey(item.face) === faceKey(face.ref))!.inward;
      expect(inward).toEqual([expect.closeTo(away[0], 6), expect.closeTo(away[1], 6), expect.closeTo(0, 6)]);
    }
    expect(many.edgeHandles / few.edgeHandles).toBeLessThan(many.solid.edges.length / few.solid.edges.length * 1.5);
  });

  it('runs along an edge of the solid', () => {
    const part = drilled();
    const edge = solidOf(part).edges.find(item => item.midpoint.every((value, i) => Math.abs(value - [40, 0, 10][i]) < 1e-6))!.ref!;
    expect(centres(solidOf(pattern(part, { kind: 'linear', along: edge, spacingMm: 30, count: 3 })))).toEqual([[10, 10], [40, 10], [70, 10]]);
  });

  it('turns a hole about a round face', () => {
    const base = drilled(16, [40, 20]);
    const bore = walls(solidOf(base))[0].ref;
    const face = faceAlong(solidOf(base), [0, 0, 1]).ref;
    const small = add(base, 'hole', { face, at: [55, 20], diameterMm: 4, depthMm: null }, 'small');
    const solid = solidOf(pattern(small, { kind: 'circular', around: bore, count: 4, angleDeg: 360 }, ['small']));
    expect(centres(solid)).toEqual([[25, 20], [40, 5], [40, 20], [40, 35], [55, 20]]);
    expect(solid.volumeMm3).toBeCloseTo(32000 - circle(16) * 10 - 4 * hole, 4);
    // Part way round, the first and last copies sit at the two ends of the angle.
    expect(centres(solidOf(pattern(small, { kind: 'circular', around: bore, count: 2, angleDeg: 90 }, ['small'])))).toEqual([[40, 20], [40, 35], [55, 20]]);
  });

  it('mirrors a cut about a plane of the user’s own', () => {
    const part = drilled();
    const middle = plane(part, { kind: 'offset', from: { kind: 'plane', planeId: datum(part, 'YZ') }, offsetMm: 40 });
    const solid = solidOf(pattern(middle, { kind: 'mirror', about: { kind: 'plane', planeId: 'plane' } }));
    expect(centres(solid)).toEqual([[10, 10], [70, 10]]);
    expect(solid.volumeMm3).toBeCloseTo(32000 - 2 * hole, 4);
  });

  it('mirrors a pattern, which copies the originals and their copies', () => {
    const row = pattern(drilled(), { kind: 'linear', along: 'x', spacingMm: 15, count: 2 });
    const middle = plane(row, { kind: 'offset', from: { kind: 'plane', planeId: datum(row, 'XZ') }, offsetMm: -20 });
    const about: PatternLayout = { kind: 'mirror', about: { kind: 'plane', planeId: 'plane' } };
    const both = [[10, 10], [10, 30], [25, 10], [25, 30]];
    expect(centres(solidOf(pattern(middle, about, ['pattern'], 'mirror')))).toEqual(both);
    // Choosing the hole as well copies it once, not twice.
    expect(centres(solidOf(pattern(middle, about, ['hole', 'pattern'], 'mirror')))).toEqual(both);
  });

  it('follows its hole when the hole changes', () => {
    const made = pattern(drilled(), { kind: 'linear', along: 'x', spacingMm: 30, count: 3 });
    const wider = { ...made, features: made.features.map(item => item.id === 'hole' && item.kind === 'hole' ? { ...item, diameterMm: 6 } : item) };
    expect(solidOf(wider).volumeMm3).toBeCloseTo(32000 - 3 * circle(6) * 10, 4);
  });

  it('refuses a pattern of a pattern that would make more than 200 copies in all', () => {
    const row = pattern(drilled(), { kind: 'linear', along: 'x', spacingMm: 6, count: 10 });
    // The row is its hole and nine copies, however the hole is chosen.
    expect(toolCount(row.features, ['pattern'])).toBe(10);
    expect(toolCount(row.features, ['hole', 'pattern'])).toBe(10);
    const grid = pattern(row, { kind: 'linear', along: 'y', spacingMm: 1, count: 22 }, ['pattern'], 'grid');
    expect(evaluate(grid).failure).toEqual({ featureId: 'grid', message: 'A pattern makes at most 200 copies in all, and this one makes 210. Copy fewer features or lower the count.' });
  });

  it('refuses a copy that removes nothing, and keeps what is copied', () => {
    const made = pattern(drilled(), { kind: 'linear', along: 'x', spacingMm: 50, count: 3 });
    expect(evaluate(made).failure).toEqual({ featureId: 'pattern', message: 'Copy 2 removes nothing: it lands off the solid or on material already removed. Change the spacing, angle or count.' });
    expect(() => removeFeature(made, 'hole')).toThrow('Remove Linear pattern 1 first');
    expect(removeFeature(made, 'pattern').features.map(item => item.id)).not.toContain('pattern');
  });
});

describe('polygon profiles', () => {
  it.each([[6, false, 3 * Math.sqrt(3) / 2 * 100], [6, true, 2 * Math.sqrt(3) * 100], [4, true, 400]])('extrudes a %i-sided polygon, across flats %s', (sides, acrossFlats, areaMm2) => {
    const part = newPart('Boss');
    const sketched = finishSketch(part, drawn(datum(part, 'XY'), [[0, 0], [10, 0]], 'polygon', { sides, acrossFlats }).sketch);
    const solid = solidOf(extrudeSketch(sketched, sketchOf(sketched)!.id, 5));
    expect(solid.volumeMm3).toBeCloseTo(areaMm2 * 5, 6);
    expect(solid.faces).toHaveLength(sides + 2);
  });

  it('cuts a hexagonal pocket', () => {
    const part = plate();
    const raised = plane(part, { kind: 'offset', from: { kind: 'plane', planeId: datum(part, 'XY') }, offsetMm: 10 });
    const sketched = finishSketch(raised, drawn('plane', [[40, 20], [50, 20]], 'polygon', { sides: 6, acrossFlats: false }).sketch);
    const cut = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
    expect(solidOf(cut).volumeMm3).toBeCloseTo(32000 - 3 * Math.sqrt(3) / 2 * 100 * 10, 6);
  });
});

describe('cosmetic threads', () => {
  const thread = (part: PartDocument, face: KernelFace, designation: string, lengthMm: number | null = null, extra: object = {}) => {
    const size = threadSize(designation)!;
    return add(part, 'thread', { face: face.ref, designation, diameterMm: size.diameterMm, pitchMm: size.pitchMm, lengthMm, ...extra }, 'thread');
  };

  it('records a tapped hole without changing the solid', () => {
    const part = drilled(4.2);
    const wall = walls(solidOf(part))[0];
    expect(wall.cylinder).toMatchObject({ internal: true, radiusMm: 2.1 });
    const made = thread(part, wall, 'M5x0.8');
    const solid = solidOf(made);
    expect(solid.volumeMm3).toBeCloseTo(solidOf(part).volumeMm3, 6);
    expect(solid.faces.map(face => faceKey(face.ref))).toEqual(solidOf(part).faces.map(face => faceKey(face.ref)));
    // Drawn from the mouth of the hole down, at the size it names.
    expect(solid.threads).toEqual([{ featureId: 'thread', start: [10, 10, 10], direction: [0, 0, -1], lengthMm: 10, radiusMm: 2.1, majorMm: 5, pitchMm: 0.8, internal: true }]);
    expect(reopened(made)).toEqual(made);
  });

  it('measures a shorter thread from either end', () => {
    const part = drilled(4.2);
    const wall = walls(solidOf(part))[0];
    expect(solidOf(thread(part, wall, 'M5x0.8', 6)).threads[0]).toMatchObject({ start: [10, 10, 10], lengthMm: 6 });
    expect(solidOf(thread(part, wall, 'M5x0.8', 6, { fromFarEnd: true })).threads[0]).toMatchObject({ start: [10, 10, 0], direction: [0, 0, 1], lengthMm: 6 });
    expect(evaluate(thread(part, wall, 'M5x0.8', 12)).failure?.message).toMatch(/longer than the 10 mm surface/);
  });

  it('threads a shaft at its own size, and refuses a size that does not fit', () => {
    const part = newPart('Pin');
    const sketched = finishSketch(part, drawn(datum(part, 'XY'), [[0, 0], [3.175, 0]], 'circle').sketch);
    const pin = extrudeSketch(sketched, sketchOf(sketched)!.id, 20);
    const side = walls(solidOf(pin))[0];
    expect(side.cylinder).toMatchObject({ internal: false });
    expect(fittingThreads(side.cylinder!.radiusMm * 2, false).map(size => size.designation)).toEqual(['1/4-20 UNC', '1/4-28 UNF']);
    expect(solidOf(thread(pin, side, '1/4-20 UNC', 15)).threads[0]).toMatchObject({ internal: false, majorMm: 6.35, lengthMm: 15 });
    expect(evaluate(thread(pin, side, 'M8x1.25')).failure?.message).toBe('M8x1.25 does not fit this 6.35 mm shaft.');
  });

  it('is not drawn once its face has been removed, and needs no face of its own', () => {
    const part = drilled(4.2);
    const made = thread(part, walls(solidOf(part))[0], 'M5x0.8');
    const sketched = finishSketch(made, drawn(datum(made, 'XY'), [[0, 0], [20, 20]], 'rectangle').sketch);
    const cut = add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm: null });
    expect(solidOf(cut).threads).toEqual([]);
    expect(() => removeFeature(made, 'hole')).toThrow('Remove Thread 1 first');
  });
});

describe('the pieces behind them', () => {
  it('lists each thread size once, with a tap drill that takes it', () => {
    expect(new Set(threadSizes.map(size => size.designation)).size).toBe(threadSizes.length);
    for (const size of threadSizes) {
      expect(threadFits(size, tapDrillMm(size), true), size.designation).toBe(true);
      expect(threadFits(size, size.diameterMm, false), size.designation).toBe(true);
    }
    expect(threadSize('1/4-20 UNC')).toMatchObject({ diameterMm: 6.35, pitchMm: 1.27 });
  });

  it('keeps every plane frame right handed, so a sketch is never drawn mirrored', () => {
    const tilted: Vec3[] = [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0.6, 0, 0.8], [0, -0.6, -0.8], [0.48, 0.6, 0.64]];
    for (const n of tilted) {
      const { u, v } = normalFrame(n, [3, 4, 5]);
      const across = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      across.forEach((value, i) => expect(value, `${n}`).toBeCloseTo(n[i], 9));
    }
  });

  it('leaves a polygon free to move, size and turn, and nothing else', async () => {
    const solver = await loadSketchSolver();
    for (const acrossFlats of [false, true]) {
      const loose = drawn('plane', [[20, 10], [30, 10]], 'polygon', { sides: 5, acrossFlats }).sketch;
      expect(solver.analyze(loose)).toMatchObject({ state: 'under', dof: 4, conflicting: [], redundant: [] });
      const onOrigin = drawn('plane', [[0, 0], [10, 0]], 'polygon', { sides: 5, acrossFlats }).sketch;
      expect(solver.analyze(onOrigin)).toMatchObject({ dof: 2, conflicting: [], redundant: [] });
    }
  });
});
