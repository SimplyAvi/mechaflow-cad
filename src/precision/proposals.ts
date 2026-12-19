/* The review queue's commands. A proposal is a diff against its document; only
 * accepting applies it, and a decision can be taken back while what it added is
 * still as proposed. Each command returns a validated, detached document.
 *
 * Nothing here depends on how a request was captured: anything that writes
 * proposals into a document feeds the same queue. */

import { editFabrication, isFabrication, proposedDecision } from '../fabrication/propose';
import { settleLayout } from '../layout/mounts';
import { editDocument } from './documentFile';
import {
  canonicalJson, identity, newAssembly, newPart,
  type AssemblyChange, type AssemblyDocument, type CadDocument, type PartChange, type PartDocument, type Proposal, type Study,
} from './documents';
import { choicesFor, recipeById, type GivenValues, type RecipeId } from './recipes';

type Change = PartChange | AssemblyChange;
type Item = { id: string; versionId?: string };

export const proposalsOf = (document: CadDocument): Proposal[] => document.proposals as Proposal[];
export const pendingProposals = (document: CadDocument): Proposal[] => proposalsOf(document).filter(item => item.status === 'pending');

const find = (document: CadDocument, id: string): Proposal => {
  const proposal = proposalsOf(document).find(item => item.id === id);
  if (!proposal) throw Error('That proposal is no longer in this document.');
  return proposal;
};

/** Assemblies may pin several versions of a part, so a part is known by its version. */
const keyOf = (collection: Change['collection'], item: Item) => collection === 'parts' ? item.versionId : item.id;
const same = (a: unknown, b: unknown) => canonicalJson(a) === canonicalJson(b);
const CHANGED = 'The document has changed since this was proposed.';

/** Replace `from` with `to`, refusing if the document no longer holds `from`. */
function swap(document: CadDocument, change: Change, from: unknown, to: unknown): void {
  let target = document as unknown as Record<string, unknown>;
  let collection: string = change.collection;
  // A study's loads and fixtures live inside it.
  if (change.collection === 'studyLoads' || change.collection === 'studyFixtures') {
    const study = document.studies?.find(item => item.id === change.studyId) as Study | undefined;
    if (!study) throw Error(CHANGED);
    target = study as unknown as Record<string, unknown>;
    collection = change.collection === 'studyLoads' ? 'loads' : 'fixtures';
  }
  if (collection === 'body') {
    if (!same(target.body, from)) throw Error(from ? CHANGED : 'This part already has a solid.');
    target.body = structuredClone(to);
    return;
  }
  // A part has no process until one is chosen.
  if (collection === 'manufacturing') {
    if (!same(target.manufacturing ?? null, from)) throw Error(CHANGED);
    if (to === null) delete target.manufacturing;
    else target.manufacturing = structuredClone(to);
    return;
  }
  // A part that has none of these yet has no list of them.
  const optional = collection === 'fabrication' || collection === 'decisions';
  const list = (target[collection] ?? (optional ? (target[collection] = []) : undefined)) as Item[];
  const key = keyOf(change.collection, (from ?? to) as Item);
  const index = list.findIndex(item => keyOf(change.collection, item) === key);
  if (from === null) {
    // An assembly holds one copy of a part version, so one that is already there is shared.
    if (index >= 0 && collection === 'parts' && same(list[index], to)) return;
    if (index >= 0) throw Error(CHANGED);
    list.push(structuredClone(to) as Item);
  } else {
    if (index < 0 || !same(list[index], from)) throw Error(CHANGED);
    // A shared part stays while anything else still places it or names it.
    if (to === null && collection === 'parts') {
      const { instances, nodes } = document as AssemblyDocument;
      if (instances.some(item => item.reference.versionId === key) || nodes.some(item => item.part?.versionId === key)) return;
    }
    if (to === null) list.splice(index, 1);
    else list[index] = structuredClone(to) as Item;
  }
  if (optional && !list.length) delete target[collection];
}

type Direction = 'apply' | 'revert' | 'none';

/** Make a proposal's changes in `draft` and set its status. */
function settle(draft: CadDocument, id: string, status: Proposal['status'], direction: Direction): void {
  const proposal = find(draft, id);
  const changes: Change[] = direction === 'revert' ? [...proposal.changes].reverse() : proposal.changes;
  const hadSketch = draft.kind === 'part' && draft.features.some(feature => feature.kind === 'sketch');
  if (direction !== 'none') {
    for (const change of changes) {
      const [from, to] = direction === 'apply' ? [change.before, change.after] : [change.after, change.before];
      swap(draft, change, from, to);
    }
  }
  // A part is extruded from one sketch, so a proposed one cannot join one already there.
  // Cuts add further sketches, which other proposals leave alone.
  const addsSketch = changes.some(change => change.collection === 'features' && !change.before && change.after?.kind === 'sketch');
  if (direction === 'apply' && hadSketch && addsSketch) throw Error('This part already has a sketch.');
  proposal.status = status;
}

const decide = <T extends CadDocument>(document: T, id: string, status: Proposal['status'], direction: Direction): T =>
  editDocument(document, draft => {
    settle(draft, id, status, direction);
    if (draft.kind === 'assembly' && document.kind === 'assembly') settleLayout(draft, document);
  });

export function requirementProblem(document: CadDocument, proposal: Proposal): string | undefined {
  const waiting = proposal.requires.map(id => find(document, id)).find(item => item.status !== 'accepted');
  if (!waiting) return undefined;
  return waiting.status === 'rejected' ? `Needs “${waiting.title}”, which you rejected.` : `Accept “${waiting.title}” first.`;
}

function checkAcceptable(document: CadDocument, id: string): void {
  const proposal = find(document, id);
  if (proposal.status !== 'pending') throw Error('That proposal is already decided.');
  const problem = requirementProblem(document, proposal);
  if (problem) throw Error(problem);
}

/** A tree node can be accepted without the mate its part was snapped with, once what it was snapped to has gone. */
function dropStrandedSnaps(draft: AssemblyDocument, ids: string[]): void {
  const placed = new Set(draft.instances.map(item => item.id));
  for (const proposal of draft.proposals) {
    if (!ids.includes(proposal.id) || !proposal.changes.some(change => change.collection === 'nodes')) continue;
    const stranded = new Set(proposal.changes.flatMap(change =>
      change.collection === 'mates' && !change.before && change.after?.ends.some(end => !placed.has(end.instanceId)) ? change.after.id : []));
    draft.mates = draft.mates.filter(mate => !stranded.has(mate.id));
    proposal.changes = proposal.changes.filter(change => !(change.collection === 'mates' && change.after && stranded.has(change.after.id)));
  }
}

/** Accept several proposals as one change, in the order given. All of them or none. */
export function acceptProposals<T extends CadDocument>(document: T, ids: string[]): T {
  return editDocument(document, draft => {
    for (const id of ids) {
      checkAcceptable(draft, id);
      settle(draft, id, 'accepted', 'apply');
    }
    if (draft.kind === 'assembly' && document.kind === 'assembly') {
      dropStrandedSnaps(draft, ids);
      settleLayout(draft, document);
    }
  });
}

export const acceptProposal = <T extends CadDocument>(document: T, id: string): T => acceptProposals(document, [id]);

export function rejectProposal<T extends CadDocument>(document: T, id: string): T {
  if (find(document, id).status !== 'pending') throw Error('That proposal is already decided.');
  return decide(document, id, 'rejected', 'none');
}

/** What has to be undone before an accepted proposal can be. */
export function dependencyProblem(document: CadDocument, proposal: Proposal): string | undefined {
  const dependent = proposalsOf(document).find(item => item.status === 'accepted' && item.requires.includes(proposal.id));
  return dependent && `Undo “${dependent.title}” first.`;
}

/** Undo a decision: the proposal waits again, and anything it added is removed. */
export function reopenProposal<T extends CadDocument>(document: T, id: string): T {
  const proposal = find(document, id);
  if (proposal.status === 'pending') throw Error('That proposal is not decided yet.');
  if (proposal.status === 'rejected') return decide(document, id, 'pending', 'none');
  const dependent = dependencyProblem(document, proposal);
  if (dependent) throw Error(dependent);
  try {
    return decide(document, id, 'pending', 'revert');
  } catch {
    throw Error('What this added has been changed since, so it cannot be undone here.');
  }
}

const reason = (step: () => unknown): string | undefined => {
  try {
    step();
    return undefined;
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
};
/** Why a pending proposal cannot be accepted now, or a decided one not undone. */
export const blockedReason = (document: CadDocument, proposal: Proposal): string | undefined =>
  reason(() => proposal.status === 'pending' ? acceptProposal(document, proposal.id) : reopenProposal(document, proposal.id));

/** Whether accepting would put something new in the view. Tree nodes and empty parts do not. */
export const addsGeometry = (proposal: Proposal): boolean =>
  proposal.changes.some(change => (change.collection === 'instances' && !change.before) || change.collection === 'features' || change.collection === 'body');

/** The document as it would be with every pending proposal that can be accepted. Never saved. */
export function previewDocument<T extends CadDocument>(document: T): T {
  return pendingProposals(document).reduce((current, proposal) => {
    try {
      return acceptProposal(current, proposal.id);
    } catch {
      return current;
    }
  }, document);
}

/** A blank part or assembly holding what a recipe proposes for it. Nothing is applied. */
export function proposeDocument(recipeId: RecipeId, prompt: string, name: string): CadDocument {
  const recipe = recipeById(recipeId)!;
  const blank: CadDocument = recipe.target === 'part' ? newPart(name) : newAssembly(name);
  const stated = recipe.read(prompt);
  const given: GivenValues = Object.fromEntries(Object.entries(stated).map(([key, value]) => [key, { value, basis: 'stated' as const }]));
  const proposals = recipe.build(blank, identity(), prompt.trim() || null, given);
  return editDocument(blank, draft => { draft.proposals = proposals as typeof draft.proposals; });
}

/** The values of a proposal can be changed only if its recipe is known here. */
export const canEdit = (proposal: Proposal): boolean =>
  proposal.status === 'pending' && proposal.source.parameters.length > 0
  && (isFabrication(proposal) || Boolean(recipeById(proposal.source.recipeId)));

/** The values a parameter can take, where it is one of a list. */
export const parameterOptions = (proposal: Proposal, name: string): string[] | undefined =>
  proposedDecision(proposal)?.options.map(option => option.label) ?? choicesFor(name);

/** Rebuild with the user's new values. Everything still undecided or rejected from the
 * same request is rebuilt with it, so dependent values stay consistent. Accepted
 * proposals are part of the model and are left alone. */
export function editProposal<T extends CadDocument>(document: T, id: string, values: Record<string, number | string>): T {
  const proposal = find(document, id);
  if (!canEdit(proposal)) throw Error('That proposal cannot be edited.');
  if (isFabrication(proposal)) {
    const choice = values.choice;
    return choice === undefined ? document : editFabrication(document as PartDocument, id, String(choice), new Date().toISOString()) as T;
  }
  const recipe = recipeById(proposal.source.recipeId)!;
  const { groupId, prompt } = proposal.source;
  const group = proposalsOf(document).filter(item => item.source.groupId === groupId);
  const given: GivenValues = {};
  for (const { name, value, basis } of group.flatMap(item => item.source.parameters)) {
    if (basis !== 'defaulted') given[name] = { value, basis };
  }
  for (const { name, value } of proposal.source.parameters) {
    if (name in values && values[name] !== value) given[name] = { value: values[name], basis: 'edited' };
  }
  const rebuilt = new Map(recipe.build(document, groupId, prompt, given).map(item => [item.id, item]));
  return editDocument(document, draft => {
    const next = proposalsOf(draft).flatMap(item => {
      if (item.source.groupId !== groupId || item.status === 'accepted') return [item];
      // One the new values no longer call for goes.
      const update = rebuilt.get(item.id);
      return update ? [{ ...update, status: item.status }] : [];
    });
    const known = new Set(proposalsOf(draft).map(item => item.id));
    next.push(...[...rebuilt.values()].filter(item => !known.has(item.id)));
    draft.proposals = next as typeof draft.proposals;
  });
}
