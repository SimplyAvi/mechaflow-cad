/* The project charter's share of the review queue: what was read out of the
 * project's purpose, decided the same way as a proposal. Nothing is part of the
 * project until it is accepted here. */
import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react';
import { statedInPurpose } from '../fabrication/userChoice';
import { fields, type FieldId } from '../intent/templates';
import { provenanceLabels } from '../intent/brief';
import {
  acceptAllSuggestions, acceptableSuggestions, acceptSuggestion, canEditSuggestion, editSuggestion, pendingSuggestions, processNames,
  regionNames, rejectSuggestion, reopenSuggestion, replacedBy, suggestionLabel, suggestionTitle, suggestionValue, templateChoices,
  type Charter, type CharterSuggestion,
} from '../workspace/charter';
import type { Projects } from '../workspace/useWorkspace';
import { printProcesses } from './printing';

const statusNames = { pending: 'To review', accepted: 'Accepted', rejected: 'Rejected' } as const;
const basisNames = { stated: provenanceLabels['user-stated'], inferred: provenanceLabels.inferred, edited: 'You set' } as const;

const choices = (item: CharterSuggestion): [string, string][] => item.field === 'template'
  ? templateChoices.map(choice => [choice.id, `${choice.domain.label}: ${choice.label}`])
  : Object.entries(item.field === 'process' ? processNames : regionNames);

/** What is applied without being accepted here: only what the user said outright about 3D printing. */
function printNote(charter: Charter): string {
  if (charter.printEverything) return 'Nothing is used until you accept it. You chose to 3D print every part, so each part starts that way when you open it.';
  const said = statedInPurpose(charter);
  if (!said) return 'Nothing is used until you accept it.';
  const which = said.scope === 'all' ? 'each part' : 'the parts it names';
  return `Nothing is used until you accept it, except your own words “${said.quote}”: ${which} will start as ${printProcesses[said.process].shortName} when you open ${said.scope === 'all' ? 'it' : 'them'}.`;
}

function EditForm({ item, onSubmit, onCancel }: {
  item: CharterSuggestion; onSubmit: (value: string, unit?: string | null) => void; onCancel: () => void;
}) {
  const requirement = item.field === 'requirement' ? item.value : null;
  const units = requirement ? fields[requirement.id as FieldId]?.units ?? [] : [];
  const [value, setValue] = useState(requirement ? String(requirement.value) : item.value as string);
  const [unit, setUnit] = useState(requirement?.unit ?? null);
  const submit = (event: FormEvent) => { event.preventDefault(); onSubmit(value, requirement ? unit : undefined); };
  return <form className="proposal-edit" onSubmit={submit} onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); onCancel(); }
  }}>
    <label>{suggestionLabel(item)}{requirement?.unit && units.length < 2 ? ` (${requirement.unit})` : ''}
      {requirement
        ? <input name="charter-value" autoFocus inputMode="decimal" autoComplete="off" value={value} onChange={event => setValue(event.target.value)} />
        : <select name="charter-value" autoFocus value={value} onChange={event => setValue(event.target.value)}>
          {choices(item).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>}
    </label>
    {units.length > 1 && <label>Unit
      <select name="charter-unit" value={unit ?? ''} onChange={event => setUnit(event.target.value)}>
        {units.map(option => <option key={option}>{option}</option>)}
      </select>
    </label>}
    <div className="proposal-actions">
      <button type="submit" className="is-primary">Update</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

function Card({ charter, item, decide }: {
  charter: Charter; item: CharterSuggestion;
  decide: (label: string, message: string, change: (charter: Charter) => Charter) => void;
}) {
  const id = useId();
  const card = useRef<HTMLElement>(null);
  const [editing, setEditing] = useState(false);
  const [problem, setProblem] = useState('');
  const pending = item.status === 'pending';
  const replaced = pending ? replacedBy(charter, item) : undefined;
  const title = suggestionTitle(item);

  /** Buttons come and go with the status, so focus stays on the card itself. */
  const run = (label: string, message: string, change: (charter: Charter) => Charter) => {
    setProblem('');
    decide(label, message, change);
    card.current?.focus({ preventScroll: true });
  };
  const stopEditing = () => { setEditing(false); setProblem(''); card.current?.focus({ preventScroll: true }); };
  // The title already names the value, so a line is added only for what it does not say.
  const line = replaced ? `${suggestionValue(replaced)} becomes ${suggestionValue(item)}`
    : item.field === 'standard' && item.value.kind !== 'advisory-rule' ? item.value.title : null;
  const details = <>
    {line && <ul className="proposal-diff" aria-label="Changes">
      <li className={replaced ? 'diff-change' : 'diff-add'}>
        <span className="diff-mark" aria-hidden="true">{replaced ? '~' : '+'}</span>
        <span className="sr-only">{replaced ? 'Changes' : 'Adds'}: </span>
        <span>{line}</span>
      </li>
    </ul>}
    <h4>Why</h4>
    <ul className="proposal-why">{item.rationale.map(line => <li key={line}>{line}</li>)}</ul>
    {item.field === 'standard' && item.value.url && <p className="proposal-request">
      <a href={item.value.url} target="_blank" rel="noreferrer">Official page of {item.value.identifier}</a>
    </p>}
    <p className="proposal-request"><span className={`basis basis-${item.basis}`}>{basisNames[item.basis]}</span></p>
  </>;

  return <li>
    <article ref={card} className={`proposal is-${item.status}`} tabIndex={-1} aria-labelledby={`${id}-title`}>
      <header>
        <h4 className="charter-card-title" id={`${id}-title`}>{title}</h4>
        <span className="proposal-status">{statusNames[item.status]}</span>
      </header>
      {editing && pending
        ? <EditForm item={item} onCancel={stopEditing} onSubmit={(value, unit) => {
          try {
            // Checked here so a bad value is reported on the card.
            editSuggestion(charter, item.id, value, unit);
          } catch (cause) {
            setProblem(cause instanceof Error ? cause.message : String(cause));
            return;
          }
          run(`Edit ${title}`, `Updated ${suggestionLabel(item)}. It is still to review.`, current => editSuggestion(current, item.id, value, unit));
          stopEditing();
        }} />
        : <>
          {pending ? details : <details><summary>Details</summary>{details}</details>}
          <div className="proposal-actions">
            {pending ? <>
              <button type="button" className="is-primary" onClick={() => run(`Accept ${title}`, `Accepted ${title}.`, current => acceptSuggestion(current, item.id))}>Accept</button>
              {canEditSuggestion(item) && <button type="button" onClick={() => { setEditing(true); setProblem(''); }}>Edit</button>}
              <button type="button" onClick={() => run(`Reject ${title}`, `Rejected ${title}.`, current => rejectSuggestion(current, item.id))}>Reject</button>
            </> : <button type="button" onClick={() => run(`Reopen ${title}`, `${title} is to review again.`, current => reopenSuggestion(current, item.id))}>
              {item.status === 'accepted' ? 'Undo accept' : 'Undo reject'}</button>}
          </div>
        </>}
      {problem && <p className="proposal-problem" role="alert">{problem}</p>}
    </article>
  </li>;
}

/** Open while there is something to decide and nothing else is waiting; the user's choice after that. */
export function CharterQueue({ projects, crowded, asked, onAnswered }: {
  projects: Projects;
  /** A request to review the charter, which opens it and takes focus there. */
  asked: boolean;
  onAnswered: () => void;
  /** The open document has proposals of its own to review. */
  crowded: boolean;
}) {
  const project = projects.active;
  const charter = project ? projects.charters[project.id] : undefined;
  const waiting = pendingSuggestions(charter).length;
  const [chosen, setChosen] = useState<boolean | null>(null);
  if (asked && chosen !== true) setChosen(true);
  const section = useRef<HTMLElement>(null);
  const answer = useEffectEvent(() => {
    section.current?.querySelector<HTMLElement>('.proposal.is-pending')?.focus();
    onAnswered();
  });
  useEffect(() => {
    if (asked) answer();
  }, [asked]);
  if (!project || !charter?.suggestions.length) return null;
  const open = chosen ?? (waiting > 0 && !crowded);
  const all = acceptableSuggestions(charter);
  const decide = (label: string, message: string, change: (charter: Charter) => Charter) =>
    void projects.changeCharter(project.id, label, message, current => {
      if (!current) throw Error('This project no longer has a purpose. Reload to see it as it is.');
      return change(current);
    });

  return <section ref={section} className="charter-queue" aria-label="Project charter">
    <h3>
      <button type="button" className="charter-toggle" aria-expanded={open} onClick={() => setChosen(!open)}>
        <span className="charter-twisty" aria-hidden="true" />
        <span>Project charter</span>
        <span className="charter-tally">{waiting ? `${waiting} to review` : 'All reviewed'}</span>
      </button>
    </h3>
    {open && <>
      <p className="charter-about">Read from the purpose of {project.name}. {printNote(charter)}</p>
      {all.length > 1 && <button type="button" className="charter-all"
        onClick={() => decide(`Accept ${all.length} charter suggestions`, `Accepted ${all.length} suggestions.`, acceptAllSuggestions)}>Accept all {all.length}</button>}
      <ol>
        {charter.suggestions.map(item => <Card key={`${project.id}:${item.id}`} charter={charter} item={item} decide={decide} />)}
      </ol>
    </>}
  </section>;
}
