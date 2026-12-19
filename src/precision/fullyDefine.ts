import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { ORIGIN, type SketchAxis, type SketchConstraint, type SketchDimension, type SketchEntity, type SketchFeature } from './documents';
import { measureDimension, withDimension, dimensionValue } from './sketchConstraints';
import { elementNames, entityEnds, entityOf, entityPoints, joinedPoints, pointUv, samples } from './sketchGeometry';
import type { PlaneFrame, SketchPlane } from './model';
import type { UV } from './profile';
import { dimensionOrigin, frame, placementOf, withPlacement, type RelationMark } from './sketchLabels';
import { planePoint } from './SketchScene';
import type { Loose, SketchSolver } from './sketchSolver';

/* What would finish an under-defined sketch: one suggestion for each size or position
 * still free, each holding what was drawn. Nothing here runs unless the user asks. */

/** Where suggested positions are measured from: the sketch's own level and upright
 * edges, falling back to the origin, or the origin alone. */
export type MeasureFrom = 'edges' | 'origin';

/** In the order they are listed under their geometry. */
const ASPECTS = ['level', 'upright', 'across', 'up', 'size', 'angle'] as const;
export type Aspect = typeof ASPECTS[number];

export interface Suggestion {
  /** The same for one freedom however the sketch is measured again. */
  key: string;
  /** The curve or point the row is listed under. */
  owner: string;
  aspect: Aspect;
  /** A dimension at its drawn value, or, where the drawing already lines up, a relation. */
  add: { dimension: SketchDimension } | { relation: SketchConstraint };
  /** The point whose position this is, when it is one. */
  point?: string;
  /** What the value is measured from: a line, or the origin. */
  from?: string;
  /** The geometry it holds, to light up with it. */
  subjects: string[];
}

const FLAT_MM = 1e-6;
/** Nearer edges are tried before the origin; more would only repeat what the first two say. */
const EDGES_TRIED = 2;

type Line = Extract<SketchEntity, { kind: 'line' }>;

/** The points the curves use, in the order they are drawn. */
const usedPoints = (sketch: SketchFeature): string[] => [...new Set(sketch.entities.flatMap(entity =>
  entity.kind === 'arc' ? [entity.center, entity.start, entity.end] : entityPoints(entity)))];

/** The curve a point's position reads best under: the one it is the center of, else the first it ends. */
function ownerOf(sketch: SketchFeature, point: string): string {
  const centered = sketch.entities.find(entity => entity.kind !== 'line' && entity.center === point);
  return (centered ?? sketch.entities.find(entity => entityPoints(entity).includes(point)))?.id ?? point;
}

const relation = (key: string, kind: 'horizontal' | 'vertical', refs: string[]): Suggestion['add'] =>
  ({ relation: { id: `fully-define:${key}`, kind, refs } });

const measured = (sketch: SketchFeature, key: string, refs: string[]): Suggestion['add'] => ({
  dimension: { ...measureDimension(sketch, refs)!, id: `fully-define:${key}` },
});

/** Every freedom the sketch could be pinned by, each with its alternatives, best first. */
function candidates(sketch: SketchFeature, from: MeasureFrom): Suggestion[][] {
  const lines = sketch.entities.filter((entity): entity is Line => entity.kind === 'line');
  const join = joinedPoints(sketch);
  const groups: Suggestion[][] = [];
  const held = (line: string) => sketch.constraints.find(item => (item.kind === 'horizontal' || item.kind === 'vertical') && item.refs.length === 1 && item.refs[0] === line)?.kind;

  // A line drawn dead level or upright is offered as that, not as a distance of nothing.
  for (const line of lines) {
    if (held(line.id)) continue;
    const a = pointUv(sketch, line.start), b = pointUv(sketch, line.end);
    const aspect = Math.abs(a[1] - b[1]) < FLAT_MM ? 'level' : Math.abs(a[0] - b[0]) < FLAT_MM ? 'upright' : null;
    if (!aspect) continue;
    const key = `${aspect}:${line.id}`;
    groups.push([{ key, owner: line.id, aspect, add: relation(key, aspect === 'level' ? 'horizontal' : 'vertical', [line.id]), subjects: [line.id] }]);
  }

  // Sizes, rounds first, since a polygon's circle says more than any one side of it.
  for (const entity of [...sketch.entities.filter(item => item.kind !== 'line'), ...lines]) {
    const key = `size:${entity.id}`;
    groups.push([{ key, owner: entity.id, aspect: 'size', add: measured(sketch, key, [entity.id]), subjects: [entity.id] }]);
  }

  // Angles between lines that meet, where their directions are not already held.
  lines.forEach((a, i) => lines.slice(i + 1).forEach(b => {
    if (held(a.id) && held(b.id)) return;
    if (!entityEnds(a).map(join).some(id => entityEnds(b).map(join).includes(id))) return;
    const angle = measureDimension(sketch, [a.id, b.id]);
    if (angle?.kind !== 'angle' || angle.valueDeg < 0.5 || angle.valueDeg > 179.5) return;
    const key = `angle:${a.id}:${b.id}`;
    groups.push([{ key, owner: b.id, aspect: 'angle', add: { dimension: { ...angle, id: `fully-define:${key}` } }, from: a.id, subjects: [a.id, b.id] }]);
  }));

  // Positions, across and up.
  for (const point of usedPoints(sketch)) {
    const at = pointUv(sketch, point), owner = ownerOf(sketch, point);
    for (const [aspect, axis] of [['across', 'u'], ['up', 'v']] as const) {
      const i = axis === 'u' ? 0 : 1;
      const key = `${aspect}:${point}`;
      // Across is measured from upright edges, up from level ones.
      const edges = from === 'origin' ? [] : lines
        .filter(line => held(line.id) === (axis === 'u' ? 'vertical' : 'horizontal') && !entityEnds(line).map(join).includes(join(point)))
        .map(line => {
          const ends = entityEnds(line).map(id => ({ id, uv: pointUv(sketch, id) }));
          // The end nearest the point keeps the extension line short.
          const near = ends.sort((a, b) => Math.abs(a.uv[1 - i] - at[1 - i]) - Math.abs(b.uv[1 - i] - at[1 - i]))[0];
          return { from: line.id, point: near.id, uv: near.uv };
        })
        .sort((a, b) => Math.abs(a.uv[i] - at[i]) - Math.abs(b.uv[i] - at[i]))
        .slice(0, EDGES_TRIED);
      groups.push([...edges, { from: ORIGIN, point: ORIGIN, uv: [0, 0] as UV }].map(reference => {
        const gap = at[i] - reference.uv[i];
        // Lined up already: say so, as a relation between the two points.
        const add: Suggestion['add'] = Math.abs(gap) < FLAT_MM
          ? relation(key, axis === 'u' ? 'vertical' : 'horizontal', [reference.point, point])
          : { dimension: distance(key, axis, gap > 0 ? [reference.point, point] : [point, reference.point], Math.abs(gap)) };
        return { key, owner, aspect, add, point, from: reference.from, subjects: [owner, point] };
      }));
    }
  }
  return groups;
}

const distance = (key: string, axis: SketchAxis, [start, end]: string[], valueMm: number): SketchDimension =>
  ({ id: `fully-define:${key}`, kind: 'distance', start, end, valueMm, axis });

const itemOf = ({ add }: Suggestion) => 'dimension' in add ? add.dimension : add.relation;

/** One suggestion for each freedom left, together enough to fully define the sketch. Each can
 * be taken alone: the others are then suggested again as they were, so one left alone stays one. */
export function suggestDefinition(solver: SketchSolver, sketch: SketchFeature, from: MeasureFrom): Suggestion[] {
  const groups = candidates(sketch, from);
  const chosen = solver.independent(sketch, groups.map(group => group.map(itemOf)));
  const order = new Map(sketch.entities.map((entity, i) => [entity.id, i]));
  const points = new Map(usedPoints(sketch).map((id, i) => [id, i]));
  return groups.flatMap((group, i) => chosen[i] < 0 ? [] : [group[chosen[i]]])
    .sort((a, b) => (order.get(a.owner) ?? order.size) - (order.get(b.owner) ?? order.size)
      // Where its points are, then how big it is.
      || (points.get(a.point ?? '') ?? points.size) - (points.get(b.point ?? '') ?? points.size) || ASPECTS.indexOf(a.aspect) - ASPECTS.indexOf(b.aspect));
}

/** The sketch with a suggestion taken, at `at` when its value is drawn somewhere particular. */
export function withSuggestion(sketch: SketchFeature, { add }: Suggestion, id: string, at?: UV): SketchFeature {
  if ('relation' in add) return { ...sketch, constraints: [...sketch.constraints, { ...add.relation, id }] };
  const next = withDimension(sketch, { ...add.dimension, id }, dimensionValue(add.dimension));
  return at ? withPlacement(next, id, at) : next;
}

/** Where each suggested position is drawn: across below the sketch and up to its left,
 * one outside the next, clear of those already there. Sizes and angles sit where any would. */
export function ghostPlacements(sketch: SketchFeature, suggestions: Suggestion[]): Map<string, UV> {
  const { reach } = frame(sketch);
  const positions = (dimension: SketchDimension) => dimension.kind === 'distance' && dimension.axis ? [dimension] : [];
  const offered = suggestions.flatMap(({ key, add }) => 'dimension' in add ? positions(add.dimension).map(dimension => ({ key, dimension })) : []);
  const placed = sketch.dimensions.flatMap(positions);
  const all = [
    ...sketch.entities.flatMap(entity => samples(sketch, entity)),
    ...[...placed, ...offered.map(item => item.dimension)].flatMap(item => [pointUv(sketch, item.start), pointUv(sketch, item.end)]),
  ];
  const low: UV = all.length ? [Math.min(...all.map(at => at[0])), Math.min(...all.map(at => at[1]))] : [0, 0];
  // The levels already taken, across by height and up by sideways place.
  const taken = { u: [] as number[], v: [] as number[] };
  for (const dimension of placed) {
    const offset = placementOf(sketch, dimension.id), j = dimension.axis === 'u' ? 1 : 0;
    if (offset) taken[dimension.axis!].push(dimensionOrigin(sketch, dimension)[j] + offset[j]);
  }
  let ups = 0;
  return new Map(offered.map(({ key, dimension }): [string, UV] => {
    const axis = dimension.axis!, j = axis === 'u' ? 1 : 0;
    // A value is wider than it is tall, so upright lines stand further apart than level ones.
    const [first, apart] = axis === 'u' ? [2, 0.9] : [1.4, 1.5];
    let step = 0, level = 0;
    do level = low[j] - reach * (first + step++ * apart);
    while (taken[axis].some(other => Math.abs(other - level) < reach * apart / 2));
    taken[axis].push(level);
    const [a, b] = [pointUv(sketch, dimension.start), pointUv(sketch, dimension.end)];
    // Values up the side are also written at different heights, so a small view does not stack them.
    return [key, axis === 'u' ? [(a[0] + b[0]) / 2, level] : [level, a[1] + (b[1] - a[1]) * [0.5, 0.2, 0.8][ups++ % 3]]];
  }));
}

/** An arrow at everything that can still move, grow or turn: across, up, both, its size or its angle. */
export function freedomMarks(plane: SketchPlane | PlaneFrame, sketch: SketchFeature, loose: ReadonlyMap<string, Loose[]>): RelationMark[] {
  const used = new Set(usedPoints(sketch));
  return [...loose].flatMap(([id, free]): RelationMark[] => {
    const entity = entityOf(sketch, id);
    if (!entity && !used.has(id)) return [];
    const mark = (kind: RelationMark['kind'], at: UV): RelationMark => ({ id: `${kind}:${id}`, kind, at: planePoint(plane, at[0], at[1]).toArray() });
    if (!entity) return [mark(free.length > 1 ? 'free-both' : free[0] === 'across' ? 'free-across' : 'free-up', pointUv(sketch, id))];
    return free.map(way => way === 'angle' ? mark('free-angle', along(sketch, entity, 2 / 3)) : mark('free-size', along(sketch, entity, entity.kind === 'circle' ? 3 / 8 : 1 / 3)));
  });
}

/** Part of the way along a curve: a circle's 3/8 is up and to the left, away from where a diameter is written. */
function along(sketch: SketchFeature, entity: SketchEntity, share: number): UV {
  const path = samples(sketch, entity);
  if (entity.kind !== 'line') return path[Math.round(share * (path.length - 1))];
  const [a, b] = path;
  return [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
}

/** An edge by where it lies, when it is the outermost, else by its name. */
function referenceName(sketch: SketchFeature, from: string, axis: SketchAxis, names: Map<string, string>): string {
  if (from === ORIGIN) return 'the origin';
  const line = sketch.entities.find(entity => entity.id === from);
  if (line?.kind !== 'line') return names.get(from)!;
  const i = axis === 'u' ? 0 : 1, at = pointUv(sketch, line.start)[i];
  const all = sketch.entities.flatMap(entity => samples(sketch, entity)).map(uv => uv[i]);
  if (at <= Math.min(...all) + FLAT_MM) return axis === 'u' ? 'the left edge' : 'the bottom edge';
  if (at >= Math.max(...all) - FLAT_MM) return axis === 'u' ? 'the right edge' : 'the top edge';
  return names.get(from)!;
}

const format = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 6 }).format(value);

/** A suggestion in words, as its row reads under the name of its geometry. */
export function suggestionText(sketch: SketchFeature, suggestion: Suggestion, units: AuthoringUnit): string {
  const names = elementNames(sketch);
  const { aspect, add, point, from, owner } = suggestion;
  const length = (valueMm: number) => `${format(lengthFromMm(valueMm, units))} ${units}`;
  if (aspect === 'level') return 'Keep it level';
  if (aspect === 'upright') return 'Keep it upright';
  if (aspect === 'across' || aspect === 'up') {
    const entity = sketch.entities.find(item => item.id === owner);
    const subject = entity && entity.kind !== 'line' && entity.center === point ? 'Position' : names.get(point!)!;
    const reference = referenceName(sketch, from!, aspect === 'across' ? 'u' : 'v', names);
    return 'dimension' in add && add.dimension.kind === 'distance'
      ? `${subject} ${aspect}: ${length(add.dimension.valueMm)} from ${reference}`
      : `${subject} ${aspect}: in line with ${reference}`;
  }
  const dimension = (add as { dimension: SketchDimension }).dimension;
  if (dimension.kind === 'angle') return `Angle: ${format(Math.round(dimension.valueDeg * 100) / 100)}° to ${names.get(from!)}`;
  return dimension.kind === 'diameter' ? `Size: Ø ${length(dimension.valueMm)}` : `Length: ${length(dimension.valueMm)}`;
}
