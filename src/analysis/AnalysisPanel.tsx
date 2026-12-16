import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { AssemblyDocument } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import type { Documents } from '../precision/useDocuments';
import type { LibraryView } from '../library/view';
import { trustLabels, type AnalysisSpec, type Trust } from './registry';
import { analyzeDesign, setInput, type Check, type Input } from './run';
import './analysis.css';

export const TrustChip = ({ trust }: { trust: Trust }) => <span className={`trust-chip is-${trust}`}>{trustLabels[trust]}</span>;

function Sources({ analysis }: { analysis: AnalysisSpec }) {
  if (!analysis.references.length) return null;
  return <ul className="analysis-sources" aria-label={`Regulations and standards for ${analysis.label}`}>
    {analysis.references.map(entry => <li key={entry.id}>
      <a href={entry.url ?? undefined} target="_blank" rel="noreferrer" title={entry.title}>{entry.identifier}<span className="sr-only">, {entry.title}, official source, opens in a new tab</span></a>
    </li>)}
  </ul>;
}

function CheckCard({ check }: { check: Check }) {
  const id = useId();
  const { analysis, verdict, verdictLabel, headline, target, facts, method } = check;
  return <li className={`analysis-card is-${verdict}`} aria-labelledby={id}>
    <div className="analysis-head"><h4 id={id}>{analysis.label}</h4><TrustChip trust={analysis.trust} /></div>
    <p className="analysis-result">{headline}</p>
    <p className="analysis-verdict"><strong>{verdictLabel}</strong>{target && <span>Target {target}</span>}</p>
    {facts.map(fact => <p key={fact} className="analysis-fact">{fact}</p>)}
    {method && <details><summary>How it is worked out</summary><p>{method}</p></details>}
    <Sources analysis={analysis} />
  </li>;
}

/** One figure the checks read. It is applied when the field is left or Enter is pressed. */
function InputRow({ input, locked, onSet }: {
  input: Input; locked: boolean;
  /** Returns why the value could not be taken. */
  onSet: (value: number | null, unit: string | null, reason: string) => string | undefined;
}) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const [why, setWhy] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const stored = input.value === null ? '' : String(input.value);
  const text = draft ?? stored;

  const commit = (value: string, unit: string | null, reason: string) => {
    const trimmed = value.trim();
    if (trimmed === stored && unit === input.unit && reason.trim() === input.reason) { setDraft(null); setWhy(null); setProblem(''); return; }
    // Only the reason changed on a built-in value: there is nothing of the user's to explain yet.
    const failed = onSet(trimmed === '' ? null : Number(trimmed), unit, reason);
    setProblem(failed ?? '');
    if (!failed) { setDraft(null); setWhy(null); }
  };
  const submit = (event: FormEvent) => { event.preventDefault(); commit(text, input.unit, why ?? input.reason); };
  const revert = () => { setDraft(null); setWhy(null); setProblem(''); };

  return <li>
    <form onSubmit={submit} noValidate onKeyDown={event => {
      // Escape first takes back what was typed, then belongs to the panel.
      if (event.key === 'Escape' && (draft !== null || why !== null || problem)) { event.preventDefault(); event.stopPropagation(); revert(); }
    }}>
      <label htmlFor={id}>{input.label}</label>
      <div className="analysis-value">
        <input ref={field} id={id} inputMode="decimal" autoComplete="off" value={text} readOnly={locked}
          placeholder={input.group === 'assumption' ? 'Not given' : 'Not recorded'}
          aria-invalid={problem ? true : undefined} aria-describedby={`${id}-source${problem ? ` ${id}-problem` : ''}`}
          onChange={event => { setDraft(event.target.value); setProblem(''); }}
          onBlur={() => { if (draft !== null) commit(draft, input.unit, why ?? input.reason); }} />
        {input.units.length > 1
          ? <select aria-label={`${input.label} unit`} value={input.unit ?? ''} disabled={locked}
            onChange={event => commit(text, event.target.value, why ?? input.reason)}>
            {input.units.map(unit => <option key={unit} value={unit}>{unit}</option>)}
          </select>
          : input.unit && <span className="analysis-unit">{input.unit}</span>}
      </div>
      <p id={`${id}-source`} className="analysis-note">
        <span className={`analysis-from${input.source === 'Assumed' ? ' is-assumed' : ''}`}>{input.source}</span> {input.why}
      </p>
      {input.own && <div className="analysis-own">
        <input aria-label={`Why this ${input.label.toLowerCase()}`} placeholder="Why this value? (optional)" autoComplete="off" readOnly={locked}
          value={why ?? input.reason} onChange={event => setWhy(event.target.value)}
          onBlur={() => { if (why !== null) commit(text, input.unit, why); }} />
        <button type="button" disabled={locked} onClick={() => { revert(); onSet(null, input.unit, ''); field.current?.focus(); }}>
          Reset<span className="sr-only"> {input.label}</span>
        </button>
      </div>}
      {problem && <p id={`${id}-problem`} className="analysis-problem" role="alert">{problem}</p>}
    </form>
  </li>;
}

/** The screening checks of a design, what they assume, and what is not analyzed at all. */
export function AnalysisPanel({ documents, assembly, rebuilt, library, locked, onReport, onClose }: {
  documents: Documents;
  assembly: AssemblyDocument;
  rebuilt: Rebuilt;
  library: LibraryView;
  locked: boolean;
  onReport: () => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, []);
  const analyses = analyzeDesign(assembly, rebuilt, library);

  const set = (input: Input) => (value: number | null, unit: string | null, reason: string) => {
    try {
      documents.apply(setInput(assembly, input, value, unit, reason), `Change ${input.label.toLowerCase()}`,
        value === null ? `${input.label} is back to the built-in value.` : `${input.label} changed. The checks are worked out again.`);
      return undefined;
    } catch (cause) {
      return cause instanceof Error ? cause.message : String(cause);
    }
  };
  const inputs = (group: Input['group'], label: string) => <ul className="analysis-inputs" aria-label={label}>
    {analyses!.inputs.filter(input => input.group === group).map(input => <InputRow key={`${assembly.id}:${input.id}`} input={input} locked={locked} onSet={set(input)} />)}
  </ul>;

  return <section ref={panel} className="precision-queue study-panel analysis-panel" aria-label="Analyses" tabIndex={-1}
    onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="queue-heading">
      <h2>Analyses</h2>
      <button type="button" className="panel-close" aria-label="Close analyses" onClick={onClose}>×</button>
    </div>
    {!analyses ? <div className="study-body"><p className="study-empty">Analyses are registered for car designs only.</p></div>
      : <div className="study-body">
        <p className="study-empty">Hand calculations on the figures below. Nothing here is a solver result, and “within reach” only means a best case does not rule the target out.</p>

        <h3>Screened</h3>
        <ul className="analysis-cards" aria-label="Screening checks" aria-live="polite">
          {analyses.checks.map(check => <CheckCard key={check.analysis.id} check={check} />)}
        </ul>
        {analyses.elsewhere.map(analysis => <div key={analysis.id} className="analysis-row">
          <div className="analysis-head"><h4>{analysis.label}</h4><TrustChip trust={analysis.trust} /></div>
          <p>{analysis.where}</p>
        </div>)}

        <h3>Targets and power</h3>
        {inputs('requirement', 'Targets and power')}
        <h3>Assumptions</h3>
        {inputs('assumption', 'Assumptions')}

        <h3>Not analyzed</h3>
        <ul className="analysis-unsupported" aria-label="Not analyzed">
          {analyses.unsupported.map(analysis => <li key={analysis.id} className="analysis-row">
            <div className="analysis-head"><h4>{analysis.label}</h4><TrustChip trust={analysis.trust} /></div>
            <p>{analysis.why}</p>
            <Sources analysis={analysis} />
          </li>)}
        </ul>
        <div className="panel-actions"><button type="button" onClick={onReport}>Open the rationale report</button></div>
      </div>}
  </section>;
}
