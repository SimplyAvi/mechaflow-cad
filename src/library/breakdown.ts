/* The link between the system tree and the library. A decomposition template marks a
 * node as a standard part of some kind (a joint motor, a bearing) with no size;
 * choosing a library part fills that node and places it in the assembly. */
import data from '../../data/standard-parts.seed.json';
import { MOUNT } from '../layout/mounts';
import { referenceTo, type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type PartDocument, type SystemNode } from '../precision/documents';
import { systemTemplates, type TemplateNode } from '../precision/systemTemplates';
import { pruneWiring } from '../precision/wiring';
import { itemById, LIBRARY_ID, type LibraryItem } from './catalog';
import { insertItem } from './part';

const fitting: Record<string, string[] | undefined> = data.templateItems;

/** The kind of standard part a tree node calls for, if its template marked it as one. */
export function templateItemOf(node: SystemNode): string | null {
  const template = systemTemplates.templates.find(item => item.id === node.origin?.templateId);
  if (!template) return null;
  let nodes: TemplateNode[] = template.nodes, found: TemplateNode | undefined;
  for (const key of node.origin!.nodeKey.split('/')) {
    found = nodes.find(item => item.key === key);
    nodes = found?.children ?? [];
  }
  return found?.item ?? null;
}

/** The library parts that can fill a node of this kind. None for kinds the library lacks. */
export const partsFitting = (templateItem: string): LibraryItem[] => (fitting[templateItem] ?? []).flatMap(id => itemById(id) ?? []);

/** The id of the component a node placed. Library parts are shared between nodes, so for
 * them only this says which copy is whose. */
export const nodeInstanceId = (nodeId: string) => `${nodeId}:instance`;

/** Fill a node with a library part: the node refers to it, and it is placed once under
 * the node's name. Choosing again swaps the part and keeps the placement and demand. */
export function choosePart(assembly: AssemblyDocument, nodeId: string, itemId: string, pinned?: PartDocument): AssemblyDocument {
  const node = assembly.nodes.find(item => item.id === nodeId);
  if (!node?.part) throw Error('That node is no longer a part in this design.');
  const instanceId = nodeInstanceId(nodeId);
  const before = assembly.instances.find(item => item.id === instanceId);
  const next = insertItem({ ...assembly, instances: assembly.instances.filter(item => item.id !== instanceId) }, itemId, 1, pinned);
  const placed = next.instances[next.instances.length - 1];
  const part = next.parts.find(item => item.versionId === placed.reference.versionId)!;
  const instance: AssemblyInstance = {
    ...placed, id: instanceId, name: node.name,
    ...before && { positionMm: before.positionMm, rotationRad: before.rotationRad, grounded: before.grounded, ...before.demand && { demand: before.demand }, ...before.wiringRole && { wiringRole: before.wiringRole },
      // It stands where the old one stood on the layout.
      ...before.metadata[MOUNT] !== undefined && { metadata: { ...placed.metadata, [MOUNT]: before.metadata[MOUNT] } } },
  };
  next.instances[next.instances.length - 1] = instance;
  const filled: SystemNode = { ...node, part: referenceTo(part) };
  next.nodes = next.nodes.map(item => item.id === nodeId ? filled : item);
  // The part the node had goes, unless something else still refers to it.
  const used = new Set([...next.instances.map(item => item.reference.versionId), ...next.nodes.flatMap(item => item.part?.versionId ?? [])]);
  next.parts = next.parts.filter(item => item.versionId !== node.part!.versionId || used.has(item.versionId));
  // A different part does not keep the old one's wires.
  pruneWiring(next);
  // The proposal that added the node adds the chosen part too, so undoing it takes both away.
  next.proposals = next.proposals.map(proposal => !proposal.changes.some(change => change.collection === 'nodes' && change.after?.id === nodeId) ? proposal : {
    ...proposal,
    changes: [
      { collection: 'parts', before: null, after: part },
      { collection: 'nodes', before: null, after: filled },
      { collection: 'instances', before: null, after: instance },
      ...proposal.changes.filter(change => change.collection === 'mates' && !change.before && next.mates.some(mate => mate.id === change.after?.id)),
    ] satisfies AssemblyChange[],
  });
  return next;
}

/** The proposal that added a node's component owns it as it was put down, and the mate a snap made then. */
export const recordPlacement = (assembly: AssemblyDocument, instanceId: string, mateId?: string): AssemblyDocument => {
  const instance = assembly.instances.find(item => item.id === instanceId);
  const mate = mateId && assembly.mates.find(item => item.id === mateId);
  const adds = (change: AssemblyChange) => change.collection === 'instances' && !change.before && change.after?.id === instanceId;
  return !instance ? assembly : {
    ...assembly,
    proposals: assembly.proposals.map(proposal => !proposal.changes.some(adds) ? proposal : {
      ...proposal,
      changes: [
        ...proposal.changes.map((change): AssemblyChange => change.collection === 'instances' && adds(change) ? { ...change, after: instance } : change),
        ...mate ? [{ collection: 'mates', before: null, after: mate } satisfies AssemblyChange] : [],
      ],
    }),
  };
};

/** Nodes marked as standard parts that have no library part yet. */
export const unfilledNodes = (assembly: AssemblyDocument): SystemNode[] => assembly.nodes.filter(node => {
  const source = node.part && assembly.parts.find(part => part.versionId === node.part!.versionId)?.source;
  return source && source.kind === 'library' && source.libraryId !== LIBRARY_ID;
});
