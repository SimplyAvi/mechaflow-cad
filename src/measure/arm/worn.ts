/* The arm assist as the person wears it, in 3D: the harness and the back plate with the battery and the controller on
 * the trunk, the back frame with both drums and their motors, the bars beside the arm with the pulleys and the cables,
 * the two cuffs, the elbow hinge, and the hand end. docs/arm-assist-standard.md, "Worn on the body", says what is the
 * standard's and what this drawing adds.
 *
 * The standard's layout is flat: every point of it is in one plane, the shoulder at its origin. Worn, that plane
 * stands beside the arm, the same distance out all along, so every pulley, drum, anchor and joint keeps the layout's
 * own forward and upward place and each cable keeps its routed length. The lift, motor and mass figures are worked from
 * the layout and nothing here changes it: this file only reads it. */
import { Matrix4, Vector3 } from 'three';
import { cutPoints, insideBody, skinDistance, type BodySurface, type GroupFilter } from '../../body/bodySurface';
import { backRest, chestStrap, HARNESS, shoulderStrap, trunkOf, waistBelt, type StrapRows } from '../../body/harness';
import { armJoints, forearmFrame, outwardOf, type BodySide, type Vec } from '../../body/lifelike/joints';
import {
  band, between, block, crossOf, dotOf, filled, lengthOf, minus, plus, shell, times, tube, unitOf, wheel,
  type WornMesh, type WornPart,
} from '../../body/wornShapes';
import { cablePath, routeCable } from '../../layout/cables';
import { isLink, layoutOf, pointOf, standInOf } from '../../layout/geometry';
import { itemById } from '../../library/catalog';
import { outlineOf } from '../../library/outline';
import type { AssemblyDocument, Layout } from '../../precision/documents';
import { AXIS_HEIGHT_MM, ovalPoint, type Oval } from '../armShape';
import type { CuffLayout, CuffSettings } from '../cuff';
import { cablePath as fingerCable, PIECE, poseAt, pulleyRun, thumbStrap } from '../hand/device';
import { FINGERS, poseHand } from '../hand/handShape';
import { FOREARM_RING } from './cuffs';
import { DRUM_MM, TUBES, type MachineIds } from './machine';
import type { ArmDesign } from './standard';
import type { Wearer } from './wearer';

/** What is carried on the back besides the standard's own parts: a battery pack, a controller board and an emergency
 * stop the wearer can press. The standard names none of them, so they are this drawing's picks, each the parts
 * library's only part of its kind that can be worn. docs/arm-assist-standard.md, "Worn on the body", gives the reasons. */
export const BATTERY_ITEM = 'pack~cell-molicel-inr21700-p45b~8s1p';
export const CONTROLLER_ITEM = 'controller-arduino-uno-r3';
export const STOP_ITEM = 'estop-maple-pbs113';

/** The sizes this drawing chooses, mm: the standard states none of them. */
export const WORN = {
  /** Between the outside of the upper arm's cuff and the bar beside it. */
  clearMm: 14,
  /** Each cable's plane out from the bars' plane, the elbow's and the shoulder's: two cables that share a pulley's
   * place run side by side on it, not through each other. */
  laneMm: { elbow: 24, shoulder: 36 },
  sheaveMm: 10,
  frameTubeMm: 16,
  /** The stop button stands on the front of the belt this far from the body's middle, toward the free arm, where that
   * hand reaches it and the worn arm, reaching across or washing, does not. */
  stopFromMiddleMm: 45,
} as const;

const COLORS = {
  webbing: '#39424e', pad: '#59626d', plate: '#aab2bb', battery: '#2f7d55', controller: '#1f6f8b', stopBox: '#f2c200', stopHead: '#c62828',
  frame: '#8d96a0', bar: '#bcc3ca', pulley: '#d9902f', drum: '#a85a17', motor: '#2b3038', printed: '#e6ebf1', hinge: '#6b7480',
  cable: '#2563eb', power: '#c62828', signal: '#6b7280', hook: '#4b5563',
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
  /** How far beside the arm's middle line the bars' plane stands, mm. */
  besideMm: number;
}

/** How far beside the arm the bars stand: clear of the widest of the upper arm's cuff, by half the upper bar. The same
 * for every pose, so nothing shifts sideways as the arm moves. */
export function besideMm(design: Pick<ArmDesign, 'upperCuff'>): number {
  const { layout, settings } = design.upperCuff;
  const widest = Math.max(...layout.stations.map(station => station.oval.halfWidth + station.flareMm));
  return widest + settings.gapMm + settings.wallMm + WORN.clearMm + TUBES.upper.outerMm / 2;
}

const X: Vec = [1, 0, 0], Z: Vec = [0, 0, 1];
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
function reachOf(itemId: string): { body: { z0: number; z1: number }; z0: number; z1: number } {
  const item = itemById(itemId), slabs = item ? outlineOf(item).slabs : [];
  if (!slabs.length) return { body: { z0: -40, z1: 0 }, z0: -40, z1: 0 };
  const body = slabs.reduce((best, slab) => slab.widthMm > best.widthMm ? slab : best);
  return { body, z0: Math.min(...slabs.map(slab => slab.z0)), z1: Math.max(...slabs.map(slab => slab.z1)) };
}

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

/** The cross-section of a cuff's band at a station: places round it from one side of the opening, underneath, to the other. */
const AROUND = 24;
const bandAngles = (edge: number) => Array.from({ length: AROUND + 1 }, (_, i) => Math.PI - edge + (Math.PI + 2 * edge) * i / AROUND);

/** The forearm's cuff, as the standard lays it out round the measured arm: the shell's inner face the liner's
 * thickness off the skin's oval, its outer face a wall further. A palm-side cuff is turned over about the arm's middle
 * line, as its part is placed (cuffPlacement). */
function forearmCuffMesh(layout: CuffLayout, settings: CuffSettings, armFrame: Matrix4, side: BodySide): {
  mesh: WornMesh; straps: WornMesh | null; race: (atMm: number) => { mesh: WornMesh; outer: Vec; axis: Vec };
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
  // shell's slots at its two edges.
  const strapAngles = Array.from({ length: AROUND + 1 }, (_, i) => centre + span / 2 + (2 * Math.PI - span) * i / AROUND);
  const strapFace = (outMm: number) => layout.straps.flatMap(strap => {
    const here = layout.stations.reduce((best, item) => Math.abs(item.atMm - strap.atMm) < Math.abs(best.atMm - strap.atMm) ? item : best);
    return [-0.5, 0, 0.5].map(off => strapAngles.map(direction => place(strap.atMm + off * settings.strapWidthMm, here.oval, direction, here.flareMm + outMm)));
  });
  return {
    mesh: shell(face(settings.gapMm), face(settings.gapMm + settings.wallMm)),
    straps: layout.straps.length && settings.shellSpanDeg !== undefined ? shell(strapFace(0), strapFace(STRAP_MM)) : null,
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
function upperCuffMesh(surface: BodySurface, wearer: Wearer, layout: CuffLayout, settings: CuffSettings): { mesh: WornMesh; straps: WornMesh | null; side: (atMm: number) => Vec; axis: Vec; up: Vec } | null {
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
  // own fastening there.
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
    const runs = a >= b ? [[0, AROUND]] : [[0, a], [b, AROUND]];
    return runs.filter(([from, to]) => to! - from! >= 1).map(([from, to]) => {
      const rows = (outMm: number) => [-0.5, 0, 0.5].map(off => rowAt(off, outMm).slice(from, to! + 1));
      return { inner: rows(0), outer: rows(STRAP_MM) };
    });
  });
  const strapped = strapPieces().map(piece => shell(piece.inner, piece.outer));
  const strapMesh: WornMesh | null = strapped.length ? strapped.reduce((all, mesh) => ({ positions: [...all.positions, ...mesh.positions], indices: [...all.indices, ...mesh.indices.map(index => index + all.positions.length / 3)] })) : null;
  const turned = (direction: number) => Math.abs(Math.atan2(Math.sin(direction - outside), Math.cos(direction - outside)));
  return {
    mesh: shell(face(settings.gapMm), face(settings.gapMm + settings.wallMm)),
    straps: strapMesh,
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
function handAssistShapes(hand: NonNullable<ArmDesign['hand']>, armFrame: Matrix4): { shapes: WornPart['shapes']; top: Vec } {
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
  shapes.push({ color: COLORS.printed, mesh: shell(section(item => item.floorMm), section(item => item.topMm)) });
  for (const finger of FINGERS) {
    const line = [...fingerCable(layout, finger, posed).points.slice(0, -1), ...pulleyRun(layout, finger, housing.restSlideMm[finger])].map(point => world(point.clone()));
    shapes.push({ color: COLORS.cable, mesh: tube(line, 0.8, 5) });
  }
  shapes.push({ color: COLORS.webbing, mesh: tube(thumbStrap(layout, posed).map(point => world(point.clone())), 1.2, 5), webbing: true });
  return { shapes, top: onPiece(handPiece.lengthMm / 2, 90, shellOut) };
}

/** Where the back frame and the cables take hold of the back plate: `top` is a place along its top edge, `across` of the
 * way from the spine (0) to its edge on the designed side (1), `mm` behind its face. */
interface PlateHold { top: (across: number, mm: number) => Vec; controllerAt: Vec; batteryAt: Vec }

/** The harness and the back plate with what rides on it. They hang on the trunk alone, so they are there whatever the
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
    const batteryUp = low + 20 + batterySize[2] / 2, controllerUp = low + 20 + batterySize[2] + 20 + controllerSize[1] / 2;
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
    plate = { top: (across, mm) => behind(face + mm, rest.heightMm / 2 - WORN.frameTubeMm / 2, rest.halfWidthMm * across), controllerAt, batteryAt };
  }
  const straps = (['left', 'right'] as const).map(which => ({ which, strap: shoulderStrap(surface, trunk, which, plateTopZ, strapEndZ) }));
  // The designed side's strap first: its label is the one kept when the two would overlap. Each is named on the
  // chest between the chest strap and the belt, clear of both their names.
  for (const { which, strap } of [...straps].sort((a, b) => Number(b.which === side) - Number(a.which === side))) {
    if (strap) harness.push(strapPart(`shoulder-strap-${which}`, 'Shoulder strap', strap, HARNESS.strapThickMm, 0.8));
  }
  const chest = chestStrap(surface, trunk), belt = waistBelt(surface, trunk);
  if (chest) harness.push(strapPart('chest-strap', 'Chest strap', chest, HARNESS.strapThickMm, 0.5));
  if (belt) harness.push(strapPart('waist-belt', 'Waist belt', belt, HARNESS.beltThickMm, 0.5));
  if (belt) {
    // The belt's rows start and end at the middle of the back; the button goes on the front, toward the free arm.
    const middle = belt.rows[1]!, centreX = middle.reduce((sum, point) => sum + point[0], 0) / middle.length;
    const wantY = trunk.middle[1] - out * WORN.stopFromMiddleMm * s;
    const at = middle.reduce((best, point, i) => point[0] > centreX && Math.abs(point[1] - wantY) < Math.abs(middle[best]![1] - wantY) ? i : best, Math.floor(middle.length / 2));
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

/** Every part of the arm assist on the person, for the pose the layout draws. */
export function wornArm({ machine, ids, design, wearer, surface }: WornInput): WornArm {
  const layout: Layout = layoutOf(machine), side = wearer.side, out = outwardOf(side), Y: Vec = [0, out, 0];
  const beside = besideMm(design);
  const { carried: onPlate, harness, plate } = trunkParts(surface, side);
  const carried = (id: string): Vec | null => { const at = pointOf(layout, id)?.atMm; return at ? [at[0], at[1] + out * beside, at[2]] : null; };
  const lane = (at: Vec, mm: number): Vec => plus(at, times(Y, mm));
  const [shoulder, elbow, anchor, hook, elbowDrum, shoulderDrum, hinge, guide] = [ids.shoulder, ids.elbow, ids.anchor, ids.hook, ids.elbowDrum, ids.shoulderDrum, ids.hinge, ids.guide].map(carried);
  const hookAt = pointOf(layout, ids.hook)?.atMm;
  if (!shoulder || !elbow || !anchor || !hook || !elbowDrum || !shoulderDrum || !hinge || !guide || !hookAt) return { parts: [...onPlate, ...harness], besideMm: beside };

  const backward = unitOf([-1, 0.5 * out, 0]);
  const cables = ([['elbow', ids.elbowCable, elbowDrum, ids.elbowMotor], ['shoulder', ids.shoulderCable, shoulderDrum, ids.shoulderMotor]] as const).flatMap(([name, cableId, drum, motorId]) => {
    const cable = layout.cables.find(item => item.id === cableId);
    return cable ? [{ name, cable, drum, motorId, laneMm: WORN.laneMm[name] }] : [];
  });
  const outerOf = (linkId: string, fallback: number) => { const link = standInOf(layout, linkId); return (link && isLink(link) ? link.shape.hollow?.outerMm : undefined) ?? fallback; };

  // The back frame: a mast between the two drums, an arm from it to each pulley and to the shoulder's pivot, and two
  // struts to the back plate, which carries it. Both struts leave the plate along its top edge, from its corner and from
  // over the spine: lower down, a chair's backrest (body/surroundings.ts) would meet them.
  const mast = [elbowDrum, shoulderDrum] as const;
  const frame: WornMesh[] = [tube(filled([...mast], 20), WORN.frameTubeMm / 2)];
  for (const point of [hinge, guide, shoulder]) frame.push(tube(filled([nearestOn(mast[0], mast[1], point), point], 20), WORN.frameTubeMm / 2));
  const struts = plate ? [1, 0].map(across => { const from = plate.top(across, WORN.frameTubeMm / 2); return [from, nearestOn(mast[0], mast[1], [mast[0][0], mast[0][1], from[2]])] as const; }) : [];
  for (const strut of struts) frame.push(tube(filled([...strut], 20), WORN.frameTubeMm / 2));

  const motorParts: WornPart[] = [], drumParts: WornPart[] = [], cableParts: WornPart[] = [], powerRuns: Vec[][] = [];
  for (const { name, cable, drum, motorId, laneMm } of cables) {
    const title = name === 'elbow' ? 'Elbow' : 'Shoulder', drumMm = cable.drive?.drumDiameterMm ?? DRUM_MM, at = lane(drum, laneMm);
    drumParts.push({
      id: `${name}-drum`, name: `${title} drum`, on: 'body', paddingMm: 0, at: drum,
      shapes: [
        { color: COLORS.drum, mesh: wheel(at, Y, drumMm / 2, WORN.sheaveMm + 4) },
        ...[-1, 1].map(end => ({ color: COLORS.drum, mesh: wheel(lane(at, end * (WORN.sheaveMm / 2 + 3)), Y, drumMm / 2 + 5, 2) })),
      ],
      label: { at: lane(at, WORN.sheaveMm), facing: backward },
    });
    const instance = machine.instances.find(item => item.id === motorId);
    const part = instance && machine.parts.find(item => item.id === instance.reference.documentId);
    const itemId = part?.source.kind === 'library' ? part.source.itemId : null;
    if (itemId) {
      // The motor's face on the inside of the mast, its body toward the wearer's back and its shaft out to the drum.
      const face = lane(drum, -(WORN.frameTubeMm / 2 + 2)), { body } = reachOf(itemId), middle = lane(face, (body.z0 + body.z1) / 2);
      motorParts.push({
        id: `${name}-motor`, name: `${title} motor`, on: 'body', paddingMm: 0, at: drum,
        shapes: [...itemShapes(itemId, face, Y, X, [COLORS.motor]), { color: COLORS.hinge, mesh: wheel(lane(drum, laneMm / 2), Y, 4, laneMm + WORN.frameTubeMm) }],
        label: { at: lane(face, body.z0), facing: backward },
      });
      powerRuns.push([lane(drum, 0), middle]);
    }
    const route = routeCable(layout, cable), line = cablePath(route).map(point => lane([point.x, point.y + out * beside, point.z], laneMm));
    cableParts.push({
      id: `${name}-cable`, name: cable.name || `${title} cable`, on: 'body', paddingMm: 0, path: line,
      shapes: [{ color: COLORS.cable, mesh: tube(filled(line, 12), 2, 6) }],
      label: { at: line[Math.floor(line.length / 2)] ?? drum, facing: Y },
    });
  }

  const pulley = (id: string, name: string, pointId: string, at: Vec, facing: Vec, pin: boolean): WornPart | null => {
    const sheaves = cables.flatMap(({ cable, laneMm }) => {
      const fitting = cable.fittings?.find(item => item.pointId === pointId);
      return fitting?.diameterMm ? [{ color: COLORS.pulley, mesh: wheel(lane(at, laneMm), Y, fitting.diameterMm / 2, WORN.sheaveMm) }] : [];
    });
    if (!sheaves.length) return null;
    const farMm = Math.max(...Object.values(WORN.laneMm)) + WORN.sheaveMm;
    return {
      id, name, on: 'body', paddingMm: 0, at,
      shapes: [...sheaves, ...(pin ? [{ color: COLORS.hinge, mesh: wheel(lane(at, farMm / 2), Y, 6, farMm) }] : [])],
      label: { at: lane(at, farMm), facing },
    };
  };
  const pulleys = [
    pulley('shoulder-pulley', 'Shoulder pulley', ids.shoulder, shoulder, Y, true), pulley('elbow-pulley', 'Elbow pulley', ids.elbow, elbow, Y, false),
    pulley('hinge-pulley', 'Hinge pulley', ids.hinge, hinge, backward, true), pulley('guide-pulley', 'Guide pulley', ids.guide, guide, backward, true),
  ].flatMap(item => item ? [item] : []);

  const upperMm = outerOf(ids.upperLink, TUBES.upper.outerMm), foreMm = outerOf(ids.foreLink, TUBES.fore.outerMm);
  const bars: WornPart[] = [{
    id: 'upper-bar', name: 'Upper arm bar', on: 'body', paddingMm: 0, path: [shoulder, elbow],
    shapes: [{ color: COLORS.bar, mesh: tube(filled([shoulder, elbow], 20), upperMm / 2, 12) }],
    label: { at: lane(between(shoulder, elbow, 0.5), upperMm / 2), facing: Y },
  }, {
    id: 'forearm-bar', name: 'Forearm bar', on: 'body', paddingMm: 0, path: [elbow, anchor, hook],
    shapes: [{ color: COLORS.bar, mesh: tube(filled([elbow, anchor, hook], 20), foreMm / 2, 12) }],
    label: { at: lane(between(anchor, hook, 0.5), foreMm / 2), facing: Y },
  }];

  // The upper arm turns about its own length in a ring bearing at the shoulder: an arc outside the shoulder on the circle
  // about the arm's line through the bar's top, carried by the upper arm so it never crosses the arm it turns. The flexion
  // and abduction links between it and the frame are not drawn yet, so the bar's top is still read against the frame's pivot.
  const centre = minus(shoulder, times(Y, beside));
  const rail = Array.from({ length: 13 }, (_, i): Vec => {
    const turn = (-50 + 100 * i / 12) * Math.PI / 180;
    return plus(centre, [0, out * beside * Math.cos(turn), beside * Math.sin(turn)]);
  });
  const shoulderJoint: WornPart = {
    id: 'shoulder-joint', name: 'Shoulder joint, ring bearing', on: 'body', paddingMm: 0,
    shapes: [{ color: COLORS.hinge, mesh: tube(rail, TUBES.upper.outerMm / 4, 8) }, { color: COLORS.hinge, mesh: wheel(shoulder, Y, 14, WORN.sheaveMm + 6) }],
    label: { at: rail[rail.length - 1]!, facing: Y },
  };

  const hingePart: WornPart = {
    id: 'elbow-hinge', name: 'Elbow hinge', on: 'body', paddingMm: 0, at: elbow,
    shapes: [
      { color: COLORS.hinge, mesh: wheel(elbow, Y, Math.max(upperMm, foreMm) / 2 + 6, Math.max(upperMm, foreMm) + 4) },
      { color: COLORS.hinge, mesh: wheel(lane(elbow, (WORN.laneMm.shoulder + WORN.sheaveMm) / 2), Y, 6, WORN.laneMm.shoulder + WORN.sheaveMm) },
      // Where the shoulder's cable ends, on the upper bar's end at the elbow.
      { color: COLORS.hinge, mesh: block(lane(elbow, WORN.laneMm.shoulder), [X, Z, Y], [14, 14, WORN.sheaveMm], 14) },
    ],
    label: { at: lane(elbow, -(Math.max(upperMm, foreMm) / 2 + 2)), facing: Y },
  };
  const anchorPart: WornPart = {
    id: 'cable-anchor', name: 'Cable anchor', on: 'body', paddingMm: 0, at: anchor,
    shapes: [
      { color: COLORS.hinge, mesh: block(lane(anchor, WORN.laneMm.elbow), [X, Z, Y], [16, 16, WORN.sheaveMm], 16) },
      { color: COLORS.hinge, mesh: wheel(lane(anchor, WORN.laneMm.elbow / 2), Y, 4, WORN.laneMm.elbow) },
    ],
    label: { at: lane(anchor, WORN.laneMm.elbow + WORN.sheaveMm / 2), facing: Y },
  };

  const cuffs: WornPart[] = [];
  const bracket = (from: Vec, a: Vec, b: Vec): WornMesh => tube([from, nearestOn(a, b, from)], 5, 8);
  const upper = upperCuffMesh(surface, wearer, design.upperCuff.layout, design.upperCuff.settings);
  const strapPart = (id: string, name: string, on: WornPart['on'], at: Vec, mesh: WornMesh | null): WornPart[] => mesh ? [{
    id, name, on, paddingMm: WEBBING_GIVE_MM, at, shapes: [{ color: COLORS.webbing, mesh }], label: { at },
  }] : [];
  if (upper) {
    const { fromMm, toMm, stations } = design.upperCuff.layout, holds = [0.25, 0.75].map(share => upper.side(fromMm + (toMm - fromMm) * share));
    const middle = plus(armJoints(wearer.posed, side).elbow, times(upper.axis, (fromMm + toMm) / 2));
    cuffs.push({
      id: 'upper-cuff', name: 'Upper arm cuff', on: 'body', paddingMm: 0, at: middle,
      shapes: [{ color: COLORS.printed, mesh: upper.mesh }, ...holds.map(hold => ({ color: COLORS.hinge, mesh: bracket(hold, shoulder, elbow) }))],
      label: { at: plus(middle, times(upper.up, stations[Math.floor(stations.length / 2)]!.oval.halfDepth)) },
    }, ...strapPart('upper-straps', 'Upper arm cuff straps', 'body', middle, upper.straps));
  }
  const armFrame = wearer.armFrame;
  if (armFrame) {
    const { layout: cuffLayout, settings } = design.forearmCuff, fore = forearmCuffMesh(cuffLayout, settings, armFrame, side);
    const middleMm = (cuffLayout.fromMm + cuffLayout.toMm) / 2, over = cuffLayout.stations[Math.floor(cuffLayout.stations.length / 2)]!.oval.halfDepth;
    const foreMiddle = vec(new Vector3(middleMm, 0, AXIS_HEIGHT_MM).applyMatrix4(armFrame));
    cuffs.push({
      id: 'forearm-cuff', name: 'Forearm cuff', on: 'arm', paddingMm: 0, at: foreMiddle,
      shapes: [{ color: COLORS.printed, mesh: fore.mesh }],
      label: { at: vec(new Vector3(middleMm, 0, AXIS_HEIGHT_MM + over).applyMatrix4(armFrame)) },
    }, ...strapPart('forearm-straps', 'Forearm cuff straps', 'arm', foreMiddle, fore.straps));
    // The bar takes hold of the cuff through the ring bearing's races, which turn round it: the cuff goes with the forearm as
    // the hand turns, the bar stays with the elbow's hinge. Its path is the races' axis, the cuff's own middle line.
    const races = FOREARM_RING.at.map(share => fore.race(cuffLayout.fromMm + (cuffLayout.toMm - cuffLayout.fromMm) * share));
    const holds = races.map(race => race.outer);
    cuffs.push({
      id: 'forearm-ring', name: 'Forearm ring bearing', on: 'arm', paddingMm: 0, at: races[0]!.axis, path: races.map(race => race.axis),
      shapes: [...races.map(race => ({ color: COLORS.hinge, mesh: race.mesh })), ...holds.map(hold => ({ color: COLORS.hinge, mesh: bracket(hold, elbow, hook) }))],
      label: { at: holds[0]!, facing: Y },
    });
  }

  const handParts: WornPart[] = [];
  const palmDown = times(forearmFrame(wearer.posed, side).backOfHand, -1);
  if (design.hand && armFrame) {
    const { shapes, top } = handAssistShapes(design.hand, armFrame);
    handParts.push({ id: 'hand-assist', name: 'Hand assist', on: 'arm', paddingMm: 0, shapes, label: { at: top } });
  } else {
    handParts.push({
      id: 'powered-grip', name: 'Powered grip (allowance)', on: 'body', paddingMm: 0, at: hook,
      shapes: [{ color: COLORS.hinge, mesh: block(lane(hook, foreMm / 2 + 12), [X, Z, Y], [40, 30, 24]) }],
      label: { at: lane(hook, foreMm / 2 + 24), facing: Y },
    });
  }
  // The palm hook hangs where the layout has it, under the middle of the hand, from the end of the forearm's bar.
  const own: Vec = [hookAt[0], hookAt[1], hookAt[2]], dropMm = (design.hand?.layout.model.palm.depthMm ?? 30) / 2 + 12;
  const under = plus(own, times(palmDown, dropMm)), hookLine = [hook, plus(hook, times(palmDown, dropMm)), under, plus(under, plus(times(Y, -14), times(palmDown, -8)))];
  handParts.push({
    id: 'palm-hook', name: 'Palm hook', on: 'arm', paddingMm: 0, at: own, path: hookLine,
    shapes: [{ color: COLORS.hook, mesh: tube(filled(hookLine, 10), 4, 8) }],
    label: { at: under },
    leftAsIs: 'The palm hook is left where the layout has it: its place is being decided separately, so no check here judges it.',
  });

  const power: WornPart[] = [];
  if (plate && powerRuns.length) {
    // From the battery to the controller, up the plate's face to its top corner, out along the strut from there to the
    // mast, and along the mast to each motor.
    const strut = struts[0]!, behind = (point: Vec): Vec => plus(point, [-(WORN.frameTubeMm / 2 + 3), 0, 0]);
    const trunkRun = [plate.batteryAt, plate.controllerAt, plate.top(1, 3), behind(strut[0]), behind(strut[1])];
    const lines = [trunkRun, ...powerRuns.map(([onMast, motor]) => [behind(strut[1]), behind(onMast!), motor!])];
    power.push({
      id: 'power-cable', name: 'Power cable', on: 'body', paddingMm: 0, path: [...trunkRun, ...lines[1]!.slice(1)],
      shapes: lines.map(line => ({ color: COLORS.power, mesh: tube(filled(line, 12), 2.5, 6) })),
      label: { at: between(trunkRun[3]!, trunkRun[4]!, 0.5), facing: backward },
    });
  }
  const framePart: WornPart = {
    id: 'back-frame', name: 'Back frame', on: 'body', paddingMm: 0, path: [...mast],
    shapes: frame.map(mesh => ({ color: COLORS.frame, mesh })),
    label: { at: between(mast[0], mast[1], 0.5), facing: backward },
  };
  // In the order their labels are kept where two would overlap: what holds the machine on the person and what stops
  // it first, then what drives it, what is on the arm, and last the cables and the frame between them.
  const [shoulderMotor, elbowMotor] = [motorParts.find(part => part.id === 'shoulder-motor'), motorParts.find(part => part.id === 'elbow-motor')];
  const webbing = ['chest-strap', 'waist-belt', `shoulder-strap-${side}`, `shoulder-strap-${side === 'left' ? 'right' : 'left'}`].flatMap(id => harness.filter(part => part.id === id));
  const ordered = [
    ...onPlate, ...webbing, ...[shoulderMotor, elbowMotor].flatMap(part => part ? [part] : []), ...drumParts, ...cuffs, hingePart, ...handParts,
    ...pulleys, ...cableParts, ...harness.filter(part => !webbing.includes(part)), ...power, anchorPart, framePart, ...bars, shoulderJoint,
  ];
  return { parts: ordered, besideMm: beside };
}
