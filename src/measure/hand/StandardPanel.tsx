/* The hand assist standard, step by step: where the design is on the way, and for the step on show what it decided,
 * why, and the one thing to do next. Nothing here decides anything itself: standard.ts does, the same way every time.
 * See docs/hand-assist-standard.md. */
import { capital, type Side } from '../../body/sides';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { canonicalJson, type AssemblyDocument, type CadDocument } from '../../precision/documents';
import type { Units } from '../../units/units';
import { Screening } from '../CuffSection';
import { LengthField, Problem, useSteadyDocuments } from '../fields';
import { attempt, StepDecisions, StepRail, useStepFocus } from '../StandardShell';
import type { MeasureSession } from '../useMeasure';
import type { WornGate } from '../worn';
import { settingsProblem, SPRINGS, type HandAssistSettings } from './assist';
import { springLabel } from './parts';
import {
  checksInOrder, inputsOf, standardDesign, standardProgress, STANDARD, STEPS, stepMakes,
  type StandardDesign, type StepId, type StepState,
} from './standard';
import { figureLabel, figureLimits, figureText, figureValue, typedSettings, typeFigure, WEARER_FIGURES, type Typing, type WearerFigure } from './wearerFigures';
import './standard.css';

/** How far an export of the parts has got. */
export interface StandardExport { done: number; of: number; problem?: string; file?: string }
/** Where the open cup grab is, in seconds of its whole run. */
export interface CupGrab { playing: boolean; seconds: number; durationS: number }

interface Props {
  document: AssemblyDocument;
  /** The arms the design is for, where it is for both: the standard is worked on one at a time, each with its own measurements and design code. */
  armTabs?: { sides: readonly Side[]; active: Side; onChange: (side: Side) => void };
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
  /** The cup grab, while it is open. */
  cupGrab: CupGrab | null;
  onMeasure: (photos: boolean) => void;
  onSettings: (settings: HandAssistSettings, field: string) => void;
  onEndField: () => void;
  onFitCuff: () => void;
  onMake: (step: 'rings' | 'cables' | 'springs') => void;
  onUpdate: () => void;
  onPlay: () => void;
  onExport: (design: StandardDesign) => void;
  onClose: () => void;
}

const SHORT: Readonly<Record<StepId, string>> = { measure: 'Measure', cuff: 'Cuff', rings: 'Rings', cables: 'Cables', springs: 'Springs', checks: 'Checks', make: 'Make' };

export function StandardPanel(props: Props) {
  const { document, units, title, exporting, cupGrab, onClose } = props;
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
  const { heading, scroller } = useStepFocus(viewing);
  const go = (next: StepId) => setViewing(next);

  return <aside className="precision-queue standard-panel" aria-label="Hand assist standard">
    <div className="queue-heading">
      <h2>Hand assist standard</h2>
      <span>{STANDARD.id}</span>
      <button type="button" className="panel-close" aria-label="Close the hand assist standard" onClick={onClose}>×</button>
    </div>
    {props.armTabs && <fieldset className="measure-arm standard-arms" disabled={props.locked}>
      <legend>Which arm</legend>
      {props.armTabs.sides.map(arm => <label key={arm}>
        <input type="radio" name={`${id}-arm`} checked={props.armTabs!.active === arm} onChange={() => props.armTabs!.onChange(arm)} />
        {capital(arm)}
      </label>)}
    </fieldset>}
    <div className="standard-head">
      <p className="standard-for">{title}</p>
      <p className="standard-code" role="status" aria-live="polite">
        {design ? <>Design code <strong data-code={design.code}>{design.code}</strong></> : 'No design code until the hand and forearm are measured.'}
      </p>
    </div>
    <StepRail steps={STEPS} short={SHORT} states={progress.states} viewing={viewing} onView={go} />
    <div ref={scroller} className="standard-scroll">
      <section key={viewing} className="standard-step" aria-labelledby={`${id}-title`}>
        <p className="standard-number">Step {index + 1} of {STEPS.length}</p>
        <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>{info.title}</h3>
        <p className="standard-aim">{units.prose(info.aim)}</p>
        <Status state={state} step={viewing} design={design} progress={progress} />
        <Work {...props} step={viewing} design={design} progress={progress} problem={worked.problem} act={act} />
        {step && <StepDecisions step={step} units={units} />}
      </section>
    </div>
    <div className="standard-foot">
      <button type="button" disabled={index === 0} onClick={() => go(STEPS[index - 1]!.id)}>Back</button>
      <span>{exporting && !exporting.file && !exporting.problem ? `Exporting ${exporting.done} of ${exporting.of}…` : cupGrabSaid(cupGrab)}</span>
      <button type="button" disabled={index === STEPS.length - 1} onClick={() => go(STEPS[index + 1]!.id)}>Next step</button>
    </div>
  </aside>;
}

/** Open is not the same as playing: Pause, a step or the slider stops the cup grab, and it stops by itself at its end. */
function cupGrabSaid(grab: CupGrab | null): string {
  if (!grab) return '';
  if (grab.playing) return 'The cup grab is playing';
  if (grab.seconds <= 0) return 'The cup grab is open, waiting at its start';
  if (grab.seconds >= grab.durationS) return 'The cup grab is open, at its end';
  return 'The cup grab is open, paused';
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
      const verbs = { rings: 'Make the rings and linings', cables: 'Make the hand piece and route the cables', springs: 'Make the forearm piece and springs' } as const;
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
    <FiguresFields document={document} units={units} locked={locked} onSettings={onSettings} onEndField={onEndField} />
    {!done && problem && <Problem units={units} className="standard-problem" text={problem} />}
  </>;
}

/** The wearer's own figures, kept with the design as they are typed. */
export function FiguresFields({ document, units, locked, onSettings, onEndField }: {
  document: AssemblyDocument; units: Units; locked: boolean; onSettings: Props['onSettings']; onEndField: () => void;
}) {
  const id = useId();
  const saved = inputsOf(document)?.settings ?? null;
  const key = canonicalJson(saved);
  const [draft, setDraft] = useState<{ from: string; typing: Typing } | null>(null);
  // Undo and Redo change the saved figures under the fields. The typing is dropped then, since it was over other
  // figures: kept, text that was never saved would show again when Redo returns to the figures it was typed over.
  // Typing that is saved stays, because onSettings saves in its handler: by the next render its figures are the saved ones.
  if (draft && draft.from !== key) setDraft(null);
  if (!saved) return null;
  const typing = draft && draft.from === key ? draft.typing : {};
  const typed = (figure: WearerFigure, text: string) => {
    const next = typeFigure(figure, text, saved, typing, units);
    const settings = typedSettings(saved, next);
    const fine = !settingsProblem(settings);
    setDraft({ from: fine ? canonicalJson(settings) : key, typing: next });
    if (fine) onSettings(settings, `figures.${figure.key}`);
  };
  const problem = settingsProblem(typedSettings(saved, typing));
  return <fieldset className="standard-fields" disabled={locked}>
    <legend>The wearer’s figures</legend>
    <div className="measure-grid">
      {WEARER_FIGURES.map(figure => <div key={figure.key} className="standard-figure">
        <label>{figureLabel(figure, units)}
          <input type="text" inputMode="decimal" value={figureText(figure, saved, typing, units)} aria-describedby={`${id}-${figure.key}`}
            aria-invalid={!Number.isFinite(figureValue(figure, saved, typing)) || undefined}
            onChange={event => typed(figure, event.target.value)} onBlur={onEndField} />
        </label>
        <span id={`${id}-${figure.key}`} className="sr-only">{figureLimits(figure, units)}</span>
      </div>)}
    </div>
    {problem ? <Problem units={units} className="standard-problem" text={problem} />
      : <p className="measure-note">Starting values until a clinician measures the wearer’s: the stiffness as the torque that holds the knuckle straight with the wrist level, the stuck finger’s own, and the grip with a spring scale hooked under a middle ring.</p>}
  </fieldset>;
}

function SpringChoice({ locked, onSettings, design, units }: WorkProps) {
  const settings = design!.inputs.settings;
  return <label className="standard-choice">Spring on each cable
    <select value={settings.springItemId ?? ''} disabled={locked} onChange={event => onSettings({ ...settings, springItemId: event.target.value || null }, 'figures.spring')}>
      <option value="">Chosen by the standard</option>
      {SPRINGS.map(spring => <option key={spring.itemId} value={spring.itemId}>{units.prose(springLabel(spring.itemId))}</option>)}
    </select>
  </label>;
}

function Checks({ design, document, units, locked, onSettings, onEndField }: WorkProps & { design: StandardDesign }) {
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
      {failed.length > 0 && <ul>{failed.map(check => <li key={check.id}><strong>{check.label}.</strong> {units.prose(check.text)}</li>)}</ul>}
      <FiguresFields document={document} units={units} locked={locked} onSettings={onSettings} onEndField={onEndField} />
    </div>}
    {!design.figures.springs.some(option => option.fits) && <p className="measure-worn" role="status">
      None of the springs fits this hand within every limit: the checks below say by how much. Nothing powered is offered in its place, so a clinician judges what follows.
    </p>}
    <ul className="measure-hand-checks standard-checks" aria-label="Every check, the springs, the grip and finger force first">
      {checks.map(check => <li key={check.id} data-pass={check.pass}>
        <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
        <div>
          <strong>{check.label}</strong>
          <p>{units.prose(check.text)}</p>
          <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
        </div>
      </li>)}
    </ul>
  </>;
}

function Make({ design, units, progress, locked, exporting, worn, cupGrab, onPlay, onExport }: WorkProps & { design: StandardDesign }) {
  const ready = progress.states.make === 'next';
  const exported = exporting?.file;
  return <>
    <div className="standard-actions">
      <button type="button" className={ready && !cupGrab ? 'is-primary' : undefined} disabled={!ready || cupGrab !== null} onClick={onPlay}>Play the cup grab</button>
    </div>
    {worn && <label className="measure-check standard-tick">
      <input type="checkbox" checked={worn.checked} disabled={locked || !ready} onChange={event => worn.onChange(event.target.checked)} />
      A clinician will check this before anyone wears it
    </label>}
    <div className="standard-actions">
      <button type="button" className={ready && worn?.checked ? 'is-primary' : undefined} disabled={!ready || locked || !worn?.checked || Boolean(exporting && !exporting.file && !exporting.problem)}
        onClick={() => onExport(design)}>Export the parts</button>
    </div>
    {exporting?.problem && <Problem units={units} className="standard-problem" text={exporting.problem} />}
    {exported && <p className="standard-status" data-state="done" role="status">{exported}</p>}
  </>;
}
