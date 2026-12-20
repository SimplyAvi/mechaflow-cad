/* The grip of a parallel-jaw gripper on a pinion: whether the servo can press the jaws hard enough on the
 * part to hold the payload by friction, and whether the jaws open wide enough and close far enough for the
 * part. A rough static estimate, a hand calculation worked out from the design as it is now. It is not a
 * contact simulation. See docs/grip-check.md.
 *
 * Two jaws press on the part, each with force F, and friction at each pad holds it up:
 *   2 μ F ≥ safety factor × m (g + a)
 * and a pinion between two racks turns the servo's torque T into F = η T / (2 r) on each jaw. */
import { Vector3 } from 'three';
import type { StatedNeed } from '../checks/types';
import { editDocument } from '../precision/documentFile';
import { resolvePart, type AssemblyDocument, type AssemblyInstance } from '../precision/documents';
import { gripperOf, graspWorld, type Gripper } from '../precision/grasp';
import { driveMates, jointFrame, mateDofs, mateTree } from '../precision/mates';
import type { Rebuilt } from '../precision/partSolid';
import { STANDARD_GRAVITY } from '../precision/studies';
import { componentSize, componentSpanAlong } from '../precision/useAssembly';
import { toStored, type Units } from '../units/units';
import { isServo, items, ratingOf, sourceById, type LibraryItem, type Rating } from './catalog';
import { kilograms, metres, stated, swingOf, type MotorState } from './motorTorque';
import { itemFor, type LibraryView } from './view';

/** Where a gripper servo's grip assumptions are kept: on its component, so they travel with the design. */
export const GRIP_CHECK = 'gripCheck';
/** Pad friction to start from. A plain printed plastic pad is taken at 0.3; a rubber pad at 0.6, which is assumed. */
export const PLASTIC_FRICTION = 0.3;
export const RUBBER_FRICTION = 0.6;
/** The range a typical friction grip is quoted over (Parker's gripper catalogue). */
export const FRICTION_RANGE: readonly [number, number] = [0.2, 0.4];
/** The share of the servo's torque that reaches the jaws through the pinion and the racks. The 0.7 is an estimate. */
export const DEFAULT_PINION_EFFICIENCY = 0.7;
/** A stall rating is not one a servo can hold, so at most half of it counts for holding a part. */
export const DEFAULT_STALL_SHARE = 0.5;

export interface GripCheck {
  /** Pad friction against the part (μ). Null while the user has not stated one: nothing is assumed in its place. */
  friction: number | null;
  /** Share of the torque the pinion and racks pass on, above 0 and at most 1. */
  efficiency: number | null;
  /** Share of a stall torque rating that counts for a sustained hold, above 0 and at most 1. A held rating counts whole. */
  stallShare: number | null;
  /** The width of the part between the jaws, mm. Null until stated; the jaw travel is then Not checked. */
  partWidthMm: number | null;
  /** What was worked out when the user last checked the grip, to tell when the design has moved on. */
  checked: { fingerprint: string; requiredN: number; travel: string | null } | null;
}

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const orNull = (value: unknown): number | null => positive(value) ? value : null;

/** What a servo's component says about its grip, or null when it says nothing. */
export function gripCheckOf(instance: AssemblyInstance): GripCheck | null {
  const record = instance.metadata[GRIP_CHECK] as Partial<GripCheck> | undefined;
  if (!record || typeof record !== 'object') return null;
  const checked = record.checked && typeof record.checked.fingerprint === 'string' && typeof record.checked.requiredN === 'number'
    ? { fingerprint: record.checked.fingerprint, requiredN: record.checked.requiredN, travel: typeof record.checked.travel === 'string' ? record.checked.travel : null } : null;
  return {
    friction: orNull(record.friction), efficiency: orNull(record.efficiency), stallShare: orNull(record.stallShare),
    partWidthMm: orNull(record.partWidthMm), checked,
  };
}

/** Say what the grip rests on and what was worked out; null clears it. */
export function setGripCheck(assembly: AssemblyDocument, instanceId: string, grip: GripCheck | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (grip) instance.metadata[GRIP_CHECK] = grip;
    else delete instance.metadata[GRIP_CHECK];
  });
}

/* ---- The two formulas, with nothing else in them ---- */

/** The force each jaw has to press with: `SF × m (g + a) / (2 μ)`, N. */
export const requiredJawForceN = (payloadKg: number, accelerationMS2: number, friction: number, safetyFactor: number, gravity = STANDARD_GRAVITY): number =>
  safetyFactor * payloadKg * (gravity + accelerationMS2) / (2 * friction);
/** The force a servo's torque puts on each jaw through a pinion of radius `radiusMm`: `η T / (2 r)`, N. */
export const jawForceN = (torqueNm: number, efficiency: number, radiusMm: number): number => efficiency * torqueNm / (2 * radiusMm / 1000);
/** The largest pinion radius at which a servo's torque still presses with `forceN`, mm. */
export const pinionRadiusFor = (torqueNm: number, efficiency: number, forceN: number): number => efficiency * torqueNm / (2 * forceN) * 1000;

/** The torque of a servo that counts for holding: a stall rating only by the share the user allows. */
export function countedTorque(rating: Rating, stallShare: number): { nm: number; stall: boolean } {
  return rating.stall ? { nm: rating.limit * stallShare, stall: true } : { nm: rating.limit, stall: false };
}

/** The library servo mated to the gripper's body, which turns the pinion. */
export function gripperServo(assembly: AssemblyDocument, gripper: Gripper, library: LibraryView): AssemblyInstance | null {
  for (const mate of assembly.mates) {
    const ids = mate.ends.map(end => end.instanceId);
    if (!ids.includes(gripper.bodyId)) continue;
    const other = assembly.instances.find(instance => instance.id === ids.find(id => id !== gripper.bodyId));
    if (other && isServo(itemFor(resolvePart(assembly, other.reference), library))) return other;
  }
  return null;
}

export interface GripCandidate {
  item: LibraryItem;
  /** The force it presses each jaw with at the pinion's radius, N, and the torque that counted. */
  availableN: number;
  countedNm: number;
  stall: boolean;
  /** The largest pinion radius at which it would carry the grip, mm. */
  radiusMm: number;
}

/** Each library servo that presses hard enough at this radius, strongest first. */
export function servosThatCarry(requiredN: number, radiusMm: number, efficiency: number, stallShare: number, from: readonly LibraryItem[] = items): GripCandidate[] {
  const found: GripCandidate[] = [];
  for (const item of from.filter(isServo)) {
    const rating = ratingOf(item, 'torqueNm');
    if (!rating) continue;
    const { nm, stall } = countedTorque(rating, stallShare);
    const availableN = jawForceN(nm, efficiency, radiusMm);
    if (availableN >= requiredN * (1 - 1e-9)) found.push({ item, availableN, countedNm: nm, stall, radiusMm: pinionRadiusFor(nm, efficiency, requiredN) });
  }
  return found.sort((a, b) => b.availableN - a.availableN);
}

/* ---- What the design asks of the grip ---- */

export interface Swing {
  /** The tool's acceleration as the gripper swings on the joint nearest the base, m/s², and what it comes from. */
  accelerationMS2: number;
  lines: string[];
  /** Why it cannot be worked out. */
  missing?: string;
}

/** The acceleration the arm gives the part: the angular acceleration the motor check allows for the joint nearest the
 * base, times how far the part is from that joint. Where nothing turns above the gripper, only its weight is held. */
export function gripSwing(assembly: AssemblyDocument, gripper: Gripper, needs: ReadonlyMap<string, StatedNeed>): Swing {
  const tree = mateTree(assembly);
  const chain = [];
  for (let at = gripper.bodyId; ;) {
    const joint = tree.joints.find(item => item.childId === at);
    if (!joint) break;
    chain.unshift(joint);
    at = joint.parentId;
  }
  const root = chain.find(joint => mateDofs(joint.mate.kind).includes('rz'));
  if (!root) return { accelerationMS2: 0, lines: ['No turning joint carries the gripper, so no acceleration is added: only the part\u2019s weight is held.'] };
  const swing = swingOf(root.mate, needs);
  const frame = jointFrame(assembly, root);
  const axis = new Vector3(...frame.axis).normalize();
  const grasp = graspWorld(assembly);
  const graspM = grasp ? new Vector3(...grasp).sub(new Vector3(...frame.origin)).projectOnPlane(axis).length() / 1000 : null;
  const reachM = metres(stated(needs, 'reach'));
  const lever = Math.max(reachM ?? 0, graspM ?? 0);
  if (!(lever > 0)) {
    return { accelerationMS2: 0, lines: [], missing: `How far the part swings from ${root.mate.name} is not known: no reach is stated and no grasp point is set, so the acceleration it is held through is not worked out.` };
  }
  const accelerationMS2 = swing.accelerationRadS2 * lever;
  const where = reachM !== null && reachM >= (graspM ?? 0) ? 'the stated reach' : 'the grasp point';
  return {
    accelerationMS2,
    lines: [`${root.mate.name} swings it ${Number((swing.spanRad * 180 / Math.PI).toPrecision(3))}\u00b0${swing.span === 'assumed' ? ' (assumed)' : ''} in half of the ${Number(swing.cycleS.toPrecision(3))} s cycle${swing.cycle === 'assumed' ? ' (assumed)' : ''}: ${Number(swing.accelerationRadS2.toPrecision(3))} rad/s\u00b2, at ${Number((lever * 1000).toPrecision(4))} mm (${where}) it is ${Number(accelerationMS2.toPrecision(3))} m/s\u00b2.`],
  };
}

/** The gap between the two jaws, along the way they slide, when the pinion has turned `turnRad`, mm. A box is taken
 * around each jaw, so the gap is between the sides of those boxes that face each other. */
export function jawGapMm(assembly: AssemblyDocument, gripper: Gripper, rebuilt: Rebuilt, turnRad: number): number {
  const joint = mateTree(assembly).joints.find(item => item.mate.id === gripper.jawMateIds[0]);
  if (!joint) throw Error('The jaw is no longer on a slider.');
  const axis = new Vector3(...jointFrame(assembly, joint).axis).normalize();
  const posed = driveMates(assembly, { [gripper.pinionMateId]: { rz: turnRad } });
  // Each jaw's reach along the way it slides is taken from its box in place, so a gripper turned with the arm is read
  // as it is, not through the larger box that is square to the world.
  const spans = gripper.jawIds.map(id => {
    const [low, high] = componentSpanAlong(posed, id, axis, rebuilt);
    return { low, high };
  }).sort((a, b) => a.low - b.low);
  return spans[1]!.low - spans[0]!.high;
}

/* ---- The verdicts ---- */

export interface GripContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
  units: Units;
  /** The project's required safety factor. */
  safetyFactor: number;
}

export interface GripJudgement {
  state: MotorState;
  why: string;
  /** `why` in the sentences it is made of, for a place with room to set them apart. */
  lines: string[];
  fix?: string;
  /** How it was worked out, one step each, and where the figures come from. */
  working?: { source: string; steps: string[] };
}

export interface GripResult {
  gripper: Gripper;
  servo: AssemblyInstance | null;
  force: GripJudgement;
  travel: GripJudgement;
  /** The library servos that would carry it, at the assumptions in use. */
  candidates: GripCandidate[];
  requiredN: number | null;
  availableN: number | null;
  /** Everything the force rests on, so a later change to any of it shows: what is recorded when the grip is checked. Null while an input is missing. */
  fingerprint: string | null;
  /** What the jaw travel rests on, null while it cannot be measured or no width is stated. */
  travelFingerprint: string | null;
}

const SOURCE_FORCE = 'Hand calculation, an estimate: friction-grip balance from the payload, pad friction and safety factor; the servo\u2019s published torque through a pinion';
const SOURCE_TRAVEL = 'Geometry of the jaws at the pinion\u2019s limits, against the part width you stated; boxes around the jaws, not the pads';
const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
const percent = (value: number) => value > 0 && value < 0.005 ? 'under 1%' : `${Math.round(value * 100).toLocaleString('en-US')}%`;
/** Rounded half up in the sense a person reads it: 0.1225 is 0.123, not the 0.122 its binary form would give. */
const sig = (value: number, digits = 3) => Number((value * (1 + 1e-12)).toPrecision(digits)).toLocaleString('en-US');
const round = (value: number) => Number(value.toPrecision(5));
/** A label said mid-sentence: only its first letter is lowered, so a unit such as V keeps its case. */
const lower = (label: string) => label.charAt(0).toLowerCase() + label.slice(1);
const degrees = (rad: number) => Number((rad * 180 / Math.PI).toPrecision(3));

/** The cited sources of the assumptions, as steps of the working. */
export function sourceSteps(): string[] {
  return [
    'Pad friction 0.2 to 0.4 is the typical range for a friction grip, and a factor of safety of 4 is suggested for one (Parker, gripper catalogue 1835cint, https://parker.com/parkerimages/automation/cat/English/1835cint.pdf, read 2026-12-17). The factor used here is the project\u2019s own.',
    'The balance 2 \u03bc F \u2265 SF \u00d7 m (g + a) is the friction-grip formula with the number of pressing jaws in the denominator, as in Festo\u2019s gripper selection guide (https://www.festo.com/fox/net/supportportal/Downloads/143032/26915/info_139_en.pdf, read 2026-12-17).',
    'A pinion between two racks gives F = \u03b7 T / (2 r) on each jaw: the pinion presses on both racks, each with T / (2 r). The efficiency \u03b7 is an estimate, 0.7 unless you change it; it is not published for your pinion.',
    'A pad friction of 0.3 for plain printed plastic and 0.6 for a rubber pad are assumptions, not measurements. Test the pads you will use.',
  ];
}

/** The force the brief asks the jaws to press with, in newtons, when it states one. */
function statedForceN(needs: ReadonlyMap<string, StatedNeed>): number | null {
  const need = stated(needs, 'grip-force');
  if (!need) return null;
  try { return toStored('force', Number(need.value), need.unit ?? 'N'); } catch { return null; }
}

/** The jaws at the pinion's two limits: the gap between them open and closed, and the pinion's turn at each; or why they cannot be measured. */
export function measureTravel(assembly: AssemblyDocument, gripper: Gripper, rebuilt: Rebuilt): { open: number; closed: number; openRad: number; closedRad: number; range: [number, number] } | { why: string; fix: string } {
  if (gripper.jawIds.length !== 2) return { why: `The gripper has ${gripper.jawIds.length} jaws on the pinion; the jaw travel is worked out for two.`, fix: 'Mate two jaws to the pinion.' };
  const range = assembly.mates.find(mate => mate.id === gripper.pinionMateId)?.limits?.rotationRad ?? null;
  if (!range) return { why: 'The pinion has no limits, so how far the jaws open and close is not set.', fix: 'Give the pinion\u2019s revolute mate an angle range.' };
  try {
    const gaps = [jawGapMm(assembly, gripper, rebuilt, range[0]), jawGapMm(assembly, gripper, rebuilt, range[1])];
    const wider = gaps[0]! > gaps[1]! ? 0 : 1;
    return { open: gaps[wider]!, closed: gaps[1 - wider]!, openRad: range[wider]!, closedRad: range[1 - wider]!, range };
  } catch (cause) {
    return { why: cause instanceof Error ? cause.message : 'The jaws could not be measured.', fix: 'Check the mates of the jaws.' };
  }
}

/** The servo and jaws of the gripper against what it has to hold, and against the part's width. Null where the design
 * has no gripper: no jaws that follow a pinion. */
export function judgeGrip(assembly: AssemblyDocument, context: GripContext): GripResult | null {
  const gripper = gripperOf(assembly);
  if (!gripper) return null;
  const { units, library, needs } = context;
  const say = (state: MotorState, lines: string[], more: Partial<GripJudgement> = {}): GripJudgement => ({ state, why: lines.join(' '), lines, ...more });
  const servo = gripperServo(assembly, gripper, library);
  const item = servo ? itemFor(resolvePart(assembly, servo.reference), library) : undefined;
  const record = servo ? gripCheckOf(servo) : null;
  const factor = Math.max(servo?.demand?.safetyFactor ?? 0, context.safetyFactor);
  const waiting = (lines: string[], fix: string): GripResult => ({
    gripper, servo, candidates: [], requiredN: null, availableN: null, fingerprint: null, travelFingerprint: null,
    force: say('not-checked', lines, { fix }), travel: say('not-checked', ['The jaw travel is recorded with the grip, which is not worked out yet.'], { fix }),
  });

  if (!servo || !item) {
    return waiting(['No library servo is mated to the gripper body, so what turns the pinion is not known.'], 'Choose a servo for the gripper actuator in the plan and fasten it to the gripper body.');
  }
  const here = `Standard parts, Check, ${servo.name}`;
  const payloadKg = kilograms(stated(needs, 'payload'));
  const rating = ratingOf(item, 'torqueNm');
  const radius = gripper.pinionRadiusMm;
  const swing = gripSwing(assembly, gripper, needs);
  const missing: string[] = [
    ...payloadKg === null ? ['No payload is stated, so there is nothing for the jaws to hold.'] : [],
    ...radius === null ? ['The two jaws are not on the same pinion radius, so the force each gets is not known.'] : [],
    ...rating ? [] : [`The library has no torque rating for ${item.name}, so what it can give is not known.`],
    ...record?.friction ? [] : ['No pad friction is stated, and none is assumed in its place.'],
    ...record?.efficiency ? [] : ['No pinion efficiency is stated.'],
    ...rating?.stall && !record?.stallShare ? ['The torque is a stall rating and no share of it is stated for holding.'] : [],
    ...swing.missing ? [swing.missing] : [],
  ];
  if (missing.length || !record?.friction || !record.efficiency || payloadKg === null || radius === null || !rating) {
    return waiting(missing, `State what the grip rests on in ${here}: the pad friction, the pinion efficiency and the share of the stall torque to count.`);
  }

  const { friction, efficiency } = record;
  const stallShare = record.stallShare ?? DEFAULT_STALL_SHARE;
  const { nm, stall } = countedTorque(rating, stallShare);
  const frictionNeedN = requiredJawForceN(payloadKg, swing.accelerationMS2, friction, factor);
  const statedN = statedForceN(needs);
  const requiredN = Math.max(frictionNeedN, statedN ?? 0);
  const availableN = jawForceN(nm, efficiency, radius);
  const margin = availableN / requiredN - 1;
  const candidates = servosThatCarry(requiredN, radius, efficiency, stallShare);
  const force = (value: number) => units.fixed('force', value, { digits: 3 });
  const torque = (value: number) => units.fixed('torque', value, { digits: 3 });
  const acceleration = (value: number) => units.text('acceleration', value, { digits: 3 });

  const lines = [
    `Each jaw has to press with ${force(requiredN)}: ${units.text('mass', payloadKg)} \u00d7 (${acceleration(STANDARD_GRAVITY)} gravity + ${acceleration(swing.accelerationMS2)} acceleration) \u00f7 (2 jaws \u00d7 friction ${sig(friction)}) \u00d7 safety factor ${sig(factor)} = ${force(frictionNeedN)}${statedN !== null && statedN > frictionNeedN ? `; you stated a grip force of ${force(statedN)}, which is more` : ''}.`,
    `${item.name} gives ${torque(rating.limit)} (${lower(rating.label)})${stall ? `, a stall rating that cannot be held, so ${percent(stallShare)} of it counts: ${torque(nm)}` : ''}. Through a pinion of ${units.text('length', radius)} radius at ${percent(efficiency)} efficiency that is ${force(availableN)} on each jaw: ${margin >= 0 ? `${percent(margin)} to spare` : `short by ${percent(-margin)}`}.`,
    candidates.length
      ? `Library servos that carry it at these assumptions: ${listed(candidates.map(entry => `${entry.item.name} (${force(entry.availableN)})`))}.`
      : 'No library servo carries it at these assumptions.',
    'A rough static estimate, a hand calculation with the assumptions above: not a contact simulation. The pads, their wear and the part\u2019s finish are not measured.',
  ];
  const working = { source: SOURCE_FORCE, steps: [
    `Payload ${units.text('mass', payloadKg)}, from the brief. Acceleration ${sig(swing.accelerationMS2)} m/s\u00b2: ${swing.lines.length ? swing.lines.join(' ') : 'none.'}`,
    `Friction ${sig(friction)}, pinion efficiency ${sig(efficiency)}${rating.stall ? `, stall share ${sig(stallShare)}` : ''}: as entered in the form, where the efficiency${rating.stall ? ' and the stall share start' : ' starts'} at assumed values, kept with the servo.`,
    `Required per jaw: ${sig(factor)} \u00d7 ${sig(payloadKg)} kg \u00d7 (${sig(STANDARD_GRAVITY)} + ${sig(swing.accelerationMS2)}) m/s\u00b2 \u00f7 (2 \u00d7 ${sig(friction)}) = ${sig(frictionNeedN)} N.`,
    `Available per jaw: ${sig(efficiency)} \u00d7 ${sig(nm)} N\u00b7m \u00f7 (2 \u00d7 ${sig(radius / 1000)} m) = ${sig(availableN)} N, from ${item.name}\u2019s ${lower(rating.label)} of ${sig(rating.limit)} N\u00b7m (${sourceById(rating.sourceId).url}).`,
    ...sourceSteps(),
  ] };

  const jawSignature = gripper.jawIds.map((id, index) => {
    const mate = assembly.mates.find(entry => entry.id === gripper.jawMateIds[index]);
    return [componentSize(assembly, id, context.rebuilt).map(round), mate?.limits, mate?.coupling];
  });
  const fingerprint = JSON.stringify([
    item.itemId, item.version, round(radius), round(payloadKg), round(swing.accelerationMS2), friction, efficiency, rating.stall ? stallShare : null, statedN, jawSignature,
  ]);

  const passes = availableN >= requiredN * (1 - 1e-9);
  const forceVerdict = ((): GripJudgement => {
    if (!record.checked) return say('not-checked', ['Not worked out yet.', ...lines], { fix: `Check the grip in ${here}, to record it.`, working });
    if (record.checked.fingerprint !== fingerprint) {
      return say('out-of-date', [
        `It was worked out when each jaw had to press with ${force(record.checked.requiredN)}. The payload, the acceleration, the jaws, the pinion, the servo or the assumptions changed since, and it needs ${force(requiredN)} now.`, ...lines,
      ], { fix: `Check the grip again in ${here}.`, working });
    }
    if (passes) return say('pass', lines, { working });
    const fix = candidates.length
      ? `Choose one of the ${candidates.length} library ${candidates.length === 1 ? 'servo' : 'servos'} that carry it (${listed(candidates.map(entry => entry.item.name))}), or use a pad with more friction.`
      : (() => {
        const best = items.filter(isServo).flatMap(entry => {
          const found = ratingOf(entry, 'torqueNm');
          return found ? [{ name: entry.name, radiusMm: pinionRadiusFor(countedTorque(found, stallShare).nm, efficiency, requiredN) }] : [];
        }).sort((a, b) => b.radiusMm - a.radiusMm)[0];
        return `No library servo carries it at a pinion radius of ${units.text('length', radius)}.${best ? ` ${best.name} would with a pinion of ${units.text('length', best.radiusMm)} radius or less.` : ''} A pad with more friction, a lighter payload or a smaller safety factor would also do.`;
      })();
    return say('fail', lines, { fix, working });
  })();

  // The jaws against the part's width.
  const travelVerdict = ((): { judgement: GripJudgement; fingerprint: string | null } => {
    const measured = measureTravel(assembly, gripper, context.rebuilt);
    if ('why' in measured) return { judgement: say('not-checked', [measured.why], { fix: measured.fix }), fingerprint: null };
    const width = record.partWidthMm;
    if (!width) return { judgement: say('not-checked', ['No part width is stated, so there is nothing to set the jaws\u2019 opening against.'], { fix: `State the width of the part in ${here}.` }), fingerprint: null };
    const { open, closed, range } = measured;
    const length = (value: number) => units.text('length', value, { digits: 3 });
    const lines2 = [
      `The jaws are ${length(closed)} apart closed and ${length(open)} apart open, over the pinion\u2019s limits of ${degrees(range[0])}\u00b0 to ${degrees(range[1])}\u00b0; the part is ${length(width)} wide.`,
      'The library does not record how far a servo turns, so the pinion\u2019s limits are taken as the travel: keep them inside your servo\u2019s.',
    ];
    const working2 = { source: SOURCE_TRAVEL, steps: [
      `Gap between the jaws at each limit of the pinion: ${length(closed)} and ${length(open)}, each jaw taken as a box and held to its own slider travel.`,
      `The part, ${length(width)}, has to fit between them open (at most ${length(open)}) and be touched by both pads closed (at least ${length(closed)}).`,
    ] };
    const print = JSON.stringify([round(open), round(closed), round(width)]);
    if (!record.checked) return { judgement: say('not-checked', ['Not worked out yet.', ...lines2], { fix: `Check the grip in ${here}, to record it.`, working: working2 }), fingerprint: print };
    if (record.checked.travel !== print) {
      return { judgement: say('out-of-date', ['The jaws or the part\u2019s width changed since it was worked out.', ...lines2], { fix: `Check the grip again in ${here}.`, working: working2 }), fingerprint: print };
    }
    if (width > open) {
      return { judgement: say('fail', [`The part does not fit: it is ${length(width)} wide and the jaws open to ${length(open)}.`, ...lines2], {
        fix: 'Open the jaws wider: a larger turn on the pinion, a larger pinion radius or longer slider travel.', working: working2 }), fingerprint: print };
    }
    if (width < closed) {
      return { judgement: say('fail', [`The jaws do not reach it: the part is ${length(width)} wide and they close only to ${length(closed)}, so the pads never touch it.`, ...lines2], {
        fix: 'Close the jaws further: a larger turn on the pinion, a larger pinion radius or longer slider travel.', working: working2 }), fingerprint: print };
    }
    return { judgement: say('pass', [`The jaws open to ${length(open)} and close to ${length(closed)}, around the ${length(width)} part: it fits open and the jaws close on it, measured between the jaw bodies, not the pad faces.`, lines2[1]!], { working: working2 }), fingerprint: print };
  })();

  return { gripper, servo, candidates, requiredN, availableN, force: forceVerdict, travel: travelVerdict.judgement, fingerprint, travelFingerprint: travelVerdict.fingerprint };
}
