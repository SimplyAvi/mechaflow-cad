/* What can be taken in hand and put into an assembly: a saved part, a library part, or the part chosen
 * for a node of the system tree. Each one builds the assembly with one copy added, wherever it then goes. */
import type { DragEvent } from 'react';
import { choosePart, nodeInstanceId, templateItemOf } from '../library/breakdown';
import { insertItem, insertLibraryPart, isLibraryPart } from '../library/part';
import { insertPart, type AssemblyDocument, type PartDocument } from './documents';
import { followPart } from './nodeParts';

export interface PlaceSource {
  /** What is in hand, for the placement bar. */
  name: string;
  /** How many copies are placed, one after another. */
  count: number;
  /** The placed copy is left unselected, so the tree node it was chosen for stays open. */
  keepsSelection?: boolean;
  /** The Undo step each copy makes. */
  label: string;
  /** What is said when a copy is put into `target`. */
  message: (target: AssemblyDocument) => string;
  build: (target: AssemblyDocument) => { assembly: AssemblyDocument; instanceId: string };
}

const lastAdded = (assembly: AssemblyDocument) => ({ assembly, instanceId: assembly.instances[assembly.instances.length - 1].id });

/** A saved part with one copy added at the origin. The first component is grounded, unless a layout says what is.
 * `nodeId` is the tree node being placed, when the request came from one. */
export function insertComponent(assembly: AssemblyDocument, part: PartDocument, nodeId?: string): { assembly: AssemblyDocument; instanceId: string } {
  // A standard node's component takes the node's id, so choosing a library part later swaps it.
  // A library part only fills the node that asks for it.
  const node = assembly.nodes.find(item => (nodeId ? item.id === nodeId : !isLibraryPart(part))
    && item.part?.documentId === part.id && templateItemOf(item) !== null
    && !assembly.instances.some(instance => instance.id === nodeInstanceId(item.id)));
  const names = new Set(assembly.instances.map(instance => instance.name));
  const base = node?.name ?? part.name;
  let name = base;
  for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
  const inserted = insertPart(assembly, part);
  const instance = inserted.instances[inserted.instances.length - 1];
  instance.name = name;
  if (node) instance.id = nodeInstanceId(node.id);
  instance.grounded = assembly.instances.length === 0 && !assembly.layout;
  // A tree node whose part this is now stands for the version just placed.
  followPart(inserted, part, node => node.part!.documentId === part.id);
  // Saving advances the revision, once, like any other edit.
  return { assembly: { ...inserted, revision: assembly.revision, versionId: assembly.versionId }, instanceId: instance.id };
}

export const savedPartSource = (part: PartDocument, nodeId?: string): PlaceSource => ({
  name: part.name,
  count: 1,
  label: `Insert ${part.name}`,
  message: target => `Inserted ${part.name}${target.instances.length ? '' : ' and anchored it'}.`,
  build: target => insertComponent(target, part, nodeId),
});

/** An item of the standard library; `pinned` is the version the rest of the project uses, when it has one. */
export function libraryItemSource(itemId: string, name: string, count: number, pinned?: PartDocument): PlaceSource {
  if (!Number.isInteger(count) || count < 1 || count > 100) throw Error('Insert between 1 and 100 at a time.');
  return { name, count, label: 'Insert part', message: () => `Inserted ${name}.`, build: target => lastAdded(insertItem(target, itemId, 1, pinned)) };
}

/** A part of the user's own library. */
export const ownPartSource = (part: PartDocument): PlaceSource => ({
  name: part.name,
  count: 1,
  label: 'Insert part',
  message: () => `Inserted ${part.name}.`,
  build: target => lastAdded(insertLibraryPart(target, part)),
});

/** The library part chosen for a node that has no component yet. */
export const nodeChoiceSource = (nodeId: string, nodeName: string, itemId: string, itemName: string, pinned?: PartDocument): PlaceSource => ({
  name: nodeName,
  count: 1,
  label: 'Choose standard part',
  keepsSelection: true,
  message: () => `${itemName} is now the part for ${nodeName}.`,
  build: target => ({ assembly: choosePart(target, nodeId, itemId, pinned), instanceId: nodeInstanceId(nodeId) }),
});

/** What a dragged part puts in the drag's data, so the view takes it and nothing else does. */
export const PART_DRAG = 'application/x-mechaflow-part';

/** Makes an element a part that can be dragged into the view. `onDrag` is told what is being dragged, and null when it ends. */
export const dragsPart = (source: () => PlaceSource, onDrag: (source: PlaceSource | null) => void) => ({
  draggable: true,
  onDragStart: (event: DragEvent) => {
    event.dataTransfer.setData(PART_DRAG, 'part');
    event.dataTransfer.effectAllowed = 'copy' as const;
    onDrag(source());
  },
  onDragEnd: () => onDrag(null),
});
