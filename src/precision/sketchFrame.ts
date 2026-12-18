/* Where a sketch lies in its part: a datum plane, or a flat face of the solid. No kernel
 * here. An extrusion's caps and straight walls are known from its sketch, so most faces
 * are placed without one; the rest come from the kernel's rebuild. */
import { faceAxes } from '../kernel/references';
import type { FaceReference, PartDocument, SketchFeature } from './documents';
import { planeFrames, type SketchPlane, type Vec3 } from './model';
import { closedProfile, type UV } from './profile';
import { profileOf } from './sketchGeometry';

/** U and V run along `u` and `v` from `origin`; `n` is the way the plane faces. */
export interface SketchFrame { origin: Vec3; u: Vec3; v: Vec3; n: Vec3 }
/** A plane through `point` with its outward normal. */
export interface FacePlane { point: Vec3; normal: Vec3 }

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const tidy = (value: number) => Math.round(value * 1e9) / 1e9 || 0;
const tidyVec = (value: Vec3): Vec3 => [tidy(value[0]), tidy(value[1]), tidy(value[2])];
const combine = (u: Vec3, v: Vec3, a: number, b: number): Vec3 => [u[0] * a + v[0] * b, u[1] * a + v[1] * b, u[2] * a + v[2] * b];

export const datumFrame = (plane: SketchPlane): SketchFrame => ({ origin: [0, 0, 0], ...planeFrames[plane] });

/** The frame of a flat face, seen from outside it: U runs to the right and V up, as on a
 * datum plane. Both follow the part's own axes, and the origin is the part's origin dropped
 * onto the face. */
export function faceFrame({ point, normal }: FacePlane): SketchFrame {
  const height = dot(point, normal);
  let { u, v } = faceAxes(normal);
  const handed = (u[1] * v[2] - u[2] * v[1]) * normal[0] + (u[2] * v[0] - u[0] * v[2]) * normal[1] + (u[0] * v[1] - u[1] * v[0]) * normal[2];
  // A hole's axes are mirrored on some faces; a sketch is drawn head-on, so it must not be.
  if (handed < 0) {
    if (Math.abs(normal[2]) > 1 - 1e-9) v = tidyVec([-v[0], -v[1], -v[2]]);
    else u = tidyVec([-u[0], -u[1], -u[2]]);
  }
  return { origin: tidyVec([normal[0] * height, normal[1] * height, normal[2] * height]), u, v, n: normal };
}

/** The point at U, V, `lift` millimetres off the plane. */
export const framePoint = ({ origin, u, v, n }: SketchFrame, [a, b]: UV, lift = 0): Vec3 =>
  [0, 1, 2].map(i => origin[i] + u[i] * a + v[i] * b + n[i] * lift) as unknown as Vec3;

/** The U and V of a point, projected onto the plane. */
export const frameUv = ({ origin, u, v }: SketchFrame, point: Vec3): [number, number] => {
  const from: Vec3 = [point[0] - origin[0], point[1] - origin[1], point[2] - origin[2]];
  return [dot(from, u), dot(from, v)];
};

/** Where a sketch of this part lies. `built` is what the kernel found for sketches on faces.
 * Null while a face only the kernel can place has not been rebuilt, or no longer exists. */
export function sketchFrame(part: PartDocument, sketch: SketchFeature, built?: Record<string, SketchFrame>): SketchFrame | null {
  if (sketch.planeId !== null) {
    const plane = part.datumPlanes.find(item => item.id === sketch.planeId);
    return plane ? datumFrame(plane.plane) : null;
  }
  if (built?.[sketch.id]) return built[sketch.id];
  const plane = sketch.face && facePlane(part, sketch.face, built);
  return plane ? faceFrame(plane) : null;
}

/** The plane of an extrusion's cap or straight wall, with its outward normal. */
export function facePlane(part: PartDocument, face: FaceReference, built?: Record<string, SketchFrame>): FacePlane | null {
  const at = part.features.findIndex(item => item.id === face.featureId);
  const feature = part.features[at];
  if (feature?.kind !== 'extrude') return null;
  const index = part.features.findIndex(item => item.id === feature.sketchId);
  const sketch = part.features[index];
  // A sketch always comes before its feature, so following its own face ends.
  if (sketch?.kind !== 'sketch' || index >= at) return null;
  const frame = sketchFrame({ ...part, features: part.features.slice(0, at) }, sketch, built);
  if (!frame) return null;
  const { u, v, n, origin } = frame;
  // A face split by a later cut is named `end#1`; its pieces share the plane.
  const name = face.face.replace(/#\d+$/, '');
  if (name === 'start') return { point: origin, normal: tidyVec([-n[0], -n[1], -n[2]]) };
  if (name === 'end') return { point: tidyVec(combine(origin, n, 1, feature.depthMm)), normal: n };
  if (!name.startsWith('side:')) return null;
  const outline = profileOf(sketch);
  const edge = outline.entities.find(item => item.id === name.slice('side:'.length));
  if (edge?.kind !== 'line') return null;
  const [a, b] = [edge.start, edge.end].map(id => outline.points.find(point => point.id === id)!.uv);
  const loop = closedProfile(outline).points;
  const area = loop.reduce((sum, [x, y], i) => { const [nx, ny] = loop[(i + 1) % loop.length]; return sum + x * ny - nx * y; }, 0);
  // Walking the loop counterclockwise, outward is to the right.
  const turn = area > 0 ? 1 : -1, length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return {
    point: tidyVec(framePoint(frame, a)),
    normal: tidyVec(combine(u, v, turn * (b[1] - a[1]) / length, -turn * (b[0] - a[0]) / length)),
  };
}
