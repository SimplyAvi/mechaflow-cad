import type { DesignBrief } from '../precision/documents';
import { provenanceLabels, requirementText } from './brief';
import './intent.css';

/** The recorded requirements, each with where its value came from. */
export function RequirementList({ brief }: { brief: DesignBrief }) {
  return <section className="intent-requirements" aria-label="Requirements">
    <h2>Requirements</h2>
    <p className="intent-statement">“{brief.statement}”</p>
    {brief.requirements.length > 0 ? <ul>
      {brief.requirements.map(requirement => <li key={requirement.id}>
        <span className="intent-requirement-label">{requirement.label}</span>
        <span className={`intent-source is-${requirement.provenance}`}>{provenanceLabels[requirement.provenance]}</span>
        <span className="intent-requirement-value">{requirementText(requirement)}</span>
      </li>)}
    </ul> : <p className="intent-note">No values recorded yet.</p>}
  </section>;
}
