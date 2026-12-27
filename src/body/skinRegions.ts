/* Parts of the skin a tensioned cable must not cross: the inside of an elbow, an armpit, the neck and the face. Each is
 * a set of the skin's points, picked in the zero pose (lifelike/joints.ts), where the arms hang with the thumbs forward,
 * so the inside of the elbow faces forward and the armpit is the fold between the arm and the chest. A point keeps its
 * region in every pose, as the skin it is on goes with it. */
import { BODY, type BodySkin } from './lifelike/body';
import { armJoints, crownOf, poseAtJoints, skinOf, STRAIGHT_LEG, ZERO_ARM, type BodySide } from './lifelike/joints';
import type { MeasuredSkeleton } from './lifelike/measured';

export type SkinRegion = 'elbow' | 'armpit' | 'neck' | 'face';
export const REGION_BIT: Readonly<Record<SkinRegion, number>> = { elbow: 1, armpit: 2, neck: 4, face: 8 };
export const REGION_NAMES: Readonly<Record<SkinRegion, string>> = { elbow: 'the inside of the elbow', armpit: 'the armpit', neck: 'the neck', face: 'the face' };

const SUFFIX = { left: 'L', right: 'R' } as const;
const index = (name: string) => BODY.groups.findIndex(group => group.name === name);

/** How far round each region reaches, as a share of standing height: the inside of the elbow 55 mm from the elbow's
 * joint at 1750 mm, the armpit 70 mm from the top of its fold. */
const REACH = { elbow: 55 / 1750, armpit: 70 / 1750 } as const;
/** The top of the armpit's fold below and in from the shoulder's joint, as shares of standing height: 110 mm down and
 * 40 mm in at 1750 mm. */
const FOLD = { down: 110 / 1750, in: 40 / 1750 } as const;

/** Each of the skin's points' regions, as bits of REGION_BIT, for a body whose `side` arm wears something: the elbow and
 * the armpit are that arm's. */
export function skinRegions(skin: BodySkin, body: MeasuredSkeleton, side: BodySide): Uint8Array {
  const posed = poseAtJoints(body, { arms: { left: ZERO_ARM, right: ZERO_ARM }, legs: { left: STRAIGHT_LEG, right: STRAIGHT_LEG } });
  const at = skinOf(skin, posed), H = body.heightMm, out = side === 'left' ? 1 : -1, s = SUFFIX[side];
  const joints = armJoints(posed, side), head = index('head'), neck = index('neck');
  const arm = new Set([index(`upperarm.${s}`), index(`forearm.${s}`)]);
  const fold = new Set([index('chest'), index('spine02'), index(`shoulder.${s}`), index(`upperarm.${s}`)]);
  const armpit = [joints.shoulder[0], joints.shoulder[1] - out * FOLD.in * H, joints.shoulder[2] - FOLD.down * H] as const;
  // The face is the front of the head, ahead of a plane square to x through the middle of the head's depth.
  const crown = crownOf(posed);
  let back = Infinity, front = -Infinity;
  for (let i = 0; i < at.length / 3; i++) if (skin.groups[i * 4] === head) { back = Math.min(back, at[i * 3]!); front = Math.max(front, at[i * 3]!); }
  const faceFrom = (back + front) / 2;
  const regions = new Uint8Array(at.length / 3);
  for (let i = 0; i < regions.length; i++) {
    const g = skin.groups[i * 4]!, p = [at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!] as const;
    let bits = 0;
    if (g === neck) bits |= REGION_BIT.neck;
    if (g === head && p[0] > faceFrom && p[2] < crown[2]) bits |= REGION_BIT.face;
    if (arm.has(g) && p[0] > joints.elbow[0] && Math.hypot(p[0] - joints.elbow[0], p[1] - joints.elbow[1], p[2] - joints.elbow[2]) < REACH.elbow * H) bits |= REGION_BIT.elbow;
    if (fold.has(g) && Math.hypot(p[0] - armpit[0], p[1] - armpit[1], p[2] - armpit[2]) < REACH.armpit * H) bits |= REGION_BIT.armpit;
    regions[i] = bits;
  }
  return regions;
}
