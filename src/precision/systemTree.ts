/* Breaks a classified design into its system tree. A template and the recorded
 * requirements become one proposal per node, so nothing exists until it is accepted.
 * Accepting a part node adds an empty part (a standard part is pinned to its library
 * item); no geometry is made and no mates are read or written, so the tree stands on
 * its own beside whatever joins the parts later. */

import { findRequirement, provenanceLabels, requirementText } from '../intent/brief';
import { editDocument } from './documentFile';
import {
  identity, newPart, referenceTo,
  type AssemblyChange, type AssemblyDocument, type CadDocument, type DesignBrief, type Fidelity, type PartDocument,
  type Proposal, type Requirement, type SystemNode,
} from './documents';
import {
  systemTemplateFor, systemTemplates, templateWiringRole, type SystemTemplate, type SystemTemplates, type TemplateNode,
} from './systemTemplates';

export const SYSTEM_TREE_RECIPE = 'system-tree';

export interface DigitChoice { ids: Set<string>; count: number; uncovered: number }

/** Which digits the design has: the ones its sentence names, filled up to the recorded count. */
export function chooseDigits(brief: DesignBrief, digits = systemTemplates.digits): DigitChoice {
  const recorded = brief.requirements.find(requirement => requirement.id === 'digits')?.value;
  const count = typeof recorded === 'number' ? recorded : digits.length;
  const noThumb = /\b(no|without( an?)?) thumb\b/i.test(brief.statement);
  const named = digits.filter(digit => digit.cue.test(brief.statement)).map(digit => digit.id);
  const fingers = digits.map(digit => digit.id).filter(id => id !== 'thumb');
  // A lone digit is a finger unless the sentence says thumb.
  const thumb = !noThumb && (count >= 2 || named.includes('thumb'));
  const order = [...new Set([...(thumb ? ['thumb'] : []), ...fingers.filter(id => named.includes(id)), ...fingers])];
  const ids = new Set(order.slice(0, count));
  return { ids, count, uncovered: Math.max(0, count - ids.size) };
}

export interface PlannedNode {
  /** Keys from the root, such as `hand/index/distal`. */
  path: string;
  parentPath: string | null;
  spec: TemplateNode;
  requirements: Requirement[];
}

/** The template's nodes that apply to this brief, each parent before its children. */
export function planSystemTree(brief: DesignBrief, template: SystemTemplate, data: SystemTemplates = systemTemplates): PlannedNode[] {
  const digits = chooseDigits(brief, data.digits);
  const plan = (nodes: TemplateNode[], parentPath: string | null): PlannedNode[] => nodes.flatMap(spec => {
    if (spec.digit && !digits.ids.has(spec.digit)) return [];
    if (spec.finger && spec.finger > digits.count) return [];
    if (spec.only && !spec.only.includes(brief.templateId ?? '')) return [];
    const path = parentPath ? `${parentPath}/${spec.key}` : spec.key;
    const children = plan(spec.children, path);
    // A group whose every member was left out is left out too.
    if (spec.children.length && !children.length) return [];
    const ids = ['kind', ...spec.requirements, ...(spec.digit || spec.finger ? ['digits'] : [])];
    const requirements = [...new Set(ids)].flatMap(id => findRequirement(brief, id as 'kind') ?? []);
    return [{ path, parentPath, spec, requirements }, ...children];
  });
  return plan(template.nodes, null);
}

const requirementLine = (requirement: Requirement) =>
  `${requirement.label}: ${requirementText(requirement)} (${provenanceLabels[requirement.provenance]})`;

function rationale(planned: PlannedNode, template: SystemTemplate, uncovered: number): string[] {
  const { spec, requirements } = planned;
  const kind = requirements.find(requirement => requirement.id === 'kind');
  const others = requirements.filter(requirement => requirement.id !== 'kind');
  return [
    `From the “${template.label}” template (${template.id}, version ${template.version})${kind ? `, chosen by ${requirementLine(kind)}` : ''}.`,
    ...others.length ? [`Linked requirements: ${others.map(requirementLine).join('; ')}.`] : [],
    ...spec.item ? ['A standard part: bought rather than modeled. No size or supplier is chosen yet.'] : [],
    ...(spec.digit || spec.finger) && uncovered ? [`The template has five ${spec.finger ? 'fingers' : 'digits'}, so ${uncovered} more you asked for ${uncovered === 1 ? 'is' : 'are'} not covered.`] : [],
  ];
}

/** An empty part for a node. A standard one is pinned to its library item. */
function blankPart(nodeId: string, spec: TemplateNode, data: SystemTemplates): PartDocument {
  const part = newPart(spec.name);
  part.id = `${nodeId}:part`;
  part.definitionId = `${nodeId}:definition`;
  part.datumPlanes = part.datumPlanes.map(plane => ({ ...plane, id: `${nodeId}:${plane.plane}` }));
  if (spec.item) part.source = { kind: 'library', libraryId: data.library.id, itemId: spec.item, version: data.library.version };
  return part;
}

export function systemTreeProposals(brief: DesignBrief, groupId: string = identity(), data: SystemTemplates = systemTemplates): Proposal<AssemblyChange>[] {
  const template = data.templates.find(item => brief.templateId != null && item.appliesTo.includes(brief.templateId));
  if (!template) throw Error('There is no part tree template for this kind of design yet.');
  const { uncovered } = chooseDigits(brief, data.digits);
  const idOf = (path: string) => `${groupId}:${path}`;
  return planSystemTree(brief, template, data).map(planned => {
    const { path, parentPath, spec, requirements } = planned;
    const id = idOf(path);
    const part = spec.children.length ? null : blankPart(id, spec, data);
    const wiringRole = templateWiringRole(path);
    const node: SystemNode = {
      id, parentId: parentPath && idOf(parentPath), kind: part ? 'part' : 'subassembly',
      name: spec.name, role: spec.role, fidelity: spec.fidelity, fidelitySource: 'template',
      part: part && referenceTo(part),
      origin: { templateId: template.id, templateVersion: template.version, nodeKey: path, requirementIds: requirements.map(item => item.id) },
      metadata: {},
      ...wiringRole && { wiringRole },
    };
    return {
      id, title: spec.name, status: 'pending', requires: parentPath ? [idOf(parentPath)] : [],
      source: { recipeId: SYSTEM_TREE_RECIPE, recipeVersion: template.version, groupId, prompt: brief.statement || null, parameters: [] },
      rationale: rationale(planned, template, uncovered),
      changes: [
        ...part ? [{ collection: 'parts' as const, before: null, after: part }] : [],
        { collection: 'nodes' as const, before: null, after: node },
      ],
    };
  });
}

/** Why a part tree cannot be proposed for this document, or nothing if it can. */
export function systemTreeProblem(document: CadDocument | undefined): string | undefined {
  if (!document || document.kind !== 'assembly' || !document.brief) return 'Start with New design, so there are requirements to break down.';
  if (!systemTemplateFor(document.brief.templateId)) return 'There is no part tree template for this kind of design yet.';
  if (document.nodes.length || document.proposals.some(item => item.source.recipeId === SYSTEM_TREE_RECIPE)) {
    return 'This design already has its part tree. Review it under Proposals.';
  }
  return undefined;
}

/** The design with a part tree waiting for review. */
export function proposeSystemTree(document: AssemblyDocument): AssemblyDocument {
  const problem = systemTreeProblem(document);
  if (problem) throw Error(problem);
  return editDocument(document, draft => { draft.proposals = [...draft.proposals, ...systemTreeProposals(draft.brief!)]; });
}

export interface TreeEntry {
  node: SystemNode;
  status: Proposal['status'];
  /** The proposal that adds the node, while the document still records one. */
  proposal: Proposal<AssemblyChange> | null;
  /** The library item of a standard part. */
  item: string | null;
}

const addedNode = (proposal: Proposal<AssemblyChange>) =>
  proposal.changes.flatMap(change => change.collection === 'nodes' && change.after ? [change.after] : [])[0];
const addedPart = (proposal: Proposal<AssemblyChange>) =>
  proposal.changes.flatMap(change => change.collection === 'parts' && change.after ? [change.after] : [])[0];
const libraryItem = (part: PartDocument | undefined) => part?.source.kind === 'library' ? part.source.itemId : null;

/** Every node a template proposed, whatever has been decided about it. */
export function proposedTree(document: AssemblyDocument): TreeEntry[] {
  const accepted = new Map(document.nodes.map(node => [node.id, node]));
  return document.proposals.filter(proposal => proposal.source.recipeId === SYSTEM_TREE_RECIPE).flatMap(proposal => {
    const node = addedNode(proposal);
    return node ? [{ node: accepted.get(node.id) ?? node, status: proposal.status, proposal, item: libraryItem(addedPart(proposal)) }] : [];
  });
}

/** The tree as built: the accepted nodes. */
export function builtTree(document: AssemblyDocument): TreeEntry[] {
  const proposals = new Map(document.proposals.flatMap(proposal => {
    const node = proposal.status === 'accepted' ? addedNode(proposal) : undefined;
    return node ? [[node.id, proposal] as const] : [];
  }));
  return document.nodes.map(node => ({
    node, status: 'accepted', proposal: proposals.get(node.id) ?? null,
    item: libraryItem(node.part ? document.parts.find(part => part.versionId === node.part!.versionId) : undefined),
  }));
}

/** The pending proposals that accepting can reach from `rootId` (all of them without one):
 * it and everything below it, leaving out what hangs under a rejected node. */
export function acceptableIds(document: AssemblyDocument, rootId?: string): string[] {
  const reachable = new Set<string>(), within = new Set<string>();
  const ids: string[] = [];
  // Parents are proposed before their children, so one pass is enough.
  for (const { id, status, requires } of document.proposals.filter(item => item.source.recipeId === SYSTEM_TREE_RECIPE)) {
    if (!rootId || id === rootId || requires.some(parent => within.has(parent))) within.add(id);
    const open = status !== 'rejected' && requires.every(parent => reachable.has(parent));
    if (!open) continue;
    reachable.add(id);
    if (status === 'pending' && within.has(id)) ids.push(id);
  }
  return ids;
}

/** Change a node and its copy in the proposal that adds it, so deciding again, or undoing, keeps the change. Edits `draft`. */
function changeNode(draft: AssemblyDocument, nodeId: string, change: (node: SystemNode) => void): void {
  const proposed = draft.proposals.flatMap(proposal => proposal.changes)
    .flatMap(delta => delta.collection === 'nodes' && delta.after ? [delta.after] : []);
  [...draft.nodes, ...proposed].filter(node => node.id === nodeId).forEach(change);
}

export const renameNode = (draft: AssemblyDocument, nodeId: string, name: string): void => changeNode(draft, nodeId, node => { node.name = name; });

/** Set how far a node is meant to be modeled. */
export function setFidelity(document: AssemblyDocument, nodeId: string, fidelity: Fidelity): AssemblyDocument {
  return editDocument(document, draft => {
    changeNode(draft, nodeId, node => {
      node.fidelity = fidelity;
      node.fidelitySource = 'user';
    });
  });
}
