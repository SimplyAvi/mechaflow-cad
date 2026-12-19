import { ORIGIN, type SketchConstraint, type SketchDimension, type SketchEntity, type SketchFeature } from './documents';
import type { ProfileOutline, UV } from './profile';

/* Read-only questions about a sketch: what is where, what connects, what it is called. */

export type ElementKind = 'point' | SketchEntity['kind'];

export function pointUv(sketch: SketchFeature, id: string): UV {
  if (id === ORIGIN) return [0, 0];
  const point = sketch.points.find(item => item.id === id);
  if (!point) throw Error('Missing sketch point.');
  return point.uv;
}

export const entityOf = (sketch: SketchFeature, id: string): SketchEntity | undefined =>
  sketch.entities.find(entity => entity.id === id);

export function elementKind(sketch: SketchFeature, id: string): ElementKind | undefined {
  if (id === ORIGIN || sketch.points.some(point => point.id === id)) return 'point';
  return entityOf(sketch, id)?.kind;
}

/** The points an entity is built from. */
export const entityPoints = (entity: SketchEntity): string[] =>
  entity.kind === 'circle' ? [entity.center] : entity.kind === 'arc' ? [entity.start, entity.end, entity.center] : [entity.start, entity.end];

/** The points where an entity can join another. */
export const entityEnds = (entity: SketchEntity): string[] => entity.kind === 'circle' ? [] : [entity.start, entity.end];

/** A centerline or a guide circle: drawn to guide the sketch or to turn about, never part of the profile. */
export const isConstruction = (entity: SketchEntity): boolean => entity.kind !== 'arc' && entity.construction === true;
/** What a solid is built from: every curve but the construction ones. */
export const profileEntities = (sketch: SketchFeature): SketchEntity[] => sketch.entities.filter(entity => !isConstruction(entity));

export const radiusOf = (sketch: SketchFeature, entity: SketchEntity): number => {
  if (entity.kind === 'circle') return entity.radius;
  if (entity.kind === 'line') return 0;
  const start = pointUv(sketch, entity.start), center = pointUv(sketch, entity.center);
  return Math.hypot(start[0] - center[0], start[1] - center[1]);
};

/** Maps each point to the one standing for every point coincident with it. */
export function joinedPoints(sketch: SketchFeature): (id: string) => string {
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const next = parent.get(id);
    return next === undefined ? id : find(next);
  };
  for (const constraint of sketch.constraints) {
    if (constraint.kind !== 'coincident') continue;
    const [a, b] = constraint.refs;
    if (elementKind(sketch, a) !== 'point' || elementKind(sketch, b) !== 'point') continue;
    const [first, second] = [find(a), find(b)];
    if (first !== second) parent.set(second, first);
  }
  return find;
}

/** The sketch as the one outline a solid is built from, edges in order and then
 * the circles that cut holes in it. Throws when the edges are not one loop. */
export function profileOf(sketch: SketchFeature): ProfileOutline {
  const join = joinedPoints(sketch);
  const points = sketch.points.map(point => ({ id: point.id, uv: [...pointUv(sketch, point.id)] as [number, number] }));
  const circles = profileEntities(sketch).filter(entity => entity.kind === 'circle');
  const edges = profileEntities(sketch).filter(entity => entity.kind !== 'circle');
  if (!edges.length) return { points, entities: structuredClone(circles) };
  const rest = edges.map(entity => {
    const edge = structuredClone(entity) as Exclude<SketchEntity, { kind: 'circle' }>;
    edge.start = join(edge.start);
    edge.end = join(edge.end);
    return edge;
  });
  const ordered = rest.splice(0, 1);
  while (rest.length) {
    const tail = ordered.at(-1)!.end;
    const index = rest.findIndex(edge => edge.start === tail || edge.end === tail);
    if (index < 0) break;
    const [edge] = rest.splice(index, 1);
    if (edge.start !== tail) {
      [edge.start, edge.end] = [edge.end, edge.start];
      if (edge.kind === 'arc') edge.clockwise = !edge.clockwise;
    }
    ordered.push(edge);
  }
  if (rest.length) throw Error('Open profile: a part sketch needs exactly one closed loop.');
  // Arcs stay circular only if both ends sit exactly one radius from the center.
  const used = new Map(points.map(point => [point.id, point]));
  for (const edge of ordered) {
    if (edge.kind !== 'arc') continue;
    const center = used.get(edge.center)!.uv, start = used.get(edge.start)!.uv, end = used.get(edge.end)!.uv;
    const radius = Math.hypot(start[0] - center[0], start[1] - center[1]);
    const actual = Math.hypot(end[0] - center[0], end[1] - center[1]);
    if (actual > 0 && Math.abs(actual - radius) < 1e-6) end.splice(0, 2, center[0] + (end[0] - center[0]) * radius / actual, center[1] + (end[1] - center[1]) * radius / actual);
  }
  return { points, entities: [...ordered, ...structuredClone(circles)] };
}

export const isProfileClosed = (sketch: SketchFeature): boolean => {
  if (!profileEntities(sketch).length) return false;
  try {
    const edges = profileOf(sketch).entities.filter(entity => entity.kind !== 'circle');
    return !edges.length || (edges.length > 1 && edges.at(-1)!.end === edges[0].start);
  } catch {
    return false;
  }
};

const lineOf = (sketch: SketchFeature, id: string): [UV, UV] => {
  const line = entityOf(sketch, id);
  if (line?.kind !== 'line') throw Error('Missing sketch line.');
  return [pointUv(sketch, line.start), pointUv(sketch, line.end)];
};

/** How far `uv` stands off a line run on for ever: positive to the left of start to end. */
export function offLine(sketch: SketchFeature, line: string, uv: UV): number {
  const [a, b] = lineOf(sketch, line);
  const dx = b[0] - a[0], dy = b[1] - a[1];
  return (dx * (uv[1] - a[1]) - dy * (uv[0] - a[0])) / Math.hypot(dx, dy);
}

/** Where a line, run on for ever, comes nearest `uv`. */
function footOnLine(sketch: SketchFeature, line: string, uv: UV): UV {
  const [a, b] = lineOf(sketch, line);
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = ((uv[0] - a[0]) * dx + (uv[1] - a[1]) * dy) / (dx * dx + dy * dy);
  return [a[0] + dx * t, a[1] + dy * t];
}

/** The two places a distance is measured between. Between lines, they are taken halfway along
 * what the two run side by side, or halfway across the gap between their ends. */
export function distanceEnds(sketch: SketchFeature, item: Extract<SketchDimension, { kind: 'distance' | 'point-line' | 'line-line' }>): [UV, UV] {
  if (item.kind === 'distance') return [pointUv(sketch, item.start), pointUv(sketch, item.end)];
  if (item.kind === 'point-line') {
    const at = pointUv(sketch, item.point);
    return [at, footOnLine(sketch, item.line, at)];
  }
  const [a, b] = lineOf(sketch, item.a), [c, d] = lineOf(sketch, item.b);
  const along = (uv: UV) => (uv[0] - a[0]) * (b[0] - a[0]) + (uv[1] - a[1]) * (b[1] - a[1]);
  const low = Math.max(Math.min(along(a), along(b)), Math.min(along(c), along(d)));
  const high = Math.min(Math.max(along(a), along(b)), Math.max(along(c), along(d)));
  const t = (low + high) / 2 / along(b);
  const on = footOnLine(sketch, item.b, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
  return [on, footOnLine(sketch, item.a, on)];
}

/** Start angle and signed sweep of an arc, counter-clockwise positive. */
export function arcAngles(sketch: SketchFeature, arc: Extract<SketchEntity, { kind: 'arc' }>): { start: number; sweep: number } {
  const a = pointUv(sketch, arc.start), b = pointUv(sketch, arc.end), c = pointUv(sketch, arc.center);
  const start = Math.atan2(a[1] - c[1], a[0] - c[0]);
  let sweep = (Math.atan2(b[1] - c[1], b[0] - c[0]) - start + Math.PI * 2) % (Math.PI * 2);
  if (arc.clockwise) sweep -= Math.PI * 2;
  return { start, sweep };
}

/** Polyline through a curve, for drawing and picking. */
export function samples(sketch: SketchFeature, entity: SketchEntity): UV[] {
  if (entity.kind === 'line') return [pointUv(sketch, entity.start), pointUv(sketch, entity.end)];
  const center = pointUv(sketch, entity.center), radius = radiusOf(sketch, entity);
  const { start, sweep } = entity.kind === 'circle' ? { start: 0, sweep: Math.PI * 2 } : arcAngles(sketch, entity);
  return Array.from({ length: 97 }, (_, i): UV => [
    center[0] + radius * Math.cos(start + sweep * i / 96),
    center[1] + radius * Math.sin(start + sweep * i / 96),
  ]);
}

const segmentDistance = (p: UV, a: UV, b: UV): number => {
  const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length)) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t);
};

/** The point of a curve nearest `uv`, or null where the curve has none beside it: off the
 * end of a line or outside an arc's sweep. */
export function onCurve(sketch: SketchFeature, entity: SketchEntity, uv: UV): UV | null {
  if (entity.kind === 'line') {
    const a = pointUv(sketch, entity.start), b = pointUv(sketch, entity.end);
    const dx = b[0] - a[0], dy = b[1] - a[1], length = dx * dx + dy * dy;
    const t = length ? ((uv[0] - a[0]) * dx + (uv[1] - a[1]) * dy) / length : -1;
    return t > 0 && t < 1 ? [a[0] + dx * t, a[1] + dy * t] : null;
  }
  const center = pointUv(sketch, entity.center), radius = radiusOf(sketch, entity);
  const angle = Math.atan2(uv[1] - center[1], uv[0] - center[0]);
  if (entity.kind === 'arc') {
    const { start, sweep } = arcAngles(sketch, entity);
    const turn = Math.PI * 2, from = (((angle - start) * Math.sign(sweep || 1)) % turn + turn) % turn;
    if (from > Math.abs(sweep)) return null;
  }
  return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
}

/** The nearest point (including the origin) within `tolerance` millimetres. */
export function pointAt(sketch: SketchFeature, uv: UV, tolerance: number): string | null {
  let best: string | null = null, distance = tolerance;
  // Sketch points win over the origin where they coincide.
  for (const id of [...sketch.points.map(point => point.id), ORIGIN]) {
    const at = pointUv(sketch, id), next = Math.hypot(at[0] - uv[0], at[1] - uv[1]);
    if (next < distance || (next === distance && best === null)) [best, distance] = [id, next];
  }
  return best;
}

/** What a click selects: points take priority over the curves through them. */
export function elementAt(sketch: SketchFeature, uv: UV, tolerance: number): string | null {
  const point = pointAt(sketch, uv, tolerance);
  if (point) return point;
  let best: string | null = null, distance = tolerance;
  for (const entity of sketch.entities) {
    const path = samples(sketch, entity);
    for (let i = 1; i < path.length; i++) {
      const next = segmentDistance(uv, path[i - 1], path[i]);
      if (next <= distance) [best, distance] = [entity.id, next];
    }
  }
  return best;
}

const entityNames = { line: 'Line', arc: 'Arc', circle: 'Circle' } as const;

/** Stable, readable names for every selectable element, by id. */
export function elementNames(sketch: SketchFeature): Map<string, string> {
  const names = new Map<string, string>([[ORIGIN, 'Origin']]);
  const count = { line: 0, arc: 0, circle: 0 };
  let centerlines = 0, guides = 0;
  for (const entity of sketch.entities) {
    names.set(entity.id, !isConstruction(entity) ? `${entityNames[entity.kind]} ${++count[entity.kind]}`
      : entity.kind === 'line' ? `Centerline ${++centerlines}` : `Guide ${++guides}`);
  }
  for (const entity of sketch.entities) {
    if (entity.kind !== 'line' && !names.has(entity.center)) names.set(entity.center, `Center of ${names.get(entity.id)}`);
  }
  let points = 0;
  for (const point of sketch.points) if (!names.has(point.id)) names.set(point.id, `Point ${++points}`);
  return names;
}

/** Every id a constraint or dimension depends on. */
export function refsOf(item: SketchConstraint | SketchDimension): string[] {
  switch (item.kind) {
    case 'distance': return [item.start, item.end];
    case 'point-line': return [item.point, item.line];
    case 'line-line': return [item.a, item.b];
    case 'diameter': return [item.entityId];
    case 'angle': return [item.a, item.b];
    default: return item.refs ?? [];
  }
}
