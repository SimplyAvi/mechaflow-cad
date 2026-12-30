/* What is round a person in an everyday activity (activities.ts): a chair's seat and backrest, its armrests, a table, a
 * doorway and a bed, each a few boxes square to the floor. Each is placed against the body in the activity's pose, as a
 * person sits back, rests their forearms, lies down or walks through: against the skin and against whatever lies flat on
 * it (webbing, a cuff, a pad), so that what stands out further than that is in the way. Sizes are mm, in the body's frame
 * (lifelike/joints.ts). */
import { BODY } from './lifelike/body';
import { armJoints, legJoints, type BodySide, type PosedBody, type Vec } from './lifelike/joints';
import type { Activity, SurroundingKind } from './activities';

/** A box square to the floor, from its lowest corner to its highest. */
export interface Slab { id: string; name: string; kind: SurroundingKind; low: Vec; high: Vec }

/** The doorway's opening: across y between its two jambs, and the plane of the wall it is in. */
export interface Doorway { middleY: number; clearMm: number; wallX: number; headMm: number }

export interface Surroundings { slabs: Slab[]; doorway: Doorway | null }

/** The narrowest an accessible door's clear opening may be: 32 in. The 2010 ADA Standards print it 815 mm; 32 in is
 * 812.8 mm, and the narrower is held. */
export const DOOR_CLEAR_MM = 32 * 25.4;
/** A door's head, 80 in up: drawn, not checked. */
const DOOR_HEAD_MM = 80 * 25.4;
/** A wall a door stands in: a 4.5 in stud wall with its boards, the common interior wall. */
const WALL_MM = 4.5 * 25.4;
/** A car's front head restraint at the limits FMVSS 202a sets: its top at least this far above the seat's H-point (taken
 * here as the hip joints), at least this wide, and its front at most this far behind the back of the head, mm. At those
 * limits it leaves a device worn on the back the most room. */
export const HEAD_RESTRAINT = { aboveHipMm: 800, widthMm: 170, behindHeadMm: 55 } as const;

/** The lowest and highest an accessible table's top may be: 28 and 34 in (2010 ADA Standards, 902.3). */
export const TABLE_MM = { low: 28 * 25.4, high: 34 * 25.4 } as const;

export const SURROUNDING_SOURCES = {
  ada: '2010 ADA Standards for Accessible Design, US Department of Justice: 404.2.3, a door’s clear width at least 32 in (815 mm as printed; 812.8 mm is held here), and 902.3, a table top 28 to 34 in high. https://www.ada.gov/law-and-regs/design-standards/2010-stds/',
} as const;

/** The body in the pose, as a cloud of points: the skin's points with the group that moves each most, and the points of
 * whatever lies flat on the skin. */
export interface BodyCloud {
  posed: PosedBody;
  side: BodySide;
  positions: Float32Array;
  /** The group of each of the skin's points, an index into BODY.groups. */
  groups: ArrayLike<number>;
  flat: readonly Vec[];
}

const groupIndex = (prefixes: readonly string[]) => new Set(BODY.groups.flatMap((group, i) => prefixes.some(name => group.name.startsWith(name)) ? [i] : []));
const TRUNK = groupIndex(['pelvis', 'spine', 'chest']);
const HEAD = groupIndex(['head']);
const THIGHS = groupIndex(['thigh']);
const SUFFIX = { left: 'L', right: 'R' } as const;

/** The least or most of one axis over the skin points of `groups` and the flat points, within a box of the other axes. */
function extreme(cloud: BodyCloud, axis: 0 | 1 | 2, most: boolean, groups: Set<number> | null, within: (p: Vec) => boolean): number {
  let best = most ? -Infinity : Infinity;
  const take = (p: Vec) => { if (!within(p)) return; best = most ? Math.max(best, p[axis]) : Math.min(best, p[axis]); };
  const { positions } = cloud;
  for (let i = 0; i < positions.length / 3; i++) {
    if (groups && !groups.has(cloud.groups[i]!)) continue;
    take([positions[i * 3]!, positions[i * 3 + 1]!, positions[i * 3 + 2]!]);
  }
  for (const p of cloud.flat) take(p);
  return best;
}

const midY = (posed: PosedBody) => (armJoints(posed, 'left').shoulder[1] + armJoints(posed, 'right').shoulder[1]) / 2;

/**
 * The surroundings of an activity, placed against the body in the pose given: its first (share 0) for a table, where the
 * forearm lies on it before the reach, and for a doorway the moment the body is in it.
 *  - chair: a seat under the thighs and a backrest against the back, from the seat to `BACK_SHARE` of standing height
 *    above it, as high as an office chair's, to the shoulder blades;
 *  - armrests: one under each forearm;
 *  - car-seat: a cushion under the thighs, a seat back against the back up to the shoulder joints, and a head restraint
 *    above it (HEAD_RESTRAINT);
 *  - table: its top under the worn forearm, its near edge at the elbow (the pose puts it within the heights an
 *    accessible table may be, TABLE_MM);
 *  - doorway: two jambs `DOOR_CLEAR_MM` apart either side of the body's middle, in a wall across the way it walks at
 *    its hips;
 *  - bed: a mattress under the body lying on its back.
 */
export function surroundingsOf(activity: Activity, cloud: BodyCloud): Surroundings {
  const { posed, side } = cloud, H = posed.body.heightMm, middle = midY(posed), slabs: Slab[] = [];
  const any = () => true;
  let doorway: Doorway | null = null;
  const hips = (['left', 'right'] as const).map(s => legJoints(posed, s));
  const knees = Math.max(...hips.map(leg => leg.knee[0]));
  for (const kind of activity.surroundings) {
    if (kind === 'chair') {
      const seatTop = extreme(cloud, 2, false, THIGHS, p => p[0] < knees && Math.abs(p[1] - middle) < 230);
      const back = extreme(cloud, 0, false, TRUNK, p => p[2] > seatTop && p[2] < seatTop + BACK_SHARE * H);
      slabs.push(
        { id: 'seat', name: 'Seat', kind, low: [back, middle - 230, seatTop - 40], high: [knees, middle + 230, seatTop] },
        { id: 'backrest', name: 'Backrest', kind, low: [back - 40, middle - 220, seatTop], high: [back, middle + 220, seatTop + BACK_SHARE * H] },
      );
    } else if (kind === 'car-seat') {
      const seatTop = extreme(cloud, 2, false, THIGHS, p => p[0] < knees && Math.abs(p[1] - middle) < 250);
      const shoulders = (armJoints(posed, 'left').shoulder[2] + armJoints(posed, 'right').shoulder[2]) / 2;
      const hip = (hips[0]!.hip[2] + hips[1]!.hip[2]) / 2;
      const back = extreme(cloud, 0, false, TRUNK, p => p[2] > seatTop && p[2] < shoulders);
      const head = extreme(cloud, 0, false, HEAD, any) - HEAD_RESTRAINT.behindHeadMm, half = HEAD_RESTRAINT.widthMm / 2;
      slabs.push(
        { id: 'cushion', name: 'Seat cushion', kind, low: [back, middle - 250, seatTop - 80], high: [knees, middle + 250, seatTop] },
        { id: 'seat-back', name: 'Seat back', kind, low: [back - 80, middle - 250, seatTop], high: [back, middle + 250, shoulders] },
        { id: 'head-restraint', name: 'Head restraint', kind, low: [head - 100, middle - half, shoulders], high: [head, middle + half, hip + HEAD_RESTRAINT.aboveHipMm] },
      );
    } else if (kind === 'armrests') {
      for (const s of ['left', 'right'] as const) {
        const arm = armJoints(posed, s), forearm = groupIndex([`forearm.${SUFFIX[s]}`, `hand.${SUFFIX[s]}`]);
        const from = Math.min(arm.elbow[0], arm.wrist[0]) - 40, to = Math.max(arm.elbow[0], arm.wrist[0]) + 20;
        const nearArm = (p: Vec) => p[0] > from && p[0] < to && Math.abs(p[1] - arm.wrist[1]) < 60;
        const top = extreme(cloud, 2, false, forearm, nearArm);
        slabs.push({ id: `armrest-${s}`, name: `${s === 'left' ? 'Left' : 'Right'} armrest`, kind, low: [from, arm.elbow[1] - 30, top - 40], high: [to, arm.elbow[1] + 30, top] });
      }
    } else if (kind === 'table') {
      const arm = armJoints(posed, side), forearm = groupIndex([`forearm.${SUFFIX[side]}`, `hand.${SUFFIX[side]}`]);
      const under = extreme(cloud, 2, false, forearm, p => p[0] > arm.elbow[0] && Math.abs(p[1] - arm.wrist[1]) < 150);
      const top = under, near = arm.elbow[0] - 30;
      slabs.push({ id: 'table', name: 'Table top', kind, low: [near, middle - 600, top - 30], high: [near + 800, middle + 600, top] });
    } else if (kind === 'doorway') {
      const wallX = (hips[0]!.hip[0] + hips[1]!.hip[0]) / 2, half = DOOR_CLEAR_MM / 2;
      doorway = { middleY: middle, clearMm: DOOR_CLEAR_MM, wallX, headMm: DOOR_HEAD_MM };
      for (const [id, name, y0, y1] of [['jamb-left', 'Left door jamb', middle + half, middle + half + 300], ['jamb-right', 'Right door jamb', middle - half - 300, middle - half]] as const) {
        slabs.push({ id, name, kind, low: [wallX - WALL_MM / 2, y0, 0], high: [wallX + WALL_MM / 2, y1, DOOR_HEAD_MM + 200] });
      }
      slabs.push({ id: 'door-head', name: 'Door head', kind, low: [wallX - WALL_MM / 2, middle - half, DOOR_HEAD_MM], high: [wallX + WALL_MM / 2, middle + half, DOOR_HEAD_MM + 200] });
    } else if (kind === 'bed') {
      const top = extreme(cloud, 2, false, null, any);
      const head = extreme(cloud, 0, false, null, any), feet = extreme(cloud, 0, true, null, any);
      // Down to the floor: the bed's base is drawn with the mattress, as one block.
      slabs.push({ id: 'mattress', name: 'Mattress', kind, low: [head - 150, middle - 480, 0], high: [feet + 100, middle + 480, top] });
    }
  }
  return { slabs, doorway };
}

/** The backrest's height above the seat, as a share of standing height: 525 mm at 1750 mm tall, up to the shoulder
 * blades, as an office chair's. A lower backrest leaves more of the back free; this is the drawing's choice of a common
 * chair that meets most of the back. */
export const BACK_SHARE = 0.3;

/** How far a point is inside a slab, mm (its least way out), or minus how far it is from it outside. */
export function intoSlab(slab: Slab, p: Vec): number {
  let inside = Infinity, outside = 0;
  for (let axis = 0; axis < 3; axis++) {
    const below = slab.low[axis]! - p[axis]!, above = p[axis]! - slab.high[axis]!;
    if (below > 0 || above > 0) outside += Math.max(below, above) ** 2;
    else inside = Math.min(inside, -below, -above);
  }
  return outside > 0 ? -Math.sqrt(outside) : inside;
}
