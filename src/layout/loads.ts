/* What each joint of a layout has to give, worked out from the drawing as it is now: the same rough,
 * static estimate as for a mated joint (src/library/motorTorque.ts), with stand-ins standing in for
 * parts that are not designed yet and with tension cables taken into it. See docs/layout.md. */
import { Quaternion, Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import { itemFor, type LibraryView } from '../library/view';
import type { LibraryItem } from '../library/catalog';
import {
  candidates, DEFAULT_GEAR_EFFICIENCY, judge, kilograms, metres, motorDriveOf, stated, swingOf,
  type Candidate, type TorqueNeed, type Verdict,
} from '../library/motorTorque';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Layout, type LayoutPoint } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import {
  beyondOf, boxCorners, isBaseJoint, isBox, isLink, layoutOf, linkLengthMm, pointOf, positionOf, stretchedReachMm,
} from './geometry';
import { LAYOUT_JOINT, mountedAt, mountOf } from './mounts';
import { STAND_IN_MATERIAL } from './parts';

export interface LoadContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  safetyFactor: number;
}

export interface JointLoad {
  pointId: string;
  name: string;
  kind: 'turns' | 'slides';
  /** Why nothing is worked out for this joint, or null. */
  why: string | null;
  /** The torque of a turning joint. */
  need: TorqueNeed | null;
  /** The force that holds a sliding joint, N. */
  forceN: number | null;
  /** How much the cables add to the holding torque, N·m: below zero they help. */
  cableNm: number;
  /** The names of the cables that pull across this joint. */
  cables: string[];
  /** How far the joint reaches with every link beyond it stretched out, mm. */
  reachMm: number;
  /** Stand-ins weighed from their size, as if solid PLA. */
  estimated: string[];
  /** The motor mounted on the joint, what the library says it is, and how it measures up. */
  motor: AssemblyInstance | null;
  item: LibraryItem | null;
  /** The reduction the mounted motor drives through; 1 is direct. */
  gearRatio: number;
  verdict: Verdict | null;
  /** Library motors that would carry it, when none is mounted or the mounted one does not. */
  candidates: Candidate[];
}

interface Mass { name: string; kg: number; at: Vector3 }
interface Carried {
  masses: Mass[]; missing: string[]; estimated: string[]; motors: string[];
  /** The farthest points of what is carried, for the lever of a payload. */
  reach: Vector3[];
  links: ReadonlySet<string>;
  holds: (pointId: string) => boolean;
}

/** Everything that moves with a joint. */
function carriedBy(assembly: AssemblyDocument, layout: Layout, links: ReadonlySet<string>, points: ReadonlySet<string>, context: LoadContext): Carried {
  const { rebuilt, library } = context;
  const holds = (id: string) => points.has(id) || links.has(pointOf(layout, id)?.on ?? '');
  const out: Carried = { masses: [], missing: [], estimated: [], motors: [], reach: [...points].map(id => positionOf(layout, id)), links, holds };
  const carriedIds = new Set<string>();
  for (const instance of assembly.instances) {
    const mount = mountOf(instance);
    if (mount && (mount.pointId !== undefined ? holds(mount.pointId) : links.has(mount.standInId) || layout.standIns.some(item => item.id === mount.standInId && isBox(item) && holds(item.shape.atId)))) {
      carriedIds.add(instance.id);
    }
  }
  // Parts mated by hand to something carried are carried too.
  for (const id of carriedIds) {
    for (const mate of assembly.mates) {
      if (mate.metadata[LAYOUT_JOINT] !== undefined) continue;
      const other = mate.ends[0].instanceId === id ? mate.ends[1].instanceId : mate.ends[1].instanceId === id ? mate.ends[0].instanceId : null;
      const instance = other ? assembly.instances.find(item => item.id === other) : undefined;
      if (instance && !mountOf(instance)) carriedIds.add(instance.id);
    }
  }
  const weighed = new Set<string>();
  for (const id of carriedIds) {
    const instance = assembly.instances.find(item => item.id === id)!;
    const part = resolvePart(assembly, instance.reference);
    const kg = part.body && !massPending(part, rebuilt) ? partMassKg(part, rebuilt, library) : null;
    const { min, max } = componentBounds(assembly, id, rebuilt);
    for (let corner = 0; corner < 8; corner++) out.reach.push(new Vector3(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z));
    const mount = mountOf(instance);
    if (kg === null) {
      // A stand-in's own figure still speaks for a part that has none.
      if (!mount?.body) out.missing.push(instance.name);
      continue;
    }
    if (mount?.body) weighed.add(mount.standInId!);
    if (itemFor(part, library)?.category === 'motor') out.motors.push(instance.name);
    out.masses.push({ name: instance.name, kg, at: partCenter(part, instance, rebuilt) });
  }
  for (const item of layout.standIns) {
    if (weighed.has(item.id)) continue;
    if (isLink(item)) {
      if (!links.has(item.id)) continue;
      const middle = positionOf(layout, item.shape.from).add(positionOf(layout, item.shape.to)).multiplyScalar(0.5);
      let kg = item.massKg;
      if (kg === undefined) {
        kg = linkLengthMm(layout, item) * item.shape.widthMm * item.shape.thicknessMm * 1e-9 * STAND_IN_MATERIAL.densityKgM3;
        out.estimated.push(item.name);
      }
      out.masses.push({ name: item.name, kg, at: middle });
    } else if (isBox(item)) {
      if (!holds(item.shape.atId)) continue;
      out.reach.push(...boxCorners(layout, item));
      if (item.massKg === undefined) out.missing.push(item.name);
      else out.masses.push({ name: item.name, kg: item.massKg, at: positionOf(layout, item.shape.atId) });
    }
  }
  return out;
}

/** The pull of each cable on the carried side of a joint: the point it acts on and its force, N. */
function pulls(layout: Layout, holds: (pointId: string) => boolean): { name: string; on: Vector3; toward: Vector3; tensionN: number }[] {
  return layout.cables.flatMap(cable => cable.via.slice(1).flatMap((id, i) => {
    const before = cable.via[i]!;
    if (holds(before) === holds(id)) return [];
    const [on, toward] = holds(id) ? [id, before] : [before, id];
    return [{ name: cable.name, on: positionOf(layout, on), toward: positionOf(layout, toward), tensionN: cable.tensionN }];
  }));
}

const UP = new Vector3(0, 0, 1);

function turning(assembly: AssemblyDocument, layout: Layout, point: LayoutPoint, carried: Carried, context: LoadContext) {
  const origin = new Vector3(...point.atMm), axis = new Vector3(...point.joint!.axis).normalize();
  const across = (at: Vector3) => {
    const arm = at.clone().sub(origin);
    return arm.addScaledVector(axis, -arm.dot(axis));
  };
  const moment = new Vector3();
  let beyondKg = 0, inertia = 0;
  for (const mass of carried.masses) {
    const arm = across(mass.at).multiplyScalar(0.001);
    beyondKg += mass.kg;
    moment.addScaledVector(arm, mass.kg);
    inertia += mass.kg * arm.lengthSq();
  }
  const far = carried.reach.map(across).reduce((best, arm) => arm.length() > best.length() ? arm : best, new Vector3());
  const modeledM = far.length() / 1000;
  const reach = isBaseJoint(layout, point.id) ? metres(stated(context.needs, 'reach')) : null;
  const payloadKg = kilograms(stated(context.needs, 'payload'));
  const [leverM, lever] = reach !== null && reach > modeledM ? [reach, 'stated reach' as const] : [modeledM, 'modeled' as const];
  const payloadNm = payloadKg ? payloadKg * STANDARD_GRAVITY * leverM : 0;
  if (payloadKg) inertia += payloadKg * leverM * leverM;
  // The lever is held level, the worst pose of the joint turning: every mass pulling the same way.
  const weightNm = moment.length() * STANDARD_GRAVITY;

  const cables = pulls(layout, carried.holds);
  let staticNm = weightNm + payloadNm;
  if (cables.length) {
    // The load as one arm: the masses, and the payload out toward the farthest point.
    const load = moment.clone().addScaledVector(far.lengthSq() ? far.clone().normalize() : new Vector3(), (payloadKg ?? 0) * leverM);
    const heading = load.lengthSq() > 1e-12 ? load.clone().normalize() : far.clone().normalize();
    const side = new Vector3().crossVectors(axis, UP);
    const cableNm = (turn: Quaternion) => cables.reduce((sum, pull) => {
      const on = pull.on.clone().sub(origin).applyQuaternion(turn).add(origin);
      const force = pull.toward.clone().sub(on).normalize().multiplyScalar(pull.tensionN);
      return sum + axis.dot(on.sub(origin).multiplyScalar(0.001).cross(force));
    }, 0);
    const gravityNm = (arm: Vector3) => STANDARD_GRAVITY * axis.dot(new Vector3().crossVectors(arm, UP.clone().negate()));
    // As it is drawn, and held level on the side it is drawn toward.
    const poses = [Math.abs(gravityNm(load) + cableNm(new Quaternion()))];
    if (side.lengthSq() > 1e-6) {
      side.normalize();
      for (const sign of [1, -1]) {
        const level = side.clone().multiplyScalar(sign), leaning = heading.dot(level);
        if (leaning < -0.1) continue;
        const angle = Math.atan2(axis.dot(new Vector3().crossVectors(heading, level)), leaning);
        const turn = new Quaternion().setFromAxisAngle(axis, angle);
        const gravity = gravityNm(level.clone().multiplyScalar(load.length()));
        poses.push(Math.abs(gravity + cableNm(turn)));
      }
    } else poses.push(Math.abs(cableNm(new Quaternion())) + weightNm + payloadNm);
    staticNm = Math.max(...poses);
  }

  const mate = assembly.mates.find(item => item.metadata[LAYOUT_JOINT] === point.id && item.kind === 'revolute');
  const { spanRad, span, cycleS, cycle, moveS, accelerationRadS2 } = swingOf({ limits: mate?.limits ?? null, drive: mate?.drive }, context.needs);
  const accelerationNm = inertia * accelerationRadS2;
  const need: TorqueNeed = {
    mateId: point.id, jointName: point.name, weightNm, payloadNm, accelerationNm, totalNm: staticNm + accelerationNm,
    beyondKg, beyond: carried.masses.map(mass => mass.name), missing: carried.missing, payloadKg, leverM, lever,
    graspM: null, payloadOnJoint: true, graspName: null, motorsBeyond: carried.motors,
    inertiaKgM2: inertia, spanRad, span, cycleS, cycle, accelerationRadS2,
    speedRpm: 2 * spanRad / moveS * 60 / (2 * Math.PI), speed: 'move', vertical: Math.abs(axis.z) > 0.99,
  };
  return { need, cableNm: staticNm - weightNm - payloadNm, cables: [...new Set(cables.map(pull => pull.name))] };
}

/** The force that holds a sliding joint where it is: gravity and the cables, along its axis. */
function sliding(layout: Layout, point: LayoutPoint, carried: Carried, context: LoadContext) {
  const axis = new Vector3(...point.joint!.axis).normalize();
  const kg = carried.masses.reduce((sum, mass) => sum + mass.kg, kilograms(stated(context.needs, 'payload')) ?? 0);
  const cables = pulls(layout, carried.holds);
  const along = cables.reduce((sum, pull) => sum + axis.dot(pull.toward.clone().sub(pull.on).normalize()) * pull.tensionN, 0);
  return { forceN: Math.abs(along - kg * STANDARD_GRAVITY * axis.z), cables: [...new Set(cables.map(pull => pull.name))] };
}

/** The motor mounted on a point, which drives it when the point is a joint. */
export function motorAt(assembly: AssemblyDocument, pointId: string, library: LibraryView): { instance: AssemblyInstance; item: LibraryItem } | null {
  for (const instance of mountedAt(assembly, pointId)) {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    if (item?.category === 'motor') return { instance, item };
  }
  return null;
}

/** Every joint of the layout with what it has to give. */
export function jointLoads(assembly: AssemblyDocument, context: LoadContext): JointLoad[] {
  const layout = layoutOf(assembly);
  return layout.points.flatMap(point => {
    if (!point.joint) return [];
    const mounted = motorAt(assembly, point.id, context.library);
    const load: JointLoad = {
      pointId: point.id, name: point.name, kind: point.joint.kind, why: null, need: null, forceN: null, cableNm: 0, cables: [],
      reachMm: 0, estimated: [], motor: mounted?.instance ?? null, item: mounted?.item ?? null, gearRatio: 1, verdict: null, candidates: [],
    };
    const beyond = beyondOf(layout, point.id);
    if (!beyond.ok) return [{ ...load, why: beyond.why }];
    if (!beyond.links.size) return [{ ...load, why: `No link hangs from ${point.name} yet, so nothing turns about it.` }];
    const carried = carriedBy(assembly, layout, beyond.links, beyond.points, context);
    load.reachMm = stretchedReachMm(layout, point.id, beyond.links);
    load.estimated = carried.estimated;
    if (point.joint.kind === 'slides') return [{ ...load, ...sliding(layout, point, carried, context) }];
    Object.assign(load, turning(assembly, layout, point, carried, context));
    const drive = mounted && motorDriveOf(mounted.instance);
    const efficiency = drive?.efficiency ?? DEFAULT_GEAR_EFFICIENCY;
    const factor = Math.max(mounted?.instance.demand?.safetyFactor ?? 0, context.safetyFactor);
    load.gearRatio = (mounted && mountOf(mounted.instance)?.gearRatio) ?? drive?.gearRatio ?? 1;
    if (mounted) load.verdict = judge(load.need!, mounted.item, { gearRatio: load.gearRatio, efficiency }, factor);
    if (!load.verdict?.passes) load.candidates = candidates(load.need!, efficiency, factor);
    return [load];
  });
}
