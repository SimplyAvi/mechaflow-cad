/* The hip assist as the 3D view draws it, worn on the posed lifelike body: the chest harness and its shoulder straps, the
 * back panel with a cord in each channel, the hip belt with its slides and pull-tabs, the frames beside each hip and knee
 * with their arcs, the cuffs, each cord from the harness round the hip arc and the knee arc to its breakaway link, and the
 * chair or the stair. Every point is a point of the standing body carried by the group of the skin it sits on, so the suit
 * moves as the body does. Millimetres in the body's frame: x forward, y to the wearer's left, z up. See
 * docs/hips-assist-standard.md. */
import type { Matrix4 } from 'three';
import { bodyFrames, carried, GROUP_NAMES, reachOf, sectionOf, type BodyPose, type FittedBody, type GroupName, type ToeBends, type Vec3 } from '../../body/lifelike/body';
import type { Seat } from '../../body/lifelike/seat';
import type { Units } from '../../units/units';
import { ARMREST_GAP_MM, FRAME_MM, PANEL_STANDOFF_MM, type HipsDesign } from './design';
import { poseAt, toeBendsAt, type MoveSample } from './rise';
import { STAIR, heightOf, type Way } from './stairs';
import type { CordState, Pair } from './suit';

/** `cable` is an arm module's motor cable, drawn in its own colour whatever it pulls. */
export type WornKind = 'strap' | 'panel' | 'frame' | 'cord' | 'cable';
export interface WornLine { id: string; kind: WornKind; points: Vec3[]; /** A cord's state and pull, N. */ state?: CordState; pullN?: number }
export interface WornBox { id: string; at: Vec3; sizeMm: Vec3; kind: 'part' | 'chair' | 'stair' | 'stop'; /** Its own colour, where its kind's would not say what it shows: the monitor's light. */ color?: string }
/** A numbered mark on the body: a whole-suit check where it acts (src/suit/worn.ts). */
export interface WornMark { number: number; state: string; at: Vec3; selected: boolean }
export interface WornSuit {
  pose: BodyPose;
  /** How each foot's skin is bent at the ball, which the pose's frames do not carry. */
  toes: ToeBends;
  lines: WornLine[];
  boxes: WornBox[];
  labels: { text: string; at: Vec3 }[];
  marks?: WornMark[];
  /** The top of the chair's seat, where there is a chair: the wearer's flesh is pressed onto it (seat.ts). */
  seat?: Seat;
  /** The monitor's light, where the suit is shown in use (src/suit/wornInUse.ts); null where the suit is off. */
  light?: string | null;
}

/** How far a strap stands off the skin's oval, mm: its own thickness and the padding under it. */
const STRAP_OFF_MM = 6;
/** The chair's seat, front to back, and how far its front edge is ahead of the seated hip joints, mm. */
const SEAT_DEPTH_MM = 440, SEAT_AHEAD_MM = 90;
/** Each cord's channel in the back panel, mm either side of the spine. */
const CHANNEL_MM = 30;
const SIDES = [{ name: 'L' as const, sign: 1, word: 'Left' }, { name: 'R' as const, sign: -1, word: 'Right' }];
/** The stair's width, and how far its landing and the floor before it are drawn along it, mm. */
const STAIR_WIDTH_MM = 1000, STAIR_END_MM = 700;

/** The stair stairs.ts walks, as solid blocks from the floor: step k from k - 1 goings to k goings along it, at its height,
 * and the landing past the last riser, or before the first going down. */
export function stairBoxes(way: Way): WornBox[] {
  const { going, rises } = STAIR, boxes: WornBox[] = [];
  for (let k = 0; k <= rises; k++) {
    const top = heightOf(STAIR, way, k) * 1000;
    if (top <= 0) continue;
    // A step at the start runs back from the first riser, one at the end on from the last.
    const from = k === 0 ? -STAIR_END_MM : (k - 1) * going * 1000, to = k === 0 ? 0 : k === rises ? (rises - 1) * going * 1000 + STAIR_END_MM : k * going * 1000;
    boxes.push({ id: `stair-${k}`, kind: 'stair', at: [(from + to) / 2, 0, top / 2], sizeMm: [to - from, STAIR_WIDTH_MM, top] });
  }
  return boxes;
}

/** Each foot's skin, the left then the right: the vertices of the body's skin its foot moves most. */
export function feetOf(body: Pick<FittedBody, 'vertexCount' | 'group'>): [number[], number[]] {
  const skinOf = (name: GroupName) => { const group = GROUP_NAMES.indexOf(name); return [...Array(body.vertexCount).keys()].filter(i => body.group[i * 4] === group); };
  return [skinOf('foot.L'), skinOf('foot.R')];
}

/** How far the lowest point of a foot's drawn skin is above what is under it, the stair's steps or else the floor, mm; below
 * it if negative. Each point is measured over the step it is over, so a foot passing a step's edge is measured on both. */
export function soleAbove(positions: Float32Array, foot: readonly number[], boxes: readonly WornBox[]): number {
  const steps = boxes.filter(box => box.kind === 'stair').map(box => ({ from: box.at[0] - box.sizeMm[0] / 2, to: box.at[0] + box.sizeMm[0] / 2, top: box.at[2] + box.sizeMm[2] / 2 }));
  let least = Infinity;
  for (const i of foot) {
    const x = positions[i * 3]!;
    const under = steps.reduce((top, step) => x >= step.from && x <= step.to ? Math.max(top, step.top) : top, 0);
    least = Math.min(least, positions[i * 3 + 2]! - under);
  }
  return least;
}

/** The skin's oval at a section, a little out from it, as points of the standing body: from the front round the left. */
const oval = (centre: Vec3, depthMm: number, widthMm: number, count = 32): Vec3[] => Array.from({ length: count + 1 }, (_, i) => {
  const a = 2 * Math.PI * i / count;
  return [centre[0] + (depthMm / 2 + STRAP_OFF_MM) * Math.cos(a), centre[1] + (widthMm / 2 + STRAP_OFF_MM) * Math.sin(a), centre[2]];
});

/** A frame's arc as points of the standing body: round a hinge from one angle to another in the side view, degrees from
 * straight ahead toward straight up. */
const frameArc = (hinge: Vec3, radius: number, fromDeg: number, toDeg: number, count = 12): Vec3[] => Array.from({ length: count + 1 }, (_, i) => {
  const a = (fromDeg + (toDeg - fromDeg) * i / count) * Math.PI / 180;
  return [hinge[0] + radius * Math.cos(a), hinge[1], hinge[2] + radius * Math.sin(a)];
});
/** The angles each frame's arc spans: the hip's from straight behind round under the hinge, as far as a hip bent 140° takes
 * the cord; the knee's from straight ahead round under the hinge, as far as a knee bent 130° does. Nothing more of an arc
 * is made, so a seated wearer's arcs stay clear of the seat and the table. */
const HIP_ARC = [170, 320] as const, KNEE_ARC = [10, -130] as const;

/** Points of the turning arc round a hinge: from where it leaves the upper frame to where it meets the lower one, the short
 * way round in the side view. The cord's length over it is its radius times the joint's bend, as suit.ts reckons it. */
function arc(hinge: Vec3, from: Vec3, to: Vec3, count = 10): Vec3[] {
  const a0 = Math.atan2(from[2] - hinge[2], from[0] - hinge[0]);
  let d = Math.atan2(to[2] - hinge[2], to[0] - hinge[0]) - a0;
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  const r = Math.hypot(from[0] - hinge[0], from[2] - hinge[2]);
  return Array.from({ length: count + 1 }, (_, i) => {
    const a = a0 + d * i / count;
    return [hinge[0] + r * Math.cos(a), (from[1] + to[1]) / 2, hinge[2] + r * Math.sin(a)];
  });
}

/** The suit and the chair or the stair on the wearer at a moment of a movement, with each cord's pull and state. A scenario
 * may leave out the chair, or the suit, which leaves the body as it is. Each cord's label gives its pull in the project's
 * units. */
export function wornAt(design: HipsDesign, sample: MoveSample, tension: Pair, state: readonly [CordState, CordState], scene: { chair: boolean; suit: boolean; stairs?: Way }, units: Units): WornSuit {
  const { skeleton, worn, levers, plan } = design;
  const pose = poseAt(worn, sample), toes = toeBendsAt(worn, sample);
  const frames: Matrix4[] = bodyFrames(skeleton, pose);
  const p = skeleton.pivots;
  const on = (group: GroupName, point: Vec3) => carried(frames, group, point);
  // The trunk's groups from the pelvis up, each carrying the skin from its joint to the next one's.
  const trunk: GroupName[] = ['pelvis', 'spine04', 'spine03', 'spine02', 'chest'];
  const trunkGroup = (z: number): GroupName => [...trunk].reverse().find(g => z >= p[g][2]) ?? 'pelvis';
  const onTrunk = (point: Vec3) => on(trunkGroup(point[2]), point);

  const chest = sectionOf(skeleton, 'chest'), belt = sectionOf(skeleton, 'belt');
  const thigh = sectionOf(skeleton, 'thigh'), shank = sectionOf(skeleton, 'shank');
  const lines: WornLine[] = [], boxes: WornBox[] = [], labels: WornSuit['labels'] = [];

  // The harness round the chest below the armpits, and its straps over the shoulders.
  lines.push({ id: 'chest-harness', kind: 'strap', points: oval(chest.atMm, chest.depthMm, chest.widthMm).map(onTrunk) });
  const chestBack = chest.atMm[0] - chest.depthMm / 2 - STRAP_OFF_MM, chestFront = chest.atMm[0] + chest.depthMm / 2 + STRAP_OFF_MM;
  for (const s of SIDES) {
    const shoulder = p[`upperarm.${s.name}`];
    const y = s.sign * 0.55 * Math.abs(shoulder[1]);
    const top = shoulder[2] + 0.35 * (shoulder[2] - chest.atMm[2]);
    lines.push({ id: `shoulder-strap-${s.name}`, kind: 'strap', points: ([
      [chestFront, y, chest.atMm[2]], [chestFront - 10, y, (chest.atMm[2] + top) / 2], [shoulder[0] + 20, y, top],
      [shoulder[0] - 40, y, top], [chestBack + 10, y, (chest.atMm[2] + top) / 2], [chestBack, y, chest.atMm[2]],
    ] as Vec3[]).map(point => on('chest', point)) });
  }
  boxes.push({ id: 'monitor', kind: 'part', at: onTrunk([chestFront + 8, 0, chest.atMm[2]]), sizeMm: [16, 50, 40] });

  // The back panel down the middle of the back, the cords' channels standing off it.
  const beltBack = belt.atMm[0] - belt.depthMm / 2 - STRAP_OFF_MM;
  const backAt = (share: number, y: number, off: number): Vec3 => {
    const z = chest.atMm[2] + (belt.atMm[2] - chest.atMm[2]) * share;
    return [chestBack + (beltBack - chestBack) * share - off, y, z];
  };
  const shares = Array.from({ length: 9 }, (_, i) => i / 8);
  lines.push({ id: 'back-panel', kind: 'panel', points: shares.map(t => onTrunk(backAt(t, 0, 0))) });

  // The belt above the hips, buckled in front.
  lines.push({ id: 'hip-belt', kind: 'strap', points: oval(belt.atMm, belt.depthMm, belt.widthMm).map(onTrunk) });

  const r = { hip: levers.hip * 1000, knee: levers.knee * 1000 };
  for (const [i, s] of SIDES.entries()) {
    // A suit for one leg has a frame, a cord and a slide on that side only.
    if (!design.fitted[i]) continue;
    const thighG: GroupName = `thigh.${s.name}`, shankG: GroupName = `shank.${s.name}`;
    // The frames lie in a plane beside the leg: outside the hip at the hip, outside the knee at the knee.
    const hipY = s.sign * (Math.abs(p[thighG][1]) + reachOf(skeleton, 'besideHipMm') + FRAME_MM / 2);
    const kneeY = s.sign * (Math.abs(p[shankG][1]) + reachOf(skeleton, 'besideKneeMm') + FRAME_MM / 2);
    const hipHinge: Vec3 = [p[thighG][0], hipY, p[thighG][2]], kneeHinge: Vec3 = [p[shankG][0], kneeY, p[shankG][2]];
    const hipBack: Vec3 = [hipHinge[0] - r.hip, hipY, hipHinge[2]], kneeFront: Vec3 = [kneeHinge[0] + r.knee, kneeY, kneeHinge[2]];
    const hinge = { hip: on('pelvis', hipHinge), knee: on(thighG, kneeHinge) };

    // The hip frame from the belt's side down to its hinge, with its arc behind; the knee frame's bar along the thigh's
    // side, with its arc in front; the cuffs low on the thigh and high on the shank.
    const beltSide: Vec3 = [belt.atMm[0] - 0.3 * belt.depthMm, hipY, belt.atMm[2]];
    lines.push({ id: `hip-frame-${s.name}`, kind: 'frame', points: [onTrunk(beltSide), hinge.hip] });
    lines.push({ id: `hip-arc-${s.name}`, kind: 'frame', points: frameArc(hipHinge, r.hip, ...HIP_ARC).map(point => on('pelvis', point)) });
    lines.push({ id: `knee-bar-${s.name}`, kind: 'frame', points: [on(thighG, hipHinge), hinge.knee, on(shankG, [kneeHinge[0], kneeY, shank.atMm[2]])] });
    lines.push({ id: `knee-arc-${s.name}`, kind: 'frame', points: frameArc(kneeHinge, r.knee, ...KNEE_ARC).map(point => on(thighG, point)) });
    const mirror = (v: Vec3): Vec3 => [v[0], s.sign * Math.abs(v[1]), v[2]];
    lines.push({ id: `thigh-cuff-${s.name}`, kind: 'strap', points: oval(mirror(thigh.atMm), thigh.depthMm, thigh.widthMm, 24).map(point => on(thighG, point)) });
    lines.push({ id: `shank-cuff-${s.name}`, kind: 'strap', points: oval(mirror(shank.atMm), shank.depthMm, shank.widthMm, 24).map(point => on(shankG, point)) });
    const link: Vec3 = [kneeFront[0], kneeY, shank.atMm[2]];
    boxes.push({ id: `link-${s.name}`, kind: 'part', at: on(shankG, link), sizeMm: [14, 14, 22] });
    // The slide and the pull-tab on the belt beside the hip, where either hand finds them seated.
    boxes.push({ id: `slide-${s.name}`, kind: 'part', at: onTrunk([belt.atMm[0] + 0.2 * belt.depthMm, s.sign * (belt.widthMm / 2 + STRAP_OFF_MM + 6), belt.atMm[2]]), sizeMm: [40, 12, 24] });

    // The cord: down its channel from the harness, round the belt to the hip frame, round the hip arc behind the hinge,
    // along the thigh's side to the knee arc in front of the knee, round it and down to the link.
    const channel = shares.map(t => onTrunk(backAt(t, s.sign * CHANNEL_MM, PANEL_STANDOFF_MM)));
    const round: Vec3[] = [0.85, 0.7].map(k => onTrunk([belt.atMm[0] - k * belt.depthMm / 2 - STRAP_OFF_MM, s.sign * (1 - k + 0.3) * belt.widthMm / 2 + s.sign * 10, belt.atMm[2] - 10]));
    const hipFrom = on('pelvis', hipBack), hipTo = on(thighG, hipBack);
    const kneeFrom = on(thighG, kneeFront), kneeTo = on(shankG, kneeFront);
    const cord = [...channel, ...round, on('pelvis', [hipBack[0], hipY, hipHinge[2] + 0.6 * r.hip]), ...arc(hinge.hip, hipFrom, hipTo),
      ...arc(on(shankG, kneeHinge), kneeFrom, kneeTo), on(shankG, link)];
    lines.push({ id: `cord-${s.name}`, kind: 'cord', points: cord, state: state[i]!, pullN: tension[i]! });
    labels.push({ text: `${s.word} cord ${units.text('force', Math.round(tension[i]!))}`, at: kneeFrom });
  }
  labels.push({ text: 'Chest harness and monitor', at: onTrunk([chestFront, 0, chest.atMm[2] + 40]) });
  labels.push({ text: 'Hip belt, slides and tabs', at: onTrunk([belt.atMm[0] + belt.depthMm / 2, belt.widthMm / 2, belt.atMm[2] + 30]) });

  const chair: WornBox[] = scene.stairs ? stairBoxes(scene.stairs) : [];
  let seat: Seat | undefined;
  if (scene.chair) {
    // The chair the wearer stands up from, at the plan's height: they sit on its front, as they are taught to, so the thighs
    // leave the seat short of the knees. Its arms are the standard's gap apart.
    const seatZ = plan.seat * 1000, seatedHip = design.moves.rise.samples[0]!.points.hip;
    const front = seatedHip[0] * 1000 + SEAT_AHEAD_MM, back = front - SEAT_DEPTH_MM;
    const depth = front - back, mid = (front + back) / 2, gap = ARMREST_GAP_MM / 2;
    chair.push({ id: 'chair-seat', kind: 'chair', at: [mid, 0, seatZ - 20], sizeMm: [depth, 2 * gap, 40] });
    seat = { topMm: seatZ, low: [back, -gap], high: [front, gap] };
    chair.push({ id: 'chair-back', kind: 'chair', at: [back - 15, 0, seatZ + 260], sizeMm: [30, 2 * gap, 520] });
    for (const y of [-1, 1]) {
      chair.push({ id: `chair-arm-${y}`, kind: 'chair', at: [mid - 0.1 * depth, y * (gap + 25), seatZ + 220], sizeMm: [0.8 * depth, 50, 30] });
      chair.push({ id: `chair-arm-post-${y}`, kind: 'chair', at: [mid + 0.25 * depth, y * (gap + 25), seatZ + 110], sizeMm: [30, 30, 220] });
      for (const x of [back + 20, front - 20]) chair.push({ id: `chair-leg-${y}-${Math.round(x)}`, kind: 'chair', at: [x, y * (gap - 20), (seatZ - 40) / 2], sizeMm: [30, 30, seatZ - 40] });
    }
  }
  return scene.suit ? { pose, toes, lines, boxes: [...boxes, ...chair], labels, seat } : { pose, toes, lines: [], boxes: chair, labels: [], seat };
}
