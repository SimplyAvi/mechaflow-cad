/* Recommendations as proposals in the part's review queue. Each one makes one choice on
 * the part and records the decision behind it, so accepting it does both and undoing it
 * takes both back. The process comes first: the steps that follow from it wait for it. */

import { editDocument } from '../precision/documentFile';
import {
  identity, type CadDocument, type Decision, type DecisionBasis, type FabricationAspect, type FabricationStep, type PartChange,
  type PartDocument, type ProcessId, type Proposal,
} from '../precision/documents';
import { decisionsOf, fingerprint } from '../precision/decisions';
import { setProcess } from '../precision/printing';
import { labelValues, segmentNames } from './label';
import { catalogProcessOf, factsFor, recommend, type FabricationFacts, type Recommendation } from './recommend';

export const FABRICATION_RECIPE = 'fabrication';
const RECIPE_VERSION = 1;

export const isFabrication = (proposal: Proposal<unknown>): boolean => proposal.source.recipeId === FABRICATION_RECIPE;

/** The decision record a fabrication proposal would make. */
export const proposedDecision = (proposal: Proposal<unknown>): Decision | undefined => !isFabrication(proposal) ? undefined
  : (proposal.changes as PartChange[]).flatMap(change => change.collection === 'decisions' && change.after ? [change.after] : [])[0];

/** The user's own picks, in place of what would be recommended. */
type Overrides = Partial<Record<FabricationAspect, string>>;

const questions: Record<FabricationAspect, (name: string) => string> = {
  process: name => `How should ${name} be formed?`,
  'heat-treatment': name => `Should ${name} be heat treated?`,
  finish: name => `What finish should ${name} get?`,
  marking: name => `How should ${name} be marked?`,
};

/** “Finish: Anodize, Type II”. A choice to do nothing already says what it is about. */
const titleOf = (aspect: FabricationAspect, choice: string, label: string): string =>
  choice === 'none' || choice === 'as-made' ? label : `${segmentNames[aspect]}: ${label}`;

const decisionId = (aspect: FabricationAspect) => `fabrication-${aspect}`;

interface Built { proposals: Proposal<PartChange>[]; problem?: string }

function build(part: PartDocument, facts: FabricationFacts, groupId: string, overrides: Overrides, at: string): Built {
  const advice = recommend(part, facts);
  if (advice.problem) return { proposals: [], problem: advice.problem };
  const { processAdvice } = advice;
  const wanted = overrides.process;
  const process = processAdvice && wanted && processAdvice.options.some(option => option.id === wanted) ? wanted : processAdvice?.chosen;
  // The part as it would be once its process is accepted; the later steps follow from that.
  const forming = process ? setProcess(part, process as ProcessId) : part;
  const steps = process && process !== processAdvice!.chosen ? recommend(forming, facts).steps : advice.steps;
  const processId = `${groupId}-process`;

  const proposals = [...processAdvice ? [processAdvice] : [], ...steps].flatMap((found: Recommendation): Proposal<PartChange>[] => {
    const { aspect, options } = found;
    const chosen = options.some(option => option.id === overrides[aspect]) ? overrides[aspect]! : found.chosen;
    const inputs = fingerprint([found.chosen, found.basis, options, part.material?.materialId ?? null]);
    const current = labelValues(part)[aspect] ?? null;
    const earlier = decisionsOf(part).find(item => item.id === decisionId(aspect));
    // Already decided, and nothing the recommendation reads has changed since.
    if (current !== null && earlier?.chosenId === current && earlier.inputs === inputs) return [];

    const nameOf = (id: string) => options.find(option => option.id === id)!.label;
    const overridden = chosen !== found.chosen;
    const reason = overridden ? `You chose this in place of “${nameOf(found.chosen)}”, which was recommended: ${found.why}` : found.why;
    const basis: DecisionBasis[] = overridden
      ? [{ kind: 'your-choice', text: 'The sources behind the recommendation do not support this one.', source: null }]
      : found.basis;
    const assumed = labelValues(forming).process;
    const decision: Decision = {
      id: decisionId(aspect), kind: 'fabrication', aspect, question: questions[aspect](part.name), instanceId: null, subject: part.name,
      parameter: null,
      options: options.map(option => ({
        id: option.id, label: option.label, material: part.material ? { ...part.material } : null,
        process: catalogProcessOf(aspect === 'process' ? option.id : assumed), valueMm: null, metrics: [],
        rejectedReason: option.id === chosen ? null : option.id === found.chosen
          ? `Recommended, but you chose “${nameOf(chosen)}” instead.` : option.whyNot,
      })),
      chosenId: chosen, reason, requirements: [], references: overridden ? [] : found.standards, inputs, basis,
      author: overridden ? 'user' : 'automation',
      history: [...earlier?.history ?? [], { at, chosen: nameOf(chosen), reason, author: overridden ? 'user' : 'automation' }],
      metadata: { recommended: found.chosen, facts: { ...facts } },
    };
    const setting: PartChange = aspect === 'process'
      ? { collection: 'manufacturing', before: part.manufacturing ?? null, after: forming.manufacturing! }
      : {
        collection: 'fabrication', before: part.fabrication?.find(step => step.id === aspect) ?? null,
        after: { id: aspect, choice: chosen } satisfies FabricationStep,
      };
    return [{
      id: `${groupId}-${aspect}`, title: titleOf(aspect, chosen, nameOf(chosen)), status: 'pending',
      source: {
        recipeId: FABRICATION_RECIPE, recipeVersion: RECIPE_VERSION, groupId, prompt: null,
        parameters: [{ name: 'choice', label: segmentNames[aspect], value: nameOf(chosen), unit: null, basis: overridden ? 'edited' : 'defaulted' }],
      },
      rationale: [reason], requires: aspect !== 'process' && processAdvice ? [processId] : [],
      changes: [setting, { collection: 'decisions', before: earlier ?? null, after: decision }],
    }];
  });
  return { proposals };
}

/** The part without its fabrication proposals that have not been accepted. */
const withoutOpen = (part: PartDocument, groupId?: string): PartDocument => editDocument(part, draft => {
  draft.proposals = draft.proposals.filter(item => !isFabrication(item) || item.status === 'accepted'
    || (groupId !== undefined && item.source.groupId !== groupId));
});

export interface Proposed {
  document: PartDocument;
  /** How many proposals are now waiting because of this. */
  count: number;
  problem?: string;
}

/** Put fresh recommendations in the part's queue, replacing any not yet accepted. What has
 * already been decided on the same grounds is not proposed again. */
export function proposeFabrication(part: PartDocument, documents: CadDocument[], at: string): Proposed {
  const base = withoutOpen(part);
  const { proposals, problem } = build(base, factsFor(part, documents), identity(), {}, at);
  if (problem) return { document: part, count: 0, problem };
  if (!proposals.length) return { document: base, count: 0 };
  return { document: editDocument(base, draft => { draft.proposals.push(...proposals); }), count: proposals.length };
}

/** Change what one pending proposal chooses. A new process brings new steps with it. */
export function editFabrication(part: PartDocument, id: string, label: string, at: string): PartDocument {
  const edited = part.proposals.find(item => item.id === id)!;
  const decision = proposedDecision(edited)!;
  const option = decision.options.find(item => item.label === label);
  if (!option) throw Error('That is not one of the choices.');
  const { groupId } = edited.source;
  const overrides: Overrides = {};
  for (const proposal of part.proposals) {
    const made = proposedDecision(proposal);
    if (made && proposal.source.groupId === groupId && made.chosenId !== made.metadata.recommended) overrides[made.aspect!] = made.chosenId;
  }
  overrides[decision.aspect!] = option.id;

  const facts = decision.metadata.facts as FabricationFacts;
  const rebuilt = new Map(build(withoutOpen(part, groupId), facts, groupId, overrides, at).proposals.map(item => [item.id, item]));
  return editDocument(part, draft => {
    draft.proposals = draft.proposals.map(item => {
      const update = item.source.groupId === groupId && item.status !== 'accepted' ? rebuilt.get(item.id) : undefined;
      return update ? { ...update, status: item.status, requires: item.requires } : item;
    });
  });
}
