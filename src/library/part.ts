/* Library items as parts of a design. A library part is pinned to one item version:
 * every copy of it is identical, so an assembly holds one and places it many times.
 *
 * Other features that need a standard part (decomposition templates, recipes) use
 * `libraryPartDocument(itemId)`; its `source` is the link back to the library. */
import {
  identity, insertPart, isBought, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type InstanceDemand, type ShearPlane, type PartDocument,
  USER_LIBRARY_ID, isBoss } from '../precision/documents';
import { partExtent } from '../precision/partSolid';
import { featureSize } from '../precision/model';
import { systemTemplates } from '../precision/systemTemplates';
import { LIBRARY_ID, type LibraryItem } from './catalog';
import { LOADS_FROM, LOADS_SCREW } from './loadMark';
import { compareVersions, partFromRecord, standardRecord } from './records';
import { itemFor, sharedView, type LibraryView } from './view';

export function libraryPartDocument(itemId: string): PartDocument {
  const record = standardRecord(itemId);
  if (!record) throw Error(`The library has no part “${itemId}”.`);
  return partFromRecord(record);
}

/** Whether a part was taken from a part library, standard or your own, at whatever
 * version. It is used as it is: editing it would leave the version it names. */
export const isLibraryPart = (part: PartDocument): boolean =>
  part.source.kind === 'library' && (part.source.libraryId === LIBRARY_ID || part.source.libraryId === USER_LIBRARY_ID);

/** A bought part a system tree template asks for, with no library item chosen for it. */
export const isUnchosen = (part: PartDocument): boolean => part.source.kind === 'library' && part.source.libraryId === systemTemplates.library.id;

export interface Placed { instance: AssemblyInstance; part: PartDocument; item?: LibraryItem }
/** Every placement of an off-the-shelf part, with its library item when its pinned version is known. */
export const standardInstances = (assembly: AssemblyDocument, view: LibraryView = sharedView): Placed[] => assembly.instances.flatMap(instance => {
  const part = resolvePart(assembly, instance.reference);
  return isBought(part) ? [{ instance, part, item: itemFor(part, view) }] : [];
});

/** The extent of a part that one sketch and depth do not describe: one with a revolve, a loft or several bosses. */
const builtExtent = (part: PartDocument) => part.features.some(item => item.kind === 'revolve' || item.kind === 'loft') || part.features.filter(isBoss).length > 1
  ? partExtent(part) : null;

/** How far to raise a part so that it rests on the ground plane. */
function liftMm(part: PartDocument): number {
  const extent = builtExtent(part);
  if (extent) return Math.max(0, -extent.min[2]);
  const feature = part.features.find(item => item.id === part.body?.featureId);
  if (feature?.kind !== 'imported-primitive') return 0;
  return feature.primitive.kind === 'stack' ? -feature.primitive.baseMm : featureSize(feature.primitive)[2] / 2;
}

/** The assembly with `count` more of one library part, each given its own numbered name. Each stands at the
 * origin, resting on the floor; where a part goes in the view is chosen by placing it. */
export function insertLibraryPart(assembly: AssemblyDocument, part: PartDocument, count = 1): AssemblyDocument {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw Error('Insert between 1 and 100 at a time.');
  let next = assembly;
  for (let i = 0; i < count; i++) {
    next = insertPart(next, part, [0, 0, liftMm(part) || 0]);
    const added = next.instances[next.instances.length - 1];
    added.grounded = next.instances.length === 1 && !next.layout;
    const same = next.instances.filter(instance => instance.reference.versionId === part.versionId).length;
    if (same > 1) added.name = `${part.name} (${same})`;
  }
  // One step, one new version, however many were placed.
  return { ...next, revision: assembly.revision + 1, versionId: identity() };
}

/** The version of a library item this assembly already pins, the newest if it holds several. */
export function pinnedPart(assembly: AssemblyDocument, libraryId: string, itemId: string): PartDocument | undefined {
  const held = assembly.parts.filter(part => part.source.kind === 'library' && part.source.libraryId === libraryId && part.source.itemId === itemId);
  const version = (part: PartDocument) => part.source.kind === 'library' ? part.source.version : '';
  return held.sort((a, b) => compareVersions(version(b), version(a)))[0];
}

/** Insert a standard item. An assembly that already holds it keeps to that version;
 * `pinned` is the version the rest of the project uses, when it has one. */
export function insertItem(assembly: AssemblyDocument, itemId: string, count = 1, pinned?: PartDocument): AssemblyDocument {
  return insertLibraryPart(assembly, pinnedPart(assembly, LIBRARY_ID, itemId) ?? pinned ?? libraryPartDocument(itemId), count);
}

const revised = (assembly: AssemblyDocument, change: (draft: AssemblyDocument) => void): AssemblyDocument => {
  const next = structuredClone(assembly);
  change(next);
  next.revision++;
  next.versionId = identity();
  return next;
};

/** State, or clear, what the design asks of one placed part. */
/** How a screw is cut across, where that differs from what its joint shows. */
export function setShearPlane(assembly: AssemblyDocument, instanceId: string, shearPlane: ShearPlane | null): AssemblyDocument {
  return revised(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (shearPlane) instance.shearPlane = shearPlane;
    else delete instance.shearPlane;
  });
}

export function setDemand(assembly: AssemblyDocument, instanceId: string, demand: InstanceDemand | null): AssemblyDocument {
  return revised(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (demand) instance.demand = demand;
    else delete instance.demand;
    // What is stated by hand is the user's, whatever it replaces.
    delete instance.metadata[LOADS_FROM];
    delete instance.metadata[LOADS_SCREW];
  });
}
