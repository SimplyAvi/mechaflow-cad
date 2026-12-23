import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Matrix4, Path, Shape, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { KernelSolid } from '../kernel/types';
import type { FeatureHistory } from './topologyLabels';
import { closedProfile, type ProfileOutline } from './profile';

export type SketchPlane = 'XY' | 'XZ' | 'YZ';
// u cross v = n. XZ extrudes toward -Y, YZ toward +X.
export const planeFrames: Record<SketchPlane, { u: Vec3; v: Vec3; n: Vec3 }> = {
  XY: { u: [1, 0, 0], v: [0, 1, 0], n: [0, 0, 1] },
  XZ: { u: [1, 0, 0], v: [0, 0, 1], n: [0, -1, 0] },
  YZ: { u: [0, 1, 0], v: [0, 0, 1], n: [1, 0, 0] },
};
/** Where a sketch plane sits: its origin, the directions of U and V, and its normal, all in part coordinates. */
export interface PlaneFrame {
  origin: Vec3; u: Vec3; v: Vec3; n: Vec3;
  /** Where the square that stands for the plane is centered, in its own U and V. Sketch coordinates still count from the origin. */
  at?: [number, number];
}
/** How large a plane is drawn. */
export const DATUM_SIZE_MM = 120;
export const datumFrame = (plane: SketchPlane): PlaneFrame => ({ origin: [0, 0, 0], ...planeFrames[plane] });
export const frameOf = (plane: SketchPlane | PlaneFrame): PlaneFrame => typeof plane === 'string' ? datumFrame(plane) : plane;
export function planeMatrix({ origin, u, v, n }: PlaneFrame): Matrix4 {
  return new Matrix4().makeBasis(new Vector3(...u), new Vector3(...v), new Vector3(...n)).setPosition(...origin);
}
/** The transform of the square drawn for a plane. */
export function squareMatrix({ at = [0, 0], ...frame }: PlaneFrame): Matrix4 {
  return planeMatrix(frame).multiply(new Matrix4().makeTranslation(at[0], at[1], 0));
}
export function animationProgress(from: number, to: number, elapsed: number, reduced: boolean): number {
  const t = reduced ? 1 : Math.min(1, Math.max(0, elapsed / 480));
  return t === 1 ? to : from + (to - from) * t * t * (3 - 2 * t);
}

/** Analytic primitive parameters are canonical millimeters, never renderer vertices. */
export type Vec3 = readonly [number, number, number];
/** One prism of a stack. `sizeMm` is a circle's diameter, a hexagon's width across flats
 * or a square's side; `boreMm` is a hole through its centre. A round section with `fromSizeMm` is a
 * cone: that diameter at its lower end, widening to `sizeMm`, as a countersunk head does. */
export interface StackSection { shape: 'circle' | 'hexagon' | 'square'; sizeMm: number; boreMm: number | null; lengthMm: number; fromSizeMm?: number }
export type PrimitiveFeature =
  | { kind: 'extrusion'; plane: SketchPlane; size: Vec3 }
  | { kind: 'box'; size: Vec3 }
  | { kind: 'cylinder'; radius: number; length: number }
  | { kind: 'stack'; baseMm: number; sections: StackSection[] };
/** A disposable document-to-scene projection, never a backend-v1 primitive. */
export type SolidFeature = PrimitiveFeature
  // `plane` is a datum plane's name, or the frame of a plane of the user's own.
  | { kind: 'profile-extrusion'; plane: SketchPlane | PlaneFrame; profile: ProfileOutline; depthMm: number }
  // An exact solid rebuilt by the geometry kernel; `revision` identifies its features.
  | { kind: 'mesh'; revision: string; solid: KernelSolid; history: FeatureHistory };
export interface SolidPart {
  id: string;
  name: string;
  feature: SolidFeature;
  position: Vec3;
  rotation: Vec3; // XYZ Euler radians, applied in XYZ order
  color: string;
  separation: Vec3; // presentation-only exploded displacement
  /** A preview of something proposed: drawn see-through and dashed, never picked. */
  proposed?: boolean;
  /** Drawn see-through, while a sketch is being placed over it. */
  ghost?: boolean;
  /** Riding the cursor and not yet placed: drawn see-through with a solid outline, never picked. */
  carried?: boolean;
  /** The component's earlier solid, shown while the kernel builds its new version: never picked,
   * since its faces and edges may not be the new version's. */
  rebuilding?: boolean;
}

export function assertPositive(...values: number[]): void {
  if (values.some(value => !Number.isFinite(value) || value <= 0 || value > 100000)) {
    throw new Error('Dimensions must be finite, greater than zero, and at most 100,000 mm.');
  }
}

/** The mean area across a section, so that times its length is its volume. */
export function sectionAreaMm2({ shape, sizeMm, boreMm, fromSizeMm }: StackSection): number {
  if (fromSizeMm !== undefined) return Math.PI * (sizeMm ** 2 + sizeMm * fromSizeMm + fromSizeMm ** 2) / 12;
  const outline = shape === 'circle' ? Math.PI * sizeMm ** 2 / 4 : shape === 'hexagon' ? Math.sqrt(3) / 2 * sizeMm ** 2 : sizeMm ** 2;
  return outline - (boreMm ? Math.PI * boreMm ** 2 / 4 : 0);
}

/** The corners of a polygonal section, counterclockwise about its centre. */
export function sectionCorners({ shape, sizeMm }: StackSection): [number, number][] {
  const half = sizeMm / 2;
  if (shape === 'square') return [[-half, -half], [half, -half], [half, half], [-half, half]];
  return Array.from({ length: 6 }, (_, i) => [sizeMm / Math.sqrt(3) * Math.cos(i * Math.PI / 3), sizeMm / Math.sqrt(3) * Math.sin(i * Math.PI / 3)]);
}

function stackGeometry(baseMm: number, sections: StackSection[]): BufferGeometry {
  let z = baseMm;
  const prisms = sections.map(section => {
    assertPositive(section.sizeMm, section.lengthMm);
    if (section.fromSizeMm !== undefined) {
      // Not indexed, as the extruded prisms it is merged with are not.
      const cone = new CylinderGeometry(section.sizeMm / 2, section.fromSizeMm / 2, section.lengthMm, 64).rotateX(Math.PI / 2).translate(0, 0, z + section.lengthMm / 2).toNonIndexed();
      z += section.lengthMm;
      return cone;
    }
    const shape = new Shape();
    if (section.shape === 'circle') shape.absarc(0, 0, section.sizeMm / 2, 0, Math.PI * 2, false);
    else sectionCorners(section).forEach(([x, y], i) => i ? shape.lineTo(x, y) : shape.moveTo(x, y));
    if (section.boreMm) shape.holes.push(new Path().absarc(0, 0, section.boreMm / 2, 0, Math.PI * 2, true));
    const prism = new ExtrudeGeometry(shape, { depth: section.lengthMm, steps: 1, bevelEnabled: false, curveSegments: 32 }).translate(0, 0, z);
    z += section.lengthMm;
    return prism;
  });
  const merged = mergeGeometries(prisms);
  prisms.forEach(prism => prism.dispose());
  return merged;
}

export function createGeometry(feature: SolidFeature): BufferGeometry {
  if (feature.kind === 'profile-extrusion') {
    assertPositive(feature.depthMm);
    const profile = closedProfile(feature.profile), shape = new Shape();
    const trace = (path: Path, points: readonly (readonly [number, number])[]) => {
      points.forEach(([u, v], i) => i === 0 ? path.moveTo(u, v) : path.lineTo(u, v));
      path.closePath();
      return path;
    };
    trace(shape, profile.points);
    shape.holes = profile.holes.map(hole => trace(new Path(), hole));
    // One closed, capped prism. Arcs use bounded chord samples, not a box surrogate.
    return new ExtrudeGeometry(shape, { depth: feature.depthMm, steps: 1, bevelEnabled: false }).applyMatrix4(planeMatrix(frameOf(feature.plane)));
  }
  if (feature.kind === 'mesh') {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(feature.solid.positions.slice(), 3));
    geometry.setAttribute('normal', new BufferAttribute(feature.solid.normals.slice(), 3));
    geometry.setIndex(new BufferAttribute(feature.solid.indices.slice(), 1));
    return geometry;
  }
  if (feature.kind === 'stack') return stackGeometry(feature.baseMm, feature.sections);
  if (feature.kind !== 'cylinder') {
    assertPositive(...feature.size);
    const geometry = new BoxGeometry(...feature.size);
    // Exact rectangle extrusion, no bevel; first sketch corner is the local origin.
    if (feature.kind === 'extrusion') geometry.translate(feature.size[0] / 2, feature.size[1] / 2, feature.size[2] / 2).applyMatrix4(planeMatrix(datumFrame(feature.plane)));
    return geometry;
  }
  assertPositive(feature.radius, feature.length);
  // Three cylinders are Y-aligned. The kernel primitive is explicitly Z-aligned.
  return new CylinderGeometry(feature.radius, feature.radius, feature.length, 64).rotateX(Math.PI / 2);
}

export function volumeMm3(feature: SolidFeature): number {
  if (feature.kind === 'profile-extrusion') {
    assertPositive(feature.depthMm);
    return closedProfile(feature.profile).areaMm2 * feature.depthMm;
  }
  if (feature.kind === 'mesh') return feature.solid.volumeMm3;
  if (feature.kind === 'stack') return feature.sections.reduce((total, section) => total + sectionAreaMm2(section) * section.lengthMm, 0);
  if (feature.kind !== 'cylinder') {
    assertPositive(...feature.size);
    return feature.size[0] * feature.size[1] * feature.size[2];
  }
  assertPositive(feature.radius, feature.length);
  return Math.PI * feature.radius ** 2 * feature.length;
}

export function featureSize(feature: SolidFeature): Vec3 {
  if (feature.kind === 'profile-extrusion') {
    const { bounds: [min, max] } = closedProfile(feature.profile);
    return [max[0] - min[0], max[1] - min[1], feature.depthMm];
  }
  if (feature.kind === 'mesh') {
    const [min, max] = feature.solid.bounds;
    return [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  }
  if (feature.kind === 'stack') {
    // A hexagon is drawn with two corners on the X axis, so X is its width across corners.
    const across = (section: StackSection, axis: 0 | 1) => section.shape === 'hexagon' && axis === 0 ? section.sizeMm * 2 / Math.sqrt(3) : section.sizeMm;
    return [Math.max(...feature.sections.map(s => across(s, 0))), Math.max(...feature.sections.map(s => across(s, 1))), feature.sections.reduce((sum, s) => sum + s.lengthMm, 0)];
  }
  return feature.kind !== 'cylinder' ? feature.size : [feature.radius * 2, feature.radius * 2, feature.length];
}

export function displayPosition(part: SolidPart, progress: number): Vec3 {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) throw new Error('Invalid explode progress.');
  // Explicit endpoints guarantee exact restore, with no accumulated matrix drift.
  if (progress === 0) return [...part.position];
  return part.position.map((value, i) => value + part.separation[i] * progress) as unknown as Vec3;
}
