// @vitest-environment node
/* Kernel acceptance, against the real OpenCascade build the app ships. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import featuredFile from '../../tests/fixtures/documents/featured.mfpart.json';
import modeledFile from '../../tests/fixtures/documents/modeled.mfpart.json';
import { newPart, resolvePart, type EdgeReference, type FaceReference, type ModifierFeature, type PartDocument, type PartFeature, type SketchFeature } from '../precision/documents';
import type { SketchPlane, Vec3 } from '../precision/model';
import { extrudeSketch, featureName, putModifier, removeFeature, replaceSketch, revolveSketch, setExtrusionDepth, settleHoles, sketchOf } from '../precision/partAuthoring';
import { axisChoices } from '../precision/revolve';
import { datumFrame } from '../precision/model';
import { frameUv, normalFrame, planeFramesOf } from '../precision/planes';
import { measureDimension, withDimension } from '../precision/sketchConstraints';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch, type DrawTool } from '../precision/sketchDraft';
import { loadSketchSolver } from '../precision/sketchSolver';
import { openDocument } from '../precision/documentFile';
import { closedProfile } from '../precision/profile';
import { acceptProposal, proposeDocument } from '../precision/proposals';
import { profileOf } from '../precision/sketchGeometry';
import { evaluatePart } from './evaluate';
import { edgeKey, faceKey, toFaceUV, holdCenter } from './references';
import { kernelPart, type KernelEdge, type KernelFace, type KernelSolid } from './types';
import { featureFrom } from '../precision/featureDraft';
import { edgeDistance } from '../precision/useFeatureEditor';
import { holesOf } from '../library/fasteners';
import { fitCuff, makeStep } from '../measure/hand/standard';
import { arm, assemblyFor } from '../measure/hand/standardTestSupport';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });

type Point = [number, number];
const rectangle = (w: number, h: number, x = 0, y = 0): Point[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const draw = (part: PartDocument, points: Point[], plane: SketchPlane, tool: DrawTool) =>
  points.reduce((draft, uv) => addPoint(draft, uv, tool), newDraft(newSketch(part.datumPlanes.find(item => item.plane === plane)!.id)));
const loop = (part: PartDocument, points: Point[], plane: SketchPlane): SketchFeature => closeLoop(draw(part, points, plane, 'line')).sketch;
/** A plate extruded from a rectangle. */
function plate(width = 80, height = 30, depth = 10, plane: SketchPlane = 'XY'): PartDocument {
  const part = newPart('Plate');
  const sketched = finishSketch(part, draw(part, [[0, 0], [width, height]], plane, 'rectangle').sketch);
  return extrudeSketch(sketched, sketchOf(sketched)!.id, depth);
}
type New<K extends ModifierFeature['kind']> = Omit<Extract<ModifierFeature, { kind: K }>, 'id' | 'name' | 'kind' | 'metadata'>;
const add = <K extends ModifierFeature['kind']>(part: PartDocument, kind: K, values: New<K>): PartDocument =>
  putModifier(part, { id: crypto.randomUUID(), kind, name: featureName(part, kind), metadata: {}, ...values } as unknown as ModifierFeature);
/** A cut sketched on `plane`. */
function cut(part: PartDocument, points: Point[], depthMm: number | null = null, plane: SketchPlane = 'XY'): PartDocument {
  const sketched = finishSketch(part, loop(part, points, plane));
  return add(sketched, 'cut', { sketchId: sketched.features.at(-1)!.id, depthMm });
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
const top = (solid: KernelSolid): FaceReference => faceAlong(solid, [0, 0, 1]).ref;
const near = (a: Vec3, b: Vec3) => a.every((value, i) => Math.abs(value - b[i]) < 1e-6);
const edgeAt = (solid: KernelSolid, midpoint: Vec3): KernelEdge & { ref: EdgeReference } => {
  const edge = solid.edges.find(item => near(item.midpoint, midpoint));
  expect(edge, `no edge at ${midpoint}`).toBeDefined();
  return edge as KernelEdge & { ref: EdgeReference };
};
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1] + 0, a[2] * b[0] - a[0] * b[2] + 0, a[0] * b[1] - a[1] * b[0] + 0];
const names = (solid: KernelSolid) => solid.faces.map(face => faceKey(face.ref)).sort();

/** Each edge of a closed manifold mesh is shared by exactly two triangles, in opposite directions. */
function expectWatertight(solid: KernelSolid): void {
  const key = (i: number) => [0, 1, 2].map(axis => (Math.round(solid.positions[i * 3 + axis] * 1e4) + 0).toString()).join(',');
  const directed = new Map<string, number>();
  for (let t = 0; t < solid.indices.length; t += 3) {
    for (let side = 0; side < 3; side++) {
      const a = key(solid.indices[t + side]), b = key(solid.indices[t + (side + 1) % 3]);
      if (a !== b) directed.set(`${a}>${b}`, (directed.get(`${a}>${b}`) ?? 0) + 1);
    }
  }
  const open = [...directed].filter(([edge, count]) => directed.get(edge.split('>').reverse().join('>')) !== count);
  expect(open).toEqual([]);
}
/** Every outline runs along its own edge: its length is the exact edge's length. */
function expectOutlines(solid: KernelSolid): void {
  for (const { points, lengthMm } of solid.edges) {
    let drawn = 0;
    for (let i = 3; i < points.length; i += 3) drawn += Math.hypot(points[i] - points[i - 3], points[i + 1] - points[i - 2], points[i + 2] - points[i - 1]);
    // Chords fall just short of an arc.
    expect(drawn / lengthMm).toBeGreaterThan(0.995);
    expect(drawn / lengthMm).toBeLessThan(1.000001);
  }
}
/** Signed volume of the display mesh, which must agree with the exact solid. */
function meshVolume(solid: KernelSolid): number {
  const p = (i: number) => solid.positions.slice(i * 3, i * 3 + 3);
  let six = 0;
  for (let t = 0; t < solid.indices.length; t += 3) {
    const [a, b, c] = [p(solid.indices[t]), p(solid.indices[t + 1]), p(solid.indices[t + 2])];
    six += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  }
  return six / 6;
}

describe('extrusions', () => {
  it('has exact volume, six named faces and twelve named edges', () => {
    const part = plate();
    const solid = solidOf(part);
    expect(solid.volumeMm3).toBeCloseTo(24000, 6);
    expect(solid.areaMm2).toBeCloseTo(2 * (80 * 30 + 80 * 10 + 30 * 10), 6);
    expect(solid.faces).toHaveLength(6);
    expect(solid.edges).toHaveLength(12);
    expect(new Set(solid.edges.map(edge => edgeKey(edge.ref!))).size).toBe(12);
    const entities = sketchOf(part)!.entities.map(entity => entity.id);
    // The bottom edge of the profile makes the wall facing -Y, and so on round the loop.
    const extrude = part.features[1].id;
    expect(faceAlong(solid, [0, -1, 0]).ref).toEqual({ featureId: extrude, face: `side:${entities[0]}` });
    expect(faceAlong(solid, [1, 0, 0]).ref).toEqual({ featureId: extrude, face: `side:${entities[1]}` });
    expect(faceAlong(solid, [0, 1, 0]).ref).toEqual({ featureId: extrude, face: `side:${entities[2]}` });
    expect(faceAlong(solid, [-1, 0, 0]).ref).toEqual({ featureId: extrude, face: `side:${entities[3]}` });
    expect(faceAlong(solid, [0, 0, -1]).ref.face).toBe('start');
    expect(faceAlong(solid, [0, 0, 1]).ref.face).toBe('end');
    expect(solid.faces.reduce((sum, face) => sum + face.triangleCount, 0)).toBe(solid.indices.length / 3);
    expectWatertight(solid);
    expectOutlines(solid);
    expect(meshVolume(solid)).toBeCloseTo(24000, 2);
  });

  it('matches the display mesh on every datum plane, with a clockwise or an arc profile', () => {
    for (const plane of ['XY', 'XZ', 'YZ'] as const) {
      expect(solidOf(plate(40, 20, 5, plane)).volumeMm3).toBeCloseTo(4000, 6);
    }
    const clockwise = newPart();
    const sketched = finishSketch(clockwise, loop(clockwise, [[0, 0], [0, 20], [40, 20], [40, 0]], 'XY'));
    expect(meshVolume(solidOf(extrudeSketch(sketched, sketchOf(sketched)!.id, 5)))).toBeCloseTo(4000, 2);

    const disc = newPart();
    // Two semicircles: start, end and a point on the way, then on from there back to the start.
    const circle = draw(disc, [[-10, 0], [10, 0], [0, 10], [-10, 0], [0, -10]], 'XY', 'arc').sketch;
    const round = finishSketch(disc, circle);
    const solid = solidOf(extrudeSketch(round, circle.id, 5));
    expect(solid.volumeMm3).toBeCloseTo(Math.PI * 100 * 5, 6);
    // The two half cylinders meet along two straight edges, told apart by index.
    const straight = solid.edges.filter(edge => Math.abs(edge.lengthMm - 5) < 1e-9);
    expect(straight.map(edge => edge.ref!.index).sort()).toEqual([0, 1]);
  });
});

describe('circles from the sketcher', () => {
  it('extrudes one and cuts another, naming their walls after the circle', () => {
    const disc = newPart();
    const rim = draw(disc, [[0, 0], [20, 0]], 'XY', 'circle').sketch;
    const round = finishSketch(disc, rim);
    let part = extrudeSketch(round, rim.id, 10);
    expect(solidOf(part).volumeMm3).toBeCloseTo(Math.PI * 400 * 10, 5);

    const bore = draw(part, [[5, 0], [11, 0]], 'XY', 'circle').sketch;
    part = add(finishSketch(part, bore), 'cut', { sketchId: bore.id, depthMm: null });
    const solid = solidOf(part);
    expect(solid.volumeMm3).toBeCloseTo(Math.PI * (400 - 36) * 10, 5);
    expect(solid.faces.map(face => face.ref.face)).toEqual(expect.arrayContaining(['start', 'end', `side:${rim.entities[0].id}`, `side:${bore.entities[0].id}`]));
    expect(solid.faces).toHaveLength(4);
    // Four rims; the seams that close each cylinder are not edges of the design.
    expect(solid.edges).toHaveLength(4);
    expectWatertight(solid);
    expectOutlines(solid);
  });
});

describe('circles inside an outline', () => {
  /** A sketch of the given outline (a rectangle's corners, or nothing) plus circles [x, y, radius]. */
  const holed = (part: PartDocument, corners: Point[] | null, circles: [number, number, number][]): SketchFeature => {
    const drawn = circles.map(([x, y, r]) => draw(part, [[x, y], [x + r, y]], 'XY', 'circle').sketch);
    const base = corners ? loop(part, corners, 'XY') : drawn.shift()!;
    for (const sketch of drawn) {
      base.points.push(...sketch.points);
      base.entities.push(...sketch.entities);
      base.dimensions.push(...sketch.dimensions);
    }
    return base;
  };
  const extruded = (part: PartDocument, sketch: SketchFeature, depth: number) =>
    extrudeSketch(finishSketch(part, sketch), sketch.id, depth);
  const circleIds = (sketch: SketchFeature) => sketch.entities.filter(entity => entity.kind === 'circle').map(entity => entity.id);

  it('extrudes a plate with holes, naming each wall after its circle', () => {
    const part = newPart('Mounting plate');
    const sketch = holed(part, rectangle(80, 40), [[20, 20, 5], [60, 20, 3]]);
    const solid = solidOf(extruded(part, sketch, 12));
    expect(solid.volumeMm3).toBeCloseTo((3200 - Math.PI * (25 + 9)) * 12, 6);
    expect(solid.faces).toHaveLength(8);
    expect(names(solid)).toEqual(expect.arrayContaining(circleIds(sketch).map(id => expect.stringContaining(`side:${id}`))));
    expect(meshVolume(solid) / solid.volumeMm3).toBeCloseTo(1, 2);
    expectWatertight(solid);
    expectOutlines(solid);
  });

  it('takes the largest circle as the outline, whichever was drawn first', () => {
    const part = newPart('Washer');
    const sketch = holed(part, null, [[0, 0, 4], [0, 0, 10]]);
    const solid = solidOf(extruded(part, sketch, 2));
    expect(solid.volumeMm3).toBeCloseTo(Math.PI * (100 - 16) * 2, 6);
    expect(solid.faces).toHaveLength(4);
    expectWatertight(solid);
  });

  it('drills and fillets a plate that already has holes', () => {
    const part = newPart('Mounting plate');
    const base = extruded(part, holed(part, rectangle(80, 40), [[20, 20, 5]]), 12);
    const drilled = add(base, 'hole', { face: top(solidOf(base)), at: [60, 20], diameterMm: 6, depthMm: null });
    const solid = solidOf(drilled);
    expect(solid.volumeMm3).toBeCloseTo((3200 - Math.PI * (25 + 9)) * 12, 6);
    const corner = edgeAt(solid, [0, 0, 6]);
    const rounded = solidOf(add(drilled, 'fillet', { edges: [corner.ref], radiusMm: 2 }));
    expect(rounded.volumeMm3).toBeCloseTo(solid.volumeMm3 - (4 - Math.PI) * 12, 6);
  });
});

describe('a proposed part', () => {
  it('builds exactly, with every connection point on a face the kernel names', () => {
    const proposed = proposeDocument('mounting-plate', 'mounting plate', 'Plate') as PartDocument;
    const part = acceptProposal(proposed, proposed.proposals[0].id);
    const solid = solidOf(part);
    const extrude = part.features.find(feature => feature.kind === 'extrude')!;
    expect(solid.volumeMm3).toBeCloseTo(closedProfile(profileOf(sketchOf(part)!)).areaMm2 * extrude.depthMm, 6);
    expect(part.ports.length).toBeGreaterThan(0);
    for (const port of part.ports) expect(names(solid)).toContain(faceKey(port.face!));
    expectWatertight(solid);
  });
});

describe('cut and hole', () => {
  it('cuts a rectangular window right through, with exact volume and new walls', () => {
    const part = cut(plate(), rectangle(20, 10, 10, 10));
    const solid = solidOf(part);
    expect(solid.volumeMm3).toBeCloseTo(24000 - 20 * 10 * 10, 6);
    expect(solid.faces).toHaveLength(10);
    expect(solid.edges).toHaveLength(24);
    const feature = part.features.at(-1)!.id;
    expect(solid.faces.filter(face => face.ref.featureId === feature)).toHaveLength(4);
    // V - E + F - (inner loops) = 2 - 2 * genus: 16 - 24 + 10 - 2 = 0 for one through-window.
    expectWatertight(solid);
    expectOutlines(solid);
    expect(meshVolume(solid)).toBeCloseTo(22000, 2);
  });

  it('cuts to a depth, leaving a floor', () => {
    const solid = solidOf(cut(plate(), rectangle(20, 10, 10, 10), 4));
    expect(solid.volumeMm3).toBeCloseTo(24000 - 20 * 10 * 4, 6);
    expect(solid.faces).toHaveLength(11);
    expect(solid.faces.filter(face => face.ref.face === 'floor')).toHaveLength(1);
    expectWatertight(solid);
    expectOutlines(solid);
  });

  it('drills a through hole and a blind hole from a named face', () => {
    const base = plate();
    const face = top(solidOf(base));
    const through = add(base, 'hole', { face, at: [20, 15], diameterMm: 10, depthMm: null });
    let solid = solidOf(through);
    expect(solid.volumeMm3).toBeCloseTo(24000 - Math.PI * 25 * 10, 6);
    expect(solid.faces).toHaveLength(7);
    expect(solid.faces.filter(item => item.surface === 'cylinder').map(item => item.ref.face)).toEqual(['wall']);
    // Twelve box edges and two rims; the cylinder's seam is not an edge of the design.
    expect(solid.edges).toHaveLength(14);
    expectWatertight(solid);
    expectOutlines(solid);

    solid = solidOf(add(base, 'hole', { face, at: [20, 15], diameterMm: 10, depthMm: 4 }));
    expect(solid.volumeMm3).toBeCloseTo(24000 - Math.PI * 25 * 4, 6);
    expect(solid.faces.map(item => item.ref.face)).toContain('floor');
    expectWatertight(solid);
    expectOutlines(solid);
  });

  it('drills into a side face using that face\'s own coordinates', () => {
    const base = plate();
    const front = faceAlong(solidOf(base), [0, -1, 0]);
    expect(toFaceUV(front.center, front.normal!)).toEqual([40, 5]);
    const solid = solidOf(add(base, 'hole', { face: front.ref, at: [10, 5], diameterMm: 4, depthMm: 6 }));
    expect(solid.volumeMm3).toBeCloseTo(24000 - Math.PI * 4 * 6, 6);
  });

  it('refuses a cut or hole that removes nothing or breaks the part apart', () => {
    const base = plate();
    const face = top(solidOf(base));
    const refused = (part: PartDocument) => evaluate(part).failure?.message;
    expect(refused(cut(base, rectangle(10, 10, 200, 200)))).toMatch(/does not reach/);
    expect(refused(add(base, 'hole', { face, at: [500, 0], diameterMm: 5, depthMm: null }))).toMatch(/misses the solid/);
    expect(refused(cut(base, rectangle(10, 50, 35, -10)))).toMatch(/separate pieces/);
    expect(refused(cut(base, rectangle(100, 50, -10, -10)))).toMatch(/Nothing would be left/);
    // The solid shown is the last one that rebuilt.
    const missed = evaluate(cut(base, rectangle(10, 10, 200, 200)));
    expect(missed.solid!.volumeMm3).toBeCloseTo(24000, 6);
  });

  // A rebuild carries a part's volume through each cut and boss by what it removes or adds, rather than working out the
  // whole solid's again. The median simulated hand's forearm piece has lofts, fifteen cuts, a pattern and a fillet.
  it('reports the volume of the solid it built, after many cuts and a blended face', () => {
    const assembly = makeStep(makeStep(makeStep(fitCuff(assemblyFor(arm('arm-12'))), 'rings'), 'cables'), 'springs');
    const piece = assembly.instances.map(instance => resolvePart(assembly, instance.reference)).find(part => part.name === 'Forearm piece')!;
    const evaluation = evaluatePart(kernel, kernelPart(piece), { brep: true });
    expect(evaluation.failure).toBeNull();
    const integrated = kernel.getVolume(kernel.fromBREP(evaluation.brep!));
    kernel.releaseAll();
    expect(Math.abs(evaluation.solid!.volumeMm3 - integrated) / integrated).toBeLessThan(1e-6);
  }, 120_000);
});

describe('fillet and chamfer', () => {
  it('rounds and bevels an edge, removing exactly the material between', () => {
    const base = plate();
    const edge = edgeAt(solidOf(base), [40, 0, 10]).ref;
    const filleted = solidOf(add(base, 'fillet', { edges: [edge], radiusMm: 3 }));
    expect(filleted.volumeMm3).toBeCloseTo(24000 - (1 - Math.PI / 4) * 9 * 80, 6);
    expect(filleted.faces).toHaveLength(7);
    expect(filleted.faces.filter(face => face.surface === 'cylinder').map(face => face.ref.face)).toEqual([`blend:${edgeKey(edge)}`]);
    expectWatertight(filleted);
    expectOutlines(filleted);

    const chamfered = solidOf(add(base, 'chamfer', { edges: [edge], distanceMm: 3 }));
    expect(chamfered.volumeMm3).toBeCloseTo(24000 - 9 / 2 * 80, 6);
    expect(chamfered.faces).toHaveLength(7);
    expectWatertight(chamfered);
  });

  it('blends three edges that meet, and the rim of a hole', () => {
    const base = plate();
    const solid = solidOf(base);
    const corner = ([[40, 0, 10], [80, 15, 10], [80, 0, 5]] as Vec3[]).map(point => edgeAt(solid, point).ref);
    const rounded = solidOf(add(base, 'fillet', { edges: corner, radiusMm: 3 }));
    expect(rounded.faces).toHaveLength(10);
    expect(new Set(names(rounded)).size).toBe(10);
    expect(rounded.faces.filter(face => face.ref.face === 'corner')).toHaveLength(1);
    expectWatertight(rounded);
    expectOutlines(rounded);

    const drilled = add(base, 'hole', { face: top(solid), at: [20, 15], diameterMm: 10, depthMm: null });
    const rim = edgeAt(solidOf(drilled), [20, 15, 10]);
    const countersunk = solidOf(add(drilled, 'chamfer', { edges: [rim.ref], distanceMm: 1 }));
    // A cone frustum of radii 5 and 6 over 1 mm, less the cylinder already removed.
    expect(countersunk.volumeMm3).toBeCloseTo(24000 - Math.PI * 25 * 10 - Math.PI * ((25 + 30 + 36) / 3 - 25), 6);
  });

  it('refuses a size that does not fit, and keeps the solid before it', () => {
    const base = plate();
    const edge = edgeAt(solidOf(base), [40, 0, 10]).ref;
    for (const part of [add(base, 'fillet', { edges: [edge], radiusMm: 40 }), add(base, 'chamfer', { edges: [edge], distanceMm: 40 })]) {
      const { solid, failure } = evaluate(part);
      expect(failure).toMatchObject({ featureId: part.features.at(-1)!.id, message: expect.stringMatching(/does not fit/) });
      expect(solid!.volumeMm3).toBeCloseTo(24000, 6);
    }
  });
});

describe('stable names across a parameter edit', () => {
  it('drives a hole from its saved edge distance when the sketch moves', () => {
    const base = plate();
    const original = solidOf(base);
    const edge = edgeAt(original, [40, 0, 10]).ref;
    const withHole = add(base, 'hole', { face: top(original), at: [20, 8], diameterMm: 6, depthMm: null });
    const hole = withHole.features.at(-1)!;
    const driven = putModifier(withHole, { ...hole, metadata: { holePosition: { edge, distanceMm: 8 } } } as ModifierFeature);
    const sketch = sketchOf(driven)!;
    const moved = replaceSketch(driven, { ...sketch, points: sketch.points.map(point => ({ ...point, uv: [point.uv[0], point.uv[1] + 20] as [number, number] })) });
    const rebuilt = solidOf(moved);
    expect(rebuilt.edges.some(item => near(item.midpoint, [20, 28, 10]))).toBe(true);
  });

  it('keeps driven holes on the material side of every local edge', () => {
    const base = plate();
    const upper = solidOf(base);
    const face = top(upper);
    for (const [edgePoint, holePoint] of [[[40, 0, 10], [40, 8, 10]], [[40, 30, 10], [40, 22, 10]], [[0, 15, 10], [8, 15, 10]], [[80, 15, 10], [72, 15, 10]]] as const) {
      const edge = edgeAt(upper, edgePoint).ref;
      const hole = add(base, 'hole', { face, at: [holePoint[0], holePoint[1]], diameterMm: 6, depthMm: null });
      const driven = putModifier(hole, { ...hole.features.at(-1)!, metadata: { holePosition: { edge, distanceMm: 8 } } } as ModifierFeature);
      expect(solidOf(driven).edges.some(item => near(item.midpoint, holePoint))).toBe(true);
    }

    const windowed = cut(base, rectangle(20, 10, 30, 10));
    const windowedSolid = solidOf(windowed);
    const windowFace = faceAlong(windowedSolid, [0, 0, 1]);
    for (const [edgePoint, holePoint] of [[[30, 15, 10], [25, 15, 10]], [[50, 15, 10], [55, 15, 10]], [[40, 10, 10], [40, 5, 10]], [[40, 20, 10], [40, 25, 10]]] as const) {
      const windowEdge = edgeAt(windowedSolid, edgePoint).ref;
      const windowHole = add(windowed, 'hole', { face: windowFace.ref, at: [holePoint[0], holePoint[1]], diameterMm: 6, depthMm: null });
      const windowDriven = putModifier(windowHole, { ...windowHole.features.at(-1)!, metadata: { holePosition: { edge: windowEdge, distanceMm: 5 } } } as ModifierFeature);
      expect(solidOf(windowDriven).edges.some(item => near(item.midpoint, holePoint))).toBe(true);
      const { datum } = edgeDistance(edgeAt(windowedSolid, edgePoint), windowFace.normal!, [0, 0], windowFace.ref)!;
      expect(holdCenter([holePoint[0], holePoint[1]], [{ ...datum, distanceMm: 5 }])).toEqual([holePoint[0], holePoint[1]]);
    }
  });

  /** An L, 10 wide, its arms 40 long, with a hole in the upright arm 20 above the inner edge at Y = 10. */
  function heldAcrossTheCorner() {
    const base = newPart('Angle');
    const sketched = finishSketch(base, loop(base, [[0, 0], [40, 0], [40, 10], [10, 10], [10, 40], [0, 40]], 'XY'));
    const angle = extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
    const solid = solidOf(angle), face = faceAlong(solid, [0, 0, 1]), inner = edgeAt(solid, [25, 10, 10]);
    const measured = edgeDistance(inner, face.normal!, [5, 30], face.ref)!;
    const drilled = add(angle, 'hole', { face: face.ref, at: [5, 30], diameterMm: 4, depthMm: null });
    const held = putModifier(drilled, { ...drilled.features.at(-1)!, metadata: { holePosition: { edge: inner.ref, distanceMm: measured.signedDistanceMm } } } as ModifierFeature);
    return { held, measured };
  }
  const moveInnerEdge = (part: PartDocument, y: number) => {
    const sketch = sketchOf(part)!;
    return replaceSketch(part, { ...sketch, points: sketch.points.map(point => point.uv[1] === 10 ? { ...point, uv: [point.uv[0], y] as Point } : point) });
  };

  it('leaves a hole on its own side of an edge whose material lies on the other', () => {
    const { held, measured } = heldAcrossTheCorner();
    expect(measured.distanceMm).toBeCloseTo(20, 6);
    expect(holdCenter([5, 30], [{ ...measured.datum, distanceMm: measured.signedDistanceMm }])).toEqual([expect.closeTo(5, 6), expect.closeTo(30, 6)]);
    expect(solidOf(held).edges.some(item => near(item.midpoint, [5, 30, 10]))).toBe(true);
    expect(solidOf(moveInnerEdge(held, 14)).edges.some(item => near(item.midpoint, [5, 34, 10]))).toBe(true);
  });

  it('gives fastener checks the place a held hole was rebuilt at', () => {
    const { held } = heldAcrossTheCorner();
    expect(settleHoles(held, evaluate(held).holes)).toBe(held);
    const moved = moveInnerEdge(held, 14);
    const settled = settleHoles(moved, evaluate(moved).holes);
    expect(holesOf(settled).map(hole => hole.from)).toEqual([[expect.closeTo(5, 6), expect.closeTo(34, 6), 0]]);
    // Recorded there, it is rebuilt there.
    expect(settleHoles(settled, evaluate(settled).holes)).toBe(settled);
  });

  it('says so when the edge that holds a hole is gone', () => {
    const windowed = cut(plate(), rectangle(20, 10, 30, 10));
    const solid = solidOf(windowed);
    const drilled = add(windowed, 'hole', { face: top(solid), at: [25, 15], diameterMm: 4, depthMm: null });
    const hole = drilled.features.at(-1)!;
    const held = putModifier(drilled, { ...hole, metadata: { holePosition: { edge: edgeAt(solid, [30, 15, 10]).ref, distanceMm: 5 } } } as ModifierFeature);
    expect(evaluate(held).failure).toBeNull();
    const without = { ...held, features: held.features.filter(item => item.kind !== 'cut') };
    expect(evaluate(without).failure).toEqual({ featureId: hole.id, message: expect.stringMatching(/edge this hole is dimensioned from is no longer/) });
  });

  /** A plate with a slanted right side, and a hole 8 above its front edge and 10 in from another. */
  function heldByTwo(points: Point[], other: Vec3) {
    const base = newPart('Plate');
    const sketched = finishSketch(base, loop(base, points, 'XY'));
    const part = extrudeSketch(sketched, sketchOf(sketched)!.id, 10);
    const solid = solidOf(part);
    const drilled = add(part, 'hole', { face: top(solid), at: [30, 15], diameterMm: 4, depthMm: null });
    const holePosition = [{ edge: edgeAt(solid, [40, 0, 10]).ref, distanceMm: 8 }, { edge: edgeAt(solid, other).ref, distanceMm: 10 }];
    return putModifier(drilled, { ...drilled.features.at(-1)!, metadata: { holePosition } } as ModifierFeature);
  }
  const reshape = (part: PartDocument, points: Point[]) => {
    const sketch = sketchOf(part)!;
    return replaceSketch(part, { ...sketch, points: sketch.points.map((point, i) => ({ ...point, uv: points[i] })) });
  };
  const centers = (part: PartDocument) => holesOf(settleHoles(part, evaluate(part).holes)).map(hole => hole.from.slice(0, 2));

  it('holds a hole off two edges at once, whichever of them moves', () => {
    const held = heldByTwo(rectangle(80, 30), [0, 15, 10]);
    expect(centers(held)).toEqual([[expect.closeTo(10, 6), expect.closeTo(8, 6)]]);
    expect(centers(reshape(held, [[5, 0], [80, 0], [80, 30], [5, 30]]))).toEqual([[expect.closeTo(15, 6), expect.closeTo(8, 6)]]);
    expect(centers(reshape(held, [[0, -4], [80, -4], [80, 30], [0, 30]]))).toEqual([[expect.closeTo(10, 6), expect.closeTo(4, 6)]]);
  });

  it('meets both distances from edges that are not square, and says so when they become parallel', () => {
    // The right side climbs inward at 45 degrees from (80, 0): 10 square to it is 10√2 along X.
    const held = heldByTwo([[0, 0], [80, 0], [50, 30], [0, 30]], [65, 15, 10]);
    expect(centers(held)).toEqual([[expect.closeTo(72 - 10 * Math.SQRT2, 5), expect.closeTo(8, 5)]]);
    const back = heldByTwo([[0, 0], [80, 0], [80, 10], [0, 30]], [40, 20, 10]);
    expect(evaluate(back).failure).toBeNull();
    const parallel = reshape(back, [[0, 0], [80, 0], [80, 30], [0, 30]]);
    expect(evaluate(parallel).failure).toEqual({ featureId: back.features.at(-1)!.id, message: expect.stringMatching(/two edges .* are now parallel/) });
  });

  it('keeps an explicit reopened hole move after clearing its edge dimension', () => {
    const base = plate();
    const original = solidOf(base);
    const edge = edgeAt(original, [40, 0, 10]).ref;
    const positioned = add(base, 'hole', { face: top(original), at: [40, 8], diameterMm: 6, depthMm: null });
    const hole = positioned.features.at(-1)! as Extract<PartFeature, { kind: 'hole' }>;
    const saved = putModifier(positioned, { ...hole, metadata: { holePosition: { edge, distanceMm: 8 } } } as ModifierFeature);
    const savedHole = saved.features.at(-1)! as Extract<PartFeature, { kind: 'hole' }>;
    const moved = featureFrom({ kind: 'hole', id: savedHole.id, face: savedHole.face, u: '40', v: '20', diameter: '6', through: true, depth: '5', held: [], replaced: false, measuring: null, standard: null, check: null }, saved, 'mm', new Map()) as ModifierFeature;
    expect(moved.metadata.holePosition).toBeUndefined();
    const rebuilt = solidOf(putModifier(saved, moved));
    expect(rebuilt.edges.some(item => near(item.midpoint, [40, 20, 10]))).toBe(true);
  });

  it('builds every feature of the fixture both document readers share', () => {
    const solid = solidOf(openDocument(featuredFile).document as PartDocument);
    expect(solid.faces.map(face => face.ref.featureId)).toEqual(expect.arrayContaining(['extrude', 'cut-1', 'hole-1', 'fillet-1', 'chamfer-1']));
    expectWatertight(solid);
    expectOutlines(solid);
  });

  /** A plate with a window, a hole on top, then a fillet and a chamfer on named edges. */
  function featured() {
    let part = cut(plate(), rectangle(20, 10, 10, 10));
    const windowed = solidOf(part);
    part = add(part, 'hole', { face: top(windowed), at: [60, 15], diameterMm: 8, depthMm: null });
    const front = edgeAt(solidOf(part), [40, 0, 10]).ref;
    part = add(part, 'fillet', { edges: [front], radiusMm: 2 });
    const back = edgeAt(solidOf(part), [40, 30, 0]).ref;
    part = add(part, 'chamfer', { edges: [back], distanceMm: 2 });
    return { part, front, back };
  }
  const blendRemoval = (length: number) => (1 - Math.PI / 4) * 4 * length + 2 * length;
  const expected = (length: number, width: number, depth: number, hole: number) =>
    length * width * depth - 200 * depth - Math.PI * (hole / 2) ** 2 * depth - blendRemoval(length);

  it('re-evaluates to the same names after the depth, hole size and profile change', async () => {
    const { part, front, back } = featured();
    const before = solidOf(part);
    expect(before.volumeMm3).toBeCloseTo(expected(80, 30, 10, 8), 5);

    const extrude = part.features.find(feature => feature.kind === 'extrude')!;
    const hole = part.features.find(feature => feature.kind === 'hole')!;
    let edited = setExtrusionDepth(part, extrude.id, 25);
    edited = putModifier(edited, { ...hole, diameterMm: 12 } as ModifierFeature);
    const deeper = solidOf(edited);
    expect(deeper.volumeMm3).toBeCloseTo(expected(80, 30, 25, 12), 5);
    expect(names(deeper)).toEqual(names(before));
    expect(deeper.edges.map(edge => edgeKey(edge.ref!)).sort()).toEqual(before.edges.map(edge => edgeKey(edge.ref!)).sort());

    // Dimensions half as large again, solved as the sketcher solves them, move every wall.
    const solver = await loadSketchSolver();
    let resized = sketchOf(edited)!;
    for (const [line, valueMm] of [[0, 120], [1, 45]]) {
      const target = measureDimension(resized, [resized.entities[line].id])!;
      resized = solver.analyze(withDimension(resized, target, valueMm)).sketch;
    }
    const scaled = solidOf(finishSketch(edited, resized));
    expect(names(scaled)).toEqual(names(before));
    expect(scaled.volumeMm3).toBeCloseTo(120 * 45 * 25 - 200 * 25 - Math.PI * 36 * 25 - blendRemoval(120), 5);
    for (const ref of [front, back]) {
      const blend = scaled.faces.find(face => face.ref.face === `blend:${edgeKey(ref)}`)!;
      expect(blend.center[0]).toBeCloseTo(60, 6);
    }
    expect(scaled.faces.find(face => face.ref.face === `blend:${edgeKey(front)}`)!.center[1]).toBeLessThan(2);
    expect(scaled.faces.find(face => face.ref.face === `blend:${edgeKey(back)}`)!.center[1]).toBeGreaterThan(43);
  });

  it('is deterministic, so a reopened document resolves the same references', () => {
    const { part } = featured();
    const summary = (solid: KernelSolid) => solid.faces.map(face => [faceKey(face.ref), face.center.map(value => value.toFixed(6))]).sort();
    expect(summary(solidOf(structuredClone(part)))).toEqual(summary(solidOf(part)));
  });

  it('numbers the pieces of a split face by position', () => {
    // A slot cut 3 mm up from the XY plane divides the bottom face in two.
    const part = cut(plate(), rectangle(10, 50, 35, -10), 3);
    const bottoms = solidOf(part).faces.filter(face => face.ref.face.startsWith('start')).sort((a, b) => a.center[0] - b.center[0]);
    expect(bottoms.map(face => face.ref.face)).toEqual(['start#1', 'start#2']);
    const holed = add(part, 'hole', { face: bottoms[1].ref, at: [60, 15], diameterMm: 6, depthMm: null });
    const deeper = setExtrusionDepth(holed, holed.features[1].id, 20);
    const solid = solidOf(deeper);
    expect(solid.volumeMm3).toBeCloseTo(80 * 30 * 20 - 10 * 30 * 3 - Math.PI * 9 * 20, 5);
  });

  it('says when a referenced edge or face is gone rather than picking another', () => {
    const base = plate();
    const solid = solidOf(base);
    const edge = edgeAt(solid, [40, 0, 10]).ref;
    const filleted = add(base, 'fillet', { edges: [edge], radiusMm: 2 });
    const gone = structuredClone(filleted);
    (gone.features.at(-1) as Extract<ModifierFeature, { kind: 'fillet' }>).edges[0].faces[0].face = 'side:removed';
    expect(evaluate(gone).failure?.message).toMatch(/no longer exists/);
    const floating = add(base, 'hole', { face: { featureId: base.features[1].id, face: 'side:removed' }, at: [1, 1], diameterMm: 1, depthMm: null });
    expect(evaluate(floating).failure?.message).toMatch(/no longer exists/);
  });
});

/** A finished sketch on a datum plane or a face, with any lines marked as centerlines. */
function sketched(part: PartDocument, on: SketchPlane | FaceReference, points: Point[], tool: DrawTool = 'rectangle', axis?: [Point, Point]): PartDocument {
  const place = typeof on === 'string' ? part.datumPlanes.find(item => item.plane === on)!.id : on;
  let draft = points.reduce((next, uv) => addPoint(next, uv, tool), newDraft(newSketch(place)));
  for (const uv of axis ?? []) draft = addPoint(draft, uv, 'centerline');
  return finishSketch(part, draft.sketch);
}
const latest = (part: PartDocument) => part.features.at(-1)!.id;
const boss = (part: PartDocument, depth: number) => extrudeSketch(part, latest(part), depth);
/** Turn the last sketch about its centerline, or about the line given. */
function turn(part: PartDocument, angle = 360, pick = (sketch: SketchFeature) => sketch.entities.find(item => item.kind === 'line' && item.construction)!.id): PartDocument {
  const sketch = part.features.at(-1) as SketchFeature;
  return revolveSketch(part, sketch.id, pick(sketch), angle);
}
const endOf = (part: PartDocument, featureId = part.body!.featureId): FaceReference => ({ featureId, face: 'end' });

describe('more than one boss', () => {
  it('builds sketches on a face, a second boss, a revolve and a cut into the face', () => {
    const part = openDocument(modeledFile).document as PartDocument;
    const solid = solidOf(part);
    // Plate, post, half a turned lug, less the pocket cut down into the top face.
    expect(solid.volumeMm3).toBeCloseTo(40 * 30 * 10 + 200 * Math.PI + 32 * Math.PI - 36 * Math.PI, 6);
    expect(solid.bounds[1][2]).toBeCloseTo(18, 6);
    expectWatertight(solid);
    expectOutlines(solid);
    expect(names(solid)).toContain('cut-1/floor');
    expect(names(solid)).toContain('extrude-2/end');
    // What is worked out without the kernel is what the kernel found.
    const placed = planeFramesOf(part), built = evaluate(part).planes;
    for (const id of ['post', 'lug', 'pocket']) expect(placed.get(id)).toEqual(built[id]);
  });

  it('keeps a sketch on a face where the face goes when an earlier depth changes', () => {
    const part = openDocument(modeledFile).document as PartDocument;
    const taller = setExtrusionDepth(part, 'extrude', 25);
    const solid = solidOf(taller);
    expect(solid.bounds[1][2]).toBeCloseTo(33, 6);
    expect(evaluate(taller).planes.post.origin).toEqual([0, 0, 25]);
  });

  it('places a face sketch on a side wall where the kernel does', () => {
    const base = plate(40, 30, 10);
    const walls = solidOf(base).faces.filter(face => face.ref.face.startsWith('side:'));
    expect(walls).toHaveLength(4);
    for (const wall of walls) {
      // In the middle of the wall, in its own U and V.
      const frame = normalFrame(wall.normal!, wall.center);
      const [u, v] = frameUv(frame, wall.center).map(Math.round);
      const part = boss(sketched(base, wall.ref, [[u - 3, v - 2], [u + 3, v + 2]]), 4);
      const solid = solidOf(part);
      expect(solid.volumeMm3).toBeCloseTo(40 * 30 * 10 + 6 * 4 * 4, 6);
      const sketch = part.features.at(-2) as SketchFeature;
      expect(planeFramesOf(part).get(sketch.id)).toEqual(evaluate(part).planes[sketch.id]);
      // Seen from outside, U runs right and V up, as on a datum plane.
      expect(cross(frame.u, frame.v)).toEqual(wall.normal);
    }
  });

  it('merges faces that now lie together under the name the earlier feature gave', () => {
    const base = plate(40, 30, 10);
    const solid = solidOf(boss(sketched(base, 'XY', [[40, 0], [60, 30]]), 10));
    expect(solid.volumeMm3).toBeCloseTo(60 * 30 * 10, 6);
    expect(solid.faces).toHaveLength(6);
    expect(top(solid)).toEqual(endOf(base));
    expectWatertight(solid);
  });

  it('refuses a boss that does not touch the solid, or adds nothing to it', () => {
    const base = plate(40, 30, 10);
    expect(evaluate(boss(sketched(base, 'XY', [[50, 0], [60, 10]]), 10)).failure?.message).toMatch(/does not touch the solid/);
    expect(evaluate(boss(sketched(base, 'XY', [[5, 5], [15, 15]]), 8)).failure?.message).toMatch(/adds nothing/);
  });

  it('says so when the face a sketch was drawn on is gone', () => {
    const base = plate(40, 30, 10);
    const part = boss(sketched(base, { featureId: base.body!.featureId, face: 'side:gone' }, [[0, 0], [5, 5]]), 4);
    expect(evaluate(part).failure?.message).toMatch(/face this sketch was drawn on no longer exists/);
  });
});

describe('revolve', () => {
  const profile = (angle: number) => turn(sketched(newPart('Ring'), 'XZ', [[5, 0], [8, 10]], 'rectangle', [[0, 0], [0, 10]]), angle);

  it('turns a profile about a centerline, a full turn or part of one', () => {
    const ring = solidOf(profile(360));
    expect(ring.volumeMm3).toBeCloseTo(Math.PI * (64 - 25) * 10, 6);
    expectWatertight(ring);
    expectOutlines(ring);
    const quarter = solidOf(profile(90));
    expect(quarter.volumeMm3).toBeCloseTo(Math.PI * (64 - 25) * 10 / 4, 6);
    // It leaves the XZ plane the way an extrusion from it would: toward -Y.
    expect(quarter.bounds[0][1]).toBeCloseTo(-8, 6);
    expect(quarter.bounds[1][1]).toBeCloseTo(0, 6);
    expect(quarter.faces.map(face => face.ref.face).filter(name => name === 'start' || name === 'end').sort()).toEqual(['end', 'start']);
  });

  it('turns about a straight side of the profile', () => {
    const part = sketched(newPart('Disc'), 'XY', [[0, 0], [10, 5]]);
    // Offered first: the sides through the sketch origin, here the bottom and the left.
    const sides = axisChoices(part.features[0] as SketchFeature, datumFrame('XY'));
    const volumes = sides.slice(0, 2).map(side => Math.round(solidOf(turn(part, 360, () => side)).volumeMm3));
    expect(volumes.sort((a, b) => a - b)).toEqual([Math.round(Math.PI * 25 * 10), Math.round(Math.PI * 100 * 5)]);
  });

  it('refuses a profile on both sides of its axis, and offers no such line', () => {
    const part = turn(sketched(newPart('Across'), 'XY', [[-5, 0], [5, 4]], 'rectangle', [[0, -2], [0, 6]]));
    expect(evaluate(part).failure?.message).toMatch(/crosses the axis/);
    const sketch = part.features[0] as SketchFeature;
    expect(axisChoices(sketch, datumFrame('XY'))).toHaveLength(4);
    expect(axisChoices(sketch, datumFrame('XY'))).not.toContain(sketch.entities.at(-1)!.id);
  });

  it('takes holes, fillets and cuts like an extrusion does', () => {
    const disc = turn(sketched(newPart('Disc'), 'XZ', [[0, 0], [20, 6]], 'rectangle', [[0, 0], [0, 10]]));
    const solid = solidOf(disc);
    const holed = add(disc, 'hole', { face: top(solid), at: [0, 0], diameterMm: 8, depthMm: null });
    expect(solidOf(holed).volumeMm3).toBeCloseTo(Math.PI * (400 - 16) * 6, 6);
  });

  it('keeps a removed boss out, and will not remove one a later sketch is drawn on', () => {
    const base = plate(40, 30, 10);
    const posted = boss(sketched(base, endOf(base), [[10, 10], [15, 10]], 'circle'), 6);
    const post = latest(posted);
    expect(solidOf(removeFeature(posted, post)).volumeMm3).toBeCloseTo(12000, 6);
    expect(removeFeature(posted, post).features).toHaveLength(2);
    const stacked = boss(sketched(posted, endOf(posted, post), [[10, 10], [12, 10]], 'circle'), 3);
    expect(() => removeFeature(stacked, post)).toThrow(`Remove ${stacked.features.at(-1)!.name} first`);
    expect(() => removeFeature(stacked, base.body!.featureId)).toThrow();
  });
});
