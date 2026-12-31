/* The hand assist laid out on one hand: where each piece goes and how big it is, and the path each finger's cable
 * takes through them, for any pose of the wrist and fingers. Geometry only: what that means for force and skin is in
 * assist.ts.
 *
 * Everything rides on the back of the hand, wrist and arm, and nothing sits in the palm or under the wrist. Each
 * finger's cable is tied to a ring on its middle bone and rises from it, nearly square to the finger, over a small pulley
 * at the tip of a tine that stands out over the finger from the cover of the back-of-hand piece. From there it runs back along under the tine into
 * the channel under the cover, under a second small pulley in the bridge at the wrist end, over the back of the wrist
 * and through the end wall of the spring housing on the back of the forearm piece, round a pulley that a constant-force
 * spring pulls toward the elbow, and back to the end wall, where it is tied. The pulley halves the cable's travel, so
 * the coil fits the forearm piece, and halves the spring's pull on the cable. At rest the springs hold the fingers open;
 * the wearer closes the hand by gripping against them, and letting go lets them open it again. The wrist moves freely:
 * bending it only slides the carriers along their lanes.
 *
 * Directions round a section are "canonical": 0 toward the little finger, 90° up to the back of the hand, -90° down
 * to the palm, 180° to the thumb. `y = ulnar * u` turns one into the arm's y for either hand. */

import { Matrix4, Vector3 } from 'three';
import parts from '../../../data/standard-parts.seed.json';
import type { MeasuredReference } from '../../precision/documents';
import { armShape, AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import { bandAlong, cuffLayout, type CuffLayout, type CuffSettings } from '../cuff';
import { backHeightMm, backOfHandSkin, outsideOval, palmOutline, skinSpan } from './fit';
import { WRIST_EXTENSION_MAX_DEG } from './myoJoints';
import { FINGERS, at, poseHand, toRadians, type Digit, type Finger, type HandModel, type HandPose, type PosedHand, type Segment } from './handShape';

export const PIECE = {
  /** A finger ring's printed wall, its soft lining, and the ease that lets the lining slide in. */
  ringWallMm: 2, linerMm: 1.5, easeMm: 0.3,
  /** The cable eyelet on top of a ring: its hole, and the wall round it. */
  eyeletHoleMm: 3.4, eyeletWallMm: 1.6,
  /** A lining's top-hat lip, and the bead at its other end that snaps past the ring's edge. */
  lipMm: 1.2, lipWidthMm: 2, beadMm: 0.4, beadWidthMm: 0.8,
  /** The soft tongue of a middle ring's lining that the cable lies on over the middle knuckle as the finger closes. This
   * thick, the cable bends round the knuckle on a radius wide enough to keep the skin there under 50 mmHg on the
   * small sample hand gripping; 5 mm left it over there. */
  tongueMm: 7,
  /** The back-of-hand piece: the gap its lining fills, its wall, the cable channel and the cover over it. */
  handGapMm: 3, handWallMm: 2.4, channelMm: 4.5, coverWallMm: 1.6, footDeg: 5,
  /** The spring housing: its roof, the clearance round a coil in its pocket, the end wall the cables leave by, the wall
   * between two lanes, the room the cable and the carrier have in a lane, and the lid over the coils. A lane's floor is
   * the shell's own outside, so the housing stands no higher than its lane does. */
  housingWallMm: 1.6, coilClearMm: 1.3, capMm: 3, laneWallMm: 2.2, laneClearMm: 0.8, carrierClearMm: 0.2, lidMm: 1.6,
  /** How far a carrier reaches past its pulley toward the coil, for the strip's clip, and the gap it keeps from the coil. */
  carrierLeadMm: 8, stripGapMm: 1,
  // How far a lane's floor may be raised, in steps, to keep the cable off the back of the wrist at the lowest wrist angle:
  // every millimetre is a millimetre of sleeve girth and of angle the cable bends over the bridge, so the least is used.
  laneLiftMm: [3, 4, 5, 6, 7, 8, 9],
  /** The pin a coil turns on, inside it. */
  /** The room round a small pulley in its pocket, and the cheek either side of it that its pin goes through. */
  sheaveClearMm: 0.5, sheaveCheekMm: 2,
  /** The carrier the pulley rides on: a flat plate along its lane, the room the cable has
   * round the pulley before the coil, and the clearance of the peg in the bearing's bore. */
  cheekMm: 1.6, wrapGapMm: 1, pegClearMm: 0.2,
} as const;

/** The pulley on each carrier: the same small ball bearing as the hand's, lying flat so the cable's two legs run side by
 * side along a lane and the lane stands only as tall as the bearing is wide. Its outer ring is the sheave. */
export const PULLEY_ITEM_ID = 'bearing-683zz';
export const PULLEY = parts.bearings.find(bearing => bearing.itemId === PULLEY_ITEM_ID)!;

/** The pulley at the tip of each tine and in the bridge: a miniature ball bearing from the library, its outer ring the
 * sheave, on a pin through the cheeks either side. Where the cable turned in an eyelet or a hole, friction there nearly
 * doubled its pull while the wearer gripped, and the middle ring and knuckle of the small sample hand pressed over
 * 50 mmHg. */
export const SHEAVE_ITEM_ID = 'bearing-683zz';
export const SHEAVE = parts.bearings.find(bearing => bearing.itemId === SHEAVE_ITEM_ID)!;
/** How far a cable's middle runs from a small pulley's axle: over its outer ring. */
export const sheaveRimMm = (cableMm: number) => (SHEAVE.outerMm + cableMm) / 2;
/** A small pulley's pocket, with room either side of it, and the fork round it, as wide as the pin it turns on is long. */
export const SHEAVE_POCKET_MM = SHEAVE.widthMm + 2 * PIECE.sheaveClearMm;
export const SHEAVE_FORK_MM = SHEAVE_POCKET_MM + 2 * PIECE.sheaveCheekMm;

/** The cable: braided HMPE from the library. */
export const CABLE_ITEM_ID = 'cable-amsteel-blue-7-64';
/** The ring pieces on each finger, as shares of the bone they ride on: where their middle is and how long they are. A
 * middle ring this long spreads the spring's pull at rest under 33 mmHg on the small sample hand's little finger; at 3/5
 * of the bone no spring that opened it could. */
const ANCHOR = { at: 0.5, length: 0.75 } as const;
const THUMB_RING = { at: 0.5, length: 0.5 } as const;
/** The back-of-hand piece runs from the knuckles this share of the hand's length toward the wrist. */
const HAND_PIECE_LENGTH = 0.3;
/** The shell reaches this far round the little-finger edge, canonical: just past the side, short of the palm. Its
 * other end stops above the thumb's side, so the thumb and the web beside it stay free. */
export const SHELL_EDGE_DEG = { little: -10, thumb: 155 } as const;
/** How far into the cuff the housing starts, mm, past the flared end, and the least it may: a housing too long for the
 * rest of the cuff starts nearer the wrist end, so it ends with the cuff. */
const HOUSING_INTO_MM = 30, HOUSING_LEAST_INTO_MM = 4;
/** How many sections the housing is blended through along the cuff, so it follows the shell under it, and how many
 * corners each section's floor and top have. */
export const HOUSING_CORNERS = 9;
/** The bridge on the wrist end of the back-of-hand piece that the cables leave by: its length, the run the cables take
 * from the channel up to it, and the highest the cables may cross it. It holds the cables off the back of the wrist as
 * the wrist bends down, and a fork on it over each stands taller than where they cross to hold a small pulley. */
export const BRIDGE = { lengthMm: 14, rampMm: 9, mostMm: 24 } as const;
/** The tine over each finger that lifts its cable off the finger, with the finger straight and the wrist level: the
 * cable meets its pulley this share of the way from the knuckle to the middle ring's tie and this far above the tie, so
 * it comes down to the tie nearly square to the finger and holds it straight with a lever of 34 mm or more about the
 * knuckle, where lying on the knuckle it had 12 to 16. A tip further out took the cable over the middle knuckle. This
 * high, the pulley and its fork stand 2 mm clear of the middle ring's eyelet on the sample hands; at 10 mm they met it.
 * The bar stands this far above the cable along its length. */
export const TINE = { share: 0.9, aboveMm: 13, clearMm: 2, barMm: 4 } as const;
/** The wrist bent down as far as it goes: the coils pay out cable down to here. */
export const WRIST_LOWEST_DEG = -60;
/** How far the wrist bends down in use: down to here the cables keep off the back of the wrist. Daily tasks use from 5°
 * (Palmer et al., J Hand Surg 1985) to 54° (Ryu et al., J Hand Surg 1991) of flexion. */
export const WRIST_DOWN_DEG = -30;

const DEG = Math.PI / 180;

export interface RingPlace {
  digit: Digit;
  role: 'anchor' | 'thumb';
  /** Which bone: 0 the first from the knuckle. */
  segment: 0 | 1;
  /** Where it starts along the bone from the joint, and how long it is. */
  fromMm: number; lengthMm: number;
  /** The diameter of the smallest circle about the bone that holds the skin where it sits. */
  skinMm: number;
  /** The finger's own width where it sits, the mean of the skin's width and depth: what a ring bears on. */
  bearingMm: number;
  /** Bore and outside diameters of the printed ring, and the eyelet's middle above the bone, where a finger's cable is tied. */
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
  /** Canonical spans, from the little-finger edge round over the back toward the thumb. Neither reaches the palm. */
  shellDeg: [number, number]; coverDeg: [number, number];
  /** Where the cover ends along the piece: past it the cables rise from the channel to the bridge. */
  coverToMm: number;
  /** Where each cable runs in the channel, canonical: over its own knuckle at the knuckle end, and in line with its
   * slot in the housing at the bridge. */
  entriesDeg: Record<Finger, number>; exitsDeg: Record<Finger, number>;
  /** The bridge at the wrist end: how far it stands above the shell, the height the cables pass it at, as tall as the
   * wrist needs, its length and span, and how far out each cable runs through it, under its pulley and at its hand end.
   * The cable climbs in a straight line from the end of the cover to under the pulley, so each hole is a slot from the
   * one to the other; above it the pulley sits in a fork, in a pocket open to the top and the wrist end. */
  bridge: { heightMm: number; standMm: number; holeOutMm: number; holeInMm: number; lengthMm: number; spanDeg: [number, number]; pulleyAtMm: number };
  /** Where each finger's cable meets the pulley at the tip of its tine, wrist level and finger straight, in the hand's
   * frame: the cable comes down from there to the tie. */
  tips: Record<Finger, Vector3>;
  /** Each finger's two small pulleys in the hand's frame: the middle of each, its axle along y, and the side the cable
   * runs round toward +z. The tine's turns the cable from the finger back over the hand; the bridge's holds it down
   * where it would ride up toward the forearm piece. */
  pulleys: Record<Finger, { tip: Matrix4; bridge: Matrix4 }>;
}

/** One section of the housing along the forearm piece: the band's oval there, how far out from it the housing's floor
 * is, inside the shell's wall so the two are one solid, its top, and the directions its sides face. */
/** `wall` is the end wall, solid; the others are a U round the lanes and, past the lanes, the pockets, open at the top
 * under a lid. `ceilingMm` is where the lid starts, `topMm` the lid's top. */
export interface HousingSection { atMm: number; oval: Oval; floorMm: number; ceilingMm: number; topMm: number; spanDeg: [number, number]; kind: 'wall' | 'lane' | 'pocket' }

/** A finger's lane: straight along the back of the forearm piece, rising with it toward the elbow. It holds the
 * carrier, a flat plate with the pulley on a peg, which the coil's strip pulls toward the elbow; the coil itself sits
 * fixed in a pocket at the lane's elbow end. */
export interface Slot {
  /** Its middle across the arm, canonical u, and its floor above the arm's middle line where the end wall is, mm. */
  u: number; floorMm: number;
  /** How much it rises for each millimetre toward the elbow. */
  slope: number;
}

export interface Housing {
  /** Along the arm from the wrist crease: where its end wall starts, and its length past it. */
  fromMm: number; lengthMm: number;
  /** One lane per finger, side by side over the back, the index finger's toward the thumb: as wide as the pulley with
   * the cable's two legs either side of it, and as tall as the carrier's plate and the pulley on it, with clearance. */
  slots: Record<Finger, Slot>;
  slotWidthMm: number; slotHeightMm: number;
  /** A coil's pocket at the end of its lane: as wide and long as the coil with clearance, as tall as its strip is wide,
   * under a lid that covers all four. The coils sit in two rows, a finger's coil at the end of its lane, so each pocket
   * reaches into the wall either side of it and no further. */
  pocketWidthMm: number; pocketHeightMm: number;
  /** The distance between the lanes' middles. */
  pitchMm: number;
  /** How far along each lane, from the end wall's outside, its coil's middle is; and where the pockets start. */
  coilAlongMm: Record<Finger, number>; pocketsFromMm: number;
  sections: HousingSection[];
  /** How far a carrier can travel from the end wall toward its coil. */
  travelMm: number;
  /** How far each carrier is drawn back from the end wall at rest, wrist level and fingers straight: half the cable
   * the finger and the wrist give back from their longest, since the cable runs round the pulley and back. */
  restSlideMm: Record<Finger, number>;
}

/** A point carried by one of the hand's frames. */
export type FrameName = 'forearm' | 'hand' | `${Finger}:${0 | 1 | 2}` | `thumb:${0 | 1 | 2}`;
export interface Waypoint { frame: FrameName; local: Vector3 }

/** The cuff the assist is worn with: its layout and numbers, and its band all along, which the housing follows. */
export interface WornCuff {
  layout: CuffLayout; settings: CuffSettings;
  band: (atMm: number) => { flareMm: number; oval: Oval };
}
export function wornCuff(reference: MeasuredReference, settings: CuffSettings): WornCuff {
  const layout = cuffLayout(reference, settings);
  return { layout, settings, band: bandAlong(armShape(reference.readings)!, layout.fromMm, layout.toMm).at };
}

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
  /** Each finger's cable, from its tie on the middle ring to the top of its pulley with the carrier against the end
   * wall. */
  routes: Record<Finger, Waypoint[]>;
  /** The radius a finger's cable bends round over its middle knuckle when it lies on the tongue, about the joint. */
  middleKnuckleMm: Record<Finger, number>;
  /** How far the skin of the back of the wrist stands above the wrist's axis, mm. */
  wristBackMm: number;
  /** The cuff it is worn with: the forearm piece is the cuff's shell with the housing on its back. */
  cuff: WornCuff;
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

/** The height of an oval's outline pushed `out`, at `u` across it, on its top. */
export function topAt(oval: Oval, u: number, out: number): number {
  const direction = directionAt(d => ovalPoint(oval, d * DEG, out)[0], u, 1, 179);
  return ovalPoint(oval, direction * DEG, out)[1];
}

/** Where the housing goes on the back of the cuff, its lanes side by side over the back, and the sections it is
 * blended through. */
function housingOn(cuff: WornCuff, coil: DeviceLayout['coil'], cableMm: number, backMm: number, liftMm: number) {
  const { layout, settings, band } = cuff;
  const fromMm = layout.fromMm + Math.max(HOUSING_LEAST_INTO_MM, HOUSING_INTO_MM - backMm);
  const slotWidthMm = 2 * legMm(cableMm) + cableMm + 2 * PIECE.laneClearMm;
  const slotHeightMm = PIECE.carrierClearMm + PIECE.cheekMm + PULLEY.widthMm + PIECE.sheaveClearMm;
  const pocketWidthMm = coil.outsideMm + PIECE.coilClearMm, pocketHeightMm = coil.widthMm + 2 * PIECE.sheaveClearMm;
  const pitch = slotWidthMm + PIECE.laneWallMm;
  const shellOut = (atMm: number) => band(atMm).flareMm + settings.gapMm + settings.wallMm;
  // Each lane's floor is a straight line along the shell's outside all along the rest of the cuff: through its height at
  // either end, raised by the most the shell bulges above that line between.
  const along = Array.from({ length: 41 }, (_, i) => fromMm + (layout.toMm - fromMm) * i / 40);
  // One floor for all four lanes, raised to clear the shell under the highest of them: the lanes open into one tray, which
  // the kernel cuts in a single pass where cutting each lane and each pocket on its own took it several seconds apiece. The
  // housing's top is as high over its middle as before, so the extra height at the outer lanes adds little girth.
  const need = along.map(atMm => Math.max(...FINGERS.map((_, i) => {
    const u = (i - 1.5) * pitch;
    // The side of the lane nearer the middle of the back, where the shell stands highest under it.
    const inner = Math.sign(u) * Math.max(0, Math.abs(u) - slotWidthMm / 2);
    return topAt(band(atMm).oval, inner, shellOut(atMm)) + liftMm;
  })));
  const slope = (need.at(-1)! - need[0]!) / (along.at(-1)! - along[0]!);
  const floorMm = need[0]! + Math.max(0, ...need.map((value, k) => value - need[0]! - slope * (along[k]! - fromMm)));
  const slots = Object.fromEntries(FINGERS.map((finger, i) => [finger, { u: (i - 1.5) * pitch, floorMm, slope }])) as Record<Finger, Slot>;
  const reach = 1.5 * pitch + Math.max(slotWidthMm, pocketWidthMm) / 2 + PIECE.laneWallMm;
  /** The sections the housing is blended through over its length, end wall included: the lanes' roof along them, then a
   * step up to the lid over the pockets. Its floor lies in the middle of the shell's wall all along, so the shell and the
   * housing print as one solid. */
  const sections = (pocketsFromMm: number, lengthMm: number): HousingSection[] => {
    const total = PIECE.capMm + lengthMm;
    // The end wall's two sections stand a wall's thickness apart, then the U's, which step out to the pockets' width a
    // few millimetres before the first pocket: a step over less than 3 mm did not loft.
    const marks: [number, HousingSection['kind']][] = [[0, 'wall'], [PIECE.capMm, 'wall'], [PIECE.capMm, 'lane'], [pocketsFromMm / 2, 'lane'], [pocketsFromMm - 6, 'lane'], [pocketsFromMm - 0.5, 'pocket'], [total, 'pocket']];
    return marks.map(([offsetMm, kind]) => {
      const atMm = fromMm + offsetMm, over = kind === 'pocket';
      const { oval, flareMm } = band(atMm);
      const floorMm = flareMm + settings.gapMm + settings.wallMm / 2;
      // Its sides face out where the floor is past the outermost lanes, and its top is a lid over every lane, or over
      // every pocket.
      const side = (u: number) => directionAt(d => ovalPoint(oval, d * DEG, floorMm)[0], u, 1, 179);
      const lidMm = kind === 'lane' || kind === 'wall' ? PIECE.housingWallMm : PIECE.lidMm;
      const edgeOut = (roofOf: (base: number) => number) => Math.max(...FINGERS.flatMap(finger => {
        const slot = slots[finger], base = slot.floorMm + slot.slope * (atMm - fromMm), half = (over ? pocketWidthMm : slotWidthMm) / 2;
        return [-1, 1].map(edge => outsideOval(oval, slot.u + edge * half, roofOf(base)));
      }));
      const ceilingMm = edgeOut(base => base + (over ? pocketHeightMm : slotHeightMm));
      return { atMm, oval, floorMm, ceilingMm, topMm: ceilingMm + lidMm, spanDeg: [side(reach + 1), side(-reach - 1)] as [number, number], kind };
    });
  };
  return { fromMm, slots, slotWidthMm, slotHeightMm, pocketWidthMm, pocketHeightMm, pitchMm: pitch, sections };
}

/** How far along its lane from the end wall's outside the pulley's middle is, with the carrier against the end wall. */
export const pulleyAlongMm = PIECE.capMm + PIECE.wrapGapMm + PULLEY.outerMm / 2;

/** A point of a lane in arm coordinates, `alongMm` along it from the end wall's outside, `aboveMm` above its middle and
 * `acrossMm` across it, canonical. */
function inSlot(housing: Pick<Housing, 'fromMm' | 'slotHeightMm' | 'slots'>, ulnar: 1 | -1, finger: Finger, alongMm: number, aboveMm = 0, acrossMm = 0): Vector3 {
  const slot = housing.slots[finger];
  const xMm = housing.fromMm + alongMm / Math.hypot(1, slot.slope);
  const [u, v] = slotMiddle(housing, slot, xMm);
  return new Vector3(xMm, ulnar * (u + acrossMm), AXIS_HEIGHT_MM + v + aboveMm);
}
/** How far the cable's two legs run either side of the pulley's middle, across the lane: over its outer ring. */
const legMm = (cableMm: number) => (PULLEY.outerMm + cableMm) / 2;
/** The cable's height above a lane's middle: the pulley's middle, which stands on the carrier's plate. */
const cableUpMm = (slotHeightMm: number) => PIECE.carrierClearMm + PIECE.cheekMm + PULLEY.widthMm / 2 - slotHeightMm / 2;
/** Where a coil's middle is, in arm coordinates, at the end of its lane, on the lane's floor. */
export const coilMiddle = (layout: DeviceLayout, finger: Finger): Vector3 =>
  inSlot(layout.housing, layout.ulnar, finger, layout.housing.coilAlongMm[finger], -layout.housing.slotHeightMm / 2 + layout.housing.pocketHeightMm / 2);
/** Where the pulley's middle is, with its carrier drawn back `slideMm` from the end wall, at the height of the cable. */
export const pulleyMiddle = (layout: DeviceLayout, finger: Finger, slideMm: number): Vector3 =>
  inSlot(layout.housing, layout.ulnar, finger, pulleyAlongMm + slideMm, cableUpMm(layout.housing.slotHeightMm));
/** The cable in the lane past where `cablePath` ends, in arm coordinates, with the carrier drawn back `slideMm`: from
 * the pulley's near side along one leg, round its far side and back along the other to its spliced eye outside the end
 * wall. */
export function pulleyRun(layout: DeviceLayout, finger: Finger, slideMm: number): Vector3[] {
  const { housing, ulnar, cableMm } = layout, radius = legMm(cableMm), steps = 8, up = cableUpMm(housing.slotHeightMm);
  const middle = inSlot(housing, ulnar, finger, pulleyAlongMm + slideMm, up), along = slotDirection(layout, finger), side = new Vector3(0, ulnar, 0);
  const round = Array.from({ length: steps + 1 }, (_, i) => {
    const turn = Math.PI * i / steps;
    return middle.clone().addScaledVector(side, radius * Math.cos(turn)).addScaledVector(along, radius * Math.sin(turn));
  });
  return [...round, inSlot(housing, ulnar, finger, 0, up, -radius)];
}
/** Where the cable passes the end wall, canonical u and v: in on one side of the pulley and out on the other to its
 * spliced eye. */
export function pulleyEndsAt(layout: DeviceLayout, finger: Finger): [number, number][] {
  const { housing } = layout, slot = housing.slots[finger];
  const [u, v] = slotMiddle(housing, slot, housing.fromMm), radius = legMm(layout.cableMm), up = cableUpMm(housing.slotHeightMm);
  return [[u + radius, v + up], [u - radius, v + up]];
}
/** The cable from the pulley's near side round it and back to the end wall's outside: the same at any slide. */
export const returnLegMm = (cableMm: number): number => Math.PI * legMm(cableMm) + pulleyAlongMm;
/** The way a carrier is drawn back along its lane, toward the elbow, in arm coordinates. */
export const slotDirection = (layout: DeviceLayout, finger: Finger): Vector3 => new Vector3(1, 0, layout.housing.slots[finger].slope).normalize();

/** Where a lane's middle is, along the arm at `atMm`, canonical u and v. */
export function slotMiddle(housing: Pick<Housing, 'fromMm' | 'slotHeightMm'>, slot: Slot, atMm: number): [number, number] {
  return [slot.u, slot.floorMm + slot.slope * (atMm - housing.fromMm) + housing.slotHeightMm / 2];
}

/** The pieces and cable routes for a hand, worn with this cuff. */
export function deviceLayout(model: HandModel, cuff: WornCuff, coil: DeviceLayout['coil'], cableMm: number, bridgeMm: number): DeviceLayout {
  // Moving the housing toward the wrist changes the cables' run and so its own length a little: settle it in a few passes.
  let backMm = 0, liftMm: number = PIECE.laneLiftMm[0], layout = laidOut(model, cuff, coil, cableMm, bridgeMm, backMm, liftMm);
  for (const lift of PIECE.laneLiftMm.slice(1)) {
    if (backClearance(layout, toRadians(WRIST_LOWEST_DEG), toRadians(WRIST_EXTENSION_MAX_DEG)).heightMm > 0) break;
    liftMm = lift;
    layout = laidOut(model, cuff, coil, cableMm, bridgeMm, backMm, liftMm);
  }
  for (let pass = 0; pass < 3; pass++) {
    const overMm = layout.housing.sections.at(-1)!.atMm - cuff.layout.toMm;
    if (overMm <= 1e-6 || layout.housing.fromMm <= cuff.layout.fromMm + HOUSING_LEAST_INTO_MM) break;
    backMm += overMm + 0.5;
    layout = laidOut(model, cuff, coil, cableMm, bridgeMm, backMm, liftMm);
  }
  return layout;
}

function laidOut(model: HandModel, cuff: WornCuff, coil: DeviceLayout['coil'], cableMm: number, bridgeMm: number, backMm: number, liftMm: number): DeviceLayout {
  const ulnar = (-model.toThumb) as 1 | -1;
  const { lengthMm: L } = model.sizes;
  const rings: RingPlace[] = [];
  for (const finger of FINGERS) {
    const { segments } = model.fingers[finger];
    rings.push(ringPlace(model, finger, 'anchor', 1, segments[1], ANCHOR.at, ANCHOR.length));
  }
  rings.push(ringPlace(model, 'thumb', 'thumb', 1, model.thumb.segments[1], THUMB_RING.at, THUMB_RING.length));

  // The back-of-hand piece ends at the line through the index and little knuckles, so it covers the hand to them and
  // leaves every finger free to bend.
  const index = model.fingers.index.knuckle, little = model.fingers.little.knuckle;
  const turnRad = -Math.atan((little.x - index.x) / (little.y - index.y));
  const originX = index.x + (little.x - index.x) * (0 - index.y) / (little.y - index.y);
  const lengthMm = HAND_PIECE_LENGTH * L;
  const { oval } = backOfHandSkin(model, ulnar, originX, turnRad, lengthMm);
  const handOut = PIECE.handGapMm + PIECE.handWallMm;
  const channelOut = handOut + PIECE.channelMm / 2;

  const { sections, ...housed } = housingOn(cuff, coil, cableMm, backMm, liftMm);
  const unplaced = { coilAlongMm: { index: 0, middle: 0, ring: 0, little: 0 }, pocketsFromMm: 0 };

  // Each cable meets the hand piece over its own finger's knuckle, and leaves it at the wrist end in line with its bore.
  const toPiece = new Matrix4().makeRotationZ(turnRad).setPosition(originX, 0, AXIS_HEIGHT_MM).invert();
  const across = (u: number) => directionAt(direction => ovalPoint(oval, direction * DEG, channelOut)[0], u, 5, 175);
  const entriesDeg = Object.fromEntries(FINGERS.map(finger => {
    const local = model.fingers[finger].knuckle.clone().applyMatrix4(toPiece);
    return [finger, across(ulnar * local.y)];
  })) as Record<Finger, number>;
  const exitsDeg = Object.fromEntries(FINGERS.map(finger => [finger, across(housed.slots[finger].u + legMm(cableMm))])) as Record<Finger, number>;
  const used = FINGERS.flatMap(finger => [entriesDeg[finger], exitsDeg[finger]]);
  const coverDeg: [number, number] = [Math.min(...used) - 9, Math.max(...used) + 9];
  const shellDeg: [number, number] = [Math.min(coverDeg[0] - 8, SHELL_EDGE_DEG.little), Math.min(coverDeg[1] + 14, SHELL_EDGE_DEG.thumb)];
  // The cables pass the bridge a wall above where it stands on the shell, so a bridge of no height still holds them
  // clear of it. Each pulley sits on its cable, as near the wrist end as its pocket lets it, and the forks that hold
  // them make the bridge as tall as the pulleys.
  const rim = sheaveRimMm(cableMm);
  const standMm = Math.max(bridgeMm, PIECE.eyeletHoleMm + 2 * PIECE.eyeletWallMm);
  const holeOutMm = handOut + standMm - PIECE.eyeletWallMm - PIECE.eyeletHoleMm / 2;
  const pulleyAtMm = lengthMm - SHEAVE.outerMm / 2 - PIECE.sheaveClearMm;
  const coverToMm = lengthMm - BRIDGE.lengthMm - BRIDGE.rampMm;
  const bridge: HandPiece['bridge'] = {
    heightMm: holeOutMm + rim + SHEAVE.outerMm / 2 + PIECE.sheaveClearMm - handOut, standMm, holeOutMm,
    holeInMm: channelOut + (holeOutMm - channelOut) * BRIDGE.rampMm / (pulleyAtMm - coverToMm), lengthMm: BRIDGE.lengthMm,
    spanDeg: [Math.min(...FINGERS.map(finger => exitsDeg[finger])) - 7, Math.max(...FINGERS.map(finger => exitsDeg[finger])) + 7], pulleyAtMm,
  };
  // The shell's lowest point is on its little-finger edge, the bridge and the cover being on top: its rounded end there.
  const edge = ovalPoint(oval, shellDeg[0] * DEG, (PIECE.handGapMm + handOut) / 2);
  const ringOf = (finger: Finger) => rings.find(item => item.digit === finger && item.role === 'anchor')!;
  const tieOf = (finger: Finger) => new Vector3(-(ringOf(finger).fromMm + ringOf(finger).lengthMm / 2), 0, ringOf(finger).eyeletMm);
  // Placed on the hand straight and level, held by the hand: its tip stays where it is as the finger closes under it.
  const straight = poseHand(model, poseAt(model, 0, 0)), toHand = straight.hand.clone().invert();
  const tips = Object.fromEntries(FINGERS.map(finger => {
    const tie = tieOf(finger).applyMatrix4(straight.fingers[finger][1]);
    const tip = model.fingers[finger].knuckle.clone().applyMatrix4(straight.hand).lerp(tie, TINE.share);
    tip.z = tie.z + TINE.aboveMm;
    return [finger, tip.applyMatrix4(toHand)];
  })) as Record<Finger, Vector3>;
  const piecePoint = (xMm: number, direction: number, out: number): Vector3 => {
    const [u, v] = ovalPoint(oval, direction * DEG, out);
    return new Vector3(xMm, ulnar * u, v).applyMatrix4(new Matrix4().makeRotationZ(turnRad).setPosition(originX, 0, AXIS_HEIGHT_MM));
  };
  const up = new Vector3(0, 0, 1);
  const pulleys = Object.fromEntries(FINGERS.map(finger => {
    // The tine's pulley turns in the tine's upright plane, through the tip and where the cable enters the channel, so
    // the tine's fork holds it square. It sits inside the cable's turn with the finger straight and the wrist level, so
    // the cable runs round it where the turn was.
    const tie = tieOf(finger).applyMatrix4(straight.fingers[finger][1]).applyMatrix4(toHand), tip = tips[finger];
    const entry = piecePoint(0, entriesDeg[finger], channelOut);
    const along = entry.clone().sub(tip).setZ(0).normalize(), axle = up.clone().cross(along);
    const inward = entry.clone().sub(tip).normalize().sub(tip.clone().sub(tie).normalize());
    inward.addScaledVector(axle, -inward.dot(axle)).normalize();
    const tipPulley = new Matrix4().makeBasis(along, axle, up).setPosition(tip.clone().addScaledVector(inward, rim));
    // The bridge's sits over its cable's hole, its axle across the piece, and the cable runs under it toward the hand.
    const hole = piecePoint(pulleyAtMm, exitsDeg[finger], holeOutMm);
    const outward = piecePoint(pulleyAtMm, exitsDeg[finger], holeOutMm + 1).sub(hole).normalize();
    const toKnuckles = new Vector3(-1, 0, 0).applyAxisAngle(up, turnRad);
    toKnuckles.addScaledVector(outward, -toKnuckles.dot(outward)).normalize();
    const toHandSide = outward.clone().negate();
    const bridgePulley = new Matrix4().makeBasis(toKnuckles, toHandSide.clone().cross(toKnuckles), toHandSide).setPosition(hole.addScaledVector(outward, rim));
    return [finger, { tip: tipPulley, bridge: bridgePulley }];
  })) as HandPiece['pulleys'];
  const handPiece: HandPiece = {
    oval, originX, turnRad, lengthMm, liftMm: PIECE.handWallMm / 2 - edge[1], shellDeg, coverDeg, coverToMm, entriesDeg, exitsDeg, bridge, tips, pulleys,
  };
  const reachUp = cableUpMm(housed.slotHeightMm), leg = legMm(cableMm);
  const routes = Object.fromEntries(FINGERS.map(finger => {
    const steps = 6, points: Waypoint[] = [{ frame: `${finger}:1`, local: tieOf(finger) }, { frame: 'hand', local: tips[finger].clone() }];
    // Along the channel over the back of the hand, from its knuckle to in line with its slot, then straight up to under
    // the bridge's pulley: every bend off a pulley adds friction, which the wearer pulls against to close the hand.
    for (let i = 0; i <= steps; i++) {
      const share = i / steps;
      points.push({ frame: 'hand', local: piecePoint(share * coverToMm, entriesDeg[finger] + (exitsDeg[finger] - entriesDeg[finger]) * share, channelOut) });
    }
    points.push({ frame: 'hand', local: piecePoint(pulleyAtMm, exitsDeg[finger], bridge.holeOutMm) });
    // Through the end wall beside the pulley and along its lane, which rises toward the elbow, to the pulley's near side
    // with its carrier against the end wall. From there it goes round the pulley and back: a fixed length.
    points.push({ frame: 'forearm', local: inSlot(housed, ulnar, finger, 0, reachUp, leg) });
    points.push({ frame: 'forearm', local: inSlot(housed, ulnar, finger, pulleyAlongMm, reachUp, leg) });
    return [finger, points];
  })) as Record<Finger, Waypoint[]>;

  // The skin's own height over the middle knuckle's centre, with the tongue under the cable.
  const middleKnuckleMm = Object.fromEntries(FINGERS.map(finger =>
    [finger, Math.max(backHeightMm(model, finger, 0, 0.95), backHeightMm(model, finger, 1, 0.05)) + PIECE.tongueMm])) as Record<Finger, number>;

  const housing: Housing = { ...housed, ...unplaced, lengthMm: 0, sections: [], travelMm: 0, restSlideMm: { index: 0, middle: 0, ring: 0, little: 0 } };
  const layout: DeviceLayout = { model, ulnar, rings, handPiece, housing, coil, cableMm, routes, middleKnuckleMm, wristBackMm: model.wrist.depthMm / 2, cuff };
  // The cable is longest with the finger closed and the wrist bent down as far as it goes, when its carrier is against
  // the end wall, and shortest with the finger straight and the wrist raised as far as it goes. The carrier moves half
  // as far as the cable, which runs round its pulley and back.
  const longest = (finger: Finger) => cableLength(layout, finger, poseAt(model, toRadians(WRIST_LOWEST_DEG), 1));
  const travel = Math.max(...FINGERS.map(finger => longest(finger) - cableLength(layout, finger, poseAt(model, toRadians(WRIST_EXTENSION_MAX_DEG), 0)))) / 2;
  housing.travelMm = Math.max(10, travel + 5);
  housing.restSlideMm = Object.fromEntries(FINGERS.map(finger => [finger, (longest(finger) - cableLength(layout, finger, poseAt(model, 0, 0))) / 2])) as Record<Finger, number>;
  // The carrier's travel and its lead, then the coils' pockets in two rows: the fingers' alternately at the end of their
  // lanes and one pocket short of it, so a pocket may reach into the walls beside it and no lane is wider than a pulley.
  const nearMm = pulleyAlongMm + housing.travelMm + PULLEY.outerMm / 2 + PIECE.carrierLeadMm + PIECE.stripGapMm + housing.pocketWidthMm / 2;
  housing.coilAlongMm = Object.fromEntries(FINGERS.map((finger, i) => [finger, i % 2 ? nearMm : nearMm + housing.pocketWidthMm])) as Record<Finger, number>;
  housing.pocketsFromMm = nearMm - housing.pocketWidthMm / 2;
  housing.lengthMm = nearMm + 1.5 * housing.pocketWidthMm + PIECE.housingWallMm - PIECE.capMm;
  housing.sections = sections(housing.pocketsFromMm, housing.lengthMm);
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

/** The frame a finger bends at a joint about, before that joint bends: its own axis along -x, its back toward +z. The
 * wrist's is the forearm's, at the wrist's axis. */
export function jointFrame(model: HandModel, posed: PosedHand, finger: Finger, joint: 0 | 1 | 'wrist'): Matrix4 {
  if (joint === 'wrist') return posed.forearm.clone().multiply(new Matrix4().makeTranslation(model.wristAxis.x, model.wristAxis.y, model.wristAxis.z));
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
  // The taut cable is straight on the joint unrolled flat, so it moves sideways in step with its whole length, tangents
  // included. Moved sideways over the arc alone, a short wrap would zigzag, and every zig adds friction.
  const [ta, tb] = [Math.sqrt(da * da - radiusMm * radiusMm), Math.sqrt(db * db - radiusMm * radiusMm)];
  const whole = ta + radiusMm * (to - from) + tb;
  const between = Array.from({ length: count + 1 }, (_, i) => {
    const turn = from + (to - from) * i / count, share = (ta + radiusMm * (turn - from)) / whole;
    return new Vector3(radiusMm * Math.cos(turn), a.y + (b.y - a.y) * share, radiusMm * Math.sin(turn));
  });
  return { between, wrapRad: to - from };
}

export interface CablePath {
  /** In the world, from the tie on the middle ring to the top of the pulley, its carrier against the end wall. */
  points: Vector3[];
  /** Which points are where the cable meets the tine's pulley, the first in the back-of-hand piece's channel, the last
   * on the hand piece, at the bridge, and the hole in the housing's end wall. */
  tipAt: number; entryAt: number; leavesHandAt: number; capAt: number;
  /** The first and last of the points that lie on a small pulley, each pair one pulley the cable runs round. */
  sheaves: [number, number][];
  /** How far round a joint the cable lies, rad: the middle knuckle on its tongue, and the back of the wrist on its skin. */
  wrapRad: number; wristWrapRad: number;
}

/** A finger's cable at a pose. */
export function cablePath(layout: DeviceLayout, finger: Finger, posed: PosedHand): CablePath {
  const route = layout.routes[finger];
  const world = (point: Waypoint) => point.local.clone().applyMatrix4(frameOf(posed, point.frame));
  const [tie, tip] = [world(route[0]!), world(route[1]!)];
  const channel = route.slice(2, -3).map(world), [bridge, cap, coil] = route.slice(-3).map(world) as [Vector3, Vector3, Vector3];
  const wrapped = (frame: Matrix4, from: Vector3, to: Vector3, radiusMm: number) => {
    const back = frame.clone().invert();
    const { between, wrapRad } = overJoint(from.clone().applyMatrix4(back), to.clone().applyMatrix4(back), radiusMm);
    return { between: between.map(point => point.applyMatrix4(frame)), wrapRad };
  };
  const over = (joint: 0 | 1 | 'wrist', from: Vector3, to: Vector3, radiusMm: number) => wrapped(jointFrame(layout.model, posed, finger, joint), from, to, radiusMm);
  const rim = sheaveRimMm(layout.cableMm), pulleys = layout.handPiece.pulleys[finger];
  // Round the tine's pulley from the finger back toward the channel, and over the middle knuckle from there to the tie
  // as the finger closes. Each sets where the other starts: the second pass settles it. From the pulley to the channel
  // the cable runs under the tine, which the hand holds, so it never meets the knuckle at the back of the hand.
  const onTip = (from: Vector3) => {
    const between = wrapped(posed.hand.clone().multiply(pulleys.tip), channel[0]!, from, rim).between.reverse();
    return between.length ? between : [tip];
  };
  let tipRun = onTip(tie), middle = over(1, tipRun[0]!, tie, layout.middleKnuckleMm[finger]);
  if (middle.between.length) {
    tipRun = onTip(middle.between[0]!);
    middle = over(1, tipRun[0]!, tie, layout.middleKnuckleMm[finger]);
  }
  // Under the bridge's pulley where the cable rises from the channel toward the forearm piece more steeply than it
  // climbed to the bridge; else it turns down over the hole's floor. Then over the back of the wrist once it bends far
  // enough down for the cable to reach the skin there.
  const bridgeRun = wrapped(posed.hand.clone().multiply(pulleys.bridge), channel.at(-1)!, cap, rim).between;
  const leaving = bridgeRun.length ? bridgeRun : [bridge];
  const wrist = over('wrist', cap, leaving.at(-1)!, layout.wristBackMm + layout.cableMm / 2);
  const points = [tie, ...middle.between.reverse(), ...tipRun, ...channel, ...leaving, ...wrist.between.reverse(), cap, coil];
  const tipAt = 1 + middle.between.length, entryAt = tipAt + tipRun.length, leavesHandAt = entryAt + channel.length + leaving.length - 1;
  const sheaves: [number, number][] = [...tipRun.length > 1 ? [[tipAt, entryAt - 1] as [number, number]] : [], ...bridgeRun.length ? [[leavesHandAt - bridgeRun.length + 1, leavesHandAt] as [number, number]] : []];
  return { points, tipAt, entryAt, leavesHandAt, capAt: points.length - 2, sheaves, wrapRad: middle.wrapRad, wristWrapRad: wrist.wrapRad };
}

/**
 * The cable's lever about a finger's knuckle and its middle knuckle at a pose, mm: how far from each joint's axis the
 * cable pulls the bones beyond it, side on. Beyond the knuckle the cable leaves the finger for the tine's tip, so its
 * lever is the distance from the knuckle to that last run; about the middle knuckle it is the tongue's radius while
 * the cable lies on it, else the distance to the run from the tie to the tip. Negative would pull the joint shut.
 */
export function leversMm(layout: DeviceLayout, finger: Finger, posed: PosedHand, path: CablePath): [number, number] {
  const about = (joint: 0 | 1, from: Vector3, to: Vector3) => {
    const back = jointFrame(layout.model, posed, finger, joint).clone().invert();
    const a = from.clone().applyMatrix4(back), run = to.clone().applyMatrix4(back).sub(a);
    // In the joint's frame the bone runs along -x with its back toward +z, and the joint turns about y.
    return (run.x * a.z - run.z * a.x) / Math.hypot(run.x, run.z);
  };
  const { points, tipAt } = path;
  return [about(0, points[tipAt - 1]!, points[tipAt]!), path.wrapRad > 0 ? layout.middleKnuckleMm[finger] : about(1, points[0]!, points[tipAt]!)];
}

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

/** The least room any cable leaves over the skin of the back of the wrist, mm, from the wrist bent down by `downRad` to
 * raised by `upRad`, and where: negative is lying on it. Measured side on, from the wrist's axis, where the hand turns. */
export function wristClearance(layout: DeviceLayout, downRad: number, upRad: number): { finger: Finger; clearMm: number; wristRad: number } {
  let worst = { finger: FINGERS[0]!, clearMm: Infinity, wristRad: 0 };
  const steps = 12;
  for (let i = 0; i <= steps; i++) {
    const wristRad = downRad + (upRad - downRad) * i / steps;
    const posed = poseHand(layout.model, poseAt(layout.model, wristRad, 1));
    const axis = layout.model.wristAxis.clone().applyMatrix4(posed.forearm);
    for (const finger of FINGERS) {
      const path = cablePath(layout, finger, posed);
      const [a, b] = [path.points[path.leavesHandAt]!, path.points[path.capAt]!];
      // The nearest the straight run from the hand piece to the housing comes to the axis.
      const run = b.clone().sub(a).setY(0), toAxis = axis.clone().sub(a).setY(0);
      const share = Math.min(1, Math.max(0, toAxis.dot(run) / run.lengthSq()));
      const nearest = toAxis.sub(run.multiplyScalar(share)).length();
      const clearMm = path.wristWrapRad > 0 ? 0 : nearest - layout.cableMm / 2 - layout.wristBackMm;
      if (clearMm < worst.clearMm) worst = { finger, clearMm, wristRad };
    }
  }
  return worst;
}

/** The strap's ends along the back-of-hand piece are kept this share of its length in from either end. */
const STRAP_END = 0.2;
/** The thumb's strap: from the top of its ring, over the back of the web between the thumb and the index finger, to the
 * outside of the back-of-hand piece's edge above the thumb's side, level with the ring along the piece. Tied there, not
 * round the little-finger edge, it never crosses the palm. */
export function thumbStrap(layout: DeviceLayout, posed: PosedHand): [Vector3, Vector3] {
  const ring = layout.rings.find(item => item.role === 'thumb')!;
  const top = new Vector3(-(ring.fromMm + ring.lengthMm / 2), 0, ring.outerMm / 2).applyMatrix4(posed.thumb[ring.segment]!);
  const { handPiece } = layout;
  const piece = posed.hand.clone().multiply(new Matrix4().makeRotationZ(handPiece.turnRad).setPosition(handPiece.originX, 0, AXIS_HEIGHT_MM));
  const along = top.clone().applyMatrix4(piece.clone().invert()).x;
  const xMm = Math.min((1 - STRAP_END) * handPiece.lengthMm, Math.max(STRAP_END * handPiece.lengthMm, along));
  const [u, v] = ovalPoint(handPiece.oval, handPiece.shellDeg[1] * DEG, PIECE.handGapMm + PIECE.handWallMm);
  return [top, new Vector3(xMm, layout.ulnar * u, v).applyMatrix4(piece)];
}

/** How much of a strap, in the world with the hand posed so, runs under the palm or the wrist, mm: below the hand's
 * middle and between the skin's sides there. */
export function strapInPalmMm(layout: DeviceLayout, posed: PosedHand, strap: [Vector3, Vector3]): number {
  const { model } = layout, toHand = posed.hand.clone().invert();
  const [a, b] = strap.map(point => point.clone().applyMatrix4(toHand)) as [Vector3, Vector3];
  const steps = 40;
  let insideMm = 0;
  for (let i = 0; i < steps; i++) {
    const point = a.clone().lerp(b, (i + 0.5) / steps);
    if (point.x < model.palm.knuckleX || point.z >= AXIS_HEIGHT_MM) continue;
    const sides = palmOutline(model, Math.min(0, point.x)).filter(skin => skin.z < 0).map(skin => skin.y);
    if (point.y >= Math.min(...sides) && point.y <= Math.max(...sides)) insideMm += a.distanceTo(b) / steps;
  }
  return insideMm;
}

/** One of the assist's cable parts, at the pose it sits lowest in, for `backClearance`. */
export interface BackReading {
  part: 'cable' | 'tine pulley' | 'bridge pulley' | 'channel cover' | 'bridge' | 'spring housing' | 'spring' | 'coil pulley';
  finger: Finger | null;
  /** What it lies over, and how far it stands above that one's middle toward the back, mm: negative is on the palm side,
   * or under the wrist. A finger's middle is its bones' axis, the hand's and the forearm's their middle line, the wrist's
   * the middle line halfway between the two as it bends. */
  over: 'finger' | 'hand' | 'wrist' | 'forearm';
  heightMm: number;
  /** The pose it sits lowest at, or null for a part fixed to its piece, which every pose carries with it. */
  pose: { wristRad: number; closure: number } | null;
}

/** The lowest any cable, or any part a cable runs through or is pulled by, sits toward the palm, from the wrist bent down
 * by `downRad` to raised by `upRad`, with the fingers straight, half closed and closed: the pulleys and the pins they
 * turn on, the cover over the channel, the bridge, the spring housing, each spring's coil and strip, and the pulley it
 * pulls, at both ends of its travel. */
export function backClearance(layout: DeviceLayout, downRad: number, upRad: number): BackReading {
  const { model, handPiece, housing } = layout, handOut = PIECE.handGapMm + PIECE.handWallMm;
  let lowest: BackReading = { part: 'cable', finger: null, over: 'hand', heightMm: Infinity, pose: null };
  const read = (reading: BackReading) => { if (reading.heightMm < lowest.heightMm) lowest = reading; };
  const fixed = (part: BackReading['part'], finger: Finger | null, over: BackReading['over'], heightMm: number) => read({ part, finger, over, heightMm, pose: null });
  // A piece's sides are where it meets the shell under it, the lowest it reaches round the arm.
  const sides = (oval: Oval, spanDeg: [number, number], out: number) => Math.min(...spanDeg.map(direction => ovalPoint(oval, direction * DEG, out)[1]));
  fixed('channel cover', null, 'hand', sides(handPiece.oval, handPiece.coverDeg, handOut));
  fixed('bridge', null, 'hand', sides(handPiece.oval, handPiece.bridge.spanDeg, handOut));
  for (const section of housing.sections) fixed('spring housing', null, 'forearm', sides(section.oval, section.spanDeg, section.floorMm));
  // A small pulley's outer ring turns in the plane of its frame's first and third columns, on a pin along the second
  // that is as long as its fork is wide.
  const sheave = (frame: Matrix4) => {
    const e = frame.elements;
    return e[14]! - AXIS_HEIGHT_MM - Math.max(SHEAVE.outerMm / 2 * Math.hypot(e[2]!, e[10]!), SHEAVE_FORK_MM / 2 * Math.abs(e[6]!));
  };
  const hook = housing.fromMm + PIECE.capMm + housing.lengthMm;
  for (const finger of FINGERS) {
    fixed('tine pulley', finger, 'hand', sheave(handPiece.pulleys[finger].tip));
    fixed('bridge pulley', finger, 'hand', sheave(handPiece.pulleys[finger].bridge));
    fixed('spring', finger, 'forearm', coilMiddle(layout, finger).z - AXIS_HEIGHT_MM - housing.pocketHeightMm / 2);
    for (const slideMm of [0, housing.travelMm]) {
      fixed('coil pulley', finger, 'forearm', pulleyMiddle(layout, finger, slideMm).z - AXIS_HEIGHT_MM - PULLEY.widthMm / 2);
      for (const point of pulleyRun(layout, finger, slideMm)) fixed('cable', finger, 'forearm', point.z - AXIS_HEIGHT_MM);
    }
    // The strip runs along the lane's floor from the coil to the carrier.
    const slot = housing.slots[finger];
    fixed('spring', finger, 'forearm', slot.floorMm + Math.min(0, slot.slope * (hook - housing.fromMm)));
  }
  const toWristAxis = new Matrix4().makeTranslation(model.wristAxis.x, model.wristAxis.y, model.wristAxis.z);
  const fromWristAxis = toWristAxis.clone().invert();
  const steps = 6, samples = 8;
  for (let i = 0; i <= steps; i++) {
    const wristRad = downRad + (upRad - downRad) * i / steps;
    for (const closure of [0, 0.5, 1]) {
      const posed = poseHand(model, poseAt(model, wristRad, closure));
      const wrist = posed.forearm.clone().multiply(toWristAxis).multiply(new Matrix4().makeRotationY(wristRad / 2)).multiply(fromWristAxis);
      const [toHand, toWrist, toForearm] = [posed.hand, wrist, posed.forearm].map(frame => frame.clone().invert()) as [Matrix4, Matrix4, Matrix4];
      const middle = (frame: Matrix4) => (point: Vector3) => point.clone().applyMatrix4(frame).z - AXIS_HEIGHT_MM;
      for (const finger of FINGERS) {
        const { points, tipAt, leavesHandAt, capAt } = cablePath(layout, finger, posed);
        // From the tie over the middle knuckle to the tine's pulley the cable lies over the finger, on the outside of
        // the middle knuckle's bend: it is on the back if it is above either bone's axis.
        const bones = posed.fingers[finger].slice(0, 2).map(frame => frame.clone().invert());
        const overFinger = (point: Vector3) => Math.max(...bones.map(bone => point.clone().applyMatrix4(bone).z));
        const runs: [number, number, BackReading['over'], (point: Vector3) => number][] = [
          [0, tipAt, 'finger', overFinger], [tipAt, leavesHandAt, 'hand', middle(toHand)],
          [leavesHandAt, capAt, 'wrist', middle(toWrist)], [capAt, points.length - 1, 'forearm', middle(toForearm)],
        ];
        for (const [from, to, over, height] of runs) {
          for (let k = from; k < to; k++) {
            for (let s = 0; s <= samples; s++) {
              read({ part: 'cable', finger, over, heightMm: height(points[k]!.clone().lerp(points[k + 1]!, s / samples)), pose: { wristRad, closure } });
            }
          }
        }
      }
    }
  }
  return lowest;
}

export { at };
