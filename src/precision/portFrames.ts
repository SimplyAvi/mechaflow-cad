/* Where a port is on its part. A port bound to a named face of an extrusion follows that
 * face when the part is resized; any other keeps the frame it was saved with. No kernel
 * here: an extrusion's caps and straight walls are known from its sketch. */
import { faceAxes, fromFaceUV } from '../kernel/references';
import type { KernelFace } from '../kernel/types';
import type { FaceReference, Frame, PartDocument, Port } from './documents';
import type { Vec3 } from './model';
import { facePlane as placedFacePlane, planeFramesOf } from './planes';

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const tidy = (value: number) => Math.round(value * 1e9) / 1e9 || 0;
const tidyVec = (value: Vec3): Vec3 => [tidy(value[0]), tidy(value[1]), tidy(value[2])];
export interface FacePlane { point: Vec3; normal: Vec3 }

/** The plane of an extrusion's cap or straight wall, with its outward normal. */
export const facePlane = (part: PartDocument, face: FaceReference): FacePlane | null => placedFacePlane(part, face, planeFramesOf(part));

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
