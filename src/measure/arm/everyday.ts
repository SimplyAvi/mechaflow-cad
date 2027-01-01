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
import { filled, minus, plus, times, tube, unitOf, type WornMesh, type WornPart } from '../../body/wornShapes';
import { ON_IT_MM, REACH_SOURCE, reachFor, type ReachPlace } from '../../body/reach';
import { HARNESS, trunkOf } from '../../body/harness';
import { LOAD, LOAD_SOURCES, weightOn } from './dayToDay';
import { SENSING } from './faults';
import type { ArmCheck, ArmLimit } from './standard';
import { takingOff } from './stopping';
import type { DrawnForearm, Wearer } from './wearer';
import { WORN } from './worn';

/** The piece of the person a part is strapped to, or the device's link it rides on: `flexion` the shoulder's flexion link,
 * turned about the line across the shoulders as the arm is raised forward; `abduction` the abduction link, turned on it as
 * the arm swings out; `elbow` the forearm bent at the elbow and not turned about its length, as the forearm's bar is behind
 * its ring bearing, with what hangs on the bar's end; `fore` the forearm turned as the hand is. */
export type Carrier = 'trunk' | 'flexion' | 'abduction' | 'upper' | 'elbow' | 'fore';
const ON_FLEXION = new Set(['flexion-link', 'abduction-bearing', 'shoulder-pulley']);
const ON_ABDUCTION = new Set(['abduction-link', 'shoulder-joint']);
const ON_UPPER = new Set(['upper-cuff', 'upper-straps', 'upper-bar', 'sheath-stop', 'elbow-hinge', 'upper-guard', 'upper-guard-fixing']);
const ON_ELBOW = new Set(['forearm-bar', 'elbow-pulley', 'forearm-ring', 'powered-grip', 'forearm-guard', 'forearm-guard-fixing']);
const ON_FORE = new Set(['forearm-cuff', 'forearm-straps', 'hand-assist', 'palm-hook']);
export const carrierOf = (id: string): Carrier => (ON_FLEXION.has(id) ? 'flexion' : ON_ABDUCTION.has(id) ? 'abduction' : ON_UPPER.has(id) ? 'upper' : ON_ELBOW.has(id) ? 'elbow' : ON_FORE.has(id) ? 'fore' : 'trunk');
/** The cables that are pulled tight, re-run straight between their fittings in each pose, and the elbow cable's sheath,
 * which is run the same way between its end on the back frame, the upper bar's top and its stop. */
const CABLES = ['elbow-cable', 'shoulder-cable', 'elbow-sheath'] as const;
/** What the shoulder release parts from the back frame and leaves strapped on the arm (stopping.ts, takingOff): everything
 * the arm carries, from the shoulder's flexion link down. Its pin is the axle the link turns on in the flexion bearing,
 * which stays on the frame. */
export const carriedByTheArm = (id: string): boolean => carrierOf(id) !== 'trunk';
/** And what comes away with it: the cables, freed by the release from their drums, and the elbow cable's sheath, freed by it
 * from its end on the frame, hang loose from the sectors and the upper bar they are tied to. */
export const withTheArm = (id: string): boolean => carriedByTheArm(id) || (CABLES as readonly string[]).includes(id);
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
/** At most this many of a piece's points are asked about, spread through its mesh, where a check reads a spread of them:
 * how near the motors come to the skin and the part nearest it. */
const PROBES = 90;
/** The longest edge, mm, between the points of a hard piece the presses check, a reach's stop and what is round the
 * person read: every corner of its mesh, and the new corners of its triangles halved across their longest edge until none
 * is longer. Every place on its faces is then within SURFACE_MM / √3 of a point read, and skin of radius R mm can come
 * into a face between those points by at most (SURFACE_MM / √3)² / 2R: under SLACK_MM for skin of 8.3 mm radius or more,
 * about a finger's. The corners alone are up to 75 mm apart on the parts drawn today. */
const SURFACE_MM = 5;
/** The most of the drawn hand's skin points asked about in finding where a reach stops: about as many as the body's own
 * hand has, some 6 mm apart. */
const HAND_POINTS = 1600;
/** For the part nearest the skin, at most this many. */
const NEAR_PROBES = 24;
/** The most a coat sleeve has round the upper arm beyond the arm itself, mm: the largest preferred ease Kim, Nam and Han
 * found for men's jackets, 5.86 cm. */
export const SLEEVE_EASE_MM = 58.6;
const SLEEVE_SOURCE = 'Kim IH, Nam YJ, Han H. A quantification of the preferred ease allowance for the men’s formal jacket patterns. Fashion and Textiles 6, 5, 2019: a preferred ease round the upper arm of 1.58 to 5.86 cm. https://doi.org/10.1186/s40691-018-0165-x';
/** Why the upper arm's ease is not too strict over the elbow: the one published figure found for the elbow, a dressmakers'
 * chart of least ease, gives a sleeve less there than round the upper arm: 1.75 to 3 in against 3.5 to 5 in for a lined
 * jacket, 2.5 to 4 in against 4.5 to 6 in for a lined coat. Its inches are larger than the study's preferred ease, so
 * only their share is said beside the study's figure. */
const SLEEVE_ELBOW_SOURCE = 'At the elbow that is the lenient choice: a dressmakers’ chart of the least ease a garment needs, on another scale than the study’s preferred ease, gives a lined jacket’s or coat’s sleeve half to two thirds as much at the elbow as round the upper arm (Association of Sewing and Design Professionals. Minimum ease comparison chart, 2008, reproduced at https://knititnow.com/reference/minimum-ease-chart).';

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
  /** What the harness carries, kg: the machine as the mass budget weighs it and what the back plate carries besides
   * (dayToDay.ts, carriedBy). */
  carriedKg: number;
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
  /** Each hard part's surface read all over (surfaceOf), but the cables', which are run again in each pose. */
  surfaces: Map<string, Float64Array>;
  /** A ball round each of those surfaces (ballRound). */
  balls: Map<string, Ball>;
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
/** The points of a part a spread of them is read at: up to PROBES of each of its hard pieces, so a small piece beside a
 * large one, as a finger ring beside the hand piece, is read as well as the large one. Webbing is not asked about. */
const probesOf = (part: WornPart): Vec[] => part.shapes.filter(shape => !shape.webbing).flatMap(shape => spread(cornersOf(shape.mesh), PROBES));
/** Every point of a part's hard pieces a check that reads it all over reads, three numbers each: each corner, and each
 * new corner of halving their triangles across the longest edge until none is longer than SURFACE_MM. Two triangles halve
 * the edge they share into the same points, and a corner drawn twice is one place, so each is kept once. Webbing is not
 * read. */
function surfaceOf(part: WornPart): Float64Array {
  const kept = keptOnce();
  const apart = (p: Vec, q: Vec) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const split = (p: Vec, q: Vec, r: Vec): void => {
    const m: Vec = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2];
    kept.keep(m[0], m[1], m[2]);
    halve(p, m, r);
    halve(m, q, r);
  };
  const halve = (a: Vec, b: Vec, c: Vec): void => {
    const ab = apart(a, b), bc = apart(b, c), ca = apart(c, a), longest = Math.max(ab, bc, ca);
    // Written as not longer than, so a corner that is not a number ends the halving rather than halving without end.
    if (!(longest > SURFACE_MM)) return;
    if (longest === ab) split(a, b, c);
    else if (longest === bc) split(b, c, a);
    else split(c, a, b);
  };
  for (const shape of part.shapes) {
    if (shape.webbing) continue;
    const corners = cornersOf(shape.mesh), { indices } = shape.mesh;
    for (const corner of corners) kept.keep(corner[0], corner[1], corner[2]);
    for (let t = 0; t < indices.length; t += 3) halve(corners[indices[t]!]!, corners[indices[t + 1]!]!, corners[indices[t + 2]!]!);
  }
  return Float64Array.from(kept.points);
}

/** A ball that holds every point of a part's surface, in the pose the design is drawn in. */
interface Ball { centre: Vec; radiusMm: number }
/** The ball round points, three numbers each, about the middle of the box they fill. */
function ballRound(points: Float64Array): Ball {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) { low[i % 3] = Math.min(low[i % 3]!, points[i]!); high[i % 3] = Math.max(high[i % 3]!, points[i]!); }
  const centre: Vec = [(low[0]! + high[0]!) / 2, (low[1]! + high[1]!) / 2, (low[2]! + high[2]!) / 2];
  let radiusMm = 0;
  for (let i = 0; i < points.length; i += 3) radiusMm = Math.max(radiusMm, Math.hypot(points[i]! - centre[0], points[i + 1]! - centre[1], points[i + 2]! - centre[2]));
  return { centre, radiusMm };
}

const BITS = new Float64Array(1), WORDS = new Uint32Array(BITS.buffer);
/** A number's 64 bits folded into a running FNV-1a hash. */
const hashed = (value: number, hash: number): number => {
  BITS[0] = value;
  return Math.imul(Math.imul(hash ^ WORDS[0]!, 0x01000193) ^ WORDS[1]!, 0x01000193);
};
/** Points kept once each, three numbers each, in the order first kept: a point at exactly the place of one kept already is
 * that point. Each is found by a hash of its numbers in an open table, not by a text key: a new string for every point made
 * preparing the checks, which runs again each time the design changes, take four times as long. */
function keptOnce(): { keep: (x: number, y: number, z: number) => void; points: number[] } {
  const points: number[] = [];
  let table = new Int32Array(1 << 10).fill(-1);
  const slotOf = (x: number, y: number, z: number, within: Int32Array): number => {
    const mask = within.length - 1;
    // Minus zero equals zero but has other bits; plus zero it is zero, so the two hash alike.
    for (let slot = hashed(z + 0, hashed(y + 0, hashed(x + 0, 0x811c9dc5))) & mask; ; slot = (slot + 1) & mask) {
      const at = within[slot]!;
      if (at < 0 || (points[at] === x && points[at + 1] === y && points[at + 2] === z)) return slot;
    }
  };
  const keep = (x: number, y: number, z: number): void => {
    const slot = slotOf(x, y, z, table);
    if (table[slot]! >= 0) return;
    table[slot] = points.length;
    points.push(x, y, z);
    // Kept no more than half full, so a point is found a slot or two from where its hash puts it.
    if (points.length / 3 * 2 > table.length) {
      const grown = new Int32Array(table.length * 2).fill(-1);
      for (let i = 0; i < points.length; i += 3) grown[slotOf(points[i]!, points[i + 1]!, points[i + 2]!, grown)] = i;
      table = grown;
    }
  };
  return { keep, points };
}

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
  const surfaces = new Map<string, Float64Array>(), balls = new Map<string, Ball>();
  for (const part of parts) {
    const cable = CABLES.includes(part.id as typeof CABLES[number]);
    probes.set(part.id, part.path && cable ? spread(filled(part.path, 8), PROBES) : probesOf(part));
    if (cable || part.leftAsIs || (LIES_ON_SKIN(part) && FLAT.has(part.id))) continue;
    const surface = surfaceOf(part);
    surfaces.set(part.id, surface);
    balls.set(part.id, ballRound(surface));
  }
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
    input, side, shoulderAt: armJoints(wearer.posed, side).shoulder, design, undo, probes, surfaces, balls, cables,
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

/** Point `index` of `from`, three numbers each, carried by `m` and written into `to`, which is returned: the checks read
 * tens of thousands of points in each pose, one at a time, so none is made anew. */
function carriedPoint(from: ArrayLike<number>, index: number, m: Matrix4, to: [number, number, number]): Vec {
  const e = m.elements, x = from[index * 3]!, y = from[index * 3 + 1]!, z = from[index * 3 + 2]!;
  to[0] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
  to[1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
  to[2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
  return to;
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
      ...(part.fastens ? { fastens: part.fastens.map(closure => ({ ...closure, at: moved(m, closure.at), facing: turned(m, closure.facing) })) } : {}),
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
  | 'presses' | 'cable-elbow' | 'cable-armpit' | 'cable-neck' | 'cable-face' | 'cuffs' | 'chair' | 'armrests' | 'car-seat' | 'table'
  | 'door-frame' | 'doorway-width' | 'bed' | 'joints' | 'sleeve' | 'warm' | 'head-height' | 'fastenings' | 'straps' | 'emergency';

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
  /** A time instead of a distance, s: how long taking the device off takes. */
  seconds?: number;
  /** A pressure as well, kPa: what a strap presses on the skin over the length `mm` it bears on. */
  kpa?: number;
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
/** How far skin is looked for from a point inside the body, nearest first: most such points are a part resting a few
 * millimetres into the skin it is worn on, and a search reads every triangle in the grid's boxes it reaches. */
const SKIN_REACHES_MM = [5, 40, DEEP_MM] as const;

/** The skin nearest a point inside the body: looked for close by first, and one further in found where it is, so its
 * depth is read whole rather than as a search's own reach. */
function skinOver(surface: BodySurface, point: Vec): ReturnType<typeof skinNearest> {
  let near = skinNearest(surface, point, SKIN_REACHES_MM[0]);
  for (const reach of SKIN_REACHES_MM.slice(1)) if (near.group < 0) near = skinNearest(surface, point, reach);
  return near;
}

/** A tight cable's radius, mm, and 0 for any other part: its points are read on its own surface. */
const cableRadiusOf = (part: WornPart): number => (CABLES.includes(part.id as typeof CABLES[number]) ? CABLE_RADIUS_MM[part.id as typeof CABLES[number]] : 0);

const AS_IS = new Matrix4();
/** The points of a part read all over in a pose, three numbers each, and what carries them there: a cable's
 * middle line, run again between its fittings, every SURFACE_MM along it, where it is; any other part's surface
 * (surfaceOf), with what it is strapped to. */
function surfaceIn(prep: Prepared, pose: EverydayPose, part: WornPart): { points: ArrayLike<number>; m: Matrix4 } {
  if (CABLES.includes(part.id as typeof CABLES[number])) return { points: filled(part.path ?? [], SURFACE_MM).flat(), m: AS_IS };
  return { points: prep.surfaces.get(part.id)!, m: pose.carry[carrierOf(part.id)] };
}

/** Where each part presses into the skin past its padding, other than where it is worn: read all over each hard piece,
 * and a cable as far out from its middle line as its radius, so one lying across the skin presses by how far its middle
 * line is nearer the skin than that. */
function pressesIn(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  const out: Finding[] = [], point: [number, number, number] = [0, 0, 0];
  for (const part of judged(pose.parts)) {
    if (LIES_ON_SKIN(part)) continue;
    const rests = restsOn(part.id, prep.side), { points, m } = surfaceIn(prep, pose, part);
    const radius = cableRadiusOf(part);
    let worst = SLACK_MM, against = '';
    for (let i = 0; i < points.length / 3; i++) {
      carriedPoint(points, i, m, point);
      const inside = insideBody(surface, point);
      if (!inside && !radius) continue;
      const near = inside ? skinOver(surface, point) : skinNearest(surface, point, radius);
      if ((!inside && near.group < 0) || (near.group >= 0 && rests.has(near.group))) continue;
      const depth = radius - near.distanceMm;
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

/** More than rounding adds to where a carried point is read, mm: a bound on how far in a part reaches is held this much
 * past its sum, so a part level with the furthest found is still read. */
const ROUNDING_MM = 1e-6;
const CHECK_OF_KIND = { chair: 'chair', armrests: 'armrests', 'car-seat': 'car-seat', table: 'table', doorway: 'door-frame', bed: 'bed' } as const;

/** How far each part reaches into what is round the person; what lies flat on the skin is what it is placed against.
 * Each part is read where the presses check reads it (surfaceIn). A piece's faces are flat, so against a slab's own flat
 * face a corner is the furthest any of it reaches; a slab's edge can come at a face between its corners, and the places
 * across the face find it there. How far a point is into a slab changes by no more than the point moves (intoSlab), so
 * nowhere on a piece is more than SURFACE_MM / √3 further in than the reading. A tight cable reaches its radius further
 * than its middle line. */
function intoSurroundings(prep: Prepared, pose: EverydayPose, around: Surroundings): Finding[] {
  const kinds = pose.activity.surroundings.map(kind => ({ kind, worst: null as { part: WornPart; slab: Slab; mm: number } | null }));
  const slabs = kinds.flatMap(of => around.slabs.filter(slab => slab.kind === of.kind).map(slab => ({ slab, of })));
  if (!slabs.length) return [];
  const point: [number, number, number] = [0, 0, 0];
  for (const part of judged(pose.parts)) {
    if (FLAT.has(part.id)) continue;
    const { points, m } = surfaceIn(prep, pose, part), radius = cableRadiusOf(part), ball = prep.balls.get(part.id);
    // By the same rule no point of a part is further into a slab than its ball's middle by more than the ball's radius,
    // which the part keeps as it is carried, by a turn and a move alone. Where that is short of the furthest found, the
    // part is not read against that slab: most parts are far from each slab, and reading them all against every slab took
    // the checks a twentieth longer. A cable, run again in each pose, has no ball and is read against every slab, as is a
    // part whose bound is not a number.
    const middle = ball ? carriedPoint(ball.centre, 0, m, point) : null, reachMm = ball ? ball.radiusMm + ROUNDING_MM : 0;
    const near = middle ? slabs.filter(({ slab, of }) => !of.worst || !(intoSlab(slab, middle) + reachMm < of.worst.mm)) : slabs;
    if (!near.length) continue;
    for (let i = 0; i < points.length / 3; i++) {
      carriedPoint(points, i, m, point);
      for (let k = 0; k < near.length; k++) {
        const { slab, of } = near[k]!, into = intoSlab(slab, point) + radius;
        if (!of.worst || into > of.worst.mm) of.worst = { part, slab, mm: into };
      }
    }
  }
  return kinds.flatMap(({ kind, worst }): Finding[] => {
    if (!worst) return [];
    const fails = worst.mm > SLACK_MM;
    return [{
      check: CHECK_OF_KIND[kind], activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: worst.part.id, partName: worst.part.name,
      against: `the ${worst.slab.name.toLowerCase()}`, mm: fails ? worst.mm : Math.max(0, -worst.mm), fails,
    }];
  });
}

/** The person and the device's width across, against the narrowest accessible door: every point of the skin, every
 * corner of each part's hard pieces, which is as far across as a piece with flat faces reaches, and each tight cable out
 * to its radius. */
function widthAcross(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  let low = Infinity, high = -Infinity, lowBy = 'Body', highBy = 'Body';
  const { positions } = surface;
  for (let i = 1; i < positions.length; i += 3) { low = Math.min(low, positions[i]!); high = Math.max(high, positions[i]!); }
  const reaches = (part: WornPart, from: number, to: number) => {
    if (from < low) { low = from; lowBy = part.name; }
    if (to > high) { high = to; highBy = part.name; }
  };
  for (const part of judged(pose.parts)) {
    if (CABLES.includes(part.id as typeof CABLES[number])) {
      const radius = cableRadiusOf(part);
      for (const at of part.path ?? []) reaches(part, at[1] - radius, at[1] + radius);
      continue;
    }
    for (const shape of part.shapes) {
      if (shape.webbing) continue;
      const { positions: corners } = shape.mesh;
      for (let i = 1; i < corners.length; i += 3) reaches(part, corners[i]!, corners[i]!);
    }
  }
  const width = high - low, out = prep.side === 'left' ? highBy : lowBy, fails = width > DOOR_CLEAR_MM;
  return [{ check: 'doorway-width', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: null, partName: out, against: 'the doorway', mm: fails ? width - DOOR_CLEAR_MM : DOOR_CLEAR_MM - width, fails }];
}

/** Between the places a coat sleeve is read, along each cuff and between the two, mm. */
const SLEEVE_STEP_MM = 5;
/** How far in from each end of a cuff its first and last readings are, mm: off the cuff's end faces, so the cut goes
 * through its walls. Between the cuffs the arm is read from as far beyond each cuff's end, so the cut misses them. */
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

/** How far round the arm the device adds to the arm's own girth, against a coat sleeve's ease: the skin and every part on
 * the arm cut through every SLEEVE_STEP_MM along each cuff and between the two, over the elbow, each read where it is
 * at its worst. The forearm thins toward the wrist while what is on it does not, and toward the shoulder the cut takes in
 * what turns the arm there, so a cuff's middle need not be where it is worst; between the cuffs nothing lies on the arm,
 * and what stands off it there, as the elbow's hinge and its guard do, is what a sleeve pulled over a cuff must first
 * pass. */
function underSleeve(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  const s = SUFFIX[prep.side], joints = armJoints(pose.posed, prep.side);
  // The forearm a sleeve goes over is the one the view draws: the lifelike forearm, carried with the forearm, and what is
  // still drawn of the body's own near the elbow, where the two overlap.
  const drawnFore = prep.input.forearm ? carriedMesh(prep.input.forearm.skin, pose.carry.fore) : null;
  const shownBody: BodySurface = prep.shown ? { ...surface, skin: { ...surface.skin, indices: prep.shown } } : surface;
  const unitOf = (v: Vec): Vec => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };
  const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const onArm = judged(pose.parts).filter(part => carrierOf(part.id) !== 'trunk' || CABLES.includes(part.id as typeof CABLES[number]));
  /** What the device adds round the arm at `centre`, cut square to `normal`, with the part that stands furthest from the
   * arm's line there, or no part where the cut meets none of the device. Null where `skin` gives the cut no outline of
   * the arm to go round. Only what `kept` keeps of the skin and the parts is read. The parts are cut `faces` mm along
   * `normal` from `centre`, and read together round the one outline of the arm. */
  const roundAt = (centre: Vec, normal: Vec, skin: readonly Vec[], kept: (point: Vec) => boolean = () => true, faces: readonly number[] = [0]): { extra: number; part: WornPart | null } | null => {
    const bare = skin.filter(kept);
    if (bare.length < 3) return null;
    const across = unitOf(cross(normal, Math.abs(normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), up = cross(normal, across);
    const perimeter = (points: readonly Vec[]) => { const hull = hullAround(points, across, up); return hull.reduce((sum, point, i) => { const next = hull[(i + 1) % hull.length]!; return sum + Math.hypot(dot(point, across) - dot(next, across), dot(point, up) - dot(next, up)); }, 0); };
    const device: Vec[] = [];
    let widest: { part: WornPart | null; mm: number } = { part: null, mm: 0 };
    for (const part of onArm) for (const shape of part.shapes) for (const face of faces) for (const point of meshCut(shape.mesh, [centre[0] + normal[0] * face, centre[1] + normal[1] * face, centre[2] + normal[2] * face], normal)) {
      if (!kept(point)) continue;
      device.push(point);
      const off: Vec = [point[0] - centre[0], point[1] - centre[1], point[2] - centre[2]], radius = Math.hypot(dot(off, across), dot(off, up));
      if (radius > widest.mm) widest = { part, mm: radius };
    }
    return { extra: perimeter([...bare, ...device]) - perimeter(bare), part: widest.part };
  };
  const finding = (part: WornPart, against: string, extra: number): Finding => {
    const fails = extra > SLEEVE_EASE_MM;
    return { check: 'sleeve', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: part.id, partName: part.name, against, mm: fails ? extra - SLEEVE_EASE_MM : SLEEVE_EASE_MM - extra, fails };
  };
  const upperAxis = unitOf([joints.elbow[0] - joints.shoulder[0], joints.elbow[1] - joints.shoulder[1], joints.elbow[2] - joints.shoulder[2]]);
  const foreAxis = unitOf([joints.wrist[0] - joints.elbow[0], joints.wrist[1] - joints.elbow[1], joints.wrist[2] - joints.elbow[2]]);
  const fromElbow = (point: Vec, axis: Vec) => dot([point[0] - joints.elbow[0], point[1] - joints.elbow[1], point[2] - joints.elbow[2]], axis);
  /** Between `fromMm` and `toMm` from the elbow, toward the hand positive: the arm cut at the elbow and every
   * SLEEVE_STEP_MM from it, the upper arm square to its own line and the forearm to its own. The arm there is the skin
   * of both, whole across the elbow, where neither part's own skin goes all the way round. With the elbow bent in the
   * pose, a cut square to one part would run on through the other lengthwise, so each is read only on its own side of
   * the plane through the elbow that halves the bend, and the elbow itself in that plane, where a sleeve round a bent
   * elbow lies. Null where no part of the device lies between the cuffs. */
  const betweenCuffs = (fromMm: number, toMm: number): Finding | null => {
    const places: number[] = [];
    for (let mm = (Math.floor(fromMm / SLEEVE_STEP_MM) + 1) * SLEEVE_STEP_MM; mm < toMm; mm += SLEEVE_STEP_MM) places.push(mm);
    if (!places.length && toMm > fromMm) places.push((fromMm + toMm) / 2);
    const sum: Vec = [upperAxis[0] + foreAxis[0], upperAxis[1] + foreAxis[1], upperAxis[2] + foreAxis[2]];
    const halves = Math.hypot(sum[0], sum[1], sum[2]) > 1e-6 ? unitOf(sum) : upperAxis;
    let worst: { extra: number; mm: number; part: WornPart } | null = null;
    for (const mm of places) {
      const side = Math.abs(mm) < SLACK_MM ? 0 : Math.sign(mm), normal = side < 0 ? upperAxis : side > 0 ? foreAxis : halves;
      const centre: Vec = [joints.elbow[0] + normal[0] * mm, joints.elbow[1] + normal[1] * mm, joints.elbow[2] + normal[2] * mm];
      const skin = [...cutPoints(shownBody, centre, normal, [`upperarm.${s}`, `forearm.${s}`]), ...(drawnFore ? meshCut(drawnFore, centre, normal) : [])];
      // With the arm straight the elbow guard's two plates end edge to edge in the plane through the elbow, and a cut in
      // that plane alone takes one, both or neither as their corners happen to round. Cut just to either side, a sleeve
      // round the elbow goes round both.
      const read = side ? roundAt(centre, normal, skin, point => side * fromElbow(point, halves) >= -SLACK_MM) : roundAt(centre, normal, skin, undefined, [-SLACK_MM, SLACK_MM]);
      if (read?.part && (!worst || read.extra > worst.extra)) worst = { extra: read.extra, mm, part: read.part };
    }
    if (!worst) return null;
    const where = Math.abs(worst.mm) < SLACK_MM ? 'at the elbow' : `${round(Math.abs(worst.mm))} mm from the elbow toward the ${worst.mm < 0 ? 'shoulder' : 'wrist'}`;
    return finding(worst.part, `between the cuffs, ${where}`, worst.extra);
  };
  const stations = [
    { cuff: 'upper-cuff', group: `upperarm.${s}`, axis: upperAxis, drawn: false, words: 'round the upper arm', ends: ['shoulder', 'elbow'] },
    { cuff: 'forearm-cuff', group: `forearm.${s}`, axis: foreAxis, drawn: true, words: 'round the forearm', ends: ['elbow', 'wrist'] },
  ];
  /** Each cuff's reading, and how far from the elbow its two ends are, along its own part of the arm: toward the hand is
   * positive. */
  const along: { found: Finding | null; fromMm: number; toMm: number }[] = [];
  for (const station of stations) {
    const cuff = pose.parts.find(part => part.id === station.cuff);
    if (!cuff?.at) continue;
    const at = cuff.at, normal = station.axis;
    // Along the arm's line, from the cuff's middle: toward the hand is positive.
    const reach = cornersOfPart(cuff).map(point => dot([point[0] - at[0], point[1] - at[1], point[2] - at[2]], normal));
    const ends = reach.length ? [Math.min(...reach), Math.max(...reach)] as const : [0, 0] as const;
    const [low, high] = reach.length ? [ends[0] + SLEEVE_INSET_MM, ends[1] - SLEEVE_INSET_MM] : [0, 0];
    const count = high > low ? Math.ceil((high - low) / SLEEVE_STEP_MM) + 1 : 1;
    let worst: { extra: number; offMm: number; part: WornPart } | null = null;
    for (let k = 0; k < count; k++) {
      const offMm = count === 1 ? (low + high) / 2 : low + (high - low) * k / (count - 1), centre: Vec = [at[0] + normal[0] * offMm, at[1] + normal[1] * offMm, at[2] + normal[2] * offMm];
      const skin = station.drawn && drawnFore
        ? [...meshCut(drawnFore, centre, normal), ...cutPoints(shownBody, centre, normal, [station.group])]
        : cutPoints(surface, centre, normal, [station.group]);
      const read = roundAt(centre, normal, skin);
      if (read && (!worst || read.extra > worst.extra)) worst = { extra: read.extra, offMm, part: read.part ?? cuff };
    }
    const share = worst && high > low ? (worst.offMm - low) / (high - low) : 0.5;
    const against = `${station.words} ${share > 2 / 3 ? `near its cuff’s ${station.ends[1]} end` : share < 1 / 3 ? `near its cuff’s ${station.ends[0]} end` : 'at its cuff’s middle'}`;
    const middle = fromElbow(at, normal);
    along.push({ found: worst ? finding(worst.part, against, worst.extra) : null, fromMm: middle + ends[0], toMm: middle + ends[1] });
  }
  const between = along.length === 2 ? betweenCuffs(along[0]!.toMm + SLEEVE_INSET_MM, along[1]!.fromMm - SLEEVE_INSET_MM) : null;
  return [along[0]?.found, between, along[1]?.found].filter((found): found is Finding => !!found);
}

const HEAD = BODY.groups.findIndex(group => group.name === 'head');

/** What runs warm on the device: the motors, whose windings the controller lets reach SENSING.hotC before it eases the
 * help (faults.ts). */
const WARM = new Set(['shoulder-motor', 'elbow-motor']);
/** How far from a motor the skin is looked for, mm: further than this it is clear of it. */
const WARM_REACH_MM = 80;
/** The most skin may touch for ten minutes or more, °C: IEC 60601-1, Table 24. */
export const SKIN_C = 43;
export const SKIN_SOURCE = 'IEC 60601-1:2005+A1:2012, Medical electrical equipment, general requirements for basic safety and essential performance, Table 24: a part touching the skin for 10 minutes or more may be 43 °C at most, 48 °C for 1 to 10 minutes and 51 °C under a minute for metal. https://webstore.iec.ch/en/publication/2612';

/** How near the motors come to the skin in a pose: one reading, of the motor nearest it. */
function warmOffSkin(prep: Prepared, pose: EverydayPose, surface: BodySurface): Finding[] {
  let best: { part: WornPart; gap: number; group: number } | null = null;
  for (const part of judged(pose.parts)) {
    if (!WARM.has(part.id)) continue;
    const m = pose.carry[carrierOf(part.id)];
    for (const point of prep.probes.get(part.id)!) {
      // With no skin within reach the distance is the reach, signed: outside the body that is clear; inside, the point is
      // deeper than the reach, so its depth is looked for further, as a part pressing in is.
      const at = moved(m, point), close = skinNearest(surface, at, WARM_REACH_MM);
      const near = close.group >= 0 || close.distanceMm > 0 ? close : skinNearest(surface, at, DEEP_MM), gap = near.distanceMm;
      if (!best || gap < best.gap) best = { part, gap, group: near.group };
    }
  }
  if (!best) return [];
  const fails = best.gap < SLACK_MM;
  return [{ check: 'warm', activity: pose.activity.id, share: pose.share, arm: pose.arm, partId: best.part.id, partName: best.part.name, against: best.group >= 0 ? groupWords(best.group, prep.side) : 'the skin', mm: fails ? Math.max(0, -best.gap) : best.gap, fails }];
}

/** How far the device stands above the top of the head, or below it, standing as the design draws the person: getting into
 * a car, the head ducks under the roof's edge, and what stands higher meets it first. */
export function aboveHead(prep: Prepared): Finding | null {
  const positions = bodySurface(prep.input.skin, prep.input.wearer.posed).positions;
  let head = -Infinity;
  for (let i = 0; i < positions.length / 3; i++) if (prep.input.skin.groups[i * 4] === HEAD) head = Math.max(head, positions[i * 3 + 2]!);
  let top: { part: WornPart; z: number } | null = null;
  for (const part of judged(prep.input.parts)) for (const point of cornersOfPart(part)) if (!top || point[2] > top.z) top = { part, z: point[2] };
  if (!top) return null;
  const over = top.z - head, fails = over > SLACK_MM;
  return { check: 'head-height', activity: 'car', share: 0, arm: prep.input.wearer.posed.joints.arms[prep.side], partId: top.part.id, partName: top.part.name, against: 'the top of the head', mm: fails ? over : Math.max(0, -over), fails };
}

/** The parts the person opens and closes to put the device on and take it off, each read at every place the design closes
 * it (WornPart's `fastens`): the chest strap's and the belt's buckles, and where each strap of each cuff closes. Those on
 * the worn arm the other hand comes to across the body. */
const FASTENINGS: readonly { id: string; across: boolean }[] = [
  { id: 'chest-strap', across: false }, { id: 'waist-belt', across: false }, { id: 'upper-straps', across: true }, { id: 'forearm-straps', across: true },
];
/** Where the fastenings are reached: sitting with the worn forearm level in front, as on an armrest or a table, as a person
 * straps a brace on alone. */
const DONNING: ActivityId = 'chair';
export interface Fastening { partId: string; name: string; place: ReachPlace; posed: PosedBody }
/** Each fastening the design has, and the place on it the other hand's fingertip goes to, the person sitting to put it on.
 * The hand comes at a buckle from its face, the wrist in front of the strap; at a cuff's strap from its face and from the
 * other arm's side, halfway between the two, the hand on the side of it the arm reaches from. */
export function fasteningsOf(prep: Prepared): Fastening[] {
  const pose = everydayPose(prep, prep.activities.find(activity => activity.id === DONNING)!, 0);
  const free: BodySide = prep.side === 'left' ? 'right' : 'left';
  const across = unitOf(minus(armJoints(pose.posed, free).shoulder, armJoints(pose.posed, prep.side).shoulder));
  return FASTENINGS.flatMap(fastening => {
    const part = pose.parts.find(item => item.id === fastening.id);
    return (part?.fastens ?? []).map(({ name, at, facing }) => {
      const way = fastening.across ? unitOf(plus(facing, across)) : facing;
      return { partId: part!.id, name, posed: pose.posed, place: { at, facing: way, base: minus(at, times(way, 5)) } };
    });
  });
}
/** Whether the other hand reaches a fastening. */
export function reachFastening(prep: Prepared, fastening: Fastening): Finding {
  const free: BodySide = prep.side === 'left' ? 'right' : 'left';
  const reach = reachFor(fastening.posed, free, fastening.place, { shoulder: { side: prep.side, at: prep.shoulderAt } });
  return { check: 'fastenings', activity: DONNING, share: 0, arm: fastening.posed.joints.arms[prep.side], partId: fastening.partId, partName: fastening.name, against: 'the other hand', mm: reach.missMm, fails: !reach.reaches };
}

/** Over the shoulder each strap bears on the skin where it faces up: the length front to back of the part of its line that
 * does, mm. A taut strap's pressure there carries its share of the weight; the line runs from the back up over the shoulder
 * and down the front, so it faces up where it runs forward. */
export function bearingMm(line: readonly Vec[]): number {
  let mm = 0;
  for (let i = 1; i < line.length; i++) mm += Math.max(0, line[i]![0] - line[i - 1]![0]);
  return mm;
}
/** How hard the shoulder straps press, standing as the design draws the person, the shoulders taking their share of the
 * device's weight: one reading, of the strap that bears on least. */
export function strapsPress(prep: Prepared): Finding | null {
  const straps = prep.input.parts.filter(part => part.id.startsWith('shoulder-strap-') && part.path && part.path.length > 1);
  if (!straps.length) return null;
  const widthMm = HARNESS.strapWidthMm * trunkOf(prep.input.wearer.posed).scale, eachN = weightOn(prep.input.carriedKg).shouldersN / 2;
  const least = straps.map(part => ({ part, mm: bearingMm(part.path!) })).reduce((a, b) => (b.mm < a.mm ? b : a));
  const kpa = eachN / (widthMm * least.mm) * 1000;
  return { check: 'straps', activity: 'rest', share: 0, arm: prep.input.wearer.posed.joints.arms[prep.side], partId: least.part.id, partName: least.part.name, against: 'the shoulder', mm: least.mm, kpa, fails: kpa > LOAD.strapKpa };
}

/** The most the motors may be heard at the ear, dBA: where the background stays this quiet, speech is followed. */
export const EAR_DBA = 35;
export const EAR_SOURCE = 'World Health Organization. Guidelines for community noise, 1999: speech, at about 50 dBA a metre away, is followed where the background stays 15 dB under it, at 35 dBA or less. https://www.who.int/publications/i/item/a68672';
const NOISE_SOURCE = 'IEC 60601-1:2005+A1:2012, Medical electrical equipment, clause 9.6.2.1: at most 80 dBA over 24 h, for hearing. https://webstore.iec.ch/en/publication/2612. The one actuator maker found to give a level, CubeMars for its AK60-6, gives 60 dB at 650 mm. https://www.cubemars.com/goods-1142-AK60-6+V11.html';
/** Each motor's distance from the ear on the worn side, standing as the design draws the person, mm, and the level each may
 * make a metre away for the two together to stay at EAR_DBA there: a sound falls 20 log10 of the distance's ratio as it
 * spreads, 6 dB each time the distance doubles, and two equal sounds add 3 dB. */
export function atTheEar(prep: Prepared): { partName: string; mm: number; atMetreDba: number }[] {
  const positions = bodySurface(prep.input.skin, prep.input.wearer.posed).positions, out = prep.side === 'left' ? 1 : -1;
  let ear: Vec | null = null;
  for (let i = 0; i < positions.length / 3; i++) {
    if (prep.input.skin.groups[i * 4] !== HEAD) continue;
    const point: Vec = [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!];
    if (!ear || point[1] * out > ear[1] * out) ear = point;
  }
  const motors = judged(prep.input.parts).filter(part => WARM.has(part.id));
  if (!ear || !motors.length) return [];
  const each = EAR_DBA - 10 * Math.log10(motors.length);
  return motors.map(part => {
    const mm = Math.min(...cornersOfPart(part).map(point => Math.hypot(point[0] - ear![0], point[1] - ear![1], point[2] - ear![2])));
    return { partName: part.name, mm, atMetreDba: each - 20 * Math.log10(1000 / mm) };
  });
}
/** What the motors may make, stated: no maker of the motors the standard chooses gives a sound level. */
function noiseLimit(prep: Prepared): ArmLimit | null {
  const motors = atTheEar(prep);
  if (!motors.length) return null;
  const where = motors.map(motor => `the ${motor.partName.toLowerCase()} ${Math.round(motor.mm)} mm`);
  const quietest = Math.min(...motors.map(motor => motor.atMetreDba));
  return {
    id: 'everyday-noise', step: 'everyday', label: 'Quiet at the ear',
    text: `Standing, ${where.join(' and ')} from the ear. For ${motors.length > 1 ? 'the two together' : 'it'} to stay at ${EAR_DBA} dBA there, ${motors.length > 1 ? 'each' : 'it'} may make at most ${round(quietest)} dBA measured 1 m away. No sound level is given by the motors’ maker, so it is a figure to ask for.`,
    basis: `${EAR_SOURCE} Sound falls 6 dB each time the distance doubles, and two equal sounds add 3 dB. ${NOISE_SOURCE}`,
    matters: 'The motors are worn beside the ear all day: one the wearer hears over a voice wears them out and keeps them from following a conversation.',
  };
}

/** How long a helper takes the device off the trunk, so the person can lie flat on their back with the chest bare. */
export function takenOff(prep: Prepared): Finding {
  const steps = takingOff(prep.input.parts, withTheArm), seconds = steps.reduce((sum, step) => sum + step.seconds, 0);
  return { check: 'emergency', activity: 'bed', share: 0, arm: prep.input.wearer.posed.joints.arms[prep.side], partId: null, partName: `${steps.length} steps`, against: 'the chest and the back', mm: 0, seconds, fails: seconds > CPR_S };
}
/** The most a helper may take before chest compressions start, s: the American Heart Association's 10 s. */
export const CPR_S = 10;
/** Where a defibrillator's pads go: one on the chest, one on its side below the armpit, so the arm is moved out for it. */
export const PADS_SOURCE = 'Resuscitation Council UK. Adult advanced life support guidelines, 2021, after the European Resuscitation Council’s: the pads front and side, the side pad in the mid-axillary line level with the V6 ECG electrode, below the armpit. https://resus.org.uk/node/11317';
/** One pull that opens several fastenings at once, as the shoulder release does. */
export const RELEASE_SOURCE = 'Harris J. Soldiers improve equipment safety, effectiveness. US Army, 9 March 2023: pulling the Improved Outer Tactical Vest’s quick release tab makes the cables in its four corners unbuckle, freeing the soldier at once; two of three vests failed to release in a water survival test, and pulled all the way down rather than away from the body, the tab works even under water. https://www.army.mil/article/264684/soldiers_improve_equipment_safety_effectiveness';
export const CPR_SOURCE = 'Panchal AR, Bartos JA, Cabañas JG, et al. Part 3: Adult basic and advanced life support: 2020 American Heart Association guidelines for cardiopulmonary resuscitation and emergency cardiovascular care. Circulation 142(16 suppl 2), 2020: no more than 10 s is spent checking for a pulse before compressions start. https://doi.org/10.1161/CIR.0000000000000916';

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
  /** The limits stated on the worn body, which no figure of the design yet says it meets. */
  limits: ArmLimit[];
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
    ...pressesIn(prep, pose, surface), ...cablesAcross(prep, pose, surface), ...jointsApart(prep, pose), ...warmOffSkin(prep, pose, surface), ...intoSurroundings(prep, pose, around),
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

/** What meets the rest of the body at a share of an activity: the hand as the view draws it, or any place on a hard piece
 * of what is worn on the forearm or the hand (surfaceOf), inside the body without the worn forearm and hand past the
 * rounding; or null where none is. That body leaves out what the hand and the parts on the forearm rest on or move with.
 * Points named in `resting` are passed over; given `all`, every point that meets the body is named in it, not only the
 * first. */
function meetsBody(prep: Prepared, activity: Activity, share: number, resting: ReadonlySet<string>, all?: Set<string>): Meeting | null {
  const posed = activityBody(prep.input.wearer.posed.body, activity, share, prep.side, prep.shoulderAt).posed;
  const rest = bodySurface(prep.rest, posed), carry = carriersOf(posed, prep.side);
  const on = { fore: carry.fore.clone().multiply(prep.undo.fore), elbow: carry.elbow.clone().multiply(prep.undo.elbow) };
  const meets = (owner: string, index: number, point: Vec, by: string): Meeting | null => {
    // Read whether it is inside first: most points are not, so the key `resting` knows a point by is built only for those that are.
    if (!insideBody(rest, point)) return null;
    const key = `${owner} ${index}`;
    if (resting.has(key)) return null;
    const near = skinOver(rest, point);
    if (-near.distanceMm <= SLACK_MM) return null;
    all?.add(key);
    return { by, against: groupWords(near.group, prep.side) };
  };
  const { positions } = rest, hand = 'drawn' in prep.hand
    ? prep.hand.drawn.map(point => moved(on.fore, point))
    : prep.hand.own.map((i): Vec => [positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]);
  let first: Meeting | null = null;
  for (let i = 0; i < hand.length; i++) {
    const met = meets('hand', i, hand[i]!, 'the hand');
    if (met && !all) return met;
    first ??= met;
  }
  const point: [number, number, number] = [0, 0, 0];
  for (const part of judged(prep.input.parts)) {
    const carrier = carrierOf(part.id);
    if ((carrier !== 'fore' && carrier !== 'elbow') || LIES_ON_SKIN(part)) continue;
    const surface = prep.surfaces.get(part.id)!, by = `the ${part.name.toLowerCase()}`;
    for (let j = 0; j < surface.length / 3; j++) {
      const met = meets(part.id, j, carriedPoint(surface, j, on[carrier], point), by);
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

interface CheckSpec { label: string; basis: string; limit: string; fix: (worst: Finding, prep: Prepared) => string; matters?: string }
const SPECS: Record<EverydayCheckId, CheckSpec> = {
  presses: {
    label: 'Presses only where it is worn',
    basis: `No hard part may press into the skin (the worn drawing’s own limit), and each part may rest only where it is worn: the harness and the back plate on the trunk, each cuff on its own part of the arm, the hand assist on the forearm and hand. Every part judged is hard, with no padding, and each of its pieces is read all over, at every corner and across its faces no more than ${SURFACE_MM} mm apart, and a cable out to its radius all along its line; the webbing, the hand assist’s thumb strap with it, and the stop button’s cable lie on the skin and go with it, so they are not judged. A reach that would carry the hand, or anything hard worn on the forearm or the hand, into the rest of the body stops where they first meet, as a person’s does; the activity says how far short of the study’s angles that is.`,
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
  chair: { ...furnitureSpec('Clear of the chair', 'the backrest or the seat', 'Keep it within the back’s own depth or above the backrest’s top'),
    matters: 'A wearer sits for much of the day; a part that meets the backrest holds them off it, or is pushed into their back each time they lean on it.' },
  armrests: { ...furnitureSpec('Clear of the armrests', 'an armrest', 'Keep it above the forearm’s underside or beside the armrest'),
    matters: 'Resting the forearms on a chair’s arms is how the shoulders rest sitting; a part in the way keeps the wearer from it.' },
  table: furnitureSpec('Clear of the table', 'the table top', 'Keep it above the forearm’s underside where it rests on the table'),
  'door-frame': furnitureSpec('Clear of the door frame', 'a door jamb', 'Bring it in toward the body', true),
  bed: { ...furnitureSpec('Clear of the bed', 'the mattress', 'Keep it within the back’s own depth, so the person can lie on their back'),
    matters: 'A wearer who rests or lies down in it must lie flat on their back without a part pressing into them or tipping them over.' },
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
  'car-seat': { ...furnitureSpec('Clear of a car seat', 'the seat back or the head restraint', 'Keep it within the back’s own depth below the shoulders and beside the head restraint above them'),
    matters: 'Pushed forward off the seat back, the wearer sits badly the whole ride, and the head restraint is left too far behind the head to catch it in a crash.' },
  warm: {
    label: 'Warm motors off the skin',
    basis: `The controller lets a motor’s winding reach ${SENSING.hotC} °C before it eases the help (the standard’s own fault limit, In use), and the motor’s case comes near that; skin may touch ${SKIN_C} °C at most for ten minutes or more: ${SKIN_SOURCE}. So no motor may touch the skin: 0 mm. They stand bare on the back frame, so a hand that touches one is not kept from it.`,
    limit: '0 mm',
    fix: (worst) => `Move the ${worst.partName.toLowerCase()} ${round(worst.mm)} mm off ${worst.against}, or cover it with a guard that stays below ${SKIN_C} °C where it meets the skin.`,
    matters: 'A motor runs hot as it holds the arm: against the skin for an hour it burns, and a wearer with weak feeling in the arm or back may not notice.',
  },
  'head-height': {
    label: 'No higher than the head',
    basis: 'The standard’s own limit (docs/arm-assist-standard.md, “Day to day”): getting into a car, the head ducks under the roof’s edge and the shoulders follow it in, so a part that stands higher than the head meets the roof first. Read with the person standing as the design draws them: no part above the top of the head, 0 mm.',
    limit: '0 mm above the head',
    fix: (worst) => `Bring the ${worst.partName.toLowerCase()} ${round(worst.mm)} mm lower, below the top of the head.`,
    matters: 'A device that stands above the head catches a car’s roof, or a low door, as the wearer ducks under it.',
  },
  fastenings: {
    label: 'Put on and taken off with one hand',
    basis: `The arm the device helps cannot be counted on to work a buckle, so the other hand must reach each one: the chest strap’s and the belt’s buckles, which a squeeze of one hand opens, and, coming across the body, where each hook-and-loop strap of the two cuffs closes. Its fingertip within ${ON_IT_MM} mm of each, with the arm in the range daily activities take: ${REACH_SOURCE}. Read sitting with the worn forearm level in front, as a brace is strapped on alone. The reach does not yet keep the arm out of the body, so one that comes to a fastening only through the trunk still counts.`,
    limit: `${ON_IT_MM} mm`,
    fix: (worst) => `${FASTENINGS.find(fastening => fastening.id === worst.partId)?.across ? 'Close' : 'Move'} the ${worst.partName.toLowerCase()} where the other hand reaches: today its fingertip misses by ${round(worst.mm)} mm.`,
    matters: 'A wearer often puts the arm assist on alone with the one hand that works; a buckle that hand cannot reach means waiting for someone each morning.',
  },
  straps: {
    label: 'Shoulder straps press lightly',
    basis: `The shoulders take ${Math.round(LOAD.shoulderShare * 100)}% of the device’s weight, half on each strap: ${LOAD_SOURCES.share}. A strap bears on the skin where it faces up over the shoulder, its width by its length front to back there, read on the worn drawing standing. Held all day, under the ${LOAD.strapKpa} kPa that starts to starve the skin of blood: ${LOAD_SOURCES.limits}`,
    limit: `${LOAD.strapKpa} kPa`,
    // The width that spreads a strap's share over the length it bears on at the limit: N / (kPa / 1000 × mm), in mm.
    fix: (worst, prep) => `Widen the shoulder straps to ${Math.ceil(weightOn(prep.input.carriedKg).shouldersN / 2 / (LOAD.strapKpa / 1000 * worst.mm))} mm, or let the belt take more of the weight: today they press ${round(worst.kpa!)} kPa.`,
    matters: 'A strap that presses too hard all day numbs the shoulder and leaves it sore; the wearer loosens it and the device sits badly.',
  },
  emergency: {
    label: `Off for CPR within ${CPR_S} s`,
    basis: `For CPR a person lies flat on their back on something firm, the chest bare for compressions and a defibrillator’s pads. The back plate, with the battery on it, keeps them from lying flat and the straps cross the chest, so everything on the trunk comes off. What is strapped on the arm stays on it: the shoulder release parts it from the back frame, it covers neither the chest nor the back, and a helper moves the arm out from the side for the side pad as for anyone: ${PADS_SOURCE}. Compressions start within ${CPR_S} s: ${CPR_SOURCE}. The steps and their times are the standard’s own for taking it off (In use), for a helper who has done it before; the one pull that frees several fastenings is the vest’s: ${RELEASE_SOURCE}`,
    limit: `${CPR_S} s`,
    fix: (worst) => `Let a helper free the trunk in ${CPR_S} s, ${round(worst.seconds! - CPR_S)} s sooner: every fastening on it opened with one press, or by the shoulder release’s one pull.`,
    matters: 'If the wearer collapses, every second before chest compressions start counts against them; a device a helper cannot get off quickly delays them.',
  },
  sleeve: {
    label: 'Fits under a coat sleeve',
    basis: `Round the upper arm and the forearm every ${SLEEVE_STEP_MM} mm along each cuff, and round the arm between the cuffs, over the elbow, every ${SLEEVE_STEP_MM} mm from the elbow, what the device adds to the arm’s own girth, against the most a jacket sleeve leaves round the upper arm, ${SLEEVE_EASE_MM / 10} cm: ${SLEEVE_SOURCE}. The study gives no ease for the elbow or the forearm, so the upper arm’s is held there too. ${SLEEVE_ELBOW_SOURCE}`,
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

const ORDER: readonly EverydayCheckId[] = [
  'presses', 'cable-elbow', 'cable-armpit', 'cable-neck', 'cable-face', 'cuffs', 'joints', 'warm', 'chair', 'armrests', 'car-seat', 'head-height', 'table',
  'door-frame', 'doorway-width', 'bed', 'sleeve', 'fastenings', 'straps', 'emergency',
];
/** The checks read on the person standing as the design draws them, not in an activity. */
const STANDING: ReadonlySet<EverydayCheckId> = new Set(['head-height', 'straps', 'emergency']);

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
  const worst = !pass ? furthest(failing) : id === 'joints' || id === 'fastenings' ? furthest(mine) : mine.reduce((a, b) => (b.mm < a.mm ? b : a));
  const what = worst.partName.toLowerCase();
  const where = `${name(worst)} (${poseWords(worst.arm)})`;
  let text: string;
  if (id === 'joints') text = pass ? `The device’s joints stay together within the ${round(prep.input.linerMm)} mm liner in every activity: at most ${round(worst.mm)} mm apart, ${worst.against}, in ${where}.` : `In ${where}, the two halves of the device’s joint ${worst.against} come ${round(worst.mm)} mm apart, past the ${round(prep.input.linerMm)} mm liner.`;
  else if (id === 'doorway-width') text = `In ${where}, across at the widest, the person and the device are ${round(worst.mm)} mm ${pass ? 'narrower' : 'wider'} than the ${round(DOOR_CLEAR_MM)} mm doorway; the ${what} stands furthest out on the worn side.`;
  else if (id === 'sleeve') {
    const added = (finding: Finding) => (finding.fails ? SLEEVE_EASE_MM + finding.mm : SLEEVE_EASE_MM - finding.mm);
    text = `In ${where}, ${worst.against}, the device adds ${round(added(worst))} mm of girth, ${pass ? 'within' : `${round(worst.mm)} mm past`} a sleeve’s ${SLEEVE_EASE_MM} mm; the ${what} stands furthest out.`;
    // One sleeve goes over the upper arm, the elbow and the forearm, and the worst of them would hide whether it goes over
    // the others.
    for (const other of mine.filter(finding => finding !== worst)) {
      text += ` ${other.against[0]!.toUpperCase()}${other.against.slice(1)}, it adds ${round(added(other))} mm, ${other.fails ? `${round(other.mm)} mm past` : 'within'} the sleeve’s ease; the ${other.partName.toLowerCase()} stands furthest out.`;
    }
  }
  else if (id === 'warm') text = pass ? `${worst.mm >= WARM_REACH_MM ? `No motor comes within ${WARM_REACH_MM} mm of the skin in any activity. A motor’s winding` : `The nearest a motor comes to the skin is ${round(worst.mm)} mm, the ${what} in ${where}. Its winding`} may reach ${SENSING.hotC} °C, above the ${SKIN_C} °C skin may touch.` : `In ${where}, the ${what} touches ${worst.against}, ${round(worst.mm)} mm in; its winding may reach ${SENSING.hotC} °C, above the ${SKIN_C} °C skin may touch.`;
  else if (id === 'head-height') text = pass ? `Standing, the highest part, the ${what}, is ${round(worst.mm)} mm below the top of the head.` : `Standing, the ${what} stands ${round(worst.mm)} mm above the top of the head.`;
  else if (id === 'fastenings') {
    const names = mine.map(finding => finding.partName.toLowerCase());
    const sitting = `Sitting with the worn forearm level (${poseWords(worst.arm)})`;
    const each = (items: string[]) => items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0]!;
    text = pass ? `${sitting}, the other hand reaches each of ${each(names.map(item => `the ${item}`))}; the furthest, the ${what}, to within ${round(worst.mm)} mm.`
      : `${sitting}, the other hand misses ${each(failing.map(finding => `the ${finding.partName.toLowerCase()} by ${round(finding.mm)} mm`))}.`;
  }
  else if (id === 'straps') {
    const eachN = weightOn(prep.input.carriedKg).shouldersN / 2;
    text = `Each shoulder strap carries ${round(eachN)} N of the device’s ${round(prep.input.carriedKg)} kg and bears on ${round(worst.mm)} mm of the shoulder front to back: ${round(worst.kpa!)} kPa, ${pass ? 'under' : 'over'} the ${LOAD.strapKpa} kPa held all day.`;
  }
  else if (id === 'emergency') text = `A helper takes it off the trunk in about ${round(worst.seconds!)} s, in ${worst.partName}, ${pass ? 'within' : `${round(worst.seconds! - CPR_S)} s past`} the ${CPR_S} s before compressions start.`;
  else if (id === 'cuffs') text = pass ? `Bending fully, at ${FULL_BEND_DEG}° the cuffs are ${round(worst.mm)} mm apart.` : `Bending fully, at ${FULL_BEND_DEG}° the forearm cuff reaches ${round(worst.mm)} mm into the upper arm cuff${cuffsMeetDeg !== null ? `; they meet at ${cuffsMeetDeg}°` : ''}.`;
  else if (id === 'presses') text = pass ? `No part presses into the skin where it is not worn: the nearest, the ${what}, is ${round(worst.mm)} mm from it in ${where}.` : `In ${where}, the ${what} presses ${round(worst.mm)} mm into ${worst.against}.`;
  else if (id.startsWith('cable-')) text = !pass ? `In ${where}, the ${what} presses ${round(worst.mm)} mm into ${worst.against}.`
    : worst.mm >= CABLE_REACH_MM ? `No tight cable comes within ${CABLE_REACH_MM} mm of ${worst.against} in any activity.`
    : `The nearest a tight cable comes to ${worst.against} is ${round(worst.mm)} mm, the ${what} in ${where}.`;
  else text = pass ? `The nearest part to ${worst.against} is the ${what}, ${round(worst.mm)} mm clear, in ${where}.` : `In ${where}, the ${what} reaches ${round(worst.mm)} mm into ${worst.against}.`;
  const others = [...new Set(failing.filter(finding => finding.activity !== worst.activity).map(name))];
  if (others.length) text += ` It also fails in: ${others.join(', ')}.`;
  const activity = prep.activities.find(each => each.id === worst.activity)!;
  const basis = STANDING.has(id) ? spec.basis : `${spec.basis} ${activity.label}, where the figure is read: ${activity.source}`;
  return {
    id: `everyday-${id}`, step: 'everyday', label: spec.label, pass, text: `${text} Limit: ${spec.limit}.`, basis, fix: pass ? null : spec.fix(worst, prep),
    ...(spec.matters ? { matters: spec.matters } : {}),
  };
}

/** Every activity read and every check made: what the app works out once the body's skin is loaded. `onActivity` is told
 * after each activity, for a running count. */
export function everydayChecks(input: EverydayInput, onActivity?: (done: number, of: number) => void): Everyday {
  const prep = prepareEveryday(input), readings: ActivityReading[] = [];
  for (const activity of prep.activities) { readings.push(readActivity(prep, activity)); onActivity?.(readings.length, prep.activities.length); }
  return finish(prep, readings, fasteningsOf(prep).map(fastening => reachFastening(prep, fastening)));
}

/** The checks from every activity's readings, and the other hand reaching each fastening (reachFastening). */
export function finish(prep: Prepared, readings: ActivityReading[], reached: readonly Finding[]): Everyday {
  const { finding, meetsDeg } = cuffsAtFullBend(prep);
  // The cuffs are read once, bending fully, and that activity's reading carries them, so what fails in it says so too.
  const read = finding ? readings.map(reading => reading.activity.id === finding.activity ? { ...reading, findings: [...reading.findings, finding] } : reading) : readings;
  // What is read standing as the design draws the person is no activity's, so no activity's reading carries it.
  const standing = [aboveHead(prep), strapsPress(prep)].filter((finding): finding is Finding => finding !== null);
  const findings = [...read.flatMap(reading => reading.findings), ...standing, ...reached, takenOff(prep)];
  const checks = ORDER.flatMap(id => { const check = checkOf(id, findings, prep, meetsDeg); return check ? [check] : []; });
  const noise = noiseLimit(prep);
  return { prep, readings: read, checks, limits: noise ? [noise] : [], cuffsMeetDeg: meetsDeg };
}

export type { Prepared as EverydayPrepared };
