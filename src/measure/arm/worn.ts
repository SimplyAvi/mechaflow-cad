/* The arm assist as the person wears it, in 3D: the harness and the back plate with the battery and the controller on
 * the trunk, the back frame with both drums and their motors, the bars beside the arm with the pulleys and the cables,
 * the two cuffs, the elbow hinge, and the hand end. docs/arm-assist-standard.md, "Worn on the body", says what is the
 * standard's and what this drawing adds.
 *
 * The standard's layout is flat: every point of it is in one plane, the shoulder at its origin. Worn, that plane
 * stands beside the arm, so every sector, drum, pulley and joint keeps the layout's own forward and upward place; each
 * cable runs in a plane of its own beside it and keeps its routed length in the layout's plane, and the upper bar leans in
 * along the arm. The lift, motor and mass figures are worked from the layout and nothing here changes it: this file only
 * reads it. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { cutPoints, insideBody, skinDistance, type BodySurface, type GroupFilter } from '../../body/bodySurface';
import { backRest, chestStrap, HARNESS, shoulderStrap, trunkOf, waistBelt, type StrapRows } from '../../body/harness';
import { activitiesFor } from '../../body/activities';
import { armJoints, forearmFrame, outwardOf, shoulderTurn, turnVec, ZERO_ARM, type BodySide, type Vec } from '../../body/lifelike/joints';
import {
  band, between, block, cornersOf, crossOf, dotOf, filled, lengthOf, mergeMeshes, minus, plus, sector, shell, times, tube, unitOf, wheel,
  type WornMesh, type WornPart,
} from '../../body/wornShapes';
import { cablePath, routeCable } from '../../layout/cables';
import { isLink, layoutOf, pointOf, standInOf } from '../../layout/geometry';
import { itemById } from '../../library/catalog';
import { outlineOf } from '../../library/outline';
import type { AssemblyDocument, Layout } from '../../precision/documents';
import { AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import type { CuffLayout, CuffSettings, Strap } from '../cuff';
import { cablePath as fingerCable, PIECE, poseAt, pulleyRun, thumbStrap } from '../hand/device';
import { FINGERS, poseHand } from '../hand/handShape';
import { FOREARM_RING, forearmRaces } from './cuffs';
import { screwDims, screwOfItemId } from '../../library/standards';
import { DRUM_MM, ELBOW_END, GUARD_FIXING, guardOf, HINGE_PIN_MM, TUBES, type MachineIds } from './machine';
import type { ArmDesign } from './standard';
import { BATTERY_ITEM, CONTROLLER_ITEM, STOP_ITEM, ZONES } from '../../suit/core';
import type { Wearer } from './wearer';

/** What is carried on the back besides the standard's own parts: a battery pack, a controller board and an emergency
 * stop the wearer can press. The standard names none of them, so they are this drawing's picks, each the parts
 * library's only part of its kind that can be worn. docs/arm-assist-standard.md, "Worn on the body", gives the reasons. */
export { BATTERY_ITEM, CONTROLLER_ITEM, STOP_ITEM };

/** The sizes this drawing chooses, mm: the standard states none of them. */
export const WORN = {
  /** Between the outside of a cuff, or of the forearm ring bearing's races, and the bar beside it: each bar stands just
   * outside its own cuff, so a coat sleeve goes over as little as it can. */
  clearMm: 1.5,
  sheaveMm: 10,
  /** What each of the fork's cheeks keeps round the hinge pin's hole, least: the pin's own radius, so a cheek ends in an eye
   * twice the pin across, 24 mm round the 12 mm pin, inside the bar's 25 mm. That is a knuckle joint's customary eye,
   * twice its pin across (Bhandari, Design of Machine Elements). A bought steel fork head for a 12 mm pin keeps 8 mm past
   * its hole at its end (DIN 71752, 12 × 24). Nothing works out the hole's tearing or crushing: the parts library's pin
   * rules leave both unchecked (docs/standard-parts.md). */
  forkWallMm: HINGE_PIN_MM / 2,
  frameTubeMm: 16,
  /** The elbow cable's sheath, across: one for a 1/8 in cable, inside the upper bar from its top to the sheath stop. */
  sheathMm: 6,
  /** The shoulder's links and bearings. The flexion and the abduction bearing are thin ones, 24 mm across and 5 mm wide, a
   * 61802's size, and the abduction bearing stands `bearingOutMm` further out from the shoulder than the upper bar's top
   * needs: putting on a coat, the skin at the shoulder's front swells toward it, and bending the elbow fully brings the
   * hand up to it, so a wider bearing or one further out or in meets one or the other. The shoulder cable's plane is
   * `laneMm` beyond the flexion bearing. The ring bearing's rail goes round the upper arm's line `railAlongMm` down it from
   * the shoulder's middle, so the rail, the abduction link's yoke round it and the bar's carriage on it end 46 mm down the
   * arm, above where the upper arm's cuff starts for a person 1750 mm tall, where a coat sleeve goes round the arm. It
   * stands `railClearMm` off the skin, and off the cuff where a shorter arm brings the cuff under it, as the arm is drawn:
   * putting on a coat, the upper arm swells toward the abduction link as the arm goes back, into it from 8 mm off; washing
   * under the other arm, the skin of the arm's inside bunches up toward the rail. */
  shoulder: { laneMm: 12, linkTubeMm: 10, railTubeMm: 10, bearingMm: 24, bearingWidthMm: 5, bearingOutMm: 2, railAlongMm: 38, railClearMm: 10 },
  /** The abduction link's hoop, a strip lying flat round the ring bearing's rail, which is fixed along its inner side, thick
   * and wide, and the bar's carriage on the rail, along it, out from the arm and along the arm. The carriage holds the rail
   * from the arm's side, as a curved guide's block holds a rail bolted to its base, so behind the arm nothing stands further
   * from it than the strip: a link going round outside the rail, clear of the bar, would stand in a car's seat back there. */
  hoop: { thickMm: 4, wideMm: 16, carriageMm: [20, 10.5, 16] },
  /** The back frame's two feet, flat bars that carry the back plate's sheet on up past its top edge, across and thick, each
   * this far either side of the spine as a share of the plate's half width, between the shoulder straps. A strut's tube
   * begins on its foot `tubeAboveShouldersMm` above the shoulder joints, where a car's seat back ends: below that only the
   * flat feet stand behind the back, within the pad's and the plate's depth. `lapMm` of each foot is on the plate. */
  foot: { acrossMm: 30, thickMm: 8, share: 0.5, tubeAboveShouldersMm: 20, lapMm: 20 },
  /** The stop button stands on the front of the belt this far from the body's middle, toward the free arm, where that
   * hand reaches it and the worn arm, reaching across or washing, does not. */
  stopFromMiddleMm: 45,
  /** A side-release buckle's length along its strap, mm: one for the chest strap's 25 mm webbing and one for the belt's
   * 50 mm. Each buckle is on the front and ends at the inner edge of the worn arm's shoulder strap: there the other hand
   * comes to the chest strap's on every arm of the samples, where nearer the free arm a long arm's hand is too near its
   * own shoulder to bend back to it. The belt's lies between that shoulder strap's end and the stop button; on a shorter
   * person, whose harness is narrower, it keeps its gap from the button and runs onto the shoulder strap's end. */
  chestBuckleLongMm: 60,
  beltBuckleLongMm: 90,
  /** The least gap across the body between the belt's buckle and the stop button's head, mm, so a squeeze of the buckle does not
   * come onto the button. */
  buckleClearOfStopMm: 5,
  /** The light and buzzer lie on the front of the free arm's shoulder strap this far below the shoulder joints, on the
   * upper chest: the wearer sees the light looking down and a helper in front of them sees it. On the chest strap the worn
   * forearm, washing under the other arm, pressed into it; here no arm does. */
  alertBelowShouldersMm: 70,
  /** The light and buzzer's case across, up and out from the strap, mm: room for a 12 mm buzzer, its lens and a coin cell. */
  alertMm: [40, 30, 10],
  /** The shoulder release's handle, along the frame's arm to the flexion bearing, across it and out from it, mm, and how far
   * its near end stands past the circle the shoulder's sector turns through: on the arm's outer face behind the shoulder,
   * where a helper beside the person reaches it. */
  release: { mm: [40, 14, 6], pastSectorMm: 5 },
} as const;

const COLORS = {
  webbing: '#39424e', pad: '#59626d', plate: '#aab2bb', battery: '#2f7d55', controller: '#1f6f8b', stopBox: '#f2c200', stopHead: '#c62828', alertBox: '#2b3038', alertLens: '#e8f5e9',
  frame: '#8d96a0', bar: '#bcc3ca', pulley: '#d9902f', drum: '#a85a17', motor: '#2b3038', printed: '#e6ebf1', hinge: '#6b7480',
  cable: '#2563eb', sheath: '#1e3a8a', power: '#c62828', signal: '#6b7280', hook: '#4b5563', guard: '#d3d9df', release: '#e53935', screw: '#2b3038',
} as const;

export interface WornInput {
  /** The design the layout is read from: the person's own once the arm is drawn, the standard's proposal before. */
  machine: AssemblyDocument;
  ids: MachineIds;
  design: Pick<ArmDesign, 'forearmCuff' | 'upperCuff' | 'hand'>;
  wearer: Wearer;
  surface: BodySurface;
}
export interface WornArm {
  parts: WornPart[];
  /** How far beside the arm's middle line the upper bar stands at the middle of the upper arm's cuff, mm, where a coat
   * sleeve goes over the two. */
  besideMm: number;
}

/** How far beside the arm the upper bar stands where the upper arm's cuff cannot be drawn on the body: clear of the
 * standard's own cuff, by half the upper bar. */
export function besideMm(design: Pick<ArmDesign, 'upperCuff'>): number {
  const { layout, settings } = design.upperCuff;
  const widest = Math.max(...layout.stations.map(station => station.oval.halfWidth + station.flareMm));
  return widest + settings.gapMm + settings.wallMm + WORN.clearMm + TUBES.upper.outerMm / 2;
}

const X: Vec = [1, 0, 0], Z: Vec = [0, 0, 1];
/** The radius, mm, of a cuff bracket's tube: from a cuff's side, or a race's outside, to its bar. */
const BRACKET_MM = 5;
/** A cable's tie on its sector, mm across, and the radius of the flexion link's pin the shoulder's sector turns on, mm. */
const TIE_MM = 10, PIN_MM = 8;
/** The axis raising the arm forward turns it about in the layout, which is drawn with x forward and z up for either arm. */
const RAISING: Vec = [0, -1, 0];
/** How far from the elbow's hinge the forearm bar's bracket to a ring bearing race starts at the least, mm: past the elbow
 * guard's reach by the bracket's radius and the drawing's clearance, so the guard's upper arm plate, which turns between
 * the race and the bar within that reach, misses it. */
export const raceClearMm = (guard: { reachMm: number }): number => guard.reachMm + BRACKET_MM + WORN.clearMm;
const vec = (v: Vector3): Vec => [v.x, v.y, v.z];
/** The place between `a` and `b` nearest to a point, never past either end. Where the two are one place it is that
 * place, so what is fixed on a bar dragged to no length still has somewhere to be. */
const nearestOn = (a: Vec, b: Vec, point: Vec): Vec => {
  const along = minus(b, a), length = dotOf(along, along);
  return length < 1e-9 ? a : between(a, b, Math.max(0, Math.min(1, dotOf(minus(point, a), along) / length)));
};

/** A bought part from the library, drawn as its catalog outline: its own z along `axis` from `origin`, its x along `across`. */
function itemShapes(itemId: string, origin: Vec, axis: Vec, across: Vec, colors: readonly string[]): WornPart['shapes'] {
  const item = itemById(itemId);
  if (!item) return [];
  const other = crossOf(axis, across);
  return outlineOf(item).slabs.map((slab, i) => {
    const centre = plus(origin, times(axis, (slab.z0 + slab.z1) / 2)), color = colors[Math.min(i, colors.length - 1)]!;
    return slab.shape === 'circle'
      ? { color, mesh: wheel(centre, axis, slab.widthMm / 2, slab.z1 - slab.z0) }
      : { color, mesh: block(centre, [across, other, axis], [slab.sizeMm, slab.depthMm, slab.z1 - slab.z0]) };
  });
}

/** A bought part's body along its own z, its widest slab, and the whole part's reach along z. */
function reachOf(itemId: string): { body: { z0: number; z1: number; widthMm: number }; z0: number; z1: number } {
  const item = itemById(itemId), slabs = item ? outlineOf(item).slabs : [];
  if (!slabs.length) return { body: { z0: -40, z1: 0, widthMm: 40 }, z0: -40, z1: 0 };
  const body = slabs.reduce((best, slab) => slab.widthMm > best.widthMm ? slab : best);
  return { body, z0: Math.min(...slabs.map(slab => slab.z0)), z1: Math.max(...slabs.map(slab => slab.z1)) };
}

/** The power cable, across, and how far above the controller it goes through the back plate to run under it, mm. */
const POWER_MM = 5, POWER_HOLE_MM = 15;
/** A soft cuff strap's webbing, mm thick. */
const STRAP_MM = 1.5;
/** How far webbing pulled snug presses into the skin under it, mm. */
const WEBBING_GIVE_MM = 3;
const strapPart = (id: string, name: string, strap: StrapRows, thickMm: number, labelAt: number): WornPart => {
  const middle = strap.rows[1]!, at = middle[Math.round(labelAt * (middle.length - 1))]!, way = strap.outward[1]![Math.round(labelAt * (middle.length - 1))]!;
  return {
    id, name, on: 'body', paddingMm: WEBBING_GIVE_MM, path: middle,
    shapes: [{ color: COLORS.webbing, mesh: band(strap.rows, strap.outward, thickMm) }],
    label: { at: plus(at, times(way, thickMm)), facing: way },
  };
};

/** Where one strap closes, as a worn part's `fastens` lists it. */
type Closure = NonNullable<WornPart['fastens']>[number];
/** What each of a cuff's straps is called, in order from the elbow: one at an end of the cuff by the joint it is nearest,
 * `far` being the joint past the cuff's other end, and one between them by its place from the elbow. */
const strapNames = (cuff: string, count: number, far: string): string[] => Array.from({ length: count }, (_, i) =>
  count === 1 ? `${cuff} strap` : i === 0 ? `${cuff} strap nearest the elbow` : i === count - 1 ? `${cuff} strap nearest the ${far}` : `${cuff} strap ${i + 1} of ${count} from the elbow`);

/** The cross-section of a cuff's band at a station: places round it from one side of the opening, underneath, to the other. */
const AROUND = 24;
const bandAngles = (edge: number) => Array.from({ length: AROUND + 1 }, (_, i) => Math.PI - edge + (Math.PI + 2 * edge) * i / AROUND);

/** The forearm's cuff, as the standard lays it out round the measured arm: the shell's inner face the liner's
 * thickness off the skin's oval, its outer face a wall further. A palm-side cuff is turned over about the arm's middle
 * line, as its part is placed (cuffPlacement). */
function forearmCuffMesh(layout: CuffLayout, settings: CuffSettings, armFrame: Matrix4, side: BodySide, thumb: Vec): {
  mesh: WornMesh; straps: WornMesh | null; closures: Closure[]; race: (atMm: number) => { mesh: WornMesh; outer: Vec; axis: Vec };
} {
  const turned = layout.openOn === 'palm' ? -1 : 1;
  const place = (atMm: number, oval: Oval, direction: number, outMm: number): Vec => {
    const [u, v] = ovalPoint(oval, direction, outMm);
    return vec(new Vector3(atMm, turned * u, AXIS_HEIGHT_MM + turned * v).applyMatrix4(armFrame));
  };
  // A side shell covers `shellSpanDeg` of the turn round the forearm, centred on the side away from the body: in the
  // cuff's own frame that is along its width axis, which lies to the left or to the right with the wearer's side.
  const lateral = side === 'left' ? 0 : Math.PI, rad = Math.PI / 180, span = (settings.shellSpanDeg ?? 360) * rad;
  const centre = 1.5 * Math.PI + (settings.shellTurnDeg ?? 0) * rad;
  const angles = (edge: number) => settings.shellSpanDeg === undefined ? bandAngles(edge) : Array.from({ length: AROUND + 1 }, (_, i) => centre - span / 2 + span * i / AROUND);
  const face = (outMm: number) => layout.stations.map(station => angles(station.edge).map(direction => place(station.atMm, station.oval, direction, station.flareMm + outMm)));
  const middle = layout.stations[Math.floor(layout.stations.length / 2)]!;
  const onShell = middle.flareMm + settings.gapMm + settings.wallMm + FOREARM_RING.gapMm;
  const raceMiddle = lateral + (side === 'left' ? -1 : 1) * FOREARM_RING.towardBackDeg * rad;
  const raceAngles = Array.from({ length: 13 }, (_, i) => raceMiddle + (-1 + 2 * i / 12) * FOREARM_RING.halfSpanDeg * rad);
  const raceFace = (atMm: number, outMm: number) => [-0.5, 0.5].map(off => raceAngles.map(direction => place(atMm + off * FOREARM_RING.widthMm, middle.oval, direction, outMm)));
  // The soft straps go round the rest of the arm from one edge of the shell to the other, directly on the skin, through the
  // shell's slots at its two edges. Each strap is its own band: lofted through one shell, the rows of one strap would be
  // joined to the next, laying webbing on all the skin between them, which the coat sleeve's cut would count.
  const strapAngles = Array.from({ length: AROUND + 1 }, (_, i) => centre + span / 2 + (2 * Math.PI - span) * i / AROUND);
  const strapBand = (strap: Strap): WornMesh => {
    const here = layout.stations.reduce((best, item) => Math.abs(item.atMm - strap.atMm) < Math.abs(best.atMm - strap.atMm) ? item : best);
    const rows = (outMm: number) => [-0.5, 0, 0.5].map(off => strapAngles.map(direction => place(strap.atMm + off * settings.strapWidthMm, here.oval, direction, here.flareMm + outMm)));
    return shell(rows(0), rows(STRAP_MM));
  };
  // Each strap closes on the forearm's thumb side, which faces the body's middle as the forearm lies palm down on an
  // armrest or a table: the other hand comes across the body to it there. The cuff turns with the forearm, so the closure
  // stays on that side of it in every pose. A strap's place is measured from the wrist, so the furthest along is the
  // elbow's.
  const strapped = layout.straps.length && settings.shellSpanDeg !== undefined;
  const fromElbow = [...layout.straps].sort((a, b) => b.atMm - a.atMm), names = strapNames('Forearm cuff', fromElbow.length, 'wrist');
  const closures: Closure[] = !strapped ? [] : fromElbow.map((strap, k) => {
    const here = layout.stations.reduce((best, item) => Math.abs(item.atMm - strap.atMm) < Math.abs(best.atMm - strap.atMm) ? item : best);
    const middle = vec(new Vector3(strap.atMm, 0, AXIS_HEIGHT_MM).applyMatrix4(armFrame));
    const around = strapAngles.map(direction => { const at = place(strap.atMm, here.oval, direction, here.flareMm + STRAP_MM); return { at, facing: unitOf(minus(at, middle)) }; });
    return { name: names[k]!, ...around.reduce((best, item) => dotOf(item.facing, thumb) > dotOf(best.facing, thumb) ? item : best) };
  });
  return {
    mesh: shell(face(settings.gapMm), face(settings.gapMm + settings.wallMm)),
    straps: strapped ? mergeMeshes(layout.straps.map(strapBand)) : null,
    closures,
    race: atMm => ({
      mesh: shell(raceFace(atMm, onShell), raceFace(atMm, onShell + FOREARM_RING.thickMm)),
      outer: place(atMm, middle.oval, raceMiddle, onShell + FOREARM_RING.thickMm),
      axis: vec(new Vector3(atMm, 0, AXIS_HEIGHT_MM).applyMatrix4(armFrame)),
    }),
  };
}

/** The skin round a limb at one place along it: how far it is from the middle line each way, and which ways are
 * blocked, where the limb is not free all round because it runs into the body, as the upper arm does at the armpit. */
interface SkinRound { radius: (direction: number) => number; blocked: (direction: number) => boolean }

/** The cut's points are gathered by direction, 48 to the turn, the furthest in each kept so the answer is never inside
 * the skin, and a direction is read between the two nearest that hold one. A direction that holds none and is still
 * inside the body `withinMm` out is blocked. Null where the cut finds too little skin to go round. */
const TURN_PARTS = 48;
function skinRound(surface: BodySurface, groups: GroupFilter, centre: Vec, axis: Vec, u: Vec, v: Vec, withinMm: number): SkinRound | null {
  const furthest = new Array<number>(TURN_PARTS).fill(0);
  let found = 0;
  for (const point of cutPoints(surface, centre, axis, groups)) {
    const off = minus(point, centre), [a, b] = [dotOf(off, u), dotOf(off, v)], radius = Math.hypot(a, b);
    if (radius >= withinMm) continue;
    const part = Math.floor((Math.atan2(b, a) + Math.PI) / (2 * Math.PI) * TURN_PARTS) % TURN_PARTS;
    if (!furthest[part]) found++;
    furthest[part] = Math.max(furthest[part]!, radius);
  }
  if (found < TURN_PARTS / 3) return null;
  const partOf = (direction: number) => (Math.atan2(Math.sin(direction), Math.cos(direction)) + Math.PI) / (2 * Math.PI) * TURN_PARTS;
  const held = (from: number, step: 1 | -1) => { for (let k = 0; ; k++) { const part = ((from + step * k) % TURN_PARTS + TURN_PARTS) % TURN_PARTS; if (furthest[part]) return { radius: furthest[part]!, steps: k }; } };
  const inside = new Map<number, boolean>();
  return {
    radius: direction => {
      // Each part's radius is taken at its middle direction.
      const place = partOf(direction) - 0.5, low = Math.floor(place);
      const before = held(low, -1), after = held(low + 1, 1), span = before.steps + after.steps + 1;
      return before.radius + (after.radius - before.radius) * (place - low + before.steps) / span;
    },
    blocked: direction => {
      const part = Math.floor(partOf(direction)) % TURN_PARTS;
      if (furthest[part]) return false;
      if (!inside.has(part)) {
        const middle = (part + 0.5) / TURN_PARTS * 2 * Math.PI - Math.PI;
        inside.set(part, insideBody(surface, plus(centre, plus(times(u, withinMm * Math.cos(middle)), times(v, withinMm * Math.sin(middle))))));
      }
      return inside.get(part)!;
    },
  };
}

/** The skin round the upper arm is whatever skin is within this many half widths of its middle line: near the armpit
 * the arm's own skin moves most with the trunk, so it cannot be told by which bone it follows. */
const NEAR_THE_ARM = 1.25;
/** How near the liner's thickness the shell's inner face must come to the skin for that way round the arm to be free, mm. */
const FOLLOWS_WITHIN_MM = 0.5;
/** Skin further than this from the shell's face is not looked for while the face is settled, mm. */
const SKIN_NEARBY_MM = 20;
const EVERY_GROUP: GroupFilter = [''];

/**
 * The upper arm's cuff on the body's own upper arm. The standard makes this cuff to a stand-in, the forearm's widest
 * section scaled up, since no upper arm is measured; the body's upper arm is fitted to that same distance round but is
 * not that oval all along. Worn, the cuff keeps the standard's place along the arm from the elbow, its length, its
 * opening, its liner's thickness and its wall, and follows the body's skin, so that the picture shows it lying on the
 * arm it is drawn on.
 */
function upperCuffMesh(surface: BodySurface, wearer: Wearer, layout: CuffLayout, settings: CuffSettings): {
  mesh: WornMesh; straps: WornMesh | null; closures: Closure[]; side: (atMm: number) => Vec; axis: Vec; up: Vec;
} | null {
  const joints = armJoints(wearer.posed, wearer.side), axis = unitOf(minus(joints.shoulder, joints.elbow));
  if (lengthOf(axis) < 0.5) return null;
  // Up when the arm is level, as the layout draws it; turned with the arm from there.
  const level = crossOf([0, 1, 0], axis), up = lengthOf(level) > 1e-6 ? unitOf(level) : Z, across = crossOf(up, axis);
  // A station between each two of the standard's, so the shell follows the skin's swell between them.
  // The side of the band away from the body, where the upper bar's bracket takes hold: the place round each ring nearest that way.
  const outside = dotOf(across, [0, outwardOf(wearer.side), 0]) >= 0 ? 0 : Math.PI, outsideDirection = outside;
  const stations = layout.stations.flatMap((station, i) => {
    const next = layout.stations[i + 1];
    return next ? [station, { atMm: (station.atMm + next.atMm) / 2, flareMm: (station.flareMm + next.flareMm) / 2, oval: station.oval, edge: (station.edge + next.edge) / 2 }] : [station];
  });
  const rings = stations.map(station => {
    const centre = plus(joints.elbow, times(axis, station.atMm));
    const skin = skinRound(surface, EVERY_GROUP, centre, axis, across, up, NEAR_THE_ARM * station.oval.halfWidth);
    const radius = (direction: number) => skin ? skin.radius(direction) : Math.hypot(...ovalPoint(station.oval, direction));
    const out = (direction: number, mm: number): Vec => plus(centre, plus(times(across, mm * Math.cos(direction)), times(up, mm * Math.sin(direction))));
    // The gathered directions give the skin's radius to a millimetre or two. The shell's inner face is then moved in
    // or out along its direction until it is the liner's thickness off the nearest skin, the chest's as much as the
    // arm's. A direction is not free where that cannot be had: where the arm runs into the body, or where the chest is
    // so near that the shell's wall would be in it.
    const lining = station.flareMm + settings.gapMm, settled = new Map<number, { reach: number; free: boolean }>();
    const reachOf = (direction: number) => {
      let found = settled.get(direction);
      if (!found) {
        let reach = radius(direction) + lining, off = lining;
        if (skin) for (let pass = 0; pass < 3; pass++) {
          off = skinDistance(surface, out(direction, reach), SKIN_NEARBY_MM);
          reach = Math.max(0, reach + lining - off);
        }
        // Judged by what the last move set out from: each move brings the face nearer than that.
        found = { reach, free: !skin || (!skin.blocked(direction) && Math.abs(off - lining) < FOLLOWS_WITHIN_MM && !insideBody(surface, out(direction, reach + settings.wallMm))) };
        settled.set(direction, found);
      }
      return found;
    };
    // The band goes from one side of the opening round underneath to the other, as far each way as the arm is free:
    // at the armpit the inner side of the arm runs into the chest, and the band is cut back to where the arm begins.
    const all = bandAngles(station.edge), under = Math.floor(all.length / 2);
    let [first, last] = [under, under];
    while (first > 0 && reachOf(all[first - 1]!).free) first--;
    while (last < all.length - 1 && reachOf(all[last + 1]!).free) last++;
    // A side shell is centred on the side away from the body, whatever the skin does elsewhere.
    const span = (settings.shellSpanDeg ?? 0) * Math.PI / 180;
    const round = settings.shellSpanDeg === undefined ? all.map((_, i) => all[first]! + (all[last]! - all[first]!) * i / (all.length - 1))
      : all.map((_, i) => outsideDirection - span / 2 + span * i / (all.length - 1));
    const inner = round.map(direction => reachOf(direction).reach);
    return { station, round, at: (i: number, outMm: number): Vec => out(round[i]!, inner[i]! - settings.gapMm + outMm) };
  });
  const face = (outMm: number) => rings.map(ring => ring.round.map((_, i) => ring.at(i, outMm)));
  // The soft straps go from each edge of the shell round the rest of the arm on the skin of the upper arm, each as far as
  // the arm is clear of the chest: where the arm presses into the body they stop, and the two ends meet on the strap's
  // own fastening there. Each strap closes where the other hand comes to it across the body: on the front of the arm
  // turned halfway to its inner side, or, where the strap is cut back before the front, at the end of the piece from the
  // shell's front edge. Further in, the hand would have to come between the arm and the body. A strap with nothing left
  // from the shell's front edge, as the one by the armpit, closes on the shell at that edge, where it comes through the
  // shell's slot and folds back: what is left of it, if anything, is round the back of the arm, where no hand comes.
  const closings: { atMm: number; at: Vec; facing: Vec }[] = [];
  const strapPieces = (): { inner: Vec[][]; outer: Vec[][] }[] => settings.shellSpanDeg === undefined ? [] : layout.straps.flatMap(strap => {
    const station = layout.stations.reduce((best, item) => Math.abs(item.atMm - strap.atMm) < Math.abs(best.atMm - strap.atMm) ? item : best);
    const own = skinRound(surface, [`upperarm.${wearer.side === 'left' ? 'L' : 'R'}`], plus(joints.elbow, times(axis, strap.atMm)), axis, across, up, NEAR_THE_ARM * station.oval.halfWidth);
    const spanRad = settings.shellSpanDeg! * Math.PI / 180;
    const direction = (i: number) => outsideDirection + spanRad / 2 + (2 * Math.PI - spanRad) * i / AROUND;
    const rowAt = (off: number, outMm: number) => Array.from({ length: AROUND + 1 }, (_, i) => {
      const centre = plus(joints.elbow, times(axis, strap.atMm + off * settings.strapWidthMm)), way = direction(i);
      const radius = (own ? own.radius(way) : Math.hypot(...ovalPoint(station.oval, way))) + outMm;
      return plus(centre, plus(times(across, radius * Math.cos(way)), times(up, radius * Math.sin(way))));
    });
    const clear = [-0.5, 0, 0.5].map(off => rowAt(off, 0).map(point => skinDistance(surface, point, SKIN_NEARBY_MM) > -(WEBBING_GIVE_MM - 1.5)))
      .reduce((all, row) => all.map((ok, i) => ok && row[i]!));
    let a = 0, b = AROUND;
    while (a < AROUND && clear[a + 1]) a++;
    while (b > 0 && clear[b - 1]) b--;
    const runs = (a >= b ? [[0, AROUND]] : [[0, a], [b, AROUND]]).filter(([from, to]) => to! - from! >= 1);
    // The shell's front edge is whichever end of the strap faces the arm's front, `up`, more; `wanted` is the direction
    // halfway round from the front to the inner side.
    const frontEnd = Math.sin(direction(0)) > Math.sin(direction(AROUND)) ? 0 : AROUND, inner = outsideDirection + Math.PI;
    const wanted = Math.atan2(1 + Math.sin(inner), Math.cos(inner));
    const front = runs.find(([from, to]) => from! <= frontEnd && frontEnd <= to!);
    const places = (front ? [front] : []).flatMap(([from, to]) => Array.from({ length: to! - from! + 1 }, (_, k) => from! + k));
    const fromWanted = (i: number) => Math.abs(Math.atan2(Math.sin(direction(i) - wanted), Math.cos(direction(i) - wanted)));
    const facing = (way: number) => unitOf(plus(times(across, Math.cos(way)), times(up, Math.sin(way))));
    if (places.length) {
      const i = places.reduce((best, k) => fromWanted(k) < fromWanted(best) ? k : best);
      closings.push({ atMm: strap.atMm, at: rowAt(0, STRAP_MM)[i]!, facing: facing(direction(i)) });
    }
    else {
      // The strap's first place is at the last of the shell's, and its last at the shell's first. The shell's ring nearest
      // the strap gives the edge, carried along the arm to the strap's own place.
      const ring = rings.reduce((best, item) => Math.abs(item.station.atMm - strap.atMm) < Math.abs(best.station.atMm - strap.atMm) ? item : best);
      const edge = frontEnd === 0 ? ring.round.length - 1 : 0, onShell = ring.at(edge, settings.gapMm + settings.wallMm + STRAP_MM);
      closings.push({ atMm: strap.atMm, at: plus(onShell, times(axis, strap.atMm - ring.station.atMm)), facing: facing(ring.round[edge]!) });
    }
    return runs.map(([from, to]) => {
      const rows = (outMm: number) => [-0.5, 0, 0.5].map(off => rowAt(off, outMm).slice(from, to! + 1));
      return { inner: rows(0), outer: rows(STRAP_MM) };
    });
  });
  const strapped = strapPieces().map(piece => shell(piece.inner, piece.outer));
  // Every strap has its closure, one the arm leaves nothing of to draw as well: it still comes through the shell's slot.
  // A strap's place is measured from the elbow, so the nearest is the elbow's.
  const fromElbow = [...layout.straps].sort((a, b) => a.atMm - b.atMm), names = strapNames('Upper arm cuff', fromElbow.length, 'shoulder');
  const closures: Closure[] = fromElbow.flatMap((strap, k) => closings.filter(closing => closing.atMm === strap.atMm).map(({ at, facing }) => ({ name: names[k]!, at, facing })));
  const strapMesh: WornMesh | null = strapped.length ? strapped.reduce((all, mesh) => ({ positions: [...all.positions, ...mesh.positions], indices: [...all.indices, ...mesh.indices.map(index => index + all.positions.length / 3)] })) : null;
  const turned = (direction: number) => Math.abs(Math.atan2(Math.sin(direction - outside), Math.cos(direction - outside)));
  return {
    mesh: shell(face(settings.gapMm), face(settings.gapMm + settings.wallMm)),
    straps: strapMesh, closures,
    side: atMm => {
      const ring = rings.reduce((best, item) => Math.abs(item.station.atMm - atMm) < Math.abs(best.station.atMm - atMm) ? item : best);
      return ring.at(ring.round.reduce((best, direction, i) => turned(direction) < turned(ring.round[best]!) ? i : best, 0), settings.gapMm + settings.wallMm);
    },
    axis, up,
  };
}

/** The hand assist standard's pieces on the lifelike hand, at rest: the finger rings, the piece on the back of the
 * hand with its bridge, the spring housing on the back of the forearm piece, the four finger cables and the thumb's
 * strap. Everything but the rings is over the back; the palm and the underside of the wrist carry nothing. */
function handAssistShapes(hand: NonNullable<ArmDesign['hand']>, armFrame: Matrix4): { shapes: WornPart['shapes']; top: Vec; points: Vec[] } {
  const layout = hand.layout, { model, handPiece, housing, ulnar } = layout, posed = poseHand(model, poseAt(model, 0, 0));
  const world = (point: Vector3): Vec => vec(point.applyMatrix4(armFrame));
  const shapes: WornPart['shapes'] = [];
  for (const ring of layout.rings) {
    const frame = ring.digit === 'thumb' ? posed.thumb[ring.segment]! : posed.fingers[ring.digit][ring.segment]!;
    const circle = (xMm: number, radiusMm: number) => Array.from({ length: 17 }, (_, i) => world(new Vector3(xMm, radiusMm * Math.cos(i * Math.PI / 8), radiusMm * Math.sin(i * Math.PI / 8)).applyMatrix4(frame)));
    const ends = [-ring.fromMm, -(ring.fromMm + ring.lengthMm)];
    shapes.push({ color: COLORS.printed, mesh: shell(ends.map(x => circle(x, ring.boreMm / 2)), ends.map(x => circle(x, ring.outerMm / 2))) });
  }
  const piece = posed.hand.clone().multiply(new Matrix4().makeRotationZ(handPiece.turnRad).setPosition(handPiece.originX, 0, AXIS_HEIGHT_MM));
  const onPiece = (xMm: number, degrees: number, outMm: number): Vec => {
    const [u, v] = ovalPoint(handPiece.oval, degrees * Math.PI / 180, outMm);
    return world(new Vector3(xMm, ulnar * u, v).applyMatrix4(piece));
  };
  const over = (span: readonly [number, number], fromMm: number, toMm: number, innerMm: number, outerMm: number) => {
    const along = Array.from({ length: 5 }, (_, i) => fromMm + (toMm - fromMm) * i / 4), round = Array.from({ length: 17 }, (_, i) => span[0] + (span[1] - span[0]) * i / 16);
    return shell(along.map(x => round.map(degrees => onPiece(x, degrees, innerMm))), along.map(x => round.map(degrees => onPiece(x, degrees, outerMm))));
  };
  const shellOut = PIECE.handGapMm + PIECE.handWallMm;
  shapes.push({ color: COLORS.printed, mesh: over(handPiece.shellDeg, 0, handPiece.lengthMm, PIECE.handGapMm, shellOut) });
  shapes.push({ color: COLORS.printed, mesh: over(handPiece.bridge.spanDeg, handPiece.lengthMm - handPiece.bridge.lengthMm, handPiece.lengthMm, shellOut, shellOut + handPiece.bridge.heightMm) });
  const section = (outMm: (item: typeof housing.sections[number]) => number) => housing.sections.map(item => Array.from({ length: 9 }, (_, i) => {
    const [u, v] = ovalPoint(item.oval, (item.spanDeg[0] + (item.spanDeg[1] - item.spanDeg[0]) * i / 8) * Math.PI / 180, outMm(item));
    return world(new Vector3(item.atMm, ulnar * u, AXIS_HEIGHT_MM + v).applyMatrix4(posed.forearm));
  }));
  const tops = section(item => item.topMm);
  shapes.push({ color: COLORS.printed, mesh: shell(section(item => item.floorMm), tops) });
  for (const finger of FINGERS) {
    const line = [...fingerCable(layout, finger, posed).points.slice(0, -1), ...pulleyRun(layout, finger, housing.restSlideMm[finger])].map(point => world(point.clone()));
    shapes.push({ color: COLORS.cable, mesh: tube(line, 0.8, 5) });
  }
  shapes.push({ color: COLORS.webbing, mesh: tube(thumbStrap(layout, posed).map(point => world(point.clone())), 1.2, 5), webbing: true });
  // Its corners, and the housing's top between its few sections too, where the forearm bar beside it could slip between
  // two of them.
  const points = shapes.flatMap(({ mesh }) => Array.from({ length: mesh.positions.length / 3 }, (_, i) => [mesh.positions[3 * i]!, mesh.positions[3 * i + 1]!, mesh.positions[3 * i + 2]!] as Vec));
  for (let k = 1; k < tops.length; k++) for (let i = 0; i < tops[k]!.length; i++) for (let step = 1; step < 8; step++) points.push(between(tops[k - 1]![i]!, tops[k]![i]!, step / 8));
  return { shapes, top: onPiece(handPiece.lengthMm / 2, 90, shellOut), points };
}

/** The forearm's turns about its length in the everyday activities (body/activities.ts), from the design's own pose, as
 * turns of the design's pose: what rides the forearm cuff turns with it about the line from the elbow to the wrist, while
 * the bars and the elbow's sector stay with the elbow's hinge. Every 5°, both ends included. */
function forearmTurns(wearer: Wearer): Matrix4[] {
  const side = wearer.side, joints = armJoints(wearer.posed, side), designDeg = wearer.posed.joints.arms[side].forearmDeg;
  const degrees = activitiesFor(side).flatMap(activity => activity.frames.map(frame => frame.arm.forearmDeg - designDeg));
  const [low, high] = [Math.min(0, ...degrees), Math.max(0, ...degrees)], steps = Math.max(1, Math.ceil((high - low) / 5));
  // Checked against the everyday checks' own carriers (everyday.ts): the hand's frame turns from the forearm's this way.
  const axis = new Vector3(...minus(joints.wrist, joints.elbow)).normalize().multiplyScalar(outwardOf(side)), [x, y, z] = joints.elbow;
  return Array.from({ length: steps + 1 }, (_, i) => new Matrix4().makeTranslation(x, y, z)
    .multiply(new Matrix4().makeRotationAxis(axis, (low + (high - low) * i / steps) * Math.PI / 180)).multiply(new Matrix4().makeTranslation(-x, -y, -z)));
}

/** How far out from the layout's plane, toward the arm's outside, a piece beside the layout's line must stand to keep
 * `clearMm` from every point that turns with the forearm, wherever it turns: the least such distance, or -Infinity where
 * nothing comes near. `reach` says, for a point `alongMm` along and `upMm` above the piece's line in the layout's plane,
 * how far in from the piece's middle its side is there, or null where the piece is not. */
function clearOfTurning(points: readonly Vec[], turns: readonly Matrix4[], path: readonly Vec[], out: number, reach: (alongMm: number, upMm: number) => number | null): number {
  let least = -Infinity;
  const turned = new Vector3();
  for (const point of points) for (const turn of turns) {
    turned.set(point[0], point[1], point[2]).applyMatrix4(turn);
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!], dx = b[0] - a[0], dz = b[2] - a[2], length = Math.hypot(dx, dz) || 1;
      const alongMm = ((turned.x - a[0]) * dx + (turned.z - a[2]) * dz) / length, upMm = (-(turned.x - a[0]) * dz + (turned.z - a[2]) * dx) / length;
      const inside = reach(alongMm < 0 ? alongMm : alongMm > length ? alongMm - length : 0, upMm);
      if (inside !== null) least = Math.max(least, out * (turned.y - a[1]) + inside);
    }
  }
  return least;
}

/** Where a strap's buckle is pressed open: on the strap's outer face, on its front at `y` across the body, between the
 * strap's two places either side of it. Where no part of the front reaches `y`, the place on the front nearest it, or on
 * a strap with no front the place along it nearest, so a drawn strap always has its buckle. */
function buckled(part: WornPart, name: string, strap: StrapRows, thickMm: number, y: number): WornPart {
  const middle = strap.rows[1]!, ways = strap.outward[1]!;
  for (let k = 0; k + 1 < middle.length; k++) {
    const a = middle[k]!, b = middle[k + 1]!;
    if (ways[k]![0] > 0 && ways[k + 1]![0] > 0 && a[1] !== b[1] && (a[1] - y) * (b[1] - y) <= 0) {
      const t = (y - a[1]) / (b[1] - a[1]), way = unitOf(plus(times(ways[k]!, 1 - t), times(ways[k + 1]!, t)));
      return { ...part, fastens: [{ name, at: plus(plus(a, times(minus(b, a), t)), times(way, thickMm)), facing: way }] };
    }
  }
  const front = middle.map((_, k) => k).filter(k => ways[k]![0] > 0), places = front.length ? front : middle.map((_, k) => k);
  const i = places.reduce((best, k) => Math.abs(middle[k]![1] - y) < Math.abs(middle[best]![1] - y) ? k : best);
  return { ...part, fastens: [{ name, at: plus(middle[i]!, times(ways[i]!, thickMm)), facing: ways[i]! }] };
}

/** Where the back frame and the cables take hold of the back plate: `above` is a place in the plate's own plane carried on
 * past its top edge, `across` of the way from the spine (0) to its edge on the designed side (1), `upMm` above the top
 * edge and `behindMm` behind its face; `axes` are the ways across it, up it and out behind it, `toShouldersMm` how far up
 * the plate's plane the shoulder joints are above its top edge and `controllerTopMm` how far up it the controller's top
 * is, which is below the edge. */
interface PlateHold { above: (across: number, upMm: number, behindMm: number) => Vec; axes: readonly [Vec, Vec, Vec]; halfWidthMm: number; toShouldersMm: number; controllerTopMm: number; controllerAt: Vec; batteryAt: Vec }

/** The core's harness and back panel with what rides on it. They hang on the trunk alone, so they are there whatever the
 * layout holds. `carried` is what the plate carries and the stop button; `harness` the straps. */
function trunkParts(surface: BodySurface, side: BodySide): { carried: WornPart[]; harness: WornPart[]; plate: PlateHold | null } {
  const trunk = trunkOf(surface.posed), s = trunk.scale, out = outwardOf(side), Y: Vec = [0, out, 0], carried: WornPart[] = [], harness: WornPart[] = [];
  const rest = backRest(surface, trunk);
  const beltZ = trunk.middle[2] - HARNESS.beltDropMm * s, strapEndZ = beltZ + HARNESS.beltWidthMm * s / 2;
  const plateTopZ = trunk.middle[2] - HARNESS.plateTopDropMm * s;
  let plate: PlateHold | null = null;
  if (rest) {
    const padMm = HARNESS.padMm * s, plateMm = HARNESS.plateMm, size = (thick: number): Vec => [2 * rest.halfWidthMm, rest.heightMm, thick];
    const axes = [Y, rest.up, rest.back] as const, behind = (mm: number, upMm = 0, outMm = 0): Vec => plus(plus(plus(rest.centre, times(rest.back, mm)), times(rest.up, upMm)), times(Y, outMm));
    const face = padMm + plateMm, low = -rest.heightMm / 2;
    const batteryItem = itemById(BATTERY_ITEM), controllerItem = itemById(CONTROLLER_ITEM);
    const batterySize = batteryItem?.geometry.kind === 'box' ? batteryItem.geometry.size : [171.2, 21.4, 70] as const;
    const controllerSize = controllerItem?.geometry.kind === 'box' ? controllerItem.geometry.size : [68.6, 53.4, 15] as const;
    // The battery low, where its weight is nearest the belt that carries it, the controller above it.
    const batteryUp = low + ZONES.battery.fromBottomMm + batterySize[2] / 2, controllerUp = low + ZONES.battery.fromBottomMm + batterySize[2] + ZONES.controller.gapMm + controllerSize[1] / 2;
    const batteryAt = behind(face + batterySize[1] / 2, batteryUp), controllerAt = behind(face + controllerSize[2] / 2, controllerUp);
    carried.push({
      id: 'back-plate', name: 'Back plate', on: 'body', paddingMm: 0, at: rest.centre,
      shapes: [
        { color: COLORS.pad, mesh: block(behind(padMm / 2), axes, size(padMm)) },
        { color: COLORS.plate, mesh: block(behind(padMm + plateMm / 2), axes, size(plateMm)) },
      ],
      label: { at: behind(face, rest.heightMm / 2 - 30), facing: rest.back },
    }, {
      id: 'battery', name: 'Battery', on: 'body', paddingMm: 0, at: batteryAt,
      shapes: [{ color: COLORS.battery, mesh: block(batteryAt, axes, [batterySize[0], batterySize[2], batterySize[1]]) }],
      label: { at: plus(batteryAt, times(rest.back, batterySize[1] / 2)), facing: rest.back },
    }, {
      id: 'controller', name: 'Controller', on: 'body', paddingMm: 0, at: controllerAt,
      shapes: [{ color: COLORS.controller, mesh: block(controllerAt, axes, [controllerSize[0], controllerSize[1], controllerSize[2]]) }],
      label: { at: plus(controllerAt, times(rest.back, controllerSize[2] / 2)), facing: rest.back },
    });
    const topEdge = behind(face, rest.heightMm / 2);
    plate = {
      above: (across, upMm, behindMm) => behind(face + behindMm, rest.heightMm / 2 + upMm, rest.halfWidthMm * across),
      axes, halfWidthMm: rest.halfWidthMm, toShouldersMm: (trunk.middle[2] - topEdge[2]) / rest.up[2],
      controllerTopMm: controllerUp + controllerSize[1] / 2 - rest.heightMm / 2, controllerAt, batteryAt,
    };
  }
  const straps = (['left', 'right'] as const).map(which => ({ which, strap: shoulderStrap(surface, trunk, which, plateTopZ, strapEndZ) }));
  // The designed side's strap first: its label is the one kept when the two would overlap. Each is named on the
  // chest between the chest strap and the belt, clear of both their names.
  for (const { which, strap } of [...straps].sort((a, b) => Number(b.which === side) - Number(a.which === side))) {
    if (strap) harness.push(strapPart(`shoulder-strap-${which}`, 'Shoulder strap', strap, HARNESS.strapThickMm, 0.8));
  }
  const chest = chestStrap(surface, trunk), belt = waistBelt(surface, trunk);
  // The stop button stands at the belt's place nearest its distance from the middle, on the front, toward the free arm.
  // The belt's rows start and end at the middle of the back.
  const beltLine = belt?.rows[1] ?? [], beltCentreX = beltLine.reduce((sum, point) => sum + point[0], 0) / Math.max(1, beltLine.length);
  const stopY = trunk.middle[1] - out * WORN.stopFromMiddleMm * s;
  const stopAt = beltLine.reduce((best, point, i) => point[0] > beltCentreX && Math.abs(point[1] - stopY) < Math.abs(beltLine[best]![1] - stopY) ? i : best, Math.floor(beltLine.length / 2));
  // Each buckle's middle, this far from the body's middle toward the worn arm. The buckles and the stop button's head keep
  // their size as the person's height scales the harness, so on a shorter person the belt's buckle keeps clear of the
  // button by running onto the end of the worn arm's shoulder strap.
  const innerEdgeMm = (HARNESS.strapOffMm - HARNESS.strapWidthMm / 2) * s, chestMm = innerEdgeMm - WORN.chestBuckleLongMm / 2;
  const stopEdgeMm = belt ? (beltLine[stopAt]![1] - trunk.middle[1]) * out + reachOf(STOP_ITEM).body.widthMm / 2 : -Infinity;
  const beltMm = Math.max(innerEdgeMm - WORN.beltBuckleLongMm / 2, stopEdgeMm + WORN.buckleClearOfStopMm + WORN.beltBuckleLongMm / 2);
  // A side-release buckle opens to a squeeze of the two tabs on its housing, the half that takes the other half's tongue,
  // and the hand works it there, a quarter of the buckle's length from its end. Each housing is at the end the other hand
  // comes to more easily: the chest strap's beside the worn arm's shoulder strap, where a long arm's hand still bends back
  // to it, and the belt's toward the body's middle, which the hand reaches down to.
  const chestTabsMm = chestMm + WORN.chestBuckleLongMm / 4, beltTabsMm = beltMm - WORN.beltBuckleLongMm / 4;
  if (chest) harness.push(buckled(strapPart('chest-strap', 'Chest strap', chest, HARNESS.strapThickMm, 0.5), 'Chest strap buckle', chest, HARNESS.strapThickMm, trunk.middle[1] + out * chestTabsMm));
  if (belt) harness.push(buckled(strapPart('waist-belt', 'Waist belt', belt, HARNESS.beltThickMm, 0.5), 'Waist belt buckle', belt, HARNESS.beltThickMm, trunk.middle[1] + out * beltTabsMm));
  const freeStrap = straps.find(({ which }) => which !== side)?.strap;
  // The strap goes over the shoulder from the back to the belt, so two of its places are at that height: the one facing forward.
  const line = freeStrap?.rows[1] ?? [], wantZ = trunk.middle[2] - WORN.alertBelowShouldersMm * s;
  const front = line.flatMap((_, i) => freeStrap!.outward[1]![i]![0] > 0 ? [i] : []);
  if (freeStrap && front.length) {
    const at = front.reduce((best, i) => Math.abs(line[i]![2] - wantZ) < Math.abs(line[best]![2] - wantZ) ? i : best);
    const way = freeStrap.outward[1]![at]!, across = unitOf(crossOf(Z, way)), up = crossOf(way, across), [wideMm, tallMm, deepMm] = WORN.alertMm;
    // On the strap's face; where the chest curves round the flat case, out until no corner of its back is in the skin.
    // Moved out along the strap's way, not the skin's, a corner comes out a little less than it is moved, so by 1 mm more.
    const onStrap = plus(line[at]!, times(way, HARNESS.strapThickMm));
    const corners = [-1, 1].flatMap(a => [-1, 1].map(b => plus(plus(onStrap, times(across, a * wideMm / 2)), times(up, b * tallMm / 2))));
    const deepest = Math.min(...corners.map(corner => skinDistance(surface, corner)));
    const base = deepest < 0 ? plus(onStrap, times(way, 1 - deepest)) : onStrap;
    // The lens is the second shape: the in-use view lights it in the alert's colour.
    harness.push({
      id: 'alert-light', name: 'Light and buzzer', on: 'body', paddingMm: 0, at: base,
      shapes: [
        { color: COLORS.alertBox, mesh: block(plus(base, times(way, deepMm / 2)), [across, up, way], [wideMm, tallMm, deepMm]) },
        { color: COLORS.alertLens, mesh: block(plus(base, times(way, deepMm + 1)), [across, up, way], [wideMm * 0.6, tallMm * 0.6, 2]) },
      ],
      label: { at: plus(base, times(way, deepMm + 2)), facing: way },
    });
  }
  if (belt) {
    const middle = beltLine, at = stopAt;
    // The button's block stands on the belt, so the panel face its head is on is the block's depth out from it.
    const way = belt.outward[1]![at]!, reach = reachOf(STOP_ITEM), panel = plus(middle[at]!, times(way, HARNESS.beltThickMm - reach.z0));
    carried.push({
      id: 'stop-button', name: 'Stop button', on: 'body', paddingMm: 0, at: panel,
      shapes: itemShapes(STOP_ITEM, panel, way, unitOf(crossOf(Z, way)), [COLORS.stopBox, COLORS.stopHead]),
      label: { at: plus(panel, times(way, reach.z1)), facing: way },
    });
    if (plate) {
      // Along the belt round the free arm's side to the middle of the back, and up to the controller.
      const onBelt = middle.map((point, i) => plus(point, times(belt.outward[1]![i]!, HARNESS.beltThickMm + 2)));
      const halfway = onBelt[Math.floor(at / 2)]!, freeFirst = (halfway[1] - trunk.middle[1]) * out < 0;
      const run = freeFirst ? onBelt.slice(0, at + 1).reverse() : onBelt.slice(at);
      const line = [...run, plate.controllerAt];
      harness.push({
        id: 'stop-cable', name: 'Stop button cable', on: 'body', paddingMm: 0, path: line,
        shapes: [{ color: COLORS.signal, mesh: tube(filled(line, 12), 1.5, 6) }],
        label: { at: run[Math.floor(run.length / 2)]!, facing: belt.outward[1]![at]! },
      });
    }
  }
  return { carried, harness, plate };
}

/** The line that stands at least as far out as each of `needs` (each a distance along the arm and how far out the line must
 * be there, mm) and as near in as it can at `atMm` along: the edge of the needs' upper hull over `atMm`, as how far out it
 * is at each distance along. Level at the furthest need where they are all at one place along. */
function leaning(needs: readonly [number, number][], atMm: number): (alongMm: number) => number {
  // The furthest out in each millimetre along is all the hull needs.
  const most = new Map<number, number>();
  for (const [along, outMm] of needs) { const key = Math.round(along); most.set(key, Math.max(most.get(key) ?? -Infinity, outMm)); }
  const points = [...most.entries()].sort((a, b) => a[0] - b[0]), hull: [number, number][] = [];
  for (const point of points) {
    while (hull.length >= 2) {
      const [a, b] = [hull[hull.length - 2]!, hull[hull.length - 1]!];
      if ((b[0] - a[0]) * (point[1] - a[1]) - (b[1] - a[1]) * (point[0] - a[0]) >= 0) hull.pop(); else break;
    }
    hull.push(point);
  }
  const level = Math.max(...hull.map(point => point[1]));
  for (let i = 1; i < hull.length; i++) {
    const [a, b] = [hull[i - 1]!, hull[i]!];
    if (atMm >= a[0] && atMm <= b[0]) { const slope = (b[1] - a[1]) / (b[0] - a[0]); return alongMm => a[1] + slope * (alongMm - a[0]); }
  }
  return () => level;
}

/** Every part of the arm assist on the person, for the pose the layout draws. */
export function wornArm({ machine, ids, design, wearer, surface }: WornInput): WornArm {
  const layout: Layout = layoutOf(machine), side = wearer.side, out = outwardOf(side), Y: Vec = [0, out, 0];
  const { carried: onPlate, harness, plate } = trunkParts(surface, side);
  const own = (id: string | undefined): Vec | null => { const at = id ? pointOf(layout, id)?.atMm : undefined; return at ? [at[0], at[1], at[2]] : null; };
  const [shoulderAt, elbowAt, anchorAt, hookAt, elbowDrumAt, shoulderDrumAt, hingeAt, guideAt] = [ids.shoulder, ids.elbow, ids.anchor, ids.hook, ids.elbowDrum, ids.shoulderDrum, ids.hinge, ids.guide].map(own);
  if (!shoulderAt || !elbowAt || !anchorAt || !hookAt || !elbowDrumAt || !shoulderDrumAt || !hingeAt || !guideAt) return { parts: [...onPlate, ...harness], besideMm: besideMm(design) };
  // A machine drawn before the sheath and the sectors has none of them: its bar is one tube to the elbow.
  const stopAt = own(ids.sheathStop), endAt = own(ids.sectorEnd), elbowEndAt = own(ids.elbowEnd);
  const beside = (at: Vec, mm: number): Vec => [at[0], at[1] + out * mm, at[2]];
  const outerOf = (linkId: string, fallback: number) => { const link = standInOf(layout, linkId); return (link && isLink(link) ? link.shape.hollow?.outerMm : undefined) ?? fallback; };
  const upperMm = outerOf(ids.upperLink, TUBES.upper.outerMm), foreMm = outerOf(ids.foreLink, TUBES.fore.outerMm);

  // The cuffs first: each bar stands just outside its own cuff, the forearm's outside the ring bearing's races too.
  const upper = upperCuffMesh(surface, wearer, design.upperCuff.layout, design.upperCuff.settings);
  const armFrame = wearer.armFrame, cuffLayout = design.forearmCuff.layout;
  const fore = armFrame ? forearmCuffMesh(cuffLayout, design.forearmCuff.settings, armFrame, side, forearmFrame(wearer.posed, side).towardThumb) : null;
  // The forearm bar holds each race through a bracket from the race's outside to the bar, and the elbow guard's upper arm
  // plate stands between the two within its reach of the hinge, so a race whose bracket would be within that reach stands
  // just past it instead, toward the wrist: on a short forearm the race nearer the elbow. On one too short for both races
  // it throws the problem in words rather than draw the races on one another.
  const guard = guardOf(machine, ids);
  const racePlaces = (): number[] => {
    const placed = FOREARM_RING.at.map(share => cuffLayout.fromMm + (cuffLayout.toMm - cuffLayout.fromMm) * share);
    if (!guard || !fore) return placed;
    const toHook = unitOf([hookAt[0] - elbowAt[0], 0, hookAt[2] - elbowAt[2]]);
    const fromElbow = (mm: number) => { const hold = fore.race(mm).outer; return (hold[0] - elbowAt[0]) * toHook[0] + (hold[2] - elbowAt[2]) * toHook[2]; };
    const races = forearmRaces(cuffLayout, fromElbow, raceClearMm(guard));
    if ('problem' in races) throw Error(races.problem);
    return races.atMm;
  };
  const races = fore ? racePlaces().map(atMm => fore.race(atMm)) : [];
  const outside = (meshes: readonly WornMesh[], from: Vec) => {
    let most = -Infinity;
    for (const mesh of meshes) for (let i = 1; i < mesh.positions.length; i += 3) most = Math.max(most, out * (mesh.positions[i]! - from[1]));
    return most;
  };
  // The hand assist rides the forearm cuff and turns with it about the forearm's length; the forearm bar stays with the
  // elbow's hinge, so it stands clear of everywhere the assist turns through in the activities.
  const handAssist = design.hand && armFrame ? handAssistShapes(design.hand, armFrame) : null;
  const turns = handAssist ? forearmTurns(wearer) : [];
  const clearOfAssist = (path: readonly Vec[], reach: (alongMm: number, upMm: number) => number | null) => handAssist ? clearOfTurning(handAssist.points, turns, path, out, reach) : -Infinity;
  const tubeReach = (radiusMm: number) => (alongMm: number, upMm: number) => {
    const near = Math.hypot(alongMm, upMm), most = radiusMm + WORN.clearMm;
    return near < most ? Math.sqrt(most * most - near * near) : null;
  };

  // The upper bar leans in along the arm as the cuff does, from its top over the shoulder to the sheath's stop, resting on
  // the cuff where the cuff stands furthest out against it, so it stands as near the cuff's middle as it can there, where
  // a coat sleeve goes over the two. From the stop to the eyes round the elbow's pin its fork runs straight along the arm in
  // the elbow cable's plane, either side of the elbow's sector: both stand clear of the skin there as the elbow bends.
  const armward = unitOf(minus(elbowAt, shoulderAt)), alongOf = (point: Vec) => dotOf(minus(point, shoulderAt), armward);
  const across = unitOf(crossOf(armward, Y)), acrossOf = (point: Vec) => dotOf(minus(point, shoulderAt), across);
  const outOf = (point: Vec) => out * (point[1] - shoulderAt[1]);
  const stopAlong = stopAt ? alongOf(stopAt) : alongOf(elbowAt), elbowAlong = alongOf(elbowAt);
  const forkMm = WORN.sheaveMm / 2 + 4, sectorMm = ELBOW_END.mm + 5;
  // A round of the fork's cheeks is drawn as flats between corners `EYE_STEP_DEG` apart at most, the corners this much
  // further out than the round so no flat comes inside it: the pin's hole nowhere cuts into the pin, and the wall round it
  // is nowhere thinner than WORN.forkWallMm.
  const EYE_STEP_DEG = 10, cornerOut = 1 / Math.cos(EYE_STEP_DEG / 2 * Math.PI / 180);
  const pinMm = HINGE_PIN_MM / 2, holeMm = pinMm * cornerOut, eyeMm = (pinMm + WORN.forkWallMm) * cornerOut;
  // The fork's rule reads the skin as far as its cheeks' eyes reach past the pin; a machine with no stop has no fork.
  const forkEndAlong = elbowAlong + (stopAt ? eyeMm : 0);
  const needs: [number, number][] = [];
  if (upper) for (let i = 0; i < upper.mesh.positions.length; i += 3) {
    const point: Vec = [upper.mesh.positions[i]!, upper.mesh.positions[i + 1]!, upper.mesh.positions[i + 2]!];
    needs.push([alongOf(point), outOf(point) + upperMm / 2 + WORN.clearMm]);
  }
  let forkNeed = -Infinity;
  for (let i = 0; i < surface.positions.length; i += 3) {
    const point: Vec = [surface.positions[i]!, surface.positions[i + 1]!, surface.positions[i + 2]!], along = alongOf(point), up = acrossOf(point);
    if (along >= 0 && along <= stopAlong && Math.abs(up) <= upperMm / 2) needs.push([along, outOf(point) + upperMm / 2 + WORN.clearMm]);
    if (along >= stopAlong && along <= forkEndAlong && Math.abs(up) <= upperMm / 2) forkNeed = Math.max(forkNeed, outOf(point) + forkMm + WORN.clearMm);
    if (Math.hypot(point[0] - elbowAt[0], point[2] - elbowAt[2]) <= sectorMm) forkNeed = Math.max(forkNeed, outOf(point) + WORN.sheaveMm / 2 + WORN.clearMm);
  }
  if (forkNeed > -Infinity) needs.push([stopAlong, forkNeed]);
  const cuffMiddle = elbowAlong - (design.upperCuff.layout.fromMm + design.upperCuff.layout.toMm) / 2;
  const bar = upper ? leaning(needs, cuffMiddle) : () => besideMm(design);
  const topBeside = bar(0), stopBeside = bar(stopAlong);
  // The upper arm's bar: from its top, where the elbow cable's sheath goes in, past the ring bearing's carriage to the
  // sheath's stop, the sheath inside it; from the stop, two cheeks either side of the elbow's sector to the hinge.
  const top = beside(shoulderAt, topBeside), elbowUpper = beside(elbowAt, stopBeside), stop = stopAt ? beside(stopAt, stopBeside) : null;
  const barEnd = stop ?? elbowUpper, along = unitOf(minus(barEnd, top)), barUp = unitOf(crossOf(along, Y));
  const stopMesh = stop ? wheel(stop, along, upperMm / 2 + 2, 10) : null;
  // The elbow guard's plates (machine.ts, ELBOW_GUARD) stand between the upper arm's parts at the hinge and the forearm bar:
  // the upper arm's out from all the upper arm carries within their reach of the pin, and from all that turns with the
  // forearm there wherever the hand turns it, which passes under the plate as the elbow bends, and at least the least
  // stand off the fork's outer cheek, so its screw ends in the pillar (GUARD_FIXING); the forearm's beyond it, the forearm
  // bar's hinge boss on that.
  const guardIn = (() => {
    if (!guard) return null;
    const near = (point: Vec) => Math.hypot(point[0] - elbowAt[0], point[2] - elbowAt[2]) <= guard.reachMm;
    const outOfNear = (meshes: readonly WornMesh[], moves: readonly Matrix4[] = [new Matrix4()]) => {
      let most = -Infinity;
      const point = new Vector3();
      for (const mesh of meshes) for (const move of moves) for (let i = 0; i < mesh.positions.length; i += 3) {
        point.set(mesh.positions[i]!, mesh.positions[i + 1]!, mesh.positions[i + 2]!).applyMatrix4(move);
        if (near([point.x, point.y, point.z])) most = Math.max(most, out * (point.y - elbowAt[1]));
      }
      return most;
    };
    const reachAlong = Math.max(0, elbowAlong - guard.reachMm);
    const upperOut = Math.max(
      stopBeside + forkMm,
      stopMesh ? outOfNear([stopMesh]) : -Infinity,
      reachAlong < stopAlong ? Math.max(bar(reachAlong), bar(stopAlong)) + upperMm / 2 : -Infinity,
      upper ? outOfNear([upper.mesh]) : -Infinity);
    const foreMeshes = fore ? [fore.mesh, ...(fore.straps ? [fore.straps] : [])] : [];
    const handTurns = fore || handAssist ? forearmTurns(wearer) : [];
    const foreOut = Math.max(outOfNear(foreMeshes, handTurns), outOfNear(races.map(race => race.mesh)), outOfNear(handAssist ? [{ positions: handAssist.points.flat(), indices: [] }] : [], handTurns));
    return Math.max(upperOut, foreOut + WORN.clearMm, stopBeside + forkMm + GUARD_FIXING.leastStandMm);
  })();
  const foreBeside = Math.max(
    fore ? outside([fore.mesh, ...races.map(race => race.mesh)], elbowAt) + foreMm / 2 + WORN.clearMm : stopBeside,
    clearOfAssist([elbowAt, anchorAt, hookAt], tubeReach(foreMm / 2)),
    // The forearm bar's hinge boss, the forearm bar across, beside the fork's outer cheek, or on the forearm's guard plate.
    stopBeside + forkMm + WORN.clearMm + (foreMm + 2) / 2,
    guard && guardIn !== null ? guardIn + 2 * guard.plateMm + guard.gapMm + (foreMm + 2) / 2 : -Infinity);
  // The planes the rest stands in, out from the arm's middle line: the elbow cable's at its drum and the sheath's end as far
  // out as the upper bar's top, which the sheath goes into, and from the stop on the fork's; the shoulder's flexion link
  // and abduction bearing just beyond the bar's top, which passes under them as the arm turns about its length; the
  // shoulder cable's beyond them; the back frame's mast between the two cables'.
  const { shoulder: SHOULDER } = WORN;
  const flexionMm = topBeside + upperMm / 2 + 1 + SHOULDER.linkTubeMm / 2 + WORN.clearMm + SHOULDER.bearingWidthMm / 2 + SHOULDER.bearingOutMm;
  const planes = { elbow: topBeside, shoulder: flexionMm + SHOULDER.laneMm };
  const mastMm = (planes.elbow + planes.shoulder) / 2;
  const planeOf = { elbow: (point: Vec) => { const along = alongOf(point); return along <= 0 ? topBeside : along >= stopAlong ? stopBeside : bar(along); }, shoulder: () => planes.shoulder };

  const backward = unitOf([-1, 0.5 * out, 0]);
  const cables = ([['elbow', ids.elbowCable, elbowDrumAt, ids.elbowMotor, stopBeside], ['shoulder', ids.shoulderCable, shoulderDrumAt, ids.shoulderMotor, planes.shoulder]] as const).flatMap(([name, cableId, drumAt, motorId, pulleyMm]) => {
    const cable = layout.cables.find(item => item.id === cableId);
    return cable ? [{ name, cable, drum: beside(drumAt, planes[name]), drumAt, motorId, planeMm: planes[name], pulleyMm }] : [];
  });

  // The back frame: a mast between the two drums, an arm from it to each place it holds and two struts to the back plate,
  // which carries it. Each strut stands on a flat foot that carries the plate's sheet on up from its top edge, either side
  // of the spine, the designed side's first. A car's seat back (body/surroundings.ts) reaches up to the shoulder joints,
  // higher than a chair's backrest: up to there only the feet stand behind the back, no further back than the plate's
  // face, and the tubes begin above, each slotted over its foot.
  const mast = [beside(elbowDrumAt, mastMm), beside(shoulderDrumAt, mastMm)] as const;
  const flexionBearingAt = beside(shoulderAt, flexionMm), sheathEndAt = beside(hingeAt, planes.elbow), guide = beside(guideAt, planes.shoulder);
  const frame: WornMesh[] = [tube(filled([...mast], 20), WORN.frameTubeMm / 2)];
  for (const point of [sheathEndAt, guide, flexionBearingAt]) frame.push(tube(filled([nearestOn(mast[0], mast[1], point), point], 20), WORN.frameTubeMm / 2));
  const { foot: FOOT } = WORN;
  const tubeUpMm = plate ? plate.toShouldersMm + FOOT.tubeAboveShouldersMm : 0;
  const struts = plate ? [FOOT.share, -FOOT.share].map(across => { const from = plate.above(across, tubeUpMm, -FOOT.thickMm / 2); return [from, nearestOn(mast[0], mast[1], [mast[0][0], mast[0][1], from[2]])] as const; }) : [];
  for (const strut of struts) frame.push(tube(filled([...strut], 20), WORN.frameTubeMm / 2));
  if (plate) for (const across of [FOOT.share, -FOOT.share]) {
    const topMm = tubeUpMm + WORN.frameTubeMm / 2;
    frame.push(block(plate.above(across, (topMm - FOOT.lapMm) / 2, -FOOT.thickMm / 2), plate.axes, [FOOT.acrossMm, topMm + FOOT.lapMm, FOOT.thickMm]));
  }

  const motorParts: WornPart[] = [], drumParts: WornPart[] = [], cableParts: WornPart[] = [], powerRuns: Vec[][] = [];
  for (const { name, cable, drum, drumAt, motorId, planeMm } of cables) {
    const title = name === 'elbow' ? 'Elbow' : 'Shoulder', drumMm = cable.drive?.drumDiameterMm ?? DRUM_MM;
    drumParts.push({
      id: `${name}-drum`, name: `${title} drum`, on: 'body', paddingMm: 0, at: drum,
      shapes: [
        { color: COLORS.drum, mesh: wheel(drum, Y, drumMm / 2, WORN.sheaveMm + 4) },
        ...[-1, 1].map(end => ({ color: COLORS.drum, mesh: wheel(plus(drum, times(Y, end * (WORN.sheaveMm / 2 + 3))), Y, drumMm / 2 + 5, 2) })),
      ],
      label: { at: plus(drum, times(Y, WORN.sheaveMm)), facing: backward },
    });
    const instance = machine.instances.find(item => item.id === motorId);
    const part = instance && machine.parts.find(item => item.id === instance.reference.documentId);
    const itemId = part?.source.kind === 'library' ? part.source.itemId : null;
    if (itemId) {
      // The motor's face on the far side of the mast from its drum, its shaft across the mast to the drum.
      const toward = Math.sign(planeMm - mastMm) || 1, shaft = times(Y, toward), onMast = beside(drumAt, mastMm);
      const face = plus(onMast, times(shaft, -(WORN.frameTubeMm / 2 + 2))), { body } = reachOf(itemId), middle = plus(face, times(shaft, (body.z0 + body.z1) / 2));
      motorParts.push({
        id: `${name}-motor`, name: `${title} motor`, on: 'body', paddingMm: 0, at: drum,
        shapes: [...itemShapes(itemId, face, shaft, X, [COLORS.motor]), { color: COLORS.hinge, mesh: wheel(between(face, drum, 0.5), Y, 4, Math.abs(planeMm - mastMm) + WORN.frameTubeMm / 2 + 2) }],
        label: { at: plus(face, times(shaft, body.z0)), facing: backward },
      });
      powerRuns.push([onMast, middle]);
    }
    const route = routeCable(layout, cable), line = cablePath(route).map(({ x, y, z }) => beside([x, y, z], planeOf[name]([x, y, z])));
    cableParts.push({
      id: `${name}-cable`, name: cable.name || `${title} cable`, on: 'body', paddingMm: 0, path: line,
      shapes: [{ color: COLORS.cable, mesh: tube(filled(line, 12), 2, 6) }],
      label: { at: line[Math.floor(line.length / 2)] ?? drum, facing: Y },
    });
  }

  const pulley = (id: string, name: string, pointId: string, at: Vec, facing: Vec, extra: WornPart['shapes'] = [], drawn = (centre: Vec, radiusMm: number) => wheel(centre, Y, radiusMm, WORN.sheaveMm)): WornPart | null => {
    const sheaves = cables.flatMap(({ cable, pulleyMm }) => {
      const fitting = cable.fittings?.find(item => item.pointId === pointId);
      return fitting?.diameterMm ? [{ color: COLORS.pulley, mesh: drawn(beside(at, pulleyMm), fitting.diameterMm / 2) }] : [];
    });
    if (!sheaves.length) return null;
    const middle = beside(at, cables.find(({ cable }) => cable.fittings?.some(item => item.pointId === pointId && item.diameterMm))!.pulleyMm);
    return { id, name, on: 'body', paddingMm: 0, at: middle, shapes: [...sheaves, ...extra], label: { at: plus(middle, times(Y, WORN.sheaveMm)), facing } };
  };
  // The shoulder's sector is drawn only where its cable lies on it: where the layout's own route lays the cable on its rim
  // with the arm raised or lowered to each activity's flexion, read on the sector, which turns with the arm, and under the
  // whole tie. Toward the elbow past the tie, where a coat sleeve goes round the upper arm, the cable never lies. Its hub
  // is the flexion link's pin. Angles on it are read the way raising the arm turns it, so a layout dragged by hand, with
  // its arm pointing up or down, reads them the same way.
  const upward = unitOf(crossOf(RAISING, armward));
  const degOf = (point: Vec) => Math.atan2(dotOf(minus(point, shoulderAt), upward), alongOf(point)) * 180 / Math.PI;
  const shoulderSector = (centre: Vec, radiusMm: number): WornMesh => {
    const cable = layout.cables.find(item => item.id === ids.shoulderCable);
    if (!endAt || !ids.sectorEnd || !cable) return wheel(centre, Y, radiusMm, WORN.sheaveMm);
    const tieDeg = degOf(endAt), tieHalfDeg = TIE_MM / 2 / radiusMm * 180 / Math.PI, design = wearer.posed.joints.arms[side].flexionDeg;
    // The end of the cable's arc next to the tie is read nearest the tie, and the other end on from it the way the cable
    // goes round, so an arc past half the rim, as reaching behind the back, is not folded back to the tie's other side.
    const tieLast = cable.via.indexOf(ids.sectorEnd) > cable.via.indexOf(ids.shoulder);
    const origin = new Vector3(...shoulderAt), axis = new Vector3(...RAISING), carried = new Set([ids.sectorEnd]);
    let [low, high] = [-tieHalfDeg, tieHalfDeg];
    for (const deg of new Set([design, ...activitiesFor(side).flatMap(activity => activity.frames.map(frame => frame.arm.flexionDeg))])) {
      const turnDeg = deg - design, rotation = new Quaternion().setFromAxisAngle(axis, turnDeg * Math.PI / 180);
      const bend = routeCable(layout, cable, { origin, rotation, carried }).bends.find(item => item.pointId === ids.shoulder);
      if (!bend?.radiusMm) continue;
      const sweepDeg = bend.side * Math.sign(dotOf(vec(bend.axis), RAISING)) * bend.wrapRad * 180 / Math.PI;
      const fromDeg = degOf(vec(bend.from)) - turnDeg - tieDeg, nearDeg = tieLast ? fromDeg + sweepDeg : fromDeg;
      const near = (nearDeg % 360 + 540) % 360 - 180, far = tieLast ? near - sweepDeg : near + sweepDeg;
      [low, high] = [Math.min(low, near, far), Math.max(high, near, far)];
    }
    return sector(centre, armward, upward, radiusMm, PIN_MM, WORN.sheaveMm, tieDeg + low, tieDeg + high);
  };
  const pin = (at: Vec, fromMm: number, toMm: number, radiusMm: number) => ({ color: COLORS.hinge, mesh: wheel(beside(at, (fromMm + toMm) / 2), Y, radiusMm, Math.abs(toMm - fromMm)) });
  const tie = (at: Vec | null, planeMm: number): WornPart['shapes'] => at ? [{ color: COLORS.hinge, mesh: block(beside(at, planeMm), [X, Z, Y], [TIE_MM, TIE_MM, WORN.sheaveMm + 2], TIE_MM) }] : [];
  const pulleys = [
    // Each sector's cable is tied on it just past the rim: the shoulder's turns with the flexion link, the elbow's with the
    // forearm.
    pulley('shoulder-pulley', 'Shoulder sector', ids.shoulder, shoulderAt, Y, tie(endAt, planes.shoulder), shoulderSector),
    pulley('elbow-pulley', 'Elbow sector', ids.elbow, elbowAt, Y, tie(elbowEndAt, stopBeside)),
    pulley('guide-pulley', 'Guide pulley', ids.guide, guideAt, backward, [pin(guideAt, mastMm, planes.shoulder + WORN.sheaveMm / 2, 6)]),
  ].flatMap(item => item ? [item] : []);

  // The shoulder release: pulled, its cables draw the flexion link's axle out of the flexion bearing, free each cable from
  // its drum and the sheath from its end, part the arm's sensor leads at their plug and let go of the worn side's shoulder
  // strap at the plate, so the arm parts from the back frame with everything strapped on it (stopping.ts, takingOff). Its
  // handle lies flat along the frame's arm to the bearing, which is on the shoulders' line, so how far along it is how far
  // from that line: the handle starts past where the sector and its cable's tie turn as the arm is raised, in the plane
  // the handle stands in. Where the arm is too short for that, the handle ends at the mast, and it never goes in front of
  // the bearing.
  const { release: RELEASE } = WORN, sectorPart = pulleys.find(part => part.id === 'shoulder-pulley');
  const releaseRun = minus(nearestOn(mast[0], mast[1], flexionBearingAt), flexionBearingAt), flatMm = Math.hypot(releaseRun[0], releaseRun[2]);
  const sweptMm = sectorPart ? Math.max(...sectorPart.shapes.flatMap(shape => cornersOf(shape.mesh)).map(point => Math.hypot(point[0] - shoulderAt[0], point[2] - shoulderAt[2]))) : 0;
  const releaseAlong = flatMm > 1e-6 ? unitOf([releaseRun[0], 0, releaseRun[2]]) : times(X, -1);
  const releaseShare = flatMm > 1e-6 ? Math.max(0, Math.min(sweptMm + RELEASE.pastSectorMm + RELEASE.mm[0] / 2, flatMm - RELEASE.mm[0] / 2)) / flatMm : 0;
  const releaseAt = beside(plus(flexionBearingAt, times(releaseRun, releaseShare)), WORN.frameTubeMm / 2 + RELEASE.mm[2] / 2);
  const releasePart: WornPart = {
    id: 'shoulder-release', name: 'Shoulder release', on: 'body', paddingMm: 0, at: releaseAt,
    shapes: [{ color: COLORS.release, mesh: block(releaseAt, [releaseAlong, unitOf(crossOf(releaseAlong, Y)), Y], [...RELEASE.mm]) }],
    label: { at: plus(releaseAt, times(Y, RELEASE.mm[2] / 2)), facing: Y },
  };

  // The ring bearing's rail is on a post from the bar, far enough out to clear the skin and the cuff as the arm turns under
  // it: the arm is deeper from its bone toward the back than at its outside.
  const railAlong = Math.min(SHOULDER.railAlongMm, stopAlong / 2), railAt = plus(shoulderAt, times(armward, railAlong));
  let underMm = 0;
  const underRail = (point: Vec) => {
    const off = minus(point, railAt), along = dotOf(off, armward);
    if (Math.abs(along) <= SHOULDER.railTubeMm / 2 + SHOULDER.railClearMm) underMm = Math.max(underMm, lengthOf(minus(off, times(armward, along))));
  };
  for (const shift of [-1, 0, 1]) for (const point of cutPoints(surface, plus(railAt, times(armward, shift * SHOULDER.railTubeMm / 2)), armward, [`upperarm.${side === 'left' ? 'L' : 'R'}`])) underRail(point);
  if (upper) for (let i = 0; i < upper.mesh.positions.length; i += 3) underRail([upper.mesh.positions[i]!, upper.mesh.positions[i + 1]!, upper.mesh.positions[i + 2]!]);
  // And far enough out that the bar's own outside passes inside the rail's, clear of the hoop the rail is fixed along.
  const railMm = Math.max(bar(railAlong) + upperMm / 2 - SHOULDER.railTubeMm / 2 + WORN.clearMm, underMm + SHOULDER.railTubeMm / 2 + SHOULDER.railClearMm);
  const onBar = beside(railAt, bar(railAlong)), carriage = beside(railAt, railMm);
  // The carriage's flat block stops `clearMm` short of the hoop at its middle. The hoop curves round it, so its two ends
  // along the rail come nearer: 0.9 to 1.0 mm short on the six simulated arms.
  const { hoop: HOOP } = WORN, carriageOutMm = SHOULDER.railTubeMm / 2 - WORN.clearMm;
  const forkAlong = unitOf(minus(elbowUpper, barEnd)), forkUp = unitOf(crossOf(forkAlong, Y));
  // Each cheek is one piece: the fork's strap, no taller than the eye so that it meets the eye's round, ending in an eye
  // round the pin's hole. Seen from the pin, its outline is the further of the eye and the strap, and its corners are in
  // rows from the hole's edge out to it. `deg` turns from past the pin toward `forkUp`, so the rows start and end along
  // the strap's middle line, where the two walls `shell` closes them with lie inside the piece. Besides the corners every
  // `EYE_STEP_DEG`, one stands at each of the strap's end corners and where the strap meets the eye, so no flat cuts a
  // corner off or fills the notch between them.
  const cheekMesh = (stop: Vec, end: number): WornMesh => {
    const halfMm = Math.min(upperMm * 0.4, eyeMm), backMm = lengthOf(minus(elbowUpper, stop)) + 5;
    const strapEnd = Math.atan2(halfMm, backMm) * 180 / Math.PI, join = Math.asin(halfMm / eyeMm) * 180 / Math.PI;
    const degrees = [...new Set([...Array.from({ length: 360 / EYE_STEP_DEG + 1 }, (_, i) => -180 + EYE_STEP_DEG * i), ...[strapEnd, join].flatMap(deg => [deg - 180, 180 - deg])])].sort((a, b) => a - b);
    const rows = (mm: number) => Array.from({ length: 9 }, (_, k) => degrees.map(deg => {
      const turn = deg * Math.PI / 180, cos = Math.cos(turn), sin = Math.abs(Math.sin(turn));
      const most = cos < 0 ? Math.max(eyeMm, Math.min(backMm / -cos, sin > 1e-9 ? halfMm / sin : Infinity)) : eyeMm;
      const r = holeMm + (most - holeMm) * k / 8;
      return plus(plus(elbowUpper, times(Y, mm)), plus(times(forkAlong, r * cos), times(forkUp, r * Math.sin(turn))));
    }));
    const middleMm = end * (WORN.sheaveMm / 2 + 2.5);
    return shell(rows(middleMm - 1.5), rows(middleMm + 1.5));
  };
  const cheeks = stop ? [-1, 1].map(end => ({ color: COLORS.bar, mesh: cheekMesh(stop, end) })) : [];
  const bars: WornPart[] = [{
    id: 'upper-bar', name: 'Upper arm bar', on: 'body', paddingMm: 0, at: top, path: stop ? [top, stop, elbowUpper] : [top, elbowUpper],
    shapes: [
      // The bar's top first, where the sheath goes in: a cable's fitting reaches as far as a part's first shape.
      { color: COLORS.hinge, mesh: wheel(top, along, upperMm / 2 + 1, 8) },
      { color: COLORS.bar, mesh: tube(filled([top, barEnd], 20), upperMm / 2, 12) },
      { color: COLORS.hinge, mesh: block(beside(railAt, railMm + carriageOutMm - HOOP.carriageMm[1] / 2), [barUp, Y, along], HOOP.carriageMm) },
      { color: COLORS.hinge, mesh: tube([onBar, carriage], 4, 8) },
      ...cheeks,
    ],
    label: { at: plus(between(top, barEnd, 0.5), times(Y, upperMm / 2)), facing: Y },
  }, {
    id: 'forearm-bar', name: 'Forearm bar', on: 'body', paddingMm: 0, path: [elbowAt, anchorAt, hookAt].map(at => beside(at, foreBeside)),
    shapes: [{ color: COLORS.bar, mesh: tube(filled([elbowAt, anchorAt, hookAt].map(at => beside(at, foreBeside)), 20), foreMm / 2, 12) }],
    label: { at: plus(beside(between(anchorAt, hookAt, 0.5), foreBeside), times(Y, foreMm / 2)), facing: Y },
  }];

  // The shoulder: three bearings whose axes meet at the shoulder's middle, in the order the body's shoulder turns
  // (body/lifelike/joints.ts, shoulderTurn): the flexion bearing on the back frame, about the line across the shoulders;
  // the flexion link from it over the shoulder to the abduction bearing; the abduction link from that down the arm to the
  // ring bearing's rail round the upper arm's line, on which the carriage on the bar runs as the upper arm turns about its
  // length. Each is drawn as the arm hangs, then raised with the arm's flexion: the layout's arm is in its own plane, so it
  // has no abduction and no turn about its length.
  const flexionDeg = wearer.posed.joints.arms[side].flexionDeg, raised = shoulderTurn({ ...ZERO_ARM, flexionDeg }, side);
  const round = (radiusMm: number, deg: number, downMm = 0): Vec => {
    const turn = deg * Math.PI / 180;
    return plus(shoulderAt, turnVec(raised, plus(plus(times(Y, radiusMm * Math.cos(turn)), times(X, radiusMm * Math.sin(turn))), times(Z, -downMm))));
  };
  const arc = (radiusMm: number, fromDeg: number, toDeg: number, downMm = 0): Vec[] => {
    const steps = Math.ceil((toDeg - fromDeg) / 5);
    return Array.from({ length: steps + 1 }, (_, i) => round(radiusMm, fromDeg + (toDeg - fromDeg) * i / steps, downMm));
  };
  // The rail covers the upper arm's turn in the everyday activities (body/activities.ts), from the design's own, and past
  // each end half the carriage's length and `clearMm`; the abduction link's hoop lies along the rail's outer side, the
  // bar's outside passing inside it.
  const hoopMm = railMm + SHOULDER.railTubeMm / 2 + HOOP.thickMm / 2;
  const designTurn = wearer.posed.joints.arms[side].rotationDeg, turnsDeg = activitiesFor(side).flatMap(activity => activity.frames.map(frame => frame.arm.rotationDeg - designTurn));
  const spareDeg = (HOOP.carriageMm[0] / 2 + WORN.clearMm) / railMm * 180 / Math.PI;
  const [railFrom, railTo] = [Math.min(0, ...turnsDeg) - spareDeg, Math.max(0, ...turnsDeg) + spareDeg];
  const abductionAt = round(flexionMm, 90), abductionAxis = unitOf(minus(abductionAt, shoulderAt));
  const linkMm = SHOULDER.linkTubeMm / 2, bearing = (at: Vec, axis: Vec) => ({ color: COLORS.hinge, mesh: wheel(at, axis, SHOULDER.bearingMm / 2, SHOULDER.bearingWidthMm) });
  // The hoop reaches round as far as the strut up to the abduction bearing, wherever the rail ends. The strut's tube is
  // slotted over the strip, its inner side level with the strip's: any further in, the bar and its carriage would meet
  // it turning under it.
  const hoopFrom = Math.min(railFrom, 90), hoopTo = Math.max(railTo, 90), strutMm = railMm + SHOULDER.railTubeMm / 2 + linkMm;
  const rail = arc(railMm, railFrom, railTo, railAlong), hoop = arc(hoopMm, hoopFrom, hoopTo, railAlong);
  const hoopFace = (outMm: number) => [-0.5, 0.5].map(off => arc(hoopMm + outMm, hoopFrom, hoopTo, railAlong + off * HOOP.wideMm));
  const shoulderParts: WornPart[] = [{
    id: 'flexion-bearing', name: 'Shoulder flexion bearing', on: 'body', paddingMm: 0, at: flexionBearingAt,
    shapes: [bearing(flexionBearingAt, Y)],
    label: { at: plus(flexionBearingAt, times(Y, SHOULDER.bearingWidthMm / 2)), facing: Y },
  }, {
    id: 'flexion-link', name: 'Shoulder flexion link', on: 'body', paddingMm: 0, path: arc(flexionMm, 0, 90),
    shapes: [{ color: COLORS.frame, mesh: tube(arc(flexionMm, 0, 90), linkMm, 8) }, pin(shoulderAt, flexionMm, planes.shoulder, PIN_MM)],
    label: { at: round(flexionMm, 45), facing: unitOf(minus(round(flexionMm, 45), shoulderAt)) },
  }, {
    id: 'abduction-bearing', name: 'Shoulder abduction bearing', on: 'body', paddingMm: 0, at: abductionAt,
    shapes: [bearing(abductionAt, abductionAxis)],
    label: { at: plus(abductionAt, times(abductionAxis, SHOULDER.bearingWidthMm / 2)), facing: abductionAxis },
  }, {
    id: 'abduction-link', name: 'Shoulder abduction link', on: 'body', paddingMm: 0, path: hoop,
    shapes: [
      { color: COLORS.frame, mesh: shell(hoopFace(-HOOP.thickMm / 2), hoopFace(HOOP.thickMm / 2)) },
      { color: COLORS.frame, mesh: tube(filled([round(strutMm, 90, railAlong), round(flexionMm - SHOULDER.bearingWidthMm / 2, 90)], 12), linkMm, 8) },
    ],
    label: { at: hoop[hoop.length - 1]!, facing: unitOf(minus(hoop[hoop.length - 1]!, round(0, 0, railAlong))) },
  }, {
    // `at` is where the bar's carriage is on the rail as the layout draws the arm.
    id: 'shoulder-joint', name: 'Shoulder ring bearing', on: 'body', paddingMm: 0, at: carriage, path: rail,
    shapes: [{ color: COLORS.hinge, mesh: tube(rail, SHOULDER.railTubeMm / 2, 8) }],
    label: { at: rail[0]!, facing: Y },
  }];

  // The elbow cable's sheath: from its end on the back frame, across the shoulder, into the upper bar's top and inside it
  // to the stop, where the cable leaves it for the elbow's sector.
  const sheathParts: WornPart[] = stop && stopMesh ? [{
    id: 'sheath-end', name: 'Sheath end', on: 'body', paddingMm: 0, at: sheathEndAt,
    shapes: [{ color: COLORS.hinge, mesh: block(sheathEndAt, [X, Z, Y], [14, 14, 14], 14) }],
    label: { at: plus(sheathEndAt, times(Y, 7)), facing: backward },
  }, {
    id: 'elbow-sheath', name: 'Elbow cable sheath', on: 'body', paddingMm: 0, path: [sheathEndAt, top, stop],
    shapes: [{ color: COLORS.sheath, mesh: tube(filled([sheathEndAt, top, stop], 12), WORN.sheathMm / 2, 8) }],
    label: { at: between(sheathEndAt, top, 0.5), facing: backward },
  }, {
    id: 'sheath-stop', name: 'Sheath stop', on: 'body', paddingMm: 0, at: stop,
    shapes: [{ color: COLORS.hinge, mesh: stopMesh }],
    label: { at: plus(stop, times(Y, upperMm / 2 + 2)), facing: Y },
  }] : [];

  const foreElbow = beside(elbowAt, foreBeside);
  const hingePart: WornPart = {
    id: 'elbow-hinge', name: 'Elbow hinge', on: 'body', paddingMm: 0, at: elbowUpper,
    shapes: [
      { color: COLORS.hinge, mesh: wheel(foreElbow, Y, foreMm / 2 + 4, foreMm + 2) },
      pin(elbowAt, stopBeside - forkMm, foreBeside, pinMm),
    ],
    label: { at: plus(foreElbow, times(Y, -(foreMm / 2 + 2))), facing: Y },
  };

  // Each plate a quarter of a disc from its own bar toward the other, round the pin, and a strip past its bar.
  const guardParts: WornPart[] = [];
  if (guard && guardIn !== null) {
    const upperWay = unitOf(minus(shoulderAt, elbowAt)), foreWay = unitOf(minus(anchorAt, elbowAt));
    // Square to the upper bar in the layout's plane, on the side the forearm lies at every bend: the upper arm's plate
    // spreads from its bar that way.
    const bendWay: Vec = [upperWay[2], 0, -upperWay[0]];
    // Square to the forearm bar, toward the upper arm's side of it: bending turns the forearm toward the upper bar.
    const foreTurn = Math.atan2(dotOf(foreWay, bendWay), dotOf(foreWay, upperWay));
    const toUpper = plus(times(upperWay, Math.sin(foreTurn)), times(bendWay, -Math.cos(foreTurn)));
    const corner = Math.asin(Math.min(1, guard.stripMm / guard.reachMm)) * 180 / Math.PI;
    const degrees = [...new Set([...Array.from({ length: 37 }, (_, i) => -90 + 5 * i), -corner])].sort((a, b) => a - b);
    const plate = (way: Vec, toward: Vec, fromMm: number): { mesh: WornMesh; middle: Vec } => {
      const rows = (mm: number) => Array.from({ length: 9 }, (_, k) => degrees.map(deg => {
        const turn = deg * Math.PI / 180, most = deg >= 0 ? guard.reachMm : Math.min(guard.reachMm, guard.stripMm / Math.sin(-turn));
        const r = pinMm + (most - pinMm) * k / 8;
        return beside(plus(elbowAt, plus(times(way, r * Math.cos(turn)), times(toward, r * Math.sin(turn)))), mm);
      }));
      const middle = beside(plus(elbowAt, times(unitOf(plus(way, toward)), guard.reachMm * 0.6)), fromMm + guard.plateMm);
      return { mesh: shell(rows(fromMm), rows(fromMm + guard.plateMm)), middle };
    };
    const onUpper = plate(upperWay, bendWay, guardIn), onFore = plate(foreWay, toUpper, guardIn + guard.plateMm + guard.gapMm);
    guardParts.push({
      id: 'upper-guard', name: 'Upper arm guard plate', on: 'body', paddingMm: 0, at: onUpper.middle,
      shapes: [{ color: COLORS.guard, mesh: onUpper.mesh }], label: { at: onUpper.middle, facing: Y },
    }, {
      id: 'forearm-guard', name: 'Forearm guard plate', on: 'body', paddingMm: 0, at: onFore.middle,
      shapes: [{ color: COLORS.guard, mesh: onFore.mesh }], label: { at: onFore.middle, facing: Y },
    });

    // What holds each plate to its own bar (machine.ts, GUARD_FIXING). Out from the arm along the pin: the fork's outer
    // cheek with the pillar's stud in it, the sleeve and the pillar, the upper arm's plate, the gap, the forearm's plate, a
    // shim where the forearm bar's hinge boss stands further out, and the boss. Each plate's screw is the second place it
    // is held, so it turns with its bar and not on the pin; its countersunk head is flush with the plate's face toward the
    // other plate.
    const ring = (at: Vec, fromMm: number, toMm: number, acrossMm: number): WornMesh => wheel(beside(at, (fromMm + toMm) / 2), Y, acrossMm / 2, toMm - fromMm);
    const heads = { upper: screwDims(screwOfItemId(GUARD_FIXING.screws.upper)!), fore: screwDims(screwOfItemId(GUARD_FIXING.screws.fore)!) };
    const cheekOut = stopBeside + forkMm, upperFace = guardIn + guard.plateMm;
    const foreFace = upperFace + guard.gapMm, foreBack = foreFace + guard.plateMm, bossIn = foreBeside - (foreMm + 2) / 2;
    const upperScrew = plus(elbowAt, times(upperWay, GUARD_FIXING.upperAtMm)), foreScrew = plus(elbowAt, times(foreWay, GUARD_FIXING.foreAtMm));
    const shimmed = bossIn - foreBack > 1e-6;
    guardParts.push({
      id: 'upper-guard-fixing', name: 'Upper arm guard fixing', on: 'body', paddingMm: 0, at: upperScrew,
      shapes: [
        { color: COLORS.hinge, mesh: ring(elbowAt, cheekOut, guardIn, GUARD_FIXING.sleeveAcrossMm) },
        { color: COLORS.hinge, mesh: ring(upperScrew, cheekOut, guardIn, GUARD_FIXING.pillarAcrossMm) },
        { color: COLORS.hinge, mesh: ring(upperScrew, cheekOut - GUARD_FIXING.studMm, cheekOut, heads.upper.diameterMm) },
        { color: COLORS.screw, mesh: ring(upperScrew, upperFace - heads.upper.headHeightMm, upperFace, heads.upper.headMm) },
      ],
      label: { at: beside(upperScrew, upperFace), facing: Y },
    }, {
      id: 'forearm-guard-fixing', name: 'Forearm guard fixing', on: 'body', paddingMm: 0, at: foreScrew,
      shapes: [
        ...shimmed ? [{ color: COLORS.hinge, mesh: ring(elbowAt, foreBack, bossIn, GUARD_FIXING.shimAcrossMm) }] : [],
        { color: COLORS.screw, mesh: ring(foreScrew, foreFace, foreFace + heads.fore.headHeightMm, heads.fore.headMm) },
      ],
      label: { at: beside(foreScrew, foreBack), facing: Y },
    });
  }

  const cuffs: WornPart[] = [];
  const bracket = (from: Vec, a: Vec, b: Vec): WornMesh => tube([from, nearestOn(a, b, from)], BRACKET_MM, 8);
  const strapPart = (id: string, name: string, on: WornPart['on'], at: Vec, mesh: WornMesh | null, fastens: Closure[]): WornPart[] => mesh ? [{
    id, name, on, paddingMm: WEBBING_GIVE_MM, at, shapes: [{ color: COLORS.webbing, mesh }], label: { at }, ...(fastens.length ? { fastens } : {}),
  }] : [];
  if (upper) {
    const { fromMm, toMm, stations } = design.upperCuff.layout, holds = [0.25, 0.75].map(share => upper.side(fromMm + (toMm - fromMm) * share));
    const middle = plus(armJoints(wearer.posed, side).elbow, times(upper.axis, (fromMm + toMm) / 2));
    cuffs.push({
      id: 'upper-cuff', name: 'Upper arm cuff', on: 'body', paddingMm: 0, at: middle,
      shapes: [{ color: COLORS.printed, mesh: upper.mesh }, ...holds.map(hold => ({ color: COLORS.hinge, mesh: bracket(hold, top, barEnd) }))],
      label: { at: plus(middle, times(upper.up, stations[Math.floor(stations.length / 2)]!.oval.halfDepth)) },
    }, ...strapPart('upper-straps', 'Upper arm cuff straps', 'body', middle, upper.straps, upper.closures));
  }
  if (armFrame && fore) {
    const middleMm = (cuffLayout.fromMm + cuffLayout.toMm) / 2, over = cuffLayout.stations[Math.floor(cuffLayout.stations.length / 2)]!.oval.halfDepth;
    const foreMiddle = vec(new Vector3(middleMm, 0, AXIS_HEIGHT_MM).applyMatrix4(armFrame));
    cuffs.push({
      id: 'forearm-cuff', name: 'Forearm cuff', on: 'arm', paddingMm: 0, at: foreMiddle,
      shapes: [{ color: COLORS.printed, mesh: fore.mesh }],
      label: { at: vec(new Vector3(middleMm, 0, AXIS_HEIGHT_MM + over).applyMatrix4(armFrame)) },
    }, ...strapPart('forearm-straps', 'Forearm cuff straps', 'arm', foreMiddle, fore.straps, fore.closures));
    // The bar takes hold of the cuff through the ring bearing's races, which turn round it: the cuff goes with the forearm as
    // the hand turns, the bar stays with the elbow's hinge. Its path is the races' axis, the cuff's own middle line.
    const holds = races.map(race => race.outer);
    cuffs.push({
      id: 'forearm-ring', name: 'Forearm ring bearing', on: 'arm', paddingMm: 0, at: races[0]!.axis, path: races.map(race => race.axis),
      shapes: [...races.map(race => ({ color: COLORS.hinge, mesh: race.mesh })), ...holds.map(hold => ({ color: COLORS.hinge, mesh: bracket(hold, foreElbow, beside(hookAt, foreBeside)) }))],
      label: { at: holds[0]!, facing: Y },
    });
  }

  const handParts: WornPart[] = [];
  const palmDown = times(forearmFrame(wearer.posed, side).backOfHand, -1), hook = beside(hookAt, foreBeside);
  if (handAssist) {
    handParts.push({ id: 'hand-assist', name: 'Hand assist', on: 'arm', paddingMm: 0, shapes: handAssist.shapes, label: { at: handAssist.top } });
  } else {
    handParts.push({
      id: 'powered-grip', name: 'Powered grip (allowance)', on: 'body', paddingMm: 0, at: hook,
      shapes: [{ color: COLORS.hinge, mesh: block(plus(hook, times(Y, foreMm / 2 + 12)), [X, Z, Y], [40, 30, 24]) }],
      label: { at: plus(hook, times(Y, foreMm / 2 + 24)), facing: Y },
    });
  }
  // The palm hook hangs where the layout has it, under the middle of the hand, from the end of the forearm's bar.
  const dropMm = (design.hand?.layout.model.palm.depthMm ?? 30) / 2 + 12;
  const under = plus(hookAt, times(palmDown, dropMm)), hookLine = [hook, plus(hook, times(palmDown, dropMm)), under, plus(under, plus(times(Y, -14), times(palmDown, -8)))];
  handParts.push({
    id: 'palm-hook', name: 'Palm hook', on: 'arm', paddingMm: 0, at: hookAt, path: hookLine,
    shapes: [{ color: COLORS.hook, mesh: tube(filled(hookLine, 10), 4, 8) }],
    label: { at: under },
    leftAsIs: 'The palm hook is left where the layout has it: its place is being decided separately, so no check here judges it.',
  });

  const power: WornPart[] = [];
  if (plate && powerRuns.length) {
    // From the battery to the controller on the plate's face, through the plate just above the controller and up under
    // it in a groove of its pad to the top edge, on up between the two feet beside the designed side's, clear of the
    // shoulder strap, and into the other foot's strut from below where that passes over: inside it and the mast from
    // there, out at each motor. So below the shoulders, where a car's seat back is, nothing of it stands further back
    // than the battery and the controller it runs between. Only the stretches in the open are drawn; `path` follows it
    // under the plate and inside the frame to the first motor. Its name is on the stretch from the battery to the
    // controller, which has room for it when the person is seen from the side.
    const cableAt = FOOT.share - (FOOT.acrossMm / 2 + POWER_MM / 2 + WORN.clearMm) / plate.halfWidthMm;
    const grooveMm = -(HARNESS.plateMm + POWER_MM / 2 + 0.5), holeUpMm = plate.controllerTopMm + POWER_HOLE_MM;
    const over = struts[1]!, alongPlate = (point: Vec) => dotOf(minus(point, over[0]), plate.axes[0]);
    const into = between(over[0], over[1], alongPlate(plate.above(cableAt, 0, 0)) / alongPlate(over[1]));
    const intoUpMm = dotOf(minus(into, plate.above(cableAt, 0, 0)), plate.axes[1]);
    const onFace = [plate.batteryAt, plate.controllerAt, plate.above(cableAt, holeUpMm, POWER_MM / 2)];
    const underPlate = [plate.above(cableAt, holeUpMm, grooveMm), plate.above(cableAt, 0, grooveMm)];
    const besideFoot = [underPlate[1]!, plate.above(cableAt, intoUpMm - WORN.frameTubeMm / 2, grooveMm), into];
    const toMotors = powerRuns.map(([onMast, motor]) => [onMast!, motor!]);
    power.push({
      id: 'power-cable', name: 'Power cable', on: 'body', paddingMm: 0, path: [...onFace, ...underPlate, ...besideFoot.slice(1), over[1], ...toMotors[0]!],
      shapes: [onFace, besideFoot, ...toMotors].map(line => ({ color: COLORS.power, mesh: tube(filled(line, 12), POWER_MM / 2, 6) })),
      label: { at: between(plate.batteryAt, plate.controllerAt, 0.5), facing: backward },
    });
  }
  const framePart: WornPart = {
    id: 'back-frame', name: 'Back frame', on: 'body', paddingMm: 0, path: [...mast],
    shapes: frame.map(mesh => ({ color: COLORS.frame, mesh })),
    label: { at: between(mast[0], mast[1], 0.5), facing: backward },
  };
  // In the order their labels are kept where two would overlap: what holds the machine on the person and what stops
  // it first, then what drives it, what is on the arm, the cables and the frame between them, then the elbow guard's
  // plates and what holds them, which cover the hinge's parts from the side. The shoulder release on the frame comes
  // after all of them, so its label gives way to every label drawn before it: seen from the side it sits among the
  // drums', cuffs' and sector's names, and named before them it took the room of the sector's, the sheath stop's or the
  // elbow motor's name. Zoomed in on the shoulder, it has room.
  const [shoulderMotor, elbowMotor] = [motorParts.find(part => part.id === 'shoulder-motor'), motorParts.find(part => part.id === 'elbow-motor')];
  const webbing = ['chest-strap', 'waist-belt', `shoulder-strap-${side}`, `shoulder-strap-${side === 'left' ? 'right' : 'left'}`].flatMap(id => harness.filter(part => part.id === id));
  const ordered = [
    ...onPlate, ...webbing, ...[shoulderMotor, elbowMotor].flatMap(part => part ? [part] : []), ...drumParts, ...cuffs, hingePart, ...handParts,
    ...pulleys, ...shoulderParts, ...cableParts, ...sheathParts, ...harness.filter(part => !webbing.includes(part)), ...power, framePart, ...bars, ...guardParts, releasePart,
  ];
  return { parts: ordered, besideMm: bar(cuffMiddle) };
}
