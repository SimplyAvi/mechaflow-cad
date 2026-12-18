import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { DesignBrief, ReferenceLink, Requirement } from '../precision/documents';
import { shortName, stateLabels } from '../references/links';
import { addedRequirement, provenanceLabels, requirementText, type RequirementProblem } from './brief';
import { fields } from './templates';
import './intent.css';

/** What each requirement is cross-referenced against, where a references panel exists. */
export interface RequirementReferences {
  links: (requirementId: string) => ReferenceLink[];
  onAdd: (requirement: Requirement) => void;
  onOpen: (link: ReferenceLink) => void;
}

/** The recorded requirements, each with where its value came from. Where the design can be
 * changed, more are added here, whatever it was started from. */
export function RequirementList({ brief, references, onRecord }: {
  brief: DesignBrief | undefined;
  references?: RequirementReferences;
  onRecord?: (requirement: Requirement) => void;
}) {
  return <section className="intent-requirements" aria-label="Requirements">
    <h2>Requirements</h2>
    {brief?.statement && <p className="intent-statement">“{brief.statement}”</p>}
    {brief && brief.requirements.length > 0 ? <ul>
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
    {onRecord && <AddRequirement onRecord={onRecord} />}
  </section>;
}

const blank = { label: '', value: '', unit: '' };

/** A button that opens the three boxes a requirement is made of. */
export function AddRequirement({ onRecord }: { onRecord: (requirement: Requirement) => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [entry, setEntry] = useState(blank);
  const [problem, setProblem] = useState<RequirementProblem | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const wasOpen = useRef(false);

  // The name is asked for first; closing hands focus back to the button that opened the form.
  useEffect(() => {
    if (open) form.current?.querySelector('input')?.focus();
    else if (wasOpen.current) toggle.current?.focus();
    wasOpen.current = open;
  }, [open]);

  const close = () => { setOpen(false); setEntry(blank); setProblem(null); };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const made = addedRequirement(entry.label, entry.value, entry.unit);
    if ('message' in made) {
      setProblem(made);
      form.current?.querySelector<HTMLInputElement>(`input[name="requirement-${made.field}"]`)?.focus();
      return;
    }
    onRecord(made);
    close();
  };

  if (!open) return <button type="button" ref={toggle} className="requirement-new" onClick={() => setOpen(true)}>Add a requirement</button>;

  const field = (name: keyof typeof blank, label: string, extra: { placeholder: string; list?: string }) => <label>
    <span>{label}</span>
    <input type="text" name={`requirement-${name}`} autoComplete="off" value={entry[name]} {...extra}
      aria-invalid={problem?.field === name ? true : undefined} aria-describedby={problem?.field === name ? `${id}-problem` : undefined}
      onChange={event => { setEntry({ ...entry, [name]: event.target.value }); setProblem(null); }} />
  </label>;

  return <form ref={form} className="requirement-form" aria-label="Add a requirement" onSubmit={submit} noValidate
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } }}>
    {field('label', 'Name', { placeholder: 'Waterproof depth', list: `${id}-names` })}
    <datalist id={`${id}-names`}>{Object.values(fields).map(spec => <option key={spec.label} value={spec.label} />)}</datalist>
    <div className="requirement-form-row">
      {field('value', 'Value', { placeholder: '2' })}
      {field('unit', 'Unit (optional)', { placeholder: 'm' })}
    </div>
    {problem && <p id={`${id}-problem`} className="requirement-problem" role="alert">{problem.message}</p>}
    <div className="requirement-form-actions">
      <button type="submit" className="is-primary">Add</button>
      <button type="button" onClick={close}>Cancel</button>
    </div>
  </form>;
}
