/* A system tree node and the part it stands for: whether that part has been modeled
 * and where it is placed. None of this is recorded; it is read from the version the
 * node pins, the saved and open part documents, and the assembly's components. */

import { carryMarks } from '../measure/share';
import { nodeInstanceId } from '../library/breakdown';
import { isLibraryPart } from '../library/part';
import {
  referenceTo, sameReference,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type PartDocument, type SystemNode,
} from './documents';

export interface NodeModel {
  /** The version the node pins. */
  pinned: PartDocument;
  /** Filled from the parts library: bought as it is, not modeled. */
  library: boolean;
  /** The latest shape that can be placed: the saved part's, or the pinned one if it was never saved. */
  placeable: PartDocument | null;
  /** The components that stand for this node. */
  instances: AssemblyInstance[];
  /** The part's saved document, if it has one. */
  saved: PartDocument | null;
  /** The part is open with changes that are not saved. */
  unsaved: boolean;
}

export interface PartState {
  saved?: CadDocument;
  /** The part is open with changes that are not saved. */
  unsaved: boolean;
}

/** The components that stand for a part node: a library node's own component, else every
 * component of the part it pins. Empty for a subassembly. */
export function nodeInstances(assembly: AssemblyDocument, node: SystemNode): AssemblyInstance[] {
  const reference = node.part;
  if (!reference) return [];
  const pinned = assembly.parts.find(part => sameReference(referenceTo(part), reference))!;
  return assembly.instances.filter(instance => isLibraryPart(pinned)
    ? instance.id === nodeInstanceId(node.id) : instance.reference.documentId === pinned.id);
}

/** Null for a subassembly, which has no part of its own. */
export function nodeModel(assembly: AssemblyDocument, node: SystemNode, state: (partId: string) => PartState): NodeModel | null {
  const reference = node.part;
  if (!reference) return null;
  const pinned = assembly.parts.find(part => sameReference(referenceTo(part), reference))!;
  const library = isLibraryPart(pinned);
  const { saved: found, unsaved } = library ? { saved: undefined, unsaved: false } : state(pinned.id);
  const saved = found?.kind === 'part' ? found : null;
  const latest = saved ?? pinned;
  return {
    pinned, library, saved, unsaved,
    placeable: latest.body ? latest : null,
    instances: nodeInstances(assembly, node),
  };
}

/** One word on how far a node has come, for its row in the tree. */
export const nodeProgress = (model: NodeModel): 'Placed' | 'Modeled' | undefined =>
  model.instances.length ? 'Placed' : model.placeable && !model.library ? 'Modeled' : undefined;

/** The components pinned to an older version of their part than the saved one, by
 * instance id, each with the version it can move to. A part saved without a solid
 * cannot be placed, so it offers nothing. */
export function newerParts(assembly: AssemblyDocument, saved: CadDocument[]): Map<string, PartDocument> {
  const parts = new Map(saved.flatMap(item => item.kind === 'part' && item.body ? [[item.id, item] as const] : []));
  return new Map(assembly.instances.flatMap(instance => {
    const part = parts.get(instance.reference.documentId);
    return part && part.revision > instance.reference.revision ? [[instance.id, part] as const] : [];
  }));
}

/** Move nodes onto a version of their part, and drop the versions nothing refers to. Edits `draft`. */
export function followPart(draft: AssemblyDocument, part: PartDocument, follows: (node: SystemNode) => boolean): void {
  if (!draft.parts.some(item => sameReference(referenceTo(item), referenceTo(part)))) draft.parts.push(structuredClone(part));
  Object.assign(draft, carryMarks(draft, part));
  for (const node of draft.nodes) if (node.part && follows(node)) node.part = referenceTo(part);
  const used = [...draft.instances.map(instance => instance.reference), ...draft.nodes.flatMap(node => node.part ?? [])];
  draft.parts = draft.parts.filter(item => item.id !== part.id || used.some(reference => sameReference(reference, referenceTo(item))));
}

/** The design whose tree a part belongs to, and the node in it. */
export function designOf(partId: string, documents: CadDocument[]): { design: AssemblyDocument; node: SystemNode } | undefined {
  for (const design of documents) {
    if (design.kind !== 'assembly') continue;
    const node = design.nodes.find(item => item.part?.documentId === partId);
    if (node) return { design, node };
  }
  return undefined;
}
