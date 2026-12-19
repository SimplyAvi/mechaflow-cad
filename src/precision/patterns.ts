/* Where the copies of a mirror or pattern go. The kernel builds them and the panel previews
 * them from the same matrices, so what is shown is what is made. */
import type { EdgeReference, FaceReference, PartFeature, PatternLayout, PlaneBase, WorldAxis } from './documents';
import type { PlaneFrame, Vec3 } from './model';

/** A rigid move or mirror as a 3x4 row-major matrix, millimetres. */
export type Transform = readonly number[];
export interface Axis { point: Vec3; direction: Vec3 }
/** What a layout refers to on the part. Null when it is no longer there. */
export interface PatternReferences {
  edgeDirection: (edge: EdgeReference) => Vec3 | null;
  cylinderAxis: (face: FaceReference) => Axis | null;
  mirrorPlane: (about: PlaneBase) => PlaneFrame | null;
}
export const MAX_COPIES = 200;

/** How many copies a layout makes of each thing it copies, the original left out. */
export const copiesOf = (layout: PatternLayout): number =>
  layout.kind === 'mirror' ? 1 : layout.kind === 'circular' ? layout.count - 1 : layout.count * (layout.second?.count ?? 1) - 1;

/** How many cut and hole bodies copying these features copies: a pattern brings what it copies and
 * every copy of it, and a body reached twice is copied once. */
export const toolCount = (features: readonly PartFeature[], sources: readonly string[]): number => bodiesOf(features, sources).size;
/** How many bodies one cut or hole makes in the part, with every copy its patterns make. */
export const bodyCount = (features: readonly PartFeature[], featureId: string): number =>
  [...bodiesOf(features, [featureId, ...features.flatMap(item => item.kind === 'pattern' ? [item.id] : [])])].filter(key => key.split('@')[0] === featureId).length;

function bodiesOf(features: readonly PartFeature[], sources: readonly string[]): Set<string> {
  const keys = (ids: readonly string[]): Set<string> => new Set(ids.flatMap(id => {
    const feature = features.find(item => item.id === id);
    if (feature?.kind !== 'pattern') return [id];
    const inner = [...keys(feature.sources)];
    return [...inner, ...Array.from({ length: copiesOf(feature.layout) }, (_, i) => inner.map(key => `${key}@${i + 1}.${feature.id}`)).flat()];
  }));
  return keys(sources);
}

/** Where `points` of one cut or hole end up in each body it makes, itself first. Throws where a pattern of it cannot be placed by `refs`. */
export function bodiesAt(features: readonly PartFeature[], featureId: string, points: Vec3[], refs: PatternReferences): Vec3[][] {
  const placed = (ids: readonly string[]): Map<string, Vec3[]> => new Map(ids.flatMap((id): [string, Vec3[]][] => {
    const feature = features.find(item => item.id === id);
    if (feature?.kind !== 'pattern') return id === featureId ? [[id, points]] : [];
    const inner = [...placed(feature.sources)];
    if (!inner.length) return [];
    return [...inner, ...patternTransforms(feature.layout, refs).flatMap((matrix, i) =>
      inner.map(([key, at]): [string, Vec3[]] => [`${key}@${i + 1}.${id}`, at.map(point => transformPoint(matrix, point))]))];
  }));
  return [...placed([featureId, ...features.flatMap(item => item.kind === 'pattern' ? [item.id] : [])]).values()];
}

/** Throws when a pattern of `tools` bodies would make more copies than a part can carry. */
export function checkCopies(tools: number, copies: number): void {
  if (tools * copies > MAX_COPIES) throw Error(`A pattern makes at most ${MAX_COPIES} copies in all, and this one makes ${tools * copies}. Copy fewer features or lower the count.`);
}

const axes: Record<WorldAxis, Vec3> = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };

/** The direction of a straight edge with these ends: from the lower to the higher, so it is the
 * same on every rebuild. */
export function edgeDirection(a: Vec3, b: Vec3): Vec3 {
  const axis = [0, 1, 2].find(i => Math.abs(a[i] - b[i]) > 1e-6) ?? 0;
  const [from, to] = a[axis] < b[axis] ? [a, b] : [b, a];
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  return to.map((value, i) => { const part = (value - from[i]) / length; return Math.abs(part) < 1e-9 ? 0 : part; }) as unknown as Vec3;
}
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const transformPoint = (m: Transform, p: Vec3): Vec3 =>
  [0, 4, 8].map(row => m[row] * p[0] + m[row + 1] * p[1] + m[row + 2] * p[2] + m[row + 3]) as unknown as Vec3;

const translation = (by: Vec3): Transform => [1, 0, 0, by[0], 0, 1, 0, by[1], 0, 0, 1, by[2]];

/** A turn of `angle` radians about an axis, right handed. */
function rotation({ point, direction }: Axis, angle: number): Transform {
  const length = Math.hypot(...direction), [x, y, z] = direction.map(value => value / length);
  const c = Math.cos(angle), s = Math.sin(angle), t = 1 - c;
  const rows = [
    [t * x * x + c, t * x * y - s * z, t * x * z + s * y],
    [t * x * y + s * z, t * y * y + c, t * y * z - s * x],
    [t * x * z - s * y, t * y * z + s * x, t * z * z + c],
  ];
  return rows.flatMap((row, i) => [...row, point[i] - row.reduce((sum, value, k) => sum + value * point[k], 0)]);
}

/** Reflection in a plane. */
function reflection({ origin, n }: PlaneFrame): Transform {
  const height = dot(origin, n);
  return [0, 1, 2].flatMap(i => [...[0, 1, 2].map(k => (i === k ? 1 : 0) - 2 * n[i] * n[k]), 2 * height * n[i]]);
}

/** The copies a layout makes, the original left out. Throws what is wrong with it, in words. */
export function patternTransforms(layout: PatternLayout, refs: PatternReferences): Transform[] {
  const whole = (count: number) => {
    if (!Number.isInteger(count) || count < 2 || count > MAX_COPIES) throw Error(`A pattern takes a whole number from 2 to ${MAX_COPIES}, counting the original.`);
    return count;
  };
  if (layout.kind === 'mirror') {
    const plane = refs.mirrorPlane(layout.about);
    if (!plane) throw Error('The plane to mirror about no longer exists.');
    return [reflection(plane)];
  }
  if (layout.kind === 'circular') {
    const count = whole(layout.count);
    const around = typeof layout.around === 'string' ? { point: [0, 0, 0] as Vec3, direction: axes[layout.around] } : refs.cylinderAxis(layout.around);
    if (!around) throw Error('The round face this turns about no longer exists.');
    if (!(layout.angleDeg > 0 && layout.angleDeg <= 360)) throw Error('The angle must be more than 0 and at most 360 degrees.');
    // All the way round, the last copy would land on the original, so the turn is shared by the count.
    const step = layout.angleDeg === 360 ? 360 / count : layout.angleDeg / (count - 1);
    return Array.from({ length: count - 1 }, (_, i) => rotation(around, (i + 1) * step * Math.PI / 180));
  }
  const runs = [layout, ...layout.second ? [layout.second] : []].map(run => {
    const direction = typeof run.along === 'string' ? axes[run.along] : refs.edgeDirection(run.along);
    if (!direction) throw Error('The edge this pattern runs along no longer exists, or is not straight.');
    if (!run.spacingMm) throw Error('Enter a spacing other than zero.');
    return { step: direction.map(value => value * run.spacingMm) as unknown as Vec3, count: whole(run.count) };
  });
  const [first, second = { step: [0, 0, 0] as Vec3, count: 1 }] = runs;
  if (first.count * second.count > MAX_COPIES) throw Error(`A pattern makes at most ${MAX_COPIES} copies.`);
  return Array.from({ length: first.count * second.count - 1 }, (_, index) => {
    const i = (index + 1) % first.count, j = Math.floor((index + 1) / first.count);
    return translation([0, 1, 2].map(axis => first.step[axis] * i + second.step[axis] * j) as unknown as Vec3);
  });
}
