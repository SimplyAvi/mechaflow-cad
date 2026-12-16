/* Plates with connectors on them, and assemblies of them, for wiring tests. */
import { editDocument } from '../precision/documentFile';
import { insertPart, newAssembly, newPart, type AssemblyDocument, type PartDocument, type Port } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { extrudeSketch, sketchOf } from '../precision/partAuthoring';
import { facePlane, frameOnFace } from '../precision/portFrames';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';

export interface ConnectorSpec {
  id: string; name?: string; pins: string[]; connector?: string;
  /** A cap of the plate, with U and V from the part origin. Omit `face` for a port with no position. */
  face?: 'start' | 'end'; at?: [number, number];
}

/** A `width` by `height` rectangle on XY, extruded `depth`, with connectors on its caps. */
export function plate(name: string, [width, height, depth]: Vec3, connectors: ConnectorSpec[] = []): PartDocument {
  let part = newPart(name);
  const draft = [[0, 0], [width, height]].reduce(
    (current, uv) => addPoint(current, uv as [number, number], 'rectangle'), newDraft(newSketch(part.datumPlanes[0].id)));
  part = finishSketch(part, draft.sketch);
  part = extrudeSketch(part, sketchOf(part)!.id, depth);
  return editDocument(part, next => {
    next.ports = connectors.map(({ id, name: label, pins, connector, face, at = [width / 2, height / 2] }): Port => {
      const ref = face ? { featureId: next.body!.featureId, face } : null;
      const plane = ref && facePlane(next, ref);
      return {
        id, name: label ?? id, kind: 'electrical', pins, face: ref, ...(connector ? { connector } : {}), metadata: {},
        frame: plane ? frameOnFace({ center: plane.point, normal: plane.normal }, at) : null,
      };
    });
  });
}

/** Each part placed once, named after it, with its part name as the instance identity. */
export function assemblyOf(...placed: [PartDocument, Vec3][]): AssemblyDocument {
  let assembly = newAssembly('Rig');
  for (const [part, position] of placed) assembly = insertPart(assembly, part, position);
  return editDocument(assembly, draft => {
    draft.instances.forEach((instance, i) => { instance.id = placed[i][0].name; instance.grounded = i === 0; });
  });
}
