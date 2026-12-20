import { identity, ORIGIN, type ConstraintKind, type SketchConstraint, type SketchDimension, type SketchEntity, type SketchFeature } from './documents';
import { distanceEnds, elementKind, entityEnds, entityOf, joinedPoints, offLine, pointUv, radiusOf, type ElementKind } from './sketchGeometry';

/* Which constraints and dimensions make sense for which elements. The ribbon asks
 * before offering a command; document loading asks before trusting a file. */

export const constraintKinds: ConstraintKind[] = ['coincident', 'horizontal', 'vertical', 'parallel', 'perpendicular', 'equal', 'tangent'];

export const constraintNeeds: Record<ConstraintKind, string> = {
  coincident: 'Select two points, or a point and a curve.',
  horizontal: 'Select one or more lines, or two points.',
  vertical: 'Select one or more lines, or two points.',
  parallel: 'Select two lines.',
  perpendicular: 'Select two lines.',
  equal: 'Select two lines, or two circles or arcs.',
  tangent: 'Select a line and a circle or arc, or two circles or arcs.',
};

const isRound = (kind: ElementKind | undefined) => kind === 'circle' || kind === 'arc';

/** Whether these elements, in this order, can carry the constraint. */
export function accepts(sketch: SketchFeature, kind: ConstraintKind, refs: string[]): boolean {
  const kinds = refs.map(id => elementKind(sketch, id));
  if (kinds.some(item => !item) || new Set(refs).size !== refs.length) return false;
  const [a, b] = kinds;
  switch (kind) {
    case 'coincident': {
      if (refs.length !== 2 || a !== 'point') return false;
      if (b === 'point') return true;
      const entity = entityOf(sketch, refs[1])!;
      return !entityEnds(entity).includes(refs[0]);
    }
    case 'horizontal':
    case 'vertical':
      return refs.length === 1 ? a === 'line' : refs.length === 2 && a === 'point' && b === 'point';
    case 'parallel':
    case 'perpendicular': return refs.length === 2 && a === 'line' && b === 'line';
    case 'equal': return refs.length === 2 && ((a === 'line' && b === 'line') || (isRound(a) && isRound(b)));
    case 'tangent': return refs.length === 2 && ((a === 'line' && isRound(b)) || (isRound(a) && isRound(b)));
  }
}

const MET = 1e-6;

/** Whether the geometry actually honours a constraint or dimension. The solver can
 * stop short of a solution without saying so, so every result is measured again. */
export function satisfied(sketch: SketchFeature, item: SketchConstraint | SketchDimension): boolean {
  const vector = (from: string, to: string) => {
    const a = pointUv(sketch, from), b = pointUv(sketch, to);
    return [b[0] - a[0], b[1] - a[1]] as const;
  };
  const size = (v: readonly [number, number]) => Math.hypot(v[0], v[1]);
  const cross = (u: readonly [number, number], v: readonly [number, number]) => u[0] * v[1] - u[1] * v[0];
  const entity = (id: string) => entityOf(sketch, id)!;
  const line = (id: string) => entity(id) as Extract<SketchEntity, { kind: 'line' }>;
  const along = (id: string) => vector(line(id).start, line(id).end);
  const off = (point: string, id: string) => Math.abs(offLine(sketch, id, pointUv(sketch, point)));
  const near = (actual: number, wanted: number) => Math.abs(actual - wanted) <= MET * Math.max(1, Math.abs(wanted));

  switch (item.kind) {
    case 'distance': return near(item.axis ? vector(item.start, item.end)[item.axis === 'u' ? 0 : 1] : size(vector(item.start, item.end)), item.valueMm);
    case 'point-line': return near(off(item.point, item.line), item.valueMm);
    case 'line-line': {
      const [a, b] = [along(item.a), along(item.b)];
      return Math.abs(cross(a, b)) / (size(a) * size(b)) <= MET && near(off(line(item.b).start, item.a), item.valueMm);
    }
    case 'diameter': return near(radiusOf(sketch, entity(item.entityId)) * 2, item.valueMm);
    case 'angle': {
      const [a, b] = [along(item.a), along(item.b)];
      const flip = (item.flipA === item.flipB ? 1 : -1);
      const degrees = Math.atan2(flip * cross(a, b), flip * (a[0] * b[0] + a[1] * b[1])) * 180 / Math.PI;
      return Math.abs(degrees - item.sign * item.valueDeg) <= 1e-4;
    }
    case 'coincident': {
      const [point, target] = item.refs;
      if (elementKind(sketch, target) === 'point') return size(vector(point, target)) <= MET;
      const curve = entity(target);
      return curve.kind === 'line' ? off(point, target) <= MET : near(size(vector(curve.center, point)), radiusOf(sketch, curve));
    }
    case 'horizontal':
    case 'vertical': {
      const [from, to] = item.refs.length === 1 ? entityEnds(entity(item.refs[0])) : item.refs;
      return Math.abs(vector(from, to)[item.kind === 'horizontal' ? 1 : 0]) <= MET;
    }
    case 'parallel':
    case 'perpendicular': {
      const [a, b] = item.refs.map(along);
      const measure = item.kind === 'parallel' ? cross(a, b) : a[0] * b[0] + a[1] * b[1];
      return Math.abs(measure) / (size(a) * size(b)) <= MET;
    }
    case 'equal': {
      const [a, b] = item.refs.map(id => entity(id).kind === 'line' ? size(along(id)) : radiusOf(sketch, entity(id)));
      return near(a, b);
    }
    case 'tangent': {
      const [a, b] = item.refs.map(entity);
      const radius = radiusOf(sketch, b);
      if (a.kind === 'line') return near(off((b as Extract<SketchEntity, { kind: 'arc' | 'circle' }>).center, a.id), radius);
      const centers = size(vector(a.center, (b as Extract<SketchEntity, { kind: 'arc' | 'circle' }>).center));
      return near(centers, radiusOf(sketch, a) + radius) || near(centers, Math.abs(radiusOf(sketch, a) - radius));
    }
  }
}

/** The constraints the selection would add, as reference lists. Empty when it does not fit. */
export function constraintRefs(sketch: SketchFeature, kind: ConstraintKind, selection: string[]): string[][] {
  const kinds = selection.map(id => elementKind(sketch, id));
  if ((kind === 'horizontal' || kind === 'vertical') && kinds.length && kinds.every(item => item === 'line')) {
    return selection.map(id => [id]);
  }
  // Either click order works: put the point, or the line, first.
  const first = kind === 'coincident' ? 'point' : kind === 'tangent' ? 'line' : null;
  const ordered = first && kinds[1] === first && kinds[0] !== first ? [...selection].reverse() : selection;
  return accepts(sketch, kind, ordered) ? [ordered] : [];
}

/** Why the selection cannot take this constraint now, or nothing when it can. */
export function constraintProblem(sketch: SketchFeature, kind: ConstraintKind, selection: string[]): string | undefined {
  const sets = constraintRefs(sketch, kind, selection);
  if (!sets.length) return constraintNeeds[kind];
  const join = joinedPoints(sketch);
  if (kind === 'coincident' && sets.every(([a, b]) => elementKind(sketch, b) === 'point' && join(a) === join(b))) return 'These points already coincide.';
  const has = (refs: string[]) => sketch.constraints.some(item =>
    item.kind === kind && item.refs.length === refs.length && refs.every(ref => item.refs.includes(ref)));
  return sets.every(has) ? 'That constraint is already there.' : undefined;
}

export function withConstraint(sketch: SketchFeature, kind: ConstraintKind, selection: string[]): SketchFeature {
  const problem = constraintProblem(sketch, kind, selection);
  if (problem) throw Error(problem);
  const next = structuredClone(sketch);
  for (const refs of constraintRefs(sketch, kind, selection)) next.constraints.push({ id: identity(), kind, refs });
  return next;
}

/** Signed angle in degrees from line a to line b, each measured away from a shared corner. */
function measureAngle(sketch: SketchFeature, a: string, b: string) {
  const first = entityOf(sketch, a), second = entityOf(sketch, b);
  if (first?.kind !== 'line' || second?.kind !== 'line') throw Error('Select two lines.');
  const join = joinedPoints(sketch);
  const shared = entityEnds(first).map(join).find(id => entityEnds(second).map(join).includes(id));
  const flipA = shared !== undefined && join(first.end) === shared, flipB = shared !== undefined && join(second.end) === shared;
  const direction = (line: typeof first, flip: boolean) => {
    const from = pointUv(sketch, flip ? line.end : line.start), to = pointUv(sketch, flip ? line.start : line.end);
    return [to[0] - from[0], to[1] - from[1]];
  };
  const u = direction(first, flipA), v = direction(second, flipB);
  const degrees = Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1]) * 180 / Math.PI;
  return { flipA, flipB, sign: (degrees < 0 ? -1 : 1) as 1 | -1, valueDeg: Math.abs(degrees) };
}

/** Lines within this of each other's direction are taken to be parallel: their distance is
 * what is measured, not the angle between them. */
const PARALLEL_DEG = 0.5;
/** Nearer than this and there is no distance to dimension. */
const APART_MM = 1e-6;

/** Whether the relations keep this point on the line, as one of its ends or anywhere along it. */
function heldOn(sketch: SketchFeature, point: string, line: string): boolean {
  const join = joinedPoints(sketch), at = join(point);
  return entityEnds(entityOf(sketch, line)!).some(end => join(end) === at)
    || sketch.constraints.some(item => item.kind === 'coincident' && item.refs[1] === line && join(item.refs[0]) === at);
}

/** The dimension the selection asks for, carrying the value measured now; none when the
 * selection has no size, as a point on the line it was picked with has not. */
export function measureDimension(sketch: SketchFeature, selection: string[]): SketchDimension | null {
  const kinds = selection.map(id => elementKind(sketch, id));
  const distance = (start: string, end: string): SketchDimension => {
    const a = pointUv(sketch, start), b = pointUv(sketch, end);
    return { id: identity(), kind: 'distance', start, end, valueMm: Math.hypot(b[0] - a[0], b[1] - a[1]) };
  };
  if (selection.length === 1) {
    const entity = entityOf(sketch, selection[0]);
    if (!entity) return null;
    return entity.kind === 'line' ? distance(entity.start, entity.end)
      : { id: identity(), kind: 'diameter', entityId: entity.id, valueMm: radiusOf(sketch, entity) * 2 };
  }
  if (selection.length !== 2) return null;
  if (kinds[0] === 'point' && kinds[1] === 'point') return distance(selection[0], selection[1]);
  if (kinds[0] === 'line' && kinds[1] === 'line') {
    const [a, b] = selection;
    const angle = measureAngle(sketch, a, b);
    if (angle.valueDeg >= PARALLEL_DEG && angle.valueDeg <= 180 - PARALLEL_DEG) return { id: identity(), kind: 'angle', a, b, ...angle };
    // Lines that meet have no distance, however nearly they run the same way.
    const meets = (on: string, other: string) => entityEnds(entityOf(sketch, on)!).some(end => heldOn(sketch, end, other));
    if (meets(a, b) || meets(b, a)) return null;
    const between: SketchDimension = { id: identity(), kind: 'line-line', a, b, valueMm: 0 };
    const [from, to] = distanceEnds(sketch, between);
    const valueMm = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return valueMm > APART_MM ? { ...between, valueMm } : null;
  }
  // A point and a line, in either order.
  const [point, line] = kinds[0] === 'point' ? selection : [selection[1], selection[0]];
  if (elementKind(sketch, point) !== 'point' || elementKind(sketch, line) !== 'line') return null;
  if (heldOn(sketch, point, line)) return null;
  const valueMm = Math.abs(offLine(sketch, line, pointUv(sketch, point)));
  return valueMm > APART_MM ? { id: identity(), kind: 'point-line', point, line, valueMm } : null;
}

/** An existing dimension of the same thing, so editing replaces it rather than stacking. */
export function sameDimension(sketch: SketchFeature, wanted: SketchDimension): SketchDimension | undefined {
  const pair = (a: string, b: string, c: string, d: string) => (a === c && b === d) || (a === d && b === c);
  return sketch.dimensions.find(item =>
    item.kind === 'distance' && wanted.kind === 'distance' ? item.axis === wanted.axis && pair(item.start, item.end, wanted.start, wanted.end)
      : item.kind === 'angle' && wanted.kind === 'angle' ? pair(item.a, item.b, wanted.a, wanted.b)
        : item.kind === 'line-line' && wanted.kind === 'line-line' ? pair(item.a, item.b, wanted.a, wanted.b)
          : item.kind === 'point-line' && wanted.kind === 'point-line' ? item.point === wanted.point && item.line === wanted.line
        : item.kind === 'diameter' && wanted.kind === 'diameter' && item.entityId === wanted.entityId);
}

export const dimensionValue = (dimension: SketchDimension): number =>
  dimension.kind === 'angle' ? dimension.valueDeg : dimension.valueMm;

/** Add the dimension, or change the one already there. */
export function withDimension(sketch: SketchFeature, dimension: SketchDimension, value: number): SketchFeature {
  if (dimension.kind === 'angle') {
    if (!Number.isFinite(value) || value <= 0 || value >= 180) throw Error('Enter an angle between 0 and 180 degrees.');
  } else if (!Number.isFinite(value) || value <= 0 || value > 100000) throw Error('Dimension must be greater than zero and at most 100,000 mm.');
  if (dimension.kind === 'distance' && (dimension.start === dimension.end || [dimension.start, dimension.end].every(id => id === ORIGIN))) {
    throw Error('Choose two distinct sketch points.');
  }
  const next = structuredClone(sketch);
  const updated = dimension.kind === 'angle' ? { ...dimension, valueDeg: value } : { ...dimension, valueMm: value };
  const existing = sameDimension(next, dimension);
  if (existing) {
    next.dimensions = next.dimensions.map(item => item === existing ? { ...updated, id: existing.id } : item);
  } else next.dimensions.push(updated);
  return next;
}
