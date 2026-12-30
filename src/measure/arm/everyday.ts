/* The arm assist kept out of the wearer's way: the device worn on the lifelike body (worn.ts) through each everyday
 * activity (body/activities.ts), with a chair, a table, a doorway and a bed round the person (body/surroundings.ts),
 * and the checks that say where it presses, rubs or catches. docs/arm-assist-standard.md, "Out of the wearer's way",
 * gives the limits, their sources and why the checks are their own step.
 *
 * Each part is strapped to one piece of the person and goes with it: what is on the trunk with the chest, the upper arm's
 * cuff, bar, sheath stop and hinge with the upper arm, the forearm's bar, the elbow's sector and the ring bearing's races
 * with the forearm bent at the elbow, and the forearm's cuff, the hand assist and the palm hook with the forearm turned as the hand
 * is (as the lifelike hand is placed, wearer.ts). The shoulder's flexion and abduction links are the device's own: each
 * turns about the shoulder's middle as far as the arm's flexion, or its flexion and abduction, take it. A cable keeps each
 * place it wraps a drum or a pulley, with that fitting, and runs straight between them, pulled tight. What the device's
 * own joints would have to do to follow is a check of its own: where the person turns in a way the device cannot, the
 * two halves of a device joint come apart. */
import { Matrix4, Vector3 } from 'three';
import { activitiesFor, activityBody, frameAt, FULL_BEND_DEG, IN_DOORWAY_SHARE, reachesOut, reachShare, stoppedAt, type Activity, type ActivityId } from '../../body/activities';
import { bodySurface, cutPoints, hullAround, insideBody, skinNearest, skinNearestByClass, type BodySurface } from '../../body/bodySurface';
import { BODY, type BodySkin } from '../../body/lifelike/body';
import { armJoints, poseAtJoints, shoulderTurn, skinOf, trimmedIndices, ZERO_ARM, type ArmPose, type BodySide, type JointPose, type PosedBody, type Turn, type Vec } from '../../body/lifelike/joints';
import { REGION_BIT, REGION_NAMES, skinRegions, type SkinRegion } from '../../body/skinRegions';
import { DOOR_CLEAR_MM, intoSlab, SURROUNDING_SOURCES, surroundingsOf, type Slab, type Surroundings } from '../../body/surroundings';
import { filled, tube, type WornMesh, type WornPart } from '../../body/wornShapes';
import type { ArmCheck } from './standard';
import type { DrawnForearm, Wearer } from './wearer';
import { WORN } from './worn';

/** The piece of the person a part is strapped to, or the device's link it rides on: `flexion` the shoulder's flexion link,
 * turned about the line across the shoulders as the arm is raised forward; `abduction` the abduction link, turned on it as
 * the arm swings out; `elbow` the forearm bent at the elbow and not turned about its length, as the forearm's bar is behind
 * its ring bearing, with what hangs on the bar's end; `fore` the forearm turned as the hand is. */
export type Carrier = 'trunk' | 'flexion' | 'abduction' | 'upper' | 'elbow' | 'fore';
const ON_FLEXION = new Set(['flexion-link', 'abduction-bearing', 'shoulder-pulley']);
const ON_ABDUCTION = new Set(['abduction-link', 'shoulder-joint']);
const ON_UPPER = new Set(['upper-cuff', 'upper-straps', 'upper-bar', 'sheath-stop', 'elbow-hinge']);
const ON_ELBOW = new Set(['forearm-bar', 'elbow-pulley', 'forearm-ring', 'powered-grip']);
const ON_FORE = new Set(['forearm-cuff', 'forearm-straps', 'hand-assist', 'palm-hook']);
export const carrierOf = (id: string): Carrier => (ON_FLEXION.has(id) ? 'flexion' : ON_ABDUCTION.has(id) ? 'abduction' : ON_UPPER.has(id) ? 'upper' : ON_ELBOW.has(id) ? 'elbow' : ON_FORE.has(id) ? 'fore' : 'trunk');
/** The cables that are pulled tight, re-run straight between their fittings in each pose, and the elbow cable's sheath,
 * which is run the same way between its end on the back frame, the upper bar's top and its stop. */
const CABLES = ['elbow-cable', 'shoulder-cable', 'elbow-sheath'] as const;
/** What each cable wraps or passes through, each with the piece of the person it goes with. The elbow cable's sheath goes
 * into the upper bar at its top, the bar's carriage on the ring bearing. */
const FITTINGS: Record<typeof CABLES[number], readonly string[]> = {
  'elbow-cable': ['elbow-drum', 'sheath-end', 'upper-bar', 'sheath-stop', 'elbow-pulley'],
  'shoulder-cable': ['shoulder-drum', 'guide-pulley', 'shoulder-pulley'],
  'elbow-sheath': ['sheath-end', 'upper-bar', 'sheath-stop'],
};
/** Each cable's radius, mm, as worn.ts draws it: the elbow cable's sheath is wider than the bare cables. */
const CABLE_RADIUS_MM: Record<typeof CABLES[number], number> = { 'elbow-cable': 2, 'shoulder-cable': 2, 'elbow-sheath': WORN.sheathMm / 2 };
/** How far from a cable the skin is looked for, mm: further than this a cable is clear of it. */
const CABLE_REACH_MM = 40;
/** What lies flat on the skin, and so is what a chair, a table or a bed meets first: the webbing and the light on it, the
 * back plate on its pad, the cuffs and the hand assist on the arm. Anything else that reaches further is in the way. */
export const FLAT = new Set(['shoulder-strap-left', 'shoulder-strap-right', 'chest-strap', 'alert-light', 'waist-belt', 'stop-cable', 'back-plate', 'upper-cuff', 'upper-straps', 'forearm-cuff', 'forearm-straps', 'hand-assist']);

const groupIndex = (prefixes: readonly string[]) => new Set(BODY.groups.flatMap((group, i) => prefixes.some(name => group.name.startsWith(name)) ? [i] : []));
const SUFFIX = { left: 'L', right: 'R' } as const;
/** The skin each part is worn against and may press into by its padding; elsewhere it may not touch. */
function restsOn(id: string, side: BodySide): Set<number> {
  const s = SUFFIX[side];
  if (['shoulder-strap-left', 'shoulder-strap-right', 'chest-strap', 'alert-light', 'waist-belt', 'stop-cable', 'stop-button', 'back-plate'].includes(id)) return groupIndex(['pelvis', 'spine', 'chest', 'shoulder.']);
  if (id === 'upper-cuff') return groupIndex([`upperarm.${s}`]);
  if (id === 'forearm-cuff' || id === 'forearm-ring' || id === 'hand-assist') return groupIndex([`forearm.${s}`, `hand.${s}`]);
  return new Set();
}

/** Rounding in the skin's distance and the carried meshes, mm: a part this far in is touching, not pressing. */
const SLACK_MM = 0.5;
/** At most this many of a part's points are asked about, spread through its mesh. */
const PROBES = 90;
/** The most of the drawn hand's skin points asked about in finding where a reach stops: about as many as the body's own
 * hand has, some 6 mm apart. */
const HAND_POINTS = 1600;
/** For the part nearest the skin, at most this many. */
const NEAR_PROBES = 24;
/** The most a coat sleeve has round the upper arm beyond the arm itself, mm: the largest preferred ease Kim, Nam and Han
 * found for men's jackets, 5.86 cm. */
export const SLEEVE_EASE_MM = 58.6;
const SLEEVE_SOURCE = 'Kim IH, Nam YJ, Han H. A quantification of the preferred ease allowance for the men’s formal jacket patterns. Fashion and Textiles 6, 5, 2019: a preferred ease round the upper arm of 1.58 to 5.86 cm. https://doi.org/10.1186/s40691-018-0165-x';

export interface EverydayInput {
  skin: BodySkin;
  wearer: Wearer;
  /** The arm assist as worn.ts places it on `wearer`'s body. */
  parts: readonly WornPart[];
  /** Between a cuff and the arm, mm: the room its liner fills, the only give the device has against the arm. */
  linerMm: number;
  /** The skin's points of the lifelike hand the view draws in place of the body's own (wearer.ts's `drawnHand`), in the
   * design's pose; null or left out where the body's own hand is drawn. */
  hand?: readonly Vec[] | null;
  /** The lifelike forearm the view draws in place of the body's own (wearer.ts's `drawnForearm`), in the design's pose;
   * null or left out where the body's own forearm is drawn. */
  forearm?: DrawnForearm | null;
}

/** The person's own pieces, each carrying parts by its frame. */
type Piece = Exclude<Carrier, 'flexion' | 'abduction'>;

interface Prepared {
  input: EverydayInput;
  side: BodySide;
  shoulderAt: Vec;
  design: Record<Piece, Matrix4>;
  undo: Record<Piece, Matrix4>;
  probes: Map<string, Vec[]>;
  cables: Map<string, { at: Vec; carrier: Carrier }[]>;
  regions: Uint8Array;
  activities: Activity[];
  /** The body without the worn arm's forearm and hand, closed where they are cut away: what the hand meets reaching. */
  rest: BodySkin;
  /** The worn arm's hand as the view draws it: the lifelike hand's points in the design's pose, carried as the hand
   * assist is, or the body's own hand's points, by their index in the skin. */
  hand: { drawn: Vec[] } | { own: number[] };
  /** The body's triangles as the view draws them beside a lifelike forearm, the worn arm's forearm kept only near the
   * elbow; null where the view draws the body's own forearm. */
  shown: Uint16Array | null;
}

const carriersOf = (posed: PosedBody, side: BodySide): Record<Piece, Matrix4> => {
  const frame = (name: string) => posed.frames[BODY.groups.findIndex(group => group.name === name)]!;
  return { trunk: frame('chest'), upper: frame(`upperarm.${SUFFIX[side]}`), elbow: frame(`forearm.${SUFFIX[side]}`), fore: frame(`hand.${SUFFIX[side]}`) };
};
const moved = (m: Matrix4, v: Vec): Vec => { const p = new Vector3(v[0], v[1], v[2]).applyMatrix4(m); return [p.x, p.y, p.z]; };
const turned = (m: Matrix4, v: Vec): Vec => { const p = new Vector3(v[0], v[1], v[2]).transformDirection(m); return [p.x, p.y, p.z]; };
const spread = (points: readonly Vec[], most: number): Vec[] => {
  if (points.length <= most) return [...points];
  const step = points.length / most;
  return Array.from({ length: most }, (_, i) => points[Math.floor(i * step)]!);
};
const cornersOf = (mesh: WornMesh): Vec[] => Array.from({ length: mesh.positions.length / 3 }, (_, i) => [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!] as const);
const cornersOfPart = (part: WornPart): Vec[] => part.shapes.flatMap(shape => cornersOf(shape.mesh));
/** The points of a part the checks ask about: up to PROBES of each of its hard pieces, so a small piece beside a large one,
 * as a finger ring beside the hand piece, is read as well as the large one. Webbing is not asked about. */
const probesOf = (part: WornPart): Vec[] => part.shapes.filter(shape => !shape.webbing).flatMap(shape => spread(cornersOf(shape.mesh), PROBES));

/** `indices` with each hole closed. Skin cut away leaves a loop of edges that only one triangle has; a fan of triangles from
 * one of the loop's points closes it, so that whether a point is inside the skin reads true across the cut. */
function closeHoles(indices: Uint16Array): Uint16Array {
  const edges = new Set<string>(), next = new Map<number, number>();
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) edges.add(`${indices[t + k]},${indices[t + (k + 1) % 3]}`);
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = indices[t + k]!, b = indices[t + (k + 1) % 3]!;
    if (!edges.has(`${b},${a}`)) next.set(b, a);
  }
  const out = Array.from(indices), seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const loop = [start];
    seen.add(start);
    for (let at = next.get(start); at !== undefined && !seen.has(at); at = next.get(at)) { loop.push(at); seen.add(at); }
    for (let i = 1; i + 1 < loop.length; i++) out.push(loop[0]!, loop[i]!, loop[i + 1]!);
  }
  return Uint16Array.from(out);
}

/** Ready to pose and check the device on its wearer: what each piece of the person carries, and each cable's fittings. */
export function prepareEveryday(input: EverydayInput): Prepared {
  const { wearer, parts, skin } = input, side = wearer.side;
  const design = carriersOf(wearer.posed, side);
  const undo = { trunk: design.trunk.clone().invert(), upper: design.upper.clone().invert(), elbow: design.elbow.clone().invert(), fore: design.fore.clone().invert() };
  const probes = new Map<string, Vec[]>();
  for (const part of parts) probes.set(part.id, part.path && CABLES.includes(part.id as typeof CABLES[number]) ? spread(filled(part.path, 8), PROBES) : probesOf(part));
  // A fitting is what a cable's design line comes within its reach of, across the layout's plane (the cable runs in a
  // plane to one side of it): its first shape's reach.
  const fittingsOf = (ids: readonly string[]) => ids.flatMap(id => {
    const part = parts.find(item => item.id === id);
    if (!part?.at) return [];
    const at = part.at, first = part.shapes[0]?.mesh.positions ?? [];
    let reach = 0;
    for (let i = 0; i < first.length; i += 3) reach = Math.max(reach, Math.hypot(first[i]! - at[0], first[i + 2]! - at[2]));
    return [{ at, reach: reach + 4, carrier: carrierOf(id) }];
  });
  const cables = new Map<string, { at: Vec; carrier: Carrier }[]>();
  for (const id of CABLES) {
    const part = parts.find(item => item.id === id);
    if (!part?.path) continue;
    const fittings = fittingsOf(FITTINGS[id]), kept: { at: Vec; carrier: Carrier }[] = [];
    for (const point of part.path) {
      let best: typeof fittings[number] | null = null, bestOver = Infinity;
      for (const fitting of fittings) {
        const over = Math.hypot(point[0] - fitting.at[0], point[2] - fitting.at[2]) - fitting.reach;
        if (over <= 0 && over < bestOver) { best = fitting; bestOver = over; }
      }
      if (best) kept.push({ at: point, carrier: best.carrier });
    }
    cables.set(id, kept);
  }
  const hand = BODY.groups.findIndex(group => group.name === `hand.${SUFFIX[side]}`);
  const drawn = input.hand?.length ? spread(input.hand, HAND_POINTS) : null;
  return {
    input, side, shoulderAt: armJoints(wearer.posed, side).shoulder, design, undo, probes, cables,
    regions: skinRegions(skin, wearer.posed.body, side), activities: activitiesFor(side),
    rest: { ...skin, indices: closeHoles(trimmedIndices(skin, wearer.posed.body, side, 0)) },
    hand: drawn ? { drawn } : { own: Array.from({ length: skin.positions.length / 3 }, (_, i) => i).filter(i => skin.groups[i * 4] === hand) },
    shown: input.forearm ? trimmedIndices(skin, wearer.posed.body, side, input.forearm.bodyKeptMm) : null,
  };
}

/** The device on the person in one pose. */
export interface EverydayPose {
  activity: Activity;
  share: number;
  posed: PosedBody;
  arm: ArmPose;
  /** From where each piece of the person had a part in the design to where it is now. */
  carry: Record<Carrier, Matrix4>;
  /** Each part carried, its cables re-run. */
  parts: WornPart[];
  /** The lifelike forearm and hand's arm frame (wearer.ts), carried with the forearm; or null with none. */
  armFrame: Matrix4 | null;
}

function carriedMesh(mesh: WornMesh, m: Matrix4): WornMesh {
  const e = m.elements, from = mesh.positions, to = new Array<number>(from.length);
  for (let i = 0; i < from.length; i += 3) {
    const x = from[i]!, y = from[i + 1]!, z = from[i + 2]!;
    to[i] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
    to[i + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
    to[i + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
  }
  return { positions: to, indices: mesh.indices };
}

function cableLine(prep: Prepared, id: string, carry: Record<Carrier, Matrix4>): Vec[] | null {
  const kept = prep.cables.get(id);
  return kept && kept.length > 1 ? kept.map(item => moved(carry[item.carrier], item.at)) : null;
}

const turnMatrix = (turn: Turn) => new Matrix4().makeBasis(new Vector3(...turn[0]), new Vector3(...turn[1]), new Vector3(...turn[2]));
/** How the turn of the arm at the shoulder that `keep` leaves of a pose has changed from the design's to `arm`'s, about the
 * shoulder's middle, moved as the trunk is. The body's shoulder joint stays where the chest has it: the lifelike body's
 * shoulder blade does not move it. */
function shoulderCarry(prep: Prepared, arm: ArmPose, trunk: Matrix4, keep: (pose: ArmPose) => ArmPose): Matrix4 {
  const design = prep.input.wearer.posed.joints.arms[prep.side], [x, y, z] = prep.shoulderAt;
  const turn = turnMatrix(shoulderTurn(keep(arm), prep.side)).multiply(turnMatrix(shoulderTurn(keep(design), prep.side)).invert());
  return trunk.clone().multiply(new Matrix4().makeTranslation(x, y, z)).multiply(turn).multiply(new Matrix4().makeTranslation(-x, -y, -z));
}
/** The flexion link turns with the arm's flexion alone, the abduction link with its flexion and abduction: in joints.ts's
 * turn the forward turn is outermost and the turn about the arm's length innermost, so going out from the trunk the flexion
 * link meets the forward turn, the abduction link that and the turn out, and the upper arm all three. */
const flexionOnly = (pose: ArmPose): ArmPose => ({ ...ZERO_ARM, flexionDeg: pose.flexionDeg });
const flexionAndAbduction = (pose: ArmPose): ArmPose => ({ ...ZERO_ARM, flexionDeg: pose.flexionDeg, abductionDeg: pose.abductionDeg });

/** The device carried with the body as `posed` has it: each part with the trunk, upper arm or forearm it is strapped to,
 * or the shoulder's link it rides on, each cable through its kept places on them. */
function poseWith(prep: Prepared, posed: PosedBody): { carry: Record<Carrier, Matrix4>; parts: WornPart[]; armFrame: Matrix4 | null } {
  const now = carriersOf(posed, prep.side), arm = posed.joints.arms[prep.side], trunk = now.trunk.clone().multiply(prep.undo.trunk);
  const carry: Record<Carrier, Matrix4> = {
    trunk, flexion: shoulderCarry(prep, arm, trunk, flexionOnly), abduction: shoulderCarry(prep, arm, trunk, flexionAndAbduction),
    upper: now.upper.clone().multiply(prep.undo.upper), elbow: now.elbow.clone().multiply(prep.undo.elbow), fore: now.fore.clone().multiply(prep.undo.fore),
  };
  const parts = prep.input.parts.map((part): WornPart => {
    const line = CABLES.includes(part.id as typeof CABLES[number]) ? cableLine(prep, part.id, carry) : null;
    if (line) {
      return { ...part, path: line, at: undefined, shapes: [{ color: part.shapes[0]?.color ?? '#2563eb', mesh: tube(filled(line, 12), CABLE_RADIUS_MM[part.id as typeof CABLES[number]], 6) }], label: { at: line[Math.floor(line.length / 2)]! } };
    }
    const m = carry[carrierOf(part.id)];
    return {
      ...part, shapes: part.shapes.map(shape => ({ ...shape, mesh: carriedMesh(shape.mesh, m) })),
      label: { at: moved(m, part.label.at), ...(part.label.facing ? { facing: turned(m, part.label.facing) } : {}) },
      ...(part.at ? { at: moved(m, part.at) } : {}), ...(part.path ? { path: part.path.map(point => moved(m, point)) } : {}),
    };
  });
  const armFrame = prep.input.wearer.armFrame ? carry.fore.clone().multiply(prep.input.wearer.armFrame) : null;
  return { carry, parts, armFrame };
}

/** The device on the person posed as `posed`, read as `activity` at `share`. */
export function poseOf(prep: Prepared, activity: Activity, share: number, posed: PosedBody): EverydayPose {
  return { activity, share, posed, arm: posed.joints.arms[prep.side], ...poseWith(prep, posed) };
}

/** The person and the device at a share of an activity. */
export function everydayPose(prep: Prepared, activity: Activity, share: number): EverydayPose {
  return poseOf(prep, activity, share, activityBody(prep.input.wearer.posed.body, activity, share, prep.side, prep.shoulderAt).posed);
}

/** The person standing at rest with the worn arm at `arm`, and the other arm at `free` or hanging as it does at rest, and
 * the device on them: the arm in use, as it lifts, is held and lowers. */
export function standingPose(prep: Prepared, arm: ArmPose, free?: ArmPose): EverydayPose {
  const rest = prep.activities.find(activity => activity.id === 'rest') ?? prep.activities[0]!, frame = frameAt(rest, 0);
  const other: BodySide = prep.side === 'left' ? 'right' : 'left';
  const joints: JointPose = { arms: { [prep.side]: arm, [other]: free ?? frame.free } as JointPose['arms'], legs: frame.legs };
  return poseOf(prep, rest, 0, poseAtJoints(prep.input.wearer.posed.body, joints, { shoulder: { side: prep.side, at: prep.shoulderAt } }));
}

/* ---- The checks ---- */

export type EverydayCheckId =
  | 'presses' | 'cable-elbow' | 'cable-armpit' | 'cable-neck' | 'cable-face' | 'cuffs' | 'chair' | 'armrests' | 'table'
  | 'door-frame' | 'doorway-width' | 'bed' | 'joints' | 'sleeve';

/** One reading of a check in one pose. `mm` is a depth where it fails and a gap or margin where it passes. */
export interface Finding {
  check: EverydayCheckId;
  activity: ActivityId;
  share: number;
  arm: ArmPose;
  /** The part it is about, or null for the whole device. */
  partId: string | null;
  partName: string;
  /** What it presses into, crosses or meets, in words. */
  against: string;
  mm: number;
  fails: boolean;
}

const regionOfTriangle = (prep: Prepared, surface: BodySurface, triangle: number): number => {
  const { indices } = surface.skin;
  return prep.regions[indices[triangle * 3]!]! | prep.regions[indices[triangle * 3 + 1]!]! | prep.regions[indices[triangle * 3 + 2]!]!;
};

const GROUP_WORDS: Record<string, string> = {
  pelvis: 'the hips', spine04: 'the trunk', spine03: 'the trunk', spine02: 'the trunk', chest: 'the chest', neck: 'the neck', head: 'the head',
  shoulder: 'the shoulder', upperarm: 'the upper arm', forearm: 'the forearm', hand: 'the hand', thigh: 'the thigh', shank: 'the lower leg', foot: 'the foot',
};
/** A body group in words, and whose side it is when that is not the worn arm's. */
function groupWords(group: number, side: BodySide): string {
  const name = BODY.groups[group]?.name;
  if (!name) return 'the body';
  const [base, s] = name.split('.') as [string, string | undefined];
  const words = GROUP_WORDS[base] ?? 'the body';
  if (!s) return words;
  return s === SUFFIX[side] ? words : `${words.replace('the ', 'the other ')}`;
}

/** The parts every check judges: all but the one left where it is. */
const judged = (parts: readonly WornPart[]) => parts.filter(part => !part.leftAsIs);

/** Webbing, and the stop button's cable tied along a strap, lie on the skin and go with it as it moves; carried rigidly
 * they would seem to press wherever the skin moves under them, so they are not judged for pressing. */
const LIES_ON_SKIN = (part: WornPart) => part.paddingMm > 0 || part.id === 'stop-cable';
/** How far inside the body a hard part's point is looked for skin from: past the upper arm's thickness. */
const DEEP_MM = 150;

/** Where each part presses into the skin past its padding, other than where it is worn. */
function pressesIn(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  const out: Finding[] = [];
  for (const part of judged(pose.parts)) {
    if (LIES_ON_SKIN(part)) continue;
    const rests = restsOn(part.id, prep.side), m = pose.carry[carrierOf(part.id)];
    const points = CABLES.includes(part.id as typeof CABLES[number]) ? spread(filled(part.path ?? [], 8), PROBES) : prep.probes.get(part.id)!.map(point => moved(m, point));
    let worst = SLACK_MM, against = '';
    for (const point of points) {
      if (!insideBody(surface, point)) continue;
      // Most points inside are near the skin, so they are looked for close by first; one past that is found where it is,
      // so its depth is read whole rather than as the search's own reach.
      const close = skinNearest(surface, point, 40), near = close.group >= 0 ? close : skinNearest(surface, point, DEEP_MM);
      if (near.group >= 0 && rests.has(near.group)) continue;
      const depth = -near.distanceMm;
      if (depth > worst) { worst = depth; against = groupWords(near.group, prep.side); }
    }
    if (against) out.push({ check: 'presses', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: part.id, partName: part.name, against, mm: worst, fails: true });
  }
  return out;
}

/** How near each tight cable comes to the inside of the elbow, the armpit, the neck and the face. */
function cablesAcross(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  const out: Finding[] = [];
  for (const id of CABLES) {
    const part = pose.parts.find(item => item.id === id);
    if (!part?.path) continue;
    const nearest: Partial<Record<SkinRegion, number>> = {}, regions = Object.keys(REGION_BIT) as SkinRegion[], classBits = regions.map(region => REGION_BIT[region]);
    for (const point of filled(part.path, 8)) {
      const away = skinNearestByClass(surface, point, CABLE_REACH_MM, triangle => regionOfTriangle(prep, surface, triangle), classBits);
      regions.forEach((region, i) => { if (away[i]! !== Infinity) nearest[region] = Math.min(nearest[region] ?? Infinity, away[i]! - CABLE_RADIUS_MM[id]); });
    }
    for (const region of Object.keys(REGION_BIT) as SkinRegion[]) {
      // No skin of the region within the 40 mm asked about reads as 40 mm clear.
      const gap = Math.min(nearest[region] ?? CABLE_REACH_MM, CABLE_REACH_MM);
      out.push({ check: `cable-${region}`, activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: id, partName: part.name, against: REGION_NAMES[region], mm: gap < 0 ? -gap : gap, fails: gap < 0 });
    }
  }
  return out;
}

/** How far the two halves of each of the device's joints come apart in a pose: the shoulder's flexion bearing on the frame
 * from the flexion link it carries, the abduction bearing on that link from the abduction link, the carriage on the upper
 * bar from the nearest of the ring bearing's rail on the abduction link, the forearm's bar from the hinge on the upper
 * arm's, and the forearm's ring bearing races, along their axis, from the forearm cuff they turn round. One reading for each
 * joint. Parts without the shoulder's bearings, as a few placed points, have the bar's top read against the frame's pivot
 * instead. */
function jointsApart(prep: Prepared, pose: EverydayPose): Finding[] {
  const parts = prep.input.parts, part = (id: string) => parts.find(item => item.id === id);
  const upper = part('upper-bar')?.path, fore = part('forearm-bar')?.path, ring = part('forearm-ring')?.path, rail = part('shoulder-joint');
  const flexionAt = part('flexion-bearing')?.at, abductionAt = part('abduction-bearing')?.at;
  if (!upper?.[0] || !fore?.[0]) return [];
  const distance = (p: Vec, q: Vec) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const apart = (points: readonly Vec[], a: Carrier, b: Carrier) => Math.max(...points.map(point => distance(moved(pose.carry[a], point), moved(pose.carry[b], point))));
  // The carriage runs along the rail: it is apart from it by how far it is from the rail's nearest place, between its points.
  const offRail = (point: Vec, line: readonly Vec[], a: Carrier, b: Carrier) => {
    const p = moved(pose.carry[a], point), on = line.map(item => moved(pose.carry[b], item));
    return Math.min(...on.slice(1).map((q, i) => {
      const from = on[i]!, d: Vec = [q[0] - from[0], q[1] - from[1], q[2] - from[2]], length = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
      const share = length < 1e-9 ? 0 : Math.max(0, Math.min(1, ((p[0] - from[0]) * d[0] + (p[1] - from[1]) * d[1] + (p[2] - from[2]) * d[2]) / length));
      return distance(p, [from[0] + d[0] * share, from[1] + d[1] * share, from[2] + d[2] * share]);
    }));
  };
  const shoulder = flexionAt && abductionAt && rail?.at && rail.path?.length ? [
    { mm: apart([flexionAt], 'trunk', carrierOf('flexion-link')), against: 'at the shoulder, raising the arm forward', partId: 'flexion-bearing', partName: 'Shoulder flexion bearing' },
    { mm: apart([abductionAt], carrierOf('abduction-bearing'), carrierOf('abduction-link')), against: 'at the shoulder, swinging the arm out', partId: 'abduction-bearing', partName: 'Shoulder abduction bearing' },
    { mm: offRail(rail.at, rail.path, carrierOf('upper-bar'), carrierOf('shoulder-joint')), against: 'at the shoulder, turning the arm about its length', partId: 'shoulder-joint', partName: 'Shoulder ring bearing' },
  ] : [{ mm: apart([upper[0]], 'trunk', carrierOf('upper-bar')), against: 'at the shoulder', partId: 'upper-bar', partName: 'Upper arm bar' }];
  const joints = [
    // Each joint between what carries its two halves: the shoulder's three, that bar's hinge and the forearm's bar, the
    // ring bearing and the cuff it turns round.
    ...shoulder,
    { mm: apart([fore[0]], carrierOf('elbow-hinge'), carrierOf('forearm-bar')), against: 'at the elbow', partId: 'forearm-bar', partName: 'Forearm bar' },
    ...(ring?.length ? [{ mm: apart(ring, carrierOf('forearm-ring'), carrierOf('forearm-cuff')), against: 'at the forearm', partId: 'forearm-ring', partName: 'Forearm ring bearing' }] : []),
  ];
  const limit = prep.input.linerMm;
  return joints.map(joint => ({ check: 'joints', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: joint.partId, partName: joint.partName, against: joint.against, mm: joint.mm, fails: joint.mm > limit + SLACK_MM }));
}

const CHECK_OF_KIND = { chair: 'chair', armrests: 'armrests', table: 'table', doorway: 'door-frame', bed: 'bed' } as const;

/** How far each part reaches into what is round the person; what lies flat on the skin is what it is placed against. */
function intoSurroundings(prep: Prepared, pose: EverydayPose, around: Surroundings): Finding[] {
  const out: Finding[] = [];
  for (const kind of pose.activity.surroundings) {
    const slabs = around.slabs.filter(slab => slab.kind === kind);
    let worst: { part: WornPart; slab: Slab; mm: number } | null = null;
    for (const part of judged(pose.parts)) {
      if (FLAT.has(part.id)) continue;
      const m = pose.carry[carrierOf(part.id)];
      const points = CABLES.includes(part.id as typeof CABLES[number]) ? filled(part.path ?? [], 8) : prep.probes.get(part.id)!.map(point => moved(m, point));
      for (const slab of slabs) for (const point of points) {
        const into = intoSlab(slab, point);
        if (!worst || into > worst.mm) worst = { part, slab, mm: into };
      }
    }
    if (!worst) continue;
    const fails = worst.mm > SLACK_MM;
    out.push({
      check: CHECK_OF_KIND[kind], activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: worst.part.id, partName: worst.part.name,
      against: `the ${worst.slab.name.toLowerCase()}`, mm: fails ? worst.mm : Math.max(0, -worst.mm), fails,
    });
  }
  return out;
}

/** The person and the device's width across, against the narrowest accessible door. */
function widthAcross(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  let low = Infinity, high = -Infinity, lowBy = 'Body', highBy = 'Body';
  const { positions } = surface;
  for (let i = 1; i < positions.length; i += 3) { low = Math.min(low, positions[i]!); high = Math.max(high, positions[i]!); }
  for (const part of judged(pose.parts)) {
    const m = pose.carry[carrierOf(part.id)];
    const points = CABLES.includes(part.id as typeof CABLES[number]) ? part.path ?? [] : prep.probes.get(part.id)!.map(point => moved(m, point));
    for (const point of points) {
      if (point[1] < low) { low = point[1]; lowBy = part.name; }
      if (point[1] > high) { high = point[1]; highBy = part.name; }
    }
  }
  const width = high - low, out = prep.side === 'left' ? highBy : lowBy, fails = width > DOOR_CLEAR_MM;
  return [{ check: 'doorway-width', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: null, partName: out, against: 'the doorway', mm: fails ? width - DOOR_CLEAR_MM : DOOR_CLEAR_MM - width, fails }];
}

/** Between the places a coat sleeve is read along the forearm's cuff, mm. */
const SLEEVE_STEP_MM = 5;
/** How far in from each end of the forearm's cuff its first and last readings are, mm: off the cuff's end faces, so the
 * cut goes through its walls. */
const SLEEVE_INSET_MM = 2;

/** Where each edge of a mesh's triangles crosses the plane through `at` square to `normal`: the mesh's outline there. */
function meshCut(mesh: WornMesh, at: Vec, normal: Vec): Vec[] {
  const p = mesh.positions, out: Vec[] = [];
  const height = (i: number) => (p[i * 3]! - at[0]) * normal[0] + (p[i * 3 + 1]! - at[1]) * normal[1] + (p[i * 3 + 2]! - at[2]) * normal[2];
  for (let t = 0; t < mesh.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const i = mesh.indices[t + k]!, j = mesh.indices[t + (k + 1) % 3]!, hi = height(i), hj = height(j);
    if ((hi < 0) === (hj < 0)) continue;
    const share = hi / (hi - hj);
    out.push([p[i * 3]! + (p[j * 3]! - p[i * 3]!) * share, p[i * 3 + 1]! + (p[j * 3 + 1]! - p[i * 3 + 1]!) * share, p[i * 3 + 2]! + (p[j * 3 + 2]! - p[i * 3 + 2]!) * share]);
  }
  return out;
}

/** How far round the upper arm and the forearm the device adds to the arm's own girth, against a coat sleeve's ease: the
 * skin and every part on the arm cut through, round the upper arm at its cuff's middle and round the forearm every
 * SLEEVE_STEP_MM along its cuff, where it is read at its worst. The forearm thins toward the wrist while what is on it
 * does not, so its cuff's middle is not where it is worst. The upper arm is read only at its cuff's middle: in that cuff's
 * last 15 mm toward the shoulder the cut takes in the shoulder's ring bearing and the link round it, which this check
 * leaves out (docs/arm-assist-standard.md). */
function underSleeve(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  const s = SUFFIX[prep.side], joints = armJoints(pose.posed, prep.side), out: Finding[] = [];
  // The forearm a sleeve goes over is the one the view draws: the lifelike forearm, carried with the forearm, and what is
  // still drawn of the body's own near the elbow, where the two overlap.
  const drawnFore = prep.input.forearm ? carriedMesh(prep.input.forearm.skin, pose.carry.fore) : null;
  const shownBody: BodySurface = prep.shown ? { ...surface, skin: { ...surface.skin, indices: prep.shown } } : surface;
  const unitOf = (v: Vec): Vec => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const onArm = judged(pose.parts).filter(part => carrierOf(part.id) !== 'trunk' || CABLES.includes(part.id as typeof CABLES[number]));
  const stations = [
    { cuff: 'upper-cuff', group: `upperarm.${s}`, axis: unitOf([joints.elbow[0] - joints.shoulder[0], joints.elbow[1] - joints.shoulder[1], joints.elbow[2] - joints.shoulder[2]]), along: false, words: 'round the upper arm' },
    { cuff: 'forearm-cuff', group: `forearm.${s}`, axis: unitOf([joints.wrist[0] - joints.elbow[0], joints.wrist[1] - joints.elbow[1], joints.wrist[2] - joints.elbow[2]]), along: true, words: 'round the forearm' },
  ];
  for (const station of stations) {
    const cuff = pose.parts.find(part => part.id === station.cuff);
    if (!cuff?.at) continue;
    const at = cuff.at, normal = station.axis;
    const across = unitOf(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), up = cross(normal, across);
    const perimeter = (points: readonly Vec[]) => { const hull = hullAround(points, across, up); return hull.reduce((sum, point, i) => { const next = hull[(i + 1) % hull.length]!; return sum + Math.hypot(dot(point, across) - dot(next, across), dot(point, up) - dot(next, up)); }, 0); };
    // Along the forearm's line, from the cuff's middle: toward the wrist is positive.
    const reach = cornersOfPart(cuff).map(point => dot([point[0] - at[0], point[1] - at[1], point[2] - at[2]], normal));
    const [low, high] = station.along && reach.length ? [Math.min(...reach) + SLEEVE_INSET_MM, Math.max(...reach) - SLEEVE_INSET_MM] : [0, 0];
    const count = high > low ? Math.ceil((high - low) / SLEEVE_STEP_MM) + 1 : 1;
    let worst: { extra: number; offMm: number; part: WornPart } | null = null;
    for (let k = 0; k < count; k++) {
      const offMm = count === 1 ? (low + high) / 2 : low + (high - low) * k / (count - 1), centre: Vec = [at[0] + normal[0] * offMm, at[1] + normal[1] * offMm, at[2] + normal[2] * offMm];
      const skin = station.along && drawnFore
        ? [...meshCut(drawnFore, centre, normal), ...cutPoints(shownBody, centre, normal, [station.group])]
        : cutPoints(surface, centre, normal, [station.group]);
      if (skin.length < 3) continue;
      const device: Vec[] = [];
      let widest = { part: cuff, mm: 0 };
      for (const part of onArm) for (const shape of part.shapes) for (const point of meshCut(shape.mesh, centre, normal)) {
        device.push(point);
        const off: Vec = [point[0] - centre[0], point[1] - centre[1], point[2] - centre[2]], radius = Math.hypot(dot(off, across), dot(off, up));
        if (radius > widest.mm) widest = { part, mm: radius };
      }
      const extra = perimeter([...skin, ...device]) - perimeter(skin);
      if (!worst || extra > worst.extra) worst = { extra, offMm, part: widest.part };
    }
    if (!worst) continue;
    const share = high > low ? (worst.offMm - low) / (high - low) : 0.5;
    const against = station.along ? `${station.words} ${share > 2 / 3 ? 'near its cuff’s wrist end' : share < 1 / 3 ? 'near its cuff’s elbow end' : 'at its cuff’s middle'}` : station.words;
    const fails = worst.extra > SLEEVE_EASE_MM;
    out.push({ check: 'sleeve', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: worst.part.id, partName: worst.part.name, against, mm: fails ? worst.extra - SLEEVE_EASE_MM : SLEEVE_EASE_MM - worst.extra, fails });
  }
  return out;
}

/** The person at the peak of bending the elbow fully, the arm hanging, with the elbow bent `elbowDeg` instead. */
export function bentTo(prep: Prepared, elbowDeg: number): PosedBody {
  const bend = prep.activities.find(activity => activity.id === 'bend')!, peak = frameAt(bend, 0.5);
  const other = prep.side === 'left' ? 'right' : 'left';
  const joints: JointPose = { arms: { [prep.side]: { ...peak.arm, elbowDeg }, [other]: peak.free } as JointPose['arms'], legs: peak.legs };
  return poseAtJoints(prep.input.wearer.posed.body, joints, { shoulder: { side: prep.side, at: prep.shoulderAt } });
}

/** How far into the upper arm's cuff the forearm's cuff reaches with the elbow bent `elbowDeg`, the arm hanging: the
 * upper cuff's outside is read round the upper arm's line every 10 mm along and 15° round, and a forearm cuff point
 * nearer the line than that, where the upper cuff is, is inside it. Negative: the gap between them. */
function cuffOverlap(prep: Prepared, elbowDeg: number): number | null {
  const posed = bentTo(prep, elbowDeg), { carry } = poseWith(prep, posed);
  const upperCuff = prep.input.parts.find(part => part.id === 'upper-cuff'), foreCuff = prep.input.parts.find(part => part.id === 'forearm-cuff');
  if (!upperCuff || !foreCuff) return null;
  const a = armJoints(posed, prep.side), axis = [a.shoulder[0] - a.elbow[0], a.shoulder[1] - a.elbow[1], a.shoulder[2] - a.elbow[2]] as const;
  const n = Math.hypot(...axis), u: Vec = [axis[0] / n, axis[1] / n, axis[2] / n];
  const side: Vec = Math.abs(u[2]) < 0.9 ? [u[1], -u[0], 0] : [1, 0, 0], sn = Math.hypot(...side), v: Vec = [side[0] / sn, side[1] / sn, side[2] / sn];
  const w: Vec = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const place = (p: Vec) => {
    const off: Vec = [p[0] - a.elbow[0], p[1] - a.elbow[1], p[2] - a.elbow[2]];
    const along = off[0] * u[0] + off[1] * u[1] + off[2] * u[2], x = off[0] * v[0] + off[1] * v[1] + off[2] * v[2], y = off[0] * w[0] + off[1] * w[1] + off[2] * w[2];
    return { bin: `${Math.floor(along / 10)}:${Math.floor((Math.atan2(y, x) * 180 / Math.PI + 180) / 15)}`, radius: Math.hypot(x, y) };
  };
  const outside = new Map<string, number>(), upperPoints = cornersOfPart(upperCuff).map(point => moved(carry.upper, point));
  for (const point of upperPoints) { const { bin, radius } = place(point); outside.set(bin, Math.max(outside.get(bin) ?? 0, radius)); }
  const forePoints = spread(cornersOfPart(foreCuff), 400).map(point => moved(carry.fore, point));
  let deepest = -Infinity;
  for (const point of forePoints) {
    const { bin, radius } = place(point), edge = outside.get(bin);
    if (edge !== undefined) deepest = Math.max(deepest, edge - radius);
  }
  if (deepest > 0) return deepest;
  let gap = Infinity;
  for (const p of forePoints) for (const q of upperPoints) gap = Math.min(gap, Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
  return -gap;
}

/** Where a reach stops short of the study's peak, because the hand, or what is worn on the forearm or the hand, meets the
 * rest of the body. */
export interface ReachStop {
  /** The share of the study's motion it stops at, on the way out. */
  share: number;
  /** The worn arm where it stops, and at the study's peak. */
  arm: ArmPose;
  peak: ArmPose;
  /** What meets the body just past the stop, and the body there, in words. */
  by: string;
  against: string;
}

/** Each activity's results: its readings at each share it is looked at, and the part nearest the skin there. */
export interface ActivityReading {
  /** The activity as the person does it: the study's motion, or the reach stopped where `stop` says. */
  activity: Activity;
  /** Where the person stops the reach short of the study's peak, or null where they reach it. */
  stop: ReachStop | null;
  findings: Finding[];
  nearest: { share: number; partId: string; partName: string; gapMm: number }[];
  surroundings: Surroundings;
}

export interface Everyday {
  prep: Prepared;
  readings: ActivityReading[];
  checks: ArmCheck[];
  /** The elbow's bend at which the cuffs first meet, or null where they do not by FULL_BEND_DEG. */
  cuffsMeetDeg: number | null;
}

/** The surroundings of an activity, placed against the body and what lies flat on it in its first pose; a doorway's wall
 * is placed across the walk where the body is in it, so the moments the checks read are in the doorway. */
export function surroundingsFor(prep: Prepared, activity: Activity): Surroundings {
  if (!activity.surroundings.length) return { slabs: [], doorway: null };
  const pose = everydayPose(prep, activity, activity.surroundings.includes('doorway') ? IN_DOORWAY_SHARE : 0), positions = bodySurface(prep.input.skin, pose.posed).positions;
  const groups = Array.from({ length: positions.length / 3 }, (_, i) => prep.input.skin.groups[i * 4]!);
  const flat = pose.parts.filter(part => FLAT.has(part.id)).flatMap(cornersOfPart);
  return surroundingsOf(activity, { posed: pose.posed, side: prep.side, positions, groups, flat });
}

/** The part nearest the skin, of those that are not worn against it. */
function nearestPart(prep: Prepared, pose: EverydayPose, surface: BodySurface): ActivityReading['nearest'][number] | null {
  let best: ActivityReading['nearest'][number] | null = null;
  for (const part of judged(pose.parts)) {
    if (FLAT.has(part.id) || part.id === 'stop-button') continue;
    const m = pose.carry[carrierOf(part.id)];
    const points = CABLES.includes(part.id as typeof CABLES[number]) ? spread(filled(part.path ?? [], 8), NEAR_PROBES) : spread(prep.probes.get(part.id)!, NEAR_PROBES).map(point => moved(m, point));
    for (const point of points) {
      const gap = skinNearest(surface, point, 80).distanceMm;
      if (!best || gap < best.gapMm) best = { share: pose.share, partId: part.id, partName: part.name, gapMm: gap };
    }
  }
  return best;
}

/** The space the person and what is round them take up through an activity, for framing the view: the skin at its start,
 * middle and end, and the surroundings. */
export function activityBounds(prep: Prepared, reading: ActivityReading): { min: Vec; max: Vec } {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const take = (p: ArrayLike<number>, i = 0) => { for (let axis = 0; axis < 3; axis++) { min[axis] = Math.min(min[axis]!, p[i + axis]!); max[axis] = Math.max(max[axis]!, p[i + axis]!); } };
  const positions = new Float32Array(prep.input.skin.positions.length);
  for (const share of [0, 0.5, 1]) {
    skinOf(prep.input.skin, activityBody(prep.input.wearer.posed.body, reading.activity, share, prep.side, prep.shoulderAt).posed, positions);
    for (let i = 0; i < positions.length; i += 3) take(positions, i);
  }
  for (const slab of reading.surroundings.slabs) { take(slab.low); take(slab.high); }
  return { min: [min[0]!, min[1]!, min[2]!], max: [max[0]!, max[1]!, max[2]!] };
}

/** What each check reads in one pose: where parts press, how near the cables come to the skin, how far the device's joints
 * come apart, how far parts reach into what is round the person, and going through a doorway, how wide they are across. */
export function findingsAt(prep: Prepared, pose: EverydayPose, surface: BodySurface, around: Surroundings): Finding[] {
  return [
    ...pressesIn(prep, pose, surface), ...cablesAcross(prep, pose, surface), ...jointsApart(prep, pose), ...intoSurroundings(prep, pose, around),
    ...(pose.activity.id === 'doorway' ? widthAcross(prep, pose, surface) : []),
  ];
}

/** What the device adds round the arm in a pose, against a coat sleeve's ease. */
export const sleeveAt = (prep: Prepared, pose: EverydayPose): Finding[] => underSleeve(prep, pose, bodySurface(prep.input.skin, pose.posed));

/** Between two looks along a reach's way out, at most this many degrees of the joint that moves furthest: the hand, some
 * 600 mm from the shoulder, moves about 100 mm, a hand's width, so it can pass into the body and out again between two
 * looks only across less of the body than that. The step it first meets the body in is then halved this many times, to
 * a third of a degree. */
const STOP_LOOK_DEG = 10;
const STOP_STEPS = 5;

type Meeting = { by: string; against: string };

/** What meets the rest of the body at a share of an activity: the hand as the view draws it, or a hard piece of what is
 * worn on the forearm or the hand, inside the body without the worn forearm and hand past the rounding; or null where
 * none is. That body leaves out what the hand and the parts on the forearm rest on or move with. Points named in
 * `resting` are passed over; given `all`, every point that meets the body is named in it, not only the first. */
function meetsBody(prep: Prepared, activity: Activity, share: number, resting: ReadonlySet<string>, all?: Set<string>): Meeting | null {
  const posed = activityBody(prep.input.wearer.posed.body, activity, share, prep.side, prep.shoulderAt).posed;
  const rest = bodySurface(prep.rest, posed), carry = carriersOf(posed, prep.side);
  const on = { fore: carry.fore.clone().multiply(prep.undo.fore), elbow: carry.elbow.clone().multiply(prep.undo.elbow) };
  const meets = (key: string, point: Vec, by: string): Meeting | null => {
    if (resting.has(key) || !insideBody(rest, point)) return null;
    const close = skinNearest(rest, point, 40), near = close.group >= 0 ? close : skinNearest(rest, point, DEEP_MM);
    if (-near.distanceMm <= SLACK_MM) return null;
    all?.add(key);
    return { by, against: groupWords(near.group, prep.side) };
  };
  const { positions } = rest, hand = 'drawn' in prep.hand
    ? prep.hand.drawn.map(point => moved(on.fore, point))
    : prep.hand.own.map((i): Vec => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]);
  let first: Meeting | null = null;
  for (let i = 0; i < hand.length; i++) {
    const met = meets(`hand ${i}`, hand[i]!, 'the hand');
    if (met && !all) return met;
    first ??= met;
  }
  for (const part of judged(prep.input.parts)) {
    const carrier = carrierOf(part.id);
    if ((carrier !== 'fore' && carrier !== 'elbow') || LIES_ON_SKIN(part)) continue;
    const probes = prep.probes.get(part.id)!;
    for (let j = 0; j < probes.length; j++) {
      const met = meets(`${part.id} ${j}`, moved(on[carrier], probes[j]!), `the ${part.name.toLowerCase()}`);
      if (met && !all) return met;
      first ??= met;
    }
  }
  return first;
}

/** Where a person stops a reach short of the study's peak: where the hand, or what is worn on the forearm or the hand,
 * first meets the rest of their body on the way out. What already meets it with the arm at rest, as a large hand against
 * the thigh, is passed over: the reach does not start by meeting it. Null for a motion that is not a reach, and for one
 * clear of the body all the way to its peak. */
export function reachStop(prep: Prepared, activity: Activity): ReachStop | null {
  if (!reachesOut(activity)) return null;
  const resting = new Set<string>();
  meetsBody(prep, activity, 0, new Set(), resting);
  const from = frameAt(activity, 0).arm, peak = frameAt(activity, 0.5).arm;
  const furthest = Math.max(...(Object.keys(peak) as (keyof ArmPose)[]).map(key => Math.abs(peak[key] - from[key])));
  const looks = Math.max(1, Math.ceil(furthest / STOP_LOOK_DEG));
  // How far along the way out, each joint alike: 0 at rest, 1 at the peak.
  let clear = 0, meets = 1, met: Meeting | null = null;
  for (let i = 1; i <= looks && !met; i++) {
    met = meetsBody(prep, activity, reachShare(i / looks), resting);
    if (met) meets = i / looks; else clear = i / looks;
  }
  if (!met) return null;
  // Clear at one look and meeting the body at the next: where it first meets is between them, found by halving.
  for (let k = 0; k < STOP_STEPS; k++) {
    const mid = (clear + meets) / 2, at = meetsBody(prep, activity, reachShare(mid), resting);
    if (at) { meets = mid; met = at; } else clear = mid;
  }
  const share = reachShare(clear);
  return { share, arm: frameAt(activity, share).arm, peak, by: met.by, against: met.against };
}

/** Reads one activity at each share it is looked at, as the person does it: a reach stopped where the hand, or what is
 * worn on the forearm or the hand, first meets the body. */
export function readActivity(prep: Prepared, study: Activity): ActivityReading {
  const stop = reachStop(prep, study), activity = stop ? stoppedAt(study, stop.share) : study;
  const surroundings = surroundingsFor(prep, activity), findings: Finding[] = [], nearest: ActivityReading['nearest'] = [];
  for (const share of activity.looks) {
    const pose = everydayPose(prep, activity, share), surface = bodySurface(prep.input.skin, pose.posed);
    const found = findingsAt(prep, pose, surface, surroundings);
    findings.push(...found);
    const near = nearestPart(prep, pose, surface);
    if (near) nearest.push(near);
    // Where nothing presses, how near the nearest part comes says how far from pressing the device is.
    if (near && near.gapMm >= 0 && !found.some(finding => finding.check === 'presses')) {
      findings.push({ check: 'presses', activity: activity.id, share, arm: pose.arm, partId: near.partId, partName: near.partName, against: 'the skin', mm: near.gapMm, fails: false });
    }
  }
  // A sleeve goes over the device as it is on the arm, whatever the arm's pose: it is read on the design's own pose, where
  // every part is where the layout puts it.
  if (activity.id === 'coat') findings.push(...sleeveAt(prep, poseOf(prep, activity, 0, prep.input.wearer.posed)));
  return { activity, stop, findings, nearest, surroundings };
}

/** The cuffs at the elbow's fullest bend, and the bend at which they first meet, every 5° from 90°. */
export function cuffsAtFullBend(prep: Prepared): { finding: Finding | null; meetsDeg: number | null } {
  const bend = prep.activities.find(activity => activity.id === 'bend')!, peak = frameAt(bend, 0.5);
  const at = cuffOverlap(prep, FULL_BEND_DEG);
  if (at === null) return { finding: null, meetsDeg: null };
  let meetsDeg: number | null = null;
  if (at > -SLACK_MM) for (let deg = 90; deg <= FULL_BEND_DEG; deg += 5) { const overlap = cuffOverlap(prep, deg); if (overlap !== null && overlap > -SLACK_MM) { meetsDeg = deg; break; } }
  const fails = at > SLACK_MM;
  return {
    finding: { check: 'cuffs', activity: 'bend', share: 0.5, arm: peak.arm, partId: 'forearm-cuff', partName: 'Forearm cuff', against: 'the upper arm cuff', mm: Math.abs(at), fails },
    meetsDeg,
  };
}

/* ---- In words ---- */

const round = (mm: number) => (mm >= 10 ? Math.round(mm) : Math.round(mm * 10) / 10);
/** The worn arm's pose in a few words. */
export function poseWords(arm: ArmPose): string {
  const deg = (value: number) => `${Math.round(value)}°`;
  const forward = arm.flexionDeg >= 0 ? `${deg(arm.flexionDeg)} forward` : `${deg(-arm.flexionDeg)} back`;
  const out = arm.abductionDeg >= 0 ? `${deg(arm.abductionDeg)} out` : `${deg(-arm.abductionDeg)} across`;
  return `shoulder ${forward} and ${out}, elbow bent ${deg(arm.elbowDeg)}`;
}

/** A reach stopped short, in words: what meets the body, where the worn arm stops and the study's peak it falls short of.
 * `brief` leaves out where the arm stops, for beside the arm's angles. */
export function stopWords(stop: ReachStop, brief = false): string {
  const met = `${stop.by[0]!.toUpperCase()}${stop.by.slice(1)} meets ${stop.against}`;
  return brief ? `${met}, short of the study’s ${poseWords(stop.peak)}.` : `${met}, so the person stops at ${poseWords(stop.arm)}, short of the study’s ${poseWords(stop.peak)}.`;
}

interface CheckSpec { label: string; basis: string; limit: string; fix: (worst: Finding, prep: Prepared) => string }
const SPECS: Record<EverydayCheckId, CheckSpec> = {
  presses: {
    label: 'Presses only where it is worn',
    basis: 'No hard part may press into the skin (the worn drawing’s own limit), and each part may rest only where it is worn: the harness and the back plate on the trunk, each cuff on its own part of the arm, the hand assist on the forearm and hand. Every part judged is hard, with no padding, and each of its pieces is read; the webbing, the hand assist’s thumb strap with it, and the stop button’s cable lie on the skin and go with it, so they are not judged. A reach that would carry the hand, or anything hard worn on the forearm or the hand, into the rest of the body stops where they first meet, as a person’s does; the activity says how far short of the study’s angles that is.',
    limit: 'its padding',
    fix: (worst) => `Move the ${worst.partName.toLowerCase()} ${round(worst.mm)} mm clear of ${worst.against}, or shape it round ${worst.against} with padding there.`,
  },
  'cable-elbow': cableSpec('elbow'), 'cable-armpit': cableSpec('armpit'), 'cable-neck': cableSpec('neck'), 'cable-face': cableSpec('face'),
  cuffs: {
    label: 'Cuffs clear of each other at full bend',
    basis: `The elbow bends to ${FULL_BEND_DEG}°: ${'Soucie JM et al. Range of motion measurements: reference values and a database for comparison studies. Haemophilia 17(3), 2011 (150.0° for women and 144.6° for men aged 20 to 44). https://doi.org/10.1111/j.1365-2516.2010.02399.x'}; the cuffs may touch but not meet past that, 0 mm.`,
    limit: '0 mm',
    fix: (worst) => `End the forearm cuff or the upper arm cuff ${round(worst.mm)} mm further from the elbow, or cut both back on the inside of the elbow, so the elbow bends to ${FULL_BEND_DEG}° before they meet.`,
  },
  chair: furnitureSpec('Clear of the chair', 'the backrest or the seat', 'Keep it within the back’s own depth or above the backrest’s top'),
  armrests: furnitureSpec('Clear of the armrests', 'an armrest', 'Keep it above the forearm’s underside or beside the armrest'),
  table: furnitureSpec('Clear of the table', 'the table top', 'Keep it above the forearm’s underside where it rests on the table'),
  'door-frame': furnitureSpec('Clear of the door frame', 'a door jamb', 'Bring it in toward the body', true),
  bed: furnitureSpec('Clear of the bed', 'the mattress', 'Keep it within the back’s own depth, so the person can lie on their back'),
  'doorway-width': {
    label: 'Narrower than an accessible doorway',
    basis: `The person and the device, across at the widest, against the narrowest clear width an accessible door may have, 32 in (812.8 mm): ${SURROUNDING_SOURCES.ada}`,
    limit: `${round(DOOR_CLEAR_MM)} mm`,
    fix: (worst) => `Make the person with the device ${round(worst.mm)} mm narrower: the ${worst.partName.toLowerCase()} sets the widest side.`,
  },
  joints: {
    label: 'The device’s joints follow the arm’s',
    basis: 'Strapped to the arm, each half of a device joint goes where the arm takes it; the halves may come apart by no more than the cuffs’ liner, the only give between the device and the arm. The device’s shoulder turns about three axes that meet at the person’s shoulder, as the arm is raised forward, swung out and turned about its length; its elbow about one, square to the plane the layout is drawn in; the forearm’s bar holds the forearm cuff through a ring bearing that lets the cuff turn about the forearm’s length.',
    limit: 'the cuffs’ liner',
    fix: (worst) => worst.against === 'at the shoulder'
      ? `Let the device’s shoulder turn out to the side and about the arm’s length as well as forward and back, about the person’s own shoulder, so its two halves stay together: today they come ${round(worst.mm)} mm apart.`
      : worst.against.startsWith('at the shoulder, ')
        ? `Put the ${worst.partName.toLowerCase()}’s axis back through the person’s shoulder, so its two halves stay together ${worst.against.slice('at the shoulder, '.length)}: today they come ${round(worst.mm)} mm apart.`
        : worst.against === 'at the forearm'
        ? `Turn the ring bearing’s races about the line the forearm turns about, so they stay round the cuff: today they come ${round(worst.mm)} mm off it.`
        : `Let the hinge turn the way the arm takes it, so its two halves stay together: today they come ${round(worst.mm)} mm apart.`,
  },
  sleeve: {
    label: 'Fits under a coat sleeve',
    basis: `Round the upper arm at its cuff’s middle and round the forearm every ${SLEEVE_STEP_MM} mm along its cuff, what the device adds to the arm’s own girth, against the most a jacket sleeve leaves round the upper arm, ${SLEEVE_EASE_MM / 10} cm: ${SLEEVE_SOURCE}. No figure was found for the forearm, so the upper arm’s is held there too.`,
    limit: `${SLEEVE_EASE_MM} mm`,
    fix: (worst) => `Bring the parts on the arm ${round(worst.mm)} mm in round it: the ${worst.partName.toLowerCase()} stands furthest out.`,
  },
};
function cableSpec(region: SkinRegion): CheckSpec {
  return {
    label: `Cables clear of ${REGION_NAMES[region]}`,
    basis: `A tight cable that touches ${REGION_NAMES[region]} presses across it, and a cable is 4 mm across, the elbow cable’s sheath 6 mm, with nothing round it, so it may come near but not touch: 0 mm.`,
    limit: '0 mm',
    fix: (worst) => `Run the ${worst.partName.toLowerCase()} ${round(worst.mm)} mm further from ${REGION_NAMES[region]}, over a pulley or a guide that holds it off the skin there.`,
  };
}
function furnitureSpec(label: string, words: string, how: string, door = false): CheckSpec {
  return {
    label,
    basis: door
      ? `Walking straight through, the middle of the body through the middle of a door 32 in (812.8 mm) clear: ${SURROUNDING_SOURCES.ada}. Nothing may reach into the frame: 0 mm.`
      : `Placed against the skin and what lies flat on it (the webbing, the back plate on its pad, the cuffs and the hand assist), ${words} meets nothing else: 0 mm.${label.includes('table') ? ` The table top is under the forearm, within the 28 to 34 in an accessible table may be: ${SURROUNDING_SOURCES.ada}` : ''}`,
    limit: '0 mm',
    fix: (worst) => `${how}: the ${worst.partName.toLowerCase()} reaches ${round(worst.mm)} mm into ${worst.against}.`,
  };
}

const ORDER: readonly EverydayCheckId[] = ['presses', 'cable-elbow', 'cable-armpit', 'cable-neck', 'cable-face', 'cuffs', 'joints', 'chair', 'armrests', 'table', 'door-frame', 'doorway-width', 'bed', 'sleeve'];

/** One check from all its readings: failing where any fails, its worst named, and the other activities it fails in. */
function checkOf(id: EverydayCheckId, findings: readonly Finding[], prep: Prepared, cuffsMeetDeg: number | null): ArmCheck | null {
  const mine = findings.filter(finding => finding.check === id);
  if (!mine.length) return null;
  const spec = SPECS[id], failing = mine.filter(finding => finding.fails);
  const name = (finding: Finding) => prep.activities.find(activity => activity.id === finding.activity)!.label.toLowerCase();
  const pass = failing.length === 0;
  // A joint's reading is how far apart its halves come, so its worst is the largest even on a pass; every other check's
  // passing reading is a clearance, whose worst is the smallest.
  const furthest = (list: readonly Finding[]) => list.reduce((a, b) => (b.mm > a.mm ? b : a));
  const worst = !pass ? furthest(failing) : id === 'joints' ? furthest(mine) : mine.reduce((a, b) => (b.mm < a.mm ? b : a));
  const what = worst.partName.toLowerCase();
  const where = `${name(worst)} (${poseWords(worst.arm)})`;
  let text: string;
  if (id === 'joints') text = pass ? `The device’s joints stay together within the ${round(prep.input.linerMm)} mm liner in every activity: at most ${round(worst.mm)} mm apart, ${worst.against}, in ${where}.` : `In ${where}, the two halves of the device’s joint ${worst.against} come ${round(worst.mm)} mm apart, past the ${round(prep.input.linerMm)} mm liner.`;
  else if (id === 'doorway-width') text = `In ${where}, across at the widest, the person and the device are ${round(worst.mm)} mm ${pass ? 'narrower' : 'wider'} than the ${round(DOOR_CLEAR_MM)} mm doorway; the ${what} stands furthest out on the worn side.`;
  else if (id === 'sleeve') text = pass ? `In ${where}, ${worst.against}, the device adds ${round(SLEEVE_EASE_MM - worst.mm)} mm of girth, within a sleeve’s ${SLEEVE_EASE_MM} mm; the ${what} stands furthest out.` : `In ${where}, ${worst.against}, the device adds ${round(SLEEVE_EASE_MM + worst.mm)} mm of girth, ${round(worst.mm)} mm past a sleeve’s ${SLEEVE_EASE_MM} mm; the ${what} stands furthest out.`;
  else if (id === 'cuffs') text = pass ? `Bending fully, at ${FULL_BEND_DEG}° the cuffs are ${round(worst.mm)} mm apart.` : `Bending fully, at ${FULL_BEND_DEG}° the forearm cuff reaches ${round(worst.mm)} mm into the upper arm cuff${cuffsMeetDeg !== null ? `; they meet at ${cuffsMeetDeg}°` : ''}.`;
  else if (id === 'presses') text = pass ? `No part presses into the skin where it is not worn: the nearest, the ${what}, is ${round(worst.mm)} mm from it in ${where}.` : `In ${where}, the ${what} presses ${round(worst.mm)} mm into ${worst.against}.`;
  else if (id.startsWith('cable-')) text = !pass ? `In ${where}, the ${what} presses ${round(worst.mm)} mm into ${worst.against}.`
    : worst.mm >= CABLE_REACH_MM ? `No tight cable comes within ${CABLE_REACH_MM} mm of ${worst.against} in any activity.`
    : `The nearest a tight cable comes to ${worst.against} is ${round(worst.mm)} mm, the ${what} in ${where}.`;
  else text = pass ? `The nearest part to ${worst.against} is the ${what}, ${round(worst.mm)} mm clear, in ${where}.` : `In ${where}, the ${what} reaches ${round(worst.mm)} mm into ${worst.against}.`;
  const others = [...new Set(failing.filter(finding => finding.activity !== worst.activity).map(name))];
  if (others.length) text += ` It also fails in: ${others.join(', ')}.`;
  const activity = prep.activities.find(each => each.id === worst.activity)!;
  const basis = `${spec.basis} ${activity.label}, where the figure is read: ${activity.source}`;
  return { id: `everyday-${id}`, step: 'everyday', label: spec.label, pass, text: `${text} Limit: ${spec.limit}.`, basis, fix: pass ? null : spec.fix(worst, prep) };
}

/** Every activity read and every check made: what the app works out once the body's skin is loaded. `onActivity` is told
 * after each activity, for a running count. */
export function everydayChecks(input: EverydayInput, onActivity?: (done: number, of: number) => void): Everyday {
  const prep = prepareEveryday(input), readings: ActivityReading[] = [];
  for (const activity of prep.activities) { readings.push(readActivity(prep, activity)); onActivity?.(readings.length, prep.activities.length); }
  return finish(prep, readings);
}

/** The checks from every activity's readings. */
export function finish(prep: Prepared, readings: ActivityReading[]): Everyday {
  const { finding, meetsDeg } = cuffsAtFullBend(prep);
  // The cuffs are read once, bending fully, and that activity's reading carries them, so what fails in it says so too.
  const read = finding ? readings.map(reading => reading.activity.id === finding.activity ? { ...reading, findings: [...reading.findings, finding] } : reading) : readings;
  const findings = read.flatMap(reading => reading.findings);
  const checks = ORDER.flatMap(id => { const check = checkOf(id, findings, prep, meetsDeg); return check ? [check] : []; });
  return { prep, readings: read, checks, cuffsMeetDeg: meetsDeg };
}

export type { Prepared as EverydayPrepared };
