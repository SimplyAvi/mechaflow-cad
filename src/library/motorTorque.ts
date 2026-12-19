/* The torque a motor has to deliver at the joint it drives, and whether a library motor, through
 * a gear ratio, can. A rough, static estimate: the worst pose of everything beyond the joint, the
 * payload at its reach, and an allowance to speed the move up inside the cycle time. It is not a
 * dynamic simulation. See docs/motor-torque.md. */
import { Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import { cablesAcross, holdingTorque, type Held } from '../layout/cables';
import { beyondOf, layoutOf, pointOf } from '../layout/geometry';
import { asDrawn, LAYOUT_JOINT } from '../layout/mounts';
import { editDocument } from '../precision/documentFile';
import { graspWorld } from '../precision/grasp';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Mate } from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import { jointFrame, mateDofs, mateTree } from '../precision/mates';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentBounds } from '../precision/useAssembly';
import { toStored, type Units } from '../units/units';
import { items, type LibraryItem, type Rating } from './catalog';
import { MOTOR_DRIVE, motorDriveOf, type MotorDrive } from './driveRecord';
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

export interface TorqueNeed {
  mateId: string;
  jointName: string;
  /** Torque of the weight beyond the joint with the lever held level, N·m. */
  weightNm: number;
  /** Torque of the payload at its reach, N·m. */
  payloadNm: number;
  /** Torque to speed the move up, N·m. */
  accelerationNm: number;
  /** All three, before the safety factor, N·m. */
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
}

export type Need = { ok: true; need: TorqueNeed } | { ok: false; why: string };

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

/** What a cabled joint is held with: a cable set for the payload can be the worse load without it, so both. `moment` is in kg·m. */
export function heldLoads(moment: Vector3, payloadNm: number, outward: Vector3): Held[] {
  const empty = moment.clone().multiplyScalar(STANDARD_GRAVITY);
  return [
    { nm: empty.length(), moment: empty, outward },
    { nm: empty.length() + payloadNm, moment: empty.clone().addScaledVector(outward, payloadNm), outward },
  ];
}

/** The torque a joint has to give, worked out from the design as it is now. `driver` is the motor that turns the joint:
 * it is the joint's own actuator, so its weight is not added to what the joint carries even if it is mated beyond it.
 * Any other motor beyond the joint is a part of the chain like the rest, and is counted. */
export function torqueNeed(current: AssemblyDocument, mateId: string, needs: ReadonlyMap<string, StatedNeed>, rebuilt: Rebuilt, library?: LibraryView, driver?: string): Need {
  // Tension cables are drawn with the layout, so a joint one crosses is judged as the layout is drawn.
  const layout = layoutOf(current), pointId = current.mates.find(item => item.id === mateId)?.metadata[LAYOUT_JOINT];
  const point = typeof pointId === 'string' ? pointOf(layout, pointId) : undefined;
  const hung = point?.joint ? beyondOf(layout, point.id) : null;
  const cabled = hung?.ok && cablesAcross(layout, hung.points).length ? hung.points : null;
  const assembly = cabled ? asDrawn(current) : current;
  const mate = assembly.mates.find(item => item.id === mateId);
  if (!mate) return { ok: false, why: 'The joint it drives is no longer in the assembly.' };
  if (!mateDofs(mate.kind).includes('rz')) {
    return { ok: false, why: `${mate.name} does not turn, so a motor on it pushes rather than turns. Only turning joints are worked out here.` };
  }
  const tree = mateTree(assembly);
  const joint = tree.joints.find(item => item.mate.id === mateId);
  if (!joint) return { ok: false, why: `${mate.name} is in a closed loop of mates, or joins nothing that is grounded, so what hangs beyond it is not worked out.` };

  const beyondIds = [joint.childId];
  for (let i = 0; i < beyondIds.length; i++) beyondIds.push(...tree.joints.filter(item => item.parentId === beyondIds[i]).map(item => item.childId));
  const { origin, axis: axisArray } = jointFrame(assembly, joint);
  const at = new Vector3(...origin), axis = new Vector3(...axisArray).normalize();
  const across = (point: Vector3) => {
    const arm = point.clone().sub(at);
    return arm.addScaledVector(axis, -arm.dot(axis));
  };

  const moment = new Vector3();
  let beyondKg = 0, inertia = 0, farthestMm = 0;
  const beyond: string[] = [], missing: string[] = [], motorsBeyond: string[] = [];
  let farthest = new Vector3();
  for (const id of beyondIds) {
    if (id === driver) continue;
    const instance = assembly.instances.find(item => item.id === id)!;
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) return { ok: false, why: `${instance.name} is still being built, so its weight is not known yet.` };
    const kg = part.body ? partMassKg(part, rebuilt, library) : null;
    const { min, max } = componentBounds(assembly, id, rebuilt);
    for (let corner = 0; corner < 8; corner++) {
      const arm = across(new Vector3(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z));
      if (arm.length() > farthestMm) [farthest, farthestMm] = [arm, arm.length()];
    }
    if (kg === null) { missing.push(instance.name); continue; }
    const arm = across(partCenter(part, instance, rebuilt)).multiplyScalar(0.001);
    beyond.push(instance.name);
    if (itemFor(part, library)?.category === 'motor') motorsBeyond.push(instance.name);
    beyondKg += kg;
    moment.addScaledVector(arm, kg);
    inertia += kg * arm.lengthSq();
  }

  const payloadKg = kilograms(stated(needs, 'payload'));
  const graspAt = graspWorld(assembly);
  const holder = graspAt ? assembly.instances.find(item => item.id === assembly.graspPoint!.instanceId)! : null;
  const atBase = !tree.joints.some(item => item.childId === joint.parentId);
  const { outward, ...payload } = payloadAbout(payloadKg, holder && { at: new Vector3(...graspAt!), name: holder.name, onJoint: beyondIds.includes(holder.id) },
    across, farthest, atBase ? metres(stated(needs, 'reach')) : null);
  const { payloadNm } = payload;
  if (payloadKg) inertia += payloadKg * payload.leverM ** 2;
  // The lever is held level, the worst pose of the joint turning: every mass pulling the same way.
  const weightNm = moment.length() * STANDARD_GRAVITY;
  let staticNm = weightNm + payloadNm, cables: string[] = [];
  if (cabled) {
    ({ staticNm, cables } = holdingTorque(layout, new Vector3(...point!.atMm), new Vector3(...point!.joint!.axis).normalize(), cabled, heldLoads(moment, payloadNm, outward)));
  }

  const { spanRad, span, cycleS, cycle, moveS, accelerationRadS2 } = swingOf(mate, needs);
  const accelerationNm = inertia * accelerationRadS2;
  const driven = mate.drive?.rotationRadPerS ?? null;
  const peakRadPerS = driven !== null && driven > 0 ? driven : 2 * spanRad / moveS;

  return {
    ok: true,
    need: {
      mateId, jointName: mate.name, weightNm, ...payload, accelerationNm, totalNm: staticNm + accelerationNm,
      cableNm: staticNm - (weightNm + payloadNm), cables,
      beyondKg, beyond, missing, payloadKg, motorsBeyond,
      inertiaKgM2: inertia, spanRad, span, cycleS, cycle, accelerationRadS2,
      speedRpm: peakRadPerS * 60 / (2 * Math.PI), speed: driven !== null && driven > 0 ? 'stated' : 'move',
      vertical: Math.abs(axis.z) > 0.99,
    },
  };
}

/** What a motor gives at the joint, through a gear ratio. */
export interface Capacity {
  rating: Rating;
  ratedNm: number;
  ratio: number;
  /** The gearbox efficiency in use: direct drive loses nothing. */
  efficiency: number;
  outputNm: number;
  /** Output speed in rpm, where the library rates a speed. */
  speedRpm: number | null;
}

export function capacityOf(item: LibraryItem, ratio: number, efficiency: number): Capacity | null {
  const rating = item.ratings.find(entry => entry.quantity === 'torqueNm');
  if (!rating) return null;
  const used = ratio > 1 ? efficiency : 1;
  const speed = item.ratings.find(entry => entry.quantity === 'speedRpm');
  return { rating, ratedNm: rating.limit, ratio, efficiency: used, outputNm: rating.limit * ratio * used, speedRpm: speed ? speed.limit / ratio : null };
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
  /** Whether the joint reaches its speed; null where the motor's speed is not rated. */
  speed: boolean | null;
  passes: boolean;
  /** Torque to spare as a share of the requirement; negative when short. */
  margin: number;
  /** Reduction at which this motor's torque would be enough. */
  ratioNeeded: number;
}

export function judge(need: TorqueNeed, item: LibraryItem, drive: Pick<MotorDrive, 'gearRatio' | 'efficiency'>, safetyFactor: number): Verdict | null {
  const capacity = capacityOf(item, drive.gearRatio, drive.efficiency);
  if (!capacity) return null;
  const requiredNm = need.totalNm * safetyFactor;
  // Rounding noise must not turn a torque of exactly the rating into a failure.
  const torque = capacity.outputNm >= requiredNm * (1 - 1e-9);
  const speed = capacity.speedRpm === null ? null : capacity.speedRpm >= need.speedRpm * (1 - 1e-9);
  return {
    requiredNm, safetyFactor, capacity, torque, speed, passes: torque && speed !== false,
    margin: requiredNm > 0 ? capacity.outputNm / requiredNm - 1 : Infinity,
    ratioNeeded: ratioNeeded(capacity.ratedNm, requiredNm, drive.efficiency),
  };
}

export interface Candidate { item: LibraryItem; ratio: number; outputNm: number; speedRpm: number | null }
/** Each library motor with the smallest reduction that carries the joint, fastest first. */
export function candidates(need: TorqueNeed, efficiency: number, safetyFactor: number, from: readonly LibraryItem[] = items): Candidate[] {
  const found: Candidate[] = [];
  for (const item of from.filter(entry => entry.category === 'motor')) {
    for (const ratio of GEAR_RATIOS) {
      const verdict = judge(need, item, { gearRatio: ratio, efficiency }, safetyFactor);
      if (!verdict) break;
      if (!verdict.passes) continue;
      found.push({ item, ratio, outputNm: verdict.capacity.outputNm, speedRpm: verdict.capacity.speedRpm });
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
  ]);
}

export type MotorState = 'pass' | 'fail' | 'not-checked' | 'out-of-date';
export interface MotorJudgement {
  state: MotorState;
  why: string;
  /** `why` in the sentences it is made of, for a place with room to set them apart. */
  lines: string[];
  fix?: string;
  need?: TorqueNeed;
  verdict?: Verdict;
  candidates?: Candidate[];
}

export interface MotorContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  units: Units;
  /** The project's required safety factor. */
  safetyFactor: number;
}

const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
const percent = (value: number) => value > 0 && value < 0.005 ? 'under 1%' : `${Math.round(value * 100).toLocaleString('en-US')}%`;
const sig = (value: number, digits = 3) => Number(value.toPrecision(digits)).toLocaleString('en-US');
const ratioText = (ratio: number) => `${sig(ratio, 3)}:1`;
const speedText = (rpm: number) => `${sig(rpm, 3)} rpm`;

/** A torque in the project's base unit, with one too small to read as a decimal said so rather than in powers of ten. */
const torqueText = (units: Units, value: number): string =>
  value > 0 && value < 0.001 ? `under ${units.fixed('torque', 0.001, { digits: 1 })}` : units.fixed('torque', value, { digits: 3 });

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
  return `${need.jointName} needs ${torque(need.totalNm)} at its worst pose: ${parts.join(', ')}.`;
}

/** What the motor gives, and how it falls short or has room, in a sentence. */
export function verdictText(verdict: Verdict, need: TorqueNeed, units: Units): string {
  const torque = (value: number) => torqueText(units, value);
  const { capacity } = verdict;
  const gear = capacity.ratio > 1 ? `, through ${ratioText(capacity.ratio)} at ${percent(capacity.efficiency)} efficiency` : ', driven direct';
  const spare = verdict.margin >= 0 ? `${percent(verdict.margin)} to spare` : `short by ${percent(-verdict.margin)}`;
  const speed = capacity.speedRpm === null ? 'No speed is published for it, so the speed is not checked.'
    : capacity.speedRpm >= need.speedRpm ? `It turns at up to ${speedText(capacity.speedRpm)}, enough for the ${speedText(need.speedRpm)} the move needs.`
      : `It turns at up to ${speedText(capacity.speedRpm)}, short of the ${speedText(need.speedRpm)} the move needs.`;
  return `${torque(need.totalNm)} × safety factor ${sig(verdict.safetyFactor)} = ${torque(verdict.requiredNm)}, against the motor's ${capacity.rating.label.toLowerCase()} of ${torque(capacity.ratedNm)}${gear}: ${torque(capacity.outputNm)}, ${spare}. ${speed}`;
}

/** The motor of one component against the joint it drives, as a state a check can show.
 * `candidates` come with it so that a failing motor can be answered with what would do. */
export function judgeMotor(assembly: AssemblyDocument, instance: AssemblyInstance, context: MotorContext): MotorJudgement {
  const say = (state: MotorState, lines: string[], more: Partial<MotorJudgement> = {}): MotorJudgement => ({ state, why: lines.join(' '), lines, ...more });
  const item = itemFor(resolvePart(assembly, instance.reference), context.library);
  if (!item || item.category !== 'motor') return say('not-checked', ['This is not a library motor.']);
  const drive = motorDriveOf(instance);
  if (!drive?.mateId) {
    return say('not-checked', ['It does not say which joint it drives, so the torque it has to give is not worked out.'], {
      fix: 'Open Standard parts, Check, choose the joint the motor drives, and check it.',
    });
  }
  const found = torqueNeed(assembly, drive.mateId, context.needs, context.rebuilt, context.library, instance.id);
  if (!found.ok) return say('not-checked', [found.why], { fix: 'Choose the joint it drives in Standard parts, Check.' });
  const { need } = found;
  const factor = Math.max(instance.demand?.safetyFactor ?? 0, context.safetyFactor);
  const verdict = judge(need, item, drive, factor);
  if (!verdict) return say('not-checked', [`The library has no torque rating for ${item.name}, so what it can give is not known.`], { need });
  const { units } = context;
  const from = candidates(need, drive.efficiency, factor);
  const base = { need, verdict, candidates: from };
  const body = [
    needText(need, units),
    verdictText(verdict, need, units),
    ...need.missing.length ? [`Left out, no mass yet: ${listed(need.missing)}.`] : [],
    'The motor\u2019s own weight is not added to the joint it drives; another motor beyond the joint is.',
    `A rough static estimate with the lever held level, not a dynamic analysis.${need.vertical
      ? ' The joint axis is vertical as drawn, where weight turns nothing; the worst pose is kept in case it is mounted another way.' : ''}`,
  ];

  if (!drive.checked) {
    return say('not-checked', ['Not worked out yet.', ...body], { ...base, fix: 'Check the motor in Standard parts, Check, to record it.' });
  }
  if (drive.checked.fingerprint !== fingerprintOf(need, drive, item)) {
    const was = units.fixed('torque', drive.checked.requiredNm, { digits: 3 });
    return say('out-of-date', [
      `It was worked out when the joint needed ${was}. Mass, payload, geometry, cycle time or the gearing changed since, and it needs ${torqueText(units, need.totalNm)} now.`, ...body,
    ], { ...base, fix: 'Check the motor again in Standard parts, Check.' });
  }
  if (verdict.passes) {
    // A total with parts left out is only a floor, so it cannot say the motor holds.
    if (need.missing.length) {
      return say('not-checked', ['Holds so far, but the total is only a floor.', ...body], { ...base, fix: 'Give each part beyond the joint a material, then check again.' });
    }
    return say('pass', body, base);
  }
  const fix = !verdict.torque
    ? (!from.length
      ? `No library motor carries it even through ${ratioText(GEAR_RATIOS[GEAR_RATIOS.length - 1])}. Lower the payload, shorten the reach or lighten what hangs beyond the joint.`
      : `Use a reduction of at least ${ratioText(Math.ceil(verdict.ratioNeeded))}, or choose one of the ${from.length} library ${from.length === 1 ? 'motor' : 'motors'} that carry it. Standard parts, Check lists them with their speed.`)
    : `Use a smaller reduction or a faster motor: the joint has to reach ${speedText(need.speedRpm)}.`;
  return say('fail', body, { ...base, fix });
}
