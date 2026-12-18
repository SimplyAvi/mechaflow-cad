import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import type { SketchDimension, SketchFeature } from './documents';
import type { PlaneFrame, SketchPlane, Vec3 } from './model';
import type { UV } from './profile';
import { arcAngles, entityOf, pointUv, radiusOf } from './sketchGeometry';
import { planePoint } from './SketchScene';
import type { DefinitionState, SketchAnalysis } from './sketchSolver';

/** A dimension value placed beside the geometry it drives. */
export interface SketchLabel {
  id: string;
  text: string;
  anchor: Vec3;
  /** Screen direction to push the label off its geometry, x right and y down. */
  offset: [number, number];
  state: DefinitionState;
}

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);
const degrees = (value: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(value);

export const dimensionText = (dimension: SketchDimension, units: AuthoringUnit): string =>
  dimension.kind === 'angle' ? `${degrees(dimension.valueDeg)}°`
    : `${dimension.kind === 'diameter' ? 'Ø ' : ''}${format(lengthFromMm(dimension.valueMm, units))} ${units}`;

/** Unit screen direction of a plane vector; the sketch view has U right and V up. */
const screenward = (u: number, v: number): [number, number] => {
  const length = Math.hypot(u, v) || 1;
  return [u / length, -v / length];
};

function place(sketch: SketchFeature, dimension: SketchDimension, middle: UV): { at: UV; offset: [number, number] } {
  if (dimension.kind === 'distance') {
    const a = pointUv(sketch, dimension.start), b = pointUv(sketch, dimension.end);
    const at: UV = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    let normal: UV = [a[1] - b[1], b[0] - a[0]];
    // Outward, away from the rest of the sketch.
    if (normal[0] * (at[0] - middle[0]) + normal[1] * (at[1] - middle[1]) < 0) normal = [-normal[0], -normal[1]];
    return { at, offset: screenward(...(normal as [number, number])) };
  }
  if (dimension.kind === 'diameter') {
    const entity = entityOf(sketch, dimension.entityId)!;
    if (entity.kind === 'line') return { at: middle, offset: [0, -1] };
    const center = pointUv(sketch, entity.center), radius = radiusOf(sketch, entity);
    const arc = entity.kind === 'arc' ? arcAngles(sketch, entity) : null;
    const angle = arc ? arc.start + arc.sweep / 2 : Math.PI / 4;
    return { at: [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)], offset: screenward(Math.cos(angle), Math.sin(angle)) };
  }
  // Inside the corner, a third of the way along the shorter line.
  const ends = [dimension.a, dimension.b].map((id, i): [UV, UV] => {
    const line = entityOf(sketch, id)!;
    if (line.kind !== 'line') return [middle, middle];
    const flip = i ? dimension.flipB : dimension.flipA;
    return [pointUv(sketch, flip ? line.end : line.start), pointUv(sketch, flip ? line.start : line.end)];
  });
  const corner: UV = [(ends[0][0][0] + ends[1][0][0]) / 2, (ends[0][0][1] + ends[1][0][1]) / 2];
  const rays = ends.map(([from, to]) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
    return { u: (to[0] - from[0]) / length, v: (to[1] - from[1]) / length, length };
  });
  const u = rays[0].u + rays[1].u, v = rays[0].v + rays[1].v;
  const reach = Math.min(rays[0].length, rays[1].length) / 3 / (Math.hypot(u, v) || 1);
  return { at: [corner[0] + u * reach, corner[1] + v * reach], offset: [0, 0] };
}

export function sketchLabels(plane: SketchPlane | PlaneFrame, sketch: SketchFeature, units: AuthoringUnit, analysis: SketchAnalysis | null): SketchLabel[] {
  const points = sketch.points.map(point => point.uv);
  const middle: UV = points.length
    ? [points.reduce((sum, p) => sum + p[0], 0) / points.length, points.reduce((sum, p) => sum + p[1], 0) / points.length]
    : [0, 0];
  const over = new Set([...analysis?.conflicting ?? [], ...analysis?.redundant ?? []]);
  return sketch.dimensions.map(dimension => {
    const { at, offset } = place(sketch, dimension, middle);
    return {
      id: dimension.id,
      text: dimensionText(dimension, units),
      anchor: planePoint(plane, at[0], at[1]).toArray(),
      offset,
      state: over.has(dimension.id) ? 'over' : 'full',
    };
  });
}
