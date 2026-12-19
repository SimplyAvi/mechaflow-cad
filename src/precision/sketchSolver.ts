import type { Algorithm, GcsWrapper, SketchPrimitive, SolveStatus } from '@salusoft89/planegcs';
import solverWasm from '@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url';
import { ORIGIN, type SketchConstraint, type SketchDimension, type SketchEntity, type SketchFeature } from './documents';
import { satisfied } from './sketchConstraints';
import { arcAngles, elementKind, elementNames, entityEnds, entityOf, entityPoints, joinedPoints, offLine, pointUv, radiusOf, refsOf } from './sketchGeometry';

/* The 2D constraint solver: FreeCAD's PlaneGCS compiled to WebAssembly
 * (LGPL-2.0-or-later, see docs/sketch-solver.md). This file is its only importer. */

export type DefinitionState = 'under' | 'full' | 'over';

export interface SketchAnalysis {
  /** The sketch with geometry moved to satisfy its constraints, or unchanged when that failed. */
  sketch: SketchFeature;
  state: DefinitionState;
  /** Remaining degrees of freedom. */
  dof: number;
  /** Ids of constraints and dimensions that contradict each other. */
  conflicting: string[];
  /** Ids of constraints and dimensions that repeat what others already fix. */
  redundant: string[];
  /** State of every point and entity, by id. */
  elements: Map<string, DefinitionState>;
  /** Circles whose radius the constraints already fix. */
  sized: ReadonlySet<string>;
  /** What can still change of each point (across, up) and curve (size, angle) not fully pinned, by id.
   * A point that only follows the size or angle of its curve is left to that curve.
   * Worked out when first asked for. */
  readonly loose: ReadonlyMap<string, Loose[]>;
  /** Why the constraints could not be applied, when they could not. */
  problem?: string;
}

export type Loose = 'across' | 'up' | 'size' | 'angle';

/** Where a drag is pulling: points to where the pointer would put them, or a circle's radius. */
export interface Pull {
  points?: [id: string, to: [number, number]][];
  radius?: [entityId: string, valueMm: number];
}

export interface SketchSolver {
  analyze: (sketch: SketchFeature) => SketchAnalysis;
  /** The sketch with its free geometry moved as far towards the pull as its constraints
   * allow, or null when they cannot be kept. */
  drag: (sketch: SketchFeature, pull: Pull) => SketchFeature | null;
  /** Which alternative of each group, in turn, takes away freedom that the sketch and the
   * groups before it leave, or -1 when none does. What is chosen never over-defines. */
  independent: (sketch: SketchFeature, groups: (SketchConstraint | SketchDimension)[][]) => number[];
}

type Item = SketchConstraint | SketchDimension;

const CONSTRAINT = 'c:';
const PROBE = 'probe';
const FOOT = 'foot:';
const PULL_DEG = 1;
/** How far off straight back, across for along, a line may be and still count as turned end for end. */
const END_FOR_END = 1e-6;

/** Whether any distance is measured off a line. Only then does it matter which way lines run. */
const measuresOff = (sketch: SketchFeature): boolean => sketch.dimensions.some(isStandoff);

/** The solver's view of a sketch: points, then curves, then what relates them. `directed` holds
 * lines to the way they run and distances to the side they are on. */
function primitives(sketch: SketchFeature, skip: ReadonlySet<string>, directed: boolean): SketchPrimitive[] {
  const join = joinedPoints(sketch);
  const list: SketchPrimitive[] = [{ id: ORIGIN, type: 'point', x: 0, y: 0, fixed: true }];
  for (const point of sketch.points) list.push({ id: point.id, type: 'point', x: point.uv[0], y: point.uv[1], fixed: false });
  for (const entity of sketch.entities) {
    if (entity.kind === 'line') list.push({ id: entity.id, type: 'line', p1_id: entity.start, p2_id: entity.end });
    else if (entity.kind === 'circle') list.push({ id: entity.id, type: 'circle', c_id: entity.center, radius: entity.radius });
    else {
      // The solver's arcs run counter-clockwise from start to end.
      const [start, end] = entity.clockwise ? [entity.end, entity.start] : [entity.start, entity.end];
      const { start: angle, sweep } = arcAngles(sketch, entity);
      const from = entity.clockwise ? angle + sweep : angle;
      list.push({ id: entity.id, type: 'arc', c_id: entity.center, start_id: start, end_id: end, radius: radiusOf(sketch, entity), start_angle: from, end_angle: from + Math.abs(sweep) });
      list.push({ id: `rules:${entity.id}`, type: 'arc_rules', a_id: entity.id });
    }
  }
  for (const item of [...sketch.constraints, ...sketch.dimensions]) {
    if (skip.has(item.id)) continue;
    list.push(...tagged(sketch, item, join, directed));
  }
  return list;
}

type Line = Extract<SketchEntity, { kind: 'line' }>;
type Standoff = Extract<SketchDimension, { kind: 'point-line' | 'line-line' }>;

const isStandoff = (item: Item): item is Standoff => item.kind === 'point-line' || item.kind === 'line-line';

const lineOf = (sketch: SketchFeature, id: string) => entityOf(sketch, id) as Line;

/** The point a distance to a line is measured from, the line, and the side the point is on. */
function standoff(sketch: SketchFeature, item: Standoff) {
  const [point, line] = item.kind === 'point-line' ? [item.point, item.line] : [lineOf(sketch, item.b).start, item.a];
  return { point, line, side: offLine(sketch, line, pointUv(sketch, point)) < 0 ? -1 : 1 };
}

const along = (sketch: SketchFeature, id: string) => {
  const [from, to] = entityEnds(lineOf(sketch, id)).map(end => pointUv(sketch, end));
  return [to[0] - from[0], to[1] - from[1]];
};

const span = (sketch: SketchFeature, id: string) => Math.hypot(...along(sketch, id));

/** Whether a line is held level or upright, itself or through the lines it is parallel or square to. */
function levelOf(sketch: SketchFeature, line: string, asked = new Set<string>()): 'horizontal' | 'vertical' | undefined {
  asked.add(line);
  for (const { kind, refs } of sketch.constraints) {
    if ((kind === 'horizontal' || kind === 'vertical') && refs.length === 1 && refs[0] === line) return kind;
  }
  const related = [...sketch.constraints, ...sketch.dimensions.flatMap(item => item.kind === 'line-line' ? [{ kind: 'parallel', refs: [item.a, item.b] }] : [])];
  for (const { kind, refs } of related) {
    const other = refs.find(id => id !== line);
    if ((kind !== 'parallel' && kind !== 'perpendicular') || !refs.includes(line) || !other || asked.has(other)) continue;
    const level = levelOf(sketch, other, asked);
    if (level) return kind === 'parallel' ? level : level === 'horizontal' ? 'vertical' : 'horizontal';
  }
}

/** Whether two lines run in opposite directions. */
function opposed(sketch: SketchFeature, a: string, b: string): boolean {
  const [u, v] = [along(sketch, a), along(sketch, b)];
  return u[0] * v[0] + u[1] * v[1] < 0;
}

/** Whether line b runs to the left of line a. */
function leftward(sketch: SketchFeature, a: string, b: string): boolean {
  const [u, v] = [along(sketch, a), along(sketch, b)];
  return u[0] * v[1] - u[1] * v[0] > 0;
}

/** An angle between two lines, each taken from its start to its end. It is told apart from its
 * opposite, so no line turns over or shrinks away to meet it, and it is weighed as the length it
 * swings the shorter line through, so angles and distances in a sketch of any size count alike. */
function angled(sketch: SketchFeature, a: string, b: string, degrees: number) {
  const [l1p1_id, l1p2_id] = entityEnds(lineOf(sketch, a)), [l2p1_id, l2p2_id] = entityEnds(lineOf(sketch, b));
  return { type: 'l2l_angle_pppp' as const, l1p1_id, l1p2_id, l2p1_id, l2p2_id, angle: degrees * Math.PI / 180, scale: Math.min(span(sketch, a), span(sketch, b)) };
}
/** Line b parallel to line a, running the way it is drawn, or a little off that. */
const parallelTo = (sketch: SketchFeature, a: string, b: string, off = 0) => angled(sketch, a, b, (opposed(sketch, a, b) ? 180 : 0) + off);

/** Two lines parallel or square to each other, whichever way each runs. */
const eitherWay = (sketch: SketchFeature, kind: 'parallel' | 'perpendicular', a: string, b: string) => ({
  type: kind === 'parallel' ? 'parallel' as const : 'perpendicular_ll' as const, l1_id: a, l2_id: b,
  scale: measuresOff(sketch) ? 1 / Math.max(span(sketch, a), span(sketch, b)) : 1,
});

type Untagged = SketchPrimitive extends infer P ? P extends { id: unknown } ? Omit<P, 'id'> : never : never;

function translate(sketch: SketchFeature, item: Item, join: (id: string) => string, directed: boolean): Untagged[] {
  const entity = (id: string) => entityOf(sketch, id)!;
  const line = (id: string) => lineOf(sketch, id);
  switch (item.kind) {
    case 'distance': {
      if (!item.axis) return [{ type: 'p2p_distance', p1_id: item.start, p2_id: item.end, distance: item.valueMm }];
      const prop = item.axis === 'u' ? 'x' : 'y';
      return [{ type: 'difference', param1: { o_id: item.start, prop }, param2: { o_id: item.end, prop }, difference: item.valueMm }];
    }
    // Measured square to the line from a helper point on it, towards the side it is drawn on:
    // a plain distance to a line is met just as well by the mirror image. For two lines, one end
    // stands off the other line; `constraintSystem` adds that the two stay parallel.
    case 'point-line':
    case 'line-line': {
      const { point, line: base, side } = standoff(sketch, item);
      // Off a level or upright line it is a step up or across, whichever way the line runs.
      const level = levelOf(sketch, base);
      if (level) {
        const [dx, dy] = along(sketch, base), prop = level === 'horizontal' ? 'y' : 'x';
        const towards = side * (level === 'horizontal' ? dx < 0 ? -1 : 1 : dy < 0 ? 1 : -1);
        return [{ type: 'difference', param1: { o_id: line(base).start, prop }, param2: { o_id: point, prop }, difference: towards * item.valueMm }];
      }
      if (!directed) return [{ type: 'p2l_distance', p_id: point, l_id: base, distance: item.valueMm }];
      const { start, end } = line(base), foot = `${FOOT}${item.id}`;
      return [
        { type: 'point_on_line_pl', p_id: foot, l_id: base },
        { type: 'l2l_angle_pppp', l1p1_id: start, l1p2_id: end, l2p1_id: foot, l2p2_id: point, angle: side * Math.PI / 2, scale: Math.min(item.valueMm, 2 * span(sketch, base)) },
        { type: 'p2p_distance', p1_id: foot, p2_id: point, distance: item.valueMm },
      ];
    }
    case 'diameter': return entity(item.entityId).kind === 'circle'
      ? [{ type: 'circle_diameter', c_id: item.entityId, diameter: item.valueMm }]
      : [{ type: 'arc_diameter', a_id: item.entityId, diameter: item.valueMm }];
    case 'angle': {
      const ends = (id: string, flip: boolean) => flip ? [line(id).end, line(id).start] : [line(id).start, line(id).end];
      const [a, b] = ends(item.a, item.flipA), [c, d] = ends(item.b, item.flipB);
      return [{ type: 'l2l_angle_pppp', l1p1_id: a, l1p2_id: b, l2p1_id: c, l2p2_id: d, angle: item.sign * item.valueDeg * Math.PI / 180, scale: directed ? Math.min(span(sketch, item.a), span(sketch, item.b)) : 1 }];
    }
    case 'coincident': {
      const [point, target] = item.refs;
      if (elementKind(sketch, target) === 'point') return [{ type: 'p2p_coincident', p1_id: point, p2_id: target }];
      const curve = entity(target);
      if (curve.kind === 'line') return [{ type: 'point_on_line_pl', p_id: point, l_id: target }];
      if (curve.kind === 'circle') return [{ type: 'point_on_circle', p_id: point, c_id: target }];
      return [{ type: 'point_on_arc', p_id: point, a_id: target }];
    }
    case 'horizontal':
    case 'vertical': {
      const horizontal = item.kind === 'horizontal';
      if (item.refs.length === 1) return [{ type: horizontal ? 'horizontal_l' : 'vertical_l', l_id: item.refs[0] }];
      return [{ type: horizontal ? 'horizontal_pp' : 'vertical_pp', p1_id: item.refs[0], p2_id: item.refs[1] }];
    }
    case 'parallel':
    case 'perpendicular': {
      const [a, b] = item.refs;
      if (!directed) return [eitherWay(sketch, item.kind, a, b)];
      return [item.kind === 'parallel' ? parallelTo(sketch, a, b) : angled(sketch, a, b, leftward(sketch, a, b) ? 90 : -90)];
    }
    case 'equal': {
      const [a, b] = item.refs.map(entity);
      if (a.kind === 'line') return [{ type: 'equal_length', l1_id: a.id, l2_id: b.id }];
      if (a.kind === 'circle' && b.kind === 'circle') return [{ type: 'equal_radius_cc', c1_id: a.id, c2_id: b.id }];
      if (a.kind === 'arc' && b.kind === 'arc') return [{ type: 'equal_radius_aa', a1_id: a.id, a2_id: b.id }];
      const [circle, arc] = a.kind === 'circle' ? [a, b] : [b, a];
      return [{ type: 'equal_radius_ca', c1_id: circle.id, a2_id: arc.id }];
    }
    case 'tangent': {
      const [a, b] = item.refs.map(entity);
      const shared = entityEnds(a).map(join).find(id => entityEnds(b).map(join).includes(id));
      // Curves that meet at a point are tangent there, stated directly. The general
      // form has a double root at a shared point and miscounts the freedom left.
      if (shared !== undefined && a.kind === 'line' && b.kind === 'arc') {
        return [{ type: 'perpendicular_pppp', l1p1_id: b.center, l1p2_id: shared, l2p1_id: a.start, l2p2_id: a.end }];
      }
      if (shared !== undefined && a.kind === 'arc' && b.kind === 'arc') {
        return [{ type: 'point_on_line_ppp', p_id: shared, lp1_id: a.center, lp2_id: b.center }];
      }
      if (a.kind === 'line') return [b.kind === 'circle' ? { type: 'tangent_lc', l_id: a.id, c_id: b.id } : { type: 'tangent_la', l_id: a.id, a_id: b.id }];
      if (a.kind === 'circle' && b.kind === 'circle') return [{ type: 'tangent_cc', c1_id: a.id, c2_id: b.id }];
      if (a.kind === 'arc' && b.kind === 'arc') return [{ type: 'tangent_aa', a1_id: a.id, a2_id: b.id }];
      const [circle, arc] = a.kind === 'circle' ? [a, b] : [b, a];
      return [{ type: 'tangent_ca', c_id: circle.id, a_id: arc.id }];
    }
  }
}

const itemId = (id: string): string | null => id.startsWith(CONSTRAINT) ? id.slice(id.indexOf(':', CONSTRAINT.length) + 1) : null;
const userIds = (ids: string[]): string[] => [...new Set(ids.map(itemId).filter((id): id is string => id !== null))];
// Keep coordinates free of solver noise (and of negative zero).
const tidy = (value: number): number => Math.round(value * 1e9) / 1e9 + 0;

/** The wrapper's JavaScript arrives with the WebAssembly, on first use. */
let planegcs: typeof import('@salusoft89/planegcs');

interface Run { status: SolveStatus; dof: number; conflicting: string[]; redundant: string[] }

function run(gcs: GcsWrapper, list: SketchPrimitive[], algorithm: Algorithm = planegcs.Algorithm.DogLeg): Run {
  gcs.clear_data();
  gcs.push_primitives_and_params(list);
  const status = gcs.solve(algorithm);
  return {
    status, dof: gcs.gcs.dof(),
    conflicting: userIds(gcs.get_gcs_conflicting_constraints()),
    redundant: userIds([...gcs.get_gcs_redundant_constraints(), ...gcs.get_gcs_partially_redundant_constraints()]),
  };
}

/** Everything the solver is told. A distance between two lines also keeps them parallel, said
 * only where the rest does not already: said twice, the sketch would count as over-defined. */
function constraintSystem(gcs: GcsWrapper, sketch: SketchFeature, skip: ReadonlySet<string>, directed = measuresOff(sketch)): SketchPrimitive[] {
  const list = primitives(sketch, skip, directed);
  const between = sketch.dimensions.filter(item => item.kind === 'line-line' && !skip.has(item.id)) as Extract<Standoff, { kind: 'line-line' }>[];
  if (!between.length) return list;
  // Tried on the sketch as it is drawn, where nothing has far to move.
  const drawn = primitives({ ...sketch, dimensions: sketch.dimensions.map(item => asDrawn(sketch, item)) }, skip, directed);
  for (const { id, a, b } of between) {
    // The freedom left does not say: its count can be off by one where the drawing is
    // regular. So b is pulled a little out of parallel, to see whether anything holds it.
    const pull = { ...parallelTo(sketch, a, b, PULL_DEG), id: PROBE, temporary: true };
    if (run(gcs, [...drawn, pull]).status === planegcs.SolveStatus.Failed) continue;
    if (satisfied(solved(gcs, sketch), { id, kind: 'parallel', refs: [a, b] })) continue;
    const parallel = { ...(directed ? parallelTo(sketch, a, b) : eitherWay(sketch, 'parallel', a, b)), id: `${CONSTRAINT}parallel:${id}` };
    list.push(parallel);
    drawn.push(parallel);
  }
  return list;
}

/** A dimension holding what it measures now. */
function asDrawn(sketch: SketchFeature, item: SketchDimension): SketchDimension {
  switch (item.kind) {
    case 'angle': return item;
    case 'diameter': return { ...item, valueMm: radiusOf(sketch, entityOf(sketch, item.entityId)!) * 2 };
    case 'distance': {
      const [a, b] = [pointUv(sketch, item.start), pointUv(sketch, item.end)], across = b[0] - a[0], up = b[1] - a[1];
      return { ...item, valueMm: item.axis === 'u' ? across : item.axis === 'v' ? up : Math.hypot(across, up) };
    }
    default: {
      const { point, line } = standoff(sketch, item);
      return { ...item, valueMm: Math.abs(offLine(sketch, line, pointUv(sketch, point))) };
    }
  }
}

function solved(gcs: GcsWrapper, sketch: SketchFeature): SketchFeature {
  gcs.apply_solution();
  const next = structuredClone(sketch);
  for (const point of next.points) {
    const { x, y } = gcs.sketch_index.get_sketch_point(point.id);
    point.uv = [tidy(x), tidy(y)];
  }
  for (const entity of next.entities) {
    if (entity.kind !== 'circle') continue;
    const circle = gcs.sketch_index.get_sketch_circle(entity.id);
    entity.radius = tidy(Math.abs(circle.radius));
  }
  return next;
}

/** A curve with no size left, which some contradictory constraints "solve" to. */
function collapsed(sketch: SketchFeature): string | undefined {
  const found = sketch.entities.find(entity => {
    if (entity.kind !== 'line') return radiusOf(sketch, entity) < 0.01;
    const a = pointUv(sketch, entity.start), b = pointUv(sketch, entity.end);
    return Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01;
  });
  return found && elementNames(sketch).get(found.id);
}

/** The solver's form of one constraint or dimension, tagged so it can be told apart. */
function tagged(sketch: SketchFeature, item: Item, join: (id: string) => string, directed: boolean): SketchPrimitive[] {
  const list = translate(sketch, item, join, directed).map((primitive, index) => ({ ...primitive, id: `${CONSTRAINT}${index}:${item.id}` } as SketchPrimitive));
  if (!directed || !isStandoff(item)) return list;
  // The helper point starts at the wanted distance, so it has a direction even for a point on the line.
  const { point, line, side } = standoff(sketch, item);
  if (levelOf(sketch, line)) return list;
  const [dx, dy] = along(sketch, line), [u, v] = pointUv(sketch, point);
  const reach = side * item.valueMm / span(sketch, line);
  const x = u + dy * reach, y = v - dx * reach;
  return [{ id: `${FOOT}${item.id}`, type: 'point', x, y, fixed: false }, ...list];
}

/** What holds a curve's size, and what holds the way it points. */
function curveValues(sketch: SketchFeature, entity: SketchEntity): [Loose, Untagged][] {
  const turned = (from: string, to: string): [Loose, Untagged] => {
    const a = pointUv(sketch, from), b = pointUv(sketch, to);
    return ['angle', { type: 'p2p_angle', p1_id: from, p2_id: to, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) }];
  };
  if (entity.kind === 'circle') return [['size', { type: 'circle_radius', c_id: entity.id, radius: entity.radius }]];
  if (entity.kind === 'arc') {
    return [['size', { type: 'arc_radius', a_id: entity.id, radius: radiusOf(sketch, entity) }], turned(entity.center, entity.start), turned(entity.center, entity.end)];
  }
  const a = pointUv(sketch, entity.start), b = pointUv(sketch, entity.end);
  return [['size', { type: 'p2p_distance', p1_id: entity.start, p2_id: entity.end, distance: Math.hypot(b[0] - a[0], b[1] - a[1]) }], turned(entity.start, entity.end)];
}

/** Which points and radii the constraints pin down. A coordinate is determined when
 * stating it again removes no freedom. */
function determined(gcs: GcsWrapper, sketch: SketchFeature, skip: ReadonlySet<string>, dof: number) {
  const points = new Set<string>([ORIGIN]), radii = new Set<string>();
  if (dof === 0) {
    sketch.points.forEach(point => points.add(point.id));
    sketch.entities.forEach(entity => radii.add(entity.id));
    return { points, radii, loose: () => new Map<string, Loose[]>() };
  }
  const list = constraintSystem(gcs, sketch, skip);
  const left = (...extra: Untagged[]) => run(gcs, [...list, ...extra.map((item, i) => ({ ...item, id: `${PROBE}:${i}` } as SketchPrimitive))]).dof;
  const pinned = (extra: Untagged) => left(extra) === dof;
  // Points nothing refers to are free; skip the work of proving it.
  const touched = new Set<string>();
  for (const item of [...sketch.constraints, ...sketch.dimensions]) {
    if (skip.has(item.id)) continue;
    for (const ref of refsOf(item)) {
      const entity = entityOf(sketch, ref);
      (entity ? entityPoints(entity) : [ref]).forEach(id => touched.add(id));
    }
  }
  for (const entity of sketch.entities) if (entity.kind === 'arc') entityPoints(entity).forEach(id => touched.add(id));
  const moves = new Map<string, Loose[]>();
  const placeOf = ({ id, uv }: SketchFeature['points'][number]): Untagged[] => [{ type: 'coordinate_x', p_id: id, x: uv[0] }, { type: 'coordinate_y', p_id: id, y: uv[1] }];
  for (const point of sketch.points) {
    const place = placeOf(point);
    const free = (['across', 'up'] as const).filter((_, i) => !touched.has(point.id) || !pinned(place[i]));
    if (free.length) moves.set(point.id, free);
    else points.add(point.id);
  }
  for (const entity of sketch.entities) {
    if (entity.kind === 'circle' && pinned({ type: 'circle_radius', c_id: entity.id, radius: entity.radius })) radii.add(entity.id);
  }
  const loose = () => {
    const join = joinedPoints(sketch), found = new Map(moves), values = new Map<string, Untagged[]>();
    for (const entity of sketch.entities) {
      const ends = entityPoints(entity);
      if (entity.kind === 'circle' ? radii.has(entity.id) : ends.every(id => points.has(id))) continue;
      // A line with an end nothing refers to is free to grow and turn.
      const proven = entity.kind === 'circle' || (entity.kind === 'line' && !ends.every(id => touched.has(id)));
      const free = curveValues(sketch, entity).filter(([, value]) => proven || !pinned(value));
      if (free.length) found.set(entity.id, [...new Set(free.map(([way]) => way))]);
      values.set(entity.id, free.map(([, value]) => value));
    }
    for (const point of sketch.points) {
      if (!moves.has(point.id) || !touched.has(point.id)) continue;
      const place = placeOf(point);
      if (left(...place) !== dof - 1) continue;
      const follows = sketch.entities.some(entity => entityPoints(entity).some(id => join(id) === join(point.id))
        && values.get(entity.id)?.some(value => left(value, ...place) === left(value)));
      if (follows) found.delete(point.id);
    }
    return found;
  };
  return { points, radii, loose };
}

/** A distance to a line reads the same from either side of it, so a solution may not carry what is
 * dimensioned across the line. A line turned end for end has its sides the other way about. */
const sameSides = (before: SketchFeature, after: SketchFeature): boolean => before.dimensions.filter(isStandoff).every(item => {
  const { line, side } = standoff(before, item);
  const [u, v] = [along(before, line), along(after, line)];
  const dot = u[0] * v[0] + u[1] * v[1], cross = u[0] * v[1] - u[1] * v[0];
  const reversed = dot < 0 && Math.abs(cross) < END_FOR_END * -dot;
  return side === standoff(after, item).side * (reversed ? -1 : 1);
});

const UNMET = 'These constraints cannot all be satisfied.';

/** The sketch as last solved, or why it will not do. */
function measured(gcs: GcsWrapper, input: SketchFeature): { sketch?: SketchFeature; problem?: string } {
  const sketch = solved(gcs, input), name = collapsed(sketch);
  if (name) return { problem: `These constraints would collapse ${name} to nothing.` };
  // Constraints reported as repeats were never enforced, so they are checked too.
  if (![...sketch.constraints, ...sketch.dimensions].every(item => satisfied(sketch, item))) return { problem: UNMET };
  return sameSides(input, sketch) ? { sketch } : { problem: 'This would move dimensioned geometry to the other side of its line.' };
}

/** Solves the sketch, trying each method in turn. */
function settle(gcs: GcsWrapper, input: SketchFeature): { result: Run; sketch?: SketchFeature; problem?: string } {
  const none = new Set<string>(), { DogLeg, LevenbergMarquardt, BFGS } = planegcs.Algorithm, { Failed } = planegcs.SolveStatus;
  const directed = measuresOff(input), list = constraintSystem(gcs, input, none);
  // LevenbergMarquardt moves free geometry least, which keeps lines and distances the way they were.
  const methods = directed ? [LevenbergMarquardt, DogLeg, BFGS] : [DogLeg, LevenbergMarquardt, BFGS];
  let result!: Run, problem: string | undefined;
  for (const method of methods) {
    result = run(gcs, list, method);
    if (result.conflicting.length) return { result };
    const found = result.status === Failed ? { problem: UNMET } : measured(gcs, input);
    if (found.sketch || (!directed && result.status !== Failed)) return { result, ...found };
    problem = found.problem;
  }
  if (directed) {
    // A line may have to pass its own end, which relations allow and directions do not.
    const either = constraintSystem(gcs, input, none, false);
    for (const method of methods) {
      if (run(gcs, either, method).status === Failed) continue;
      const { sketch } = measured(gcs, input);
      if (sketch) return { result: run(gcs, constraintSystem(gcs, sketch, none)), sketch };
    }
  }
  return { result, problem };
}

function analyzeWith(gcs: GcsWrapper, input: SketchFeature): SketchAnalysis {
  const { result, sketch = input, problem: found } = settle(gcs, input);
  // A repeat that disagrees is a contradiction, not a repeat.
  const contradicted = found === UNMET && result.redundant.length > 0;
  const problem = contradicted ? undefined : found;
  const conflicting = contradicted ? result.redundant : result.conflicting;
  const redundant = contradicted ? [] : result.redundant;

  const over = conflicting.length > 0 || redundant.length > 0 || problem !== undefined;
  const skip = new Set([...conflicting, ...redundant]);
  // Freedom left among the constraints that agree.
  const dof = over ? run(gcs, constraintSystem(gcs, sketch, skip)).dof : result.dof;
  const { points, radii, loose } = problem ? { points: new Set([ORIGIN]), radii: new Set<string>(), loose: () => new Map<string, Loose[]>() } : determined(gcs, sketch, skip, dof);

  const elements = new Map<string, DefinitionState>();
  for (const { id } of sketch.points) elements.set(id, points.has(id) ? 'full' : 'under');
  elements.set(ORIGIN, 'full');
  for (const entity of sketch.entities) {
    const full = entityPoints(entity).every(id => points.has(id)) && (entity.kind !== 'circle' || radii.has(entity.id));
    elements.set(entity.id, full ? 'full' : 'under');
  }
  for (const item of [...sketch.constraints, ...sketch.dimensions]) {
    if (!skip.has(item.id)) continue;
    const refs = refsOf(item);
    for (const ref of refs) if (ref !== ORIGIN) elements.set(ref, 'over');
    for (const entity of sketch.entities) {
      if (entity.kind === 'line' && entityEnds(entity).every(id => refs.includes(id))) elements.set(entity.id, 'over');
    }
  }

  const empty = !sketch.entities.length && !sketch.points.length;
  let freedom: ReadonlyMap<string, Loose[]> | undefined;
  return {
    sketch, conflicting, redundant, elements, sized: radii, problem,
    get loose() { return freedom ??= loose(); },
    state: over ? 'over' : !empty && dof === 0 ? 'full' : 'under',
    dof: Math.max(0, dof),
  };
}

/** Temporary constraints pull without taking a degree of freedom, so whatever the
 * sketch already fixes wins over the pointer. */
function dragWith(gcs: GcsWrapper, sketch: SketchFeature, pull: Pull): SketchFeature | null {
  const pulled: SketchPrimitive[] = [];
  for (const [id, [x, y]] of pull.points ?? []) {
    pulled.push({ id: `drag:x:${id}`, type: 'coordinate_x', p_id: id, x, temporary: true });
    pulled.push({ id: `drag:y:${id}`, type: 'coordinate_y', p_id: id, y, temporary: true });
  }
  if (pull.radius) pulled.push({ id: 'drag:radius', type: 'circle_radius', c_id: pull.radius[0], radius: pull.radius[1], temporary: true });
  const attempt = (directed: boolean) => {
    const { status } = run(gcs, [...constraintSystem(gcs, sketch, new Set(), directed), ...pulled]);
    return status === planegcs.SolveStatus.Failed ? undefined : measured(gcs, sketch).sketch;
  };
  return attempt(false) ?? (measuresOff(sketch) ? attempt(true) : undefined) ?? null;
}

function independentWith(gcs: GcsWrapper, sketch: SketchFeature, groups: Item[][]): number[] {
  const list = constraintSystem(gcs, sketch, new Set());
  const join = joinedPoints(sketch);
  let dof = run(gcs, list).dof;
  return groups.map(group => {
    if (dof <= 0) return -1;
    return group.findIndex(item => {
      const added = tagged(sketch, item, join, measuresOff(sketch));
      const result = run(gcs, [...list, ...added]);
      if (result.status === planegcs.SolveStatus.Failed || result.dof >= dof || result.conflicting.includes(item.id) || result.redundant.includes(item.id)) return false;
      list.push(...added);
      dof = result.dof;
      return true;
    });
  });
}

let locate: (() => string) | undefined = () => solverWasm;
/** Where the WebAssembly binary is fetched from. Node finds it beside the module by itself. */
export function setSolverLocation(next: (() => string) | undefined): void {
  locate = next;
}

let loading: Promise<SketchSolver> | null = null;
let loaded: SketchSolver | null = null;
export const loadedSolver = (): SketchSolver | null => loaded;

/** Fetches and starts the solver once; a failed attempt can be retried. */
export function loadSketchSolver(): Promise<SketchSolver> {
  loading ??= (async () => {
    planegcs = await import('@salusoft89/planegcs');
    const module = await planegcs.init_planegcs_module(locate ? { locateFile: locate } : undefined);
    const gcs = new planegcs.GcsWrapper(new module.GcsSystem());
    gcs.debug_mode = 0; // silence the solver's console log
    // Sketches are immutable once handed over, so each needs solving only once.
    const cache = new WeakMap<SketchFeature, SketchAnalysis>();
    loaded = {
      analyze(sketch) {
        let analysis = cache.get(sketch);
        if (!analysis) {
          analysis = analyzeWith(gcs, sketch);
          cache.set(sketch, analysis);
          // The solved sketch is its own solution.
          cache.set(analysis.sketch, analysis);
        }
        return analysis;
      },
      drag: (sketch, pull) => dragWith(gcs, sketch, pull),
      independent: (sketch, groups) => independentWith(gcs, sketch, groups),
    };
    return loaded;
  })().catch(cause => {
    loading = null;
    throw cause;
  });
  return loading;
}
