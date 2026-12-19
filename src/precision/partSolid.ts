import { Vector3 } from 'three';
import type { KernelEvaluation, KernelSolid } from '../kernel/types';
import { referenceGeometry } from '../library/standards';
import { isModifier, isBoss, sketchesUsedBy, type PartDocument, type BossFeature, type SketchFeature } from './documents';
import { createGeometry, type PlaneFrame, type SolidFeature, type Vec3 } from './model';
import { framePoint, planeFramesOf, planeKeyOf } from './planes';
import { closedProfile } from './profile';
import { revolveAxis, revolveSweep } from './revolve';
import { entityPoints, profileEntities, profileOf } from './sketchGeometry';

/** A cut, hole, pattern, blend, thread or standard screw needs the geometry kernel, and so does placing a
 * plane on the solid, a revolve, a loft, a second boss or a sketch on a face; one plain extrusion does not. */
export const needsKernel = (part: PartDocument): boolean => part.features.filter(isBoss).length > 1
  || part.features.some(feature => isModifier(feature) || feature.kind === 'plane' || feature.kind === 'revolve' || feature.kind === 'loft' || feature.kind === 'fastener'
    || (feature.kind === 'sketch' && Boolean(feature.face)));
/** The kernel's rebuild of a part, when there is one: its solid, as far as it got where a feature failed. */
export type Rebuilt = (part: PartDocument) => { solid: KernelSolid; revision: string; failure?: KernelEvaluation['failure'] } | null;

/** The solid a part's body displays, in part coordinates. Null while it has none, or
 * while its cuts and blends still wait for the kernel. */
export function solidFeature(part: PartDocument, rebuilt: Rebuilt = () => null): SolidFeature | null {
  if (!part.body) return null;
  const exact = rebuilt(part);
  if (exact) return { kind: 'mesh', solid: exact.solid, revision: exact.revision, history: { body: part.body, features: part.features } };
  return needsKernel(part) ? null : baseFeature(part);
}

/** The primitive or first extrusion, before anything else changes it. It is enough to place
 * components roughly, and needs no kernel. Null for a part that starts with a revolve or a loft. */
export function baseFeature(part: PartDocument): SolidFeature | null {
  if (!part.body) return null;
  const feature = part.features.find(f => f.id === part.body!.featureId);
  if (feature?.kind === 'imported-primitive') return structuredClone(feature.primitive);
  if (feature?.kind === 'fastener') return referenceGeometry(feature.standard);
  if (feature?.kind === 'revolve' || feature?.kind === 'loft') return null;
  if (feature?.kind !== 'extrude') throw Error('Missing solid-producing feature. No substitute primitive will be displayed.');
  const sketch = part.features.find(f => f.id === feature.sketchId);
  if (sketch?.kind !== 'sketch') throw Error('Extrusion has a missing sketch dependency.');
  // The first extrusion's sketch is on a datum plane or one placed from datum planes and sketches.
  const datum = part.datumPlanes.find(p => p.id === sketch.planeId);
  const plane = datum?.plane ?? planeFramesOf(part).get(planeKeyOf(sketch));
  if (!plane) throw Error('Sketch has a missing datum plane.');
  return { kind: 'profile-extrusion', plane, profile: profileOf(sketch), depthMm: feature.depthMm };
}

/** The middle of the part's block, or null before it has one. */
export function partMiddle(part: PartDocument): Vec3 | null {
  try {
    const box = partExtent(part);
    if (!box) return null;
    const { min, max } = box;
    return [0, 1, 2].map(i => (min[i] + max[i]) / 2) as unknown as Vec3;
  } catch {
    // A part that cannot be built yet says so where its solid should be.
    return null;
  }
}

export interface Extent { min: Vec3; max: Vec3; centroid: Vec3 }

/** The sketches a boss is built from that can be placed without the kernel, each with its plane. */
function placedSketches(part: PartDocument, feature: BossFeature) {
  const frames = planeFramesOf(part);
  return sketchesUsedBy(feature).flatMap(id => {
    const sketch = part.features.find(item => item.id === id);
    const frame = sketch?.kind === 'sketch' ? frames.get(planeKeyOf(sketch)) : null;
    return sketch?.kind === 'sketch' && frame ? [{ sketch, frame }] : [];
  });
}

/** The box one boss reaches, worked out from its sketches. Null when a sketch is on a face
 * only the kernel can place, or when a sketch no longer forms the sweep, such as a profile
 * edited across the axis it turns about. A loft's box is that of its profiles: a smooth blend
 * between them can bulge a little past it. */
export function sweptExtent(part: PartDocument, feature: BossFeature): Extent | null {
  const placed = placedSketches(part, feature);
  if (placed.length !== sketchesUsedBy(feature).length) return null;
  const [{ sketch, frame }] = placed;
  const outline = (item: typeof placed[number], lift = 0) => closedProfile(profileOf(item.sketch)).points.flatMap(uv => [...framePoint(item.frame, ...uv, lift)]);
  let points: ArrayLike<number>;
  try {
    points = feature.kind === 'extrude' ? [...outline(placed[0]), ...outline(placed[0], feature.depthMm)]
      : feature.kind === 'loft' ? placed.flatMap(item => outline(item))
        : revolveSweep(sketch, frame, revolveAxis(sketch, feature.axisId, frame), feature.angleDeg).positions;
  } catch {
    return null;
  }
  return extentOf(points);
}

function extentOf(points: ArrayLike<number>): Extent {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i++) {
    min[i % 3] = Math.min(min[i % 3], points[i]);
    max[i % 3] = Math.max(max[i % 3], points[i]);
  }
  const at = (values: number[]) => values.map(value => Math.round(value * 1e9) / 1e9 || 0) as unknown as Vec3;
  return { min: at(min), max: at(max), centroid: at(min.map((value, i) => (value + max[i]) / 2)) };
}

/** The extent of a part's solid: of the kernel's build when there is one, else worked out
 * from the bosses' sketches. When no boss can be swept, such as a lone revolve whose profile
 * was edited across its axis, the flat extent of their sketches. Null while the part has no solid. */
export function partExtent(part: PartDocument, rebuilt: Rebuilt = () => null): Extent | null {
  const feature = solidFeature(part, rebuilt);
  if (feature) return solidExtent(feature);
  if (!part.body) return null;
  if (!part.features.some(item => item.kind === 'revolve' || item.kind === 'loft') && part.features.filter(isBoss).length < 2) return solidExtent(baseFeature(part)!);
  const bosses = part.features.filter(isBoss);
  const boxes = bosses.flatMap(item => sweptExtent(part, item) ?? []);
  if (boxes.length) return extentOf(boxes.flatMap(box => [...box.min, ...box.max]));
  const outlines = bosses.flatMap(item => sketchOutline(part, item));
  return outlines.length ? extentOf(outlines) : null;
}

const sketchOutline = (part: PartDocument, feature: BossFeature): number[] =>
  placedSketches(part, feature).flatMap(({ sketch, frame }) => flatOutline(sketch, frame));

function flatOutline(sketch: SketchFeature, frame: PlaneFrame): number[] {
  const shape = profileEntities(sketch);
  const used = new Set(shape.flatMap(entityPoints));
  const uvs = sketch.points.filter(point => used.has(point.id)).map(point => point.uv);
  for (const entity of shape) {
    if (entity.kind !== 'circle') continue;
    const center = sketch.points.find(point => point.id === entity.center)?.uv ?? [0, 0];
    uvs.push([center[0] - entity.radius, center[1] - entity.radius], [center[0] + entity.radius, center[1] + entity.radius]);
  }
  return uvs.flatMap(uv => framePoint(frame, ...uv));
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
