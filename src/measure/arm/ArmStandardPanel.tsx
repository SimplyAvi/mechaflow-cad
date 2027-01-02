/* The arm assist standard, step by step: where the design is on the way, and for the step on show what it decided, why, what
 * passes or fails and what would make a failure pass. Nothing here decides anything: standard.ts does, the same way every time.
 * See docs/arm-assist-standard.md. */
import { useDeferredValue, useId, useMemo, useState } from 'react';
import type { AssemblyDocument } from '../../precision/documents';
import { capital, type Side } from '../../body/sides';
import type { Units } from '../../units/units';
import type { SampleArm } from '../sample/arms';
import type { HandAssistSettings } from '../hand/assist';
import { Problem } from '../fields';
import { FiguresFields } from '../hand/StandardPanel';
import { attempt, StepDecisions, StepRail, useStepFocus } from '../StandardShell';
import '../hand/standard.css';
import './arm.css';
import { armDesignOf, armProgress, handEndOf, inputsOf, type ArmProgress, type StepState } from './progress';
import { DONNING_HEADING, donningTables, type Donning } from './donning';
import { stopWords } from './everyday';
import type { EverydayState } from './useEveryday';
import { ARM_STANDARD, handEndNames, STEPS, stillToMeasure, type ArmCheck, type ArmDesign, type ArmLimit, type HandEnd, type StepId } from './standard';

/** How far an export of the parts has got. */
export interface ArmExport { done: number; of: number; problem?: string; file?: string }

interface Props {
  document: AssemblyDocument;
  units: Units;
  locked: boolean;
  /** Who it is for, as the design says: "Left shoulder, upper arm, elbow and forearm". */
  title: string;
  /** The simulated arms of the design's side, which its measurements can be taken from. */
  arms: readonly SampleArm[];
  /** The arms the design is for, where it is for both: the standard is worked on one at a time, each with its own measurements and design code. */
  armTabs?: { sides: readonly Side[]; active: Side; onChange: (side: Side) => void };
  safetyFactor: number;
  exporting: ArmExport | null;
  /** The design code a clinician was told to check, if any, and the tick for another. */
  cleared: string | null;
  onClinician: (code: string, ticked: boolean) => void;
  onSimulated: (armId: string) => void;
  onMeasure: (photos: boolean) => void;
  onSettings: (settings: HandAssistSettings, field: string) => void;
  onEndField: () => void;
  onHandEnd: (handEnd: HandEnd) => void;
  onDraw: () => void;
  onOpenLayout: () => void;
  onExport: (design: ArmDesign) => void;
  /** The out-of-the-way checks as the app works them out on the worn body, or null where no one is wearing the design. */
  everyday: EverydayState | null;
  /** Whether the activities are being played in the view, and the way to open them there. */
  activitiesOpen: boolean;
  onActivities: () => void;
  /** Whether the arm assist is being used in the view, its faults made to happen, stopped and repaired, and the way to
   * open that there. */
  inUseOpen: boolean;
  onInUse: () => void;
  onClose: () => void;
}

const SHORT: Readonly<Record<StepId, string>> = { body: 'Body', cuffs: 'Cuffs', hand: 'Hand', motors: 'Motors', lift: 'Lift', motor: 'Motor', mass: 'Mass', everyday: 'Daily', summary: 'Result' };

/** The everyday step's own checks once they are worked out, or none. */
const everydayChecks = (everyday: EverydayState | null): ArmCheck[] => everyday?.status === 'ready' ? everyday.everyday.checks : [];
/** The limits stated beside the result: the design's, and once the worn body is worked out, its own. */
const statedLimits = (design: ArmDesign, everyday: EverydayState | null): ArmLimit[] => [...design.limits, ...(everyday?.status === 'ready' ? everyday.everyday.limits : [])];

export function ArmStandardPanel(props: Props) {
  const { units, title, exporting, onClose } = props;
  const id = useId();
  // Dragging a point of the layout changes the document many times a second; the checks follow it when it settles.
  const document = useDeferredValue(props.document);
  const inputs = useMemo(() => inputsOf(document, props.safetyFactor), [document, props.safetyFactor]);
  const worked = useMemo(() => inputs ? attempt(() => armDesignOf(document, props.safetyFactor)) : { value: null, problem: 'Pick a simulated arm or measure the forearm first.' }, [inputs, document, props.safetyFactor]);
  const design = worked.value;
  // No design is a refusal unless what stopped the standard is what it still waits to be told. A short forearm with no
  // hand typed is refused for its forearm, so the reason is compared, not whether anything is still to measure.
  const refusedMeasured = inputs !== null && !design && worked.problem !== stillToMeasure(inputs);
  const progress = useMemo(() => armProgress(document, design), [document, design]);

  const [viewing, setViewing] = useState<StepId>(progress.current);
  const [acted, setActed] = useState<StepId | null>(null);
  if (acted && progress.states[acted] !== 'next' && progress.states[acted] !== 'update') {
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
  // The rail reads the everyday step's verdict from its own checks: they are worked out in the app, apart from the design.
  const daily = everydayChecks(props.everyday);
  const states: ArmProgress['states'] = props.everyday?.status === 'ready' ? { ...progress.states, everyday: daily.some(check => !check.pass) ? 'fail' : 'pass' }
    : progress.states.everyday === 'done' ? { ...progress.states, everyday: 'later' } : progress.states;
  const state = states[viewing];
  const { heading, scroller } = useStepFocus(viewing);

  return <aside className="precision-queue standard-panel arm-standard" aria-label="Arm assist standard">
    <div className="queue-heading">
      <h2>Arm assist standard</h2>
      <span>{ARM_STANDARD.id}</span>
      <button type="button" className="panel-close" aria-label="Close the arm assist standard" onClick={onClose}>×</button>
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
      <p className="standard-code" role="status" aria-live="polite" data-refused={refusedMeasured || undefined}>
        {design ? <>Design code <strong data-code={design.code}>{design.code}</strong></>
          : refusedMeasured ? 'No design code: this arm is refused. Step 1 says why.' : 'No design code until the arm is measured.'}
      </p>
    </div>
    <StepRail steps={STEPS} short={SHORT} states={states} viewing={viewing} onView={setViewing} />
    <div ref={scroller} className="standard-scroll">
      <section key={viewing} className="standard-step" aria-labelledby={`${id}-title`}>
        <p className="standard-number">Step {index + 1} of {STEPS.length}</p>
        <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>{info.title}</h3>
        <p className="standard-aim">{units.prose(info.aim)}</p>
        <Status state={state} step={viewing} design={design} progress={progress} everyday={props.everyday} units={units} />
        <Work {...props} document={props.document} step={viewing} design={design} progress={progress} problem={worked.problem} refused={inputs ? worked.problem : ''} act={act} />
        {step && <StepDecisions step={step} units={units} />}
        {design && viewing !== 'summary' && <CheckList checks={viewing === 'everyday' ? daily : design.checks.filter(check => check.step === viewing)} label={`Checks of ${info.title.toLowerCase()}`} units={units} />}
        {design && viewing === 'everyday' && props.everyday?.status === 'ready' && props.everyday.everyday.donning && <PuttingOn donning={props.everyday.everyday.donning} units={units} />}
        {design && viewing !== 'summary' && <DayToDay checks={design.dayToDay.filter(check => check.step === viewing)} limits={statedLimits(design, props.everyday).filter(limit => limit.step === viewing)} units={units} />}
      </section>
    </div>
    <div className="standard-foot">
      <button type="button" disabled={index === 0} onClick={() => setViewing(STEPS[index - 1]!.id)}>Back</button>
      <span>{exporting && !exporting.file && !exporting.problem ? `Exporting ${exporting.done} of ${exporting.of}…` : ''}</span>
      <button type="button" disabled={index === STEPS.length - 1} onClick={() => setViewing(STEPS[index + 1]!.id)}>Next step</button>
    </div>
  </aside>;
}

function Status({ state, step, design, progress, everyday, units }: { units: Units; state: StepState; step: StepId; design: ArmDesign | null; progress: ArmProgress; everyday: EverydayState | null }) {
  let text: string | null = null;
  const failed = design?.failures.length ?? 0;
  if (step === 'everyday' && design) {
    if (everyday?.status === 'problem') return <Problem units={units} className="standard-problem" text={everyday.problem} />;
    const checks = everydayChecks(everyday), failing = checks.filter(check => !check.pass).length;
    text = !everyday ? 'Shown once the person is in the view wearing the arm assist.'
      : everyday.status === 'loading' ? 'Loading the lifelike body…'
      : everyday.status === 'working' ? everyday.reaching ? `Reaching each buckle and strap with the other hand, ${everyday.reaching.done + 1} of ${everyday.reaching.of}…` : `Working out activity ${everyday.done + 1} of ${everyday.of}…`
      : failing ? `${failing} of ${checks.length} checks of this step fail. They are not yet part of the result in step ${STEPS.length}.`
      : `All ${checks.length} checks of this step pass.`;
  }
  else if (step === 'summary' && design) text = design.passes ? `All ${design.checks.length} checks pass. This design is to the standard.` : `${failed} of ${design.checks.length} checks fail. The design is not to the standard until they pass.`;
  else if (state === 'update') {
    const why = progress.earlierDrawing ? 'The standard now draws this arm differently from when it was drawn' : 'The person’s sizes changed since the arm was drawn';
    text = progress.missing ? 'The drawn arm is missing a point the standard drew. Draw it again.'
      : progress.edited ? `${why}, and the layout was moved by hand. It is kept as it is until you draw the arm again, which replaces it.`
      : `${why}. Draw it again to match.`;
  }
  else if (state === 'fail') text = `${design!.checks.filter(check => check.step === step && !check.pass).length} of ${design!.checks.filter(check => check.step === step).length} checks of this step fail.`;
  else if (state === 'pass') text = `All ${design!.checks.filter(check => check.step === step).length} checks of this step pass.`;
  else if (state === 'later') text = 'Pick a simulated arm or measure the forearm first.';
  else if (state === 'next' && step === 'motors') text = 'Not drawn yet. The figures below are for the machine the standard would draw.';
  else if (state === 'done' && step === 'motors' && progress.edited) text = 'The layout was moved by hand and is kept as it is. Every check follows where it now stands.';
  if (!text) return null;
  return <p className="standard-status" data-state={state} role="status">{text}</p>;
}

/** `refused` is why the standard works nothing out for the arm measured, or nothing where it has no arm to start from. */
type WorkProps = Props & { step: StepId; design: ArmDesign | null; progress: ArmProgress; problem: string; refused: string; act: (action: () => void) => void };

function Work(props: WorkProps) {
  const { step, design, progress, locked, act, onDraw, onOpenLayout, problem } = props;
  switch (step) {
    case 'body': return <Body {...props} />;
    case 'hand': return <Hand {...props} />;
    case 'motors': return <>
      <div className="standard-actions">
        {progress.states.motors === 'next' && <button type="button" className="is-primary" disabled={locked || !design} onClick={() => act(onDraw)}>Draw the arm</button>}
        {progress.states.motors === 'update' && <button type="button" className="is-primary" disabled={locked || !design} onClick={() => act(onDraw)}>Draw the arm again to these sizes</button>}
        {progress.drawn && <button type="button" disabled={locked} onClick={onOpenLayout}>Open the layout to move the motors</button>}
      </div>
      {progress.drawn && <p className="measure-note">Drag any point of the back frame, a drum or a pulley in the layout: every check after this step is worked again from where it now stands.</p>}
      {!design && problem && <Problem units={props.units} className="standard-problem" text={problem} />}
    </>;
    case 'everyday': return design ? <Everyday {...props} /> : null;
    case 'summary': return design ? <Summary {...props} design={design} drawn={progress.drawn && !progress.stale} /> : null;
    default: return null;
  }
}

function Body({ document, arms, locked, units, refused, onSimulated, onMeasure }: WorkProps) {
  const reference = document.measuredReference;
  const current = /^Sample arm (\d{2}):/.exec(reference?.notes ?? '')?.[1];
  const id = useId();
  return <>
    {refused && <Problem units={units} className="standard-problem" text={refused} />}
    <div className="standard-fields">
      <label htmlFor={`${id}-arm`}>Simulated arm</label>
      <select id={`${id}-arm`} value={current ? `arm-${current}` : ''} disabled={locked} onChange={event => { if (event.target.value) onSimulated(event.target.value); }}>
        <option value="">Choose a simulated arm</option>
        {arms.map(arm => <option key={arm.id} value={arm.id}>{arm.id.replace('arm-', 'Arm ')}: {arm.name}, forearm {units.text('length', arm.forearmLengthMm)}</option>)}
      </select>
      <p className="measure-note">A simulated person, not a real one. Choosing another arm works every step and every check again.</p>
    </div>
    <div className="standard-actions">
      <button type="button" disabled={locked} onClick={() => onMeasure(true)}>Measure the forearm from photos</button>
      <button type="button" disabled={locked} onClick={() => onMeasure(false)}>Open the readings</button>
    </div>
  </>;
}

function Hand({ document, units, locked, onHandEnd, onSettings, onEndField }: WorkProps) {
  const id = useId();
  const handEnd = handEndOf(document);
  return <>
    <fieldset className="standard-fields" disabled={locked}>
      <legend>What is at the end of the arm</legend>
      {(['hand-standard', 'powered-grip'] as const).map(option => <label key={option} className="standard-radio">
        <input type="radio" name={`${id}-hand-end`} checked={handEnd === option} onChange={() => onHandEnd(option)} />
        {handEndNames[option]}{option === 'hand-standard' ? ' (recommended)' : ''}
      </label>)}
    </fieldset>
    {handEnd === 'hand-standard' && <FiguresFields document={document} units={units} locked={locked} onSettings={onSettings} onEndField={onEndField} />}
  </>;
}

function Everyday({ everyday, activitiesOpen, onActivities, inUseOpen, onInUse }: WorkProps) {
  const ready = everyday?.status === 'ready';
  const stops = ready ? everyday.everyday.readings.filter(reading => reading.stop) : [];
  return <>
    <div className="standard-actions">
      <button type="button" className={activitiesOpen || inUseOpen ? undefined : 'is-primary'} disabled={!ready || activitiesOpen} onClick={onActivities}>Play the activities</button>
      <button type="button" disabled={!ready || inUseOpen} onClick={onInUse}>Try it in use</button>
    </div>
    <p className="measure-note">{activitiesOpen
      ? 'The activities play in the view: pick one to see the person wearing the arm assist go through it, the part nearest the skin marked.'
      : inUseOpen
        ? 'The arm assist is in use in the view: make a fault happen, look as the wearer and as a helper, stop it, repair it and look over its use.'
        : 'Each activity is a motion of the person wearing the arm assist, with the chair, table, doorway or bed it needs. Play them to see where a check fails. Try it in use to make a fault happen, stop the arm and repair it.'}</p>
    {ready && stops.length > 0 && <div className="standard-stops" role="group" aria-label="Reaches stopped short">
      <p className="measure-note">The person stops these reaches where the hand, or what is worn on the forearm or the hand, first meets the body, short of the angles the studies give:</p>
      <ul>{stops.map(reading => <li key={reading.activity.id}><strong>{reading.activity.label}.</strong> {stopWords(reading.stop!)}</li>)}</ul>
    </div>}
    {ready && everyday.leftAsIs.length > 0 && <p className="measure-note" data-left-as-is="true">Left where it is and not judged: {everyday.leftAsIs.join(', ').toLowerCase()}.</p>}
  </>;
}

function Summary({ design, drawn, units, locked, exporting, cleared, onClinician, onExport, everyday }: WorkProps & { design: ArmDesign; drawn: boolean }) {
  const daily = everydayChecks(everyday);
  const ready = design.passes && drawn, checked = cleared === design.code;
  const exported = exporting?.file;
  return <>
    {design.failures.length > 0 && <div className="standard-fix" role="group" aria-label="What would make each failure pass">
      <p><strong>To pass.</strong> Each failing check, and what would make it pass.</p>
      <ul>{design.failures.map(check => <li key={check.id}><strong>{check.label}.</strong> {units.prose(check.fix ?? check.text)}</li>)}</ul>
    </div>}
    <CheckList checks={design.checks} label="Every check" units={units} />
    {daily.length > 0 && <>
      <p className="measure-note">Out of the wearer’s way, step {STEPS.findIndex(step => step.id === 'everyday') + 1}: read beside the result, not yet part of it. {daily.filter(check => !check.pass).length} of {daily.length} fail.</p>
      <CheckList checks={daily} label="Out of the wearer’s way" units={units} />
    </>}
    <DayToDay checks={design.dayToDay} limits={statedLimits(design, everyday)} units={units} />
    <label className="measure-check standard-tick">
      <input type="checkbox" checked={checked} disabled={locked || !ready} onChange={event => onClinician(design.code, event.target.checked)} />
      A clinician will check this before anyone wears it
    </label>
    <div className="standard-actions">
      <button type="button" className={ready && checked ? 'is-primary' : undefined} disabled={!ready || locked || !checked || Boolean(exporting && !exporting.file && !exporting.problem)}
        onClick={() => onExport(design)}>Export the parts</button>
    </div>
    {!ready && <p className="measure-note">{design.passes ? 'Draw the arm in step 4 to export the parts: they are made to the arm in the design.' : 'The parts are exported once every check passes.'}</p>}
    {exporting?.problem && <Problem units={units} className="standard-problem" text={exporting.problem} />}
    {exported && <p className="standard-status" data-state="done" role="status">{exported}</p>}
  </>;
}

function CheckList({ checks, label, units }: { checks: ArmCheck[]; label: string; units: Units }) {
  if (!checks.length) return null;
  return <ul className="measure-hand-checks standard-checks" aria-label={label}>
    {checks.map(check => <li key={check.id} data-pass={check.pass}>
      <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
      <div>
        <strong>{check.label}</strong>
        <p>{units.prose(check.text)}</p>
        {check.matters && <p className="standard-matters"><strong>Why it matters:</strong> {check.matters}</p>}
        {!check.pass && check.fix && <p className="standard-remedy"><strong>To pass:</strong> {units.prose(check.fix)}</p>}
        <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
      </div>
    </li>)}
  </ul>;
}

/** How a suit for both arms goes on and comes off, under the everyday step's checks: each step with who does it, for the
 * arm being worked. */
function PuttingOn({ donning, units }: { donning: Donning; units: Units }) {
  const other = donning.side === 'left' ? 'right' : 'left';
  return <div className="standard-day" role="group" aria-label={DONNING_HEADING}>
    <h4>{DONNING_HEADING}</h4>
    <p className="measure-note">A design for both arms leaves no hand free, so a helper does every step that takes a hand and the wearer does what takes none. These steps name the {donning.side} arm’s fastenings; pick the {other} arm under Which arm for its own. No step is timed: no figure is known for a suit built this way.</p>
    <StepDecisions step={{ decided: [], tables: donningTables(donning), why: [] }} units={units} />
  </div>;
}

/** What a day of wearing it asks of this step's part of the design: its checks and its stated limits, read beside the
 * result and not yet part of it, as the everyday step's are. */
function DayToDay({ checks, limits, units }: { checks: ArmCheck[]; limits: ArmLimit[]; units: Units }) {
  if (!checks.length && !limits.length) return null;
  const failing = checks.filter(check => !check.pass).length;
  return <div className="standard-day">
    <h4>Day to day</h4>
    <p className="measure-note">What a day of wearing it asks: read beside the result, not yet part of it.{checks.length ? ` ${failing} of ${checks.length} fail.` : ''}{limits.length === 1 ? ' One limit is stated where no maker’s figure yet says whether the design meets it.' : limits.length ? ` ${limits.length} limits are stated where no maker’s figure yet says whether the design meets them.` : ''}</p>
    <CheckList checks={checks} label="Day to day checks" units={units} />
    {limits.length > 0 && <ul className="measure-hand-checks standard-checks standard-limits" aria-label="Limits stated">
      {limits.map(limit => <li key={limit.id} data-pass="stated">
        <span className="measure-hand-verdict">Limit</span>
        <div>
          <strong>{limit.label}</strong>
          <p>{units.prose(limit.text)}</p>
          <p className="standard-matters"><strong>Why it matters:</strong> {limit.matters}</p>
          <details><summary>Where the limit comes from</summary><p>{units.prose(limit.basis)}</p></details>
        </div>
      </li>)}
    </ul>}
  </div>;
}
