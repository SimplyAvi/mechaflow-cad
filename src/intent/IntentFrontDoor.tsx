/* "What are you building?": one sentence, then the questions that change the design.
 * None of the questions has to be answered: every list ends in "Something else".
 * The host owns the statement, so anything that produces text (typing today, speech
 * later) can feed it, and the host turns the finished brief into its own blank project. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import type { DesignBrief } from '../precision/documents';
import {
  askedFields, buildBrief, entryProblem, entryText, findDomain, findKind, kindFor, noDefaults, readStatement, scopedReading,
  type Choice, type Entry, type IntentDefaults,
} from './brief';
import { domains, fields, type FieldId } from './templates';
import './intent.css';

/** A design type or kind no template covers. The brief then records only what was said. */
const other = 'other';
export const STATEMENT_LIMIT = 500;

export interface IntentFrontDoorProps {
  statement: string;
  onStatementChange: (statement: string) => void;
  onCreate: (brief: DesignBrief) => void;
  submitLabel: string;
  /** Another way to fill the sentence, such as a speech button. */
  accessory?: ReactNode;
  /** The project this design belongs to. Intent always runs inside one. */
  scope?: IntentScope;
}

export interface IntentScope {
  project: string;
  /** Missing when the project has no purpose yet. */
  purpose?: string;
  /** What has been accepted from the purpose, used where the sentence is silent. */
  defaults: IntentDefaults;
  /** Suggestions from the purpose still to review. */
  waiting?: number;
  onReview?: () => void;
}

interface Asked { statement: string; domain: Choice; kind: Choice; edits: Partial<Record<FieldId, Entry>> }

export function IntentFrontDoor({ statement, onStatementChange, onCreate, submitLabel, accessory, scope }: IntentFrontDoorProps) {
  const defaults = scope?.defaults ?? noDefaults;
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const questions = useRef<HTMLFormElement>(null);
  const [asked, setAsked] = useState<Asked | null>(null);
  const [problem, setProblem] = useState('');
  // Questions belong to one sentence. Editing it asks again.
  const current = asked && asked.statement === statement.trim() ? asked : null;

  const said = current ? readStatement(current.statement, current.domain.id) : null;
  const reading = current ? scopedReading(current.statement, current.domain.id, current.kind.id, defaults) : null;
  const domain = findDomain(current?.domain.id ?? null);
  const kind = findKind(domain, current?.kind.id ?? null);
  // Without a kind, this is what the sentence itself gave.
  const shownFields = reading ? askedFields(kind, reading) : [];
  const entryFor = (field: FieldId): Entry => current?.edits[field] ?? {
    text: entryText(reading?.values[field]),
    unit: reading?.values[field]?.unit ?? kind?.assumes[field]?.unit ?? fields[field].units[0] ?? null,
  };

  // Keyboard users land on the first decision, ready for the arrow keys.
  const askedFor = current?.statement;
  useEffect(() => {
    if (!askedFor) return;
    const form = questions.current;
    const target = form?.querySelector<HTMLElement>('[data-question="kind"] input:checked')
      ?? form?.querySelector<HTMLElement>('[data-question="kind"] input')
      ?? form?.querySelector<HTMLElement>('input:checked')
      ?? form?.querySelector<HTMLElement>('input');
    target?.focus({ preventScroll: true });
    form?.scrollIntoView?.({ block: 'nearest' });
  }, [askedFor]);

  const ask = (event: FormEvent) => {
    event.preventDefault();
    const sentence = statement.trim();
    if (!sentence) {
      setProblem('Say what you are building, for example “an industrial pick-and-place arm, 2 kg payload”.');
      input.current?.focus();
      return;
    }
    setProblem('');
    const read = readStatement(sentence);
    const domainId = read.domainId ?? defaults.domainId;
    setAsked({ statement: sentence, domain: { id: domainId, chosen: false }, kind: { id: kindFor(sentence, domainId, defaults), chosen: false }, edits: {} });
  };

  const chooseDomain = (next: string) => {
    setProblem('');
    setAsked(value => value && { ...value, domain: { id: next, chosen: true }, kind: { id: kindFor(value.statement, next, defaults), chosen: false } });
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!current) return;
    const invalid = shownFields.map(field => entryProblem(field, entryFor(field))).find(Boolean);
    if (invalid) { setProblem(invalid); return; }
    setProblem('');
    onCreate(buildBrief({
      statement: current.statement,
      domain: current.domain,
      kind: current.kind,
      entries: Object.fromEntries(shownFields.map(field => [field, entryFor(field)])),
    }, defaults));
    setAsked(null);
  };

  const back = () => {
    setAsked(null);
    setProblem('');
    input.current?.focus();
  };

  return <div className="intent-door">
    {scope && <p id={`${id}-scope`} className="intent-scope">
      <span>For <strong>{scope.project}</strong>{scope.purpose ? `: ${scope.purpose}` : ''}</span>
      {Boolean(scope.waiting) && scope.onReview && <button type="button" className="intent-review" onClick={scope.onReview}>
        Review {scope.waiting} from its purpose
      </button>}
    </p>}
    <form className="intent-ask" onSubmit={ask} noValidate>
      <label htmlFor={`${id}-statement`}>What are you building?</label>
      <div className="intent-ask-row">
        <input ref={input} id={`${id}-statement`} name="design-intent" type="text" autoComplete="off" maxLength={STATEMENT_LIMIT}
          placeholder="An industrial pick-and-place arm, 5 lb payload" value={statement}
          aria-invalid={!current && problem ? true : undefined}
          aria-describedby={[!current && problem && `${id}-problem`, scope && `${id}-scope`].filter(Boolean).join(' ') || undefined}
          onChange={event => { onStatementChange(event.target.value); setProblem(''); }} />
        {accessory}
        <button type="submit" className={current ? 'intent-secondary' : 'intent-primary'}>{submitLabel}</button>
      </div>
    </form>

    {current && <form ref={questions} className="intent-questions" onSubmit={create} noValidate
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); back(); } }}>
      <div className="intent-choices">
        <fieldset className="intent-domain">
          <legend>{domain ? 'Design type' : 'What are you designing?'}</legend>
          {[...domains, { id: other, label: 'Something else' }].map(option => <label key={option.id}>
            <input type="radio" name={`${id}-domain`} checked={current.domain.id === option.id} onChange={() => chooseDomain(option.id)} />
            <span>{option.label}</span>
          </label>)}
        </fieldset>

        {domain && <fieldset className="intent-kinds" data-question="kind" aria-describedby={`${id}-kind-note`}>
          {/* Hidden from the group's name; aria-describedby still reads it out as the description. */}
          <legend>{domain.question} <span id={`${id}-kind-note`} className="intent-optional" aria-hidden="true">Optional</span></legend>
          {[...domain.kinds, { id: other, label: 'Something else', hint: 'Starts blank, with no part plan.' }].map(option => <label key={option.id} className={option.id === other ? 'intent-kind-other' : undefined}>
            <input type="radio" name={`${id}-kind`} checked={current.kind.id === option.id}
              aria-labelledby={`${id}-${option.id}-label`} aria-describedby={`${id}-${option.id}-hint`}
              onChange={() => { setProblem(''); setAsked({ ...current, kind: { id: option.id, chosen: true } }); }} />
            <span id={`${id}-${option.id}-label`} className="intent-kind-label">{option.label}</span>
            <span id={`${id}-${option.id}-hint`} className="intent-kind-hint">{option.hint}</span>
          </label>)}
        </fieldset>}

        {current.domain.id === other && <p className="intent-note">There is no template for this yet. Your words and any numbers in them are recorded.</p>}
      </div>

      {shownFields.length > 0 && <fieldset className="intent-fields">
        <legend>Requirements</legend>
        {shownFields.map(field => {
          const spec = fields[field], entry = entryFor(field), read = reading!.values[field], assumed = kind?.assumes[field];
          const change = (next: Entry) => { setProblem(''); setAsked({ ...current, edits: { ...current.edits, [field]: next } }); };
          const unchanged = read && entry.text === entryText(read) && entry.unit === read.unit;
          const source = !entry.text.trim()
            ? assumed ? `Blank: ${assumed.value}${assumed.unit ? ` ${assumed.unit}` : ''} assumed` : 'Blank: not recorded'
            : unchanged ? said!.values[field] ? 'From your sentence' : 'From the project charter' : 'You set this';
          return <div className="intent-field" key={field}>
            <label htmlFor={`${id}-${field}`}>{spec.label}</label>
            <input id={`${id}-${field}`} type="text" inputMode={spec.count ? 'numeric' : 'decimal'} autoComplete="off"
              placeholder={assumed ? String(assumed.value) : ''} value={entry.text}
              aria-invalid={entryProblem(field, entry) ? true : undefined} aria-describedby={`${id}-${field}-source`}
              onChange={event => change({ ...entry, text: event.target.value })} />
            {spec.units.length > 1
              ? <select className={spec.units.some(unit => unit.includes(' ')) ? 'is-phrase' : undefined} aria-label={`${spec.label} unit`}
                value={entry.unit ?? ''} onChange={event => change({ ...entry, unit: event.target.value })}>
                {spec.units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
              </select>
              : <span className="intent-unit">{entry.unit}</span>}
            <span id={`${id}-${field}-source`} className="intent-field-source">{source}</span>
          </div>;
        })}
      </fieldset>}

      <div className="intent-actions">
        <button type="submit" className="intent-primary">Create blank design</button>
        <button type="button" className="intent-secondary" onClick={back}>Back</button>
      </div>
    </form>}
    {problem && <p id={`${id}-problem`} className="intent-problem" role="alert">{problem}</p>}
  </div>;
}
