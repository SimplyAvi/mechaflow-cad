/* The machine's mass budget in the Layout panel: what the whole machine weighs against what it may, how much of that rides
 * on the moving arm, how much is a chosen part and how much only an allowance, and every line it is added up from. */
import type { Units } from '../units/units';
import { setMassTarget } from './edit';
import { Figure } from './fields';
import { isChosen, massKindNames, type MassBudget, type MassKind, type MassLine } from './massBudget';
import type { LayoutSession } from './useLayout';

const targetNote = {
  requirement: 'From the weight limit this design states. Change it there.',
  set: (defaultKg: number | null, text: (kg: number) => string) => `Set here. Clear it to ${defaultKg === null ? 'go without a target' : `go back to the ${text(defaultKg)} default for a wearable arm`}.`,
  default: 'The usual limit for a wearable arm, machine and tool together. Type another figure to change it.',
} as const;

/** The segments of the bar, lightest claim last: what is chosen, what is only an allowance, what is a guess from size. */
const SEGMENTS: { id: 'chosen' | 'allowance' | 'estimate'; label: string; of: (budget: MassBudget) => number }[] = [
  { id: 'chosen', label: 'Chosen parts', of: budget => budget.byKind.part + budget.byKind.stated },
  { id: 'allowance', label: 'Allowance', of: budget => budget.byKind.allowance },
  { id: 'estimate', label: 'Estimated from size', of: budget => budget.byKind.estimate },
];

const tagOf = (kind: MassKind): string | null => isChosen(kind) ? null : massKindNames[kind];

function Line({ line, units, session }: { line: MassLine; units: Units; session: LayoutSession }) {
  const target = line.standInId ?? line.cableId;
  const tags = <>
    <span className="layout-tag" title={line.side === 'arm' ? 'Moves with the arm' : 'Stays on the back'}>{line.side === 'arm' ? 'Arm' : 'Back'}</span>
    {tagOf(line.kind) && <span className={`layout-tag ${line.kind === 'allowance' ? 'is-allowance' : ''}`}>{tagOf(line.kind)}</span>}
  </>;
  const body = <>
    <span>{line.name}</span>
    {tags}
    <span className="layout-figure" title={line.basis}>{units.text('mass', line.kg)}</span>
  </>;
  return target
    ? <button type="button" className="layout-row" aria-label={`${line.name}, ${units.text('mass', line.kg)}, ${line.basis}. Select to change`} onClick={() => session.select(target)}>{body}</button>
    : <div className="layout-row is-static" role="group" aria-label={`${line.name}, ${units.text('mass', line.kg)}, ${line.basis}`}>{body}</div>;
}

function Gap({ gap, session }: { gap: MassBudget['gaps'][number]; session: LayoutSession }) {
  const target = gap.standInId ?? gap.cableId;
  const body = <><span>{gap.name}</span><span className="layout-tag is-gap">No mass yet</span></>;
  return target
    ? <button type="button" className="layout-row" aria-label={`${gap.name}, no mass yet. Select to give it one`} onClick={() => session.select(target)}>{body}</button>
    : <div className="layout-row is-static" role="group" aria-label={`${gap.name}, no mass yet`}>{body}</div>;
}

export function MassBudgetSection({ budget, units, locked, session }: { budget: MassBudget; units: Units; locked: boolean; session: LayoutSession }) {
  const { target, totalKg } = budget;
  const scaleKg = Math.max(totalKg, target?.kg ?? 0) || 1;
  const share = (kg: number) => `${Math.min(100, kg / scaleKg * 100)}%`;
  const over = budget.marginKg !== null && budget.marginKg < 0;
  const floor = budget.gaps.length > 0 || budget.pending.length > 0;
  const text = (kg: number) => units.text('mass', kg);
  const summary = `${text(totalKg)}${target ? ` of the ${text(target.kg)} target` : ''}: ${SEGMENTS.filter(item => item.of(budget) > 0).map(item => `${item.label.toLowerCase()} ${text(item.of(budget))}`).join(', ') || 'nothing weighed yet'}`;

  return <section aria-label="Machine mass" className="mass-budget">
    <h3>Machine mass</h3>
    <div className="mass-headline">
      <p><strong>{text(totalKg)}</strong>{floor && <span className="mass-floor"> so far</span>}{target && <> of {text(target.kg)}</>}</p>
      {budget.marginKg !== null && <span className={`layout-tag ${over ? 'is-fail' : floor ? '' : 'is-pass'}`}>
        {over ? `${text(-budget.marginKg)} over` : `${text(budget.marginKg)} ${floor ? 'left so far' : 'to spare'}`}
      </span>}
    </div>
    <div className="mass-bar" role="img" aria-label={summary}>
      {SEGMENTS.map(item => item.of(budget) > 0 && <span key={item.id} className={`mass-segment is-${item.id}`} style={{ width: share(item.of(budget)) }} />)}
      {target && <span className="mass-tick" style={{ left: share(target.kg) }} />}
    </div>
    <dl className="mass-split" aria-label="Where the weight is">
      {SEGMENTS.map(item => <div key={item.id}>
        <dt><span className={`mass-swatch is-${item.id}`} aria-hidden="true" />{item.label}</dt>
        <dd>{text(item.of(budget))}</dd>
      </div>)}
      <div className="is-side"><dt>On the moving arm</dt><dd>{text(budget.armKg)}</dd></div>
      <div><dt>On the back</dt><dd>{text(budget.backKg)}</dd></div>
    </dl>
    {budget.gaps.length > 0 && <p className="layout-note is-warning">No mass yet: {budget.gaps.map(gap => gap.name).join(', ')}. The total is only a floor.</p>}
    {budget.pending.length > 0 && <p className="layout-note is-warning">Still being built: {budget.pending.join(', ')}. Their weight is not counted yet.</p>}
    <div className="layout-fields mass-target">
      <Figure label="Target" quantity="mass" value={target?.kg ?? null} units={units} disabled={locked || target?.source === 'requirement'} empty="no target"
        onApply={value => session.change(current => setMassTarget(current, value), 'Set weight target', value === null ? 'Took away the weight target.' : 'Set the weight target.')} />
    </div>
    <p className="layout-note">{target ? target.source === 'set' ? targetNote.set(budget.defaultKg, text) : targetNote[target.source] : 'Nothing says what this machine may weigh. Type a target to see the margin; a wearable arm is held to 5 kg.'}</p>
    {budget.lines.length + budget.gaps.length > 0 && <details className="mass-lines" open>
      <summary>What it is added up from ({budget.lines.length}{budget.gaps.length > 0 && `, ${budget.gaps.length} with no mass`})</summary>
      <ul className="layout-list">
        {budget.lines.map(line => <li key={line.id}><Line line={line} units={units} session={session} /></li>)}
        {budget.gaps.map((gap, i) => <li key={`gap-${i}`}><Gap gap={gap} session={session} /></li>)}
      </ul>
      <p className="layout-note">Parts not mounted on the layout count on the back. An allowance is a stated mass kept as room for something not chosen yet.</p>
    </details>}
  </section>;
}
