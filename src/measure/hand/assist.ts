/* What a hand assist asks of the wearer and the parts: whether the springs open the hand, how hard the wearer works to
 * close it against them, what they pull at rest, and how hard every piece presses on the skin. Each figure comes with
 * the limit it is held to, where that limit comes from, and a plain pass or fail.
 *
 * Nothing here is powered: no motor, no battery, no sensor. A constant-force spring on each cable pulls it back toward
 * the elbow through a pulley, which straightens the finger; the wearer closes the hand by gripping against the springs, and letting go
 * lets them open it again. When the springs cannot do that within the skin's and the finger's limits, the figures say
 * by how much. */

import { Vector3 } from 'three';
import { itemById } from '../../library/catalog';
import { DEFAULT_CABLE_FACTOR, DEFAULT_TERMINATION_SHARE, PULLEY_EFFICIENCY } from '../../layout/cables';
import { typedText } from '../../units/typedFigure';
import {
  backClearance, BRIDGE, CABLE_ITEM_ID, cablePath, deviceLayout, leversMm, pathLength, poseAt, PULLEY, returnLegMm, SHEAVE, SHELL_EDGE_DEG, strapInPalmMm, thumbStrap, turns,
  WRIST_DOWN_DEG, WRIST_LOWEST_DEG, wristClearance,
  type CablePath, type DeviceLayout, type RingPlace, type WornCuff,
} from './device';
import { CLOSED_DEG, FINGERS, fingerNames, poseHand, toRadians, type Finger, type HandModel } from './handShape';
import { flexionJoints, MIDDLE_JOINT_MAX_DEG, MYO_WRIST_RANGE_DEG, WRIST_EXTENSION_MAX_DEG } from './myoJoints';
import { manifest } from './lifelike';
import { wristTorqueNm } from './wristPull';
import { skinClearance } from './skin';

export interface HandAssistSettings {
  /** The torque that holds a stuck finger's knuckle straight, N·m, measured with the wrist level: the finger's own
   * stiffness alone, since the relaxed wrist's own pull is added from a table. A starting value until measured. */
  stiffnessNm: number;
  /** The most the wearer can pull a finger closed at its middle ring without strain, N. A starting value until measured. */
  gripN: number;
  /** How far the wearer raises the wrist in use, degrees above level, as when reaching for a cup. The springs must hold
   * the hand open up to here. */
  wristRaiseDeg: number;
  /** The constant-force spring on each cable, as a library item, or null for the one the design chooses. */
  springItemId: string | null;
  /** How many times a day the hand is opened and closed. */
  graspsPerDay: number;
}
/** Where the starting stiffness comes from, for the readout to say. The four fingers' knuckles were measured together;
 * read from the figure and split evenly, each finger's is about this. */
export const STARTING_STIFFNESS = {
  nm: 0.03,
  source: 'a relaxed stroke hand’s: about 0.03 N·m at each knuckle with the wrist level and the knuckles straight (Binder-Markey, Murray and Dewald, Frontiers in Neurology 2021, figure 3A)',
} as const;
export const ASSIST_DEFAULTS: HandAssistSettings = { stiffnessNm: STARTING_STIFFNESS.nm, gripN: 3, wristRaiseDeg: 20, springItemId: null, graspsPerDay: 100 };
/** What each setting may be. A severely spastic index knuckle measures about 0.55 N·m (Shi et al., Front Bioeng
 * Biotechnol 2020), inside the stiffness's range. */
export const ASSIST_LIMITS = { stiffnessNm: [0.001, 1], gripN: [0.2, 50], wristRaiseDeg: [0, 80], graspsPerDay: [1, 2000] } as const;

export function settingsProblem(settings: HandAssistSettings): string | null {
  const outside = (value: number, [low, high]: readonly [number, number]) => !Number.isFinite(value) || value < low || value > high;
  if (outside(settings.stiffnessNm, ASSIST_LIMITS.stiffnessNm)) return `A finger’s stiffness at its knuckle is ${ASSIST_LIMITS.stiffnessNm[0]} to ${ASSIST_LIMITS.stiffnessNm[1]} N·m.`;
  if (outside(settings.gripN, ASSIST_LIMITS.gripN)) return `The wearer’s grip at a middle ring is ${ASSIST_LIMITS.gripN[0]} to ${ASSIST_LIMITS.gripN[1]} N.`;
  if (outside(settings.wristRaiseDeg, ASSIST_LIMITS.wristRaiseDeg)) return `How far the wrist rises is ${ASSIST_LIMITS.wristRaiseDeg[0]}° to ${ASSIST_LIMITS.wristRaiseDeg[1]}°.`;
  if (outside(settings.graspsPerDay, ASSIST_LIMITS.graspsPerDay) || !Number.isInteger(settings.graspsPerDay)) return `Grasps a day is a whole number from ${ASSIST_LIMITS.graspsPerDay[0]} to ${ASSIST_LIMITS.graspsPerDay[1]}.`;
  if (settings.springItemId !== null && !SPRINGS.some(spring => spring.itemId === settings.springItemId)) return 'Choose one of the listed springs.';
  return null;
}

/** The constant-force springs the library has, as their maker rates them, lightest first. */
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
/** Cable sliding where it bends with no pulley under it, as on the tongues and into the channel. The library's figure
 * for this cable on steel; on printed parts and a lining with a PTFE strip under the cable it should be near it,
 * but it is not measured. */
export const FRICTION = 0.1;
/** The share of a spring's pull on its cable: the cable runs round the pulley the spring pulls and back to the end
 * wall, so the two legs share it. The bearing takes a little from whichever leg the cable runs toward: while the
 * spring draws the cable in, the leg held at the end wall pulls `1 / η` times the finger's, and while the wearer draws
 * it out, `η` times. */
export const PULLEY_SHARE = {
  in: PULLEY_EFFICIENCY.bearing / (1 + PULLEY_EFFICIENCY.bearing),
  out: 1 / (1 + PULLEY_EFFICIENCY.bearing),
} as const;
/** The torque that starts to open a closed finger, against the one that holds it straight: assumed, it grows as it
 * opens. */
export const PULL_AT_CLOSED = 0.5;
/** The least room the cables leave over the back of the wrist, mm, with the wrist bent down as far as it goes in use. */
export const WRIST_CLEAR_MM = 2;
/** A cable's minimum breaking load, N, and the most tension it is allowed: what its spliced ends keep of that, over the
 * cable design factor. */
export const CABLE_BREAKING_N = itemById(CABLE_ITEM_ID)!.ratings.find(rating => rating.quantity === 'axialN')!.limit;
export const CABLE_ALLOWED_N = CABLE_BREAKING_N * DEFAULT_TERMINATION_SHARE / DEFAULT_CABLE_FACTOR;

/** A figure and whether it is within its limit. */
export interface Check {
  id: string;
  /** What is checked, in a few words. */
  label: string;
  pass: boolean;
  /** The figure, its limit and what follows, in a sentence. */
  text: string;
  /** The sentence as an arm assist's design code reads it, where `text` gives a typed figure to more places than the code
   * has always read it to. */
  codeText?: string;
  /** Where the limit comes from, or that it is assumed. */
  basis: string;
}

/** Skin pressure under each piece a cable bears on, kPa: the middle ring it is tied to, and the tongue over the middle
 * knuckle it lies on as the finger closes. */
export interface Pressures { anchorKPa: number; middleKnuckleKPa: number }

export interface FingerFigures {
  finger: Finger;
  /** How much cable the finger takes up as it straightens, mm. */
  travelMm: number;
  /** The cable from the tie on the middle ring round its pulley and back to the end wall, laid out on the hand closed
   * with the wrist down as far as it goes, and to cut. */
  lengthMm: number; cutMm: number;
  /** The most the relaxed wrist itself pulls this finger shut while it is raised, N at the middle ring: the springs have
   * to beat it on top of the stuck finger's own stiffness. */
  wristPullN: number;
  /** The cable's lever about the knuckle, mm: with the finger straight and the wrist level, and the least at any pose
   * the springs open it from. */
  leverMm: { rest: number; least: number };
  /** Each figure per newton the spring pulls, so every spring is weighed from one run. */
  perN: {
    /** At every closure and wrist in use: what reaches the middle ring while the spring opens the finger, and what the
     * finger needs there to turn each of its joints straight over the cable's lever about it. The spring opens it when
     * `reach * force >= need` at every one. */
    open: { reach: number; need: number }[];
    /** At the same poses: the cable's pull back at the middle ring while the wearer closes the finger against its
     * spring, and what the finger's own stiffness and the raised wrist give toward closing. */
    close: { pull: number; help: number }[];
    /** The pull on the finger at rest, open with the wrist level: what the spring applies, friction against it, and
     * the most it resists the finger closing further, friction with it. */
    steady: [number, number];
    /** The most tension anywhere in the cable while the wearer closes it, and the skin under each piece then. */
    tension: number; closing: Pressures;
    /** What the cable presses the back-of-hand piece with, at rest and while closing. */
    handPiece: [number, number];
  };
}

/** One spring against the hand: whether it opens it, what the wearer needs to close it, and the limits at rest. */
export interface SpringOption {
  spring: Spring;
  opens: boolean;
  /** The most the wearer pulls at a middle ring to close the hand, N. */
  closeN: number;
  /** At rest: the most it pulls a finger, N, and presses the skin under a middle ring, kPa. */
  restN: number; restKPa: number;
  gripOk: boolean; fingerOk: boolean; skinOk: boolean; fits: boolean;
}

export interface AssistFigures {
  layout: DeviceLayout;
  fingers: FingerFigures[];
  spring: Spring;
  /** Whether the design chose the spring, rather than the user. */
  chosen: boolean;
  /** Every spring the library has against the hand, in the order of SPRINGS. */
  springs: SpringOption[];
  /** The most the wearer pulls at a middle ring to close the hand against the chosen springs, N. */
  closeN: number;
  /** The least to spare when the springs open the hand, N at a middle ring: negative where they cannot. */
  openSpareN: number;
  /** The most the springs pull a finger at rest, N, and press the skin under a middle ring, kPa. */
  restN: number; restKPa: number;
  /** The cables' least lever about a knuckle, mm: with the fingers straight, and at any pose. */
  leverMm: { rest: number; least: number };
  /** The most tension in any cable, N, and the skin under each piece while the wearer closes the hand, kPa. */
  tensionN: number; closing: Pressures;
  /** What the cables press the back-of-hand lining with on average, at rest and while closing, kPa. */
  handPieceKPa: [number, number];
  /** What the springs pull the forearm piece toward the hand with, together, N. */
  forearmPullN: number;
  /** Months a spring lasts at the grasps a day given. */
  springMonths: number;
  checks: Check[];
}

/** Tables of the two parts of a cable that move: the finger end by closure, and across the wrist by angle. */
export interface CableTables {
  /** Closures 0 to 1, and the cable from the tie to where it enters the hand piece at each. */
  closures: number[]; fingerMm: Record<Finger, number[]>;
  /** Wrist angles in degrees, and the cable from the bridge to the housing's end wall at each. */
  degrees: number[]; wristMm: Record<Finger, number[]>;
}

const span = (points: readonly Vector3[], from: number, to: number) => pathLength(points.slice(from, to + 1));

export function cableTables(layout: DeviceLayout): CableTables {
  const { model } = layout;
  const closures = Array.from({ length: 41 }, (_, i) => i / 40);
  const degrees = Array.from({ length: 141 }, (_, i) => i - 60);
  const fingerMm = Object.fromEntries(FINGERS.map(finger => [finger, closures.map(closure => {
    const path = cablePath(layout, finger, poseHand(model, poseAt(model, 0, closure)));
    return span(path.points, 0, path.entryAt);
  })])) as Record<Finger, number[]>;
  const wristMm = Object.fromEntries(FINGERS.map(finger => [finger, degrees.map(degree => {
    const path = cablePath(layout, finger, poseHand(model, poseAt(model, toRadians(degree), 1)));
    return span(path.points, path.leavesHandAt, path.capAt);
  })])) as Record<Finger, number[]>;
  return { closures, fingerMm, degrees, wristMm };
}

/** Linear between the table's points, held at its ends. */
function lookup(xs: readonly number[], ys: readonly number[], x: number): number {
  if (x <= xs[0]!) return ys[0]!;
  if (x >= xs.at(-1)!) return ys.at(-1)!;
  const i = xs.findIndex(value => value >= x);
  const share = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]!);
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * share;
}

/** How far a finger's carrier is rolled back from the housing's end wall, mm: half the cable the finger and the wrist
 * give back from their longest, with the finger closed and the wrist down as far as it goes, since the cable runs round
 * its pulley and back. */
export function coilSlideMm(tables: CableTables, finger: Finger, wristRad: number, closure: number): number {
  const longest = tables.fingerMm[finger].at(-1)! + lookup(tables.degrees, tables.wristMm[finger], WRIST_LOWEST_DEG);
  return Math.max(0, longest - lookup(tables.closures, tables.fingerMm[finger], closure) - lookup(tables.degrees, tables.wristMm[finger], wristRad * 180 / Math.PI)) / 2;
}

const projected = (ring: RingPlace) => ring.lengthMm * ring.bearingMm;
const kPa = (newtons: number, mm2: number) => newtons / mm2 * 1000;

/** The tension on each run of a cable, from the tie's to the pulley's, per newton at the spring. Friction at every bend
 * takes from the pull on the way from the spring to the tie while the spring pulls the cable in, and adds to it while
 * the finger pulls the cable out. Round a small pulley the bearing takes its share once, however far the cable wraps:
 * the share Crosby gives for a whole sheave. */
function tensions(path: Pick<CablePath, 'points' | 'sheaves'>, drawn: 'in' | 'out'): number[] {
  const { points, sheaves } = path;
  const bends = turns(points), runs = new Array<number>(points.length - 1);
  runs[runs.length - 1] = PULLEY_SHARE[drawn];
  const sheaveAt = (point: number) => sheaves.find(([first, last]) => point >= first && point <= last);
  // From run i + 1 to run i the cable turns round point i + 1, the bend `bends[i]`.
  for (let i = runs.length - 2; i >= 0; i--) {
    const sheave = sheaveAt(i + 1);
    const loss = sheave ? (i + 1 === sheave[0] ? 1 / PULLEY_EFFICIENCY.bearing : 1) : Math.exp(FRICTION * bends[i]!);
    runs[i] = runs[i + 1]! * (drawn === 'out' ? loss : 1 / loss);
  }
  return runs;
}

/** What a run of cable pulls on the point it leaves, per newton at the spring. */
const pulled = (points: readonly Vector3[], tension: readonly number[], at: number) =>
  points[at + 1]!.clone().sub(points[at]!).normalize().multiplyScalar(tension[at]!);

/** Work out every figure for a layout and settings. */
export function assistFigures(layout: DeviceLayout, settings: HandAssistSettings, tables = cableTables(layout)): AssistFigures {
  const { model } = layout;
  const raise = toRadians(settings.wristRaiseDeg);
  const wrists = [toRadians(WRIST_DOWN_DEG), 0, raise / 2, raise];
  const ring = (finger: Finger) => layout.rings.find(item => item.digit === finger && item.role === 'anchor')!;
  const stiffnessNm = (closure: number) => settings.stiffnessNm * (PULL_AT_CLOSED + (1 - PULL_AT_CLOSED) * (1 - closure));

  const fingers = FINGERS.map((finger): FingerFigures => {
    const anchor = ring(finger);
    const first = model.fingers[finger].segments[0];
    const open: FingerFigures['perN']['open'] = [], close: FingerFigures['perN']['close'] = [];
    const closing: Pressures = { anchorKPa: 0, middleKnuckleKPa: 0 };
    let wristPull = 0, tension = 0, onHandClosing = 0, leastLever = Infinity;
    // The hand piece holds the cable from the tine's tip to where it leaves the bridge.
    const onHand = (path: CablePath, runs: readonly number[]) =>
      pulled(path.points, runs, path.leavesHandAt).sub(pulled(path.points, runs, path.tipAt - 1)).length();
    for (const wristRad of wrists) for (let step = 0; step <= 10; step++) {
      const closure = step / 10;
      const posed = poseHand(model, poseAt(model, wristRad, closure)), path = cablePath(layout, finger, posed);
      const [knuckle, middle] = leversMm(layout, finger, posed, path).map(mm => mm / 1000) as [number, number];
      leastLever = Math.min(leastLever, knuckle * 1000);
      // The stuck finger holds its knuckle shut and the raised wrist pulls both joints shut. The cable at the middle ring
      // turns each joint over its lever there, so it must pull hard enough for the joint that needs most.
      const [wristKnuckle, wristMiddle] = wristTorqueNm(layout, finger, wristRad * 180 / Math.PI);
      const stiff = stiffnessNm(closure) / knuckle, need = Math.max((stiffnessNm(closure) + wristKnuckle) / knuckle, wristMiddle / middle);
      wristPull = Math.max(wristPull, need - stiff);
      // The stuck finger and the raised wrist pull toward closing: the spring must beat them to open it, and they help
      // the wearer close it.
      open.push({ reach: tensions(path, 'in')[0]!, need });
      const runs = tensions(path, 'out');
      close.push({ pull: runs[0]!, help: need });
      tension = Math.max(tension, ...runs);
      // Over the middle knuckle, a cable lying on its tongue presses by its tension over the joint's radius and the
      // tongue's width.
      if (path.wrapRad > 0) closing.middleKnuckleKPa = Math.max(closing.middleKnuckleKPa, kPa(runs[path.tipAt - 1]!, layout.middleKnuckleMm[finger] * first.widthMm));
      closing.anchorKPa = Math.max(closing.anchorKPa, kPa(runs[0]!, projected(anchor)));
      onHandClosing = Math.max(onHandClosing, onHand(path, runs));
    }
    const restPosed = poseHand(model, poseAt(model, 0, 0)), rest = cablePath(layout, finger, restPosed);
    const lengthMm = pathLength(cablePath(layout, finger, poseHand(model, poseAt(model, toRadians(WRIST_LOWEST_DEG), 1))).points) + returnLegMm(layout.cableMm);
    return {
      finger, travelMm: tables.fingerMm[finger].at(-1)! - tables.fingerMm[finger][0]!, lengthMm, cutMm: lengthMm + 2 * SPLICE_MM, wristPullN: wristPull,
      leverMm: { rest: leversMm(layout, finger, restPosed, rest)[0], least: leastLever },
      perN: { open, close, steady: [tensions(rest, 'in')[0]!, tensions(rest, 'out')[0]!], tension, closing, handPiece: [onHand(rest, tensions(rest, 'in')), onHandClosing] },
    };
  });

  const restOf = (force: number) => Math.max(...fingers.map(item => item.perN.steady[0] * force));
  const restKPaOf = (force: number) => Math.max(...fingers.map(item => kPa(item.perN.steady[0] * force, projected(ring(item.finger)))));
  const spareOf = (force: number) => Math.min(...fingers.flatMap(item => item.perN.open.map(pose => pose.reach * force - pose.need)));
  const closeOf = (force: number) => Math.max(0, ...fingers.flatMap(item => item.perN.close.map(pose => pose.pull * force - pose.help)));
  const springs = SPRINGS.map((spring): SpringOption => {
    const restN = restOf(spring.forceN), restKPa = restKPaOf(spring.forceN), closeN = closeOf(spring.forceN);
    const opens = spareOf(spring.forceN) >= -1e-9, gripOk = closeN <= settings.gripN + 1e-9;
    const fingerOk = restN <= SKIN.fingerN + 1e-9, skinOk = restKPa <= SKIN.longMmHg * KPA_PER_MMHG + 1e-9;
    return { spring, opens, closeN, restN, restKPa, gripOk, fingerOk, skinOk, fits: opens && gripOk && fingerOk && skinOk };
  });
  const chosen = settings.springItemId === null;
  // The lightest spring that opens the hand: it is the easiest to close and the gentlest at rest.
  const spring = chosen ? springs.find(item => item.opens)?.spring ?? SPRINGS.at(-1)! : SPRINGS.find(item => item.itemId === settings.springItemId)!;
  const force = spring.forceN;
  const most = (key: keyof Pressures) => Math.max(...fingers.map(item => item.perN.closing[key] * force));
  const handArea = layout.handPiece.lengthMm * Math.PI * (layout.handPiece.oval.halfWidth + layout.handPiece.oval.halfDepth) / 2;
  const figures: AssistFigures = {
    layout, fingers, spring, chosen, springs,
    closeN: closeOf(force), openSpareN: spareOf(force), restN: restOf(force), restKPa: restKPaOf(force),
    leverMm: { rest: Math.min(...fingers.map(item => item.leverMm.rest)), least: Math.min(...fingers.map(item => item.leverMm.least)) },
    tensionN: Math.max(...fingers.map(item => item.perN.tension * force)),
    closing: { anchorKPa: most('anchorKPa'), middleKnuckleKPa: most('middleKnuckleKPa') },
    handPieceKPa: [0, 1].map(i => kPa(fingers.reduce((sum, item) => sum + item.perN.handPiece[i]! * force, 0), handArea)) as [number, number],
    forearmPullN: FINGERS.length * force * PULLEY_SHARE.in,
    springMonths: spring.cycles / settings.graspsPerDay / 30.4,
    checks: [],
  };
  figures.checks = checksOf(figures, settings);
  return figures;
}

/** Splices at each end: the cable to add to the path. */
const SPLICE_MM = 40;

const fixed = (value: number, digits = 1) => value.toFixed(digits);
const pressure = (value: number) => `${fixed(mmHg(value), 0)} mmHg (${fixed(value)} kPa)`;
/** The wearer's stiffness, N·m, to as few places as it needs (0.03, 0.025), and their grip, N, to a tenth: each to the six
 * figures its field shows where that rounding would drop any, so a sentence shown in US customary gives back what was
 * typed in lbf·in or lbf (`typedText`). */
const torque = (nm: number) => `${typedText(nm, String(Number(nm.toPrecision(2))))} N·m`;
const grip = (newtons: number) => `${typedText(newtons, fixed(newtons))} N`;
const angle = (rad: number, digits = 0) => `${rad >= 0 ? '+' : '−'}${Math.abs(rad * 180 / Math.PI).toFixed(digits)}°`;

/** Which finger has the most of a figure. */
const worstOf = (figures: AssistFigures, value: (item: FingerFigures) => number): Finger =>
  figures.fingers.reduce((best, item) => value(item) > value(best) ? item : best).finger;

function checksOf(figures: AssistFigures, settings: HandAssistSettings): Check[] {
  const { fingers, spring, layout } = figures, force = spring.forceN;
  const short = SKIN.shortMmHg * KPA_PER_MMHG, long = SKIN.longMmHg * KPA_PER_MMHG;
  const brand = `${SKIN.source}.`;
  const name = (finger: Finger) => fingerNames[finger].toLowerCase();
  // What a spring presses and pulls goes down only with a lighter spring, and one too light leaves the hand shut.
  const lighter = figures.springs.filter(item => item.spring.forceN < force);
  const lighten = lighter.some(item => item.opens) ? ' Choose a lighter spring.'
    : lighter.length ? ' No lighter spring opens this hand: a clinician should judge whether it can be worn.'
    : ' This is the lightest spring in the library: a clinician should judge whether it can be worn.';
  const press = (id: string, label: string, key: keyof Pressures, where: string): Check => {
    const value = figures.closing[key], finger = worstOf(figures, item => item.perN.closing[key]), pass = value <= short + 1e-9;
    return {
      id, label, pass, basis: brand,
      text: value === 0 ? `The cable does not lie on ${where} at any point while the hand closes.`
        : `${pressure(value)} on ${where} of the ${name(finger)}, while the wearer holds the hand closed against the springs. The limit for an orthosis worn under 8 hours is ${SKIN.shortMmHg} mmHg.${pass ? '' : lighten}`,
    };
  };
  const [breaking, allowed] = [CABLE_BREAKING_N, CABLE_ALLOWED_N];
  const raise = toRadians(settings.wristRaiseDeg), curled = worstOf(figures, item => item.wristPullN);
  const [handRest, handClosing] = figures.handPieceKPa;
  const strongest = figures.springs.at(-1)!.spring.itemId === spring.itemId;
  const effort = (gripText: string) => figures.closeN < 0.005
    // Springs too weak to open the hand leave nothing for the grip to push against.
    ? `The springs do not hold this hand open, so it closes with no effort from the wearer, against the ${gripText} they can grip.`
    : `Closing the hand against the springs takes up to ${fixed(figures.closeN, 2)} N at a middle ring, with the stuck finger’s own pull helping, against the ${gripText} the wearer can grip. The wearer holds that for as long as the hand stays closed.${figures.closeN > settings.gripN + 1e-9 ? lighter.some(item => item.opens) ? ' Choose a lighter spring.'
      : `${lighter.length ? ' No lighter spring opens this hand' : ' This is the lightest spring in the library'}: a clinician should judge whether the grip can be trained.` : ''}`;
  return [
    {
      id: 'springs-open', label: 'Springs open the hand', pass: figures.openSpareN >= -1e-9,
      basis: `${settings.stiffnessNm === STARTING_STIFFNESS.nm ? `A finger’s stiffness at its knuckle starts at ${torque(settings.stiffnessNm)} with the wrist level, ${STARTING_STIFFNESS.source}. Measure the wearer’s.` : `Your figure for a finger’s stiffness at its knuckle, ${torque(settings.stiffnessNm)} with the wrist level.`} Your figure for how far the wrist rises in use, ${angle(raise)}. The relaxed wrist’s own pull on the fingers is MyoHand’s (MyoHub/myo_sim, Apache-2.0). Each spring pulls its cable round a pulley on a ${PULLEY.designation} ball bearing, which halves the pull and loses ${fixed((1 - PULLEY_EFFICIENCY.bearing) * 100, 0)}% at the bearing (The Crosby Group’s sheave efficiency table). On the hand the cable runs round a ${SHEAVE.designation} ball bearing at the tip of its tine and another in the bridge, each losing the same share. That share is the table’s figure for sheaves many times the rope’s width; for a ${SHEAVE.outerMm} mm pulley under a ${fixed(layout.cableMm, 1)} mm cord it is not measured, so a check passed by a narrow margin rests on it. Where else the cable bends it slides, at a friction coefficient of ${FRICTION}. A closed finger is assumed to start opening at half the torque that holds it straight.`,
      text: figures.openSpareN >= -1e-9
        ? `Each ${force} N spring opens its finger by itself, with at least ${fixed(figures.openSpareN, 2)} N to spare at the middle ring, from the wrist bent down ${Math.abs(WRIST_DOWN_DEG)}° to raised ${angle(raise)}. Its cable turns the knuckle with a lever of ${fixed(figures.leverMm.rest, 0)} mm or more with the finger straight, and ${fixed(figures.leverMm.least, 0)} mm or more as it closes. That counts the friction where the cable bends and the relaxed wrist’s own pull shutting the fingers as it rises, up to ${fixed(Math.max(...fingers.map(item => item.wristPullN)), 2)} N on the ${name(curled)}.`
        : `The ${force} N springs leave a finger ${fixed(-figures.openSpareN, 2)} N short of opening at its middle ring, between the wrist bent down ${Math.abs(WRIST_DOWN_DEG)}° and raised ${angle(raise)}. ${strongest ? 'No spring in the library is strong enough: this hand is too stiff for a spring assist. A clinician may stretch it first, or the wrist may be kept lower.' : 'Choose a stronger spring.'}`,
    },
    {
      id: 'close-effort', label: 'Effort to close the hand', pass: figures.closeN <= settings.gripN + 1e-9,
      basis: `Your figure for the wearer’s grip at a middle ring, ${grip(settings.gripN)}. Measure it: a spring scale hooked under the middle ring, pulled as the finger closes.`,
      text: effort(grip(settings.gripN)),
      ...grip(settings.gripN) === `${fixed(settings.gripN)} N` ? {} : { codeText: effort(`${fixed(settings.gripN)} N`) },
    },
    {
      id: 'cable-strength', label: 'Cable strength', pass: figures.tensionN <= allowed,
      basis: `The cable's minimum breaking strength, ${fixed(breaking, 0)} N, with spliced ends at ${DEFAULT_TERMINATION_SHARE * 100}% and a design factor of ${DEFAULT_CABLE_FACTOR}.`,
      text: `The most tension in a cable is ${fixed(figures.tensionN, 2)} N, while the wearer closes the hand, against ${fixed(allowed, 0)} N allowed.`,
    },
    press('anchor-pressure', 'Skin under the middle rings', 'anchorKPa', 'the skin under the middle ring'),
    press('middle-knuckle-pressure', 'Middle knuckles, under the tongues', 'middleKnuckleKPa', 'the middle knuckle, under the lining’s tongue,'),
    {
      id: 'hand-piece-pressure', label: 'Skin under the hand piece', pass: handRest <= long + 1e-9 && handClosing <= short + 1e-9,
      basis: `${brand} An average over the lining, so a screening figure only.`,
      text: `About ${pressure(handRest)} on average under the back-of-hand lining at rest, against ${SKIN.longMmHg} mmHg for all-day wear, and ${pressure(handClosing)} while the hand is held closed, against ${SKIN.shortMmHg} mmHg.${handRest <= long + 1e-9 && handClosing <= short + 1e-9 ? '' : lighten}`,
    },
    {
      id: 'finger-force', label: 'Pull on a finger at rest', pass: figures.restN <= SKIN.fingerN + 1e-9,
      basis: `${brand} It gives 100 to 200 g as the steady pull on a finger.`,
      text: `The springs pull a finger straight with up to ${fixed(figures.restN, 2)} N all the time it is worn, against ${fixed(SKIN.fingerN, 2)} N (200 g).${figures.restN <= SKIN.fingerN + 1e-9 ? '' : lighten}`,
    },
    {
      id: 'steady-pressure', label: 'Skin at rest', pass: figures.restKPa <= long + 1e-9,
      basis: `${brand} The limit for wearing it longer than 8 hours.`,
      text: `At rest the springs press up to ${pressure(figures.restKPa)} under a middle ring, against ${SKIN.longMmHg} mmHg for all-day wear.${figures.restKPa <= long + 1e-9 ? '' : lighten}`,
    },
    jointRangeCheck(settings),
    skinCheck(figures, raise),
    wristCheck(layout, raise),
    palmCheck(layout),
    {
      id: 'spring-travel', label: 'Spring travel', pass: layout.housing.travelMm + spring.coil.outsideMm * 1.5 <= 610,
      basis: 'The maker’s extended length, 610 mm, less 1½ coils left wound.',
      text: `Each carrier travels up to ${fixed(layout.housing.travelMm, 0)} mm along its lane, from the finger closed with the wrist down ${Math.abs(WRIST_LOWEST_DEG)}° to straight with the wrist up ${WRIST_EXTENSION_MAX_DEG}°, drawing that much of its 610 mm strip from the coil: half the cable its finger takes up, since the cable runs round the pulley the strip pulls. It lasts ${spring.cycles.toLocaleString('en-US')} cycles: about ${fixed(figures.springMonths, 0)} months at ${settings.graspsPerDay} grasps a day.`,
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
function skinCheck(figures: AssistFigures, raiseRad: number): Check {
  const { finger, clearMm } = skinClearance(figures.layout, raiseRad);
  const pass = clearMm >= -SKIN_TOLERANCE_MM;
  return {
    id: 'nothing-through-skin', label: 'Nothing passes through the skin', pass,
    basis: 'The skin is the lifelike hand’s (MakeHuman’s base mesh, CC0), cut across each finger bone and across the palm. Each ring’s lining and the back-of-hand lining are made to lie on it, and the cable runs above it from the tine to the middle ring, lying on a tongue over the middle knuckle as the finger closes. This check measures the cable along its whole run over the finger; the project’s tests confirm the linings on the sample hands. The cup and the table are checked in the cup grab, where each bone stays clear of both.',
    text: pass ? `Over every pose from the wrist bent down ${Math.abs(WRIST_DOWN_DEG)}° to raised, the cable stays ${fixed(Math.max(0, clearMm), 1)} mm or more outside the skin of every finger. Each lining is made to lie on the skin of the straight finger.`
      : `The ${fingerNames[finger].toLowerCase()}’s cable passes ${fixed(-clearMm, 1)} mm into the skin at some pose. Make the tines and tongues stand further off the finger.`,
  };
}
/** Less than this into the skin is the cable pressing the skin, not passing through it: the skin gives that much. */
const SKIN_TOLERANCE_MM = 0.5;

/** The cables' run from the bridge to the forearm piece against the back of the wrist. */
function wristCheck(layout: DeviceLayout, raiseRad: number): Check {
  const { finger, clearMm, wristRad } = wristClearance(layout, toRadians(WRIST_DOWN_DEG), raiseRad);
  const pass = clearMm >= WRIST_CLEAR_MM - 1e-9;
  return {
    id: 'wrist-clear', label: 'Cables clear the back of the wrist', pass,
    basis: `The back of the wrist is drawn as high above its axis as the measured wrist is half deep. Down to ${Math.abs(WRIST_DOWN_DEG)}° covers the flexion of most daily tasks, which Palmer et al. (J Hand Surg 1985) put at 5° and Ryu et al. (J Hand Surg 1991) at up to 54°; bent further, a cable may touch the skin there.`,
    text: pass ? `From the wrist bent down ${Math.abs(WRIST_DOWN_DEG)}° to raised ${angle(raiseRad)}, every cable runs at least ${fixed(clearMm, 1)} mm above the back of the wrist, held up by a bridge ${fixed(layout.handPiece.bridge.heightMm, 1)} mm tall on the wrist end of the back-of-hand piece.`
      : `With the wrist at ${angle(wristRad)} the ${fingerNames[finger].toLowerCase()}’s cable comes within ${fixed(clearMm, 1)} mm of the back of the wrist, against ${WRIST_CLEAR_MM} mm, even with the tallest bridge, ${BRIDGE.mostMm} mm.`,
  };
}

/** Nothing the assist lays on the hand crosses the palm or the underside of the wrist, so neither is in the way of
 * using the hand: the back-of-hand piece stops short of the palm, every cable part rides on the back at every pose, and
 * the thumb's strap goes over the back of the web. */
function palmCheck(layout: DeviceLayout): Check {
  const { shellDeg: [little, thumb], coverDeg } = layout.handPiece;
  // The piece is cut short of the thumb's side, so it can only reach the palm round the little-finger edge; the
  // channel the cables run in can pass either edge of the piece, and a cable with it.
  const shellClear = little >= SHELL_EDGE_DEG.little - 1e-9;
  const channelIn = coverDeg[0] >= little - 1e-9 && coverDeg[1] <= thumb + 1e-9;
  const [down, up] = [WRIST_LOWEST_DEG, WRIST_EXTENSION_MAX_DEG];
  const lowest = backClearance(layout, toRadians(down), toRadians(up));
  const rest = poseHand(layout.model, poseAt(layout.model, 0, 0));
  const strapMm = strapInPalmMm(layout, rest, thumbStrap(layout, rest));
  const onBack = lowest.heightMm > 0;
  const ring = Math.max(...layout.rings.map(item => (item.outerMm - item.skinMm) / 2));
  const part = `${lowest.finger ? `${fingerNames[lowest.finger].toLowerCase()}’s ` : ''}${lowest.part}`;
  const over = lowest.over === 'finger' ? 'its finger' : `the ${lowest.over}`;
  const pose = lowest.pose ? `, with the wrist at ${angle(lowest.pose.wristRad)} and the fingers ${lowest.pose.closure === 0 ? 'straight' : lowest.pose.closure === 1 ? 'closed' : 'half closed'}` : '';
  return {
    id: 'palm-clear', label: 'Nothing in the palm or under the wrist', pass: shellClear && channelIn && onBack && strapMm === 0,
    basis: `The palm and the underside of the wrist are the sides a hand grips, rests and works on: below the middle of the fingers, the hand, the wrist and the forearm. Measured are every cable along its whole run, the small pulleys and their pins, the channel’s cover, the bridge, the spring housing, each spring and the pulley it pulls at both ends of its travel, the back-of-hand piece’s edges and the thumb strap, from the wrist bent down ${Math.abs(down)}° to raised ${up}° with the fingers straight, half closed and closed.`,
    text: !shellClear ? `The back-of-hand piece reaches ${fixed(Math.abs(little), 0)}° round the little-finger edge, past the ${fixed(Math.abs(SHELL_EDGE_DEG.little), 0)}° where the palm starts.`
      : !channelIn ? `The channel the cables run in reaches ${fixed(coverDeg[1], 0)}°, past the back-of-hand piece’s edge at ${fixed(thumb, 0)}° above the thumb’s side, so a cable would cross toward the palm.`
      : !onBack ? `The ${part} sits ${fixed(-lowest.heightMm, 1)} mm ${lowest.over === 'wrist' || lowest.over === 'forearm' ? 'under' : 'below'} the middle of ${over}${lowest.over === 'wrist' || lowest.over === 'forearm' ? '' : ', on the palm side'}${pose}. Every cable part must ride on the back.`
      : strapMm > 0 ? `The thumb strap runs ${fixed(strapMm, 0)} mm under the palm on its way to the back-of-hand piece. It must go over the back of the web to the piece’s edge above the thumb’s side.`
      : `Every cable and every part it runs through rides on the back: the lowest, the ${part}, stands ${fixed(lowest.heightMm, 1)} mm above the middle of ${over}${pose}. The back-of-hand piece reaches ${fixed(Math.abs(little), 0)}° round the little-finger edge and stops ${fixed(180 - thumb, 0)}° above the thumb’s side, where the thumb strap ties to it over the back of the web. Under each finger there is only its ring’s ${fixed(ring, 1)} mm of wall and lining.`,
  };
}

/** The lowest bridge on the back-of-hand piece that holds the cables off the back of the wrist, mm, or the tallest. */
export function bridgeFor(model: HandModel, cuff: WornCuff, coil: DeviceLayout['coil'], cableMm: number): number {
  const down = toRadians(WRIST_DOWN_DEG);
  const clear = (bridgeMm: number) => wristClearance(deviceLayout(model, cuff, coil, cableMm, bridgeMm), down, down).clearMm >= WRIST_CLEAR_MM;
  if (clear(0)) return 0;
  if (!clear(BRIDGE.mostMm)) return BRIDGE.mostMm;
  let low = 0, high: number = BRIDGE.mostMm;
  for (let i = 0; i < 14; i++) {
    const middle = (low + high) / 2;
    if (clear(middle)) high = middle; else low = middle;
  }
  return Math.ceil(high * 2) / 2;
}

/** Where the pieces and cables go for a hand and cuff. */
export function assistLayout(model: HandModel, cuff: WornCuff): DeviceLayout {
  const cable = itemById(CABLE_ITEM_ID)!.cable!;
  return deviceLayout(model, cuff, HOUSING_COIL, cable.diameterMm, bridgeFor(model, cuff, HOUSING_COIL, cable.diameterMm));
}

export function handAssist(model: HandModel, cuff: WornCuff, settings: HandAssistSettings) {
  const layout = assistLayout(model, cuff);
  const tables = cableTables(layout);
  return { layout, tables, figures: assistFigures(layout, settings, tables) };
}
