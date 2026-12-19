import { Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { documentSolids } from './documentAdapter';
import { openDocument, saveDocument } from './documentFile';
import { newPart, type PartDocument } from './documents';
import { createGeometry, volumeMm3, type SketchPlane } from './model';
import { extrudeSketch, partVisibility, replaceSketch, setPartVisibility, sketchOf } from './partAuthoring';
import { closedProfile, PROFILE_CHORD_TOLERANCE_MM } from './profile';
import { identity } from './documents';
import { addPoint, closeLoop, deleteElements, endShape, finishSketch, heldRelations, newDraft, newSketch, sizedShape, snapClick, withJoins, type Draft } from './sketchDraft';
import { relationMarks } from './sketchLabels';
import { emptyPresentation, SketchScene } from './SketchScene';
import { isProfileClosed, profileOf } from './sketchGeometry';

type Points = [number, number][];
function draw(part: PartDocument, points: Points, plane: SketchPlane = 'XY') {
  return points.reduce((draft, point) => addPoint(draft, point, 'line'), newDraft(newSketch(part.datumPlanes.find(item => item.plane === plane)!.id)));
}
const rectangle: Points = [[0, 0], [40, 0], [40, 20], [0, 20]];

/** A "D": three sides and a half circle. */
function dShape(part: PartDocument, plane: SketchPlane) {
  let draft = draw(part, [[0, -10], [20, -10]], plane);
  draft = addPoint(draft, [20, 10], 'arc');
  draft = addPoint(draft, [30, 0], 'arc');
  draft = addPoint(draft, [0, 10], 'line');
  return closeLoop(draft);
}

/** Independent check of the display mesh: closed, consistently wound, and its volume. */
function measure(geometry: BufferGeometry) {
  const attribute = geometry.getAttribute('position'), index = geometry.index;
  const vertex = (i: number) => { const n = index ? index.getX(i) : i; return [attribute.getX(n), attribute.getY(n), attribute.getZ(n)]; };
  const edges = new Map<string, number>();
  let volume = 0;
  for (let i = 0; i < (index?.count ?? attribute.count); i += 3) {
    const [a, b, c] = [vertex(i), vertex(i + 1), vertex(i + 2)];
    volume += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    const keys = [a, b, c].map(point => JSON.stringify(point));
    keys.forEach((key, j) => {
      const next = keys[(j + 1) % 3];
      const edge = key < next ? `${key}|${next}` : `${next}|${key}`;
      edges.set(edge, (edges.get(edge) ?? 0) + (key < next ? 1 : -1));
    });
  }
  return { volume, open: [...edges.values()].filter(balance => balance !== 0).length };
}

describe('drawing a sketch', () => {
  it('closes on the first point, with shared endpoints and no duplicates', () => {
    let draft = draw(newPart(), rectangle);
    expect(isProfileClosed(draft.sketch)).toBe(false);
    draft = addPoint(draft, [0, 0], 'line');
    expect(isProfileClosed(draft.sketch)).toBe(true);
    expect(draft.chain).toBeNull();
    expect(draft.sketch.points).toHaveLength(4);
    expect(draft.sketch.entities).toHaveLength(4);
    // A point drawn on the origin is held there.
    expect(draft.sketch.constraints).toMatchObject([{ kind: 'coincident', refs: [draft.sketch.points[0].id, 'origin'] }]);
  });

  it('refuses points that cannot make a profile, leaving the draft as it was', () => {
    const draft = draw(newPart(), [[0, 0], [40, 0]]);
    const before = structuredClone(draft);
    expect(() => addPoint(draft, [40, 0], 'line')).toThrow(/away from the previous/);
    expect(() => addPoint(draft, [NaN, 0], 'line')).toThrow(/100,000/);
    expect(() => addPoint(draft, [0, 0], 'line')).toThrow();
    const corner = draw(newPart(), [[0, 0], [40, 0], [40, 20]]);
    expect(() => addPoint(addPoint(corner, [0, 0], 'arc'), [-5, 25], 'arc')).not.toThrow();
    // Bulging the other way would cut through the first edge.
    expect(() => addPoint(addPoint(corner, [0, 0], 'arc'), [30, -5], 'arc')).toThrow(/Self-crossing/);
    expect(() => addPoint(addPoint(draft, [80, 0], 'arc'), [60, 0], 'arc')).toThrow(/off the straight line/);
    expect(() => addPoint(draw(newPart(), [...rectangle, [0, 0]]), [40, 0], 'line')).not.toThrow();
    expect(() => addPoint(draw(newPart(), rectangle), [40, 0], 'line')).toThrow(/same point twice/);
    expect(() => closeLoop(newDraft(newSketch('plane')))).toThrow(/at least one edge/);
    expect(draft).toEqual(before);
  });

  it('draws a rectangle and a circle from two points each', () => {
    const plane = newPart().datumPlanes[0].id;
    let draft = addPoint(newDraft(newSketch(plane)), [5, 5], 'rectangle');
    expect(draft.sketch.entities).toHaveLength(0);
    draft = addPoint(draft, [45, 25], 'rectangle');
    expect(draft.sketch.entities.map(entity => entity.kind)).toEqual(['line', 'line', 'line', 'line']);
    expect(draft.sketch.constraints.map(constraint => constraint.kind)).toEqual(['horizontal', 'vertical', 'horizontal', 'vertical']);
    expect(() => addPoint(addPoint(draft, [0, 0], 'rectangle'), [0, 9], 'rectangle')).toThrow(/differ in both/);

    const round = addPoint(addPoint(newDraft(newSketch(plane)), [0, 0], 'circle'), [3, 4], 'circle');
    expect(round.sketch.entities).toMatchObject([{ kind: 'circle', radius: 5 }]);
    expect(isProfileClosed(round.sketch)).toBe(true);
  });

  it('drops a start point that no edge uses when the shape is abandoned', () => {
    const draft = draw(newPart(), [[0, 0]]);
    expect(endShape(draft).sketch).toMatchObject({ points: [], constraints: [] });
  });

  it('orders separately drawn edges joined by coincidence into one outline', () => {
    let draft = draw(newPart(), [[0, 0], [40, 0]]);
    draft = addPoint({ ...draft, chain: null }, [0, 30], 'line');
    draft = addPoint(draft, [0, 1], 'line');
    draft = addPoint({ ...draft, chain: null }, [40, 1], 'line');
    draft = addPoint(draft, [1, 30], 'line');
    const [a, , c, d, e, f] = draft.sketch.points.map(point => point.id);
    expect(() => closedProfile(profileOf(draft.sketch))).toThrow(/Open profile/);
    for (const refs of [[a, d], [c, f], [e, draft.sketch.points[1].id]]) draft.sketch.constraints.push({ id: refs.join(), kind: 'coincident', refs });
    expect(closedProfile(profileOf(draft.sketch)).areaMm2).toBeGreaterThan(500);
  });
});

describe('from sketch to solid', () => {
  it.each(['XY', 'XZ', 'YZ'] as const)('extrudes a line and arc profile on %s into a closed mesh', plane => {
    let part = newPart();
    const { sketch } = dShape(part, plane);
    part = finishSketch(part, sketch);
    part = extrudeSketch(part, sketch.id, 7);
    const [solid] = documentSolids(part);
    const exact = (20 * 20 + Math.PI * 10 ** 2 / 2) * 7;
    expect(volumeMm3(solid.feature)).toBeCloseTo(exact, 9);
    const geometry = createGeometry(solid.feature);
    const mesh = measure(geometry);
    geometry.dispose();
    expect(mesh.open).toBe(0);
    expect(exact - mesh.volume).toBeGreaterThan(0);
    expect(exact - mesh.volume).toBeLessThan(Math.PI * 10 * PROFILE_CHORD_TOLERANCE_MM * 7 + 0.01);
    // The document survives its own validation, with history intact.
    expect(openDocument(saveDocument(part)).document).toEqual(part);
  });

  it('extrudes a circle into a cylinder', () => {
    let part = newPart();
    const { sketch } = addPoint(addPoint(newDraft(newSketch(part.datumPlanes[0].id)), [0, 0], 'circle'), [10, 0], 'circle');
    part = extrudeSketch(finishSketch(part, sketch), sketch.id, 5);
    const [solid] = documentSolids(part);
    expect(volumeMm3(solid.feature)).toBeCloseTo(Math.PI * 100 * 5, 9);
    const geometry = createGeometry(solid.feature);
    expect(measure(geometry).open).toBe(0);
    geometry.dispose();
    expect(openDocument(saveDocument(part)).document).toEqual(part);
  });

  it('rebuilds the dependent solid when the sketch is replaced', () => {
    let part = newPart();
    const { sketch } = closeLoop(draw(part, rectangle));
    part = extrudeSketch(finishSketch(part, sketch), sketch.id, 10);
    const before = structuredClone(part);
    const wider = structuredClone(sketchOf(part)!);
    for (const point of wider.points) point.uv = [point.uv[0] * 2, point.uv[1]];
    const next = finishSketch(part, wider);
    expect(volumeMm3(documentSolids(next)[0].feature)).toBe(80 * 20 * 10);
    expect(next.features.map(feature => feature.id)).toEqual(part.features.map(feature => feature.id));
    expect(part).toEqual(before);
    expect(() => extrudeSketch(part, sketch.id, 3)).toThrow(/already used by Extrude/);
    expect(() => replaceSketch(part, { ...sketch, id: 'other' })).toThrow(/existing sketch/);
  });

  it('saves show and hide choices beside the geometry', () => {
    let part = newPart();
    const { sketch } = closeLoop(draw(part, rectangle));
    part = finishSketch(part, sketch);
    expect(partVisibility(part).sketch(sketch.id)).toBe(true);
    part = extrudeSketch(part, sketch.id, 4);
    expect(partVisibility(part).sketch(sketch.id)).toBe(false);
    part.metadata.vendor = { note: 'kept' };
    const next = setPartVisibility(setPartVisibility(setPartVisibility(part, { kind: 'sketch', id: sketch.id }, true), { kind: 'planes' }, true), { kind: 'body' }, false);
    const saved = openDocument(saveDocument(next)).document as PartDocument;
    expect([partVisibility(saved).body, partVisibility(saved).planes, partVisibility(saved).sketch(sketch.id)]).toEqual([false, true, true]);
    expect(saved.metadata.vendor).toEqual({ note: 'kept' });
    expect(documentSolids(saved)).toEqual(documentSolids(part));
  });
});

describe('drawing freely', () => {
  const square = closeLoop(draw(newPart(), rectangle)).sketch;

  it('lands a click on a point, an edge, level or upright, else on the grid', () => {
    const [first] = square.points;
    expect(snapClick(square, null, [first.uv[0] + 0.3, first.uv[1]], 1)).toEqual({ uv: first.uv, relation: 'coincident' });
    expect(snapClick(newSketch('plane'), [0, 0], [20.2, 0.4], 1)).toEqual({ uv: [20, 0], relation: 'horizontal' });
    expect(snapClick(newSketch('plane'), [0, 0], [0.4, 20.2], 1)).toEqual({ uv: [0, 20], relation: 'vertical' });
    expect(snapClick(newSketch('plane'), [0, 0], [20.2, 7.4], 1)).toEqual({ uv: [20, 7], relation: null });
  });

  it('finishes a shape at the typed size and measures what was typed', () => {
    const started = addPoint(newDraft(newSketch('plane')), [10, 10], 'rectangle');
    const made = sizedShape(started, 'rectangle', [3, 40], 30, 8);
    expect(made.draft.sketch.points.map(point => point.uv)).toEqual([[10, 10], [-20, 10], [-20, 18], [10, 18]]);
    expect(made.dimensions.map(item => item.kind)).toEqual(['distance', 'distance']);
    expect(() => sizedShape(started, 'rectangle', null, 0, null)).toThrow(/greater than zero/);
  });

  it('keeps a mark where a line was started on a corner, and none where a run just continues', () => {
    const step = (draft: Draft, uv: [number, number]) => withJoins(draft, addPoint(draft, uv, 'line'));
    const box = addPoint(addPoint(newDraft(newSketch('plane')), [10, 10], 'rectangle'), [40, 30], 'rectangle');
    const drawn = ([[40, 30], [60, 30], [60, 50]] as [number, number][]).reduce(step, box);
    const at = (uv: [number, number]) => drawn.sketch.points.find(point => point.uv[0] === uv[0] && point.uv[1] === uv[1])!.id;
    // The rectangle's own horizontal and vertical sides are constraints; the corner the line began on is the one join.
    const joins = relationMarks('XY', drawn.sketch).filter(mark => mark.kind === 'coincident');
    expect(joins.map(mark => mark.at)).toEqual([[40, 30, 0]]);
    expect(joins[0].id).toBe(`joined:${at([40, 30])}`);
    // No constraint was added for it: the shared point already holds the line there.
    expect(drawn.sketch.constraints.filter(item => item.kind === 'coincident')).toEqual([]);
  });

  it('drops the mark of a join once one of the joined lines is deleted', () => {
    const step = (draft: Draft, uv: [number, number]) => withJoins(draft, addPoint(draft, uv, 'line'));
    const first = endShape(([[10, 5], [30, 5]] as [number, number][]).reduce(step, newDraft(newSketch('plane'))));
    const both = endShape(([[30, 5], [50, 20]] as [number, number][]).reduce(step, first));
    const joins = (draft: Draft) => relationMarks('XY', draft.sketch).filter(mark => mark.kind === 'coincident').map(mark => mark.at);
    expect(joins(both)).toEqual([[30, 5, 0]]);
    for (const line of both.sketch.entities) {
      const left = deleteElements(both, [line.id]);
      expect(left.sketch.points.map(point => point.uv)).toContainEqual([30, 5]);
      expect(joins(left)).toEqual([]);
    }
  });

  it('marks a point held on a curve as on the edge, and a point held on a point as coincident', () => {
    const [first, second] = square.points;
    const line = square.entities[0];
    const point = { id: identity(), uv: [20, 0] as [number, number] };
    const held = { ...square, points: [...square.points, point], constraints: [
      { id: 'on', kind: 'coincident' as const, refs: [point.id, line.id] },
      { id: 'same', kind: 'coincident' as const, refs: [first.id, second.id] },
    ] };
    expect(relationMarks('XY', held).map(mark => [mark.id, mark.kind, mark.at])).toEqual([
      ['on:0', 'on-edge', [20, 0, 0]],
      ['same:0', 'coincident', [...first.uv, 0]],
    ]);
  });

  it('offers a relation for the ends of an arc, and none for the click that bends it', () => {
    const scene = new SketchScene({ onPlane: () => {}, onPoint: () => {} });
    const [a, b] = [square.points[0].uv, square.points[1].uv];
    const middle = new Raycaster(new Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 10), new Vector3(0, 0, -1));
    const relation = (anchors: [number, number][]) => {
      scene.show({ ...emptyPresentation, mode: 'draw', activePlane: 'XY', sketches: [{ plane: 'XY', sketch: square, highlighted: false, states: {} }], pending: { tool: 'arc', anchors }, tool: 'arc' });
      return scene.hover(middle, 0.1).cursor?.relation ?? null;
    };
    expect([relation([]), relation([[50, 60]]), relation([[50, 60], [70, 60]])]).toEqual(['on-edge', 'on-edge', null]);
  });

  it('ignores snap marks whose geometry was deleted', () => {
    const held = { ...square, metadata: { snapRelations: [{ kind: 'coincident', refs: [square.points[0].id, 'deleted'] }] } };
    const { sketch } = deleteElements(newDraft(held), [square.entities[0].id]);
    expect(relationMarks('XY', sketch, heldRelations(sketch)).filter(mark => mark.id.startsWith('snap:'))).toEqual([]);
  });
});
