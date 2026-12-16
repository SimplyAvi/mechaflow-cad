/* Links between a design's requirements and the index, and the judgement on each.
 * They live in the assembly document, so they are saved and shared with the design. */
import { editDocument } from '../precision/documentFile';
import { identity, type AssemblyDocument, type CitedReference, type ComplianceState, type ReferenceLink } from '../precision/documents';
import type { ReferenceEntry } from './entry';

export const stateLabels: Record<ComplianceState, string> = {
  'not-checked': 'Not checked', meets: 'Meets', 'does-not-meet': 'Does not meet', 'not-applicable': 'Not applicable',
};

/** How to refer to a reference in a sentence. An advisory rule's identifier is only a slug. */
export const shortName = ({ kind, identifier, title }: Pick<CitedReference, 'kind' | 'identifier' | 'title'>): string =>
  kind === 'advisory-rule' ? title : identifier;

export const cite = ({ id, kind, issuingBody, identifier, edition, title, url }: ReferenceEntry): CitedReference =>
  ({ entryId: id, kind, issuingBody, identifier, edition, title, url });

export const linksFor = (assembly: AssemblyDocument, requirementId: string): ReferenceLink[] =>
  (assembly.referenceLinks ?? []).filter(link => link.requirementId === requirementId);

export const isLinked = (assembly: AssemblyDocument, requirementId: string, entryId: string): boolean =>
  linksFor(assembly, requirementId).some(link => link.reference.entryId === entryId);

export function linkReference(assembly: AssemblyDocument, requirementId: string, entry: ReferenceEntry): AssemblyDocument {
  return editDocument(assembly, draft => {
    draft.referenceLinks = [...draft.referenceLinks ?? [], { id: identity(), requirementId, reference: cite(entry), state: 'not-checked', reason: '' }];
  });
}

/** Any judgement needs its reason. "Not checked" may carry a note or nothing. */
export function recordCompliance(assembly: AssemblyDocument, linkId: string, state: ComplianceState, reason: string): AssemblyDocument {
  if (state !== 'not-checked' && !reason.trim()) throw Error(`Say why before recording “${stateLabels[state]}”.`);
  return editDocument(assembly, draft => {
    const link = draft.referenceLinks?.find(item => item.id === linkId);
    if (!link) throw Error('That reference link is no longer in this design.');
    link.state = state;
    link.reason = reason.trim();
  });
}

export function unlinkReference(assembly: AssemblyDocument, linkId: string): AssemblyDocument {
  return editDocument(assembly, draft => {
    const rest = (draft.referenceLinks ?? []).filter(link => link.id !== linkId);
    if (rest.length) draft.referenceLinks = rest;
    else delete draft.referenceLinks;
  });
}
