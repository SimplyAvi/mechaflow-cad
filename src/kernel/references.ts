/* Names for faces and edges, and the 2D frame on a planar face. No kernel here,
 * so the renderer and the panels can use these without loading it. */
import type { EdgeReference, FaceReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';

export const faceKey = (face: FaceReference): string => `${face.featureId}/${face.face}`;
/** A face name or key without the number a later split gave it, so every piece of a split face shares it. */
export const unsplit = (name: string): string => name.replace(/#\d+$/, '');
export const edgeKey = (edge: EdgeReference): string => `${edge.faces.map(faceKey).sort().join('|')}|${edge.index}`;

/** The edge a hole's position is dimensioned from, and how far off it the hole stands:
 * positive toward the material beside that edge, negative to the other side. */
export interface HeldPosition { edge: EdgeReference; distanceMm: number }
/** The dimension that holds a hole, from its metadata; null when nothing holds it. */
export function heldPosition(metadata: Record<string, unknown>): HeldPosition | null {
  const held = metadata.holePosition as Partial<HeldPosition> | null | undefined;
  return held && typeof held === 'object' && Number.isFinite(held.distanceMm) && Array.isArray(held.edge?.faces) && Number.isInteger(held.edge.index)
    ? held as HeldPosition : null;
}

const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length, a[1] / length, a[2] / length]; };

/** U and V on a planar face. A face parallel to a datum plane uses that plane's
 * axes, so its coordinates are the part's own; a slanted face keeps V uphill. */
export function faceAxes(normal: Vec3): { u: Vec3; v: Vec3 } {
  const axis = [0, 1, 2].find(i => Math.abs(normal[i]) > 1 - 1e-9);
  if (axis === 2) return { u: [1, 0, 0], v: [0, 1, 0] };
  if (axis === 1) return { u: [1, 0, 0], v: [0, 0, 1] };
  if (axis === 0) return { u: [0, 1, 0], v: [0, 0, 1] };
  const u = unit(cross([0, 0, 1], normal));
  return { u, v: cross(normal, u) };
}

/** A point on a face as its U and V, measured from the part origin. */
export function toFaceUV(point: Vec3, normal: Vec3): [number, number] {
  const { u, v } = faceAxes(normal);
  return [dot(point, u), dot(point, v)];
}

/** The point at U, V on the plane with this normal through `through`. */
export function fromFaceUV([a, b]: readonly [number, number], normal: Vec3, through: Vec3): Vec3 {
  const { u, v } = faceAxes(normal);
  const height = dot(through, normal);
  return [0, 1, 2].map(i => u[i] * a + v[i] * b + normal[i] * height) as unknown as Vec3;
}
