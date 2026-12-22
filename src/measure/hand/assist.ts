/* What a hand assist asks of the wearer and the parts: how far the wrist moves the cables, how hard it must work to
 * open the hand, what the springs pull at rest, and how hard every piece presses on the skin. Each figure comes with
 * the limit it is held to, where that limit comes from, and a plain pass or fail.
 *
 * Nothing here is powered. The wrist's own motion pulls the cables; a constant-force spring on each only keeps its
 * cable taut. When that cannot open the hand with a reasonable lift of the wrist, the figures say so and point to the
 * wrist motion sensors (Wrist control), which drive a gripper instead. No motor is added here. */

import { Vector3 } from 'three';
import { itemById } from '../../library/catalog';
import { DEFAULT_CABLE_FACTOR, DEFAULT_TERMINATION_SHARE } from '../../layout/cables';
import { WRIST_DEFAULTS } from '../../precision/wrist';
import { CABLE_ITEM_ID, cablePath, entryIndex, deviceLayout, KEEL, pathLength, poseAt, turns, type DeviceLayout, type RingPlace } from './device';
import { CLOSED_DEG, FINGERS, fingerNames, poseHand, toRadians, type Finger, type HandModel, type HandPose } from './handShape';
import { flexionJoints, MIDDLE_JOINT_MAX_DEG, MYO_WRIST_RANGE_DEG, WRIST_EXTENSION_MAX_DEG } from './myoJoints';
import { manifest } from './lifelike';
import { wristPullN } from './wristPull';
import { pieceClearance, skinClearance } from './skin';

export interface HandAssistSettings {
  /** The pull at a finger's middle ring that straightens it, N, measured with the wrist level: the stuck finger's stiffness alone, since the relaxed wrist's own pull is added from a table. A starting value until measured. */
  openPullN: number;
  /** The most the wearer can lift the hand at the wrist without strain, N·m. A starting value until measured. */
  wristEffortNm: number;
  /** How far the wearer raises the wrist comfortably, degrees above level. The hand must be open by then. */
  wristRaiseDeg: number;
  /** The constant-force spring on each cable, as a library item, or null for the one the design chooses. */
  springItemId: string | null;
  /** How many times a day the hand is opened and closed. */
  graspsPerDay: number;
}
export const ASSIST_DEFAULTS: HandAssistSettings = { openPullN: 1.2, wristEffortNm: 1, wristRaiseDeg: 35, springItemId: null, graspsPerDay: 100 };
/** What each setting may be. */
export const ASSIST_LIMITS = { openPullN: [0.2, 30], wristEffortNm: [0.1, 20], wristRaiseDeg: [5, 80], graspsPerDay: [1, 2000] } as const;

export function settingsProblem(settings: HandAssistSettings): string | null {
  const outside = (value: number, [low, high]: readonly [number, number]) => !Number.isFinite(value) || value < low || value > high;
  if (outside(settings.openPullN, ASSIST_LIMITS.openPullN)) return `The pull that straightens a finger is ${ASSIST_LIMITS.openPullN[0]} to ${ASSIST_LIMITS.openPullN[1]} N.`;
  if (outside(settings.wristEffortNm, ASSIST_LIMITS.wristEffortNm)) return `The wrist's comfortable lift is ${ASSIST_LIMITS.wristEffortNm[0]} to ${ASSIST_LIMITS.wristEffortNm[1]} N·m.`;
  if (outside(settings.wristRaiseDeg, ASSIST_LIMITS.wristRaiseDeg)) return `How far the wrist rises is ${ASSIST_LIMITS.wristRaiseDeg[0]}° to ${ASSIST_LIMITS.wristRaiseDeg[1]}°.`;
  if (outside(settings.graspsPerDay, ASSIST_LIMITS.graspsPerDay) || !Number.isInteger(settings.graspsPerDay)) return `Grasps a day is a whole number from ${ASSIST_LIMITS.graspsPerDay[0]} to ${ASSIST_LIMITS.graspsPerDay[1]}.`;
  if (settings.springItemId !== null && !SPRINGS.some(spring => spring.itemId === settings.springItemId)) return 'Choose one of the listed springs.';
  return null;
}

/** The constant-force springs the library has, as their maker rates them. */
export const SPRINGS = [
  { itemId: 'constant-force-1845n1', forceN: 0.89, cycles: 13000, coil: { outsideMm: 12.7, insideMm: 8.89, widthMm: 6.35 } },
  { itemId: 'constant-force-1845n2', forceN: 1.78, cycles: 13000, coil: { outsideMm: 14.27, insideMm: 10.16, widthMm: 6.35 } },
  { itemId: 'constant-force-1845n4', forceN: 3.56, cycles: 13000, coil: { outsideMm: 15.88, insideMm: 12.7, widthMm: 7.92 } },
] as const;
export type Spring = typeof SPRINGS[number];
/** The housing is drawn for the largest coil, so any of them fits it. */
export const HOUSING_COIL = SPRINGS.at(-1)!.coil;

/** Limits for a worn orthosis, as Brand and Hollister give them and Punsola-Izard et al. quote them. */
export const SKIN = {
  /** Pressure on the skin for an orthosis worn under 8 hours, and for longer: 50 and 33 mmHg. */
  shortMmHg: 50, longMmHg: 33,
  /** The most a finger should be pulled by an orthosis all the time: 200 g. */
  fingerN: 0.2 * 9.80665,
  source: 'Brand and Hollister, Clinical Mechanics of the Hand, 3rd ed., 1999, as quoted by Punsola-Izard et al., J Clin Med 2023;12(8):2855',
  url: 'https://doi.org/10.3390/jcm12082855',
} as const;
export const KPA_PER_MMHG = 0.133322;
export const mmHg = (kPa: number) => kPa / KPA_PER_MMHG;
/** Cable on the eyelets, the tongues and the channel. The library's figure for this cable on steel; on printed parts
 * and a lining with a PTFE strip under the cable it should be near it, but it is not measured. */
export const FRICTION = 0.1;
/** The pull that starts to open a closed finger, against the pull that straightens it: assumed, it grows as it opens. */
export const PULL_AT_CLOSED = 0.5;

/** A figure and whether it is within its limit. */
export interface Check {
  id: string;
  /** What is checked, in a few words. */
  label: string;
  pass: boolean;
  /** The figure, its limit and what follows, in a sentence. */
  text: string;
  /** Where the limit comes from, or that it is assumed. */
  basis: string;
}

export interface FingerFigures {
  finger: Finger;
  /** How much cable the finger takes up as it straightens, mm. */
  travelMm: number;
  /** The wrist angle by which it is fully open, rad, or null if it is not by 80°. */
  openAtRad: number | null;
  /** The wrist's leverage on this cable, mm, and the cable per degree of wrist, at the wrist level. */
  leverMm: number; perDegreeMm: number;
  /** The cable from the tie on the middle ring to its spring, laid out on the hand closed with the wrist down, and to cut. */
  lengthMm: number; cutMm: number;
  /** Tension at the spring end of the cable while the finger is pulled open, at the worst point, N. */
  openTensionN: number;
  /** The most the relaxed wrist itself pulls this finger shut while it is pulled open, N at the middle ring: the cable
   * has to beat it on top of the stuck finger's own stiffness. */
  wristPullN: number;
  /** Skin pressure while the hand is pulled open, kPa: the middle ring, the first ring, the knuckle tongues. */
  opening: { anchorKPa: number; guideKPa: number; knuckleKPa: number; middleKnuckleKPa: number };
  /** The pull on the finger from its spring alone, N: what it applies taking up slack, friction against it, and the
   * most it resists the finger closing further, friction with it. */
  steadyN: [number, number];
}

/** A spring against the limits at rest: the most it pulls a finger, N, and presses the skin under a middle ring, kPa. */
export interface SpringAtRest {
  spring: Spring;
  restN: number; restKPa: number;
  fingerOk: boolean; closedOk: boolean; skinOk: boolean; fits: boolean;
}

export interface AssistFigures {
  layout: DeviceLayout;
  fingers: FingerFigures[];
  spring: Spring;
  /** Whether the design chose the spring, rather than the user. */
  chosen: boolean;
  /** Every spring the library has against the limits at rest, in the order of SPRINGS. */
  springs: SpringAtRest[];
  /** Cable per degree of wrist, mm, least and most over the fingers. */
  perDegreeMm: [number, number];
  /** The wrist angle by which the whole hand is open, rad, or null. */
  openAtRad: number | null;
  /** The most the wrist must lift while opening the hand, N·m. */
  wristTorqueNm: number;
  /** The total pull the housing passes to the cuff while opening, N, and the press of the back-of-hand piece, kPa. */
  cuffPullN: number; handPieceKPa: number;
  /** Months a spring lasts at the grasps a day given. */
  springMonths: number;
  checks: Check[];
  /** Whether the wrist alone cannot open the hand without strain: the motion sensors are the other way. */
  needsSensors: boolean;
}

/** Tables of the two parts of a cable that move: the finger end by closure, and across the wrist by angle. */
export interface CableTables {
  /** Closures 0 to 1, and the cable from the tie to where it enters the hand piece at each. */
  closures: number[]; fingerMm: Record<Finger, number[]>;
  /** Wrist angles in degrees, and the cable across the wrist at each. */
  degrees: number[]; wristMm: Record<Finger, number[]>;
  /** The cable's length as cut, taut at the closing angle with the finger closed: of the two moving parts. */
  tautMm: Record<Finger, number>;
}

const span = (points: readonly Vector3[], from: number, to: number) => pathLength(points.slice(from, to + 1));

export function cableTables(layout: DeviceLayout): CableTables {
  const { model } = layout;
  const closures = Array.from({ length: 41 }, (_, i) => i / 40);
  const degrees = Array.from({ length: 141 }, (_, i) => i - 60);
  const fingerMm = Object.fromEntries(FINGERS.map(finger => [finger, closures.map(closure => {
    const { points } = cablePath(layout, finger, poseHand(model, poseAt(model, 0, closure)));
    return span(points, 0, entryIndex(layout, points));
  })])) as Record<Finger, number[]>;
  const wristMm = Object.fromEntries(FINGERS.map(finger => [finger, degrees.map(degree => {
    const { points, leavesHandAt } = cablePath(layout, finger, poseHand(model, poseAt(model, toRadians(degree), 1)));
    return points[leavesHandAt]!.distanceTo(points[leavesHandAt + 1]!);
  })])) as Record<Finger, number[]>;
  const close = WRIST_DEFAULTS.closeBelowRad * 180 / Math.PI;
  const tautMm = Object.fromEntries(FINGERS.map(finger => [finger, fingerMm[finger].at(-1)! + lookup(degrees, wristMm[finger], close)])) as Record<Finger, number>;
  return { closures, fingerMm, degrees, wristMm, tautMm };
}

/** Linear between the table's points, held at its ends. */
function lookup(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs.at(-1)!) return ys.at(-1)!;
  const i = xs.findIndex(value => value >= x);
  const share = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!);
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * share;
}

/** How far a finger can close with the wrist at `wristRad`, its cable taut: 1 is as closed as it rests. */
export function closureAt(tables: CableTables, finger: Finger, wristRad: number): number {
  const ends = tables.fingerMm[finger];
  const left = tables.tautMm[finger] - lookup(tables.degrees, tables.wristMm[finger], wristRad * 180 / Math.PI);
  // The finger end shortens as it opens: find the closure whose length is what the wrist leaves it.
  if (left >= ends.at(-1)!) return 1;
  if (left <= ends[0]!) return 0;
  return lookup(ends, tables.closures, left);
}

/** How much cable the spring has taken up, mm: what the wrist and fingers leave slack. */
export function slackAt(tables: CableTables, finger: Finger, wristRad: number, closure: number): number {
  return Math.max(0, tables.tautMm[finger] - lookup(tables.degrees, tables.wristMm[finger], wristRad * 180 / Math.PI) - lookup(tables.closures, tables.fingerMm[finger], closure));
}

/** The wrist angle at which a finger is fully open, rad, or null if it is not by the table's last angle. */
function openAt(tables: CableTables, finger: Finger): number | null {
  const degree = tables.degrees.find(value => closureAt(tables, finger, toRadians(value)) <= 1e-6);
  if (degree === undefined) return null;
  // Between the last angle it was still closing and this one.
  let low = toRadians(degree - 1), high = toRadians(degree);
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2;
    if (closureAt(tables, finger, middle) > 1e-6) low = middle; else high = middle;
  }
  return high;
}

const projected = (ring: RingPlace) => ring.lengthMm * ring.skinMm;
const kPa = (newtons: number, mm2: number) => newtons / mm2 * 1000;

/** Work out every figure for a layout and settings. */
export function assistFigures(layout: DeviceLayout, settings: HandAssistSettings, tables = cableTables(layout)): AssistFigures {
  const { model } = layout;
  const close = WRIST_DEFAULTS.closeBelowRad, openLimit = toRadians(settings.wristRaiseDeg);
  const ring = (finger: Finger, role: 'guide' | 'anchor') => layout.rings.find(item => item.digit === finger && item.role === role)!;
  const axisPoint = model.wristAxis;

  let torque = 0, cuffPull = 0, handForce = 0;
  const fingers = FINGERS.map((finger): FingerFigures => {
    const anchor = ring(finger, 'anchor'), guide = ring(finger, 'guide');
    const first = model.fingers[finger].segments[0];
    let openTension = 0, wristPull = 0, guideKPa = 0, knuckleKPa = 0, middleKnuckleKPa = 0, moment = 0, onHand = 0;
    // Pull it open in steps, the wrist at the angle that leaves it at each closure, the pull growing as it opens.
    for (let step = 0; step <= 20; step++) {
      const closure = 1 - step / 20;
      const wristRad = wristFor(tables, finger, closure, close);
      const path = cablePath(layout, finger, poseHand(model, poseAt(model, wristRad, closure)));
      // The pull that opens the stuck finger, and the pull of the raised wrist that shuts it, together.
      const raised = wristPullN(layout, finger, wristRad * 180 / Math.PI);
      wristPull = Math.max(wristPull, raised);
      const pull = settings.openPullN * (PULL_AT_CLOSED + (1 - PULL_AT_CLOSED) * (1 - closure)) + raised;
      // The tension grows from the tie toward the spring by the friction at every bend.
      const tension = [pull];
      for (const bend of turns(path.points)) tension.push(tension.at(-1)! * Math.exp(FRICTION * bend));
      openTension = Math.max(openTension, tension.at(-1)!);
      const { points } = path, pulled = (at: number) => points[at + 1]!.clone().sub(points[at]!).normalize().multiplyScalar(tension[at]!);
      // What the first ring's eyelet takes from the cable bending through it.
      guideKPa = Math.max(guideKPa, kPa(pulled(path.guideAt).sub(pulled(path.guideAt - 1)).length(), projected(guide)));
      // Over a knuckle, a cable lying on its tongue presses by its tension over the joint's radius and the tongue's width.
      const entry = entryIndex(layout, points);
      if (path.wrapRad[1] > 0) middleKnuckleKPa = Math.max(middleKnuckleKPa, kPa(tension[path.guideAt - 1]!, layout.knuckleMm[finger][1] * first.widthMm));
      if (path.wrapRad[0] > 0) knuckleKPa = Math.max(knuckleKPa, kPa(tension[entry - 1]!, layout.knuckleMm[finger][0] * first.widthMm));
      // The cable across the wrist pulls the hand toward bending down: the wrist lifts against that.
      const leaves = path.leavesHandAt, across = pulled(leaves);
      moment = Math.max(moment, Math.abs(new Vector3().crossVectors(points[leaves]!.clone().sub(axisPoint), across).y) / 1000);
      // The hand piece holds the cable between where it enters and where it leaves.
      onHand = Math.max(onHand, across.clone().sub(pulled(entry - 1)).length());
    }
    torque += moment;
    cuffPull += openTension;
    handForce += onHand;
    const path = cablePath(layout, finger, poseHand(model, poseAt(model, 0, 1)));
    const lever = leverOf(path.points[path.leavesHandAt]!, path.points[path.leavesHandAt + 1]!, axisPoint);
    const perDegreeMm = lookup(tables.degrees, tables.wristMm[finger], 0.5) - lookup(tables.degrees, tables.wristMm[finger], -0.5);
    const travelMm = tables.fingerMm[finger].at(-1)! - tables.fingerMm[finger][0]!;
    const lengthMm = pathLength(cablePath(layout, finger, poseHand(model, poseAt(model, close, 1))).points);
    const steadyFactor = frictionAt(layout, finger, poseAt(model, close, 1));
    return {
      finger, travelMm, openAtRad: openAt(tables, finger), leverMm: lever, perDegreeMm, lengthMm, cutMm: lengthMm + 2 * SPLICE_MM,
      openTensionN: openTension, wristPullN: wristPull,
      opening: { anchorKPa: kPa(settings.openPullN + wristPull, projected(anchor)), guideKPa, knuckleKPa, middleKnuckleKPa },
      steadyN: [1 / steadyFactor, steadyFactor],
    };
  });
  // The pull at rest scales with the spring: work it out per newton, then choose.
  // The strongest spring whose pull at rest the finger takes: it keeps the cables tautest.
  const springs = SPRINGS.map((spring): SpringAtRest => {
    const restN = Math.max(...fingers.map(item => item.steadyN[0] * spring.forceN));
    const restKPa = Math.max(...fingers.map(item => kPa(item.steadyN[0] * spring.forceN, projected(ring(item.finger, 'anchor')))));
    const fingerOk = restN <= SKIN.fingerN + 1e-9, closedOk = restN <= PULL_AT_CLOSED * settings.openPullN + 1e-9, skinOk = restKPa <= SKIN.longMmHg * KPA_PER_MMHG;
    return { spring, restN, restKPa, fingerOk, closedOk, skinOk, fits: fingerOk && closedOk && skinOk };
  });
  const chosen = settings.springItemId === null;
  const spring = chosen ? [...springs].reverse().find(item => item.fits)?.spring ?? SPRINGS[0] : SPRINGS.find(item => item.itemId === settings.springItemId)!;
  fingers.forEach(item => { item.steadyN = [item.steadyN[0] * spring.forceN, item.steadyN[1] * spring.forceN]; });

  const openAtRad = fingers.some(item => item.openAtRad === null) ? null : Math.max(...fingers.map(item => item.openAtRad!));
  const handArea = layout.handPiece.lengthMm * Math.PI * (layout.handPiece.oval.halfWidth + layout.handPiece.oval.halfDepth) / 2;
  const figures: AssistFigures = {
    layout, fingers, spring, chosen, springs,
    perDegreeMm: [Math.min(...fingers.map(item => item.perDegreeMm)), Math.max(...fingers.map(item => item.perDegreeMm))],
    openAtRad, wristTorqueNm: torque, cuffPullN: cuffPull, handPieceKPa: kPa(handForce, handArea),
    springMonths: spring.cycles / settings.graspsPerDay / 30.4,
    checks: [], needsSensors: false,
  };
  figures.checks = checksOf(figures, settings, openLimit);
  // Too much effort is what the wrist alone cannot get past; too little reach a deeper keel or a higher raise can.
  figures.needsSensors = !figures.checks.find(check => check.id === 'wrist-effort')!.pass;
  return figures;
}

/** Splices at each end: the cable to add to the path. */
const SPLICE_MM = 40;

/** The wrist angle that leaves a finger at `closure`, its cable taut. */
function wristFor(tables: CableTables, finger: Finger, closure: number, close: number): number {
  let low = close, high = toRadians(tables.degrees.at(-1)!);
  for (let i = 0; i < 40; i++) {
    const middle = (low + high) / 2;
    if (closureAt(tables, finger, middle) > closure) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/** How much the cable's friction multiplies a pull from one end to the other at a pose. */
function frictionAt(layout: DeviceLayout, finger: Finger, pose: HandPose): number {
  const { points } = cablePath(layout, finger, poseHand(layout.model, pose));
  return Math.exp(FRICTION * turns(points).reduce((sum, bend) => sum + bend, 0));
}

/** How far the line from `from` to `to` passes from the wrist's axis, which runs along y through `axis`, mm. */
function leverOf(from: Vector3, to: Vector3, axis: Vector3): number {
  const direction = to.clone().sub(from).setY(0).normalize(), offset = from.clone().sub(axis).setY(0);
  return Math.abs(offset.x * direction.z - offset.z * direction.x);
}

const fixed = (value: number, digits = 1) => value.toFixed(digits);
const pressure = (value: number) => `${fixed(mmHg(value), 0)} mmHg (${fixed(value)} kPa)`;
const angle = (rad: number, digits = 0) => `${rad >= 0 ? '+' : '−'}${Math.abs(rad * 180 / Math.PI).toFixed(digits)}°`;

function checksOf(figures: AssistFigures, settings: HandAssistSettings, openLimit: number): Check[] {
  const { fingers, spring } = figures;
  const worst = <K extends keyof FingerFigures['opening']>(key: K) => fingers.reduce((best, item) => item.opening[key] > best.opening[key] ? item : best);
  const short = SKIN.shortMmHg * KPA_PER_MMHG, long = SKIN.longMmHg * KPA_PER_MMHG;
  const brand = `${SKIN.source}.`;
  const press = (id: string, label: string, key: keyof FingerFigures['opening'], where: string): Check => {
    const item = worst(key), value = item.opening[key];
    return {
      id, label, pass: value <= short + 1e-9, basis: brand,
      text: value === 0 ? `The cable does not lie on ${where} at any point while the hand opens.`
        : `${pressure(value)} on ${where} of the ${fingerNames[item.finger].toLowerCase()}, for the seconds the hand is pulled open. The limit for an orthosis worn under 8 hours is ${SKIN.shortMmHg} mmHg.`,
    };
  };
  const anchor = press('anchor-pressure', 'Skin under the middle rings', 'anchorKPa', 'the skin under the middle ring');
  if (!anchor.pass) {
    const item = worst('anchorKPa');
    const most = short / item.opening.anchorKPa * (settings.openPullN + item.wristPullN) - item.wristPullN;
    anchor.text += ` Rings this size can take a pull of up to ${fixed(most)} N.`;
  }
  const steadyMost = Math.max(...fingers.map(item => item.steadyN[0])), resists = Math.max(...fingers.map(item => item.steadyN[1]));
  const steadyPress = Math.max(...fingers.map(item => {
    const ring = figures.layout.rings.find(place => place.digit === item.finger && place.role === 'anchor')!;
    return kPa(item.steadyN[0], projected(ring));
  }));
  const open = figures.openAtRad;
  const effort = figures.wristTorqueNm;
  const cable = itemById(CABLE_ITEM_ID)!;
  const breaking = cable.ratings.find(rating => rating.quantity === 'axialN')!.limit;
  const allowed = breaking * DEFAULT_TERMINATION_SHARE / DEFAULT_CABLE_FACTOR;
  const tension = Math.max(...fingers.map(item => item.openTensionN));
  const close = (rad: number) => angle(rad) === angle(openLimit) && Math.abs(rad - openLimit) > 1e-9;
  return [
    {
      // Whole degrees, unless that would show the two the same.
      id: 'wrist-reach', label: 'Wrist up opens the hand', pass: open !== null && open <= openLimit + 1e-9,
      basis: `Your figure for how far the wrist rises comfortably, ${angle(openLimit)}: daily tasks use about 30° (Palmer et al., J Hand Surg 1985) to 60° (Ryu et al., J Hand Surg 1991) of wrist extension. Closed by ${angle(WRIST_DEFAULTS.closeBelowRad)}, as the wrist rule closes.`,
      text: open === null ? 'Even with the wrist raised 80° the fingers are not fully open: the cable has too little leverage at the wrist.'
        : `The hand is fully open by ${angle(open, close(open) ? 1 : 0)} and fully closed by ${angle(WRIST_DEFAULTS.closeBelowRad)}, with ${fixed(figures.perDegreeMm[0], 2)} to ${fixed(figures.perDegreeMm[1], 2)} mm of cable per degree of wrist.${open > openLimit ? ` That is past the ${angle(openLimit, close(open) ? 1 : 0)} the wrist rises comfortably: raise the wrist further, or ask a clinician whether it can.` : ''}${figures.layout.handPiece.keel.heightMm > 7 ? ` A keel ${fixed(figures.layout.handPiece.keel.heightMm, 0)} mm deep under the heel of the hand holds the cables off the wrist for that.` : ''}`,
    },
    {
      id: 'wrist-effort', label: 'Wrist effort to open', pass: effort <= settings.wristEffortNm + 1e-9,
      basis: `Your figure for what the wrist lifts comfortably, ${fixed(settings.wristEffortNm)} N·m. Measure it: a spring scale at the knuckles, pulled up as the wrist lifts.`,
      text: `Opening all four fingers takes ${fixed(effort, 2)} N·m at the wrist, against ${fixed(settings.wristEffortNm, 2)} N·m it can lift comfortably. That counts the relaxed wrist’s own pull shutting the fingers as it rises, up to ${fixed(Math.max(...fingers.map(item => item.wristPullN)), 2)} N on the ${fingerNames[fingers.reduce((best, item) => item.wristPullN > best.wristPullN ? item : best).finger].toLowerCase()}.${effort > settings.wristEffortNm ? ' The wrist alone cannot open this hand without strain: use the wrist motion sensors in Wrist control, which drive a gripper instead.' : ''}`,
    },
    {
      id: 'cable-strength', label: 'Cable strength', pass: tension <= allowed,
      basis: `The cable's minimum breaking strength, ${fixed(breaking, 0)} N, with spliced ends at ${DEFAULT_TERMINATION_SHARE * 100}% and a design factor of ${DEFAULT_CABLE_FACTOR}.`,
      text: `The most tension in a cable is ${fixed(tension, 2)} N, while the hand is pulled open, against ${fixed(allowed, 0)} N allowed.`,
    },
    anchor,
    press('guide-pressure', 'Skin under the first rings', 'guideKPa', 'the skin under the first ring'),
    press('knuckle-pressure', 'Knuckles, under the tongues', 'knuckleKPa', 'the knuckle, under the lining’s tongue,'),
    press('middle-knuckle-pressure', 'Middle knuckles, under the tongues', 'middleKnuckleKPa', 'the middle knuckle, under the lining’s tongue,'),
    {
      id: 'hand-piece-pressure', label: 'Skin under the hand piece', pass: figures.handPieceKPa <= short + 1e-9,
      basis: `${brand} An average over the lining, so a screening figure only.`,
      text: `About ${pressure(figures.handPieceKPa)} on average under the back-of-hand lining while the hand opens, against ${SKIN.shortMmHg} mmHg.`,
    },
    {
      id: 'finger-force', label: 'Pull on a finger at rest', pass: steadyMost <= SKIN.fingerN + 1e-9,
      basis: `${brand} It gives 100 to 200 g as the steady pull on a finger.`,
      text: `The spring pulls a finger with up to ${fixed(steadyMost, 2)} N all the time it is worn, against ${fixed(SKIN.fingerN, 2)} N (200 g). Through the friction of the guides it resists a finger closing further with up to ${fixed(resists, 2)} N.`,
    },
    {
      id: 'rests-closed', label: 'Springs alone keep it closed', pass: steadyMost <= PULL_AT_CLOSED * settings.openPullN + 1e-9,
      basis: `Assumed: a closed finger starts to open at about half the pull that straightens it, ${fixed(PULL_AT_CLOSED * settings.openPullN, 2)} N here.`,
      text: steadyMost <= PULL_AT_CLOSED * settings.openPullN ? `At up to ${fixed(steadyMost, 2)} N the springs only keep the cables taut: the hand stays as the wrist sets it.`
        : `At up to ${fixed(steadyMost, 2)} N the springs could start to open the hand by themselves. Choose a lighter spring.`,
    },
    {
      id: 'steady-pressure', label: 'Skin at rest', pass: steadyPress <= long + 1e-9,
      basis: `${brand} The limit for wearing it longer than 8 hours.`,
      text: `The springs alone press up to ${pressure(steadyPress)} under a middle ring, against ${SKIN.longMmHg} mmHg for all-day wear.`,
    },
    jointRangeCheck(settings),
    skinCheck(figures, openLimit),
    {
      id: 'spring-travel', label: 'Spring travel', pass: figures.layout.housing.travelMm + spring.coil.outsideMm * 1.5 <= 610,
      basis: 'The maker’s extended length, 610 mm, less 1½ coils left wound.',
      text: `Each coil travels up to ${fixed(figures.layout.housing.travelMm, 0)} mm in its housing, of its 610 mm strip. It lasts ${spring.cycles.toLocaleString('en-US')} cycles: about ${fixed(figures.springMonths, 0)} months at ${settings.graspsPerDay} grasps a day.`,
    },
  ];
}


/** The pose a stuck hand is drawn in and the wrist the wearer raises to, against what joints and wrists do. The drawn pose
 * against MyoHand's finger ranges is held by lifelike.test.ts; only the wrist raise is a setting that can leave its range. */
function jointRangeCheck(settings: HandAssistSettings): Check {
  const raise = settings.wristRaiseDeg, widest = Math.max(...FINGERS.map(finger => flexionJoints(finger)[1].flexDeg));
  const pass = raise <= WRIST_EXTENSION_MAX_DEG;
  return {
    id: 'joint-ranges', label: 'Joints stay in their range', pass,
    basis: `MyoHand's finger joint ranges (MyoHub/myo_sim, Apache-2.0; commit ${manifest.sources.myoHand!.commit.slice(0, 7)}), with the middle joint's widened to ${MIDDLE_JOINT_MAX_DEG}° and the wrist's to ${WRIST_EXTENSION_MAX_DEG}° up, as the American Academy of Orthopaedic Surgeons' joint motion chart gives them (Green and Heckman, 1994).`,
    text: !pass ? `Past what a hand can do: the wrist is raised ${raise}° but a wrist goes ${WRIST_EXTENSION_MAX_DEG}° up at most.`
      : `A stuck hand is drawn closed ${CLOSED_DEG.mcp}° at the knuckle, ${CLOSED_DEG.pip}° at the middle joint and ${CLOSED_DEG.dip}° at the end joint, inside what MyoHand's joints bend (the middle joint up to ${widest.toFixed(0)}°), and the wrist rises ${raise}° of the ${WRIST_EXTENSION_MAX_DEG}° it goes.${raise > MYO_WRIST_RANGE_DEG ? ` MyoHand's own wrist stops at ${MYO_WRIST_RANGE_DEG}°, so past that the wrist's pull on the fingers is held at its ${MYO_WRIST_RANGE_DEG}° figure and may be undercounted.` : ''}`,
  };
}

/** The cable and every lining against the skin of the lifelike hand over every pose of the grab. */
function skinCheck(figures: AssistFigures, openLimit: number): Check {
  const { finger, clearMm } = skinClearance(figures.layout, openLimit);
  const pieces = pieceClearance(figures.layout), tightest = pieces[0]!;
  const pass = clearMm >= -SKIN_TOLERANCE_MM && tightest.clearMm >= -SKIN_TOLERANCE_MM;
  return {
    id: 'nothing-through-skin', label: 'Nothing passes through the skin', pass,
    basis: 'The skin is the lifelike hand’s (MakeHuman’s base mesh, CC0), cut across each finger bone and across the palm. Each ring’s lining and the back-of-hand lining are made to lie on it, and the cable lies on a tongue above it. The cup and the table are checked in the cup grab, where each bone stays clear of both.',
    text: !pass && tightest.clearMm < -SKIN_TOLERANCE_MM ? `The skin passes ${fixed(-tightest.clearMm, 1)} mm into the ${tightest.piece === 'hand' ? 'back-of-hand lining' : 'lining of a ring'}. Make that piece larger.`
      : pass ? `Over every pose from the wrist at rest to raised, the cable stays ${fixed(Math.max(0, clearMm), 1)} mm or more outside the skin of every finger, and every lining lies on the skin without passing into it.`
      : `The ${fingerNames[finger].toLowerCase()}’s cable passes ${fixed(-clearMm, 1)} mm into the skin at some pose. Make the rings and tongues stand further off the finger.`,
  };
}
/** Less than this into the skin is the cable pressing the skin, not passing through it: the skin gives that much. */
const SKIN_TOLERANCE_MM = 0.5;

/** The lowest keel that lets the wrist open every finger by the raise given, mm, or the highest there is. */
export function keelFor(model: HandModel, cuff: Parameters<typeof deviceLayout>[1], coil: DeviceLayout['coil'], cableMm: number, raiseRad: number): number {
  const close = WRIST_DEFAULTS.closeBelowRad;
  const across = (layout: DeviceLayout, finger: Finger, wristRad: number) => {
    const { points, leavesHandAt } = cablePath(layout, finger, poseHand(model, poseAt(model, wristRad, 1)));
    return points[leavesHandAt]!.distanceTo(points[leavesHandAt + 1]!);
  };
  const fingerEnd = (layout: DeviceLayout, finger: Finger, closure: number) => {
    const { points } = cablePath(layout, finger, poseHand(model, poseAt(model, 0, closure)));
    return span(points, 0, entryIndex(layout, points));
  };
  const enough = (keelMm: number) => {
    const layout = deviceLayout(model, cuff, coil, cableMm, keelMm);
    return FINGERS.every(finger => across(layout, finger, raiseRad) - across(layout, finger, close) >= fingerEnd(layout, finger, 1) - fingerEnd(layout, finger, 0));
  };
  if (enough(0)) return 0;
  if (!enough(KEEL.mostMm)) return KEEL.mostMm;
  let low = 0, high: number = KEEL.mostMm;
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2;
    if (enough(middle)) high = middle; else low = middle;
  }
  return Math.ceil(high * 2) / 2;
}

/** The layout and figures for a hand and cuff. */
export function assistLayout(model: HandModel, cuff: Parameters<typeof deviceLayout>[1], settings: HandAssistSettings): DeviceLayout {
  const cable = itemById(CABLE_ITEM_ID)!.cable!;
  const keelMm = keelFor(model, cuff, HOUSING_COIL, cable.diameterMm, toRadians(settings.wristRaiseDeg));
  return deviceLayout(model, cuff, HOUSING_COIL, cable.diameterMm, keelMm);
}

export function handAssist(model: HandModel, cuff: Parameters<typeof deviceLayout>[1], settings: HandAssistSettings) {
  const layout = assistLayout(model, cuff, settings);
  const tables = cableTables(layout);
  return { layout, tables, figures: assistFigures(layout, settings, tables) };
}
