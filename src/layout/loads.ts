/* What each joint of a layout has to give, worked out from the drawing as it is now: the same rough,
 * static estimate as for a mated joint (src/library/motorTorque.ts), with stand-ins standing in for
 * parts that are not designed yet and with tension cables taken into it. See docs/layout.md. */
import { Quaternion, Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import type { LibraryItem } from '../library/catalog';
import { motorDriveOf } from '../library/driveRecord';
import { itemFor, type LibraryView } from '../library/view';
import {
  candidates, DEFAULT_GEAR_EFFICIENCY, figuresOf, judge, kilograms, liftGoverns, metres, setMotorDrive, stated, supplyOf, swingOf,
  type Candidate, type CableStage, type Chain, type Fold, type TorqueNeed, type Verdict,
} from '../library/motorTorque';
import { isArm, liftKgOf, personArm, type SegmentName } from '../library/lifting';
import { atWorst, bearingOn, HOLD_SLIDES, tooManySlides, travelsOf, type Shift, type Travel } from '../library/travel';
import { graspWorld } from '../precision/grasp';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Layout, type LayoutCable, type LayoutPoint, type Mate } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import type { Vec3 } from '../precision/model';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { foldedSegments, poseHung } from './bentPose';
import { cableForceAlong, cablesAcross, holdingTorque, type CableHold, type Held, type Scenario, type Wound } from './cables';
import {
  beyondOf, boxCorners, elbowOf, isBaseJoint, isBox, isLink, layoutOf, pointOf, positionOf, standInOf, stretchedReachMm, type Link,
} from './geometry';
export { elbowOf } from './geometry';
import { carriersOf, hasMate, isMotor, LAYOUT_JOINT, mountedAt, mountOf, standing, turningMateAt, under, type Standing } from './mounts';
import { linkMaterial } from './hollow';
import { standInMass, standInSpeaks } from './massBudget';

export interface LoadContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  safetyFactor: number;
  /** Work the joints out in the elbow-bent pose (upper arm hanging, forearm level) instead of as drawn. */
  bendRad?: number;
  /** The pose is the one to judge, not also turned to the worst level. Set with the bent pose. */
  asPosed?: boolean;
  /** The wearer's segments, already laid along the bent pose. */
  posedArm?: { name: SegmentName; kg: number; at: Vector3 }[];
}

/** What winding a cable asks of the motor of the joint that winds it: the tension at its drum for each thing lifted. */
export interface Winding {
  cableId: string;
  name: string;
  drumMm: number;
  /** The tension at the drum that holds what is lifted, N, by `scenario` and the weight held (`design0`: the design's own parts, `lift1`: with the load a person lifts in the hand, 25 lb unless the design sets another). */
  holdN: Readonly<Record<string, number>>;
  /** The most the motor pulls at the drum: holding the heaviest load and speeding it up, N. */
  peakN: number;
  /** The cable pulls the way gravity does at the joint in some pose, so it cannot hold it. */
  wrongWay: boolean;
}

/** The tension of each wound cable at its drum, by what is lifted: what the other joints it crosses are worked out with. */
type Tensions = ReadonlyMap<string, Readonly<Record<string, number>>>;
const slot = (scenario: Scenario, index: number) => `${scenario}${index}`;
/** A scenario nothing was worked out for, such as lifting at a joint the payload does not hang from, takes the design's own. */
const tensionIn = (tensions: Tensions, cableId: string, scenario: Scenario, index: number): number =>
  tensions.get(cableId)?.[slot(scenario, index)] ?? tensions.get(cableId)?.[slot('design', index)] ?? 0;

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
  /** Stand-ins weighed from their size as set: a hollow section or a material chosen, each as "name (as ...)". */
  sized: string[];
  /** What is carried but has no mass yet, so the figures are only a floor. */
  missing: string[];
  /** What is carried and still being built, so its own weight is not known yet. */
  pending: string[];
  /** The cable this joint's motor winds, and what it asks of the motor. */
  winding: Winding | null;
  /** The cable said to be wound by this joint, though it does not cross it. */
  unreached: string | null;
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
  masses: Mass[]; missing: string[]; estimated: string[]; sized: string[]; motors: string[]; pending: string[];
  /** The farthest points of what is carried, for the lever of a payload. */
  reach: Chain['reach'];
  /** The grasp point, where the component that holds it stands on the layout. */
  grasp: Chain['grasp'];
  /** The components carried. */
  ids: ReadonlySet<string>;
}

/** How a link weighed from its size was taken: its section and what it is made of. */
const sizedAs = (item: Link): string => {
  const { hollow } = item.shape, material = linkMaterial(item);
  return hollow
    ? `a hollow tube, ${Number(hollow.outerMm.toFixed(2))} mm across with a ${Number(hollow.wallMm.toFixed(2))} mm wall, in ${material.name}`
    : `a solid bar in ${material.name}`;
};

/** The components mounted on a joint that it moves: all but the motors, which drive it. */
const movedAt = (assembly: AssemblyDocument, pointId: string) => mountedAt(assembly, pointId).filter(item => !isMotor(assembly, item));

/** Everything that moves with a joint, in an assembly that stands as it is drawn, with what the mates made by hand
 * at it turn. The joint's `driver` is not counted, wherever it is mounted, nor the motor of a joint beyond that winds a
 * cable across it, which stands at the cable's drum. */
function carriedBy({ assembly, drawing, offDrawing }: Standing, pointId: string, links: ReadonlySet<string>, points: ReadonlySet<string>, context: LoadContext, turned: ReadonlySet<string>, driver?: string): Carried {
  const { rebuilt, library } = context, layout = layoutOf(assembly);
  const holds = (id: string) => points.has(id);
  const out: Carried = { masses: [], missing: [], estimated: [], sized: [], motors: [], pending: [], reach: [...points].map(id => ({ id, at: positionOf(layout, id) })), grasp: null, ids: new Set() };
  const moved = new Set(movedAt(assembly, pointId).map(item => item.id));
  for (const instance of assembly.instances) {
    const mount = mountOf(instance);
    if (mount && (mount.pointId !== undefined ? holds(mount.pointId) : links.has(mount.standInId) || layout.standIns.some(item => item.id === mount.standInId && isBox(item) && holds(item.shape.atId)))) {
      moved.add(instance.id);
    }
  }
  // Parts mated by hand to something carried are carried too.
  const carriers = carriersOf(assembly);
  const winders = new Set(cablesAcross(layout, points).flatMap(cable => cable.drive ? mountedAt(assembly, cable.drive.pointId).filter(item => isMotor(assembly, item)).map(item => item.id) : []));
  const carriedIds = assembly.instances.filter(item => item.id !== driver && !winders.has(item.id) && (turned.has(item.id) || moved.has(carriers.get(item.id) ?? ''))).map(item => item.id);
  const bodies = new Set(assembly.instances.filter(item => carriedIds.includes(item.id)).map(item => mountOf(item)?.standInId));
  out.ids = new Set(carriedIds);
  const graspAt = graspWorld(assembly), holder = graspAt && assembly.instances.find(item => item.id === assembly.graspPoint!.instanceId)!;
  if (holder && (carriedIds.includes(holder.id) || assembly.instances.some(item => item.id === carriers.get(holder.id) && mountOf(item)))) {
    out.grasp = { id: holder.id, at: new Vector3(...graspAt), name: holder.name, onJoint: carriedIds.includes(holder.id) };
  }
  const weighed = new Set<string>();
  const placed = (standInId: string, at: Vector3) => at.applyMatrix4(offDrawing(standInId));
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
    // A stand-in's stated mass, or its mass for each metre, counts until its part has been weighed: an estimate never replaces it.
    if (part.measuredMassKg === undefined && standInSpeaks(layout, layout.standIns.find(item => item.id === mount?.standInId))) continue;
    if (mount?.standInId !== undefined) weighed.add(mount.standInId);
    if (itemFor(part, library)?.category === 'motor') out.motors.push(instance.name);
    out.masses.push({ id, name: instance.name, kg, at: partCenter(part, instance, rebuilt) });
  }
  for (const item of layout.standIns) {
    if (weighed.has(item.id)) continue;
    if (isLink(item)) {
      if (!links.has(item.id) && !bodies.has(item.id)) continue;
      const middle = placed(item.id, positionOf(drawing, item.shape.from).add(positionOf(drawing, item.shape.to)).multiplyScalar(0.5));
      // A stated mass, else its mass for each metre, else its size as set or as solid PLA: the budget weighs a link the same way.
      const { kg, basis } = standInMass(drawing, item)!;
      if (basis === 'estimate') out.estimated.push(item.name);
      else if (basis === 'sized') out.sized.push(`${item.name} (${sizedAs(item)})`);
      out.masses.push({ id: item.id, name: item.name, kg, at: middle });
    } else if (isBox(item)) {
      if (!holds(item.shape.atId) && !bodies.has(item.id)) continue;
      out.reach.push(...boxCorners(drawing, item).map(at => ({ id: item.id, at: placed(item.id, at) })));
      if (item.massKg === undefined) out.missing.push(item.name);
      else out.masses.push({ id: item.id, name: item.name, kg: item.massKg, at: placed(item.id, positionOf(drawing, item.shape.atId)) });
    }
  }
  return out;
}

/** The slides that bear on a joint of the layout, whose place goes with `jointId`, with `cables` across it. Each takes along all that rides on what it moves. */
function travelsAt({ assembly, drawing, rides }: Standing, jointId: string, carried: Carried, cables: readonly LayoutCable[], travels: readonly Travel[]): Travel[] {
  const ids = [...assembly.instances, ...drawing.points, ...drawing.standIns].map(item => item.id);
  const along = travels.map(travel => ({ ...travel, moves: new Set(ids.filter(id => under(rides, id).some(at => travel.moves.has(at)))) }));
  return bearingOn(along, [jointId, ...carried.ids, ...cables.flatMap(cable => cable.via)]);
}

/** What winding `cable` asks of its motor, from the torque each case leaves for it to give and the lever of the cable about the joint. */
function windingOf(cable: LayoutCable, calls: { scenario: Scenario; wound: Wound | null }[], figures: { accelerationNm: number; lift: { accelerationNm: number } | null }, governing: Scenario): { winding: Winding; stage: CableStage } {
  const drumMm = cable.drive!.drumDiameterMm, holdN: Record<string, number> = {};
  let peakN = 0, wrongWay = false;
  for (const { scenario, wound } of calls) {
    wound?.cases.forEach((found, index) => {
      holdN[slot(scenario, index)] = found.holdN ?? 0;
      if (scenario === 'lighter') return;
      if (found.holdN === null || found.leverM < 1e-9) { wrongWay = true; return; }
      const speeding = scenario === 'lift' ? figures.lift?.accelerationNm ?? 0 : figures.accelerationNm;
      peakN = Math.max(peakN, found.holdN + speeding / found.leverM);
    });
  }
  // The stage is that of the case that asks most of the cable, in the lifting or the design's own load, whichever governs.
  const cases = calls.find(call => call.scenario === governing)!.wound!.cases;
  const asks = cases.reduce((best, found) => (found.holdN ?? Infinity) > (best.holdN ?? Infinity) ? found : best, cases[0]!);
  const ideal = asks.idealM, drumRadiusM = drumMm / 2000;
  const stage: CableStage = {
    cable: cable.name, drumMm, ratio: ideal / drumRadiusM, efficiency: ideal > 0 ? asks.leverM / ideal : 1,
    holdN: asks.holdN ?? 0, peakN: wrongWay ? 0 : peakN, wrongWay: wrongWay || asks.leverM < 1e-9,
  };
  return { winding: { cableId: cable.id, name: cable.name, drumMm, holdN, peakN: stage.peakN, wrongWay: stage.wrongWay }, stage };
}

function turning(mate: Mate | undefined, assembly: AssemblyDocument, layout: Layout, point: LayoutPoint, jointId: string, carried: Carried, points: ReadonlySet<string>, context: LoadContext, travels: readonly Travel[], tensions: Tensions, fold?: Fold & { points: ReadonlySet<string> }) {
  const axis = new Vector3(...point.joint!.axis).normalize();
  const payloadKg = kilograms(stated(context.needs, 'payload'));
  const { spanRad, span, cycleS, cycle, moveS, accelerationRadS2 } = swingOf({ limits: mate?.limits ?? null, drive: mate?.drive }, context.needs);
  const across = cablesAcross(layout, points), cabled = across.length > 0;
  // The cable this joint's motor winds is its motor's own torque, so what is held leaves it out.
  const driving = across.find(cable => cable.drive?.pointId === point.id);
  const alongWith = (scenario: Scenario) => ({ driving: driving?.id, tension: (cable: LayoutCable, index: number) => tensionIn(tensions, cable.id, scenario, index) });
  const chain: Omit<Chain, 'hold'> = {
    origin: { id: jointId, at: new Vector3(...point.atMm) }, axis, masses: carried.masses, reach: carried.reach, grasp: carried.grasp, payloadKg, accelerationRadS2,
    reachM: isBaseJoint(layout, point.id) ? metres(stated(context.needs, 'reach')) : null,
    person: isArm(assembly) ? personArm(assembly.measuredReference) : null, liftKg: liftKgOf(assembly), fold,
    ...context.posedArm && { posedArm: context.posedArm },
  };
  const turned = fold && new Quaternion().setFromAxisAngle(fold.axis, fold.angleRad);
  const drawnAt = (shift: Shift): Layout => ({
    ...layout, points: layout.points.map(item => {
      const slid = new Vector3(...item.atMm).add(shift(item.id));
      // What a bend turns takes the cable's points with it.
      return { ...item, atMm: (turned && fold.points.has(item.id) ? slid.sub(fold.at).applyQuaternion(turned).add(fold.at) : slid).toArray() };
    }),
  });
  // A cable's pull changes along a slide on its own account, so places between the ends are tried too.
  const worst = atWorst(travels, shift => {
    const moved = cabled ? drawnAt(shift) : layout, origin = chain.origin.at.clone().add(shift(jointId));
    // What the cables would have to be tensioned to is read from the loads of the case that governs.
    const calls: { scenario: Scenario; loads: Held[]; wound: Wound | null }[] = [];
    const figures = figuresOf({ ...chain, hold: (loads, scenario) => {
      const found = holdingTorque(moved, origin, axis, points, loads, alongWith(scenario), context.asPosed);
      calls.push({ scenario, loads, wound: found.wound });
      return found.staticNm;
    } }, shift);
    return { ...figures, moved, origin, calls };
  }, figures => figures.totalNm, cabled ? 3 : 0);
  if (!worst) return { why: `${tooManySlides(point.name)} ${HOLD_SLIDES}`, unsettled: true };
  const { outward: _outward, moment: _moment, calls, moved, origin, ...figures } = worst.result;
  const governing = calls.find(call => call.scenario === (liftGoverns(figures) ? 'lift' : 'design'))!;
  const { cables, holds } = holdingTorque(moved, origin, axis, points, governing.loads, alongWith(governing.scenario), context.asPosed);
  const winding = driving ? windingOf(driving, calls, figures, governing.scenario) : null;

  const driven = mate?.drive?.rotationRadPerS ?? null;
  const stateSpeed = driven !== null && driven > 0;
  const need: TorqueNeed = {
    mateId: point.id, jointName: point.name, ...figures, slides: worst.at, cables,
    beyond: carried.masses.map(mass => mass.name), missing: carried.missing, payloadKg, motorsBeyond: carried.motors,
    spanRad, span, cycleS, cycle, accelerationRadS2,
    speedRpm: (stateSpeed ? driven : 2 * spanRad / moveS) * 60 / (2 * Math.PI), speed: stateSpeed ? 'stated' : 'move', vertical: Math.abs(axis.z) > 0.99,
    ...winding && { stage: winding.stage },
    ...supplyOf(assembly, context.library),
  };
  return { need, cableNm: liftGoverns(need) ? need.lift.cableNm : need.cableNm, cables, holds, winding: winding?.winding ?? null };
}

/** The force that holds a sliding joint where it is: gravity and the cables, along its axis. A wound cable pulls the most
 * it holds for any load. */
function sliding(layout: Layout, point: LayoutPoint, carried: Carried, points: ReadonlySet<string>, context: LoadContext, tensions: Tensions) {
  const axis = new Vector3(...point.joint!.axis).normalize();
  const emptyKg = carried.masses.reduce((sum, mass) => sum + mass.kg, 0), loadedKg = emptyKg + (carried.grasp?.onJoint === false ? 0 : kilograms(stated(context.needs, 'payload')) ?? 0);
  const pulled = { ...layout, cables: layout.cables.map(cable => cable.drive ? { ...cable, tensionN: Math.max(0, ...Object.values(tensions.get(cable.id) ?? {})) } : cable) };
  const along = cableForceAlong(pulled, axis, points);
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

/** The bend an arm's elbow is set to, as a joint nearer the ground than the elbow carries it: the forearm and all beyond turned about
 * the elbow. Nothing for the elbow itself, or a joint beyond it. */
function foldAt(stands: Standing, pointId: string, beyondPoints: ReadonlySet<string>, context: LoadContext): (Fold & { points: ReadonlySet<string> }) | undefined {
  if (!context.bendRad) return undefined;
  const layout = layoutOf(stands.assembly), elbowId = elbowOf(layout), elbow = elbowId ? pointOf(layout, elbowId) : undefined;
  if (!elbow?.joint || elbow.id === pointId || !beyondPoints.has(elbow.id)) return undefined;
  const past = beyondOf(layout, elbow.id);
  if (!past.ok) return undefined;
  const carried = carriedBy(stands, elbow.id, past.links, past.points, context, new Set());
  const ids = new Set([...carried.masses.map(mass => mass.id), ...carried.reach.map(item => item.id), ...carried.grasp ? [carried.grasp.id] : []]);
  return { pointId: elbow.id, at: new Vector3(...elbow.atMm), axis: new Vector3(...elbow.joint.axis).normalize(), angleRad: context.bendRad, ids, points: past.points };
}

/** One joint of a layout that stands as drawn, with what it has to give. `asked` is the motor
 * asking and the mate it would turn, where that is not what the motor mounted on the joint records. */
function loadOn(stands: Standing, point: LayoutPoint & { joint: NonNullable<LayoutPoint['joint']> }, context: LoadContext, travels: readonly Travel[], tensions: Tensions, asked?: { driver: AssemblyInstance; mateId: string }): JointLoad {
  const { assembly, drawing } = stands, layout = layoutOf(assembly);
  const mounted = motorAt(assembly, point.id, context.library);
  const motor = asked?.driver ?? mounted?.instance;
  const drive = motor && motorDriveOf(motor);
  const load: JointLoad = {
    pointId: point.id, name: point.name, kind: point.joint.kind, why: null, unsettled: false, need: null, forceN: null, cableNm: 0, cables: [], cableIds: [], holds: [],
    reachMm: 0, estimated: [], sized: [], missing: [], pending: [], winding: null, unreached: null, motor: mounted?.instance ?? null, item: mounted?.item ?? null, gearRatio: 1, verdict: null, state: null, candidates: [],
  };
  const beyond = beyondOf(layout, point.id);
  if (!beyond.ok) return { ...load, why: beyond.why };
  const byHand = stands.handJoints.filter(item => item.pointId === point.id);
  if (!beyond.links.size && !movedAt(assembly, point.id).length && !byHand.length) return { ...load, why: `Nothing hangs from ${point.name} yet, so nothing ${point.joint.kind === 'turns' ? 'turns about' : 'slides on'} it.` };
  const carried = carriedBy(stands, point.id, beyond.links, beyond.points, context, new Set(byHand.flatMap(item => item.turns)), motor?.id);
  load.cableIds = cablesAcross(layout, beyond.points).map(cable => cable.id);
  load.reachMm = stretchedReachMm(drawing, point.id, beyond.links);
  load.estimated = carried.estimated;
  load.sized = carried.sized;
  load.missing = carried.missing;
  load.pending = carried.pending;
  if (point.joint.kind === 'slides') return { ...load, ...sliding(layout, point, carried, beyond.points, context, tensions) };
  // The mate the motor turns says how far and how fast, when it is at this joint; else the one the layout made here.
  const mates = [...assembly.mates.filter(item => item.metadata[LAYOUT_JOINT] === point.id && item.kind === 'revolute'), ...byHand.map(item => item.mate)];
  const mateId = asked ? asked.mateId : drive?.mateId;
  const mate = mates.find(item => item.id === mateId) ?? mates[0], hinge = byHand.find(item => item.mate === mate);
  const about = hinge ? { ...point, atMm: hinge.atMm, joint: { ...point.joint, axis: hinge.axis } } : point;
  const jointId = hinge?.baseId ?? point.id, bearing = travelsAt(stands, jointId, carried, cablesAcross(layout, beyond.points), travels);
  Object.assign(load, turning(mate, assembly, layout, about, jointId, carried, beyond.points, context, bearing, tensions, foldAt(stands, point.id, beyond.points, context)));
  load.unreached = layout.cables.find(cable => cable.drive?.pointId === point.id && !load.cableIds.includes(cable.id))?.name ?? null;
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

const same = (a: Tensions, b: Tensions): boolean => a.size === b.size && [...a].every(([id, now]) => {
  const was = b.get(id);
  return was !== undefined && Object.keys(now).length === Object.keys(was).length && Object.entries(now).every(([key, value]) => Math.abs(value - (was[key] ?? NaN)) <= 1e-9 * Math.max(1, Math.abs(value)));
});

/** Every joint, worked out again with the tension each wound cable holds, until what it holds and what the joints ask of it agree.
 * A cable crossing the joint of another motor changes that joint's torque, and so on round, but the arms drawn settle in a few rounds. */
function settled(stands: Standing, context: LoadContext, travels: readonly Travel[]): { loads: JointLoad[]; tensions: Tensions } {
  const joints = layoutOf(stands.assembly).points.flatMap(point => point.joint ? [{ ...point, joint: point.joint }] : []);
  const wound = new Set(layoutOf(stands.assembly).cables.filter(cable => cable.drive).map(cable => cable.id));
  let tensions: Tensions = new Map();
  let loads = joints.map(point => loadOn(stands, point, context, travels, tensions));
  for (let round = 0; wound.size && round < 8; round++) {
    const next: Tensions = new Map(loads.flatMap((load): [string, Readonly<Record<string, number>>][] => load.winding ? [[load.winding.cableId, load.winding.holdN]] : []));
    if (same(next, tensions)) break;
    tensions = next;
    // Only a joint a wound cable crosses, or winds, can have changed.
    loads = joints.map((point, i) => loads[i]!.cableIds.some(id => wound.has(id)) ? loadOn(stands, point, context, travels, tensions) : loads[i]!);
  }
  return { loads, tensions };
}

/** The tension each wound cable holds, worked out only where a motor winds one. */
function tensionsOf(stands: Standing, context: LoadContext, travels: readonly Travel[]): Tensions {
  return layoutOf(stands.assembly).cables.some(cable => cable.drive) ? settled(stands, context, travels).tensions : new Map();
}

/** The bent pose, when asked for: the upper arm hanging and the forearm level, judged as that pose. */
function bentContext(current: AssemblyDocument, context: LoadContext): { assembly: AssemblyDocument; context: LoadContext } {
  if (!context.bendRad) return { assembly: current, context };
  const hung = poseHung(current);
  if (!hung) return { assembly: current, context: { ...context, bendRad: undefined } };
  const arm = isArm(current) ? personArm(current.measuredReference) : null;
  return {
    assembly: hung.assembly,
    context: {
      ...context, bendRad: undefined, asPosed: true,
      ...arm && { posedArm: foldedSegments(arm, hung.handAt, hung.elbowAt, hung.shoulderAt) },
    },
  };
}

/** Every joint of the layout with what it has to give. */
export function jointLoads(current: AssemblyDocument, context: LoadContext): JointLoad[] {
  const bent = bentContext(current, context);
  const stands = standing(bent.assembly);
  return settled(stands, bent.context, travelsOf(stands.assembly, bent.context.rebuilt)).loads;
}

/** What the motor `driver` is asked for at one joint of the layout to turn the mate `mateId` there, or null when the point is no joint. */
export function jointLoadFor(current: AssemblyDocument, pointId: string, driver: AssemblyInstance, mateId: string, context: LoadContext): JointLoad | null {
  const stands = standing(current), point = pointOf(layoutOf(stands.assembly), pointId);
  if (!point?.joint) return null;
  const travels = travelsOf(stands.assembly, context.rebuilt);
  return loadOn(stands, { ...point, joint: point.joint }, context, travels, tensionsOf(stands, context, travels), { driver, mateId });
}

/** The layout with each wound cable at the most its motor pulls, which is what its strength is judged at, and what it is drawn with.
 * A cable pulling the wrong way, or one nothing winds yet, pulls nothing. */
export function woundLayout(layout: Layout, loads: readonly JointLoad[]): Layout {
  if (!layout.cables.some(cable => cable.drive)) return layout;
  return { ...layout, cables: layout.cables.map(cable => cable.drive ? { ...cable, tensionN: loads.find(load => load.winding?.cableId === cable.id)?.winding?.peakN ?? 0 } : cable) };
}

/** What a link has to bear at its root: the bending moment of everything it carries, from the loads worked out for a joint. */
export type LinkMoment =
  | { ok: true; rootName: string; momentNm: number; cables: string[]; missing: string[] }
  | { ok: false; why: string };

/** The bending moment at the end of a link nearer the ground, about the horizontal axis square to it: the same static
 * estimate as for a joint there (the heaviest of the design's own case and a person lifting, with the tension cables
 * counted), as if it turned about that axis. Torsion, and the force along the link, are not counted. */
export function linkMoment(current: AssemblyDocument, linkId: string, context: LoadContext): LinkMoment {
  const stands = standing(current), { assembly, drawing } = stands, layout = layoutOf(assembly);
  const link = standInOf(layout, linkId);
  if (!link || !isLink(link)) return { ok: false, why: 'That link is no longer in the layout.' };
  const root = [link.shape.from, link.shape.to].find(id => {
    const beyond = beyondOf(layout, id);
    return beyond.ok && beyond.links.has(linkId);
  });
  if (root === undefined) {
    const reason = beyondOf(layout, link.shape.from);
    return { ok: false, why: !reason.ok ? reason.why : `${link.name} is held at both ends, so the load is shared between them and is not worked out.` };
  }
  const beyond = beyondOf(layout, root) as Extract<ReturnType<typeof beyondOf>, { ok: true }>, point = pointOf(layout, root)!;
  const along = positionOf(drawing, link.shape.from === root ? link.shape.to : link.shape.from).sub(positionOf(drawing, root)).normalize();
  const across = new Vector3().crossVectors(along, new Vector3(0, 0, 1));
  // Weight bends a link that is not upright; one that is, is loaded only in line with itself.
  if (across.length() < 0.05) return { ok: false, why: `${link.name} stands upright, so its weight loads it in line and bends it only by what hangs off its line, which is not worked out here.` };
  across.normalize();
  const carried = carriedBy(stands, root, beyond.links, beyond.points, context, new Set());
  const hinge: LayoutPoint = { ...point, joint: { kind: 'turns', axis: across.toArray() as Vec3 } };
  const travels = travelsOf(assembly, context.rebuilt), bearing = travelsAt(stands, root, carried, cablesAcross(layout, beyond.points), travels);
  const found = turning(undefined, assembly, layout, hinge, root, carried, beyond.points, context, bearing, tensionsOf(stands, context, travels));
  if (!('need' in found) || !found.need) return { ok: false, why: ('why' in found && found.why) || `${link.name} could not be worked out.` };
  return {
    ok: true, rootName: point.name, momentNm: found.need.totalNm, cables: found.cables, missing: carried.missing,
  };
}
