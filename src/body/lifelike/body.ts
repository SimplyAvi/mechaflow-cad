/* The lifelike whole body: MakeHuman's base mesh and the weights of its default skeleton, folded into 21 groups that the
 * app moves (scripts/body-assets/build.mjs). It is fitted to a person's height and weight and posed by turning each
 * group about its joint; the skin follows each group by its weights. Any device worn on the body reads its joints and
 * skin from here, so every view of a person draws the same body. See docs/lifelike-body.md. */
import { Euler, Matrix4, Vector3 } from 'three';
import manifestJson from './body.json';

export type Vec3 = [number, number, number];

/** The groups in the order of the skin's weights. Each turns about its pivot, the joint it hangs from. */
export const GROUP_NAMES = [
  'pelvis', 'spine04', 'spine03', 'spine02', 'chest', 'neck', 'head',
  'shoulder.L', 'upperarm.L', 'forearm.L', 'hand.L', 'thigh.L', 'shank.L', 'foot.L',
  'shoulder.R', 'upperarm.R', 'forearm.R', 'hand.R', 'thigh.R', 'shank.R', 'foot.R',
] as const;
export type GroupName = typeof GROUP_NAMES[number];
export type Side = 'L' | 'R';

interface Layout { offset: number; length: number; type: 'Float32Array' | 'Uint16Array' | 'Uint8Array' }
export interface SkinSection { atMm: Vec3; girthMm: number; depthMm: number; widthMm: number }
export interface BodyManifest {
  source: { project: string; url: string; commit: string; license: string; files: string };
  heightMm: number; volumeL: number; densityKgM3: number; massKg: number;
  /** The volume the skin holds at the mesh's own height, as a cubic in the girth (fitBody), from the constant term up. */
  volumeCubicMm3: [number, number, number, number];
  /** Each group's joint, the far end of its middle line, its share of the whole mass, its centre of mass standing, and its
   * radius of gyration about that centre for a turn about the y axis. */
  groups: { name: GroupName; parent: GroupName | null; pivot: Vec3; tip: Vec3; massShare: number; centre: Vec3; gyrationMm: number }[];
  sections: Record<'chest' | 'belt' | 'thigh' | 'shank', SkinSection>;
  behindHipMm: number; besideHipMm: number; frontOfKneeMm: number; besideKneeMm: number; belowHipMm: number;
  /** Each arm of the mesh: a tape measure round the upper arm half way down it and round the forearm where it is biggest;
   * the hand's length from the wrist joint to `fingertip`, the far end of the middle finger's skin, and its breadth across
   * the four fingers' knuckles; and the index and little fingers' knuckles, which say where the thumb's side of the hand
   * faces. */
  arms: Record<Side, { upperArmGirthMm: number; forearmGirthMm: number; handLengthMm: number; handBreadthMm: number; fingertip: Vec3; indexKnuckle: Vec3; littleKnuckle: Vec3 }>;
  /** The top of the head, and the lowest point of each sole. */
  crown: Vec3;
  soles: Record<Side, Vec3>;
  /** The chin, the lowest point of the skin's middle line that the head alone carries, and the rearmost point of the head. */
  chin: Vec3;
  occiput: Vec3;
  skin: { vertexCount: number; indexCount: number; layout: Record<'positions' | 'groups' | 'weights' | 'indices', Layout> };
}
export const BODY = manifestJson as unknown as BodyManifest;

export interface BodySkin { positions: Float32Array; groups: Uint8Array; weights: Uint8Array; indices: Uint16Array }

const typed = (buffer: ArrayBuffer, layout: Layout) => {
  const Kind = { Float32Array, Uint16Array, Uint8Array }[layout.type];
  return new Kind(buffer, layout.offset, layout.length);
};

/** The skin file the build wrote, read. */
export function parseBodySkin(buffer: ArrayBuffer): BodySkin {
  const { layout } = BODY.skin;
  return {
    positions: typed(buffer, layout.positions) as Float32Array, groups: typed(buffer, layout.groups) as Uint8Array,
    weights: typed(buffer, layout.weights) as Uint8Array, indices: typed(buffer, layout.indices) as Uint16Array,
  };
}

let loading: Promise<BodySkin> | null = null;
/** The skin, fetched once per page. */
export function loadBodySkin(): Promise<BodySkin> {
  loading ??= fetch('/body/skin.bin').then(async response => {
    if (!response.ok) throw new Error(`/body/skin.bin: ${response.status}`);
    return parseBodySkin(await response.arrayBuffer());
  }).catch(error => { loading = null; throw error; });
  return loading;
}

/* ---- Fitting ---- */

/** The weights a body can be fitted to at a height, as the body mass index's range: outside it the mesh's own shape is
 * stretched past anything it was modelled from. */
export const BMI_RANGE = [16, 40] as const;
/** The groups that grow round their own middle line as a body gets heavier; the head, hands and feet keep their size. */
const GIRTH_GROUPS = new Set<GroupName>(GROUP_NAMES.filter(name => !/^(head|hand|foot)/.test(name)));

export interface BodySize { heightMm: number; massKg: number }
/** A body at a size without its skin: enough to place its joints, weigh its parts and size what goes round it. */
export interface BodySkeleton extends BodySize {
  /** Height over the mesh's own, applied about the floor point between the ankles. */
  scale: number;
  /** How much wider than the scaled mesh the trunk and limbs are, for the weight. */
  girth: number;
  pivots: Record<GroupName, Vec3>; tips: Record<GroupName, Vec3>;
}
/** A twisted group's shape round its middle line (Twists), for a group that what is worn round it is made to and carried
 * by its far end's whole turn, as a cuff is round a forearm (measured.ts): how far the skin stands from the line, by the
 * place along it and the way round it. Each point of the skin goes round by its own place along the line, as any twisted
 * group's does. The shape goes round in step with the skin from the joint to `inStepToMm` along the line, by all of the
 * twist from `wholeFromMm` to the far end, and between them by evenly more of what the skin there leaves of it. So each
 * point takes the shape's distance from the line where it comes to: the skin slides round inside its shape. */
export interface RoundShape {
  /** The way round is counted from this unit vector square to the middle line, right-handed about the line. */
  from: Vec3;
  /** The far end's twist, in radians, the shape was fitted at. */
  fittedAt: number;
  inStepToMm: number; wholeFromMm: number;
  /** The rows of `radius`: how far apart along the line they are, the first at the joint, how many, and how many ways round,
   * evenly, each is read at. */
  stepMm: number; rows: number; ways: number;
  /** Row by row, the distance from the line at each way round, mm, as the group was fitted: its far end twisted by
   * `fittedAt`, each row then turned back by its skin's share of that, so a way round is the skin's own, standing. */
  radius: Float32Array;
  /** The stretches that keep the group as big round and as wide to its far end at other twists, where the skin's points
   * come to other places round the shape: at each of `turns` twists `turnStep` radians apart, the first `fittedAt`, row by
   * row, across the far end's `from` and then square to it. Before the first twist and past the last they stay as at it. */
  turnStep: number; turns: number; gain: Float32Array;
}
export interface FittedBody extends BodySkeleton {
  vertexCount: number;
  /** The skin standing in the mesh's own pose at this size, three numbers a vertex. */
  rest: Float32Array;
  group: Uint8Array; weight: Float32Array; indices: Uint16Array;
  /** The shapes of the groups whose skin slides round inside them when they are twisted, if any. `rest` holds such a group
   * standing untwisted, and it is as its shape was fitted once the pose has twisted its far end by the shape's `fittedAt`.
   * Posed with no twist it is that shape turned back by `fittedAt`, not `rest` as it stands. */
  shapes?: Partial<Record<GroupName, RoundShape>>;
}

const index = new Map(GROUP_NAMES.map((name, i) => [name, i]));
const groupAt = (name: GroupName) => BODY.groups[index.get(name)!]!;

/** The point of a group's middle line, from its pivot to its tip, nearest a point. */
function nearestOnAxis(pivot: Vec3, tip: Vec3, p: Vec3): Vec3 {
  const d = [tip[0] - pivot[0], tip[1] - pivot[1], tip[2] - pivot[2]];
  const length2 = d[0]! ** 2 + d[1]! ** 2 + d[2]! ** 2;
  const t = length2 ? Math.min(1, Math.max(0, ((p[0] - pivot[0]) * d[0]! + (p[1] - pivot[1]) * d[1]! + (p[2] - pivot[2]) * d[2]!) / length2)) : 0;
  return [pivot[0] + d[0]! * t, pivot[1] + d[1]! * t, pivot[2] + d[2]! * t];
}

/** The volume a closed skin holds, in cubic millimetres. */
export function volumeOf(positions: Float32Array, indices: Uint16Array): number {
  let volume = 0;
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3, b = indices[t + 1]! * 3, c = indices[t + 2]! * 3;
    const ax = positions[a]!, ay = positions[a + 1]!, az = positions[a + 2]!, bx = positions[b]!, by = positions[b + 1]!, bz = positions[b + 2]!;
    const cx = positions[c]!, cy = positions[c + 1]!, cz = positions[c + 2]!;
    volume += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
  }
  return volume;
}

/** Whether a body can be fitted to a height and weight: the height in the outline's range and the weight in BMI_RANGE. */
export function fits(size: BodySize): boolean {
  const bmi = size.massKg / (size.heightMm / 1000) ** 2;
  return size.heightMm >= 1300 && size.heightMm <= 2100 && bmi >= BMI_RANGE[0] && bmi <= BMI_RANGE[1];
}

/** How much wider than the mesh scaled to a height its trunk and limbs are made, for a weight: the girth at which the
 * skin's volume, a cubic in the girth, holds the weight at the body's density. */
export function girthFor(size: BodySize): number {
  const [c0, c1, c2, c3] = BODY.volumeCubicMm3, scale = size.heightMm / BODY.heightMm;
  const target = size.massKg / (BODY.densityKgM3 * 1e-9 * scale ** 3);
  let g = Math.sqrt(size.massKg / (BODY.massKg * scale ** 3));
  for (let step = 0; step < 8; step++) g -= (c0 + g * (c1 + g * (c2 + g * c3)) - target) / (c1 + g * (2 * c2 + 3 * g * c3));
  return g;
}

/** The body's joints at a person's size: they move with the height only. */
export function skeletonOf(size: BodySize): BodySkeleton {
  if (!fits(size)) throw new Error(`no lifelike body fits ${size.heightMm} mm and ${size.massKg} kg`);
  const scale = size.heightMm / BODY.heightMm;
  const pivots = {} as Record<GroupName, Vec3>, tips = {} as Record<GroupName, Vec3>;
  for (const name of GROUP_NAMES) {
    const g = groupAt(name);
    pivots[name] = g.pivot.map(v => v * scale) as Vec3;
    tips[name] = g.tip.map(v => v * scale) as Vec3;
  }
  return { heightMm: size.heightMm, massKg: size.massKg, scale, girth: girthFor(size), pivots, tips };
}

/** The body at a person's height and weight: scaled to the height, then the trunk and limbs widened or narrowed round
 * their middle lines until the skin holds the weight at the body's density. */
export function fitBody(skin: BodySkin, size: BodySize): FittedBody {
  const skeleton = skeletonOf(size), { scale, pivots, tips } = skeleton, count = BODY.skin.vertexCount;
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) weight[i] = skin.weights[i]! / 255;
  // How far each vertex moves per unit of girth: its weighted pull away from the middle lines of the groups that widen.
  const base = new Float32Array(count * 3), out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const p: Vec3 = [skin.positions[i * 3]! * scale, skin.positions[i * 3 + 1]! * scale, skin.positions[i * 3 + 2]! * scale];
    base.set(p, i * 3);
    let ox = 0, oy = 0, oz = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight[i * 4 + k]!, name = GROUP_NAMES[skin.groups[i * 4 + k]!]!;
      if (!w || !GIRTH_GROUPS.has(name)) continue;
      const c = nearestOnAxis(pivots[name], tips[name], p);
      ox += w * (p[0] - c[0]); oy += w * (p[1] - c[1]); oz += w * (p[2] - c[2]);
    }
    out.set([ox, oy, oz], i * 3);
  }
  const rest = new Float32Array(count * 3);
  for (let i = 0; i < count * 3; i++) rest[i] = base[i]! + (skeleton.girth - 1) * out[i]!;
  return { ...skeleton, vertexCount: count, rest, group: skin.groups, weight, indices: skin.indices };
}

/** A cut across the fitted skin from the mesh's own measurements: the girth a strap there goes round. */
export function sectionOf(body: Pick<FittedBody, 'scale' | 'girth'>, name: keyof BodyManifest['sections']): SkinSection {
  const s = BODY.sections[name], k = body.scale * body.girth;
  return { atMm: s.atMm.map(v => v * body.scale) as Vec3, girthMm: s.girthMm * k, depthMm: s.depthMm * k, widthMm: s.widthMm * k };
}

/** How far the fitted skin reaches from a joint: behind and beside the hip, in front of and beside the knee, below the hip. */
export function reachOf(body: Pick<FittedBody, 'scale' | 'girth'>, name: 'behindHipMm' | 'besideHipMm' | 'frontOfKneeMm' | 'besideKneeMm' | 'belowHipMm'): number {
  return BODY[name] * body.scale * body.girth;
}

/* ---- Posing ---- */

/** A pose: each group's turn about its pivot, in radians about the body's x (forward), y (left) and z (up) axes, applied
 * in that order and on top of its parent's; and where the pelvis is moved to, from its place standing. A group a pose
 * leaves out keeps the mesh's own pose. */
export interface BodyPose {
  turns: Partial<Record<GroupName, Vec3>>;
  move?: Vec3;
}

/** Each group's frame in the pose: the matrix taking a point of the fitted skin standing to where the pose puts it. */
export function bodyFrames(body: Pick<FittedBody, 'pivots'>, pose: BodyPose): Matrix4[] {
  const frames: Matrix4[] = [];
  const move = pose.move ?? [0, 0, 0];
  for (const name of GROUP_NAMES) {
    const { parent } = groupAt(name), p = body.pivots[name], turn = pose.turns[name] ?? [0, 0, 0];
    const local = new Matrix4().makeTranslation(p[0], p[1], p[2])
      .multiply(new Matrix4().makeRotationFromEuler(new Euler(turn[0], turn[1], turn[2], 'ZYX')))
      .multiply(new Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
    frames.push(parent ? frames[index.get(parent)!]!.clone().multiply(local) : new Matrix4().makeTranslation(move[0], move[1], move[2]).multiply(local));
  }
  return frames;
}

/** Where a point of the standing body, carried by a group, is in the pose. */
export function carried(frames: readonly Matrix4[], name: GroupName, point: Vec3): Vec3 {
  const v = new Vector3(...point).applyMatrix4(frames[index.get(name)!]!);
  return [v.x, v.y, v.z];
}

/** A group's mass at the fitted body's weight, and where its centre of mass is in the pose. Each group keeps the share of
 * the mass the mesh gives it (filled on a 10 mm grid at one density), so a heavier body is heavier in the same shares. */
export function massOf(body: Pick<BodySkeleton, 'massKg' | 'scale'>, frames: readonly Matrix4[], name: GroupName): { massKg: number; centre: Vec3; gyrationMm: number } {
  const g = groupAt(name);
  // The radius of gyration scales with the height only: for a turn about y it is mostly the segment's length, which the
  // girth leaves alone.
  return { massKg: g.massShare * body.massKg, centre: carried(frames, name, g.centre.map(v => v * body.scale) as Vec3), gyrationMm: g.gyrationMm * body.scale };
}

/** Where a group's joint is in the pose. */
export const jointOf = (body: Pick<FittedBody, 'pivots'>, frames: readonly Matrix4[], name: GroupName): Vec3 => carried(frames, name, body.pivots[name]);

/** How far a group's skin is turned about its own middle line, in radians, right-handed about the line from its pivot to
 * its tip: nothing at the pivot, all of it at the tip and in step between. A forearm turns this way, the radius rolling
 * over the ulna, so its skin by the wrist goes round with the hand and its skin by the elbow stays with the upper arm; turned
 * as one piece instead, the skin would wring at one end. The groups hanging from a twisted group are not turned by it:
 * their own frames say where they are. */
export type Twists = Partial<Record<GroupName, number>>;

/** A foot bent at the ball: `ball` is the point of the sole it bends at, standing, mm forward and up, and `angle` how far
 * the toes are turned up from the rest of the foot, in radians. A foot bends there when the heel lifts, the toes and the
 * pad under their joints staying flat on the ground. The skin is turned about the line across the sole at the ball, by the
 * way each point lies from that line: all of the angle ahead of a plane leaning TOES_LEVEL forward of the sole, none
 * behind one leaning FOOT_RIGID, and in step between, so the top of the forefoot creases and the sole folds at the ball.
 * Every point keeps its distance from the line, and a foot pitched toes down by the same angle, no further than TOES_LEVEL,
 * brings no point at or above the ball's height below it. Past about 50° the skin between the two planes would fold over
 * itself; a heel lifts 30° on a stair. Nothing is carried by the toes: the foot's frame says where the rest of it is. */
export interface ToeBend { ball: [x: number, z: number]; angle: number }
export type ToeBends = Partial<Record<Side, ToeBend>>;
const TOES_LEVEL = Math.PI / 4, FOOT_RIGID = 2 * Math.PI / 3;
/** A point higher above the ball than this, at the mesh's own height, is taken as this high: the two planes stand upright
 * from here up, so the instep and the shin over the forefoot stay with the foot. Mm. */
const FOREFOOT_HIGH_MM = 60;

/** The table's distance from the line `alongMm` from the joint and `angle` round it, read straight between the two rows
 * and the two ways either side. */
function radiusOf(shape: RoundShape, alongMm: number, angle: number): number {
  const { rows, ways, radius } = shape, row = Math.min(rows - 1, Math.max(0, alongMm / shape.stepMm)), turn = angle / (2 * Math.PI) * ways;
  const r = Math.min(rows - 2, Math.floor(row)), past = row - r, whole = Math.floor(turn), on = turn - whole;
  const a = ((whole % ways) + ways) % ways, b = (a + 1) % ways, low = r * ways, high = low + ways;
  return (radius[low + a]! * (1 - on) + radius[low + b]! * on) * (1 - past) + (radius[high + a]! * (1 - on) + radius[high + b]! * on) * past;
}
/**
 * How far from its middle line a group's shape stands where a point of its skin is, with the group's far end twisted by
 * `twist`: the point is `alongMm` from the joint of a group `lengthMm` long, and standing untwisted lies `angle` round the
 * line. The table is the shape as it would be at any twist if it went round in step with the skin. Where it goes round
 * whole it is ahead of the skin by what the skin leaves of the twist since the one it was fitted at, so the point reads
 * the table that far back from its own way round; where it is still coming to that, by its share of as much.
 */
export function shapeRadius(shape: RoundShape, lengthMm: number, alongMm: number, angle: number, twist: number): number {
  const skin = Math.min(1, Math.max(0, alongMm / lengthMm)), eased = Math.min(1, Math.max(0, (alongMm - shape.inStepToMm) / (shape.wholeFromMm - shape.inStepToMm)));
  return radiusOf(shape, alongMm, angle - (1 - skin) * eased * (twist - shape.fittedAt));
}

/** A shape's stretch across its far end's `from` (`part` 0) or square to it (1) for a point `alongMm` from the joint, with
 * the far end twisted by `twist`: read straight between the two twists and the two rows either side, and only as much of
 * it as the shape there has come to turn whole with the far end. */
function gainOf(shape: RoundShape, alongMm: number, twist: number, part: 0 | 1): number {
  const { rows, turns, gain } = shape;
  if (turns < 2) return 1;
  const at = Math.min(turns - 1, Math.max(0, (twist - shape.fittedAt) / shape.turnStep)), j = Math.min(turns - 2, Math.floor(at)), on = at - j;
  const row = Math.min(rows - 1, Math.max(0, alongMm / shape.stepMm)), r = Math.min(rows - 2, Math.floor(row)), past = row - r;
  const read = (turn: number, k: number) => gain[(turn * rows + k) * 2 + part]!;
  const whole = (read(j, r) * (1 - past) + read(j, r + 1) * past) * (1 - on) + (read(j + 1, r) * (1 - past) + read(j + 1, r + 1) * past) * on;
  return 1 + Math.min(1, Math.max(0, (alongMm - shape.inStepToMm) / (shape.wholeFromMm - shape.inStepToMm))) * (whole - 1);
}

/** The fitted skin in the pose, into `out` (three numbers a vertex): each vertex follows its groups by their weights, a
 * twisted group's share of it turned about that group's middle line first, and a bent foot's about the ball. */
export function poseBody(body: FittedBody, frames: readonly Matrix4[], out: Float32Array, twists: Twists = {}, toes: ToeBends = {}): void {
  const e = frames.map(f => f.elements);
  const bent = GROUP_NAMES.map(name => {
    const bend = name === 'foot.L' ? toes.L : name === 'foot.R' ? toes.R : undefined;
    return bend?.angle ? { x: bend.ball[0], z: bend.ball[1], angle: bend.angle, high: FOREFOOT_HIGH_MM * body.scale } : null;
  });
  const twisted = GROUP_NAMES.map(name => {
    const angle = twists[name] ?? 0, shape = body.shapes?.[name] ?? null;
    if (!angle && !shape) return null;
    const p = body.pivots[name], tip = body.tips[name], d: Vec3 = [tip[0] - p[0], tip[1] - p[1], tip[2] - p[2]], length = Math.hypot(...d);
    if (!length) return null;
    const axis = d.map(v => v / length) as Vec3, from = shape?.from ?? [0, 0, 0];
    const square: Vec3 = [axis[1] * from[2] - axis[2] * from[1], axis[2] * from[0] - axis[0] * from[2], axis[0] * from[1] - axis[1] * from[0]];
    // The far end's own way across and square to it, as this twist turns them.
    const c = Math.cos(angle), s = Math.sin(angle);
    const wide: Vec3 = [from[0] * c + square[0] * s, from[1] * c + square[1] * s, from[2] * c + square[2] * s], deep: Vec3 = [square[0] * c - from[0] * s, square[1] * c - from[1] * s, square[2] * c - from[2] * s];
    return { p, axis, length, angle, shape, from, square, wide, deep };
  });
  for (let i = 0; i < body.vertexCount; i++) {
    const rx = body.rest[i * 3]!, ry = body.rest[i * 3 + 1]!, rz = body.rest[i * 3 + 2]!;
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 4; k++) {
      const w = body.weight[i * 4 + k]!;
      if (!w) continue;
      const g = body.group[i * 4 + k]!, m = e[g]!, twist = twisted[g], bend = bent[g];
      let px = rx, py = ry, pz = rz;
      if (twist) {
        // Rodrigues' rotation of the point about the middle line, by the share of the angle its place along the line gives.
        const { p, axis: a } = twist, vx = rx - p[0], vy = ry - p[1], vz = rz - p[2], along = vx * a[0] + vy * a[1] + vz * a[2];
        const turn = twist.angle * Math.min(1, Math.max(0, along / twist.length)), c = Math.cos(turn), s = Math.sin(turn), lift = along * (1 - c);
        px = p[0] + vx * c + (a[1] * vz - a[2] * vy) * s + a[0] * lift;
        py = p[1] + vy * c + (a[2] * vx - a[0] * vz) * s + a[1] * lift;
        pz = p[2] + vz * c + (a[0] * vy - a[1] * vx) * s + a[2] * lift;
        if (twist.shape) {
          // The turned point, moved toward or away from the middle line to where its shape stands at this twist.
          const { shape, from, square } = twist, round = Math.atan2(vx * square[0] + vy * square[1] + vz * square[2], vx * from[0] + vy * from[1] + vz * from[2]);
          const grown = shapeRadius(shape, twist.length, along, round, twist.angle) / shapeRadius(shape, twist.length, along, round, shape.fittedAt);
          const ox = p[0] + along * a[0], oy = p[1] + along * a[1], oz = p[2] + along * a[2], qx = (px - ox) * grown, qy = (py - oy) * grown, qz = (pz - oz) * grown;
          const { wide, deep } = twist, out = (gainOf(shape, along, twist.angle, 0) - 1) * (qx * wide[0] + qy * wide[1] + qz * wide[2]), up = (gainOf(shape, along, twist.angle, 1) - 1) * (qx * deep[0] + qy * deep[1] + qz * deep[2]);
          px = ox + qx + out * wide[0] + up * deep[0]; py = oy + qy + out * wide[1] + up * deep[1]; pz = oz + qz + out * wide[2] + up * deep[2];
        }
      }
      if (bend) {
        const dx = px - bend.x, dz = pz - bend.z;
        // The way the point lies from the line: 0 straight ahead along the sole, a half turn straight behind.
        const way = Math.atan2(Math.min(Math.max(dz, 0), bend.high), dx);
        const t = Math.min(1, Math.max(0, (way - TOES_LEVEL) / (FOOT_RIGID - TOES_LEVEL))), turn = bend.angle * (1 - t * t * (3 - 2 * t));
        // Toes up is a turn about y against the foot's own pitch, which turns them down. A point with no share of it is
        // left as it is, not rebuilt from its offset, so the rest of the foot is drawn exactly as an unbent foot's.
        if (turn) {
          const c = Math.cos(turn), s = Math.sin(turn);
          px = bend.x + dx * c - dz * s;
          pz = bend.z + dx * s + dz * c;
        }
      }
      x += w * (m[0]! * px + m[4]! * py + m[8]! * pz + m[12]!);
      y += w * (m[1]! * px + m[5]! * py + m[9]! * pz + m[13]!);
      z += w * (m[2]! * px + m[6]! * py + m[10]! * pz + m[14]!);
    }
    out[i * 3] = x; out[i * 3 + 1] = y; out[i * 3 + 2] = z;
  }
}
