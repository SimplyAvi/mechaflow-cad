/* Where each sketch plane sits. No kernel here: a datum plane, a plane offset from one, and a
 * plane through sketch points are worked out directly. A plane on a face or through corners
 * needs the solid, so the kernel places it and hands its frame back. */
import { faceAxes, unsplit } from '../kernel/references';
import type { FaceReference, PartDocument, PartFeature, SketchFeature } from './documents';
import { datumFrame, type PlaneFrame, type Vec3 } from './model';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';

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

/** What a sketch's plane is known by: the plane it names, or the sketch itself when it is on a face. */
export const planeKeyOf = (sketch: Pick<SketchFeature, 'id' | 'planeId'>): string => sketch.planeId ?? sketch.id;

/** The U and V of a point, projected onto the plane. */
export const frameUv = ({ origin, u, v }: PlaneFrame, point: Vec3): [number, number] => [dot(minus(point, origin), u), dot(minus(point, origin), v)];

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

/** The plane of an extrusion's cap or straight wall, with its outward normal, from the planes
 * placed before it. Null for any other face, which only the kernel can place. */
export function facePlane(part: Pick<PartDocument, 'features'>, face: FaceReference, frames: PlaneFrames): { point: Vec3; normal: Vec3 } | null {
  const feature = part.features.find(item => item.id === face.featureId);
  if (feature?.kind !== 'extrude') return null;
  const sketch = part.features.find((item): item is SketchFeature => item.id === feature.sketchId && item.kind === 'sketch');
  const frame = sketch && frames.get(planeKeyOf(sketch));
  if (!sketch || !frame) return null;
  const { u, v, n, origin } = frame;
  // A face split by a later cut is named `end#1`; its pieces share the plane.
  const name = unsplit(face.face);
  if (name === 'start') return { point: origin, normal: tidy(n.map(value => -value)) };
  if (name === 'end') return { point: tidy(framePoint(frame, 0, 0, feature.depthMm)), normal: n };
  if (!name.startsWith('side:')) return null;
  const outline = profileOf(sketch);
  const edge = outline.entities.find(item => item.id === name.slice('side:'.length));
  if (edge?.kind !== 'line') return null;
  const [a, b] = [edge.start, edge.end].map(id => outline.points.find(point => point.id === id)!.uv);
  const loop = closedProfile(outline).points;
  const area = loop.reduce((sum, [x, y], i) => { const [nx, ny] = loop[(i + 1) % loop.length]; return sum + x * ny - nx * y; }, 0);
  // Walking the loop counterclockwise, outward is to the right.
  const turn = area > 0 ? 1 : -1, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const out: [number, number] = [turn * (b[1] - a[1]) / length, -turn * (b[0] - a[0]) / length];
  return { point: tidy(framePoint(frame, ...a)), normal: tidy([0, 1, 2].map(i => u[i] * out[0] + v[i] * out[1])) };
}

/** Every plane of a part that can be placed without its solid, plus any the kernel has already `solved`.
 * A sketch on a face has a plane of its own, under the sketch's id. */
export function planeFramesOf(part: Pick<PartDocument, 'datumPlanes' | 'features'>, solved: Readonly<Record<string, PlaneFrame>> = {}): Map<string, PlaneFrame> {
  const frames = datumFrames(part);
  const sketches = new Map<string, SketchFeature>();
  for (const feature of part.features) {
    if (feature.kind === 'sketch') {
      sketches.set(feature.id, feature);
      if (feature.face) {
        const on = facePlane(part, feature.face, frames);
        const frame = on ? normalFrame(on.normal, on.point) : solved[feature.id];
        if (frame) frames.set(feature.id, frame);
      }
    }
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
        const sketch = sketches.get(item.sketchId), base = sketch && frames.get(planeKeyOf(sketch));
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
export function planeName(part: { datumPlanes: PartDocument['datumPlanes']; features: PartFeature[] }, planeId: string | null): string {
  if (planeId === null) return 'face the sketch is on';
  const datum = part.datumPlanes.find(plane => plane.id === planeId);
  return datum ? `${datum.name} plane` : part.features.find(feature => feature.id === planeId)?.name ?? 'a missing plane';
}
