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

/** The solver's view of a sketch: points, then curves, then what relates them. */
function primitives(sketch: SketchFeature, skip: ReadonlySet<string>): SketchPrimitive[] {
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
    list.push(...tagged(sketch, item, join));
  }
  return list;
}

type Untagged = SketchPrimitive extends infer P ? P extends { id: unknown } ? Omit<P, 'id'> : never : never;

function translate(sketch: SketchFeature, item: Item, join: (id: string) => string): Untagged[] {
  const entity = (id: string) => entityOf(sketch, id)!;
  const line = (id: string) => entity(id) as Extract<SketchEntity, { kind: 'line' }>;
  switch (item.kind) {
    case 'distance': {
      if (!item.axis) return [{ type: 'p2p_distance', p1_id: item.start, p2_id: item.end, distance: item.valueMm }];
      const prop = item.axis === 'u' ? 'x' : 'y';
      return [{ type: 'difference', param1: { o_id: item.start, prop }, param2: { o_id: item.end, prop }, difference: item.valueMm }];
    }
    case 'point-line': return [{ type: 'p2l_distance', p_id: item.point, l_id: item.line, distance: item.valueMm }];
    // One end stands off the other line; `constraintSystem` adds that the two stay parallel.
    case 'line-line': return [{ type: 'p2l_distance', p_id: line(item.b).start, l_id: item.a, distance: item.valueMm }];
    case 'diameter': return entity(item.entityId).kind === 'circle'
      ? [{ type: 'circle_diameter', c_id: item.entityId, diameter: item.valueMm }]
      : [{ type: 'arc_diameter', a_id: item.entityId, diameter: item.valueMm }];
    case 'angle': {
      const ends = (id: string, flip: boolean) => flip ? [line(id).end, line(id).start] : [line(id).start, line(id).end];
      const [a, b] = ends(item.a, item.flipA), [c, d] = ends(item.b, item.flipB);
      return [{ type: 'l2l_angle_pppp', l1p1_id: a, l1p2_id: b, l2p1_id: c, l2p2_id: d, angle: item.sign * item.valueDeg * Math.PI / 180 }];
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
    case 'parallel': return [{ type: 'parallel', l1_id: item.refs[0], l2_id: item.refs[1] }];
    case 'perpendicular': return [{ type: 'perpendicular_ll', l1_id: item.refs[0], l2_id: item.refs[1] }];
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
function constraintSystem(gcs: GcsWrapper, sketch: SketchFeature, skip: ReadonlySet<string>): SketchPrimitive[] {
  const list = primitives(sketch, skip);
  for (const item of sketch.dimensions) {
    if (item.kind !== 'line-line' || skip.has(item.id)) continue;
    const parallel: SketchPrimitive = { id: `${CONSTRAINT}1:${item.id}`, type: 'parallel', l1_id: item.a, l2_id: item.b };
    const before = run(gcs, list).dof;
    const after = run(gcs, [...list, parallel]);
    if (after.dof < before || after.conflicting.includes(item.id)) list.push(parallel);
  }
  return list;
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
const tagged = (sketch: SketchFeature, item: Item, join: (id: string) => string): SketchPrimitive[] =>
  translate(sketch, item, join).map((primitive, index) => ({ ...primitive, id: `${CONSTRAINT}${index}:${item.id}` } as SketchPrimitive));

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

function analyzeWith(gcs: GcsWrapper, input: SketchFeature): SketchAnalysis {
  const none = new Set<string>();
  let sketch = input, problem: string | undefined;
  let result: Run | undefined;
  // A second and third method rescue large changes the first cannot converge on.
  for (const algorithm of [planegcs.Algorithm.DogLeg, planegcs.Algorithm.LevenbergMarquardt, planegcs.Algorithm.BFGS]) {
    result = run(gcs, constraintSystem(gcs, input, none), algorithm);
    if (result.status !== planegcs.SolveStatus.Failed || result.conflicting.length) break;
  }
  const { conflicting, redundant } = result!;
  if (!conflicting.length) {
    if (result!.status === planegcs.SolveStatus.Failed) problem = 'These constraints cannot all be satisfied.';
    else {
      const next = solved(gcs, input);
      const name = collapsed(next);
      // Constraints reported as repeats were never enforced, so they are checked too.
      if (name) problem = `These constraints would collapse ${name} to nothing.`;
      else if (![...next.constraints, ...next.dimensions].every(item => satisfied(next, item))) {
        // A repeat that disagrees is a contradiction, not a repeat.
        if (redundant.length) conflicting.push(...redundant.splice(0));
        else problem = 'These constraints cannot all be satisfied.';
      } else sketch = next;
    }
  }

  const over = conflicting.length > 0 || redundant.length > 0 || problem !== undefined;
  const skip = new Set([...conflicting, ...redundant]);
  // Freedom left among the constraints that agree.
  const dof = over ? run(gcs, constraintSystem(gcs, sketch, skip)).dof : result!.dof;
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
  let found: ReadonlyMap<string, Loose[]> | undefined;
  return {
    sketch, conflicting, redundant, elements, sized: radii, problem,
    get loose() { return found ??= loose(); },
    state: over ? 'over' : !empty && dof === 0 ? 'full' : 'under',
    dof: Math.max(0, dof),
  };
}

/** The solver holds a distance to a line from either side of it. A drag may not carry what is
 * dimensioned across the line, where the value would read the same and mean the mirror image. */
function sameSides(before: SketchFeature, after: SketchFeature): boolean {
  const side = (sketch: SketchFeature, item: SketchDimension) => {
    if (item.kind === 'point-line') return Math.sign(offLine(sketch, item.line, pointUv(sketch, item.point)));
    if (item.kind !== 'line-line') return 0;
    const other = entityOf(sketch, item.b) as Extract<SketchEntity, { kind: 'line' }>;
    return Math.sign(offLine(sketch, item.a, pointUv(sketch, other.start)));
  };
  return after.dimensions.every(item => side(before, item) === side(after, item));
}

/** Temporary constraints pull without taking a degree of freedom, so whatever the
 * sketch already fixes wins over the pointer. */
function dragWith(gcs: GcsWrapper, sketch: SketchFeature, pull: Pull): SketchFeature | null {
  const list = constraintSystem(gcs, sketch, new Set());
  for (const [id, [x, y]] of pull.points ?? []) {
    list.push({ id: `drag:x:${id}`, type: 'coordinate_x', p_id: id, x, temporary: true });
    list.push({ id: `drag:y:${id}`, type: 'coordinate_y', p_id: id, y, temporary: true });
  }
  if (pull.radius) list.push({ id: 'drag:radius', type: 'circle_radius', c_id: pull.radius[0], radius: pull.radius[1], temporary: true });
  if (run(gcs, list).status === planegcs.SolveStatus.Failed) return null;
  const next = solved(gcs, sketch);
  return !collapsed(next) && sameSides(sketch, next) && [...next.constraints, ...next.dimensions].every(item => satisfied(next, item)) ? next : null;
}

function independentWith(gcs: GcsWrapper, sketch: SketchFeature, groups: Item[][]): number[] {
  const list = constraintSystem(gcs, sketch, new Set());
  const join = joinedPoints(sketch);
  let dof = run(gcs, list).dof;
  return groups.map(group => {
    if (dof <= 0) return -1;
    return group.findIndex(item => {
      const added = tagged(sketch, item, join);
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
