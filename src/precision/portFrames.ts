/* Where a port is on its part. A port bound to a named face of an extrusion follows that
 * face when the part is resized; any other keeps the frame it was saved with. No kernel
 * here: an extrusion's caps and straight walls are known from its sketch. */
import { faceAxes, fromFaceUV, unsplit } from '../kernel/references';
import type { KernelFace } from '../kernel/types';
import type { FaceReference, Frame, PartDocument, Port } from './documents';
import type { Vec3 } from './model';
import { framePoint, planeFramesOf } from './planes';
import { closedProfile } from './profile';
import { profileOf } from './sketchGeometry';

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const tidy = (value: number) => Math.round(value * 1e9) / 1e9 || 0;
const tidyVec = (value: Vec3): Vec3 => [tidy(value[0]), tidy(value[1]), tidy(value[2])];
const combine = (u: Vec3, v: Vec3, a: number, b: number): Vec3 => [u[0] * a + v[0] * b, u[1] * a + v[1] * b, u[2] * a + v[2] * b];

export interface FacePlane { point: Vec3; normal: Vec3 }

/** The plane of an extrusion's cap or straight wall, with its outward normal. */
export function facePlane(part: PartDocument, face: FaceReference): FacePlane | null {
  const feature = part.features.find(item => item.id === face.featureId);
  if (feature?.kind !== 'extrude') return null;
  const sketch = part.features.find(item => item.id === feature.sketchId);
  if (sketch?.kind !== 'sketch') return null;
  const frame = planeFramesOf(part).get(sketch.planeId);
  if (!frame) return null;
  const { u, v, n } = frame;
  // A face split by a later cut is named `end#1`; its pieces share the plane.
  const name = unsplit(face.face);
  if (name === 'start') return { point: tidyVec(frame.origin), normal: tidyVec([-n[0], -n[1], -n[2]]) };
  if (name === 'end') return { point: tidyVec(framePoint(frame, 0, 0, feature.depthMm)), normal: n };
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
    point: tidyVec(framePoint(frame, a[0], a[1])),
    normal: tidyVec(combine(u, v, turn * (b[1] - a[1]) / length, -turn * (b[0] - a[0]) / length)),
  };
}

/** The port's frame in part coordinates, or null while it has not been placed. */
export function portFrame(part: PartDocument, port: Port): Frame | null {
  if (!port.frame) return null;
  const plane = port.face && facePlane(part, port.face);
  if (!plane) return port.frame;
  const { originMm } = port.frame;
  const off = dot([originMm[0] - plane.point[0], originMm[1] - plane.point[1], originMm[2] - plane.point[2]], plane.normal);
  return {
    originMm: tidyVec([originMm[0] - plane.normal[0] * off, originMm[1] - plane.normal[1] * off, originMm[2] - plane.normal[2] * off]),
    zAxis: plane.normal,
    xAxis: tidyVec(faceAxes(plane.normal).u),
  };
}

/** A connector frame at U, V on a face, pointing out of it. */
export function frameOnFace(face: Pick<KernelFace, 'center' | 'normal'>, at: readonly [number, number]): Frame {
  if (!face.normal) throw Error('A connector needs a flat face.');
  return { originMm: tidyVec(fromFaceUV(at, face.normal, face.center)), zAxis: tidyVec(face.normal), xAxis: tidyVec(faceAxes(face.normal).u) };
}
