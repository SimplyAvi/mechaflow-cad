import type { DesignBrief, ReferenceLink, Requirement } from '../precision/documents';
import { shortName, stateLabels } from '../references/links';
import { provenanceLabels, requirementText } from './brief';
import './intent.css';

/** What each requirement is cross-referenced against, where a references panel exists. */
export interface RequirementReferences {
  links: (requirementId: string) => ReferenceLink[];
  onAdd: (requirement: Requirement) => void;
  onOpen: (link: ReferenceLink) => void;
}

/** The recorded requirements, each with where its value came from. */
export function RequirementList({ brief, references }: { brief: DesignBrief; references?: RequirementReferences }) {
  return <section className="intent-requirements" aria-label="Requirements">
    <h2>Requirements</h2>
    <p className="intent-statement">“{brief.statement}”</p>
    {brief.requirements.length > 0 ? <ul>
      {brief.requirements.map(requirement => {
        const links = references?.links(requirement.id) ?? [];
        return <li key={requirement.id}>
          <span className="intent-requirement-label">{requirement.label}</span>
          <span className={`intent-source is-${requirement.provenance}`}>{provenanceLabels[requirement.provenance]}</span>
          <span className="intent-requirement-value">{requirementText(requirement)}</span>
          {references && <button type="button" className="requirement-reference-add" aria-label={`Link a reference to ${requirement.label}`} onClick={() => references.onAdd(requirement)}>+ Reference</button>}
          {links.length > 0 && <div className="requirement-references">
            {links.map(link => <button type="button" key={link.id} className={`requirement-reference is-${link.state}`}
              aria-label={`${link.reference.title}: ${stateLabels[link.state]}`} title={link.reference.title} onClick={() => references!.onOpen(link)}>
              <span className="reference-mark" aria-hidden="true" />
              <span>{stateLabels[link.state]} · {shortName(link.reference)}</span>
            </button>)}
          </div>}
        </li>;
      })}
    </ul> : <p className="intent-note">No values recorded yet.</p>}
  </section>;
}
