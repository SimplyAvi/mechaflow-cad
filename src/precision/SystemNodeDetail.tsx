import { useId, type ReactNode } from 'react';
import { TrustChip } from '../analysis/AnalysisPanel';
import { analysesForNode } from '../analysis/registry';
import { provenanceLabels, requirementText } from '../intent/brief';
import { itemById } from '../library/catalog';
import type { DesignBrief, Fidelity } from './documents';
import type { TreeEntry } from './systemTree';
import { fidelities, systemTemplates } from './systemTemplates';

const fidelityNames: Record<Fidelity, string> = { placeholder: 'Placeholder', approximate: 'Approximate', detailed: 'Detailed' };
const fidelityHints: Record<Fidelity, string> = {
  placeholder: 'Holds its place in the design.',
  approximate: 'Rough shape and size.',
  detailed: 'Ready to make.',
};

/** What a node is, how far to model it, and which template and requirements produced it. */
export function SystemNodeDetail({ entry, brief, disabled, onFidelity, actions, children }: {
  entry: TreeEntry;
  brief: DesignBrief | undefined;
  disabled: boolean;
  onFidelity: (fidelity: Fidelity) => void;
  /** What can be done with the node's part. */
  actions?: ReactNode;
  /** Decisions, where the node is being reviewed. */
  children?: ReactNode;
}) {
  const id = useId();
  const { node, item } = entry;
  const origin = node.origin;
  const template = origin && systemTemplates.templates.find(candidate => candidate.id === origin.templateId);
  const analyses = analysesForNode(brief?.templateId, origin?.nodeKey);
  const requirements = origin ? origin.requirementIds.flatMap(key => brief?.requirements.find(requirement => requirement.id === key) ?? []) : [];
  // A template names a kind of part; choosing one replaces that with a library item.
  const unchosen = item !== null && item in systemTemplates.standardItems;
  const type = node.kind === 'subassembly' ? 'Subassembly'
    : item ? `Standard part: ${unchosen ? systemTemplates.standardItems[item] : itemById(item)?.name ?? item}` : 'Custom part';

  return <>
    <p className="system-type">{type}</p>
    <p className="system-role">{node.role}</p>
    {unchosen && <p className="system-note">No size or supplier is chosen yet.</p>}
    {actions}
    <label className="system-fidelity" htmlFor={`${id}-fidelity`}>Fidelity target</label>
    <select id={`${id}-fidelity`} value={node.fidelity} disabled={disabled} aria-describedby={`${id}-hint`}
      onChange={event => onFidelity(event.target.value as Fidelity)}>
      {fidelities.map(value => <option key={value} value={value}>{fidelityNames[value]}</option>)}
    </select>
    <p id={`${id}-hint`} className="system-note">
      {fidelityHints[node.fidelity]} {node.fidelitySource === 'user' ? 'You set this.' : 'Template default.'}
    </p>
    {children}
    {analyses.length > 0 && <div className="system-provenance system-analyses">
      <h4 id={`${id}-analyses`}>Analyses that bear on it</h4>
      <ul aria-labelledby={`${id}-analyses`}>{analyses.map(analysis => <li key={analysis.id}><span>{analysis.label}</span><TrustChip trust={analysis.trust} /></li>)}</ul>
    </div>}
    {origin && <div className="system-provenance">
      <h4>Where it came from</h4>
      <p>{template ? `${template.label} template` : 'Template'} <span className="system-note">({origin.templateId}, version {origin.templateVersion})</span></p>
      {requirements.length > 0 && <ul>
        {requirements.map(requirement => <li key={requirement.id}>
          <span>{requirement.label}: {requirementText(requirement)}</span>
          <span className={`intent-source is-${requirement.provenance}`}>{provenanceLabels[requirement.provenance]}</span>
        </li>)}
      </ul>}
    </div>}
  </>;
}
