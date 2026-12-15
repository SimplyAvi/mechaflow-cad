import { identity, type PartDocument, type SketchFeature } from './documents';
import { addDistanceDimension, addSketch, replaceSketch, scaleProfileToDimension, sketchOf } from './partAuthoring';
import { closedProfile, type UV } from './profile';

/* A sketch being drawn: one ordered loop of lines and semicircular arcs. It is a
 * detached copy until finishSketch, so cancelling leaves the part untouched. */

export type SketchTool = 'line' | 'arc';
const SAME_POINT_MM = 0.01;
/** Pointer clicks land on this grid, so right angles can be drawn without a solver. */
export const SKETCH_SNAP_MM = 1;
export const SKETCH_SNAP_TEXT = `clicks snap to ${SKETCH_SNAP_MM} mm`;

export function newSketch(planeId: string): SketchFeature {
  return { id: identity(), kind: 'sketch', name: 'Sketch', planeId, points: [], entities: [], dimensions: [], constraints: [], metadata: {} };
}

export const isClosed = (sketch: SketchFeature): boolean =>
  sketch.entities.length > 1 && sketch.entities.at(-1)!.end === sketch.entities[0].start;

const uvOf = (sketch: SketchFeature, id: string): UV => sketch.points.find(point => point.id === id)!.uv;
const apart = (a: UV, b: UV): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) >= SAME_POINT_MM;

/** Place the next endpoint. A point on the first one closes the loop. */
export function addPoint(sketch: SketchFeature, uv: [number, number], tool: SketchTool, clockwise = false): SketchFeature {
  if (uv.some(value => !Number.isFinite(value) || Math.abs(value) > 100000)) throw Error('Enter coordinates within 100,000 mm.');
  if (isClosed(sketch)) throw Error('This loop is closed. Finish the sketch, or undo the last point.');
  const next = structuredClone(sketch);
  const first = next.points[0];
  if (!first) {
    next.points.push({ id: identity(), uv });
    return next;
  }
  const lastId = next.entities.at(-1)?.end ?? first.id;
  const last = next.points.find(point => point.id === lastId)!;
  if (!apart(uv, last.uv)) throw Error('Place the next point away from the previous one.');
  const closing = !apart(uv, first.uv);
  const end = closing ? first : { id: identity(), uv };
  if (!closing) {
    if (next.points.some(point => !apart(point.uv, uv) && next.entities.some(edge => edge.start === point.id || edge.end === point.id))) {
      throw Error('The profile cannot pass through the same point twice.');
    }
    next.points.push(end);
  }
  if (tool === 'arc') {
    const center = { id: identity(), uv: [(last.uv[0] + end.uv[0]) / 2, (last.uv[1] + end.uv[1]) / 2] as [number, number] };
    next.points.push(center);
    next.entities.push({ id: identity(), kind: 'arc', start: last.id, end: end.id, center: center.id, clockwise });
  } else next.entities.push({ id: identity(), kind: 'line', start: last.id, end: end.id });
  next.constraints.push({ id: identity(), kind: 'coincident', pointId: last.id });
  // Refuse the closing edge rather than accept a loop that cannot become a solid.
  if (closing) closedProfile(next);
  return next;
}

/** Join the last point back to the first with a line. */
export function closeLoop(sketch: SketchFeature): SketchFeature {
  if (sketch.entities.length < 1) throw Error('Add at least one edge before closing the profile.');
  return isClosed(sketch) ? sketch : addPoint(sketch, [...uvOf(sketch, sketch.points[0].id)] as [number, number], 'line');
}

/** Remove the last edge, or the start point when there is no edge yet. */
export function undoPoint(sketch: SketchFeature): SketchFeature {
  const next = structuredClone(sketch);
  const removed = next.entities.pop();
  // Each edge recorded one coincidence at its start; take it back with the edge.
  const recorded = next.constraints.map(constraint => constraint.pointId).lastIndexOf(removed?.start ?? '');
  if (recorded >= 0) next.constraints.splice(recorded, 1);
  const used = new Set(next.entities.flatMap(edge => edge.kind === 'arc' ? [edge.start, edge.end, edge.center] : [edge.start, edge.end]));
  if (sketch.entities.length && !used.size) used.add(sketch.entities[0].start);
  next.points = next.points.filter(point => used.has(point.id));
  next.dimensions = next.dimensions.filter(dimension => used.has(dimension.start) && used.has(dimension.end));
  next.constraints = next.constraints.filter(constraint => used.has(constraint.pointId));
  return next;
}

/** The distance shown on the model: the stored dimension, else the first edge's chord. */
export function profileDimension(sketch: SketchFeature): { start: UV; end: UV; valueMm: number } | null {
  const stored = sketch.dimensions[0];
  const ids = stored ?? sketch.entities[0];
  if (!ids) return null;
  const start = uvOf(sketch, ids.start), end = uvOf(sketch, ids.end);
  return { start, end, valueMm: stored?.valueMm ?? Math.hypot(end[0] - start[0], end[1] - start[1]) };
}

/** Add or replace the part's sketch. The first edge gets a distance dimension. */
export function finishSketch(part: PartDocument, sketch: SketchFeature): PartDocument {
  closedProfile(sketch);
  const next = part.features.some(feature => feature.id === sketch.id) ? replaceSketch(part, sketch) : addSketch(part, sketch);
  return sketch.dimensions.length ? next : addDistanceDimension(next, sketch.id, sketch.entities[0].start, sketch.entities[0].end);
}

/** Resize a closed profile so that its dimensioned edge measures `valueMm`. */
export function resizeSketch(part: PartDocument, sketch: SketchFeature, valueMm: number): PartDocument {
  const finished = finishSketch(part, sketch);
  return scaleProfileToDimension(finished, sketch.id, sketchOf(finished)!.dimensions[0].id, valueMm);
}
