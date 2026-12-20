/* What each joint of a layout has to give, worked out from the drawing as it is now: the same rough,
 * static estimate as for a mated joint (src/library/motorTorque.ts), with stand-ins standing in for
 * parts that are not designed yet and with tension cables taken into it. See docs/layout.md. */
import { Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import type { LibraryItem } from '../library/catalog';
import { motorDriveOf } from '../library/driveRecord';
import { itemFor, type LibraryView } from '../library/view';
import {
  candidates, DEFAULT_GEAR_EFFICIENCY, figuresOf, judge, kilograms, liftGoverns, metres, setMotorDrive, stated, swingOf,
  type Candidate, type Chain, type TorqueNeed, type Verdict,
} from '../library/motorTorque';
import { liftsForAPerson, personArm } from '../library/lifting';
import { atWorst, HOLD_SLIDES, tooManySlides, travelsOf, type Shift, type Travel } from '../library/travel';
import { graspWorld } from '../precision/grasp';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Layout, type LayoutPoint, type Mate } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { cableForceAlong, cablesAcross, holdingTorque, type CableHold, type Held } from './cables';
import {
  beyondOf, boxCorners, isBaseJoint, isBox, isLink, layoutOf, linkLengthMm, linksAt, otherEnd, pointOf, positionOf, stretchedReachMm,
} from './geometry';
import { asDrawn, carriersOf, handJoints, hasMate, isMotor, LAYOUT_JOINT, mountedAt, mountOf, turningMateAt } from './mounts';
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
  /** Whether that is for want of trying every place its slides can stand in. */
  unsettled: boolean;
  /** The torque of a turning joint. */
  need: TorqueNeed | null;
  /** The force that holds a sliding joint, N. */
  forceN: number | null;
  /** How much the cables add to the holding torque of the case that governs, N·m: below zero they help. */
  cableNm: number;
  /** The names of the cables that pull across this joint. */
  cables: string[];
  cableIds: string[];
  /** The tension each of them would need to hold the joint by itself, in the pose it is drawn in with the slides at their worst. */
  holds: CableHold[];
  /** How far the joint reaches with every link beyond it stretched out, mm. */
  reachMm: number;
  /** Stand-ins weighed from their size, as if solid PLA. */
  estimated: string[];
  /** What is carried but has no mass yet, so the figures are only a floor. */
  missing: string[];
  /** What is carried and still being built, so its own weight is not known yet. */
  pending: string[];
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

/** What a joint's figures leave out for want of a mass, or nothing. */
export const leftOutOf = (load: JointLoad): string => load.missing.length ? `Left out, no mass yet: ${load.missing.join(', ')}.` : '';

interface Mass { id: string; name: string; kg: number; at: Vector3 }
interface Carried {
  masses: Mass[]; missing: string[]; estimated: string[]; motors: string[]; pending: string[];
  /** The farthest points of what is carried, for the lever of a payload. */
  reach: Chain['reach'];
  /** The grasp point, where the component that holds it stands on the layout. */
  grasp: Chain['grasp'];
  /** The components carried. */
  ids: ReadonlySet<string>;
}

/** The components mounted on a joint that it moves: all but the motors, which drive it. */
const movedAt = (assembly: AssemblyDocument, pointId: string) => mountedAt(assembly, pointId).filter(item => !isMotor(assembly, item));

/** Everything that moves with a joint, in an assembly that stands as it is drawn, with what the mates made by hand
 * at it turn. The joint's `driver` is not counted, wherever it is mounted. */
function carriedBy(assembly: AssemblyDocument, layout: Layout, pointId: string, links: ReadonlySet<string>, points: ReadonlySet<string>, context: LoadContext, turned: ReadonlySet<string>, driver?: string): Carried {
  const { rebuilt, library } = context;
  const holds = (id: string) => points.has(id);
  const out: Carried = { masses: [], missing: [], estimated: [], motors: [], pending: [], reach: [...points].map(id => ({ id, at: positionOf(layout, id) })), grasp: null, ids: new Set() };
  const moved = new Set(movedAt(assembly, pointId).map(item => item.id));
  for (const instance of assembly.instances) {
    const mount = mountOf(instance);
    if (mount && (mount.pointId !== undefined ? holds(mount.pointId) : links.has(mount.standInId) || layout.standIns.some(item => item.id === mount.standInId && isBox(item) && holds(item.shape.atId)))) {
      moved.add(instance.id);
    }
  }
  // Parts mated by hand to something carried are carried too.
  const carriers = carriersOf(assembly);
  const carriedIds = assembly.instances.filter(item => item.id !== driver && (turned.has(item.id) || moved.has(carriers.get(item.id) ?? ''))).map(item => item.id);
  const bodies = new Set(assembly.instances.filter(item => carriedIds.includes(item.id)).map(item => mountOf(item)?.standInId));
  out.ids = new Set(carriedIds);
  const graspAt = graspWorld(assembly), holder = graspAt && assembly.instances.find(item => item.id === assembly.graspPoint!.instanceId)!;
  if (holder && (carriedIds.includes(holder.id) || assembly.instances.some(item => item.id === carriers.get(holder.id) && mountOf(item)))) {
    out.grasp = { id: holder.id, at: new Vector3(...graspAt), name: holder.name, onJoint: carriedIds.includes(holder.id) };
  }
  const weighed = new Set<string>();
  for (const id of carriedIds) {
    const instance = assembly.instances.find(item => item.id === id)!;
    const part = resolvePart(assembly, instance.reference);
    const pending = massPending(part, rebuilt);
    if (pending) out.pending.push(instance.name);
    const kg = part.body && !pending ? partMassKg(part, rebuilt, library) : null;
    const { min, max } = componentBounds(assembly, id, rebuilt);
    for (let corner = 0; corner < 8; corner++) out.reach.push({ id, at: new Vector3(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z) });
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
    out.masses.push({ id, name: instance.name, kg, at: partCenter(part, instance, rebuilt) });
  }
  for (const item of layout.standIns) {
    if (weighed.has(item.id)) continue;
    if (isLink(item)) {
      if (!links.has(item.id) && !bodies.has(item.id)) continue;
      const middle = positionOf(layout, item.shape.from).add(positionOf(layout, item.shape.to)).multiplyScalar(0.5);
      let kg = item.massKg;
      if (kg === undefined) {
        kg = linkLengthMm(layout, item) * item.shape.widthMm * item.shape.thicknessMm * 1e-9 * STAND_IN_MATERIAL.densityKgM3;
        out.estimated.push(item.name);
      }
      out.masses.push({ id: item.id, name: item.name, kg, at: middle });
    } else if (isBox(item)) {
      if (!holds(item.shape.atId) && !bodies.has(item.id)) continue;
      out.reach.push(...boxCorners(layout, item).map(at => ({ id: item.id, at })));
      if (item.massKg === undefined) out.missing.push(item.name);
      else out.masses.push({ id: item.id, name: item.name, kg: item.massKg, at: positionOf(layout, item.shape.atId) });
    }
  }
  return out;
}

/** The slides that move part of what a joint turns: those that slide on something it carries. Each takes along
 * what it moves through mates, and all that is drawn beyond the links among that: points, stand-ins and what is
 * mounted there. */
function travelsBeyond(assembly: AssemblyDocument, layout: Layout, pointId: string, points: ReadonlySet<string>, carried: Carried, travels: readonly Travel[]): Travel[] {
  const carriers = carriersOf(assembly);
  return travels.filter(travel => carried.ids.has(travel.baseId)).map(travel => {
    const at = assembly.mates.find(mate => mate.id === travel.mateId)!.metadata[LAYOUT_JOINT];
    const beyond = typeof at === 'string' ? beyondOf(layout, at) : null;
    const standIns = new Set(beyond?.ok ? beyond.links : []);
    for (const item of assembly.instances) {
      const standInId = travel.moves.has(item.id) && mountOf(item)?.standInId;
      if (standInId) standIns.add(standInId);
    }
    // A point stays where it is when the joint reaches it without a link that slides.
    const staying = new Set([pointId]);
    for (const id of staying) for (const link of linksAt(layout, id)) if (!standIns.has(link.id)) staying.add(otherEnd(link, id));
    const moved = new Set([...points].filter(id => !staying.has(id)));
    for (const item of layout.standIns) {
      if (isLink(item) ? moved.has(item.shape.from) && moved.has(item.shape.to) : isBox(item) && moved.has(item.shape.atId)) standIns.add(item.id);
    }
    const mounted = assembly.instances.filter(item => {
      const carrier = assembly.instances.find(other => other.id === carriers.get(item.id)), mount = carrier && mountOf(carrier);
      return mount && (mount.pointId !== undefined ? moved.has(mount.pointId) : standIns.has(mount.standInId));
    }).map(item => item.id);
    return { ...travel, moves: new Set([...travel.moves, ...standIns, ...moved, ...mounted]) };
  });
}

function turning(mate: Mate | undefined, assembly: AssemblyDocument, layout: Layout, point: LayoutPoint, carried: Carried, points: ReadonlySet<string>, context: LoadContext, travels: readonly Travel[]) {
  const origin = new Vector3(...point.atMm), axis = new Vector3(...point.joint!.axis).normalize();
  const payloadKg = kilograms(stated(context.needs, 'payload'));
  const { spanRad, span, cycleS, cycle, moveS, accelerationRadS2 } = swingOf({ limits: mate?.limits ?? null, drive: mate?.drive }, context.needs);
  const cabled = cablesAcross(layout, points).length > 0;
  const chain: Omit<Chain, 'hold'> = {
    origin, axis, masses: carried.masses, reach: carried.reach, grasp: carried.grasp, payloadKg, accelerationRadS2,
    reachM: isBaseJoint(layout, point.id) ? metres(stated(context.needs, 'reach')) : null,
    person: liftsForAPerson(assembly) ? personArm(assembly.measuredReference) : null,
  };
  const drawnAt = (shift: Shift): Layout => ({ ...layout, points: layout.points.map(item => ({ ...item, atMm: new Vector3(...item.atMm).add(shift(item.id)).toArray() })) });
  // A cable's pull changes along a slide on its own account, so places between the ends are tried too.
  const worst = atWorst(travels, shift => {
    const moved = cabled ? drawnAt(shift) : layout;
    // What the cables would have to be tensioned to is read from the loads of the case that governs.
    const held: Held[][] = [];
    const figures = figuresOf({ ...chain, hold: loads => { held.push(loads); return holdingTorque(moved, origin, axis, points, loads).staticNm; } }, shift);
    return { ...figures, moved, held: held[liftGoverns(figures) ? 1 : 0]! };
  }, figures => figures.totalNm, cabled ? 3 : 0);
  if (!worst) return { why: `${tooManySlides(point.name)} ${HOLD_SLIDES}`, unsettled: true };
  const { outward: _outward, moment: _moment, held, moved, ...figures } = worst.result;
  const { cables, holds } = holdingTorque(moved, origin, axis, points, held);

  const driven = mate?.drive?.rotationRadPerS ?? null;
  const stateSpeed = driven !== null && driven > 0;
  const need: TorqueNeed = {
    mateId: point.id, jointName: point.name, ...figures, slides: worst.at, cables,
    beyond: carried.masses.map(mass => mass.name), missing: carried.missing, payloadKg, motorsBeyond: carried.motors,
    spanRad, span, cycleS, cycle, accelerationRadS2,
    speedRpm: (stateSpeed ? driven : 2 * spanRad / moveS) * 60 / (2 * Math.PI), speed: stateSpeed ? 'stated' : 'move', vertical: Math.abs(axis.z) > 0.99,
  };
  return { need, cableNm: liftGoverns(need) ? need.lift.cableNm : need.cableNm, cables, holds };
}

/** The force that holds a sliding joint where it is: gravity and the cables, along its axis. */
function sliding(layout: Layout, point: LayoutPoint, carried: Carried, points: ReadonlySet<string>, context: LoadContext) {
  const axis = new Vector3(...point.joint!.axis).normalize();
  const emptyKg = carried.masses.reduce((sum, mass) => sum + mass.kg, 0), loadedKg = emptyKg + (carried.grasp?.onJoint === false ? 0 : kilograms(stated(context.needs, 'payload')) ?? 0);
  const along = cableForceAlong(layout, axis, points);
  const forceN = Math.max(...[emptyKg, loadedKg].flatMap(kg => along.map(pull => Math.abs(pull - kg * STANDARD_GRAVITY * axis.z))));
  return { forceN, cables: [...new Set(cablesAcross(layout, points).map(cable => cable.name))] };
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

/** One joint of a layout that stands as drawn, with what it has to give. `asked` is the motor
 * asking and the mate it would turn, where that is not what the motor mounted on the joint records. */
function loadOn(assembly: AssemblyDocument, layout: Layout, point: LayoutPoint & { joint: NonNullable<LayoutPoint['joint']> }, context: LoadContext, travels: readonly Travel[], asked?: { driver: AssemblyInstance; mateId: string }): JointLoad {
  const mounted = motorAt(assembly, point.id, context.library);
  const motor = asked?.driver ?? mounted?.instance;
  const drive = motor && motorDriveOf(motor);
  const load: JointLoad = {
    pointId: point.id, name: point.name, kind: point.joint.kind, why: null, unsettled: false, need: null, forceN: null, cableNm: 0, cables: [], cableIds: [], holds: [],
    reachMm: 0, estimated: [], missing: [], pending: [], motor: mounted?.instance ?? null, item: mounted?.item ?? null, gearRatio: 1, verdict: null, state: null, candidates: [],
  };
  const beyond = beyondOf(layout, point.id);
  if (!beyond.ok) return { ...load, why: beyond.why };
  const byHand = handJoints(assembly).filter(item => item.pointId === point.id);
  if (!beyond.links.size && !movedAt(assembly, point.id).length && !byHand.length) return { ...load, why: `Nothing hangs from ${point.name} yet, so nothing ${point.joint.kind === 'turns' ? 'turns about' : 'slides on'} it.` };
  const carried = carriedBy(assembly, layout, point.id, beyond.links, beyond.points, context, new Set(byHand.flatMap(item => item.turns)), motor?.id);
  load.cableIds = cablesAcross(layout, beyond.points).map(cable => cable.id);
  load.reachMm = stretchedReachMm(layout, point.id, beyond.links);
  load.estimated = carried.estimated;
  load.missing = carried.missing;
  load.pending = carried.pending;
  if (point.joint.kind === 'slides') return { ...load, ...sliding(layout, point, carried, beyond.points, context) };
  // The mate the motor turns says how far and how fast, when it is at this joint; else the one the layout made here.
  const mates = [...assembly.mates.filter(item => item.metadata[LAYOUT_JOINT] === point.id && item.kind === 'revolute'), ...byHand.map(item => item.mate)];
  const mateId = asked ? asked.mateId : drive?.mateId;
  Object.assign(load, turning(mates.find(item => item.id === mateId) ?? mates[0], assembly, layout, point, carried, beyond.points, context, travelsBeyond(assembly, layout, point.id, beyond.points, carried, travels)));
  if (!load.need) return load;
  const efficiency = drive?.efficiency ?? DEFAULT_GEAR_EFFICIENCY;
  const factor = Math.max(motor?.demand?.safetyFactor ?? 0, context.safetyFactor);
  load.gearRatio = drive?.gearRatio ?? 1;
  if (mounted?.item) load.verdict = judge(load.need, mounted.item, { gearRatio: load.gearRatio, efficiency }, factor);
  // A total with parts left out is only a floor, so it cannot say the motor holds.
  if (load.verdict) load.state = !load.verdict.passes ? 'fail' : carried.missing.length ? 'not-checked' : 'pass';
  if (load.state !== 'pass') load.candidates = candidates(load.need, efficiency, factor);
  return load;
}

/** Every joint of the layout with what it has to give. */
export function jointLoads(current: AssemblyDocument, context: LoadContext): JointLoad[] {
  const assembly = asDrawn(current), layout = layoutOf(assembly), travels = travelsOf(assembly, context.rebuilt);
  return layout.points.flatMap(point => point.joint ? [loadOn(assembly, layout, { ...point, joint: point.joint }, context, travels)] : []);
}

/** What the motor `driver` is asked for at one joint of the layout to turn the mate `mateId` there, or null when the point is no joint. */
export function jointLoadFor(current: AssemblyDocument, pointId: string, driver: AssemblyInstance, mateId: string, context: LoadContext): JointLoad | null {
  const assembly = asDrawn(current), layout = layoutOf(assembly), point = pointOf(layout, pointId);
  return point?.joint ? loadOn(assembly, layout, { ...point, joint: point.joint }, context, travelsOf(assembly, context.rebuilt), { driver, mateId }) : null;
}
