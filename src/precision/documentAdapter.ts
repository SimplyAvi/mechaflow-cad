import { newPart, resolvePart, type CadDocument, type PartDocument } from './documents';
import type { SolidPart, Vec3 } from './model';

export function partFromPrimitive(solid: SolidPart): PartDocument {
  if (solid.feature.kind === 'profile-extrusion') throw Error('A profile is not an imported primitive. Preserve its native feature history.');
  const part = newPart(solid.name);
  const featureId = crypto.randomUUID();
  part.features = [{ id: featureId, name: 'Imported primitive', kind: 'imported-primitive', primitive: structuredClone(solid.feature), metadata: { sourceId: solid.id } }];
  part.body = { id: crypto.randomUUID(), featureId, color: solid.color };
  return part;
}
/** Presentation projection. Context switching cannot retain assembly instances in a Part projection. */
export function documentSolids(document: CadDocument): SolidPart[] {
  const body = (part: PartDocument, id: string, name: string): SolidPart | null => {
    if (!part.body) return null;
    const feature = part.features.find(f => f.id === part.body!.featureId);
    let projected: SolidPart['feature'];
    if (feature?.kind === 'imported-primitive') projected = structuredClone(feature.primitive);
    else if (feature?.kind === 'extrude') {
      const sketch = part.features.find(f => f.id === feature.sketchId);
      if (sketch?.kind !== 'sketch') throw Error('Extrusion has a missing sketch dependency.');
      const plane = part.datumPlanes.find(p => p.id === sketch.planeId);
      if (!plane) throw Error('Sketch has a missing datum plane.');
      const { points, entities } = structuredClone(sketch);
      projected = { kind: 'profile-extrusion', plane: plane.plane, profile: { points, entities }, depthMm: feature.depthMm };
    } else throw Error('Missing solid-producing feature. No substitute primitive will be displayed.');
    return { id, name, feature: projected, position: [0, 0, 0], rotation: [0, 0, 0], color: part.body.color, separation: [0, 0, 0] };
  };
  if (document.kind === 'part') {
    const solid = body(document, document.body?.id ?? '', document.name);
    return solid ? [solid] : [];
  }
  const separate = explodeOffsets(document.instances.map(instance => instance.positionMm));
  return document.instances.map((instance, index) => {
    const solid = body(resolvePart(document, instance.reference), instance.id, instance.name);
    if (!solid) throw Error('Cannot display an empty referenced part.');
    // World-axis exploded displacement is disposable. Canonical rigid placement is never changed.
    return { ...solid, position: [...instance.positionMm], rotation: [...instance.rotationRad], separation: separate[index] };
  });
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
