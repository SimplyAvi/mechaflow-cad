/* The hand assist laid out on one hand: where each piece goes and how big it is, and the path each finger's cable
 * takes through them, for any pose of the wrist and fingers. Geometry only: what that means for force and skin is in
 * assist.ts.
 *
 * Each finger's cable is tied to a ring on its middle bone, runs back through an eyelet on a ring on its first bone,
 * over the knuckles on the soft tongues of the linings, into a channel under the cover of the back-of-hand piece,
 * round the little-finger edge of the hand inside that channel, out on the palm side, across the palm side of the
 * wrist and into a bore of the spring housing on the cuff, where a constant-force spring keeps it taut. Raising the
 * wrist stretches the palm side, so the cable is pulled through and the fingers open; lowering it gives the cable back
 * and the fingers close on their own.
 *
 * Directions round a section are "canonical": 0 toward the little finger, 90° up to the back of the hand, -90° down
 * to the palm, 180° to the thumb. `y = ulnar * u` turns one into the arm's y for either hand. */

import { Matrix4, Vector3 } from 'three';
import { AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import type { CuffLayout, CuffSettings } from '../cuff';
import { WRIST_DEFAULTS } from '../../precision/wrist';
import { backHeightMm, backOfHandSkin, skinSpan } from './fit';
import { FINGERS, at, poseHand, toRadians, type Digit, type Finger, type HandModel, type HandPose, type PosedHand, type Segment } from './handShape';

export const PIECE = {
  /** A finger ring's printed wall, its soft lining, and the ease that lets the lining slide in. */
  ringWallMm: 2, linerMm: 1.5, easeMm: 0.3,
  /** The cable eyelet on top of a ring: its hole, and the wall round it. */
  eyeletHoleMm: 3.4, eyeletWallMm: 1.6,
  /** A lining's top-hat lip, and the bead at its other end that snaps past the ring's edge. */
  lipMm: 1.2, lipWidthMm: 2, beadMm: 0.4, beadWidthMm: 0.8,
  /** The soft tongue of a lining that the cable lies on over a knuckle. */
  tongueMm: 2,
  /** The back-of-hand piece: the gap its lining fills, its wall, the cable channel and the cover over it. */
  handGapMm: 3, handWallMm: 2.4, channelMm: 4.5, coverWallMm: 1.6, footDeg: 5,
  /** The spring housing: its wall, the clearance round a coil and off the cuff, and the end cap the cables leave by. */
  housingWallMm: 1.6, coilClearMm: 1.3, offCuffMm: 0.5, capMm: 3,
  /** The axle a coil turns on, inside it. */
  axleClearMm: 0.4,
} as const;

/** The cable: braided HMPE from the library. */
export const CABLE_ITEM_ID = 'cable-amsteel-blue-7-64';
/** The ring pieces on each finger, as shares of the bone they ride on: where their middle is and how long they are. The first rings keep to the finger's own skin, past the web between fingers (from 39% of the bone on), where the skin is no wider than the finger. Each finger has its own place so that neighbouring first rings, which are as wide as the fingers are close, stay apart through the cup grab. */
const GUIDE: Record<Finger, readonly [number, number]> = {
  index: [0.544, 0.706], middle: [0.66, 0.78], ring: [0.39, 0.505], little: [0.779, 0.92],
};
const ANCHOR = { at: 0.45, length: 0.6 } as const;
const THUMB_RING = { at: 0.5, length: 0.5 } as const;
/** The back-of-hand piece runs from the knuckles this share of the hand's length toward the wrist. */
const HAND_PIECE_LENGTH = 0.3;
/** The keel's length along the hand piece, and the run the cables take from the channel down to it. */
export const KEEL = { lengthMm: 14, rampMm: 9, mostMm: 30, holeApartMm: 6 } as const;
/** Where the housing's middle bore faces, canonical, below the arm toward the little finger. */
const HOUSING_FACING_DEG = -80;
/** How far into the cuff the housing starts, mm. Further from the wrist the cable runs flatter from the keel, so it
 * has more leverage at the wrist; past this little is gained. A short cuff keeps room for the housing behind it. */
const HOUSING_INTO_MM = 30, HOUSING_LEAST_INTO_MM = 4, HOUSING_ROOM_MM = 110;
/** The wrist bent down as far as it goes in use. The spring takes up the cable down to here. */
export const WRIST_LOWEST_DEG = -60;

const DEG = Math.PI / 180;

export interface RingPlace {
  digit: Digit;
  role: 'guide' | 'anchor' | 'thumb';
  /** Which bone: 0 the first from the knuckle. */
  segment: 0 | 1;
  /** Where it starts along the bone from the joint, and how long it is. */
  fromMm: number; lengthMm: number;
  /** The diameter of the smallest circle about the bone that holds the skin where it sits. */
  skinMm: number;
  /** The finger's own width where it sits, the mean of the skin's width and depth: what a ring bears on. */
  bearingMm: number;
  /** Bore and outside diameters of the printed ring, and the eyelet's middle above the bone. */
  boreMm: number; outerMm: number; eyeletMm: number;
}

export interface HandPiece {
  /** The section it is drawn round: the hand at the knuckles, palm down. */
  oval: Oval;
  /** The knuckle line it ends at: a point on it and its turn about z, so its far edge follows the knuckles. */
  originX: number; turnRad: number;
  lengthMm: number;
  /** How high its own floor is below the hand's middle, so the part rests on the floor in its own file. */
  liftMm: number;
  /** Canonical spans, from one end round to the other through the back and the little-finger side. */
  shellDeg: [number, number]; coverDeg: [number, number];
  /** Where the cover ends along the piece: past it the cables leave the channel for the keel. */
  coverToMm: number;
  /** The keel under the heel of the hand that holds the cables away from the wrist, so raising the wrist pulls them
   * further: how far it stands below the shell, how far out its holes are, its length at the wrist end, and its span. */
  keel: { heightMm: number; holeOutMm: number; lengthMm: number; spanDeg: [number, number]; holesDeg: Record<Finger, number> };
}

export interface Housing {
  /** The cuff's outer surface it sits on, and how far out from the arm's skin that is. */
  oval: Oval; onMm: number;
  /** Along the arm from the wrist crease: where its end cap starts, and its length past the cap. */
  fromMm: number; lengthMm: number;
  /** The bores, one per finger, canonical direction and how far out from the arm's skin their middle is. */
  bores: Record<Finger, number>; boreOutMm: number; boreMm: number;
  spanDeg: [number, number];
  liftMm: number;
  /** How far a coil can travel before its axle meets the cap. */
  travelMm: number;
}

/** A point carried by one of the hand's frames. */
export type FrameName = 'forearm' | 'hand' | `${Finger}:${0 | 1 | 2}` | `thumb:${0 | 1 | 2}`;
export interface Waypoint { frame: FrameName; local: Vector3 }

export interface DeviceLayout {
  model: HandModel;
  /** +1 when the little finger is toward +y. */
  ulnar: 1 | -1;
  rings: RingPlace[];
  handPiece: HandPiece;
  housing: Housing;
  /** The coil, as the library has it. */
  coil: { outsideMm: number; insideMm: number; widthMm: number };
  cableMm: number;
  /** Each finger's cable, from its tie on the middle ring to where its coil rests on the cap. */
  routes: Record<Finger, Waypoint[]>;
  /** The radius each knuckle's cable bends round when it lies on the tongue, about the joint. */
  knuckleMm: Record<Finger, [number, number]>;
}

function ringPlace(model: HandModel, digit: Digit, role: RingPlace['role'], segment: 0 | 1, bone: Segment, middle: number, length: number): RingPlace {
  const lengthMm = length * bone.lengthMm, fromMm = middle * bone.lengthMm - lengthMm / 2;
  // The smallest circle about the bone that holds the skin under the ring, where the lining lies on it.
  const span = skinSpan(model, digit, segment, fromMm, lengthMm);
  const skinMm = 2 * span.radiusMm, bearingMm = span.halfWidthMm + span.halfDepthMm;
  const boreMm = skinMm + 2 * (PIECE.linerMm + PIECE.easeMm), outerMm = boreMm + 2 * PIECE.ringWallMm;
  return {
    digit, role, segment, fromMm, lengthMm, skinMm, bearingMm, boreMm, outerMm,
    eyeletMm: outerMm / 2 + PIECE.eyeletHoleMm / 2 - 0.5,
  };
}

/** The direction, between `low` and `high`, at which a curve's u falls to `u`: u falls as the direction grows. */
function directionAt(u: (direction: number) => number, target: number, low: number, high: number): number {
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    if (u(middle) > target) low = middle; else high = middle;
  }
  return (low + high) / 2;
}

/** The pieces and cable routes for a hand, worn with this cuff. */
export function deviceLayout(model: HandModel, cuff: { layout: CuffLayout; settings: CuffSettings }, coil: DeviceLayout['coil'], cableMm: number, keelMm: number): DeviceLayout {
  const ulnar = (-model.toThumb) as 1 | -1;
  const { lengthMm: L } = model.sizes;
  const rings: RingPlace[] = [];
  for (const finger of FINGERS) {
    const { segments } = model.fingers[finger];
    const [start, end] = GUIDE[finger];
    rings.push(ringPlace(model, finger, 'guide', 0, segments[0], (start + end) / 2, end - start));
    rings.push(ringPlace(model, finger, 'anchor', 1, segments[1], ANCHOR.at, ANCHOR.length));
  }
  rings.push(ringPlace(model, 'thumb', 'thumb', 1, model.thumb.segments[1], THUMB_RING.at, THUMB_RING.length));

  // The back-of-hand piece ends at the line through the index and little knuckles, so it covers the hand to them and
  // leaves every finger free to bend.
  const index = model.fingers.index.knuckle, little = model.fingers.little.knuckle;
  const turnRad = -Math.atan((little.x - index.x) / (little.y - index.y));
  const originX = index.x + (little.x - index.x) * (0 - index.y) / (little.y - index.y);
  const { oval } = backOfHandSkin(model, ulnar, originX, turnRad, HAND_PIECE_LENGTH * L);
  const handOut = PIECE.handGapMm + PIECE.handWallMm;
  const channelOut = handOut + PIECE.channelMm / 2, coverOut = handOut + PIECE.channelMm + PIECE.coverWallMm;

  // The housing sits on the cuff's widest section near the wrist end, clear of the shell.
  const flare = Math.max(...cuff.layout.stations.map(station => station.flareMm));
  const near = cuff.layout.stations.filter(station => station.atMm <= cuff.layout.fromMm + 90);
  const widest = (near.length ? near : cuff.layout.stations).reduce((best, station) =>
    station.oval.halfWidth + station.oval.halfDepth > best.oval.halfWidth + best.oval.halfDepth ? station : best);
  const onMm = flare + cuff.settings.gapMm + cuff.settings.wallMm + PIECE.offCuffMm;
  const boreMm = coil.outsideMm + PIECE.coilClearMm;
  const boreOutMm = onMm + PIECE.housingWallMm + boreMm / 2;
  // Bores side by side round the arm, a wall apart, the middle pair either side of where it faces.
  const centerOf = (direction: number) => ovalPoint(widest.oval, direction * DEG, boreOutMm);
  const apart = boreMm + PIECE.housingWallMm;
  let step = 10;
  for (let low = 1, high = 60, i = 0; i < 40; i++) {
    step = (low + high) / 2;
    const [a, b] = [centerOf(HOUSING_FACING_DEG - step / 2), centerOf(HOUSING_FACING_DEG + step / 2)];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < apart) low = step; else high = step;
  }
  // The index finger's bore is toward the thumb (more negative), the little finger's toward the little-finger side.
  const bores = Object.fromEntries(FINGERS.map((finger, i) => [finger, HOUSING_FACING_DEG - (1.5 - i) * step])) as Record<Finger, number>;
  const spanDeg: [number, number] = [bores.index - 0.75 * step, bores.little + 0.75 * step];

  // Where each cable meets the hand piece: over its own finger on top at the knuckle end, then round to leave the
  // palm side in line with its bore.
  const toPiece = new Matrix4().makeRotationZ(turnRad).setPosition(originX, 0, AXIS_HEIGHT_MM).invert();
  const entryDeg = (finger: Finger) => {
    const local = model.fingers[finger].knuckle.clone().applyMatrix4(toPiece);
    return directionAt(direction => ovalPoint(oval, direction * DEG, channelOut)[0], ulnar * local.y, 5, 175);
  };
  const entries = Object.fromEntries(FINGERS.map(finger => [finger, entryDeg(finger)])) as Record<Finger, number>;
  const coverDeg: [number, number] = [Math.min(...FINGERS.map(finger => bores[finger])) - 9, Math.max(...FINGERS.map(finger => entries[finger])) + 9];
  const shellDeg: [number, number] = [coverDeg[0] - 8, Math.min(coverDeg[1] + 14, 155)];
  const lengthMm = HAND_PIECE_LENGTH * L, coverToMm = lengthMm - KEEL.lengthMm - KEEL.rampMm;
  // The keel's holes are a wall above its bottom face, so a keel of no height still holds them clear of the shell.
  const keelHeight = Math.max(keelMm, PIECE.eyeletHoleMm + 2 * PIECE.eyeletWallMm);
  const holeOutMm = handOut + keelHeight - PIECE.eyeletWallMm - PIECE.eyeletHoleMm / 2;
  // The holes side by side across the palm's middle, where a cable has the most leverage on the wrist, index toward the
  // thumb.
  const holeStep = KEEL.holeApartMm / (oval.halfDepth + holeOutMm) / DEG;
  const holesDeg = Object.fromEntries(FINGERS.map((finger, i) => [finger, -90 - (1.5 - i) * holeStep])) as Record<Finger, number>;
  const keel: HandPiece['keel'] = {
    heightMm: keelHeight, holeOutMm, lengthMm: KEEL.lengthMm, holesDeg,
    spanDeg: [holesDeg.index - 1.5 * holeStep, holesDeg.little + 1.5 * holeStep],
  };
  const handPiece: HandPiece = { oval, originX, turnRad, lengthMm, liftMm: oval.halfDepth + Math.max(coverOut, handOut + keelHeight), shellDeg, coverDeg, coverToMm, keel };

  const housing: Housing = {
    oval: widest.oval, onMm,
    fromMm: cuff.layout.fromMm + Math.max(HOUSING_LEAST_INTO_MM, Math.min(HOUSING_INTO_MM, cuff.layout.toMm - cuff.layout.fromMm - HOUSING_ROOM_MM)), lengthMm: 0, bores, boreOutMm, boreMm, spanDeg,
    liftMm: widest.oval.halfDepth + boreOutMm + boreMm / 2 + PIECE.housingWallMm, travelMm: 0,
  };

  const piecePoint = (xMm: number, direction: number, out: number): Vector3 => {
    const [u, v] = ovalPoint(oval, direction * DEG, out);
    return new Vector3(xMm, ulnar * u, v).applyMatrix4(new Matrix4().makeRotationZ(turnRad).setPosition(originX, 0, AXIS_HEIGHT_MM));
  };
  const armPoint = (xMm: number, direction: number, out: number): Vector3 => {
    const [u, v] = ovalPoint(widest.oval, direction * DEG, out);
    return new Vector3(xMm, ulnar * u, AXIS_HEIGHT_MM + v);
  };
  const ringOf = (finger: Finger, role: 'guide' | 'anchor') => rings.find(item => item.digit === finger && item.role === role)!;
  const coilStop = housing.fromMm + PIECE.capMm + coil.outsideMm / 2;
  const routes = Object.fromEntries(FINGERS.map(finger => {
    const anchor = ringOf(finger, 'anchor'), guide = ringOf(finger, 'guide');
    const steps = 8, points: Waypoint[] = [
      { frame: `${finger}:1`, local: new Vector3(-(anchor.fromMm + anchor.lengthMm / 2), 0, anchor.eyeletMm) },
      { frame: `${finger}:0`, local: new Vector3(-(guide.fromMm + guide.lengthMm / 2), 0, guide.eyeletMm) },
    ];
    // Inside the channel, from the knuckle end round the little-finger edge, then out of it and through the keel.
    for (let i = 0; i <= steps; i++) {
      const share = i / steps;
      points.push({ frame: 'hand', local: piecePoint(share * coverToMm, entries[finger] + (holesDeg[finger] - entries[finger]) * share, channelOut) });
    }
    points.push({ frame: 'hand', local: piecePoint(lengthMm - KEEL.lengthMm, holesDeg[finger], holeOutMm) });
    points.push({ frame: 'hand', local: piecePoint(lengthMm, holesDeg[finger], holeOutMm) });
    points.push({ frame: 'forearm', local: armPoint(housing.fromMm, bores[finger], boreOutMm) });
    points.push({ frame: 'forearm', local: armPoint(coilStop, bores[finger], boreOutMm) });
    return [finger, points];
  })) as Record<Finger, Waypoint[]>;

  const knuckleMm = Object.fromEntries(FINGERS.map(finger => {
    // Over the knuckle at the back of the hand, and over the middle knuckle: the skin's own height over each joint's
    // centre, with the tongue under the cable.
    const over = (share: number, segment: 0 | 1 | 2) => backHeightMm(model, finger, segment, share);
    return [finger, [over(0.05, 0) + PIECE.tongueMm, Math.max(over(0.95, 0), over(0.05, 1)) + PIECE.tongueMm]];
  })) as Record<Finger, [number, number]>;

  const layout: DeviceLayout = { model, ulnar, rings, handPiece, housing, coil, cableMm, routes, knuckleMm };
  // The coil must travel as far as the wrist going down to its lowest can slacken the cable, with the fingers held
  // open by a thing in the hand.
  const travel = Math.max(...FINGERS.map(finger => {
    const closed = cableLength(layout, finger, poseAt(model, toRadians(WRIST_LOWEST_DEG), 0));
    const taut = cableLength(layout, finger, poseAt(model, WRIST_DEFAULTS.closeBelowRad, 1));
    return taut - closed;
  }));
  housing.travelMm = Math.max(10, travel + 5);
  // The coil's travel, the coil itself, and a lip at the far end for the strip's clip.
  housing.lengthMm = housing.travelMm + coil.outsideMm + 4;
  return layout;
}

/** A pose with every finger at one closure. */
export const poseAt = (model: HandModel, wristRad: number, closure: number, arm = new Matrix4()): HandPose => ({
  wristRad, arm, closure: { index: closure, middle: closure, ring: closure, little: closure },
});

export function frameOf(posed: PosedHand, frame: FrameName): Matrix4 {
  if (frame === 'forearm') return posed.forearm;
  if (frame === 'hand') return posed.hand;
  const [digit, bone] = frame.split(':') as [Digit, string];
  return digit === 'thumb' ? posed.thumb[Number(bone)]! : posed.fingers[digit][Number(bone)]!;
}

/** The frame a finger bends at a joint about, before that joint bends: its own axis along -x, its back toward +z. */
function jointFrame(model: HandModel, posed: PosedHand, finger: Finger, joint: 0 | 1): Matrix4 {
  const { knuckle, spreadRad, segments } = model.fingers[finger];
  if (joint === 0) return posed.hand.clone().multiply(new Matrix4().makeTranslation(knuckle.x, knuckle.y, knuckle.z)).multiply(new Matrix4().makeRotationZ(spreadRad));
  return posed.fingers[finger][0].clone().multiply(new Matrix4().makeTranslation(-segments[0].lengthMm, 0, 0));
}

/** The taut path from `a` to `b` over the back of a joint of `radiusMm`, in the joint's frame: straight when it clears,
 * else along a tangent, round the joint and down the other tangent. Returns the points between, and the turn. */
function overJoint(a: Vector3, b: Vector3, radiusMm: number): { between: Vector3[]; wrapRad: number } {
  const angle = (point: Vector3) => Math.atan2(point.z, point.x);
  const [da, db] = [Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)];
  if (da <= radiusMm || db <= radiusMm) return { between: [], wrapRad: 0 };
  const from = angle(a) + Math.acos(radiusMm / da);
  let to = angle(b) - Math.acos(radiusMm / db);
  while (to < from - Math.PI) to += 2 * Math.PI;
  while (to > from + Math.PI) to -= 2 * Math.PI;
  if (to <= from) return { between: [], wrapRad: 0 };
  const count = Math.max(2, Math.ceil((to - from) / (8 * DEG)));
  const between = Array.from({ length: count + 1 }, (_, i) => {
    const turn = from + (to - from) * i / count, share = i / count;
    return new Vector3(radiusMm * Math.cos(turn), a.y + (b.y - a.y) * share, radiusMm * Math.sin(turn));
  });
  return { between, wrapRad: to - from };
}

export interface CablePath {
  /** In the world, from the tie on the middle ring to the coil. */
  points: Vector3[];
  /** Which points are the eyelet of the first-bone ring and the cable's crossing of the wrist. */
  guideAt: number; leavesHandAt: number;
  /** How far round each knuckle the cable lies on its tongue, rad: the knuckle at the back of the hand, then the middle one. */
  wrapRad: [number, number];
}

/** A finger's cable at a pose. */
export function cablePath(layout: DeviceLayout, finger: Finger, posed: PosedHand): CablePath {
  const route = layout.routes[finger];
  const world = (point: Waypoint) => point.local.clone().applyMatrix4(frameOf(posed, point.frame));
  const [tie, guide, entry] = [world(route[0]!), world(route[1]!), world(route[2]!)];
  const over = (joint: 0 | 1, from: Vector3, to: Vector3) => {
    const frame = jointFrame(layout.model, posed, finger, joint), back = frame.clone().invert();
    const { between, wrapRad } = overJoint(from.clone().applyMatrix4(back), to.clone().applyMatrix4(back), layout.knuckleMm[finger][joint]);
    return { between: between.map(point => point.applyMatrix4(frame)), wrapRad };
  };
  // Over the middle knuckle from the tie to the guide eyelet, then over the knuckle at the back of the hand.
  const middle = over(1, guide, tie), knuckle = over(0, entry, guide);
  const points = [tie, ...middle.between.reverse(), guide, ...knuckle.between.reverse(), ...route.slice(2).map(world)];
  const guideAt = 1 + middle.between.length;
  return { points, guideAt, leavesHandAt: points.length - 3, wrapRad: [knuckle.wrapRad, middle.wrapRad] };
}

/** The first point inside the hand piece. */
export const entryIndex = (layout: DeviceLayout, points: readonly Vector3[]) => points.length - (layout.routes.index.length - 2);

export const pathLength = (points: readonly Vector3[]): number => points.slice(1).reduce((sum, point, i) => sum + point.distanceTo(points[i]!), 0);
export const cableLength = (layout: DeviceLayout, finger: Finger, pose: HandPose): number =>
  pathLength(cablePath(layout, finger, poseHand(layout.model, pose)).points);

/** How far the path turns at each point between its ends, rad. */
export function turns(points: readonly Vector3[]): number[] {
  return points.slice(1, -1).map((point, i) => {
    const before = point.clone().sub(points[i]!), after = points[i + 2]!.clone().sub(point);
    return before.lengthSq() < 1e-12 || after.lengthSq() < 1e-12 ? 0 : before.angleTo(after);
  });
}

export { at };
