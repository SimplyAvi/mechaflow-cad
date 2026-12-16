/* Library items as parts of a design. A library part is pinned to one item version:
 * every copy of it is identical, so an assembly holds one and places it many times.
 *
 * Other features that need a standard part (decomposition templates, recipes) use
 * `libraryPartDocument(itemId)`; its `source` is the link back to the library. */
import {
  identity, insertPart, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type InstanceDemand, type PartDocument,
} from '../precision/documents';
import { featureSize, type Vec3 } from '../precision/model';
import { itemById, LIBRARY_ID, type LibraryItem } from './catalog';

const PLACEMENT_GAP_MM = 15;

export function libraryPartDocument(itemId: string): PartDocument {
  const item = itemById(itemId);
  if (!item) throw Error(`The library has no part “${itemId}”.`);
  const key = `${LIBRARY_ID}:${item.itemId}@${item.version}`;
  const featureId = `${key}:envelope`;
  return {
    kind: 'part', id: `${key}:part`, definitionId: `${LIBRARY_ID}:${item.itemId}`, revision: 1, versionId: `${key}:version`,
    name: item.name, units: 'mm', metadata: {}, origin: [0, 0, 0],
    datumPlanes: (['XY', 'XZ', 'YZ'] as const).map(plane => ({ id: `${key}:${plane}`, name: plane, plane })),
    features: [{ id: featureId, kind: 'imported-primitive', name: 'Library envelope', primitive: structuredClone(item.geometry), metadata: {} }],
    body: { id: `${key}:body`, featureId, color: item.color },
    ports: [], material: null,
    source: { kind: 'library', libraryId: LIBRARY_ID, itemId: item.itemId, version: item.version },
    proposals: [],
  };
}

/** The library item a part was taken from, if this library still holds that version. */
export function itemFor(part: PartDocument): LibraryItem | undefined {
  if (part.source.kind !== 'library' || part.source.libraryId !== LIBRARY_ID) return undefined;
  const item = itemById(part.source.itemId);
  return item?.version === part.source.version ? item : undefined;
}

export interface Placed { instance: AssemblyInstance; part: PartDocument; item?: LibraryItem }
/** Every placement of an off-the-shelf part, with its library item when this library has it. */
export const standardInstances = (assembly: AssemblyDocument): Placed[] => assembly.instances.flatMap(instance => {
  const part = resolvePart(assembly, instance.reference);
  return part.source.kind === 'library' ? [{ instance, part, item: itemFor(part) }] : [];
});

/** How far a part reaches from its origin, roughly, for placing things beside it. */
function reachMm(part: PartDocument): number {
  const feature = part.features.find(item => item.id === part.body?.featureId);
  if (feature?.kind === 'imported-primitive') return Math.max(...featureSize(feature.primitive)) / 2;
  if (feature?.kind !== 'extrude') return 0;
  const sketch = part.features.find(item => item.id === feature.sketchId);
  return sketch?.kind === 'sketch' ? Math.max(feature.depthMm, ...sketch.points.map(point => Math.hypot(...point.uv))) : feature.depthMm;
}

/** A free spot to the right of everything placed so far, resting on the ground plane. */
function freeSpot(assembly: AssemblyDocument, part: PartDocument, item: LibraryItem): Vec3 {
  const right = Math.max(...assembly.instances.map(instance => instance.positionMm[0] + reachMm(resolvePart(assembly, instance.reference))), -PLACEMENT_GAP_MM);
  const lift = item.geometry.kind === 'stack' ? -item.geometry.baseMm : featureSize(item.geometry)[2] / 2;
  const x = assembly.instances.length ? right + PLACEMENT_GAP_MM + reachMm(part) : 0;
  // Never -0, which would not survive saving.
  return [Math.round(x * 10) / 10, 0, lift || 0];
}

/** The assembly with `count` more of an item, each given its own numbered name. */
export function insertItem(assembly: AssemblyDocument, itemId: string, count = 1): AssemblyDocument {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw Error('Insert between 1 and 100 at a time.');
  const item = itemById(itemId)!;
  const part = libraryPartDocument(itemId);
  let next = assembly;
  for (let i = 0; i < count; i++) {
    next = insertPart(next, part, freeSpot(next, part, item));
    const added = next.instances[next.instances.length - 1];
    const same = next.instances.filter(instance => instance.reference.versionId === part.versionId).length;
    if (same > 1) added.name = `${part.name} (${same})`;
  }
  // One step, one new version, however many were placed.
  return { ...next, revision: assembly.revision + 1, versionId: identity() };
}

const revised = (assembly: AssemblyDocument, change: (draft: AssemblyDocument) => void): AssemblyDocument => {
  const next = structuredClone(assembly);
  change(next);
  next.revision++;
  next.versionId = identity();
  return next;
};

/** State, or clear, what the design asks of one placed part. */
export function setDemand(assembly: AssemblyDocument, instanceId: string, demand: InstanceDemand | null): AssemblyDocument {
  return revised(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (demand) instance.demand = demand;
    else delete instance.demand;
  });
}

/** Take one placement out, with any joint or note that named it, and its part when unused. */
export function removeInstance(assembly: AssemblyDocument, instanceId: string): AssemblyDocument {
  return revised(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    draft.instances = draft.instances.filter(item => item.id !== instanceId);
    draft.mates = draft.mates.filter(mate => mate.ends.every(end => end.instanceId !== instanceId));
    draft.relationships = draft.relationships
      .map(item => ({ ...item, instanceIds: item.instanceIds.filter(id => id !== instanceId) }))
      .filter(item => item.instanceIds.length);
    const { versionId } = instance.reference;
    if (!draft.instances.some(item => item.reference.versionId === versionId) && !draft.nodes.some(node => node.part?.versionId === versionId)) {
      draft.parts = draft.parts.filter(part => part.versionId !== instance.reference.versionId);
    }
  });
}
