import { identity, ORIGIN, type ConstraintKind, type FaceReference, type PartDocument, type SketchConstraint, type SketchDimension, type SketchEntity, type SketchFeature } from './documents';
import { addSketch, replaceSketch } from './partAuthoring';
import { closedProfile, type UV } from './profile';
import { accepts, measureDimension, satisfied } from './sketchConstraints';
import { elementKind, entityEnds, entityPoints, isConstruction, isProfileClosed, onCurve, pointAt, pointUv, profileEntities, profileOf, refsOf } from './sketchGeometry';
import type { SketchSolver } from './sketchSolver';

/* A sketch being drawn. It is a detached copy until finishSketch, so cancelling
 * leaves the part untouched. Every command returns a new draft. */

export type DrawTool = 'line' | 'rectangle' | 'circle' | 'arc' | 'centerline' | 'polygon';
export type SketchTool = DrawTool | 'select' | 'dimension';
export const isDrawTool = (tool: SketchTool): tool is DrawTool => tool !== 'select' && tool !== 'dimension';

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
export const SKETCH_SNAP_TEXT = `clicks snap to points, edges, level, upright and a ${SKETCH_SNAP_MM} mm grid`;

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

/** What a pointer position would tie new geometry to. */
export type Relation = 'coincident' | 'on-edge' | 'horizontal' | 'vertical';
export interface Snap { uv: UV; relation: Relation | null }

/** How far off level or upright a line may be drawn and still be meant as one. */
const ALIGN_SHARE = 0.6;

/** Whether the next click, after `placed` points, only sizes or bends the shape: a circle's
 * rim, a polygon's corner, an arc's bulge. Nothing is kept at that spot. */
export const isRim = (tool: SketchTool, placed: number): boolean =>
  tool === 'arc' ? placed > 1 : (tool === 'circle' || tool === 'polygon') && placed > 0;

/** Where a pointer lands while drawing: on a point, else on a curve, else on the grid,
 * turned level or upright with `anchor`, the start of the line being drawn. A rim lands on
 * points and the grid, and is tied to neither. */
export function snapClick(sketch: SketchFeature, anchor: UV | null, uv: UV, tolerance: number, rim = false): Snap {
  const near = pointAt(sketch, uv, tolerance);
  if (near) return { uv: [...pointUv(sketch, near)] as unknown as UV, relation: rim ? null : 'coincident' };
  const grid = uv.map(value => Math.round(value / SKETCH_SNAP_MM) * SKETCH_SNAP_MM + 0) as unknown as UV;
  if (rim) return { uv: grid, relation: null };
  const curve = sketch.entities.map(entity => onCurve(sketch, entity, uv)).filter((at): at is UV => at !== null)
    .map(at => ({ at, off: Math.hypot(at[0] - uv[0], at[1] - uv[1]) }))
    .sort((a, b) => a.off - b.off)[0];
  if (curve && curve.off <= tolerance * ALIGN_SHARE) return { uv: curve.at, relation: 'on-edge' };
  if (anchor) {
    const du = Math.abs(grid[0] - anchor[0]), dv = Math.abs(grid[1] - anchor[1]), reach = tolerance * ALIGN_SHARE;
    if (dv <= reach && du > tolerance) return { uv: [grid[0], anchor[1]], relation: 'horizontal' };
    if (du <= reach && dv > tolerance) return { uv: [anchor[0], grid[1]], relation: 'vertical' };
  }
  return { uv: grid, relation: null };
}

/** The relations new geometry was drawn into: lines that came out level or upright, and
 * new points lying on a curve that was already there. `tieRelations` keeps those the
 * solver accepts. */
export function inferRelations(before: SketchFeature, after: SketchFeature): SketchConstraint[] {
  const points = new Set(before.points.map(point => point.id));
  const entities = new Set(before.entities.map(entity => entity.id));
  const found: SketchConstraint[] = [];
  const related = (kind: SketchConstraint['kind'], refs: string[]) => {
    if (!after.constraints.some(item => item.kind === kind && refs.every(ref => item.refs.includes(ref)))) found.push({ id: identity(), kind, refs });
  };
  // A polygon is held regular by its own relations. Only its center was put on anything, and
  // a level side or a corner that happens to lie on an edge must not lock its turn.
  const ring = after.entities.find(entity => !entities.has(entity.id) && entity.kind === 'circle' && isConstruction(entity));
  for (const entity of after.entities) {
    if (ring || entities.has(entity.id) || entity.kind !== 'line') continue;
    const a = pointUv(after, entity.start), b = pointUv(after, entity.end);
    if (Math.abs(a[1] - b[1]) < SAME_POINT_MM) related('horizontal', [entity.id]);
    else if (Math.abs(a[0] - b[0]) < SAME_POINT_MM) related('vertical', [entity.id]);
  }
  for (const point of after.points) {
    if (points.has(point.id) || !apart(point.uv, [0, 0]) || (ring && !entityPoints(ring).includes(point.id))) continue;
    const curve = before.entities.find(entity => {
      const at = onCurve(before, entity, point.uv);
      return at !== null && !apart(at, point.uv);
    });
    const ofArc = after.entities.some(entity => entity.kind === 'arc' && entity.center === point.id);
    if (curve && !ofArc) related('coincident', [point.id, curve.id]);
  }
  return found;
}

/** A relation geometry was drawn into that is not one of its constraints. */
export type HeldRelation = Pick<SketchConstraint, 'kind' | 'refs'>;

/** Relations waiting for the solver or, once it has judged them, already implied by the
 * constraints there. */
export function heldRelations(sketch: SketchFeature): HeldRelation[] {
  const held = sketch.metadata.snapRelations;
  return Array.isArray(held) ? held.filter((item): item is HeldRelation =>
    Boolean(item) && typeof item === 'object' && Array.isArray(item.refs) && accepts(sketch, item.kind as ConstraintKind, item.refs)) : [];
}

export const withHeldRelations = (sketch: SketchFeature, held: HeldRelation[]): SketchFeature =>
  ({ ...sketch, metadata: { ...sketch.metadata, snapRelations: held.map(({ kind, refs }) => ({ kind, refs })) } });

/** Make constraints of the held relations the solver accepts. One that only repeats what
 * others already fix stays held; one that no longer fits the drawing is dropped. */
export function tieRelations(solver: SketchSolver, sketch: SketchFeature): SketchFeature {
  const waiting = heldRelations(sketch), implied: HeldRelation[] = [];
  let next = sketch;
  for (const relation of waiting) {
    const constraint = { ...relation, id: identity() };
    if (!satisfied(next, constraint)) continue;
    const tried = { ...next, constraints: [...next.constraints, constraint] };
    const { problem, conflicting, redundant } = solver.analyze(tried);
    if (problem || conflicting.length) continue;
    if (!redundant.length) next = tried;
    else if (!solver.analyze(next).redundant.length) implied.push(relation);
  }
  return next === sketch && implied.length === waiting.length ? sketch : withHeldRelations(next, implied);
}

/** Points a click joined new geometry to, marked as coincident while curves still meet there. Presentation only: the
 * shared point already holds them together, so it lives in the sketch's metadata. */
export function joinedPoints(sketch: SketchFeature): string[] {
  const held = sketch.metadata.joinedPoints;
  return Array.isArray(held) ? held.filter((id): id is string =>
    typeof id === 'string' && sketch.entities.filter(entity => entityPoints(entity).includes(id)).length > 1) : [];
}

/** Note the points new geometry was drawn onto: ones that already ended a curve, other
 * than the end of the run it continues. */
export function withJoins(before: Draft, after: Draft): Draft {
  const had = new Set(before.sketch.entities.map(entity => entity.id));
  const used = new Set(before.sketch.entities.flatMap(entityPoints));
  const continued = before.chain && before.chain.first !== before.chain.last ? before.chain.last : null;
  const joined = after.sketch.entities.filter(entity => !had.has(entity.id)).flatMap(entityPoints)
    .filter(id => used.has(id) && id !== continued);
  if (!joined.length) return after;
  const kept = new Set([...joinedPoints(after.sketch), ...joined]);
  return { ...after, sketch: { ...after.sketch, metadata: { ...after.sketch.metadata, joinedPoints: [...kept] } } };
}

/** A shape given its sizes by typing: the point that finishes it, and the dimensions that
 * hold what was typed. `cursor` says which way the shape was being drawn, and supplies
 * the second size when only the first was typed. */
export function sizedShape(draft: Draft, tool: DrawTool, cursor: UV | null, first: number, second: number | null): { draft: Draft; dimensions: SketchDimension[] } {
  const anchor = tool === 'line' && draft.chain ? pointUv(draft.sketch, draft.chain.last) : draft.pending[0];
  if (!anchor || tool === 'arc') throw Error('Place the first point before typing a size.');
  const size = (value: number) => {
    if (!Number.isFinite(value) || value <= 0 || value > 100000) throw Error('Enter a size greater than zero and at most 100,000 mm.');
    return value;
  };
  const toward: UV = cursor ? [cursor[0] - anchor[0], cursor[1] - anchor[1]] : [1, 1];
  let to: UV;
  if (tool === 'line') {
    const angle = second === null ? Math.atan2(cursor ? toward[1] : 0, toward[0]) : second * Math.PI / 180;
    if (!Number.isFinite(angle)) throw Error('Enter the angle in degrees.');
    const along = (value: number) => Math.round(value * 1e9) / 1e9 + 0;
    to = [along(anchor[0] + size(first) * Math.cos(angle)), along(anchor[1] + first * Math.sin(angle))];
  } else if (tool === 'circle') {
    to = [anchor[0] + size(first) / 2, anchor[1]];
  } else {
    const height = second ?? Math.max(SKETCH_SNAP_MM, Math.abs(Math.round(toward[1])));
    to = [anchor[0] + (toward[0] < 0 ? -1 : 1) * size(first), anchor[1] + (toward[1] < 0 ? -1 : 1) * size(height)];
  }
  const next = addPoint(draft, to, tool);
  const had = new Set(draft.sketch.entities.map(entity => entity.id));
  const made: SketchEntity[] = next.sketch.entities.filter(entity => !had.has(entity.id));
  // A rectangle's sizes go on its first two sides; a line or circle is the one new curve.
  const sized = tool === 'rectangle' ? made.slice(0, second === null ? 1 : 2) : made.slice(0, 1);
  return { draft: next, dimensions: sized.map(entity => measureDimension(next.sketch, [entity.id])!) };
}

/** Add or replace the part's sketch. */
export function finishSketch(part: PartDocument, sketch: SketchFeature): PartDocument {
  closedProfile(profileOf(sketch));
  return part.features.some(feature => feature.id === sketch.id) ? replaceSketch(part, sketch) : addSketch(part, sketch);
}
