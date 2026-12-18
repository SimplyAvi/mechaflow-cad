import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import type { ConstraintKind, SketchDimension, SketchFeature } from './documents';
import type { PlaneFrame, SketchPlane, Vec3 } from './model';
import type { UV } from './profile';
import { arcAngles, elementKind, entityOf, onCurve, pointUv, radiusOf, refsOf, samples } from './sketchGeometry';
import { joinedPoints } from './sketchDraft';
import { planePoint } from './SketchScene';
import type { DefinitionState, SketchAnalysis } from './sketchSolver';

/* Dimensions and relations as they are drawn on the sketch: where the value sits, and
 * the lines and arrows that say what it measures. */

/** A dimension drawn on its sketch. */
export interface SketchLabel {
  id: string;
  text: string;
  anchor: Vec3;
  /** Screen nudge of the value off its anchor, x right and y down. */
  offset: [number, number];
  state: DefinitionState;
  /** Extension and dimension lines. */
  lines: Vec3[][];
  /** Arrow heads, each at `tip` pointing away from `tail`. */
  arrows: { tip: Vec3; tail: Vec3 }[];
}

/** A relation shown as a small mark beside the geometry it holds. */
export interface RelationMark { id: string; kind: ConstraintKind | 'on-edge'; at: Vec3 }

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
const degrees = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);

export const dimensionText = (dimension: SketchDimension, units: AuthoringUnit): string =>
  dimension.kind === 'angle' ? `${degrees(dimension.valueDeg)}°`
    : `${dimension.kind === 'diameter' ? 'Ø ' : ''}${format(lengthFromMm(dimension.valueMm, units))} ${units}`;

const add = (a: UV, b: UV, k = 1): UV => [a[0] + b[0] * k, a[1] + b[1] * k];
const minus = (a: UV, b: UV): UV => [a[0] - b[0], a[1] - b[1]];
const dot = (a: UV, b: UV): number => a[0] * b[0] + a[1] * b[1];
const unit = (a: UV): UV => {
  const length = Math.hypot(a[0], a[1]);
  return length ? [a[0] / length, a[1] / length] : [1, 0];
};

/** The middle of the drawing, and how far a dimension stands off it when not placed. */
function frame(sketch: SketchFeature): { middle: UV; reach: number } {
  const points = sketch.entities.flatMap(entity => samples(sketch, entity));
  if (!points.length) return { middle: [0, 0], reach: 10 };
  const u = points.map(point => point[0]), v = points.map(point => point[1]);
  const low: UV = [Math.min(...u), Math.min(...v)], high: UV = [Math.max(...u), Math.max(...v)];
  return {
    middle: [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2],
    reach: Math.min(60, Math.max(10, 0.15 * Math.max(high[0] - low[0], high[1] - low[1]))),
  };
}

function lineEnds(sketch: SketchFeature, id: string, flip: boolean): [UV, UV] | null {
  const line = entityOf(sketch, id);
  if (line?.kind !== 'line') return null;
  return [pointUv(sketch, flip ? line.end : line.start), pointUv(sketch, flip ? line.start : line.end)];
}

/** Where an angle's two lines cross, if they do. */
function crossing([a, b]: [UV, UV], [c, d]: [UV, UV]): UV | null {
  const u = minus(b, a), v = minus(d, c);
  const det = u[0] * v[1] - u[1] * v[0];
  if (Math.abs(det) < 1e-9) return null;
  const t = ((c[0] - a[0]) * v[1] - (c[1] - a[1]) * v[0]) / det;
  return add(a, u, t);
}

/** The point a dimension's placement is measured from, so it follows the geometry. */
export function dimensionOrigin(sketch: SketchFeature, dimension: SketchDimension): UV {
  if (dimension.kind === 'distance') {
    const a = pointUv(sketch, dimension.start), b = pointUv(sketch, dimension.end);
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  }
  if (dimension.kind === 'diameter') {
    const entity = entityOf(sketch, dimension.entityId);
    return !entity || entity.kind === 'line' ? [0, 0] : pointUv(sketch, entity.center);
  }
  const a = lineEnds(sketch, dimension.a, dimension.flipA), b = lineEnds(sketch, dimension.b, dimension.flipB);
  if (!a || !b) return [0, 0];
  return crossing(a, b) ?? [(a[0][0] + b[0][0]) / 2, (a[0][1] + b[0][1]) / 2];
}

/** Where the user put each value, as offsets from `dimensionOrigin`. Presentation only,
 * so it lives in the sketch's metadata and a sketch without it is drawn by default. */
function placements(sketch: SketchFeature): Record<string, unknown> {
  const held = sketch.metadata.dimensionPlacement;
  return held && typeof held === 'object' && !Array.isArray(held) ? held as Record<string, unknown> : {};
}
function placementOf(sketch: SketchFeature, id: string): UV | null {
  const held = placements(sketch)[id];
  return Array.isArray(held) && held.length === 2 && held.every(Number.isFinite) ? held as unknown as UV : null;
}

/** Put a dimension's value at `at`, a point of the sketch plane. */
export function withPlacement(sketch: SketchFeature, id: string, at: UV): SketchFeature {
  const dimension = sketch.dimensions.find(item => item.id === id);
  if (!dimension) return sketch;
  const offset = minus(at, dimensionOrigin(sketch, dimension)).map(value => Math.round(value * 100) / 100 + 0);
  const kept = Object.entries(placements(sketch)).filter(([key]) => sketch.dimensions.some(item => item.id === key));
  return { ...sketch, metadata: { ...sketch.metadata, dimensionPlacement: { ...Object.fromEntries(kept), [id]: offset } } };
}

interface Drawn { at: UV; lines: UV[][]; arrows: { tip: UV; tail: UV }[] }

/** The lines of a dimension with its value at `placed` from the origin, or by default. */
function draw(sketch: SketchFeature, dimension: SketchDimension, placed: UV | null, shape: ReturnType<typeof frame>): Drawn {
  const { middle, reach } = shape;
  const origin = dimensionOrigin(sketch, dimension);
  if (dimension.kind === 'distance') {
    const a = pointUv(sketch, dimension.start), b = pointUv(sketch, dimension.end);
    const along = unit(minus(b, a));
    let normal: UV = [-along[1], along[0]];
    // Outward by default, away from the rest of the sketch.
    if (!placed && dot(normal, minus(origin, middle)) < 0) normal = [-normal[0], -normal[1]];
    const off = placed ? dot(placed, normal) : reach;
    const shift = placed ? dot(placed, along) : 0;
    const from = add(a, normal, off), to = add(b, normal, off), at = add(add(origin, normal, off), along, shift);
    const half = Math.hypot(b[0] - a[0], b[1] - a[1]) / 2;
    const over = Math.sign(off || 1) * reach * 0.15;
    // A value dragged past an end carries the dimension line out to it.
    const line = shift > half ? [from, at] : shift < -half ? [at, to] : [from, to];
    return {
      at,
      lines: [line, [a, add(from, normal, over)], [b, add(to, normal, over)]],
      arrows: [{ tip: from, tail: to }, { tip: to, tail: from }],
    };
  }
  if (dimension.kind === 'diameter') {
    const entity = entityOf(sketch, dimension.entityId);
    if (!entity || entity.kind === 'line') return { at: origin, lines: [], arrows: [] };
    const radius = radiusOf(sketch, entity);
    const arc = entity.kind === 'arc' ? arcAngles(sketch, entity) : null;
    const angle = arc ? arc.start + arc.sweep / 2 : Math.PI / 4;
    const offset: UV = placed ?? [(radius + reach) * Math.cos(angle), (radius + reach) * Math.sin(angle)];
    const toward = Math.hypot(offset[0], offset[1]) > 1e-9 ? unit(offset) : unit([Math.cos(angle), Math.sin(angle)]);
    const at = add(origin, offset), far = add(origin, toward, -radius), near = add(origin, toward, radius);
    const end = Math.hypot(offset[0], offset[1]) > radius ? at : near;
    return { at, lines: [[far, end]], arrows: [{ tip: far, tail: near }, { tip: near, tail: far }] };
  }
  const a = lineEnds(sketch, dimension.a, dimension.flipA), b = lineEnds(sketch, dimension.b, dimension.flipB);
  if (!a || !b) return { at: middle, lines: [], arrows: [] };
  const from = Math.atan2(a[1][1] - a[0][1], a[1][0] - a[0][0]);
  let turn = Math.atan2(b[1][1] - b[0][1], b[1][0] - b[0][0]) - from;
  turn = Math.atan2(Math.sin(turn), Math.cos(turn));
  const shortest = Math.min(Math.hypot(...minus(a[1], a[0])), Math.hypot(...minus(b[1], b[0])));
  const radius = placed ? Math.max(reach * 0.3, Math.hypot(placed[0], placed[1])) : shortest * 0.4;
  const on = (angle: number): UV => add(origin, [Math.cos(angle), Math.sin(angle)], radius);
  const arc = Array.from({ length: 33 }, (_, i) => on(from + turn * i / 32));
  return {
    at: placed ? add(origin, placed) : on(from + turn / 2),
    lines: [arc, [origin, on(from)], [origin, on(from + turn)]],
    arrows: [{ tip: arc[0], tail: arc[3] }, { tip: arc[32], tail: arc[29] }],
  };
}

/** One dimension drawn on `plane`. `at`, a point of the plane, overrides its placement:
 * a dimension not yet placed follows the pointer this way. */
export function sketchLabel(plane: SketchPlane | PlaneFrame, sketch: SketchFeature, dimension: SketchDimension, units: AuthoringUnit, state: DefinitionState, at?: UV): SketchLabel {
  const placed = at ? minus(at, dimensionOrigin(sketch, dimension)) : placementOf(sketch, dimension.id);
  const drawn = draw(sketch, dimension, placed, frame(sketch));
  const world = (uv: UV): Vec3 => planePoint(plane, uv[0], uv[1]).toArray();
  return {
    id: dimension.id, text: dimensionText(dimension, units), anchor: world(drawn.at), offset: [0, 0], state,
    lines: drawn.lines.map(line => line.map(world)),
    arrows: drawn.arrows.map(arrow => ({ tip: world(arrow.tip), tail: world(arrow.tail) })),
  };
}

export function sketchLabels(plane: SketchPlane | PlaneFrame, sketch: SketchFeature, units: AuthoringUnit, analysis: SketchAnalysis | null): SketchLabel[] {
  const over = new Set([...analysis?.conflicting ?? [], ...analysis?.redundant ?? []]);
  return sketch.dimensions.map(dimension => sketchLabel(plane, sketch, dimension, units, over.has(dimension.id) ? 'over' : 'full'));
}

/** Where each constraint's mark goes: beside the middle of a curve it names, or on its point. */
export function relationMarks(plane: SketchPlane | PlaneFrame, sketch: SketchFeature): RelationMark[] {
  const middleOf = (ref: string): UV => {
    const entity = entityOf(sketch, ref);
    if (!entity) return pointUv(sketch, ref);
    const path = samples(sketch, entity);
    if (entity.kind === 'line') return [(path[0][0] + path[1][0]) / 2, (path[0][1] + path[1][1]) / 2];
    return path[Math.floor(path.length * 0.375)];
  };
  const mark = (id: string, kind: RelationMark['kind'], uv: UV): RelationMark => ({ id, kind, at: planePoint(plane, uv[0], uv[1]).toArray() });
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((ref, index) => ref === b[index]);
  const heldRelations = Array.isArray(sketch.metadata.snapRelations) ? sketch.metadata.snapRelations.filter((item): item is { kind: ConstraintKind; refs: string[] } =>
    Boolean(item) && typeof item === 'object' && 'kind' in item && 'refs' in item && Array.isArray(item.refs) && item.refs.every((ref: unknown) => typeof ref === 'string')) : [];
  const stillHolds = (relation: { kind: ConstraintKind; refs: string[] }) => {
    if (relation.kind === 'horizontal' || relation.kind === 'vertical') {
      const entity = entityOf(sketch, relation.refs[0]);
      if (entity?.kind !== 'line') return false;
      const a = pointUv(sketch, entity.start), b = pointUv(sketch, entity.end);
      return relation.kind === 'horizontal' ? Math.abs(a[1] - b[1]) < 0.01 : Math.abs(a[0] - b[0]) < 0.01;
    }
    if (relation.kind !== 'coincident' || relation.refs.length < 2) return false;
    const first = relation.refs[0], second = relation.refs[1];
    if (entityOf(sketch, second)) {
      const at = onCurve(sketch, entityOf(sketch, second)!, pointUv(sketch, first));
      return at !== null && Math.hypot(at[0] - pointUv(sketch, first)[0], at[1] - pointUv(sketch, first)[1]) < 0.01;
    }
    return Math.hypot(...pointUv(sketch, first).map((value, index) => value - pointUv(sketch, second)[index]) as [number, number]) < 0.01;
  };
  const held = sketch.constraints.flatMap(constraint => {
    const refs = refsOf(constraint).filter(ref => elementKind(sketch, ref));
    if (!refs.length) return [];
    // A relation between a point and a curve is marked at the point, as lying on the
    // curve; between curves, on each.
    if (constraint.kind !== 'coincident') return refs.map((ref, i) => mark(`${constraint.id}:${i}`, constraint.kind, middleOf(ref)));
    return [mark(`${constraint.id}:0`, refs.slice(1).some(ref => entityOf(sketch, ref)) ? 'on-edge' : 'coincident', middleOf(refs[0]))];
  });
  const pending = heldRelations.flatMap((relation, index) => {
    if (!relation.refs.every(ref => elementKind(sketch, ref))) return [];
    if (!stillHolds(relation)) return [];
    if (sketch.constraints.some(item => item.kind === relation.kind && same(item.refs, relation.refs))) return [];
    const refs = relation.refs.filter(ref => elementKind(sketch, ref));
    if (!refs.length) return [];
    return [mark(`snap:${index}`, relation.kind === 'coincident' && refs.slice(1).some(ref => entityOf(sketch, ref)) ? 'on-edge' : relation.kind, middleOf(refs[0]))];
  });
  const marks = [...held, ...pending, ...joinedPoints(sketch).map(id => mark(`joined:${id}`, 'coincident', pointUv(sketch, id)))];
  // Several constraints can say the same thing in the same place, as a polygon's equal sides do.
  return [...new Map(marks.map(item => [`${item.kind}:${item.at.join()}`, item])).values()];
}
