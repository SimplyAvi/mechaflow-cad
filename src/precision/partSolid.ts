import { Vector3 } from 'three';
import type { KernelSolid } from '../kernel/types';
import { isModifier, type PartDocument } from './documents';
import { createGeometry, type SolidFeature, type Vec3 } from './model';
import { planeFramesOf } from './planes';
import { profileOf } from './sketchGeometry';

/** A cut, hole, pattern or blend needs the geometry kernel, and so does placing a plane on the
 * solid; a plain extrusion does not. */
export const needsKernel = (part: PartDocument): boolean => part.features.some(feature => isModifier(feature) || feature.kind === 'plane');
/** The kernel's rebuild of a part, when there is one. */
export type Rebuilt = (part: PartDocument) => { solid: KernelSolid; revision: string } | null;

/** The solid a part's body displays, in part coordinates. Null while it has none, or
 * while its cuts and blends still wait for the kernel. */
export function solidFeature(part: PartDocument, rebuilt: Rebuilt = () => null): SolidFeature | null {
  if (!part.body) return null;
  const exact = rebuilt(part);
  if (exact) return { kind: 'mesh', ...exact, history: { body: part.body, features: part.features } };
  return needsKernel(part) ? null : baseFeature(part);
}

/** The primitive or extrusion before any cut, hole or blend. None of those reaches outside
 * its box, so it is enough to place components, and it needs no kernel. */
export function baseFeature(part: PartDocument): SolidFeature | null {
  if (!part.body) return null;
  const feature = part.features.find(f => f.id === part.body!.featureId);
  if (feature?.kind === 'imported-primitive') return structuredClone(feature.primitive);
  if (feature?.kind !== 'extrude') throw Error('Missing solid-producing feature. No substitute primitive will be displayed.');
  const sketch = part.features.find(f => f.id === feature.sketchId);
  if (sketch?.kind !== 'sketch') throw Error('Extrusion has a missing sketch dependency.');
  // The first extrusion's sketch is on a datum plane or one placed from datum planes and sketches.
  const datum = part.datumPlanes.find(p => p.id === sketch.planeId);
  const plane = datum?.plane ?? planeFramesOf(part).get(sketch.planeId);
  if (!plane) throw Error('Sketch has a missing datum plane.');
  return { kind: 'profile-extrusion', plane, profile: profileOf(sketch), depthMm: feature.depthMm };
}

/** The middle of the part's block, or null before it has one. */
export function partMiddle(part: PartDocument): Vec3 | null {
  try {
    const base = baseFeature(part);
    if (!base) return null;
    const { min, max } = solidExtent(base);
    return [0, 1, 2].map(i => (min[i] + max[i]) / 2) as unknown as Vec3;
  } catch {
    // A part that cannot be built yet says so where its solid should be.
    return null;
  }
}

/** Bounding box and volume centroid of a solid, in part coordinates. */
export function solidExtent(feature: SolidFeature): { min: Vec3; max: Vec3; centroid: Vec3 } {
  const geometry = createGeometry(feature);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const vertex = (i: number, target: Vector3) => target.fromBufferAttribute(position, index ? index.getX(i) : i);
  // Signed tetrahedra against the box middle, so the sum stays well conditioned.
  const middle = min.clone().add(max).multiplyScalar(0.5);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), sum = new Vector3();
  let volume = 0;
  for (let i = 0; i < count; i += 3) {
    vertex(i, a).sub(middle);
    vertex(i + 1, b).sub(middle);
    vertex(i + 2, c).sub(middle);
    const signed = a.dot(new Vector3().crossVectors(b, c)) / 6;
    volume += signed;
    sum.addScaledVector(a.add(b).add(c), signed / 4);
  }
  geometry.dispose();
  const centroid = volume ? sum.divideScalar(volume).add(middle) : middle;
  return { min: min.toArray(), max: max.toArray(), centroid: centroid.toArray() };
}
