import { useEffect, useRef, useState, type FormEvent } from 'react';
import { FigureWorking } from '../precision/FigureWorking';
import { FindingList } from '../precision/FindingList';
import { useUnits } from '../units/UnitsContext';
import type { Finding } from '../precision/findings';
import type { PartCheck } from '../precision/useChecks';
import { DEFAULT_REQUIRED_SAFETY_FACTOR, requiredSafetyFactorProblem } from '../lib/requiredSafetyFactor';
import { budgetRateProblem } from '../workspace/charter';
import { tagLabel, type CheckEntry, type CheckFigure, type CheckedPart, type ChecksReport, type NeedEntry, type Remedy, type ShowTarget } from './types';
import './checks.css';

const summaryText = (report: ChecksReport): string => {
  const { counts, toFix } = report;
  const parts = [
    toFix > 0 ? `${toFix} to fix` : 'Nothing to fix',
    ...counts.note ? [`${counts.note} ${counts.note === 1 ? 'note' : 'notes'}`] : [],
    ...counts['not-checked'] ? [`${counts['not-checked']} not checked`] : [],
    ...counts.pass ? [`${counts.pass} ${counts.pass === 1 ? 'passes' : 'pass'}`] : [],
  ];
  return parts.join(' · ');
};

export function StateTag({ state, caution }: { state: CheckEntry['state']; caution?: string }) {
  const cautioned = state === 'pass' && !!caution;
  return <span className={`check-state is-${state}${cautioned ? ' is-caution' : ''}`}><span className="check-glyph" aria-hidden="true" />{tagLabel(state, caution)}</span>;
}

/** The working behind a verdict: each limit with what it takes, what it can take and how much of it is used. */
function Figures({ title, figures }: { title: string; figures: NonNullable<CheckEntry['figures']> }) {
  const share = (row: CheckFigure) => !Number.isFinite(row.share) ? 'over' : row.share > 0 && row.share < 0.005 ? 'under 1%' : `${Math.round(row.share * 100).toLocaleString('en-US')}%`;
  const over = (row: CheckFigure) => row.share > 1 + 1e-9;
  // Lines that rest on the same thing stand together under its heading.
  const sections: { group?: string; rows: CheckFigure[] }[] = [];
  for (const row of figures.rows) {
    const last = sections[sections.length - 1];
    if (last && last.group === row.group) last.rows.push(row);
    else sections.push({ group: row.group, rows: [row] });
  }
  return <table className="check-figures" aria-label={`Figures: ${title}`}>
    <caption>{figures.caption}</caption>
    <thead><tr><th scope="col">Limit</th><th scope="col">Takes / can take</th><th scope="col">Uses</th></tr></thead>
    {sections.map(section => <tbody key={section.group ?? ''}>
      {section.group && <tr className="check-figures-group"><th colSpan={3} scope="rowgroup">{section.group}</th></tr>}
      {section.rows.map(row => <tr key={row.name} className={over(row) ? 'is-over' : undefined}>
        <th scope="row">{row.name}{row.note && <span className="check-figure-note">{row.note}</span>}</th>
        <td className="check-figure-numbers">{row.takes ? <><span>{row.takes}</span><span className="check-figure-of">of {row.limit}</span></> : null}</td>
        <td className="check-figure-uses">{share(row)}{over(row) && Number.isFinite(row.share) && <span className="check-over"> over</span>}</td>
      </tr>)}
    </tbody>)}
  </table>;
}

/** How a figure of the row was worked out, folded away until it is wanted, in the project's units. */
function Working({ working }: { working: NonNullable<CheckEntry['working']> }) {
  return <FigureWorking source={working.source} steps={working.steps} units={useUnits()} />;
}

export interface RowProps {
  title: string;
  state: CheckEntry['state'];
  why: string;
  fix?: string;
  caution?: string;
  figures?: CheckEntry['figures'];
  working?: CheckEntry['working'];
  remedies?: Remedy[];
  onRemedy?: (remedy: Remedy) => void;
  show: ShowTarget;
  onShow: (target: ShowTarget) => void;
  meta?: string;
  source?: string;
  /** The thing it shows is the one on screen now. */
  pressed?: boolean;
  children?: React.ReactNode;
}

export function Row({ title, state, why, fix, caution, figures, working, remedies, onRemedy, show, onShow, meta, source, children, pressed }: RowProps) {
  return <li className={`check-row is-${state}${state === 'pass' && caution ? ' is-caution' : ''}${pressed ? ' is-shown' : ''}`}>
    <div className="check-head">
      <h4>{title}</h4>
      <StateTag state={state} caution={caution} />
    </div>
    {meta && <p className="check-meta">{meta}</p>}
    <p className="check-why">{why}</p>
    {figures && <Figures title={title} figures={figures} />}
    {working && <Working working={working} />}
    {fix && <p className="check-fix"><strong>Suggested fix</strong> {fix}</p>}
    {onRemedy && remedies && remedies.length > 0 && <div className="check-remedies">
      {remedies.map(remedy => <button key={remedy.label} type="button" aria-label={`${remedy.label} (${title})`} onClick={() => onRemedy(remedy)}>{remedy.label}</button>)}
    </div>}
    {children}
    <div className="check-actions">
      {source && <span className="check-source">{source}</span>}
      <button type="button" aria-label={`Show me: ${title}`} aria-pressed={pressed} onClick={() => onShow(show)}>Show me</button>
    </div>
  </li>;
}

/** The process rules of one part: the rules to fix first, the rest one disclosure away. */
function Findings({ subject, check, assembly, onShowFace, onOpen }: {
  subject: CheckedPart; check: PartCheck | undefined; assembly: boolean;
  onShowFace: (subject: CheckedPart, faceKey: string) => void;
  onOpen: (subject: CheckedPart) => void;
}) {
  const { part } = subject;
  const findings = check?.state === 'checked' ? check.findings : [];
  const open = findings.filter(finding => finding.state === 'warning' || finding.state === 'not-checked');
  const rest = findings.filter(finding => !open.includes(finding));
  const show = (finding: Finding) => onShowFace(subject, finding.faces[0]!);
  return <div className="check-detail">
    {open.length > 0 && <FindingList findings={open} label={`To check in ${part.name}`} showWhere={assembly ? part.name : undefined} onShow={show} />}
    {rest.length > 0 && <details className="problems-passed">
      <summary>{rest.length} other {rest.length === 1 ? 'rule' : 'rules'}</summary>
      <FindingList findings={rest} label={`Passed in ${part.name}`} showWhere={assembly ? part.name : undefined} onShow={show} />
    </details>}
    <button type="button" className="check-setup" aria-label={`${assembly ? 'Open' : 'Set up'} ${part.name}`} onClick={() => onOpen(subject)}>{assembly ? 'Open part' : 'Setup'}</button>
  </div>;
}

/** The project's required safety factor, which every check that works one out is held to. */
function SafetyFactor({ value, basis, editable, onChange }: {
  value: number; basis: 'default' | 'set'; editable: boolean; onChange: (value: number) => void;
}) {
  const [problem, setProblem] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('required-safety-factor') ?? '').trim();
    const next = Number(typed);
    const found = typed ? requiredSafetyFactorProblem(next) : 'Type a number.';
    if (found) { setProblem(found); return; }
    setProblem('');
    if (next !== value) onChange(next);
  };
  return <form className="checks-factor" noValidate onSubmit={submit} aria-label="Required safety factor">
    <label>
      <span>Required safety factor</span>
      <input key={value} name="required-safety-factor" inputMode="decimal" defaultValue={String(value)} disabled={!editable}
        aria-describedby="checks-factor-note" aria-invalid={problem ? true : undefined} />
    </label>
    <button type="submit" disabled={!editable}>Set</button>
    {basis === 'set' && editable && <button type="button" className="checks-factor-reset" onClick={() => { setProblem(''); onChange(DEFAULT_REQUIRED_SAFETY_FACTOR); }}>Use {DEFAULT_REQUIRED_SAFETY_FACTOR}</button>}
    <p id="checks-factor-note" className="check-meta">
      {editable ? `${basis === 'set' ? 'Set for this project.' : 'The default.'} Every study, rating and joint is held to it.` : 'The default. Say what this project is for to change it.'}
    </p>
    {problem && <p className="check-problem" role="alert">{problem}</p>}
  </form>;
}

/** What one unit of the budget's currency is in US dollars. Kept in the project, entered by the user, never filled in for them. */
function BudgetRate({ currency, rate, editable, onChange }: { currency: string; rate: number | null; editable: boolean; onChange: (rate: number | null) => void }) {
  const [problem, setProblem] = useState('');
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const typed = String(new FormData(event.currentTarget).get('budget-rate') ?? '').trim();
    const next = Number(typed);
    const found = typed ? budgetRateProblem(currency, next) : 'Type a number.';
    if (found) { setProblem(found); return; }
    setProblem('');
    if (next !== rate) onChange(next);
  };
  return <form className="checks-factor" noValidate onSubmit={submit} aria-label="Budget rate">
    <label>
      <span>1 {currency} is how many US dollars</span>
      <input key={rate ?? 'none'} name="budget-rate" inputMode="decimal" defaultValue={rate === null ? '' : String(rate)} disabled={!editable} placeholder="not entered"
        aria-describedby="checks-rate-note" aria-invalid={problem ? true : undefined} />
    </label>
    <button type="submit" disabled={!editable}>Set</button>
    {rate !== null && editable && <button type="button" className="checks-factor-reset" onClick={() => { setProblem(''); onChange(null); }}>Clear</button>}
    <p id="checks-rate-note" className="check-meta">
      {editable ? 'The library’s list prices are in US dollars, and the budget is in this currency. There is no built-in rate: until you enter one, the budget is not checked.'
        : 'Say what this project is for to keep a rate in it.'}
    </p>
    {problem && <p className="check-problem" role="alert">{problem}</p>}
  </form>;
}

export function ChecksPanel({ report, parts, partChecks, assembly, safetyFactor, canSetSafetyFactor, onSafetyFactor, budget, onBudgetRate, forPerson, onShow, onShowFace, onOpenPart, onRemedy, onClose }: {
  report: ChecksReport;
  parts: CheckedPart[];
  partChecks: ReadonlyMap<string, PartCheck>;
  assembly: boolean;
  safetyFactor: { value: number; basis: 'default' | 'set' };
  canSetSafetyFactor: boolean;
  onSafetyFactor: (value: number) => void;
  /** The stated budget when it is in a currency other than US dollars, with the rate entered for it. */
  budget?: { currency: string; amount: number; rate: number | null } | null;
  onBudgetRate?: (rate: number | null) => void;
  /** Set for a design for a person: the parts of the body, in words, and whether every check is being listed. */
  forPerson?: { noun: string; showAll: boolean; onShowAll: (on: boolean) => void };
  onShow: (target: ShowTarget) => void;
  onShowFace: (subject: CheckedPart, faceKey: string) => void;
  onOpenPart: (subject: CheckedPart) => void;
  /** Put a fix a check offers in the review queue. */
  onRemedy: (remedy: Remedy) => void;
  onClose: () => void;
}) {
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.focus({ preventScroll: true }), []);
  const building = [...partChecks.values()].some(item => item.state === 'building');
  const empty = !report.needs.length && !report.checks.length;
  const detail = (entry: CheckEntry) => {
    if (entry.detail?.kind !== 'findings') return null;
    const subject = parts.find(item => item.part.versionId === entry.detail!.versionId);
    return subject ? <Findings subject={subject} check={partChecks.get(subject.part.versionId)} assembly={assembly} onShowFace={onShowFace} onOpen={onOpenPart} /> : null;
  };
  const need = (item: NeedEntry) => <Row key={item.id} title={item.label} state={item.state} why={item.why} fix={item.fix} show={item.show} onShow={onShow}
    meta={`${item.stated} · ${item.basis}`} />;

  return <section ref={panel} className="precision-queue study-panel checks-panel" aria-label="Checks" tabIndex={-1} aria-busy={building || undefined}>
    <div className="queue-heading">
      <h2>Checks</h2>
      <button type="button" className="panel-close" aria-label="Close checks" onClick={onClose}>×</button>
    </div>
    <div className="study-body">
      <p className={`checks-summary${report.toFix > 0 ? ' has-fixes' : ''}`} role="status">
        <span className="sr-only">{report.documentName}: </span>{summaryText(report)}
      </p>
      {forPerson && <p className="checks-region">
        {forPerson.showAll ? 'Every check is listed.' : `Only the checks that matter on the ${forPerson.noun} are listed${report.narrowedTo?.hidden ? `, and ${report.narrowedTo.hidden} that ${report.narrowedTo.hidden === 1 ? 'does not apply is' : 'do not apply are'} left out` : ''}. A check that fails is always shown.`}
        {' '}<button type="button" onClick={() => forPerson.onShowAll(!forPerson.showAll)}>{forPerson.showAll ? `Only the ${forPerson.noun}'s` : 'Show every check'}</button>
      </p>}
      {building && <p className="check-meta" role="status">Some checks are still reading the solid.</p>}
      <SafetyFactor value={safetyFactor.value} basis={safetyFactor.basis} editable={canSetSafetyFactor} onChange={onSafetyFactor} />
      {budget && onBudgetRate && <BudgetRate currency={budget.currency} rate={budget.rate} editable={canSetSafetyFactor} onChange={onBudgetRate} />}
      {empty ? <p className="study-empty">Nothing is checked yet. State what the design has to do, place parts, and the checks that apply appear here.</p> : <>
        {report.needs.length > 0 && <>
          <h3>Needs</h3>
          <ul className="check-list" aria-label="Needs">{report.needs.map(need)}</ul>
        </>}
        {report.checks.length > 0 && <>
          <h3>Checks</h3>
          <ul className="check-list" aria-label="Checks">
            {report.checks.map(entry => <Row key={entry.id} title={entry.title} state={entry.state} why={entry.why} fix={entry.fix} caution={entry.caution} figures={entry.figures} working={entry.working} remedies={entry.remedies} onRemedy={onRemedy} show={entry.show}
              onShow={onShow} source={entry.source}>{detail(entry)}</Row>)}
          </ul>
        </>}
      </>}
    </div>
  </section>;
}
