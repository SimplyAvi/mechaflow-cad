/* Names for faces and edges, and the 2D frame on a planar face. No kernel here,
 * so the renderer and the panels can use these without loading it. */
import type { EdgeReference, FaceReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';

export const faceKey = (face: FaceReference): string => `${face.featureId}/${face.face}`;
/** A face name or key without the numbers later splits gave it, so every piece of a split face shares it. */
export const unsplit = (name: string): string => name.replace(/(#\d+)+$/, '');
/** Whether a face is the `base` face a feature made, as itself or as a pattern's copy of it. */
export const madeBy = (ref: FaceReference, base: string, featureId: string): boolean => {
  const [name, ...copies] = unsplit(ref.face).split('@');
  return name === base && (copies.length ? copies.some(copy => copy.slice(copy.indexOf('.') + 1) === featureId) : ref.featureId === featureId);
};
/** Whether one cut, or one copy of it, made both faces. */
export const sameCopy = (a: FaceReference, b: FaceReference): boolean => {
  const copy = ({ face }: FaceReference) => unsplit(face).split('@').slice(1).join('@');
  return a.featureId === b.featureId && copy(a) === copy(b);
};
export const edgeKey = (edge: EdgeReference): string => `${edge.faces.map(faceKey).sort().join('|')}|${edge.index}`;

/** An edge a hole's position is dimensioned from, and how far off it the hole stands:
 * positive toward the material beside that edge, negative to the other side. */
export interface HeldPosition { edge: EdgeReference; distanceMm: number }
const isHeld = (value: Partial<HeldPosition> | null | undefined): value is HeldPosition =>
  Boolean(value) && Number.isFinite(value!.distanceMm) && Array.isArray(value!.edge?.faces) && Number.isInteger(value!.edge.index);
/** The dimensions that hold a hole, from its metadata: one, recorded by itself, or a list of two. */
export function heldPositions(metadata: Record<string, unknown>): HeldPosition[] {
  const recorded = metadata.holePosition;
  const held = (Array.isArray(recorded) ? recorded : [recorded]) as (Partial<HeldPosition> | undefined)[];
  return held.length <= 2 && held.every(isHeld) ? held : [];
}

/** A straight edge on its face, in U and V: a point of it, and the direction to the material beside it. */
export interface EdgeDatum { start: [number, number]; toward: [number, number] }
const crossing = (a: EdgeDatum, b: EdgeDatum): number => a.toward[0] * b.toward[1] - a.toward[1] * b.toward[0];
export const sameDirection = (a: EdgeDatum, b: EdgeDatum): boolean => Math.abs(crossing(a, b)) < 1e-4;
/** Where a center at `at` goes to stand at its distance from each edge: straight off one, or where
 * two distances meet. Null for two edges that run the same way. */
export function holdCenter(at: readonly [number, number], [first, second]: (EdgeDatum & { distanceMm: number })[]): [number, number] | null {
  const short = ({ start, toward, distanceMm }: typeof first) => distanceMm - (at[0] - start[0]) * toward[0] - (at[1] - start[1]) * toward[1];
  const a = short(first);
  if (!second) return [at[0] + first.toward[0] * a, at[1] + first.toward[1] * a];
  if (sameDirection(first, second)) return null;
  const b = short(second), across = crossing(first, second);
  return [at[0] + (a * second.toward[1] - b * first.toward[1]) / across, at[1] + (b * first.toward[0] - a * second.toward[0]) / across];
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
