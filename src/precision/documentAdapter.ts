import { Vector3 } from 'three';
import { newPart, resolvePart, type AssemblyDocument, type CadDocument, type PartDocument } from './documents';
import { mateExplosion, poseMatrix } from './mates';
import type { SolidFeature, SolidPart, Vec3 } from './model';
import { needsKernel, partExtent, solidFeature, type Rebuilt } from './partSolid';

export { needsKernel, type Rebuilt };

export function partFromPrimitive(solid: SolidPart): PartDocument {
  if (solid.feature.kind === 'profile-extrusion' || solid.feature.kind === 'mesh') throw Error('A profile is not an imported primitive. Preserve its native feature history.');
  const part = newPart(solid.name);
  const featureId = crypto.randomUUID();
  part.features = [{ id: featureId, name: 'Imported primitive', kind: 'imported-primitive', primitive: structuredClone(solid.feature), metadata: { sourceId: solid.id } }];
  part.body = { id: crypto.randomUUID(), featureId, color: solid.color };
  return part;
}
/** A component's earlier solid, to draw while the kernel builds its part's new version; null for none. */
export type StandIn = (instanceId: string, part: PartDocument) => SolidFeature | null;

/** Presentation projection. Context switching cannot retain assembly instances in a Part projection.
 * A part that needs the kernel is left out until it has been rebuilt: showing it
 * without its cuts would be a different part. Only a component `standIn` answers for is
 * drawn meanwhile, as it was, marked `rebuilding`. */
export function documentSolids(document: CadDocument, rebuilt: Rebuilt = () => null, standIn: StandIn = () => null): SolidPart[] {
  const body = (part: PartDocument, id: string, name: string, feature = solidFeature(part, rebuilt)): SolidPart | null =>
    feature && { id, name, feature, position: [0, 0, 0], rotation: [0, 0, 0], color: part.body!.color, separation: [0, 0, 0] };
  if (document.kind === 'part') {
    const solid = body(document, document.body?.id ?? '', document.name);
    return solid ? [solid] : [];
  }
  const solids = document.instances.flatMap(instance => {
    const part = resolvePart(document, instance.reference);
    const built = body(part, instance.id, instance.name);
    const earlier = !built && part.body ? standIn(instance.id, part) : null;
    const solid = built ?? (earlier && { ...body(part, instance.id, instance.name, earlier)!, rebuilding: true });
    if (!solid && !needsKernel(part)) throw Error('Cannot display an empty referenced part.');
    return solid ? [{ ...solid, position: [...instance.positionMm] as unknown as Vec3, rotation: [...instance.rotationRad] as unknown as Vec3 }] : [];
  });
  // World-axis exploded displacement is disposable. Canonical rigid placement is never changed.
  // It comes from the base solids, so it does not wait for the kernel.
  const separate = document.mates.some(mate => mate.kind !== 'unspecified')
    ? explodeByMates(document) : explodeOffsets(document.instances.map(instance => instance.positionMm));
  const offsets = new Map(document.instances.map((instance, i) => [instance.id, separate[i]]));
  return solids.map(solid => ({ ...solid, separation: offsets.get(solid.id)! }));
}

function explodeByMates(assembly: AssemblyDocument): Vec3[] {
  const extents = assembly.instances.map(instance => partExtent(resolvePart(assembly, instance.reference))!);
  const centers = new Map(assembly.instances.map((instance, i) => {
    const { min, max } = extents[i];
    const middle = new Vector3(...min).add(new Vector3(...max)).multiplyScalar(0.5);
    return [instance.id, middle.applyMatrix4(poseMatrix(instance))];
  }));
  // Far enough to open the joints, in proportion to the parts.
  const largest = Math.max(0, ...extents.map(({ min, max }) => Math.hypot(...max.map((value, i) => value - min[i]))));
  const offsets = mateExplosion(assembly, centers, Math.max(10, largest * 0.4));
  return assembly.instances.map(instance => offsets.get(instance.id) ?? [0, 0, 0]);
}

/** Spread instances by where they sit: lift each height level, push outward from the
 * middle, and stack any that share a placement. */
function explodeOffsets(positions: Vec3[]): Vec3[] {
  const levels = [...new Set(positions.map(position => position[2]))].sort((a, b) => a - b);
  const middle = [0, 1].map(axis => {
    const values = positions.map(position => position[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });
  const stacked = new Map<string, number>();
  return positions.map(([x, y, z]) => {
    const key = `${x},${y},${z}`, above = stacked.get(key) ?? 0;
    stacked.set(key, above + 1);
    return [(x - middle[0]) * 0.4, (y - middle[1]) * 0.4, (levels.indexOf(z) + above) * 20];
  });
}
