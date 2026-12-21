/* Tension cables (tendons) of a layout: the way each runs over its pulleys, the tension along it, what
 * it pulls on every anchor and pulley, how strong it has to be, and the torque it puts on each joint.
 * A quasi-static estimate: no stretch, no moving cable, steady tension. See docs/layout.md.
 * The Layout panel, the joint loads, the motor check and the cable check all read it from here. */
import { Quaternion, Vector3 } from 'three';
import { itemById, ratingOf } from '../library/catalog';
import type { CableConstruction, CableFitting, Layout, LayoutCable } from '../precision/documents';
import { pointOf } from './geometry';

export interface Construction {
  label: string;
  /** Pulley diameter over cable diameter, where a maker publishes one for this construction. */
  recommendedRatio: number | null;
  minimumRatio: number | null;
  /** Friction coefficient taken for a fixed guide, and what it was measured between. */
  guideFriction: number;
  guideNote: string;
  /** The library source of the friction coefficient, and of the pulley sizes. */
  frictionSourceId: string;
  ratioSourceId: string | null;
}
export const CONSTRUCTIONS: Readonly<Record<CableConstruction, Construction>> = {
  'steel-7x7': {
    label: 'Steel wire rope, 7×7', recommendedRatio: 42, minimumRatio: 28,
    guideFriction: 0.4, guideNote: 'nylon on steel, dry', frictionSourceId: 'toolbox-friction', ratioSourceId: 'wescon-tension-cables',
  },
  'steel-7x19': {
    label: 'Steel wire rope, 7×19', recommendedRatio: 24, minimumRatio: 18,
    guideFriction: 0.4, guideNote: 'nylon on steel, dry', frictionSourceId: 'toolbox-friction', ratioSourceId: 'wescon-tension-cables',
  },
  hmpe: {
    label: 'HMPE (Dyneema) braid', recommendedRatio: null, minimumRatio: null,
    guideFriction: 0.1, guideNote: 'AmSteel-Blue on a steel drum', frictionSourceId: 'samson-friction', ratioSourceId: null,
  },
  other: {
    label: 'Other cable', recommendedRatio: null, minimumRatio: null,
    guideFriction: 0.4, guideNote: 'nylon on steel, dry', frictionSourceId: 'toolbox-friction', ratioSourceId: null,
  },
};
export const constructionOf = (cable: LayoutCable): Construction => CONSTRUCTIONS[cable.rope?.construction ?? 'other'];

/** The share of the tension a pulley passes on, from a sheave efficiency table. */
export const PULLEY_EFFICIENCY = { bearing: 0.98, bushed: 0.96 } as const;
export const PULLEY_SOURCE_ID = 'crosby-sheave-efficiency';
/** The share of a cable's breaking strength its end fittings hold, where nothing else is stated. */
export const DEFAULT_TERMINATION_SHARE = 0.8;
/** The design factor on a cable's strength: working load is a fifth of breaking. */
export const DEFAULT_CABLE_FACTOR = 5;
export const STRENGTH_SOURCE_ID = 'wescon-tension-cables';

export const fittingAt = (cable: LayoutCable, pointId: string): CableFitting | undefined => cable.fittings?.find(item => item.pointId === pointId);
export const kindOf = (fitting: CableFitting | undefined) => fitting?.kind ?? 'bearing';
export const efficiencyOf = (fitting: CableFitting | undefined): number => fitting?.efficiency ?? PULLEY_EFFICIENCY[kindOf(fitting) === 'bushed' ? 'bushed' : 'bearing'];
export const frictionOf = (cable: LayoutCable, fitting: CableFitting | undefined): number => fitting?.friction ?? constructionOf(cable).guideFriction;
/** The factor the cable is held to: its own, or the project's where that asks for more. */
export const cableFactor = (cable: LayoutCable, projectFactor: number): number => Math.max(cable.safetyFactor ?? DEFAULT_CABLE_FACTOR, projectFactor);

/** Where a figure of the chosen cable comes from: the library it was copied from, an earlier version of
 * that item, or null for one the user entered. */
export function ropeSource(cable: LayoutCable, field: 'breakingN' | 'diameterMm'): { kind: 'library'; sourceId: string } | { kind: 'earlier'; version: string } | null {
  const rope = cable.rope, item = rope?.itemId ? itemById(rope.itemId) : undefined;
  if (!rope || !item?.cable) return null;
  if (item.version !== rope.itemVersion) return { kind: 'earlier', version: rope.itemVersion ?? '' };
  const published = field === 'breakingN' ? ratingOf(item, 'axialN')!.limit : item.cable.diameterMm;
  return rope[field] === published ? { kind: 'library', sourceId: item.sourceIds[0]! } : null;
}

/** Straight enough that the cable only passes by. */
const STRAIGHT_RAD = 1e-3;
/** A cable that would have to go this far round a pulley has lifted off it instead. */
const LIFTED_RAD = 1.5 * Math.PI;

/** The share of the tension that gets past a point the cable bends round. */
export function passedOn(cable: LayoutCable, pointId: string, wrapRad: number): number {
  if (wrapRad < STRAIGHT_RAD) return 1;
  const fitting = fittingAt(cable, pointId);
  // The capstan equation for a cable sliding round something that does not turn.
  return kindOf(fitting) === 'guide' ? Math.exp(-frictionOf(cable, fitting) * wrapRad) : efficiencyOf(fitting);
}

/** The carried side of a joint turned about it. */
export interface Turn { rotation: Quaternion; origin: Vector3; carried: ReadonlySet<string> }

export interface CableSegment { fromId: string; toId: string; from: Vector3; to: Vector3 }
/** A point between the ends that the cable bears on. */
export interface CableBend {
  pointId: string;
  /** The angle the cable goes round, rad. */
  wrapRad: number;
  center: Vector3;
  /** The pulley's axle, and the way the cable goes round it: 1 is counterclockwise. */
  axis: Vector3;
  side: 1 | -1;
  radiusMm: number;
  /** Where the cable comes onto the pulley. */
  from: Vector3;
  /** The cable comes from inside the pulley, so it cannot run round it as drawn. */
  inside: boolean;
}
export interface CableRoute {
  /** The straight runs, in order. `bends[i]` is between `segments[i]` and `segments[i + 1]`. */
  segments: CableSegment[];
  bends: CableBend[];
  /** Pulleys the cable does not touch. */
  lifted: string[];
}

const UP = new Vector3(0, 0, 1);
const at = (layout: Layout, id: string) => new Vector3(...pointOf(layout, id)!.atMm);

interface Wheel { pointId: string; center: Vector3; axis: Vector3; side: 1 | -1; radiusMm: number }

/** The axle and the side of each pulley, read from the drawing: a joint's pulley turns on the joint's
 * axis, any other lies in the plane of the bend, and the cable passes outside the bend. Where it runs
 * straight it passes over the top. */
function wheelsOf(layout: Layout, cable: LayoutCable): Wheel[] {
  return cable.via.slice(1, -1).map((pointId, i) => {
    const point = pointOf(layout, pointId)!, fitting = fittingAt(cable, pointId);
    const center = at(layout, pointId), before = at(layout, cable.via[i]!), after = at(layout, cable.via[i + 2]!);
    const incoming = center.clone().sub(before), outgoing = after.clone().sub(center), run = after.clone().sub(before);
    if (run.lengthSq() < 1e-9) run.copy(incoming);
    const bend = new Vector3().crossVectors(incoming, outgoing);
    const jointAxis = point.joint?.kind === 'turns' ? new Vector3(...point.joint.axis).normalize() : null;
    const axis = jointAxis && Math.abs(jointAxis.dot(run.clone().normalize())) < 0.95 ? jointAxis
      : bend.length() > 0.02 * incoming.length() * outgoing.length() ? bend.clone().normalize()
        : [UP, new Vector3(0, 1, 0), new Vector3(1, 0, 0)].map(up => new Vector3().crossVectors(run, up)).find(side => side.lengthSq() > 1e-6 * run.lengthSq())?.normalize() ?? new Vector3(0, 1, 0);
    const flat = (vector: Vector3) => vector.clone().addScaledVector(axis, -vector.dot(axis)).normalize();
    let turning = axis.dot(new Vector3().crossVectors(flat(incoming), flat(outgoing)));
    if (Math.abs(turning) < 0.02) {
      const top = new Vector3().crossVectors(axis, UP);
      turning = run.dot(top.lengthSq() > 1e-6 && Math.abs(run.clone().normalize().dot(top)) > 0.05 ? top : new Vector3().crossVectors(axis, new Vector3(1, 0, 0))) || 1;
    }
    const side = (turning > 0 ? 1 : -1) * (fitting?.otherSide ? -1 : 1) as 1 | -1;
    return { pointId, center, axis, side, radiusMm: (fitting?.diameterMm ?? 0) / 2 };
  });
}

/** The way each pulley of a cable is gone round, as the axle times the side: counterclockwise about the axle is positive. */
export function wheelSenses(layout: Layout, cable: LayoutCable): Map<string, Vector3> {
  return new Map(wheelsOf(layout, cable).map(wheel => [wheel.pointId, wheel.axis.clone().multiplyScalar(wheel.side)]));
}

/** Where the straight run to or from `from` leaves the pulley's rim. */
function tangent(from: Vector3, wheel: Wheel, arriving: boolean): { at: Vector3; inside: boolean } {
  const reach = from.clone().sub(wheel.center);
  reach.addScaledVector(wheel.axis, -reach.dot(wheel.axis));
  const distance = reach.length(), out = distance > 1e-9 ? reach.divideScalar(distance) : new Vector3(1, 0, 0);
  if (distance <= wheel.radiusMm * (1 + 1e-9)) return { at: wheel.center.clone().addScaledVector(out, wheel.radiusMm), inside: true };
  const angle = Math.acos(wheel.radiusMm / distance) * wheel.side * (arriving ? 1 : -1);
  const radial = out.clone().multiplyScalar(Math.cos(angle)).addScaledVector(new Vector3().crossVectors(wheel.axis, out), Math.sin(angle));
  return { at: wheel.center.clone().addScaledVector(radial, wheel.radiusMm), inside: false };
}

function wrapOf(wheel: Wheel, from: Vector3, to: Vector3, before: Vector3, after: Vector3): number {
  if (!wheel.radiusMm) {
    const incoming = wheel.center.clone().sub(before), outgoing = after.clone().sub(wheel.center);
    return incoming.lengthSq() && outgoing.lengthSq() ? incoming.angleTo(outgoing) : 0;
  }
  const first = from.clone().sub(wheel.center), last = to.clone().sub(wheel.center);
  const angle = wheel.side * Math.atan2(wheel.axis.dot(new Vector3().crossVectors(first, last)), first.dot(last));
  const wrapped = (angle + 2 * Math.PI) % (2 * Math.PI);
  return 2 * Math.PI - wrapped < STRAIGHT_RAD ? 0 : wrapped;
}

/** The way a cable runs, as drawn or with one joint turned. */
export function routeCable(layout: Layout, cable: LayoutCable, turn?: Turn): CableRoute {
  const moved = (id: string, point: Vector3) => turn?.carried.has(id) ? point.sub(turn.origin).applyQuaternion(turn.rotation).add(turn.origin) : point;
  const startId = cable.via[0]!, endId = cable.via.at(-1)!;
  const start = moved(startId, at(layout, startId)), end = moved(endId, at(layout, endId));
  let wheels = wheelsOf(layout, cable).map(wheel => turn?.carried.has(wheel.pointId)
    ? { ...wheel, center: moved(wheel.pointId, wheel.center), axis: wheel.axis.applyQuaternion(turn.rotation) } : wheel);
  const lifted: string[] = [];
  for (;;) {
    const contacts = wheels.map(wheel => ({ from: wheel.center.clone(), to: wheel.center.clone(), inside: false }));
    // Each run touches two rims, so the points are settled by going back and forth.
    for (let pass = 0; pass < 24 && wheels.some(wheel => wheel.radiusMm); pass++) {
      wheels.forEach((wheel, i) => {
        if (!wheel.radiusMm) return;
        const coming = tangent(i ? contacts[i - 1]!.to : start, wheel, true), going = tangent(i < wheels.length - 1 ? contacts[i + 1]!.from : end, wheel, false);
        contacts[i] = { from: coming.at, to: going.at, inside: coming.inside || going.inside };
      });
    }
    const wraps = wheels.map((wheel, i) => wrapOf(wheel, contacts[i]!.from, contacts[i]!.to, i ? contacts[i - 1]!.to : start, i < wheels.length - 1 ? contacts[i + 1]!.from : end));
    const off = wheels.findIndex((wheel, i) => wheel.radiusMm > 0 && wraps[i]! > LIFTED_RAD);
    if (off >= 0) {
      lifted.push(wheels[off]!.pointId);
      wheels = wheels.filter((_, i) => i !== off);
      continue;
    }
    const stops = [startId, ...wheels.map(wheel => wheel.pointId), endId];
    const segments = stops.slice(1).map((toId, i) => ({
      fromId: stops[i]!, toId, from: i ? contacts[i - 1]!.to : start, to: i < wheels.length ? contacts[i]!.from : end,
    }));
    const bends = wheels.map((wheel, i): CableBend => ({
      pointId: wheel.pointId, wrapRad: wraps[i]!, center: wheel.center, axis: wheel.axis, side: wheel.side, radiusMm: wheel.radiusMm,
      from: contacts[i]!.from, inside: contacts[i]!.inside,
    }));
    return { segments, bends, lifted };
  }
}

/** The line to draw: the straight runs and the arcs round the pulleys between them. */
export function cablePath(route: CableRoute): Vector3[] {
  return route.segments.flatMap((segment, i) => {
    const bend = route.bends[i], out = [segment.from, segment.to];
    if (!bend?.radiusMm) return out;
    const steps = Math.ceil(bend.wrapRad / (Math.PI / 18)), radial = bend.from.clone().sub(bend.center);
    for (let step = 1; step < steps; step++) out.push(radial.clone().applyAxisAngle(bend.axis, bend.side * bend.wrapRad * step / steps).add(bend.center));
    return out;
  });
}

export const pathLengthMm = (route: CableRoute): number => route.segments.reduce((sum, segment) => sum + segment.from.distanceTo(segment.to), 0)
  + route.bends.reduce((sum, bend) => sum + bend.radiusMm * bend.wrapRad, 0);

/** The tension of each run, both ways friction can act. The stated tension is at the first point:
 * it falls along the cable when that end drives it, and rises when the far end pulls it back. */
export function cableTensions(cable: LayoutCable, route: CableRoute): { fall: number[]; rise: number[] } {
  const fall = [cable.tensionN], rise = [cable.tensionN];
  for (const bend of route.bends) {
    const share = passedOn(cable, bend.pointId, bend.wrapRad);
    fall.push(fall.at(-1)! * share);
    rise.push(rise.at(-1)! / share);
  }
  return { fall, rise };
}

/** The points the cable touches, in the order it runs. */
export const stopsOf = (route: CableRoute): string[] => [route.segments[0]!.fromId, ...route.segments.map(segment => segment.toId)];

const toward = (from: Vector3, to: Vector3) => to.clone().sub(from).normalize();

export interface PointLoad {
  pointId: string;
  role: 'anchor' | 'pulley';
  /** The force the cable puts on it, N, every visit counted and the worse way friction acts. */
  loadN: number;
  /** The angle it goes round a pulley in all, rad; null where it only ends. */
  wrapRad: number | null;
}
export interface CableAnalysis {
  cable: LayoutCable;
  route: CableRoute;
  lowestN: number;
  highestN: number;
  lengthMm: number;
  /** One for each point, in the order the cable is drawn. A pulley it does not touch carries nothing. */
  points: PointLoad[];
}

/** The force vectors on each point of the route, with the tensions given. */
function forces(route: CableRoute, tensions: number[]): Vector3[] {
  const along = route.segments.map((segment, i) => toward(segment.from, segment.to).multiplyScalar(tensions[i]!));
  return [along[0]!, ...route.bends.map((_, i) => along[i + 1]!.clone().sub(along[i]!)), along.at(-1)!.clone().negate()];
}

/** The force a cable puts on each point it touches, with friction either way. Where it comes back to a point, its visits add. */
function pointForces(cable: LayoutCable, route: CableRoute): Map<string, [Vector3, Vector3]> {
  const { fall, rise } = cableTensions(cable, route), falling = forces(route, fall), rising = forces(route, rise);
  const found = new Map<string, [Vector3, Vector3]>();
  stopsOf(route).forEach((pointId, i) => {
    const sum = found.get(pointId) ?? [new Vector3(), new Vector3()];
    found.set(pointId, [sum[0].add(falling[i]!), sum[1].add(rising[i]!)]);
  });
  return found;
}

export function analyzeCable(layout: Layout, cable: LayoutCable): CableAnalysis {
  const route = routeCable(layout, cable);
  const { fall, rise } = cableTensions(cable, route), put = pointForces(cable, route);
  const points = [...new Set(cable.via)].map((pointId): PointLoad => {
    const pulley = cable.via.slice(1, -1).includes(pointId);
    return {
      pointId, role: pulley ? 'pulley' : 'anchor', loadN: Math.max(...(put.get(pointId) ?? []).map(force => force.length()), 0),
      wrapRad: pulley ? route.bends.reduce((sum, bend) => bend.pointId === pointId ? sum + bend.wrapRad : sum, 0) : null,
    };
  });
  return { cable, route, lowestN: Math.min(...fall), highestN: Math.max(...rise), lengthMm: pathLengthMm(route), points };
}

/** The most all the cables together put on a point, N. They add as forces, and friction acts either way in
 * each of them on its own, so this is a bound that no mix of directions passes. */
export function totalLoadAt(layout: Layout, pointId: string): number {
  const middle = new Vector3();
  let spreadN = 0, apartN = 0;
  for (const cable of layout.cables.filter(item => item.via.includes(pointId))) {
    const put = pointForces(cable, routeCable(layout, cable)).get(pointId);
    if (!put) continue;
    const [falling, rising] = put;
    middle.addScaledVector(falling, 0.5).addScaledVector(rising, 0.5);
    spreadN += falling.distanceTo(rising) / 2;
    apartN += Math.max(falling.length(), rising.length());
  }
  return Math.min(middle.length() + spreadN, apartN);
}

/** What a point is said to hold: the least stated for it by any cable there, and that cable. */
export function heldAt(layout: Layout, pointId: string): { holdsN: number; cable: LayoutCable } | null {
  return layout.cables.reduce<{ holdsN: number; cable: LayoutCable } | null>((least, cable) => {
    const holdsN = fittingAt(cable, pointId)?.holdsN;
    return holdsN !== undefined && cable.via.includes(pointId) && (!least || holdsN < least.holdsN) ? { holdsN, cable } : least;
  }, null);
}

/** Whether a cable is strong enough: its highest tension with the design factor against what its ends hold. */
export function cableStrength(analysis: CableAnalysis, projectFactor: number) {
  const { cable, highestN } = analysis;
  const factor = cableFactor(cable, projectFactor), terminationShare = cable.terminationShare ?? DEFAULT_TERMINATION_SHARE;
  const breakingN = cable.rope?.breakingN ?? null;
  const takesN = highestN * factor, holdsN = breakingN === null ? null : breakingN * terminationShare;
  return { factor, terminationShare, breakingN, takesN, holdsN, passes: holdsN === null ? null : takesN <= holdsN * (1 + 1e-9) };
}

/** The pulley sizes of a cable against what is published for its construction. */
export function pulleyRatios(cable: LayoutCable, route: CableRoute) {
  const { minimumRatio, recommendedRatio } = constructionOf(cable), diameterMm = cable.rope?.diameterMm;
  return route.bends.filter(bend => bend.wrapRad >= STRAIGHT_RAD).map(bend => ({
    pointId: bend.pointId, ratio: diameterMm && bend.radiusMm ? 2 * bend.radiusMm / diameterMm : null, minimumRatio, recommendedRatio,
  }));
}

/** The torque the runs that cross a joint put on what it carries, N·m about its axis, for given tensions. */
function torqueOf(route: CableRoute, tensions: number[], axis: Vector3, origin: Vector3, carried: ReadonlySet<string>): number {
  return route.segments.reduce((sum, segment, i) => {
    if (carried.has(segment.fromId) === carried.has(segment.toId)) return sum;
    const [on, to] = carried.has(segment.fromId) ? [segment.from, segment.to] : [segment.to, segment.from];
    return sum + axis.dot(on.clone().sub(origin).multiplyScalar(0.001).cross(toward(on, to).multiplyScalar(tensions[i]!)));
  }, 0);
}

export const cablesAcross = (layout: Layout, carried: ReadonlySet<string>): LayoutCable[] =>
  layout.cables.filter(cable => cable.via.slice(1).some((id, i) => carried.has(cable.via[i]!) !== carried.has(id)));

/** The force the cables put along a sliding joint's axis, N, the smallest and the largest friction allows. */
export function cableForceAlong(layout: Layout, axis: Vector3, carried: ReadonlySet<string>): [number, number] {
  return cablesAcross(layout, carried).reduce<[number, number]>(([low, high], cable) => {
    const route = routeCable(layout, cable), { fall, rise } = cableTensions(cable, route);
    const [a, b] = [fall, rise].map(tensions => route.segments.reduce((sum, segment, i) => {
      if (carried.has(segment.fromId) === carried.has(segment.toId)) return sum;
      const [on, to] = carried.has(segment.fromId) ? [segment.from, segment.to] : [segment.to, segment.from];
      return sum + axis.dot(toward(on, to)) * tensions[i]!;
    }, 0)) as [number, number];
    return [low + Math.min(a, b), high + Math.max(a, b)];
  }, [0, 0]);
}

/** What a joint carries, N·m. */
export interface Held {
  /** Its torque held level, with every mass taken to pull the same way. */
  nm: number;
  /** Each weight times its arm from the joint as drawn, added as vectors. */
  moment: Vector3;
  /** The side to hold level where those balance out, as a unit vector. */
  outward: Vector3;
}
export interface CableHold {
  cableId: string;
  name: string;
  /** The tension at its first point that alone, with the other cables as stated, holds the joint in the pose it is drawn in.
   * Null: it pulls the wrong way. */
  tensionN: number | null;
}

/** What is lifted, as a joint's weights are worked out: the design's own load, a person lifting the load set for the arm (25 lb unless another is set), or the lighter one beside it (20 lb). */
export type Scenario = 'design' | 'lift' | 'lighter';

/** How a joint treats the cables a motor winds. */
export interface Winding {
  /** The cable this joint's own motor winds. Its pull is what the motor gives, so it is left out of what the joint holds
   * and the tension that would hold the rest is worked out instead. */
  driving?: string;
  /** The tension at the first point of a cable wound from another joint, for the weight `held[index]`. */
  tension?: (cable: LayoutCable, index: number) => number;
}

/** What winding the cable of this joint asks, for each weight held: the tension at the drum that holds it, null where
 * the cable pulls the way gravity does, and the cable's lever about the joint for each newton at the drum, with and
 * without the friction of its pulleys. The pose that asks most of the cable is the one kept. */
export interface Wound {
  cableId: string;
  cases: { holdN: number | null; leverM: number; idealM: number; restNm: number }[];
}

/** The torque that holds a turning joint against gravity and its cables, N·m. Each weight is taken as
 * drawn and held level on the side it is drawn toward, the worst poses, and friction either way. */
export function holdingTorque(layout: Layout, origin: Vector3, axis: Vector3, carried: ReadonlySet<string>, held: Held[], winding: Winding = {}, asPosed = false) {
  const cables = cablesAcross(layout, carried);
  const driven = cables.findIndex(cable => cable.id === winding.driving);
  const side = new Vector3().crossVectors(axis, UP), level = side.lengthSq() > 1e-6;
  side.normalize();
  const falling = (arm: Vector3) => axis.dot(new Vector3().crossVectors(arm, UP.clone().negate()));
  const poses = ({ nm, moment, outward }: Held): { nm: number; rotation?: Quaternion }[] => {
    // A pose already chosen, such as the elbow bent, is judged as it stands, not also turned to the worst level.
    if (asPosed) return [{ nm: falling(moment) }];
    const heading = moment.lengthSq() > 1e-12 ? moment.clone().normalize() : outward;
    // About a vertical axis the weight turns nothing as drawn; either way round is kept for another mounting.
    if (!level) return [{ nm }, { nm: -nm }];
    return [{ nm: falling(moment) }, ...[1, -1].flatMap(sign => {
      const direction = side.clone().multiplyScalar(sign), leaning = heading.dot(direction);
      if (leaning < -0.1) return [];
      const rotation = new Quaternion().setFromAxisAngle(axis, Math.atan2(axis.dot(new Vector3().crossVectors(heading, direction)), leaning));
      return [{ nm: Math.sign(falling(direction)) * nm, rotation }];
    })];
  };
  /** Each cable's torque with its own tension, and per newton of it, both ways friction acts. A cable a motor winds
   * has the tension that holds the load it is wound for; the one this joint winds is not stated, its lever is what counts. */
  const pulls = (index: number, rotation?: Quaternion) => cables.map(cable => {
    const route = routeCable(layout, cable, rotation && { rotation, origin, carried });
    const tensionN = cable.drive ? winding.tension?.(cable, index) ?? 0 : cable.tensionN;
    const { fall, rise } = cableTensions({ ...cable, tensionN }, route), unit = cableTensions({ ...cable, tensionN: 1 }, route);
    return {
      stated: [fall, rise].map(tensions => torqueOf(route, tensions, axis, origin, carried)),
      perN: [unit.fall, unit.rise].map(tensions => torqueOf(route, tensions, axis, origin, carried)),
      idealPerN: torqueOf(route, route.segments.map(() => 1), axis, origin, carried),
    };
  });

  let staticNm = 0;
  const needed: (number | null)[] = cables.map(() => 0);
  const asked: { holdN: number | null; leverM: number; idealM: number; restNm: number }[][] = held.map(() => []);
  held.forEach((weight, w) => {
    for (const pose of poses(weight)) {
      const found = pulls(w, pose.rotation), rest = found.filter((_, i) => i !== driven);
      const low = rest.reduce((sum, pull) => sum + Math.min(...pull.stated), 0), high = rest.reduce((sum, pull) => sum + Math.max(...pull.stated), 0);
      staticNm = Math.max(staticNm, Math.abs(pose.nm + low), Math.abs(pose.nm + high));
      if (driven >= 0) {
        // The motor holds what the rest leaves, at the worse of the two ways friction acts, through the cable's lever.
        const left = [pose.nm + low, pose.nm + high], restNm = Math.abs(left[0]!) > Math.abs(left[1]!) ? left[0]! : left[1]!;
        const own = found[driven]!, leverM = own.perN[0]!;
        const helps = Math.abs(restNm) < 1e-9 || leverM * restNm < 0;
        asked[w]!.push({ holdN: Math.abs(restNm) < 1e-9 ? 0 : helps ? Math.abs(restNm) / Math.abs(leverM) : null, leverM: Math.abs(leverM), idealM: Math.abs(own.idealPerN), restNm: Math.abs(restNm) });
      }
      // What a cable would have to be tensioned to is asked of the heaviest load as drawn only, and of one gravity turns.
      if (w !== held.length - 1 || pose.rotation || !level) continue;
      found.forEach(({ perN }, i) => {
        if (i === driven) return;
        const others = found.flatMap((pull, j) => j === i || j === driven ? [] : [pull]);
        const against = [Math.min, Math.max].map(pick => pose.nm + others.reduce((sum, pull) => sum + pick(...pull.stated), 0));
        const left = Math.abs(against[0]!) > Math.abs(against[1]!) ? against[0]! : against[1]!;
        if (Math.abs(left) < 1e-9) return;
        const helps = perN.every(value => value * left < -1e-12);
        needed[i] = helps ? Math.abs(left) / Math.min(...perN.map(Math.abs)) : null;
      });
    }
  });
  const holds: CableHold[] = level ? cables.flatMap((cable, i) => i === driven ? [] : [{ cableId: cable.id, name: cable.name, tensionN: needed[i]! }]) : [];
  // The pose that asks most of the cable, with the weight turning something. About a vertical axis a pose the cable
  // cannot help is only another way it might be mounted, so one it can help stands for it.
  const wound: Wound | null = driven < 0 ? null : {
    cableId: cables[driven]!.id,
    cases: asked.map(poses => {
      const failing = poses.filter(pose => pose.holdN === null), holding = poses.filter(pose => pose.holdN !== null);
      const kept = failing.length && (level || !holding.length) ? failing : holding;
      const worst = kept.reduce((best, pose) => (pose.holdN ?? Infinity) > (best.holdN ?? Infinity) || (pose.holdN === best.holdN && pose.restNm > best.restNm) ? pose : best, kept[0]!);
      return worst;
    }),
  };
  return { staticNm, cables: [...new Set(cables.filter((_, i) => i !== driven).map(cable => cable.name))], holds, wound };
}

/** Which side of a pulley the cable passes, for a pulley the cable bends round: over its top, under it, or neither where it lies sideways. */
export function passesOf(layout: Layout, cable: LayoutCable, pointId: string): 'over' | 'under' | null {
  const bend = routeCable(layout, cable).bends.find(item => item.pointId === pointId);
  if (!bend) return null;
  const facing = bend.from.clone().sub(bend.center).applyAxisAngle(bend.axis, bend.side * bend.wrapRad / 2);
  const up = facing.dot(UP) / (facing.length() || 1);
  return up > 0.5 ? 'over' : up < -0.5 ? 'under' : null;
}
