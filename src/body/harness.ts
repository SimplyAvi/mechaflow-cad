/* A harness on the lifelike body's trunk, for anything carried on the back: a strap over each shoulder from the back
 * plate to the belt, a strap across the chest between them, a belt round the waist, and where a flat padded plate
 * rests on the back. Each strap lies along the taut line round a flat cut through the trunk (bodySurface.ts), as
 * webbing pulled snug does: on the skin where the body is round, and bridging its hollows.
 *
 * The body stands upright and faces +x in every pose (lifelike/joints.ts), so the trunk's own directions are the world's.
 * The sizes are for a person 1750 mm tall and grow with the height. */
import { cutPoints, hullAround, type BodySurface, type GroupFilter } from './bodySurface';
import { armJoints, crownOf, type BodySide, type PosedBody, type Vec } from './lifelike/joints';
import { crossOf, dotOf, evenly, filled, minus, plus, times, unitOf } from './wornShapes';

/** The groups of the skin a strap on the trunk goes round: not an arm lying across it, and not the head. */
export const TRUNK: GroupFilter = ['pelvis', 'spine', 'chest', 'neck', 'shoulder'];

/** The harness's sizes on a person 1750 mm tall, mm. Drops are below the shoulder joints. */
export const HARNESS = {
  /** Each shoulder strap's middle from the body's middle, between the neck and the shoulder joint. */
  strapOffMm: 90, strapWidthMm: 40, strapThickMm: 3,
  chestDropMm: 130, chestWidthMm: 25,
  /** The belt sits on the top of the hip bones, where a pack's hip belt does. */
  beltDropMm: 390, beltWidthMm: 50, beltThickMm: 4,
  /** The plate on the back: half its width, its top and bottom edges, its padding and the plate itself. */
  plateHalfWidthMm: 95, plateTopDropMm: 30, plateBottomDropMm: 350, padMm: 10, plateMm: 4,
} as const;
const DESIGNED_FOR_MM = 1750;

export interface Trunk {
  /** Midway between the shoulder joints. */
  middle: Vec;
  /** The person's height against the height the harness's sizes are for. */
  scale: number;
}
export function trunkOf(posed: PosedBody): Trunk {
  const left = armJoints(posed, 'left').shoulder, right = armJoints(posed, 'right').shoulder;
  return { middle: times(plus(left, right), 0.5), scale: crownOf(posed)[2] / DESIGNED_FOR_MM };
}

/** Rows of places on the skin side by side across a strap, and the way the strap faces at each. */
export interface StrapRows { rows: Vec[][]; outward: Vec[][] }

/** The taut line round a cut, closed, with places no further apart than 5 mm; or null where the cut misses the body. */
function tautLoop(surface: BodySurface, at: Vec, normal: Vec, across: Vec, up: Vec, groups: GroupFilter = TRUNK): Vec[] | null {
  const hull = hullAround(cutPoints(surface, at, normal, groups), across, up);
  return hull.length < 3 ? null : filled([...hull, hull[0]!], 5).slice(0, -1);
}

/** The way a line in a cut faces at each of its places: square to the line, in the cut, away from `centre`. */
function facing(line: readonly Vec[], normal: Vec, centre: Vec): Vec[] {
  return line.map((point, i) => {
    const along = minus(line[Math.min(i + 1, line.length - 1)]!, line[Math.max(i - 1, 0)]!);
    const square = unitOf(crossOf(along, normal));
    return dotOf(square, minus(point, centre)) < 0 ? times(square, -1) : square;
  });
}

const centreOf = (points: readonly Vec[]): Vec => times(points.reduce((sum, point) => plus(sum, point), [0, 0, 0] as Vec), 1 / points.length);

/** Where a line first comes down to a height walking from `start` by `step`, the place exactly at that height last. */
function downTo(loop: readonly Vec[], start: number, step: 1 | -1, z: number): Vec[] {
  const out: Vec[] = [loop[start]!];
  for (let k = 1; k < loop.length; k++) {
    const point = loop[((start + step * k) % loop.length + loop.length) % loop.length]!, before = out[out.length - 1]!;
    if (point[2] <= z) { out.push(plus(before, times(minus(point, before), (before[2] - z) / Math.max(1e-9, before[2] - point[2])))); break; }
    out.push(point);
  }
  return out;
}

const PLACES_ALONG = 64;
/** What a strap over the shoulder lies on: the trunk, and the upper arm, whose skin rounds into the shoulder under the
 * strap's outer edge. Only that much of an arm comes under a strap while the arm swings forward and back beside the
 * trunk, which is every pose an arm takes here; an arm laid across the chest would lift the strap over it. */
const OVER_THE_SHOULDER: GroupFilter = [...TRUNK, 'upperarm'];

/** A strap over one shoulder: from the back at `backZ`, up over the top of the shoulder and down the front to `frontZ`. */
export function shoulderStrap(surface: BodySurface, trunk: Trunk, side: BodySide, backZ: number, frontZ: number): StrapRows | null {
  const s = trunk.scale, out = side === 'left' ? 1 : -1, rows: Vec[][] = [], outward: Vec[][] = [];
  for (const off of [-0.5, 0, 0.5]) {
    const y = trunk.middle[1] + out * (HARNESS.strapOffMm + off * HARNESS.strapWidthMm) * s;
    const loop = tautLoop(surface, [0, y, 0], [0, 1, 0], [1, 0, 0], [0, 0, 1], OVER_THE_SHOULDER);
    if (!loop) return null;
    const top = loop.reduce((best, point, i) => point[2] > loop[best]![2] ? i : best, 0);
    // Which way round the loop the back is: the neighbour of the top that is further back.
    const toBack = loop[(top + 1) % loop.length]![0] < loop[(top - 1 + loop.length) % loop.length]![0] ? 1 : -1;
    const line = [...downTo(loop, top, toBack, backZ).reverse(), ...downTo(loop, top, -toBack as 1 | -1, frontZ).slice(1)];
    const even = evenly(line, PLACES_ALONG);
    rows.push(even);
    outward.push(facing(even, [0, 1, 0], centreOf(loop)));
  }
  return { rows, outward };
}

/** A strap or belt at one height: all the way round, or only across the front between two distances from the middle. */
function levelStrap(surface: BodySurface, trunk: Trunk, z: number, widthMm: number, front: number | null): StrapRows | null {
  const rows: Vec[][] = [], outward: Vec[][] = [];
  for (const off of [-0.5, 0, 0.5]) {
    const loop = tautLoop(surface, [0, 0, z + off * widthMm], [0, 0, 1], [1, 0, 0], [0, 1, 0]);
    if (!loop) return null;
    const centre = centreOf(loop);
    let line: Vec[];
    if (front === null) {
      // Started at the middle of the back in every row, so the rows lie side by side and the belt is not twisted.
      const start = loop.reduce((best, point, i) => point[0] < centre[0] && Math.abs(point[1] - trunk.middle[1]) < Math.abs(loop[best]![1] - trunk.middle[1]) ? i : best, loop.findIndex(point => point[0] < centre[0]));
      line = [...loop.slice(start), ...loop.slice(0, start), loop[start]!];
    } else {
      line = loop.filter(point => point[0] > centre[0] && Math.abs(point[1] - trunk.middle[1]) <= front).sort((a, b) => a[1] - b[1]);
      if (line.length < 2) return null;
    }
    const even = evenly(line, PLACES_ALONG);
    rows.push(even);
    outward.push(facing(even, [0, 0, 1], centre));
  }
  return { rows, outward };
}

export const chestStrap = (surface: BodySurface, trunk: Trunk): StrapRows | null =>
  levelStrap(surface, trunk, trunk.middle[2] - HARNESS.chestDropMm * trunk.scale, HARNESS.chestWidthMm * trunk.scale, HARNESS.strapOffMm * trunk.scale);
export const waistBelt = (surface: BodySurface, trunk: Trunk): StrapRows | null =>
  levelStrap(surface, trunk, trunk.middle[2] - HARNESS.beltDropMm * trunk.scale, HARNESS.beltWidthMm * trunk.scale, null);

/** Where a flat plate rests on the back: the middle of the face that touches, the way up along it, the way it faces
 * (backward, away from the body), and its half width and height. */
export interface BackRest { centre: Vec; up: Vec; back: Vec; halfWidthMm: number; heightMm: number }

/**
 * A flat padded plate laid on the back between the shoulder blades and the belt. It rests where the back stands out
 * furthest above and below its middle, the shoulder blades and the top of the pelvis, and bridges the hollow of the
 * lower back between them, as a flat board held against a back does.
 */
export function backRest(surface: BodySurface, trunk: Trunk): BackRest | null {
  const s = trunk.scale, halfWidthMm = HARNESS.plateHalfWidthMm * s;
  const topZ = trunk.middle[2] - HARNESS.plateTopDropMm * s, bottomZ = trunk.middle[2] - HARNESS.plateBottomDropMm * s;
  // The back's outline under the plate: at each height, how far back the skin stands anywhere across the plate's width.
  const outline: { x: number; z: number }[] = [];
  const levels = 14;
  for (let k = 0; k <= levels; k++) {
    const z = bottomZ + (topZ - bottomZ) * k / levels;
    const behind = cutPoints(surface, [0, 0, z], [0, 0, 1], TRUNK).filter(point => point[0] < trunk.middle[0] && Math.abs(point[1] - trunk.middle[1]) <= halfWidthMm);
    if (behind.length) outline.push({ x: Math.min(...behind.map(point => point[0])), z });
  }
  if (outline.length < 2) return null;
  // The board touches the outline at two places with the rest of it in front, one in each half of its height.
  const middleZ = (topZ + bottomZ) / 2;
  let best: { low: { x: number; z: number }; high: { x: number; z: number } } | null = null;
  for (const low of outline) for (const high of outline) {
    if (!(low.z <= middleZ && high.z > middleZ)) continue;
    const slope = (high.x - low.x) / (high.z - low.z);
    if (outline.every(item => item.x >= low.x + slope * (item.z - low.z) - 1e-6)) best = { low, high };
  }
  if (!best) return null;
  const slope = (best.high.x - best.low.x) / (best.high.z - best.low.z);
  const up = unitOf([slope, 0, 1]), back = unitOf([-1, 0, slope]);
  return { centre: [best.low.x + slope * (middleZ - best.low.z), trunk.middle[1], middleZ], up, back, halfWidthMm, heightMm: (topZ - bottomZ) / up[2] };
}
