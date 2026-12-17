/* Where each cable run goes, and whether its wire survives the joints it crosses.
 *
 * A route is a polyline: out of one connector, past waypoints that each move with one
 * component, into the other. It is checked, not simulated: bends are the largest arcs that
 * fit the polyline, and length is measured along it at sampled joint positions. Whether the
 * cable meets a part is in `wireFit.ts`, against the assembly as it stands, not swept through the
 * joints' travel. The shape a slack loop takes is not modeled. Millimeters.
 */
import { Matrix4, Vector3 } from 'three';
import { resolvePart, type AssemblyDocument, type Frame, type PortEnd, type RouteWaypoint } from './documents';
import { isRotation, jointSweep, limitsOf, movableDofs, type Joint, type JointValues } from './mates';
import { driveRangeOf } from './motion';
import type { Vec3 } from './model';
import { portFrame } from './portFrames';
import { connectorAt, connectorName, type CableRun } from './wiring';

/** Bare copper of an AWG conductor, plus typical hookup wire insulation. */
export const wireDiameterMm = (awg: number): number => 0.127 * 92 ** ((36 - awg) / 39) + 0.8;
/** Loose wires bundled together. */
export const bundleDiameterMm = (gauges: number[]): number => gauges.length === 1
  ? wireDiameterMm(gauges[0])
  : 1.2 * Math.sqrt(gauges.reduce((sum, awg) => sum + wireDiameterMm(awg) ** 2, 0));
/** Rules of thumb in bundle diameters, used until a datasheet radius is entered. */
export const FIXED_BEND_DIAMETERS = 4;
export const FLEXING_BEND_DIAMETERS = 10;
/** Added to the longest path when the cut length is automatic. */
const SERVICE_ALLOWANCE = 1.1;
/** How much longer than the straight way a route may be to pass its hinges. */
const MAX_HINGE_DETOUR = 1.5;
/** Enough to resolve three joints finely; more joints are sampled more coarsely. */
const MAX_SAMPLES = 20000;

const vector = (value: Vec3) => new Vector3(...value);
const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
const tidyVec = (value: Vector3): Vec3 => [tidy(value.x), tidy(value.y), tidy(value.z)];

interface Placement { world: Map<string, Matrix4>; sweep: ReturnType<typeof jointSweep> }

/** Every movable joint at zero, or as close as its limits allow, so a route does not depend on
 * the pose the assembly happens to be saved in. A static joint stays where it is held. */
function atHome(assembly: AssemblyDocument): Placement {
  const sweep = jointSweep(assembly);
  const home = new Map(sweep.links.map(({ mate, values: held }) => {
    const values: JointValues = { ...held };
    for (const dof of movableDofs(mate)) {
      const range = limitsOf(mate, dof);
      values[dof] = range ? Math.min(range[1], Math.max(range[0], 0)) : 0;
    }
    return [mate.id, values];
  }));
  return { sweep, world: sweep.at(home) };
}

/** The joints that can move and stand between two components: what moves one against the other. */
function movingBetween({ sweep }: Placement, from: string, to: string): Joint[] {
  const above = new Map(sweep.tree.joints.map(joint => [joint.childId, joint]));
  const chain = (id: string) => {
    const joints: Joint[] = [];
    for (let joint = above.get(id); joint; joint = above.get(joint.parentId)) joints.push(joint);
    return joints;
  };
  const up = chain(from), down = chain(to);
  while (up.length && down.length && up.at(-1)!.mate.id === down.at(-1)!.mate.id) { up.pop(); down.pop(); }
  return [...up, ...down.reverse()].filter(joint => movableDofs(joint.mate).length > 0);
}

function frameOf(assembly: AssemblyDocument, end: PortEnd): Frame | null {
  const instance = assembly.instances.find(item => item.id === end.instanceId)!;
  const part = resolvePart(assembly, instance.reference);
  return portFrame(part, part.ports.find(port => port.id === end.portId)!);
}

/** A point of the route, in one component's part coordinates. */
interface PathPoint { instanceId: string; atMm: Vec3; index: number }

const along = (frame: Frame, distance: number): Vec3 => tidyVec(vector(frame.originMm).addScaledVector(vector(frame.zAxis), distance));
const worldOf = (world: Map<string, Matrix4>, point: { instanceId: string; atMm: Vec3 }) => vector(point.atMm).applyMatrix4(world.get(point.instanceId)!);
const localOf = (world: Map<string, Matrix4>, instanceId: string, point: Vector3): Vec3 => tidyVec(point.clone().applyMatrix4(world.get(instanceId)!.clone().invert()));

/** The default way between two connectors: past each hinge on its axis, where turning it
 * changes the length least, with a loop out of any connector that faces away. Hinges are
 * passed only if reaching their axes neither bends the wire harder than going straight
 * across nor takes a long way round. */
function automaticVia(placement: Placement, ends: [PortEnd, PortEnd], frames: [Frame, Frame], stub: number, bend: number): RouteWaypoint[] {
  const { world, sweep } = placement;
  const exits = ends.map((end, i) => worldOf(world, { instanceId: end.instanceId, atMm: along(frames[i], stub) }));
  const middle = exits[0].clone().add(exits[1]).multiplyScalar(0.5);
  // Sliding joints change the length wherever the wire crosses them.
  const hinges = movingBetween(placement, ends[0].instanceId, ends[1].instanceId)
    .filter(joint => { const dofs = movableDofs(joint.mate); return dofs.includes('rz') && !dofs.includes('tx'); });
  const onAxis = hinges.map(joint => {
    const link = sweep.links.find(item => item.mate.id === joint.mate.id)!;
    const frame = world.get(joint.parentId)!.clone().multiply(link.near);
    const origin = new Vector3().setFromMatrixPosition(frame), axis = new Vector3().setFromMatrixColumn(frame, 2).normalize();
    const point = origin.addScaledVector(axis, middle.clone().sub(origin).dot(axis));
    return { instanceId: joint.parentId, atMm: localOf(world, joint.parentId, point) };
  });
  /** A wire leaving a connector away from its destination turns through two bends, not one. */
  const loop = (i: number, passes: RouteWaypoint[]): RouteWaypoint[] => {
    const next = i === 0 ? passes[0] : passes.at(-1);
    const toward = (next ? worldOf(world, next) : exits[1 - i]).clone().sub(exits[i]);
    const pose = world.get(ends[i].instanceId)!;
    const out = vector(frames[i].zAxis).transformDirection(pose);
    if (toward.lengthSq() < 1e-6 || toward.clone().normalize().dot(out) > -0.5) return [];
    let side = toward.clone().addScaledVector(out, -toward.dot(out));
    if (side.length() < 1e-3) side = vector(frames[i].xAxis).transformDirection(pose);
    const point = exits[i].clone().addScaledVector(side.normalize(), Math.max(2 * bend, stub));
    return [{ instanceId: ends[i].instanceId, atMm: localOf(world, ends[i].instanceId, point) }];
  };
  const through = (passes: RouteWaypoint[]) => [...loop(0, passes), ...passes, ...loop(1, passes)];
  if (!onAxis.length) return through([]);
  const shape = (via: RouteWaypoint[]) => {
    const points = [
      { instanceId: ends[0].instanceId, atMm: frames[0].originMm }, { instanceId: ends[0].instanceId, atMm: along(frames[0], stub) },
      ...via,
      { instanceId: ends[1].instanceId, atMm: along(frames[1], stub) }, { instanceId: ends[1].instanceId, atMm: frames[1].originMm },
    ].map(point => worldOf(world, point));
    const apart = points.filter((point, i) => i === 0 || point.distanceTo(points[i - 1]) > 0.01);
    return { tight: bendRadii(apart).filter(radius => radius < bend - 1e-9).length, length: lengthOf(apart) };
  };
  const hinged = through(onAxis), straight = through([]);
  const a = shape(hinged), b = shape(straight);
  return a.tight > b.tight || a.length > MAX_HINGE_DETOUR * b.length ? straight : hinged;
}

export interface RoutePath {
  /** The waypoints in use, the user's or the automatic ones. */
  via: RouteWaypoint[];
  automatic: boolean;
  bundleMm: number;
  /** Connector, straight exit, waypoints, straight entry, connector. Empty while a connector has no position. */
  points: PathPoint[];
}

function routeWith(assembly: AssemblyDocument, run: CableRun, placement: Placement): RoutePath {
  const bundleMm = bundleDiameterMm(run.conductors.map(item => item.net.gaugeAwg));
  // Room to bend out of each connector: more for a wire that a joint will flex.
  const moving = movingBetween(placement, run.ends[0].instanceId, run.ends[1].instanceId).length > 0;
  const bend = run.route?.minBendRadiusMm ?? (moving ? FLEXING_BEND_DIAMETERS : FIXED_BEND_DIAMETERS) * bundleMm;
  const stub = Math.max(10, Math.ceil(1.5 * bend));
  const automatic = !run.route?.via;
  const frames = run.ends.map(end => frameOf(assembly, end));
  if (!frames[0] || !frames[1]) return { via: run.route?.via ?? [], automatic, bundleMm, points: [] };
  const [a, b] = frames as [Frame, Frame];
  const via = run.route?.via ?? automaticVia(placement, run.ends, [a, b], stub, bend);
  const [from, to] = run.ends;
  const all = [
    { instanceId: from.instanceId, atMm: a.originMm }, { instanceId: from.instanceId, atMm: along(a, stub) },
    ...via,
    { instanceId: to.instanceId, atMm: along(b, stub) }, { instanceId: to.instanceId, atMm: b.originMm },
  ].map((point, index) => ({ ...point, index }));
  const points = all.filter((point, i) => i === 0 || worldOf(placement.world, point).distanceTo(worldOf(placement.world, all[i - 1])) > 0.01);
  return { via, automatic, bundleMm, points };
}

export const routePath = (assembly: AssemblyDocument, run: CableRun): RoutePath => routeWith(assembly, run, atHome(assembly));

/** Every run's route in world coordinates, as the assembly stands. Cheap enough to follow a drag. */
export function routeLines(assembly: AssemblyDocument, runs: CableRun[]): { key: string; points: Vec3[]; bundleMm: number }[] {
  if (!runs.length) return [];
  const placement = atHome(assembly), now = placement.sweep.at(new Map());
  return runs.map(run => {
    const { points, bundleMm } = routeWith(assembly, run, placement);
    return { key: run.key, bundleMm, points: points.map(point => tidyVec(worldOf(now, point))) };
  });
}

/** Turn angle at each inner point of a polyline, and the segment length free for its arc. */
function corners(points: Vector3[]) {
  const turns = points.map((point, i) => {
    if (i === 0 || i === points.length - 1) return 0;
    const into = point.clone().sub(points[i - 1]), out = points[i + 1].clone().sub(point);
    return into.lengthSq() < 1e-10 || out.lengthSq() < 1e-10 ? 0 : into.angleTo(out);
  });
  const bent = (i: number) => turns[i] > 1e-3;
  // A segment bent at both ends is shared between the two arcs.
  const free = (i: number, other: number) => points[i].distanceTo(points[other]) / (bent(other) ? 2 : 1);
  return turns.map((turn, i) => bent(i) ? { turn, tangent: Math.min(free(i, i - 1), free(i, i + 1)) } : null);
}
/** The largest arc radius that fits each corner; infinite where the wire runs straight. */
export const bendRadii = (points: Vector3[]): number[] => corners(points)
  .map(corner => !corner ? Infinity : corner.turn > Math.PI - 1e-3 ? 0 : corner.tangent / Math.tan(corner.turn / 2));

/** The polyline with its corners rounded to at most `radius`, for drawing. */
export function filletPath(points: Vec3[], radius: number): Vec3[] {
  const path = points.map(vector), rounded = corners(path);
  return path.flatMap((point, i) => {
    const corner = rounded[i];
    if (!corner) return [tidyVec(point)];
    const tangent = Math.min(corner.tangent, radius * Math.tan(Math.min(corner.turn, 3) / 2));
    const start = point.clone().addScaledVector(path[i - 1].clone().sub(point).normalize(), tangent);
    const end = point.clone().addScaledVector(path[i + 1].clone().sub(point).normalize(), tangent);
    return Array.from({ length: 9 }, (_, step) => {
      const t = step / 8;
      return tidyVec(start.clone().multiplyScalar((1 - t) ** 2).addScaledVector(point, 2 * t * (1 - t)).addScaledVector(end, t * t));
    });
  });
}

export interface Finding { severity: 'problem' | 'warning'; text: string }
export interface RunCheck extends RoutePath {
  run: CableRun;
  /** Names of the connectors, from and to. */
  names: [string, string];
  /** Length along the route with the assembly as it stands, and the longest over joint travel. */
  lengthMm: number; requiredMm: number;
  /** What each wire is cut to; null while the run cannot be routed. */
  cutMm: number | null;
  bend: { requiredMm: number; tightestMm: number | null; basis: 'datasheet' | 'estimate' };
  /** Mates whose travel was swept. */
  joints: string[];
  findings: Finding[];
}

interface Travel { mateId: string; dof: keyof JointValues; from: number; to: number }

/** Where each joint the route crosses can go, and what cannot be checked. */
function travelOf(joints: Joint[], placement: Placement, findings: Finding[]): Travel[] {
  return joints.flatMap(({ mate }) => movableDofs(mate).map(dof => {
    // Without limits, the range a driven joint is asked to cover is the travel to survive.
    const limits = limitsOf(mate, dof) ?? driveRangeOf(mate, dof), current = placement.sweep.links.find(link => link.mate.id === mate.id)!.values[dof];
    if (isRotation(dof) && (!limits || limits[1] - limits[0] > 2 * Math.PI + 1e-9)) {
      findings.push({ severity: 'warning', text: `${mate.name} turns more than a full revolution, so the wire across it winds up. Set rotation limits, or use a slip ring.` });
    }
    if (!isRotation(dof) && !limits) findings.push({ severity: 'warning', text: `${mate.name} has no travel limit, so only its current position was checked.` });
    const [from, to] = limits ?? (isRotation(dof) ? [-Math.PI, Math.PI] : [current, current]);
    return { mateId: mate.id, dof, from, to };
  }));
}

/** Every combination of joint positions on an even grid, ends included. */
function* positions(travel: Travel[], placement: Placement): Generator<Map<string, JointValues>> {
  const perAxis = travel.length ? Math.min(37, Math.max(3, Math.floor(MAX_SAMPLES ** (1 / travel.length)))) : 1;
  // An odd count puts a sample in the middle of each range, where a revolute joint usually rests.
  const counts = travel.map(item => item.from === item.to ? 1 : perAxis % 2 ? perAxis : perAxis - 1);
  const step = counts.map(() => 0);
  for (;;) {
    const values = new Map<string, JointValues>(placement.sweep.links.map(link => [link.mate.id, { ...link.values }]));
    travel.forEach(({ mateId, dof, from, to }, i) => { values.get(mateId)![dof] = counts[i] === 1 ? from : from + (to - from) * step[i] / (counts[i] - 1); });
    yield values;
    let axis = 0;
    while (axis < step.length && ++step[axis] === counts[axis]) step[axis++] = 0;
    if (axis === step.length) return;
  }
}

const lengthOf = (points: Vector3[]) => points.reduce((sum, point, i) => i ? sum + point.distanceTo(points[i - 1]) : 0, 0);
const roundUp = (value: number) => Math.ceil((value - 1e-6) / 5) * 5;

export function checkRun(assembly: AssemblyDocument, run: CableRun, length: (valueMm: number) => string, placement = atHome(assembly)): RunCheck {
  const route = routeWith(assembly, run, placement);
  const connectors = run.ends.map(end => connectorAt(assembly, end));
  const names = connectors.map(connectorName) as [string, string];
  const basis = run.route?.minBendRadiusMm ? 'datasheet' as const : 'estimate' as const;
  const unbent = run.route?.minBendRadiusMm ?? FIXED_BEND_DIAMETERS * route.bundleMm;
  const findings: Finding[] = [];
  const result = { ...route, run, names, findings };
  if (!route.points.length) {
    for (const [i, connector] of connectors.entries()) {
      if (!frameOf(assembly, run.ends[i])) findings.push({ severity: 'problem', text: `${names[i]} has no position on its part. Open ${connector.instanceName}'s part and place it on a face.` });
    }
    return { ...result, lengthMm: 0, requiredMm: 0, cutMm: null, bend: { requiredMm: unbent, tightestMm: null, basis }, joints: [] };
  }

  const pairs = route.points.slice(1).map((point, i) => movingBetween(placement, route.points[i].instanceId, point.instanceId));
  const joints = [...new Map(pairs.flat().map(joint => [joint.mate.id, joint])).values()];
  if (placement.sweep.tree.loops.some(group => run.ends.some(end => group.includes(end.instanceId)))) {
    findings.push({ severity: 'warning', text: 'The mates here form a closed loop, which is not solved, so motion was not checked.' });
  }
  const travel = travelOf(joints, placement, findings);
  // A bend with a joint on either side of it flexes as the joint moves.
  const needed = route.points.map((_, i) => {
    if (run.route?.minBendRadiusMm) return run.route.minBendRadiusMm;
    const flexes = [pairs[i - 1], pairs[i]].some(list => list?.length);
    return (flexes ? FLEXING_BEND_DIAMETERS : FIXED_BEND_DIAMETERS) * route.bundleMm;
  });
  const now = placement.sweep.at(new Map());
  const measure = (world: Map<string, Matrix4>) => route.points.map(point => worldOf(world, point));
  const present = measure(now);
  const lengthMm = lengthOf(present);
  let requiredMm = lengthMm;
  const tightest = bendRadii(present);
  for (const values of positions(travel, placement)) {
    const points = measure(placement.sweep.at(values));
    requiredMm = Math.max(requiredMm, lengthOf(points));
    bendRadii(points).forEach((radius, i) => { tightest[i] = Math.min(tightest[i], radius); });
  }

  const cutMm = run.route?.lengthMm ?? roundUp(requiredMm * SERVICE_ALLOWANCE);
  if (cutMm < requiredMm - 1e-6) {
    findings.push({ severity: 'problem', text: `Too short: a ${length(cutMm)} wire goes taut before ${joints.length ? 'the joints reach the end of their travel' : 'it reaches'}. It needs at least ${length(roundUp(requiredMm))}.` });
  }
  const worst = tightest.map((radius, i) => ({ radius, i, share: radius / needed[i] }))
    .filter(corner => corner.share < 1 - 1e-9).sort((a, b) => a.share - b.share);
  if (worst.length) {
    const { radius, i } = worst[0];
    const { index } = route.points[i], last = route.via.length + 3;
    const where = index <= 1 ? `at ${names[0]}` : index >= last - 1 ? `at ${names[1]}` : `at waypoint ${index - 1}`;
    const moving = [pairs[i - 1], pairs[i]].some(list => list?.length) ? ' during joint travel' : '';
    const bend = radius < 0.05 ? `The wire folds back on itself ${where}${moving}` : `Bend of ${length(radius)} radius ${where}${moving}`;
    const more = worst.length > 1 ? ` ${worst.length - 1} more ${worst.length === 2 ? 'bend is' : 'bends are'} too tight.` : '';
    findings.push({ severity: 'problem', text: `${bend}. The minimum here is ${length(needed[i])} (${basis === 'datasheet' ? 'your value' : 'estimate'}).${more}` });
  }
  const bent = tightest.filter(Number.isFinite);
  return {
    ...result, lengthMm: tidy(lengthMm), requiredMm: tidy(requiredMm), cutMm,
    bend: { requiredMm: Math.max(...needed.slice(1, -1), unbent), tightestMm: bent.length ? tidy(Math.min(...bent)) : null, basis },
    joints: joints.map(joint => joint.mate.name),
  };
}

export function checkHarness(assembly: AssemblyDocument, runs: CableRun[], length: (valueMm: number) => string): RunCheck[] {
  if (!runs.length) return [];
  const placement = atHome(assembly);
  return runs.map(run => checkRun(assembly, run, length, placement));
}
