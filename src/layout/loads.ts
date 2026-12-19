/* What each joint of a layout has to give, worked out from the drawing as it is now: the same rough,
 * static estimate as for a mated joint (src/library/motorTorque.ts), with stand-ins standing in for
 * parts that are not designed yet and with tension cables taken into it. See docs/layout.md. */
import { Quaternion, Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import type { LibraryItem } from '../library/catalog';
import { motorDriveOf } from '../library/driveRecord';
import { itemFor, type LibraryView } from '../library/view';
import {
  candidates, DEFAULT_GEAR_EFFICIENCY, judge, kilograms, metres, setMotorDrive, stated, swingOf,
  type Candidate, type TorqueNeed, type Verdict,
} from '../library/motorTorque';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Layout, type LayoutPoint } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import {
  beyondOf, boxCorners, isBaseJoint, isBox, isLink, layoutOf, linkLengthMm, positionOf, stretchedReachMm,
} from './geometry';
import { asDrawn, carriersOf, hasMate, isMotor, LAYOUT_JOINT, mountedAt, mountOf, turningMateAt } from './mounts';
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
  /** What is carried but has no mass yet, so the figures are only a floor. */
  missing: string[];
  /** The motor mounted on the joint, what the library says it is, and how it measures up. */
  motor: AssemblyInstance | null;
  item: LibraryItem | null;
  /** The reduction the mounted motor drives through; 1 is direct. */
  gearRatio: number;
  verdict: Verdict | null;
  /** Whether the mounted motor holds: not checked while it holds only what has been weighed, null where there is none to judge. */
  state: 'pass' | 'fail' | 'not-checked' | null;
  /** Library motors that would carry it, unless the mounted one is known to. */
  candidates: Candidate[];
}

interface Mass { name: string; kg: number; at: Vector3 }
interface Carried {
  masses: Mass[]; missing: string[]; estimated: string[]; motors: string[];
  /** The farthest points of what is carried, for the lever of a payload. */
  reach: Vector3[];
  holds: (pointId: string) => boolean;
}

/** The components mounted on a joint that it moves: all but the motors, which drive it. */
const movedAt = (assembly: AssemblyDocument, pointId: string) => mountedAt(assembly, pointId).filter(item => !isMotor(assembly, item));

/** Everything that moves with a joint, in an assembly that stands as it is drawn. */
function carriedBy(assembly: AssemblyDocument, layout: Layout, pointId: string, links: ReadonlySet<string>, points: ReadonlySet<string>, context: LoadContext): Carried {
  const { rebuilt, library } = context;
  const holds = (id: string) => points.has(id);
  const out: Carried = { masses: [], missing: [], estimated: [], motors: [], reach: [...points].map(id => positionOf(layout, id)), holds };
  const moved = new Set(movedAt(assembly, pointId).map(item => item.id));
  for (const instance of assembly.instances) {
    const mount = mountOf(instance);
    if (mount && (mount.pointId !== undefined ? holds(mount.pointId) : links.has(mount.standInId) || layout.standIns.some(item => item.id === mount.standInId && isBox(item) && holds(item.shape.atId)))) {
      moved.add(instance.id);
    }
  }
  // Parts mated by hand to something carried are carried too.
  const carriers = carriersOf(assembly);
  const carriedIds = assembly.instances.filter(item => moved.has(carriers.get(item.id) ?? '')).map(item => item.id);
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
      if (mount?.standInId === undefined) out.missing.push(instance.name);
      continue;
    }
    // A mass stated for a stand-in counts until its part has been weighed: an estimate never replaces it.
    if (part.measuredMassKg === undefined && layout.standIns.some(item => item.id === mount?.standInId && item.massKg !== undefined)) continue;
    if (mount?.standInId !== undefined) weighed.add(mount.standInId);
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
  const outward = far.clone().normalize();
  const headingOf = (arm: Vector3) => arm.lengthSq() > 1e-12 ? arm.clone().normalize() : outward;
  // A cable set for the payload can be the worse load without it, so both are held.
  const held = [
    { nm: weightNm, heading: headingOf(moment) },
    { nm: weightNm + payloadNm, heading: headingOf(moment.clone().addScaledVector(outward, (payloadKg ?? 0) * leverM)) },
  ];
  const side = new Vector3().crossVectors(axis, UP), level = side.lengthSq() > 1e-6;
  side.normalize();
  const cableTorque = (turn: Quaternion) => cables.reduce((sum, pull) => {
    const on = pull.on.clone().sub(origin).applyQuaternion(turn).add(origin);
    const force = pull.toward.clone().sub(on).normalize().multiplyScalar(pull.tensionN);
    return sum + axis.dot(on.sub(origin).multiplyScalar(0.001).cross(force));
  }, 0);
  const falling = (arm: Vector3) => axis.dot(new Vector3().crossVectors(arm, UP.clone().negate()));
  const asDrawnNm = cableTorque(new Quaternion());
  // As it is drawn, and held level on the side it is drawn toward.
  const staticNm = Math.max(...held.flatMap(({ nm, heading }) => {
    const poses = [Math.abs(nm * falling(heading) + asDrawnNm)];
    if (!level) return [...poses, Math.abs(asDrawnNm) + nm];
    for (const sign of [1, -1]) {
      const toward = side.clone().multiplyScalar(sign), leaning = heading.dot(toward);
      if (leaning < -0.1) continue;
      const turn = new Quaternion().setFromAxisAngle(axis, Math.atan2(axis.dot(new Vector3().crossVectors(heading, toward)), leaning));
      poses.push(Math.abs(Math.sign(falling(toward)) * nm + cableTorque(turn)));
    }
    return poses;
  }));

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
  return { need, cableNm: staticNm - (weightNm + payloadNm), cables: [...new Set(cables.map(pull => pull.name))] };
}

/** The force that holds a sliding joint where it is: gravity and the cables, along its axis. */
function sliding(layout: Layout, point: LayoutPoint, carried: Carried, context: LoadContext) {
  const axis = new Vector3(...point.joint!.axis).normalize();
  const emptyKg = carried.masses.reduce((sum, mass) => sum + mass.kg, 0), loadedKg = emptyKg + (kilograms(stated(context.needs, 'payload')) ?? 0);
  const cables = pulls(layout, carried.holds);
  const along = cables.reduce((sum, pull) => sum + axis.dot(pull.toward.clone().sub(pull.on).normalize()) * pull.tensionN, 0);
  return { forceN: Math.max(...[emptyKg, loadedKg].map(kg => Math.abs(along - kg * STANDARD_GRAVITY * axis.z))), cables: [...new Set(cables.map(pull => pull.name))] };
}

/** The motor mounted on a point, which drives it when the point is a joint. */
function motorAt(assembly: AssemblyDocument, pointId: string, library: LibraryView): { instance: AssemblyInstance; item: LibraryItem | null } | null {
  const instance = mountedAt(assembly, pointId).find(item => isMotor(assembly, item));
  return instance ? { instance, item: itemFor(resolvePart(assembly, instance.reference), library) ?? null } : null;
}

/** Set the reduction a mounted motor drives through, in its own drive record. */
export function setGearRatio(assembly: AssemblyDocument, instanceId: string, gearRatio: number): AssemblyDocument {
  if (!(gearRatio >= 1 && gearRatio <= 10000)) throw Error('A gear ratio is from 1 to 10,000: output turns once for that many motor turns.');
  const instance = assembly.instances.find(item => item.id === instanceId);
  const pointId = instance && mountOf(instance)?.pointId;
  if (!instance || pointId === undefined) throw Error('That motor is no longer on a joint.');
  // Until parts meet at the joint there is no mate to name.
  const drive = motorDriveOf(instance) ?? { mateId: '', efficiency: DEFAULT_GEAR_EFFICIENCY, checked: null };
  return setMotorDrive(assembly, instanceId, { ...drive, mateId: hasMate(assembly, drive.mateId) ? drive.mateId : turningMateAt(assembly, pointId) ?? '', gearRatio });
}

/** Every joint of the layout with what it has to give. */
export function jointLoads(current: AssemblyDocument, context: LoadContext): JointLoad[] {
  const assembly = asDrawn(current), layout = layoutOf(assembly);
  return layout.points.flatMap(point => {
    if (!point.joint) return [];
    const mounted = motorAt(assembly, point.id, context.library);
    const load: JointLoad = {
      pointId: point.id, name: point.name, kind: point.joint.kind, why: null, need: null, forceN: null, cableNm: 0, cables: [],
      reachMm: 0, estimated: [], missing: [], motor: mounted?.instance ?? null, item: mounted?.item ?? null, gearRatio: 1, verdict: null, state: null, candidates: [],
    };
    const beyond = beyondOf(layout, point.id);
    if (!beyond.ok) return [{ ...load, why: beyond.why }];
    if (!beyond.links.size && !movedAt(assembly, point.id).length) return [{ ...load, why: `Nothing hangs from ${point.name} yet, so nothing ${point.joint.kind === 'turns' ? 'turns about' : 'slides on'} it.` }];
    const carried = carriedBy(assembly, layout, point.id, beyond.links, beyond.points, context);
    load.reachMm = stretchedReachMm(layout, point.id, beyond.links);
    load.estimated = carried.estimated;
    load.missing = carried.missing;
    if (point.joint.kind === 'slides') return [{ ...load, ...sliding(layout, point, carried, context) }];
    Object.assign(load, turning(assembly, layout, point, carried, context));
    const drive = mounted && motorDriveOf(mounted.instance);
    const efficiency = drive?.efficiency ?? DEFAULT_GEAR_EFFICIENCY;
    const factor = Math.max(mounted?.instance.demand?.safetyFactor ?? 0, context.safetyFactor);
    load.gearRatio = drive?.gearRatio ?? 1;
    if (mounted?.item) load.verdict = judge(load.need!, mounted.item, { gearRatio: load.gearRatio, efficiency }, factor);
    // A total with parts left out is only a floor, so it cannot say the motor holds.
    if (load.verdict) load.state = !load.verdict.passes ? 'fail' : carried.missing.length ? 'not-checked' : 'pass';
    if (load.state !== 'pass') load.candidates = candidates(load.need!, efficiency, factor);
    return [load];
  });
}
