import { identity, ORIGIN, type FaceReference, type PartDocument, type SketchFeature } from './documents';
import { addSketch, replaceSketch } from './partAuthoring';
import { closedProfile, type UV } from './profile';
import { elementKind, entityEnds, entityPoints, isProfileClosed, pointAt, pointUv, profileEntities, profileOf, refsOf } from './sketchGeometry';

/* A sketch being drawn. It is a detached copy until finishSketch, so cancelling
 * leaves the part untouched. Every command returns a new draft. */

export type DrawTool = 'line' | 'rectangle' | 'circle' | 'arc' | 'centerline' | 'polygon';
export type SketchTool = DrawTool | 'select';

/** A regular polygon: how many sides, and whether the second point is the middle of a side
 * (sized across the flats) or a corner (sized across the corners). */
export interface PolygonShape { sides: number; acrossFlats: boolean }
export const HEXAGON: PolygonShape = { sides: 6, acrossFlats: false };
export const MIN_SIDES = 3, MAX_SIDES = 64;

export interface Draft {
  sketch: SketchFeature;
  /** The open run of edges that the next line or arc continues. */
  chain: { first: string; last: string } | null;
  /** Clicks of a shape that is not complete yet. */
  pending: UV[];
}

const SAME_POINT_MM = 0.01;
/** Pointer clicks land on this grid unless they are near an existing point. */
export const SKETCH_SNAP_MM = 1;
export const SKETCH_SNAP_TEXT = `clicks snap to points and a ${SKETCH_SNAP_MM} mm grid`;

/** On a datum plane, or on a flat face of the solid. */
export function newSketch(on: string | FaceReference): SketchFeature {
  const place = typeof on === 'string' ? { planeId: on } : { planeId: null, face: on };
  return { id: identity(), kind: 'sketch', name: 'Sketch', ...place, points: [], entities: [], dimensions: [], constraints: [], metadata: {} };
}

export const newDraft = (sketch: SketchFeature): Draft => ({ sketch, chain: null, pending: [] });

const apart = (a: UV, b: UV): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) >= SAME_POINT_MM;

function requireCoordinates(uv: UV): void {
  if (uv.some(value => !Number.isFinite(value) || Math.abs(value) > 100000)) throw Error('Enter coordinates within 100,000 mm.');
}

/** The point already at `uv`, or a new one. The origin is held by a constraint. */
function pointFor(sketch: SketchFeature, uv: UV): string {
  const found = sketch.points.find(point => !apart(point.uv, uv));
  if (found) return found.id;
  const id = identity();
  sketch.points.push({ id, uv: [uv[0], uv[1]] });
  if (!apart(uv, [0, 0])) sketch.constraints.push({ id: identity(), kind: 'coincident', refs: [id, ORIGIN] });
  return id;
}

/** Connects the chain to the point at `uv` with a line or an arc through `via`. */
function extend(draft: Draft, uv: UV, via: UV | null): Draft {
  const sketch = structuredClone(draft.sketch);
  const chain = draft.chain!;
  const last = pointUv(sketch, chain.last);
  if (!apart(uv, last)) throw Error('Place the next point away from the previous one.');
  const end = pointFor(sketch, uv);
  const uses = profileEntities(sketch).filter(entity => entityEnds(entity).includes(end)).length;
  if (uses > 1) throw Error('The profile cannot pass through the same point twice.');
  const closing = uses === 1;
  if (via) {
    const center = circumcenter(last, uv, via);
    const id = identity();
    sketch.points.push({ id, uv: [center[0], center[1]] });
    sketch.entities.push({ id: identity(), kind: 'arc', start: chain.last, end, center: id, clockwise: turn(last, via, uv) < 0 });
  } else sketch.entities.push({ id: identity(), kind: 'line', start: chain.last, end });
  // Refuse the closing edge rather than accept a loop that cannot become a solid.
  if (closing && isProfileClosed(sketch)) closedProfile(profileOf(sketch));
  return { sketch, chain: closing ? null : { first: chain.first, last: end }, pending: [] };
}

const turn = (a: UV, b: UV, c: UV): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function circumcenter(a: UV, b: UV, c: UV): UV {
  const bx = b[0] - a[0], by = b[1] - a[1], cx = c[0] - a[0], cy = c[1] - a[1];
  const area = 2 * (bx * cy - by * cx);
  if (Math.abs(area) < 1e-6 * Math.max(1, Math.hypot(bx, by) * Math.hypot(cx, cy))) throw Error('An arc needs a third point off the straight line between its ends.');
  const b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  return [a[0] + (cy * b2 - by * c2) / area, a[1] + (bx * c2 - cx * b2) / area];
}

/** Take one point, typed or clicked, with the current drawing tool. */
export function addPoint(draft: Draft, uv: UV, tool: DrawTool, polygon: PolygonShape = HEXAGON): Draft {
  requireCoordinates(uv);
  const pending = [...draft.pending, uv];
  if (tool === 'line') {
    if (draft.chain) return extend(draft, uv, null);
    const sketch = structuredClone(draft.sketch);
    const id = pointFor(sketch, uv);
    return { sketch, chain: { first: id, last: id }, pending: [] };
  }
  if (tool === 'arc') {
    // Start (unless a chain supplies it), then end, then a point the arc passes through.
    const need = draft.chain ? 2 : 3;
    if (pending.length < need) {
      const from = draft.chain ? pointUv(draft.sketch, draft.chain.last) : draft.pending[0];
      if (from && !apart(from, uv)) throw Error('Place the next point away from the previous one.');
      return { ...draft, pending };
    }
    let base = draft;
    if (!draft.chain) {
      const sketch = structuredClone(draft.sketch);
      const id = pointFor(sketch, pending[0]);
      base = { sketch, chain: { first: id, last: id }, pending: [] };
    }
    const [end, via] = pending.slice(-2);
    return extend(base, end, via);
  }
  if (pending.length < 2) return { ...draft, pending };
  const [a, b] = pending;
  const sketch = structuredClone(draft.sketch);
  if (tool === 'polygon') addPolygon(sketch, a, b, polygon);
  else if (tool === 'centerline') {
    if (!apart(a, b)) throw Error('Place the other end away from the first.');
    const [start, end] = [pointFor(sketch, a), pointFor(sketch, b)];
    const id = identity();
    sketch.entities.push({ id, kind: 'line', start, end, construction: true });
    // Snapped level or upright, it is meant to stay so.
    if (a[1] === b[1]) sketch.constraints.push({ id: identity(), kind: 'horizontal', refs: [id] });
    if (a[0] === b[0]) sketch.constraints.push({ id: identity(), kind: 'vertical', refs: [id] });
  } else if (tool === 'circle') {
    if (!apart(a, b)) throw Error('Place the rim away from the center.');
    const center = pointFor(sketch, a);
    sketch.entities.push({ id: identity(), kind: 'circle', center, radius: Math.hypot(b[0] - a[0], b[1] - a[1]) });
  } else {
    if (Math.abs(a[0] - b[0]) < SAME_POINT_MM || Math.abs(a[1] - b[1]) < SAME_POINT_MM) throw Error('A rectangle needs corners that differ in both U and V.');
    const corners: UV[] = [a, [b[0], a[1]], b, [a[0], b[1]]];
    const ids = corners.map(corner => pointFor(sketch, corner));
    ids.forEach((start, i) => {
      const id = identity();
      sketch.entities.push({ id, kind: 'line', start, end: ids[(i + 1) % 4] });
      sketch.constraints.push({ id: identity(), kind: i % 2 ? 'vertical' : 'horizontal', refs: [id] });
    });
  }
  return { sketch, chain: null, pending: [] };
}

/** A regular polygon that stays regular: its corners sit on a construction circle and its
 * sides are equal. Sized across the flats, a second construction circle touches the first side,
 * so that width can be dimensioned too. */
function addPolygon(sketch: SketchFeature, center: UV, to: UV, { sides, acrossFlats }: PolygonShape): void {
  if (!Number.isInteger(sides) || sides < MIN_SIDES || sides > MAX_SIDES) throw Error(`A polygon has ${MIN_SIDES} to ${MAX_SIDES} sides.`);
  if (!apart(center, to)) throw Error(acrossFlats ? 'Place the middle of a side away from the center.' : 'Place the corner away from the center.');
  const reach = Math.hypot(to[0] - center[0], to[1] - center[1]);
  const radius = acrossFlats ? reach / Math.cos(Math.PI / sides) : reach;
  const first = Math.atan2(to[1] - center[1], to[0] - center[0]) - (acrossFlats ? Math.PI / sides : 0);
  const middle = pointFor(sketch, center);
  const ring = identity();
  sketch.entities.push({ id: ring, kind: 'circle', center: middle, radius, construction: true });
  const corners = Array.from({ length: sides }, (_, i): UV => {
    const angle = first + i * 2 * Math.PI / sides;
    return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
  });
  requireCoordinates([Math.abs(center[0]) + radius, Math.abs(center[1]) + radius]);
  const ids = corners.map(corner => pointFor(sketch, corner));
  if (new Set(ids).size !== sides) throw Error('The sides are too short. Draw the polygon larger.');
  const lines = ids.map((start, i) => {
    const id = identity();
    sketch.entities.push({ id, kind: 'line', start, end: ids[(i + 1) % sides] });
    sketch.constraints.push({ id: identity(), kind: 'coincident', refs: [start, ring] });
    return id;
  });
  for (const line of lines.slice(1)) sketch.constraints.push({ id: identity(), kind: 'equal', refs: [lines[0], line] });
  if (acrossFlats) {
    const inner = identity();
    sketch.entities.push({ id: inner, kind: 'circle', center: middle, radius: reach, construction: true });
    sketch.constraints.push({ id: identity(), kind: 'tangent', refs: [lines[0], inner] });
  }
}

/** Join the end of the open run back to where it started. */
export function closeLoop(draft: Draft): Draft {
  if (!draft.chain || draft.chain.first === draft.chain.last) throw Error('Add at least one edge before closing the profile.');
  return extend(draft, pointUv(draft.sketch, draft.chain.first), null);
}

export const canCloseLoop = (draft: Draft): boolean => Boolean(draft.chain) && draft.chain!.first !== draft.chain!.last;

/** Abandon an unfinished shape, dropping a start point that no edge uses. */
export function endShape(draft: Draft): Draft {
  return { sketch: prune(draft.sketch), chain: null, pending: [] };
}

/** Remove points no curve uses, and whatever referred to them. */
function prune(sketch: SketchFeature): SketchFeature {
  const used = new Set(sketch.entities.flatMap(entityPoints));
  if (sketch.points.every(point => used.has(point.id))) return sketch;
  const next = structuredClone(sketch);
  next.points = next.points.filter(point => used.has(point.id));
  const keep = (id: string) => elementKind(next, id) !== undefined;
  next.constraints = next.constraints.filter(item => refsOf(item).every(keep));
  next.dimensions = next.dimensions.filter(item => refsOf(item).every(keep));
  return next;
}

/** Delete curves and points; a point takes the curves built on it with it. */
export function deleteElements(draft: Draft, ids: string[]): Draft {
  const sketch = structuredClone(draft.sketch);
  const gone = new Set(ids);
  sketch.entities = sketch.entities.filter(entity => !gone.has(entity.id) && !entityPoints(entity).some(id => gone.has(id)));
  const removed = new Set([...draft.sketch.entities.map(entity => entity.id), ...gone]);
  sketch.entities.forEach(entity => removed.delete(entity.id));
  sketch.constraints = sketch.constraints.filter(item => !refsOf(item).some(id => removed.has(id)));
  sketch.dimensions = sketch.dimensions.filter(item => !refsOf(item).some(id => removed.has(id)));
  return { sketch: prune(sketch), chain: null, pending: [] };
}

export function removeItem(draft: Draft, id: string): Draft {
  const sketch = structuredClone(draft.sketch);
  sketch.constraints = sketch.constraints.filter(item => item.id !== id);
  sketch.dimensions = sketch.dimensions.filter(item => item.id !== id);
  return { ...draft, sketch };
}

/** Where a pointer click lands: on a nearby point, else on the grid. */
export function snapPoint(draft: Draft, uv: UV, tolerance: number): UV {
  const grid = uv.map(value => Math.round(value / SKETCH_SNAP_MM) * SKETCH_SNAP_MM + 0) as unknown as UV;
  const near = pointAt(draft.sketch, uv, tolerance);
  return near ? [...pointUv(draft.sketch, near)] as unknown as UV : grid;
}

/** Add or replace the part's sketch. */
export function finishSketch(part: PartDocument, sketch: SketchFeature): PartDocument {
  closedProfile(profileOf(sketch));
  return part.features.some(feature => feature.id === sketch.id) ? replaceSketch(part, sketch) : addSketch(part, sketch);
}
