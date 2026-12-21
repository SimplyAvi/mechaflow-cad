/* The torque a motor has to deliver at the joint it drives, and whether a library motor, through
 * a gear ratio, can. A rough, static estimate: the worst pose of everything beyond the joint, the
 * payload at its reach, and an allowance to speed the move up inside the cycle time. It is not a
 * dynamic simulation. See docs/motor-torque.md. */
import { Quaternion, Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import type { Held, Scenario } from '../layout/cables';
import { editDocument } from '../precision/documentFile';
import { graspWorld } from '../precision/grasp';
import { resolvePart, type AssemblyDocument, type Mate } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import { jointFrame, mateDofs, mateTree, movedBy } from '../precision/mates';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { toStored, type Units } from '../units/units';
import { dutyOf, items, ratedSpeed, type LibraryItem, type Rating, type RatedSpeed } from './catalog';
import { MOTOR_DRIVE, type MotorDrive } from './driveRecord';
import { carriedSegments, DEFAULT_ADULT, isArm, liftKgOf, lighterKgOf, personArm, poundsText, type PersonArm, type SegmentName } from './lifting';
import { atWorst, bearingOn, positionText, tooManySlides, travelsOf, unshifted, type Shift, type SlidePosition } from './travel';
import { itemFor, type LibraryView } from './view';

/** A gearbox is taken to lose a tenth of the torque unless the user says otherwise. */
export const DEFAULT_GEAR_EFFICIENCY = 0.9;
/** The reductions tried when listing what passes. */
export const GEAR_RATIOS: readonly number[] = [1, 3, 5, 10, 15, 20, 30, 50, 100];
/** A move that was not stated is taken to turn the joint a quarter turn. */
const ASSUMED_SPAN_RAD = Math.PI / 2;
const ASSUMED_CYCLE_S = 5;

/** Say which joint a motor drives, through what, and what was worked out; null clears it. */
export function setMotorDrive(assembly: AssemblyDocument, instanceId: string, drive: MotorDrive | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (drive) instance.metadata[MOTOR_DRIVE] = drive;
    else delete instance.metadata[MOTOR_DRIVE];
  });
}

/** The joints a motor can turn: the mates that rotate. */
export const turningMates = (assembly: AssemblyDocument): Mate[] => assembly.mates.filter(mate => mateDofs(mate.kind).includes('rz'));

/** The cable stage between a motor and the joint it drives: the motor winds a cable on a drum, and the cable turns
 * a pulley at the joint. The torque the joint needs is worked out without that cable, since its pull is what the motor gives. */
export interface CableStage {
  cable: string;
  drumMm: number;
  /** Joint torque for each unit of torque at the drum, from the lever of the cable about the joint over the drum's radius, before friction. */
  ratio: number;
  /** The share of the tension that gets through the pulleys between the drum and the joint. */
  efficiency: number;
  /** The tension at the drum that holds the worst case, and with speeding it up, N. */
  holdN: number;
  peakN: number;
  /** The cable pulls the way gravity does at this joint, so it cannot hold it. */
  wrongWay: boolean;
}

export interface TorqueNeed {
  mateId: string;
  jointName: string;
  /** Torque of the weight beyond the joint with the lever held level, N·m. */
  weightNm: number;
  /** Torque of the payload at its reach, N·m. */
  payloadNm: number;
  /** Torque to speed the move up, N·m. */
  accelerationNm: number;
  /** The larger of the design's own case and a person lifting, before the safety factor, N·m. */
  totalNm: number;
  beyondKg: number;
  beyond: string[];
  /** Parts beyond the joint with no mass yet, left out of the weight. */
  missing: string[];
  payloadKg: number | null;
  /** The payload's distance from the joint axis, m, and where it came from: the grasp point, the stated reach, or the farthest corner modeled. */
  leverM: number;
  lever: 'grasp point' | 'stated reach' | 'modeled';
  /** The grasp point's own distance from the axis, m, when one is set and the payload hangs from this joint: what the stated reach was set against. */
  graspM: number | null;
  /** Whether the payload hangs from this joint. It does not when the grasp point is on a component that is not beyond it. */
  payloadOnJoint: boolean;
  /** The component that holds the grasp point, when one is set. */
  graspName: string | null;
  /** The motors and servos beyond the joint whose weight is counted on it. The one driving the joint never is. */
  motorsBeyond: string[];
  /** Moment of inertia of what is beyond the joint about its axis, kg·m². */
  inertiaKgM2: number;
  spanRad: number;
  span: 'drive' | 'limits' | 'assumed';
  cycleS: number;
  cycle: 'stated' | 'assumed';
  /** Angular acceleration allowed for, rad/s². */
  accelerationRadS2: number;
  /** The speed the joint has to reach, rpm, and whether the drive stated it or the move implies it. */
  speedRpm: number;
  speed: 'stated' | 'move';
  /** The axis as drawn is vertical, where the weight turns nothing; the worst pose is still taken. */
  vertical: boolean;
  /** What the layout's tension cables add to the holding torque, N·m: below zero they help. Already in the total. */
  cableNm: number;
  /** The names of the cables that pull across the joint. */
  cables: string[];
  /** The design's own load case: its parts, its payload, the cables and the move. */
  designNm: number;
  /** A person lifting with the arm, where the design is an arm and its payload hangs from this joint. The larger of the two cases is `totalNm`. */
  lift: LiftCase | null;
  /** The load a person lifting holds in the hand, kg: the one the design sets, or 25 lb. Worked at only where `lift` is. */
  liftKg: number;
  /** Whether the design is an arm, so that lifting is worked out where the payload hangs from the joint. */
  forPerson: boolean;
  /** Where the slides that bear on the figures stand: the worst place of their travel. */
  slides: SlidePosition[];
  /** The cable its motor winds, where it does. The motor's rating then goes through this stage as well as any gearbox. */
  stage?: CableStage;
  /** The nominal voltage of the design's battery pack, V, where it has one: the supply a speed rated at two is judged at. */
  supplyV?: number;
}

/** A person holding a load in the hand, at the joint: see `lifting.ts`. */
export interface LiftCase {
  loadKg: number;
  /** The load's distance from the joint axis, m, and its torque. */
  leverM: number;
  loadNm: number;
  /** The segments of the person's arm farther out than the joint, and their torque together. */
  segments: { name: SegmentName; kg: number; leverM: number }[];
  armNm: number;
  /** The design's own parts, the pull of its cables and the allowance to speed this load up. */
  weightNm: number;
  cableNm: number;
  accelerationNm: number;
  totalNm: number;
  /** The same with the lighter load shown beside it, a fifth less than the load. */
  lighterKg: number;
  lighterNm: number;
  basis: PersonArm['basis'];
  bodyKg: number;
}

/** Whether a person lifting asks more of the joint than the design's own payload does. */
export const liftGoverns = <T extends Pick<TorqueNeed, 'lift' | 'designNm'>>(need: T): need is T & { lift: LiftCase } => need.lift !== null && need.lift.totalNm > need.designNm;

export type Need = { ok: true; need: TorqueNeed } | { ok: false; why: string; /** Too many slides to try. */ unsettled?: true };

export const stated = (needs: ReadonlyMap<string, StatedNeed>, id: string): StatedNeed | undefined => {
  const need = needs.get(id);
  return need && typeof need.value === 'number' && need.value > 0 ? need : undefined;
};
export const kilograms = (need: StatedNeed | undefined): number | null => {
  if (!need) return null;
  try { return toStored('mass', Number(need.value), need.unit ?? 'kg'); } catch { return null; }
};
export const metres = (need: StatedNeed | undefined): number | null => {
  if (!need) return null;
  try { return toStored('length', Number(need.value), need.unit ?? 'm') / 1000; } catch { return null; }
};
export const seconds = (need: StatedNeed | undefined): number | null => {
  if (!need) return null;
  const factor: Record<string, number> = { s: 1, sec: 1, ms: 0.001, min: 60 };
  const scale = factor[need.unit ?? 's'];
  return scale === undefined ? null : scale * Number(need.value);
};

/** How a joint is allowed to swing: the span of its move, the cycle it is made in and the angular acceleration that implies.
 * One move takes half of the cycle, speeding up for half of it and slowing down for the rest, so `α = 16 × span / cycle²`.
 * The span is the drive's angle range, else the joint's limits, else a quarter turn; the cycle is the stated one, else 5 s. */
export function swingOf(mate: Pick<Mate, 'drive' | 'limits'>, needs: ReadonlyMap<string, StatedNeed>) {
  const range = mate.drive?.rotationRad ?? null, limits = mate.limits?.rotationRad ?? null;
  const [spanRad, span] = range ? [Math.abs(range[1] - range[0]), 'drive' as const]
    : limits ? [Math.abs(limits[1] - limits[0]), 'limits' as const] : [ASSUMED_SPAN_RAD, 'assumed' as const];
  const stateCycle = seconds(stated(needs, 'cycle-time'));
  const cycleS = stateCycle ?? ASSUMED_CYCLE_S;
  const moveS = cycleS / 2;
  return {
    spanRad, span, cycleS, moveS, cycle: stateCycle === null ? 'assumed' as const : 'stated' as const,
    accelerationRadS2: spanRad > 0 ? 4 * spanRad / (moveS * moveS) : 0,
  };
}

/** Where the design holds its payload, and whether that is on what the joint carries. */
export interface Grasp { at: Vector3; name: string; onJoint: boolean }

/** The payload about a joint. It hangs from the grasp point when the design has one, otherwise from the farthest point of what
 * is beyond the joint, `farthest` from its axis in mm. At the base of the chain, where the reach is measured from, the stated
 * reach is used where it is longer than either: a design modeled shorter than its brief is held to the brief, as the grip check
 * holds it. */
export function payloadAbout(payloadKg: number | null, grasp: Grasp | null, across: (at: Vector3) => Vector3, farthest: Vector3, reachM: number | null) {
  const payloadOnJoint = grasp?.onJoint ?? true;
  const arm = grasp?.onJoint ? across(grasp.at) : farthest, armM = payloadOnJoint ? arm.length() / 1000 : 0;
  const [leverM, lever] = payloadOnJoint && reachM !== null && reachM > armM ? [reachM, 'stated reach' as const]
    : [armM, grasp ? 'grasp point' as const : 'modeled' as const];
  return {
    payloadNm: (payloadKg ?? 0) * STANDARD_GRAVITY * leverM, leverM, lever,
    graspM: grasp?.onJoint ? armM : null, payloadOnJoint, graspName: grasp?.name ?? null,
    outward: (arm.lengthSq() > 1e-12 ? arm : farthest).clone().normalize(),
  };
}

/** What a cabled joint is held with: a cable set for the payload can be the worse load without it, so both.
 * `moment` is in kg·m; `emptyNm` is what it weighs with nothing in the hand, where that is more than its length. */
function heldLoads(moment: Vector3, payloadNm: number, outward: Vector3, emptyNm = moment.length() * STANDARD_GRAVITY): Held[] {
  const empty = moment.clone().multiplyScalar(STANDARD_GRAVITY);
  return [
    { nm: emptyNm, moment: empty, outward },
    { nm: emptyNm + payloadNm, moment: empty.clone().addScaledVector(outward, payloadNm), outward },
  ];
}

/** The chain bent at one of its joints: all that is beyond `pointId` turned `angleRad` about its axis, where it stands. */
export interface Fold {
  pointId: string;
  /** Where the joint is, and its unit axis. */
  at: Vector3;
  axis: Vector3;
  angleRad: number;
  /** What is turned: the carried masses, reach points and grasp by id. */
  ids: ReadonlySet<string>;
}

/** What turns about a joint, as it stands: what `figuresOf` works the torque out from. Positions are world, mm. */
export interface Chain {
  /** Where the joint is, and what its place goes with. */
  origin: { id: string; at: Vector3 };
  axis: Vector3;
  masses: { id: string; kg: number; at: Vector3 }[];
  /** The farthest points of what is carried, for the lever of a payload with no grasp point. */
  reach: { id: string; at: Vector3 }[];
  grasp: (Grasp & { id: string }) | null;
  payloadKg: number | null;
  /** The stated reach, at the base of the chain only, m. */
  reachM: number | null;
  accelerationRadS2: number;
  /** The arm of the person who lifts with it, or null. */
  person: PersonArm | null;
  /** The load that person holds in the hand, kg. */
  liftKg: number;
  /** A bend in the chain: what is beyond one of its joints turned about it, as in an arm with its elbow bent. */
  fold?: Fold;
  /** The wearer's segments already placed in a pose, instead of laid back from the hand in a straight line. */
  posedArm?: { name: SegmentName; kg: number; at: Vector3 }[];
  /** The torque that holds these loads: gravity, with the layout's cables where it has them. */
  hold: (held: Held[], scenario: Scenario) => number;
}

/** The torques of a chain with its slides moved by `shift`. The lever is held level, the worst pose of the
 * joint turning: every mass pulling the same way. */
export function figuresOf(chain: Chain, shift: Shift = unshifted) {
  const { axis, payloadKg, person, accelerationRadS2, liftKg, fold } = chain, origin = chain.origin.at.clone().add(shift(chain.origin.id));
  // Where something stands: slid, and then turned with whatever the bend carries along.
  const bend = fold && new Quaternion().setFromAxisAngle(fold.axis, fold.angleRad), pivot = fold && fold.at.clone().add(shift(fold.pointId));
  const placed = (id: string, at: Vector3) => {
    const slid = at.clone().add(shift(id));
    return bend && pivot && fold!.ids.has(id) ? slid.sub(pivot).applyQuaternion(bend).add(pivot) : slid;
  };
  const across = (point: Vector3) => {
    const arm = point.clone().sub(origin);
    return arm.addScaledVector(axis, -arm.dot(axis));
  };
  const moment = new Vector3();
  let beyondKg = 0, inertia = 0;
  for (const mass of chain.masses) {
    const arm = across(placed(mass.id, mass.at)).multiplyScalar(0.001);
    beyondKg += mass.kg;
    moment.addScaledVector(arm, mass.kg);
    inertia += mass.kg * arm.lengthSq();
  }
  const farthest = chain.reach.reduce((best, point) => {
    const arm = across(placed(point.id, point.at));
    return arm.length() > best.length() ? arm : best;
  }, new Vector3());
  const grasp = chain.grasp && { ...chain.grasp, at: placed(chain.grasp.id, chain.grasp.at) };
  const about = (kg: number | null) => payloadAbout(kg, grasp, across, farthest, chain.reachM);
  const { outward, ...payload } = about(payloadKg);
  const weightNm = moment.length() * STANDARD_GRAVITY;
  const accelerationNm = (inertia + (payloadKg ? payloadKg * payload.leverM ** 2 : 0)) * accelerationRadS2;
  const staticNm = chain.hold(heldLoads(moment, payload.payloadNm, outward), 'design');
  const designNm = staticNm + accelerationNm;

  let lift: LiftCase | null = null;
  // A person lifts where the payload hangs, so a joint the payload does not hang from lifts nothing.
  if (person && payload.payloadOnJoint) {
    const lifted = (kg: number, scenario: Scenario) => {
      const aboutLoad = about(kg);
      // Gravity's lever is the horizontal offset, not the distance along a slanted arm. A hanging upper arm sits on the shoulder's line.
      const gravityLever = (arm: Vector3) => axis.dot(new Vector3().crossVectors(arm, new Vector3(0, 0, -1)));
      const level = chain.posedArm ? Math.abs(gravityLever(aboutLoad.outward)) : 1;
      const leverM = aboutLoad.leverM * level, loadNm = aboutLoad.payloadNm * level;
      const weightHere = chain.posedArm ? Math.abs(gravityLever(moment)) * STANDARD_GRAVITY : weightNm;
      const straight = carriedSegments(person, leverM);
      const posed = chain.posedArm?.flatMap(segment => {
        const arm = across(placed(segment.name, segment.at)).multiplyScalar(0.001);
        const lever = gravityLever(arm);
        return lever > 1e-6 ? [{ ...segment, leverM: lever, arm }] : [];
      });
      const segments = posed ?? straight;
      const armMoment = segments.reduce((sum, segment) => sum + segment.kg * segment.leverM, 0);
      const armNm = armMoment * STANDARD_GRAVITY;
      const withArm = posed
        ? moment.clone().add(posed.reduce((sum, segment) => sum.addScaledVector(segment.arm, segment.kg), new Vector3()))
        : moment.clone().addScaledVector(outward, armMoment);
      const held = chain.hold(heldLoads(withArm, aboutLoad.payloadNm, outward, weightHere + armNm), scenario);
      const segmentInertia = posed
        ? posed.reduce((sum, segment) => sum + segment.kg * segment.arm.lengthSq(), 0)
        : straight.reduce((sum, segment) => sum + segment.kg * segment.leverM ** 2, 0);
      const speeding = (inertia + segmentInertia + kg * aboutLoad.leverM ** 2) * accelerationRadS2;
      return {
        loadKg: kg, leverM, loadNm, segments: segments.map(({ name, kg: segmentKg, leverM: segmentLever }) => ({ name, kg: segmentKg, leverM: segmentLever })),
        armNm, weightNm: weightHere, cableNm: held - (weightHere + armNm + loadNm), accelerationNm: speeding, totalNm: held + speeding,
      };
    };
    const lighterKg = lighterKgOf(liftKg);
    lift = { ...lifted(liftKg, 'lift'), lighterKg, lighterNm: lifted(lighterKg, 'lighter').totalNm, basis: person.basis, bodyKg: person.bodyKg };
  }
  return {
    ...payload, outward, moment, beyondKg, inertiaKgM2: inertia + (payloadKg ? payloadKg * payload.leverM ** 2 : 0), weightNm, accelerationNm,
    cableNm: staticNm - (weightNm + payload.payloadNm), designNm, lift, liftKg, forPerson: person !== null, totalNm: Math.max(designNm, lift?.totalNm ?? 0),
  };
}

/** The torque a joint made by mating parts has to give, worked out from those parts as they are now. `driver` is the
 * motor that turns the joint: it is the joint's own actuator, so its weight is not added to what the joint carries even
 * if it is mated beyond it. Any other motor beyond the joint is a part of the chain like the rest, and is counted.
 * A joint of a layout is worked out from the drawing instead (src/library/motorCheck.ts). */
export function torqueNeed(assembly: AssemblyDocument, mateId: string, needs: ReadonlyMap<string, StatedNeed>, rebuilt: Rebuilt, library?: LibraryView, driver?: string): Need {
  const mate = assembly.mates.find(item => item.id === mateId);
  if (!mate) return { ok: false, why: 'The joint it drives is no longer in the assembly.' };
  if (!mateDofs(mate.kind).includes('rz')) {
    return { ok: false, why: `${mate.name} does not turn, so a motor on it pushes rather than turns. Only turning joints are worked out here.` };
  }
  const tree = mateTree(assembly);
  const joint = tree.joints.find(item => item.mate.id === mateId);
  if (!joint) return { ok: false, why: `${mate.name} is in a closed loop of mates, or joins nothing that is grounded, so what hangs beyond it is not worked out.` };

  const beyondIds = movedBy(tree, joint);
  const { origin, axis: axisArray } = jointFrame(assembly, joint);
  const axis = new Vector3(...axisArray).normalize();

  const masses: Chain['masses'] = [], reach: Chain['reach'] = [];
  const beyond: string[] = [], missing: string[] = [], motorsBeyond: string[] = [];
  for (const id of beyondIds) {
    if (id === driver) continue;
    const instance = assembly.instances.find(item => item.id === id)!;
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) return { ok: false, why: `${instance.name} is still being built, so its weight is not known yet.` };
    const kg = part.body ? partMassKg(part, rebuilt, library) : null;
    const { min, max } = componentBounds(assembly, id, rebuilt);
    for (let corner = 0; corner < 8; corner++) reach.push({ id, at: new Vector3(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z) });
    if (kg === null) { missing.push(instance.name); continue; }
    beyond.push(instance.name);
    if (itemFor(part, library)?.category === 'motor') motorsBeyond.push(instance.name);
    masses.push({ id, kg, at: partCenter(part, instance, rebuilt) });
  }

  const payloadKg = kilograms(stated(needs, 'payload'));
  const graspAt = graspWorld(assembly);
  const holder = graspAt ? assembly.instances.find(item => item.id === assembly.graspPoint!.instanceId)! : null;
  const atBase = !tree.joints.some(item => item.childId === joint.parentId);
  const { spanRad, span, cycleS, cycle, moveS, accelerationRadS2 } = swingOf(mate, needs);
  const chain: Chain = {
    origin: { id: joint.parentId, at: new Vector3(...origin) }, axis, masses, reach,
    grasp: holder && { id: holder.id, at: new Vector3(...graspAt!), name: holder.name, onJoint: beyondIds.includes(holder.id) },
    payloadKg, reachM: atBase ? metres(stated(needs, 'reach')) : null, accelerationRadS2,
    person: isArm(assembly) ? personArm(assembly.measuredReference) : null, liftKg: liftKgOf(assembly),
    hold: held => Math.max(...held.map(load => load.nm)),
  };
  const travels = bearingOn(travelsOf(assembly, rebuilt), [joint.parentId, ...beyondIds]);
  const worst = atWorst(travels, shift => figuresOf(chain, shift), figures => figures.totalNm);
  if (!worst) return { ok: false, why: tooManySlides(mate.name), unsettled: true };
  const { outward: _outward, moment: _moment, ...figures } = worst.result;
  const driven = mate.drive?.rotationRadPerS ?? null;
  const peakRadPerS = driven !== null && driven > 0 ? driven : 2 * spanRad / moveS;

  return {
    ok: true,
    need: {
      mateId, jointName: mate.name, ...figures, slides: worst.at, cables: [],
      beyond, missing, payloadKg, motorsBeyond, spanRad, span, cycleS, cycle, accelerationRadS2,
      speedRpm: peakRadPerS * 60 / (2 * Math.PI), speed: driven !== null && driven > 0 ? 'stated' : 'move',
      vertical: Math.abs(axis.z) > 0.99, ...supplyOf(assembly, library),
    },
  };
}

/** The nominal voltage of the design's battery pack, the lowest where it holds more than one, so that no speed is judged above what a pack gives. */
export function supplyOf(assembly: AssemblyDocument, library?: LibraryView): Pick<TorqueNeed, 'supplyV'> {
  const volts = assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    return item?.category === 'battery' && item.battery ? [item.battery.nominalV] : [];
  });
  return volts.length ? { supplyV: Math.min(...volts) } : {};
}

/** What a motor gives at the joint, through a gear ratio. */
export interface Capacity {
  rating: Rating;
  ratedNm: number;
  ratio: number;
  /** The gearbox efficiency in use: direct drive loses nothing. */
  efficiency: number;
  /** The cable stage after the gearbox, where the motor winds a cable. */
  stage: Pick<CableStage, 'ratio' | 'efficiency'> | null;
  outputNm: number;
  /** Output speed in rpm the check judges, where the library rates a speed under load: see `ratedSpeed`. */
  speedRpm: number | null;
  /** The motor's own speed figures, before the ratio, and the pack it was taken at. */
  speed: RatedSpeed | null;
  /** The motor's peak torque through the same gearing, N·m, which it can give for a short time only. */
  peakNm: number | null;
}

/** The torque a motor can give for good: the first rating that is neither a peak nor a stall figure, else the first torque rating. */
export const continuousTorque = (item: LibraryItem): Rating | undefined =>
  item.ratings.find(entry => entry.quantity === 'torqueNm' && dutyOf(entry) === 'continuous') ?? item.ratings.find(entry => entry.quantity === 'torqueNm');

export function capacityOf(item: LibraryItem, ratio: number, efficiency: number, stage: Capacity['stage'] = null, supplyV?: number): Capacity | null {
  const rating = continuousTorque(item);
  if (!rating) return null;
  const used = ratio > 1 ? efficiency : 1, through = stage ? stage.ratio * stage.efficiency : 1;
  const speed = ratedSpeed(item, supplyV);
  const peak = item.ratings.find(entry => entry.quantity === 'torqueNm' && dutyOf(entry) === 'peak');
  const reduction = ratio * (stage?.ratio ?? 1);
  return {
    rating, ratedNm: rating.limit, ratio, efficiency: used, stage, outputNm: rating.limit * ratio * used * through,
    speedRpm: speed && speed.rpm / reduction, speed,
    peakNm: peak ? peak.limit * ratio * used * through : null,
  };
}

/** The reduction at which a motor's rated torque just reaches `requiredNm`: 1 when it does without. */
export const ratioNeeded = (ratedNm: number, requiredNm: number, efficiency: number): number =>
  requiredNm <= ratedNm ? 1 : requiredNm / (ratedNm * efficiency);

export interface Verdict {
  /** Required torque with the safety factor, N·m. */
  requiredNm: number;
  safetyFactor: number;
  capacity: Capacity;
  /** Whether the torque holds. */
  torque: boolean;
  /** Its cable pulls the wrong way at the joint, so no torque can hold it. */
  wrongWay: boolean;
  /** Whether the joint reaches its speed; null where the motor's speed is not rated. */
  speed: boolean | null;
  passes: boolean;
  /** Torque to spare as a share of the requirement; negative when short. */
  margin: number;
  /** Reduction at which this motor's torque would be enough. */
  ratioNeeded: number;
}

export function judge(need: TorqueNeed, item: LibraryItem, drive: Pick<MotorDrive, 'gearRatio' | 'efficiency'>, safetyFactor: number): Verdict | null {
  const capacity = capacityOf(item, drive.gearRatio, drive.efficiency, need.stage ?? null, need.supplyV);
  if (!capacity) return null;
  const requiredNm = need.totalNm * safetyFactor, wrongWay = need.stage?.wrongWay ?? false;
  // Rounding noise must not turn a torque of exactly the rating into a failure.
  const torque = !wrongWay && capacity.outputNm >= requiredNm * (1 - 1e-9);
  const speed = capacity.speedRpm === null ? null : capacity.speedRpm >= need.speedRpm * (1 - 1e-9);
  return {
    requiredNm, safetyFactor, capacity, torque, wrongWay, speed, passes: torque && speed !== false,
    margin: requiredNm > 0 ? capacity.outputNm / requiredNm - 1 : Infinity,
    // Through the cable stage the gearbox only has to make up what the stage does not.
    ratioNeeded: ratioNeeded(capacity.ratedNm * (need.stage ? need.stage.ratio * need.stage.efficiency : 1), requiredNm, drive.efficiency),
  };
}

export interface Candidate {
  item: LibraryItem; ratio: number; outputNm: number; speedRpm: number | null;
  /** The whole reduction from motor to joint: the gear ratio times any cable stage. */
  reduction: number;
  /** The motor's own speed figures, before the ratio, and the pack `speedRpm` was taken at. */
  speed: RatedSpeed | null;
  /** What it weighs, g, and what that leaves out. A joint module's mass carries its gearbox and driver; a bare motor's does not carry the reduction a ratio above 1 needs. */
  massG: number | null;
  mass: 'with-gearbox' | 'motor-only' | 'without-reduction' | 'unknown';
}

/** How a candidate's weight stands: complete for a joint module (its gearbox is inside it) and for a motor driven direct, short of the reduction for a bare motor geared down. */
export function candidateMass(item: LibraryItem, ratio: number): Pick<Candidate, 'massG' | 'mass'> {
  if (!item.mass) return { massG: null, mass: 'unknown' };
  return { massG: item.mass.g, mass: item.internalRatio ? 'with-gearbox' : ratio > 1 ? 'without-reduction' : 'motor-only' };
}

/** A candidate's mass in words, with what it leaves out. */
export function candidateMassText(found: Candidate, units: Units): string {
  if (found.massG === null) return 'no mass published';
  const grams = units.system === 'metric' ? `${sig(found.massG)} g` : units.text('mass', found.massG / 1000);
  const ratio = found.item.internalRatio;
  return found.mass === 'with-gearbox' ? `${grams} with its ${ratio}:1 gearbox and driver`
    : found.mass === 'without-reduction' ? `${grams}, without the ${ratioText(found.ratio)} reduction` : grams;
}
/** A candidate's speed in words: the one judged, with the supply it is taken at and the maker's higher figure where it rates two. */
export function candidateSpeedText(found: Pick<Candidate, 'speedRpm' | 'speed' | 'reduction'>): string {
  if (found.speedRpm === null) return 'speed not published';
  const rpm = `${sig(found.speedRpm)} rpm`, high = found.speed?.high, low = found.speed?.low, atV = found.speed?.supplyV ?? null;
  if (!high) return rpm;
  const at = atV === null ? low?.volts : Math.min(atV, high.volts);
  if (at === undefined) return rpm;
  return at < high.volts ? `${rpm} at ${sig(at)} V (${sig(high.rpm / found.reduction)} rpm at ${sig(high.volts)} V)` : `${rpm} at ${sig(at)} V`;
}
/** Each library motor with the smallest reduction that carries the joint, fastest first. */
export function candidates(need: TorqueNeed, efficiency: number, safetyFactor: number, from: readonly LibraryItem[] = items): Candidate[] {
  const found: Candidate[] = [];
  for (const item of from.filter(entry => entry.category === 'motor')) {
    for (const ratio of GEAR_RATIOS) {
      const verdict = judge(need, item, { gearRatio: ratio, efficiency }, safetyFactor);
      if (!verdict) break;
      if (!verdict.passes) continue;
      found.push({ item, ratio, reduction: ratio * (need.stage?.ratio ?? 1), outputNm: verdict.capacity.outputNm, speedRpm: verdict.capacity.speedRpm, speed: verdict.capacity.speed, ...candidateMass(item, ratio) });
      break;
    }
  }
  // Rated speeds first, fastest first; the motors with no rated speed after them.
  return found.sort((a, b) => (b.speedRpm ?? -1) - (a.speedRpm ?? -1) || a.ratio - b.ratio);
}

const round = (value: number) => Number(value.toPrecision(5));
/** Whether cables change what the joint needs: a slack one, or one through the axis, does not. */
const pulls = (need: TorqueNeed): boolean => Math.abs(need.cableNm) > 1e-6;

/** Everything the figures rest on, so a later change to any of it shows. The safety factor is not in it: it only moves the verdict. */
export function fingerprintOf(need: TorqueNeed, drive: Pick<MotorDrive, 'mateId' | 'gearRatio' | 'efficiency'>, item: LibraryItem): string {
  return JSON.stringify([
    item.itemId, item.version, drive.mateId, drive.gearRatio, drive.efficiency,
    round(need.weightNm), round(need.payloadNm), round(need.accelerationNm), round(need.speedRpm), need.missing.length,
    // Only where a cable changes the torque, so a figure recorded without one still matches.
    ...pulls(need) ? [round(need.cableNm)] : [],
    // Likewise only where a person lifts with it.
    ...need.lift ? [round(need.lift.totalNm)] : [],
    // And only where its motor winds a cable.
    ...need.stage ? [round(need.stage.ratio), round(need.stage.efficiency), need.stage.wrongWay] : [],
    // And only where the design has a battery pack, which sets the speed of a motor rated at two supplies.
    ...need.supplyV !== undefined ? [round(need.supplyV)] : [],
  ]);
}

/** How a driven joint's motor, or a gripper's, reads as a check. */
export type MotorState = 'pass' | 'fail' | 'not-checked' | 'out-of-date';

export const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
const percent = (value: number) => value > 0 && value < 0.005 ? 'under 1%' : `${Math.round(value * 100).toLocaleString('en-US')}%`;
const sig = (value: number, digits = 3) => Number(value.toPrecision(digits)).toLocaleString('en-US');
export const ratioText = (ratio: number) => `${sig(ratio, 3)}:1`;
export const speedText = (rpm: number) => `${sig(rpm, 3)} rpm`;

/** A torque in the project's base unit, with one too small to read as a decimal said so rather than in powers of ten. */
export const torqueText = (units: Units, value: number): string =>
  value > 0 && value < 0.001 ? `under ${units.fixed('torque', 0.001, { digits: 1 })}` : units.fixed('torque', value, { digits: 3 });

const segmentNames: Record<SegmentName, string> = { 'upper arm': 'upper arm', forearm: 'forearm', hand: 'hand' };

/** Whether the figures count a person lifting, said wherever the motor of an arm is judged, so a Pass without it is not
 * read as covering it. Null for a hand or a car. */
export function liftStatusText(need: TorqueNeed): string | null {
  if (!need.forPerson) return null;
  const load = poundsText(need.liftKg);
  if (need.lift) return `The ${load} lifting case is included: a person holding ${load} in the hand, and their own arm.`;
  return `The ${load} lifting case is not included at this joint, so a Pass here does not cover lifting. The grasp point is on ${need.graspName}, which is not beyond it.`;
}

/** How the lifting figure is reached, a line for each thing that adds to it. */
export function liftLines(lift: LiftCase, need: TorqueNeed, units: Units): string[] {
  const torque = (value: number) => torqueText(units, value);
  const length = (metres: number) => units.text('length', Math.round(metres * 1000));
  const mass = (kg: number) => units.text('mass', Math.round(kg * 100) / 100);
  return [
    // In US customary units the mass is the pounds already said.
    `Load in the hand: ${poundsText(lift.loadKg)}${units.system === 'metric' ? ` (${mass(lift.loadKg)})` : ''} at ${length(lift.leverM)} from ${need.jointName} = ${torque(lift.loadNm)}.`,
    lift.segments.length
      ? `The person's arm: ${lift.segments.map(segment => `${segmentNames[segment.name]} ${mass(segment.kg)} at ${length(segment.leverM)}`).join(', ')} = ${torque(lift.armNm)}.`
      : "The person's arm: none of it is farther out than this joint.",
    `The design's own parts: ${torque(lift.weightNm)}.`,
    ...Math.abs(lift.cableNm) > 1e-6 ? [lift.cableNm < 0 ? `Held by ${listed(need.cables)}: less ${torque(-lift.cableNm)}.` : `Pull of ${listed(need.cables)}: ${torque(lift.cableNm)} more.`] : [],
    `Speeding it up: ${torque(lift.accelerationNm)}.`,
    `Lifting ${poundsText(lift.loadKg)} takes ${torque(lift.totalNm)} at ${need.jointName}; ${poundsText(lift.lighterKg)} would take ${torque(lift.lighterNm)}.`,
  ];
}

/** Who was assumed to be lifting. */
export function personText(lift: LiftCase, units: Units): string {
  const stature = units.prose(`${DEFAULT_ADULT.statureM} m`);
  const who = lift.basis === 'measured'
    ? `The forearm is weighed from the measured arm, which makes the body about ${units.text('mass', Math.round(lift.bodyKg))}; arm lengths are those of a ${stature} adult.`
    : `No measured arm, so a ${units.text('mass', DEFAULT_ADULT.massKg)}, ${stature} adult is assumed.`;
  return `${who} Segment figures from Winter, table 4.1.`;
}

/** What the joint needs, in a sentence: the three parts and what they add to. */
export function needText(need: TorqueNeed, units: Units): string {
  const torque = (value: number) => torqueText(units, value);
  const counted = need.motorsBeyond.length ? `, counting the weight of ${listed(need.motorsBeyond)}` : '';
  const hangs = need.lever === 'grasp point' ? `, read from the grasp point${need.graspName ? ` on ${need.graspName}` : ''}` : need.lever === 'stated reach'
    ? need.graspM !== null ? `, the stated reach, longer than the ${units.text('length', need.graspM * 1000)} to the grasp point${need.graspName ? ` on ${need.graspName}` : ''}` : ', the stated reach' : '';
  const payload = !need.payloadKg ? []
    : !need.payloadOnJoint ? [`none for the ${units.text('mass', need.payloadKg)} payload, which hangs from the grasp point on ${need.graspName}, not beyond this joint`]
      : [`${torque(need.payloadNm)} for the ${units.text('mass', need.payloadKg)} payload at ${units.text('length', need.leverM * 1000)}${hangs}`];
  const parts = [
    `${torque(need.weightNm)} for the ${units.text('mass', need.beyondKg)} beyond it${need.beyond.length ? counted : ' (nothing weighed)'}`,
    ...payload,
    ...!pulls(need) ? [] : [need.cableNm < 0
      ? `less ${torque(-need.cableNm)} held by ${listed(need.cables)}`
      : `${torque(need.cableNm)} more for the pull of ${listed(need.cables)}`],
    `${torque(need.accelerationNm)} to speed it up (${sig(need.spanRad * 180 / Math.PI)}° ${need.span === 'assumed' ? 'assumed' : 'of travel'} in half of the ${sig(need.cycleS)} s cycle${need.cycle === 'assumed' ? ', assumed' : ''})`,
  ];
  const where = need.slides.length ? `, with ${positionText(need.slides, units)}` : '';
  const design = `${need.jointName} needs ${torque(need.lift ? need.designNm : need.totalNm)} at its worst pose${where}: ${parts.join(', ')}.`;
  return `${need.lift ? `With the design's own payload, ${design}` : design}${need.stage ? ` ${stageText(need.stage, units, need.jointName)}` : ''}`;
}

/** The cable between the motor and the joint, in a sentence. */
export function stageText(stage: CableStage, units: Units, jointName: string): string {
  const force = (value: number) => units.text('force', Math.round(value * 10) / 10);
  if (stage.wrongWay) return `${stage.cable} is wound by this motor, but it pulls the way gravity does at ${jointName}, so it cannot hold it.`;
  return `${stage.cable} is wound by this motor on a ${units.text('length', stage.drumMm)} drum, and the joint's own pull is not counted: it is what the motor gives. The cable is ${force(stage.holdN)} at the drum holding it, ${force(stage.peakN)} at most speeding it up, ${ratioText(stage.ratio)} from drum to joint with ${percent(stage.efficiency)} of the tension passed on by its pulleys.`;
}

/** What the motor gives, and how it falls short or has room, in a sentence. */
export function verdictText(verdict: Verdict, need: TorqueNeed, units: Units): string {
  const torque = (value: number) => torqueText(units, value);
  const { capacity } = verdict;
  const geared = capacity.ratio > 1 ? `through ${ratioText(capacity.ratio)} at ${percent(capacity.efficiency)} efficiency` : 'driven direct';
  const gear = `, ${geared}${capacity.stage ? ` and the cable stage ${ratioText(capacity.stage.ratio)} at ${percent(capacity.stage.efficiency)}` : ''}`;
  const spare = verdict.margin >= 0 ? `${percent(verdict.margin)} to spare` : `short by ${percent(-verdict.margin)}`;
  const high = capacity.speed?.high, low = capacity.speed?.low, atV = capacity.speed?.supplyV ?? null;
  const per = (rpm: number) => speedText(rpm / capacity.ratio / (capacity.stage?.ratio ?? 1)), scaled = !!high && atV !== null && atV < high.volts;
  const turns = !high ? 'It turns at up to'
    : atV !== null ? `On the design's ${sig(atV)} V pack it turns at ${scaled ? 'about' : 'up to'}`
      : low ? `On the lower supply the maker rates, ${sig(low.volts)} V, it turns at` : 'It turns at up to';
  const speed = capacity.speedRpm === null ? 'No speed under load is published for it, so the speed is not checked.'
    : `${turns} ${speedText(capacity.speedRpm)}, ${capacity.speedRpm >= need.speedRpm ? 'enough for' : 'short of'} the ${speedText(need.speedRpm)} the move needs.`;
  // The maker's higher figure is only said, so a pass is never read off a supply the design does not have.
  const lower = !high ? ''
    : scaled ? low ? ` That is a straight line between the maker's ${per(low.rpm)} at ${sig(low.volts)} V and ${per(high.rpm)} at ${sig(high.volts)} V, an estimate.`
      : ` That is the maker's ${per(high.rpm)} at ${sig(high.volts)} V scaled down to the pack in proportion, an estimate.`
      : low && atV === null ? ` It rates ${per(high.rpm)} at ${sig(high.volts)} V; with no battery pack in the design, the lower is judged.` : '';
  const peak = capacity.peakNm === null ? '' : ` Its peak, for a short time only, is ${torque(capacity.peakNm)}.`;
  return `${torque(need.totalNm)} × safety factor ${sig(verdict.safetyFactor)} = ${torque(verdict.requiredNm)}, against the motor's ${capacity.rating.label.toLowerCase()} of ${torque(capacity.ratedNm)}${gear}: ${torque(capacity.outputNm)}, ${spare}. ${speed}${lower}${peak}`;
}
