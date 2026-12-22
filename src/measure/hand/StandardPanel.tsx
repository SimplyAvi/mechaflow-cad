/* The hand assist standard, step by step: where the design is on the way, and for the step on show what it decided,
 * why, and the one thing to do next. Nothing here decides anything itself: standard.ts does, the same way every time.
 * See docs/hand-assist-standard.md. */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { canonicalJson, type AssemblyDocument, type CadDocument } from '../../precision/documents';
import type { Units } from '../../units/units';
import { Screening } from '../CuffSection';
import { LengthField, useSteadyDocuments } from '../fields';
import type { MeasureSession } from '../useMeasure';
import type { WornGate } from '../worn';
import { ASSIST_LIMITS, settingsProblem, SPRINGS, type HandAssistSettings } from './assist';
import { springLabel } from './parts';
import {
  checksInOrder, inputsOf, standardDesign, standardProgress, STANDARD, STEPS, stepMakes,
  type StandardDesign, type StepId, type StepState, type Value,
} from './standard';
import './standard.css';

/** How far an export of the parts has got. */
export interface StandardExport { done: number; of: number; problem?: string; file?: string }

interface Props {
  document: AssemblyDocument;
  documents: readonly CadDocument[];
  session: MeasureSession;
  units: Units;
  locked: boolean;
  /** Who it is for, as the design says: "Left hand and fingers". */
  title: string;
  /** The simulated arm the design was started from, whose hand's sizes can be taken. */
  sampleHand: { lengthMm: number; breadthMm: number } | null;
  exporting: StandardExport | null;
  worn: WornGate | null;
  /** The cup grab is playing. */
  playing: boolean;
  onMeasure: (photos: boolean) => void;
  onSettings: (settings: HandAssistSettings, field: string) => void;
  onEndField: () => void;
  onFitCuff: () => void;
  onMake: (step: 'rings' | 'cables' | 'springs') => void;
  onUpdate: () => void;
  onPlay: () => void;
  onOpenWrist: () => void;
  onExport: (design: StandardDesign) => void;
  onClose: () => void;
}

const SHORT: Readonly<Record<StepId, string>> = { measure: 'Measure', cuff: 'Cuff', rings: 'Rings', cables: 'Cables', springs: 'Springs', checks: 'Checks', make: 'Make' };
const STATE_WORDS: Readonly<Record<StepState, string>> = { done: 'done', next: 'to do next', later: 'not yet', update: 'needs an update', pass: 'passes', fail: 'fails' };

const attempt = <T,>(work: () => T): { value: T | null; problem: string } => {
  try { return { value: work(), problem: '' }; } catch (cause) { return { value: null, problem: cause instanceof Error ? cause.message : String(cause) }; }
};

export function StandardPanel(props: Props) {
  const { document, units, title, exporting, playing, onClose } = props;
  const documents = useSteadyDocuments(props.documents);
  const id = useId();
  const inputs = useMemo(() => inputsOf(document, documents), [document, documents]);
  const worked = useMemo(() => inputs ? attempt(() => standardDesign(inputs)) : { value: null, problem: 'Measure the forearm and the hand first.' }, [inputs]);
  const design = worked.value;
  const progress = useMemo(() => standardProgress(document, documents, design), [document, documents, design]);

  // It opens on the step to do next. A step's own action that gets it done moves the view on to the next step not yet
  // done, so passing checks are read before the parts are made; typing a figure never moves it.
  const [viewing, setViewing] = useState<StepId>(progress.current);
  const [acted, setActed] = useState<StepId | null>(null);
  if (acted && progress.states[acted] === 'done') {
    setActed(null);
    if (viewing === acted) {
      const from = STEPS.findIndex(step => step.id === acted);
      setViewing(STEPS.slice(from + 1).find(step => progress.states[step.id] !== 'done')?.id ?? progress.current);
    }
  }
  /** A step's action, which moves the view on once the step is done. */
  const act = (action: () => void) => { setActed(viewing); action(); };
  const index = STEPS.findIndex(step => step.id === viewing);
  const step = design?.steps[index] ?? null;
  const info = STEPS[index]!;
  const state = progress.states[viewing];
  const heading = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  // Another step opens at its top, with its heading focused for a screen reader.
  useEffect(() => {
    if (moved.current) {
      if (scroller.current) scroller.current.scrollTop = 0;
      heading.current?.focus({ preventScroll: true });
    }
    moved.current = true;
  }, [viewing]);
  const go = (next: StepId) => setViewing(next);

  return <aside className="precision-queue standard-panel" aria-label="Hand assist standard">
    <div className="queue-heading">
      <h2>Hand assist standard</h2>
      <span>{STANDARD.id}</span>
      <button type="button" className="panel-close" aria-label="Close the hand assist standard" onClick={onClose}>×</button>
    </div>
    <div className="standard-head">
      <p className="standard-for">{title}</p>
      <p className="standard-code" role="status" aria-live="polite">
        {design ? <>Design code <strong data-code={design.code}>{design.code}</strong></> : 'No design code until the hand and forearm are measured.'}
      </p>
    </div>
    <nav className="standard-rail" aria-label="Steps of the standard">
      <ol>
        {STEPS.map((item, i) => <li key={item.id} data-state={progress.states[item.id]}>
          <button type="button" aria-current={item.id === viewing ? 'step' : undefined} onClick={() => go(item.id)}
            aria-label={`Step ${i + 1}: ${item.title}, ${STATE_WORDS[progress.states[item.id]]}`}>
            <span className="standard-dot" aria-hidden="true">{progress.states[item.id] === 'done' || progress.states[item.id] === 'pass' ? '✓' : progress.states[item.id] === 'fail' ? '!' : i + 1}</span>
            <span className="standard-short" aria-hidden="true">{SHORT[item.id]}</span>
          </button>
        </li>)}
      </ol>
    </nav>
    <div ref={scroller} className="standard-scroll">
      <section key={viewing} className="standard-step" aria-labelledby={`${id}-title`}>
        <p className="standard-number">Step {index + 1} of {STEPS.length}</p>
        <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>{info.title}</h3>
        <p className="standard-aim">{info.aim}</p>
        <Status state={state} step={viewing} design={design} progress={progress} />
        <Work {...props} step={viewing} design={design} progress={progress} problem={worked.problem} act={act} />
        {step && <>
          <h4>Decided</h4>
          <dl className="standard-decided">
            {step.decided.map(item => <div key={item.label}><dt>{item.label}</dt><dd>{shown(item.value, units)}</dd></div>)}
          </dl>
          {step.tables.map(table => <table key={table.caption} className="standard-table">
            <caption>{table.caption}</caption>
            <thead><tr><th scope="col"><span className="sr-only">Which</span></th>{table.columns.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
            <tbody>{table.rows.map(row => <tr key={row.label}><th scope="row">{row.label}</th>{row.cells.map((cell, i) => <td key={i}>{shown(cell, units)}</td>)}</tr>)}</tbody>
          </table>)}
          <h4>Why</h4>
          <ul className="standard-why">{step.why.map(line => <li key={line}>{line}</li>)}</ul>
        </>}
      </section>
    </div>
    <div className="standard-foot">
      <button type="button" disabled={index === 0} onClick={() => go(STEPS[index - 1]!.id)}>Back</button>
      <span>{exporting && !exporting.file && !exporting.problem ? `Exporting ${exporting.done} of ${exporting.of}…` : playing ? 'The cup grab is playing' : ''}</span>
      <button type="button" disabled={index === STEPS.length - 1} onClick={() => go(STEPS[index + 1]!.id)}>Next step</button>
    </div>
  </aside>;
}

/** A decided figure in the user's units, to the three figures a tape or calipers read. The design sheet keeps the
 * millimetres to the places the standard gives. */
function shown(value: Value, units: Units): string {
  if ('mm' in value) return units.text('length', value.mm);
  if ('mmRange' in value) return `${units.figure('length', value.mmRange[0])} to ${units.text('length', value.mmRange[1])}`;
  return value.text;
}

function Status({ state, step, design, progress }: { state: StepState; step: StepId; design: StandardDesign | null; progress: ReturnType<typeof standardProgress> }) {
  const made = stepMakes(step);
  let text: ReactNode = null;
  if (state === 'done') {
    text = step === 'measure' ? 'Measured. Every step after this is worked out from these numbers.'
      : step === 'cuff' ? 'The cuff is in the design.' : `In the design: ${made.join(', ')}.`;
  } else if (state === 'update') text = 'The measurements or the wearer’s figures changed since this was made. Update it to match.';
  else if (state === 'pass') text = `All ${design!.figures.checks.length} checks pass. This design is to the standard.`;
  else if (state === 'fail') {
    const failed = design!.figures.checks.filter(check => !check.pass).length;
    text = `${failed} of ${design!.figures.checks.length} checks fail. The design is not to the standard until they pass.`;
  } else if (state === 'later') {
    text = progress.states.measure !== 'done' ? 'Measure the hand and forearm first.'
      : step === 'make' ? 'Every piece made and every check passing comes first.'
      : step === 'checks' ? `${BUILT.some(id => progress.states[id] === 'update') ? 'Update the pieces to these figures' : 'Make the cuff, rings, cables and springs'} first. As the design stands, ${design!.passes ? 'every check passes' : `${design!.figures.checks.filter(check => !check.pass).length} of ${design!.figures.checks.length} checks fail`}.`
      : step === 'rings' ? 'Fit the cuff first: the springs ride on it.'
      : step === 'cables' ? 'Make the rings first: the cables run from them.'
      : 'Route the cables first: the springs keep them taut.';
  }
  if (!text) return null;
  return <p className="standard-status" data-state={state} role="status">{text}</p>;
}

type WorkProps = Props & {
  step: StepId; design: StandardDesign | null; progress: ReturnType<typeof standardProgress>; problem: string;
  act: (action: () => void) => void;
};
const BUILT = ['cuff', 'rings', 'cables', 'springs'] as const;

/** What there is to do on a step: the fields it asks for, and its one main action. */
function Work(props: WorkProps) {
  const { step, design, progress, locked, onFitCuff, onMake, onUpdate, problem, act } = props;
  const [screening, setScreening] = useState(false);
  const asked = useRef<HTMLButtonElement>(null);
  const state = progress.states[step];
  // The checks wait on any piece made to other figures, so they offer the update too.
  const update = (state === 'update' || (step === 'checks' && BUILT.some(id => progress.states[id] === 'update'))) && <div className="standard-actions">
    <button type="button" className="is-primary" disabled={locked} onClick={() => act(onUpdate)}>Update to these measurements</button>
    {progress.edited.length > 0 && <p className="measure-note">Edited by hand, and kept as they are: {progress.edited.join(', ')}. Replace them from Measurements.</p>}
  </div>;

  switch (step) {
    case 'measure': return <Measure {...props} problem={problem} />;
    case 'cuff': return <>
      {state === 'next' && !screening && <div className="standard-actions">
        <button ref={asked} type="button" className="is-primary" disabled={locked} aria-expanded={false} onClick={() => setScreening(true)}>Fit the cuff…</button>
      </div>}
      {state === 'next' && screening && <Screening action="Fit the cuff" onClear={() => { setScreening(false); act(onFitCuff); }}
        onCancel={() => { setScreening(false); requestAnimationFrame(() => asked.current?.focus()); }} />}
      {update}
    </>;
    case 'rings': case 'cables': case 'springs': {
      const verbs = { rings: 'Make the rings and linings', cables: 'Make the hand piece and route the cables', springs: 'Make the spring housing and springs' } as const;
      return <>
        {step === 'springs' && design && <SpringChoice {...props} />}
        {state === 'next' && <div className="standard-actions">
          <button type="button" className="is-primary" disabled={locked} onClick={() => act(() => onMake(step))}>{verbs[step]}</button>
          <p className="measure-note">Adds {stepMakes(step).join(' and ').toLowerCase()} to the design, in one step Undo takes back.</p>
        </div>}
        {update}
      </>;
    }
    case 'checks': return design ? <>{update}<Checks {...props} design={design} /></> : null;
    case 'make': return design ? <Make {...props} design={design} /> : null;
  }
}

function Measure({ document, session, units, locked, sampleHand, progress, problem, onMeasure, onSettings, onEndField, act }: WorkProps) {
  const reference = document.measuredReference;
  const hand = reference?.hand ?? { lengthMm: null, breadthMm: null };
  const setHand = (key: 'lengthMm' | 'breadthMm', value: number | null) => session.change(next => {
    next.hand = { ...(next.hand ?? { lengthMm: null, breadthMm: null }), [key]: value };
  }, 'Edit hand size', `hand.${key}`);
  const done = progress.states.measure === 'done';
  return <>
    <div className="standard-actions">
      <button type="button" className={reference?.readings.some(item => item.circumferenceMm !== null) ? undefined : 'is-primary'} disabled={locked} onClick={() => onMeasure(true)}>Measure the forearm from photos</button>
      <button type="button" disabled={locked} onClick={() => onMeasure(false)}>Open the readings</button>
    </div>
    <fieldset className="standard-fields" disabled={locked}>
      <legend>The hand</legend>
      <div className="measure-grid">
        <label>Length, crease to fingertip ({units.unit('length')})
          <LengthField label="Hand length, wrist crease to middle fingertip" value={hand.lengthMm} units={units} disabled={locked}
            onType={value => setHand('lengthMm', value)} onLeave={session.endField} />
        </label>
        <label>Breadth at the knuckles ({units.unit('length')})
          <LengthField label="Hand breadth across the knuckles" value={hand.breadthMm} units={units} disabled={locked}
            onType={value => setHand('breadthMm', value)} onLeave={session.endField} />
        </label>
      </div>
      {sampleHand && reference && (hand.lengthMm !== sampleHand.lengthMm || hand.breadthMm !== sampleHand.breadthMm) && <div className="standard-actions">
        <button type="button" className="is-primary" onClick={() => act(() => session.change(next => { next.hand = { ...sampleHand }; }, 'Take the simulated hand'))}>
          Use the simulated hand, {units.text('length', sampleHand.lengthMm)} by {units.text('length', sampleHand.breadthMm)}
        </button>
      </div>}
    </fieldset>
    <FiguresFields document={document} locked={locked} onSettings={onSettings} onEndField={onEndField} />
    {!done && problem && <p className="standard-problem" role="alert">{problem}</p>}
  </>;
}

type Draft = { openPullN: string; wristEffortNm: string; wristRaiseDeg: string; graspsPerDay: string };
const FIELDS: { key: keyof Draft; label: string }[] = [
  { key: 'openPullN', label: 'Pull that straightens a finger (N)' },
  { key: 'wristEffortNm', label: 'Comfortable wrist lift (N·m)' },
  { key: 'wristRaiseDeg', label: 'Comfortable wrist raise (°)' },
  { key: 'graspsPerDay', label: 'Grasps a day' },
];

/** The wearer's own figures, kept with the design as they are typed. */
function FiguresFields({ document, locked, onSettings, onEndField }: { document: AssemblyDocument; locked: boolean; onSettings: Props['onSettings']; onEndField: () => void }) {
  const id = useId();
  const saved = inputsOf(document)?.settings ?? null;
  const key = canonicalJson(saved);
  const [draft, setDraft] = useState<{ from: string; values: Draft } | null>(null);
  if (!saved) return null;
  const current: Draft = draft && draft.from === key ? draft.values
    : { openPullN: String(saved.openPullN), wristEffortNm: String(saved.wristEffortNm), wristRaiseDeg: String(saved.wristRaiseDeg), graspsPerDay: String(saved.graspsPerDay) };
  const typed = (field: keyof Draft, text: string) => {
    const values = { ...current, [field]: text };
    const number = (value: string) => value.trim() ? Number(value) : Number.NaN;
    const next: HandAssistSettings = { ...saved, openPullN: number(values.openPullN), wristEffortNm: number(values.wristEffortNm), wristRaiseDeg: number(values.wristRaiseDeg), graspsPerDay: number(values.graspsPerDay) };
    const fine = !settingsProblem(next);
    setDraft({ from: fine ? canonicalJson(next) : key, values });
    if (fine) onSettings(next, `figures.${field}`);
  };
  const problem = (() => {
    const number = (value: string) => value.trim() ? Number(value) : Number.NaN;
    return settingsProblem({ ...saved, openPullN: number(current.openPullN), wristEffortNm: number(current.wristEffortNm), wristRaiseDeg: number(current.wristRaiseDeg), graspsPerDay: number(current.graspsPerDay) });
  })();
  return <fieldset className="standard-fields" disabled={locked}>
    <legend>The wearer’s figures</legend>
    <div className="measure-grid">
      {FIELDS.map(({ key: field, label }) => {
        const limits = ASSIST_LIMITS[field];
        return <div key={field} className="standard-figure">
          <label>{label}
            <input type="text" inputMode="decimal" value={current[field]} aria-describedby={`${id}-${field}`}
              aria-invalid={!current[field].trim() || !Number.isFinite(Number(current[field])) || undefined}
              onChange={event => typed(field, event.target.value)} onBlur={onEndField} />
          </label>
          <span id={`${id}-${field}`} className="sr-only">From {limits[0]} to {limits[1]}</span>
        </div>;
      })}
    </div>
    {problem ? <p className="standard-problem" role="alert">{problem}</p>
      : <p className="measure-note">Starting values until a clinician measures the wearer’s: the pull with the wrist level, the stuck finger’s stiffness alone.</p>}
  </fieldset>;
}

function SpringChoice({ locked, onSettings, design }: WorkProps) {
  const settings = design!.inputs.settings;
  return <label className="standard-choice">Spring on each cable
    <select value={settings.springItemId ?? ''} disabled={locked} onChange={event => onSettings({ ...settings, springItemId: event.target.value || null }, 'figures.spring')}>
      <option value="">Chosen by the standard</option>
      {SPRINGS.map(spring => <option key={spring.itemId} value={spring.itemId}>{springLabel(spring.itemId)}</option>)}
    </select>
  </label>;
}

function Checks({ design, document, locked, onSettings, onEndField, onOpenWrist }: WorkProps & { design: StandardDesign }) {
  const id = useId();
  const checks = checksInOrder(design.figures);
  const failed = checks.filter(check => !check.pass);
  // Once the figures are being typed here the box stays, since the keystroke that makes the last check pass would
  // otherwise unmount the field in use and drop its focus.
  const [fixing, setFixing] = useState(false);
  if (failed.length > 0 && !fixing) setFixing(true);
  return <>
    {(failed.length > 0 || fixing) && <div className="standard-fix" role="group" aria-labelledby={`${id}-fix`}>
      <p id={`${id}-fix`}><strong>What to change.</strong> Each failing check says what would make it pass. Change only what the wearer can really do: measure it with a clinician.</p>
      {failed.length > 0 && <ul>{failed.map(check => <li key={check.id}><strong>{check.label}.</strong> {check.text}</li>)}</ul>}
      <FiguresFields document={document} locked={locked} onSettings={onSettings} onEndField={onEndField} />
    </div>}
    {design.figures.needsSensors && <div className="measure-worn" role="alert">
      <p>The wrist alone cannot open this hand without strain. The other way is the wrist motion sensors: Wrist control reads the wrist and drives a gripper, and that is powered. The standard adds no motor by itself.</p>
      <div className="standard-actions"><button type="button" onClick={onOpenWrist}>Open Wrist control</button></div>
    </div>}
    <ul className="measure-hand-checks standard-checks" aria-label="Every check, wrist effort and finger force first">
      {checks.map(check => <li key={check.id} data-pass={check.pass}>
        <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
        <div>
          <strong>{check.label}</strong>
          <p>{check.text}</p>
          <details><summary>Where the limit comes from</summary><p>{check.basis}</p></details>
        </div>
      </li>)}
    </ul>
  </>;
}

function Make({ design, progress, locked, exporting, worn, playing, onPlay, onExport }: WorkProps & { design: StandardDesign }) {
  const ready = progress.states.make === 'next';
  const exported = exporting?.file;
  return <>
    <div className="standard-actions">
      <button type="button" className={ready && !playing ? 'is-primary' : undefined} disabled={!ready || playing} onClick={onPlay}>Play the cup grab</button>
    </div>
    {worn && <label className="measure-check standard-tick">
      <input type="checkbox" checked={worn.checked} disabled={locked || !ready} onChange={event => worn.onChange(event.target.checked)} />
      A clinician will check this before anyone wears it
    </label>}
    <div className="standard-actions">
      <button type="button" className={ready && worn?.checked ? 'is-primary' : undefined} disabled={!ready || locked || !worn?.checked || Boolean(exporting && !exporting.file && !exporting.problem)}
        onClick={() => onExport(design)}>Export the parts</button>
    </div>
    {exporting?.problem && <p className="standard-problem" role="alert">{exporting.problem}</p>}
    {exported && <p className="standard-status" data-state="done" role="status">{exported}</p>}
  </>;
}
