/* Where each sketch plane sits. No kernel here: a datum plane, a plane offset from one, and a
 * plane through sketch points are worked out directly. A plane on a face or through corners
 * needs the solid, so the kernel places it and hands its frame back. */
import { faceAxes } from '../kernel/references';
import type { PartDocument, PartFeature, SketchFeature } from './documents';
import { datumFrame, type PlaneFrame, type Vec3 } from './model';

export type PlaneFrames = ReadonlyMap<string, PlaneFrame>;

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const minus = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const tidy = (vector: readonly number[]): Vec3 => vector.map(value => Math.abs(value) < 1e-9 ? 0 : value) as unknown as Vec3;

/** A point of a sketch plane in part coordinates. */
export const framePoint = ({ origin, u, v, n }: PlaneFrame, a: number, b: number, lift = 0): Vec3 =>
  [0, 1, 2].map(i => origin[i] + u[i] * a + v[i] * b + n[i] * lift) as unknown as Vec3;

/** The plane with its square drawn over `middle`, so it is seen where the part is. */
export function squareOver(frame: PlaneFrame, middle: Vec3 | null): PlaneFrame {
  if (!middle) return frame;
  const from = minus(middle, frame.origin);
  return { ...frame, at: [dot(from, frame.u), dot(from, frame.v)] };
}

export const offsetFrame = (frame: PlaneFrame, offsetMm: number): PlaneFrame => ({ ...frame, origin: tidy(framePoint(frame, 0, 0, offsetMm)) });

/** The plane with this unit normal through `point`. Its origin is the part's origin dropped onto
 * it, so sketch coordinates line up with the part's own. Looked at from the side its normal
 * points to, U reads rightward and V up. */
export function normalFrame(normal: Vec3, point: Vec3): PlaneFrame {
  const height = dot(point, normal);
  let { u, v } = faceAxes(normal);
  // A face's axes can be left handed, which would draw its sketch mirrored.
  if (dot(cross(u, v), normal) < 0) {
    if (normal[2] < -1 + 1e-9) v = tidy(v.map(value => -value));
    else u = tidy(u.map(value => -value));
  }
  return { origin: tidy(normal.map(value => value * height)), u, v, n: normal };
}

/** The plane through three points. Its normal leans up, else right, else back, whatever order they come in. */
export function pointsFrame(a: Vec3, b: Vec3, c: Vec3): PlaneFrame {
  const raw = cross(minus(b, a), minus(c, a)), length = Math.hypot(...raw);
  if (length < 1e-9 * Math.max(1, Math.hypot(...minus(b, a)) * Math.hypot(...minus(c, a)))) throw Error('The three points are in a straight line. Choose a point off the line through the other two.');
  let normal = tidy(raw.map(value => value / length));
  const leading = [2, 0, 1].map(i => normal[i]).find(value => value !== 0)!;
  if (leading < 0) normal = tidy(normal.map(value => -value));
  return normalFrame(normal, a);
}

export const datumFrames = (part: Pick<PartDocument, 'datumPlanes'>): Map<string, PlaneFrame> =>
  new Map(part.datumPlanes.map(plane => [plane.id, datumFrame(plane.plane)]));

/** Every plane of a part that can be placed without its solid, plus any the kernel has already `solved`. */
export function planeFramesOf(part: Pick<PartDocument, 'datumPlanes' | 'features'>, solved: Readonly<Record<string, PlaneFrame>> = {}): Map<string, PlaneFrame> {
  const frames = datumFrames(part);
  const sketches = new Map<string, SketchFeature>();
  for (const feature of part.features) {
    if (feature.kind === 'sketch') sketches.set(feature.id, feature);
    if (feature.kind !== 'plane') continue;
    const { definition } = feature;
    let frame: PlaneFrame | undefined;
    if (definition.kind === 'offset' && definition.from.kind === 'plane') {
      const base = frames.get(definition.from.planeId);
      // Worked out here first: an earlier rebuild may still hold where the plane used to be.
      if (base) frame = offsetFrame(base, definition.offsetMm);
    } else if (definition.kind === 'points') {
      const points = definition.points.flatMap(item => {
        if (item.kind !== 'sketch-point') return [];
        const sketch = sketches.get(item.sketchId), base = sketch && frames.get(sketch.planeId);
        const uv = sketch?.points.find(point => point.id === item.pointId)?.uv;
        return base && uv ? [framePoint(base, ...uv)] : [];
      });
      // Three points in a line place no plane; the kernel says so on the feature.
      if (points.length === 3) try { frame = pointsFrame(points[0], points[1], points[2]); } catch { /* unplaced */ }
    }
    frame ??= solved[feature.id];
    if (frame) frames.set(feature.id, frame);
  }
  return frames;
}

/** "XY plane", or a plane feature's own name. */
export function planeName(part: { datumPlanes: PartDocument['datumPlanes']; features: PartFeature[] }, planeId: string): string {
  const datum = part.datumPlanes.find(plane => plane.id === planeId);
  return datum ? `${datum.name} plane` : part.features.find(feature => feature.id === planeId)?.name ?? 'a missing plane';
}
