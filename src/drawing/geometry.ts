/* What the geometry kernel hands to a drawing: the projected views of one solid and the
 * surfaces its dimensions come from. Plain data, so it can cross the worker boundary.
 * Lengths are millimetres. */
import type { FaceReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';

export type Point2 = readonly [number, number];
/** A projected edge. An arc runs counterclockwise from `start` through `sweep` radians;
 * a sweep of a full turn is a circle. */
export type Curve =
  | { kind: 'line'; a: Point2; b: Point2 }
  | { kind: 'arc'; c: Point2; r: number; start: number; sweep: number }
  | { kind: 'polyline'; points: Point2[] };

/** A view direction. A point shows at (p·right, p·up); `toViewer` comes out of the sheet. */
export interface ViewBasis { right: Vec3; up: Vec3; toViewer: Vec3 }

export type OrthoView = 'front' | 'top' | 'left' | 'right';
export type ViewName = OrthoView | 'iso';

export interface ProjectedView {
  basis: ViewBasis;
  visible: Curve[];
  /** Tangent edges, drawn thin. */
  smooth: Curve[];
  hidden: Curve[];
}

export interface SectionView extends ViewBasis {
  /** Which in-plane axis of the front view the cutting plane is normal to. */
  across: 'up' | 'right';
  /** Where the plane sits along that axis. */
  offsetMm: number;
  visible: Curve[];
  /** The boundaries of the cut faces, to be hatched even-odd. */
  cut: Curve[];
}

/** `mid` is a point on the surface, for a leader to point at. */
export type DrawingSurface = { ref: FaceReference; mid: Vec3 } & (
  | { kind: 'plane'; normal: Vec3; offset: number; vertices: Vec3[] }
  | { kind: 'cylinder'; axis: Vec3; point: Vec3; radius: number; from: number; to: number; sweep: number; concave: boolean }
  | { kind: 'other'; surface: string });

export interface DrawingGeometry {
  surfaces: DrawingSurface[];
  bounds: [Vec3, Vec3];
  views: Record<ViewName, ProjectedView>;
  /** Null when the part has nothing inside to show. */
  section: SectionView | null;
}

export const dot3 = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross3 = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit3 = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length, a[1] / length, a[2] / length]; };
const negate = (a: Vec3): Vec3 => [a[0] ? -a[0] : 0, a[1] ? -a[1] : 0, a[2] ? -a[2] : 0];
export const axisVector = (axis: number, sign = 1): Vec3 => [axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0];
/** The world axis a unit vector runs along, or -1. */
export const axisOf = (vector: Vec3): number => vector.findIndex(value => Math.abs(value) > 1 - 1e-6);

/** The front view looking along each world axis: down on the part for Z. */
const fronts: ViewBasis[] = [
  { right: [0, 1, 0], up: [0, 0, 1], toViewer: [1, 0, 0] },
  { right: [1, 0, 0], up: [0, 0, 1], toViewer: [0, -1, 0] },
  { right: [1, 0, 0], up: [0, 1, 0], toViewer: [0, 0, 1] },
];

/** The views around a front view. Where each goes on the sheet depends on the projection
 * convention; which way it looks does not. */
export function viewBases(principal: number): Record<ViewName, ViewBasis> {
  const front = fronts[principal];
  return {
    front,
    top: { right: front.right, up: negate(front.toViewer), toViewer: front.up },
    left: { right: front.toViewer, up: front.up, toViewer: negate(front.right) },
    right: { right: negate(front.toViewer), up: front.up, toViewer: front.right },
    iso: { right: unit3([1, 1, 0]), up: unit3([-1, 1, 2]), toViewer: unit3([1, -1, 1]) },
  };
}
