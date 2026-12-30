/* The hip assist standard, step by step: the simulated wearer it is for, and for the step on show what it decided, why,
 * what passes or fails and what would make a failure pass, with the scenario that shows it on the wearer. Nothing here
 * decides anything: standard.ts does, the same way every time. See docs/hips-assist-standard.md. */
import { useId, useState } from 'react';
import type { Units } from '../../units/units';
import { StepDecisions, StepRail, useStepFocus } from '../StandardShell';
import '../hand/standard.css';
import './hips.css';
import { WEARERS, type WearerId } from './design';
import { hipsProgress, type StepState } from './progress';
import type { ScenarioId } from './scenarios';
import { HIPS_STANDARD, STEPS, type HipsCheck, type HipsStandard, type StepId } from './standard';

interface Props {
  units: Units;
  locked: boolean;
  /** Who it is for, as the design says: "Both-side hip, thigh and knee". */
  title: string;
  wearer: WearerId | null;
  /** The standard's design for the wearer, once worked out, or what stopped it. */
  standard: HipsStandard | null;
  working: boolean;
  problem: string;
  /** The design code a clinician was told to check, if any. */
  cleared: string | null;
  /** The scenario the tablet is playing, if the wearer is shown. */
  playing: ScenarioId | null;
  onWearer: (wearer: WearerId) => void;
  onClinician: (code: string, ticked: boolean) => void;
  onShow: (scenario: ScenarioId) => void;
  onClose: () => void;
}

const SHORT: Readonly<Record<StepId, string>> = {
  body: 'Body', fitting: 'Fitting', cords: 'Cords', technique: 'Stand', stability: 'Steady', training: 'Learn', stairs: 'Stairs', controls: 'Safety', donning: 'Put on', summary: 'Result',
};
/** The scenario that shows each step on the wearer. */
const SHOWS: Readonly<Record<StepId, { id: ScenarioId; label: string } | null>> = {
  body: { id: 'stand-up', label: 'Show standing up' },
  fitting: { id: 'sit-down', label: 'Show sitting down' },
  cords: { id: 'stand-up', label: 'Show the cords standing up' },
  technique: { id: 'stand-up', label: 'Show the technique' },
  stability: { id: 'knee-gives', label: 'Show a knee giving way in Steady' },
  training: { id: 'stand-up', label: 'Show standing up' },
  stairs: { id: 'stairs-up', label: 'Show going up the stairs' },
  controls: { id: 'drill-cord-off', label: 'Show a fault drill' },
  donning: { id: 'hook-on', label: 'Show hooking the cords on' },
  summary: null,
};

export function HipsStandardPanel(props: Props) {
  const { units, title, onClose } = props;
  const id = useId();
  const { standard, problem, working } = props;
  const states = hipsProgress(standard);
  const [viewing, setViewing] = useState<StepId>('body');
  const index = STEPS.findIndex(step => step.id === viewing);
  const step = standard?.steps[index] ?? null;
  const info = STEPS[index]!;
  const { heading, scroller } = useStepFocus(viewing);

  return <aside className="precision-queue standard-panel hips-standard" aria-label="Hip assist standard">
    <div className="queue-heading">
      <h2>Hip assist standard</h2>
      <span>{HIPS_STANDARD.id}</span>
      <button type="button" className="panel-close" aria-label="Close the hip assist standard" onClick={onClose}>×</button>
    </div>
    <div className="standard-head">
      <p className="standard-for">{title}</p>
      <p className="standard-code" role="status" aria-live="polite">
        {standard ? <>Design code <strong data-code={standard.code}>{standard.code}</strong></> : working ? 'Working out the design…' : 'No design code until a wearer is chosen.'}
      </p>
    </div>
    <StepRail steps={STEPS} short={SHORT} states={states} viewing={viewing} onView={setViewing} />
    <div ref={scroller} className="standard-scroll">
      <section key={viewing} className="standard-step" aria-labelledby={`${id}-title`}>
        <p className="standard-number">Step {index + 1} of {STEPS.length}</p>
        <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>{info.title}</h3>
        <p className="standard-aim">{units.prose(info.aim)}</p>
        <Status state={states[viewing]} step={viewing} standard={standard} />
        {viewing === 'body' && <Wearer {...props} />}
        {problem && <p className="standard-problem" role="alert">{problem}</p>}
        {standard && SHOWS[viewing] && <div className="standard-actions">
          <button type="button" aria-pressed={props.playing === SHOWS[viewing]!.id} onClick={() => props.onShow(SHOWS[viewing]!.id)}>{SHOWS[viewing]!.label}</button>
        </div>}
        {viewing === 'summary' && standard && <Summary {...props} standard={standard} />}
        {step && <StepDecisions step={step} units={units} />}
        {standard && viewing !== 'summary' && <CheckList checks={standard.checks.filter(check => check.step === viewing)} label={`Checks of ${info.title.toLowerCase()}`} units={units} />}
      </section>
    </div>
    <div className="standard-foot">
      <button type="button" disabled={index === 0} onClick={() => setViewing(STEPS[index - 1]!.id)}>Back</button>
      <span />
      <button type="button" disabled={index === STEPS.length - 1} onClick={() => setViewing(STEPS[index + 1]!.id)}>Next step</button>
    </div>
  </aside>;
}

function Status({ state, step, standard }: { state: StepState; step: StepId; standard: HipsStandard | null }) {
  let text: string | null = null;
  const ofStep = standard?.checks.filter(check => check.step === step) ?? [];
  if (step === 'summary' && standard) text = standard.passes ? `All ${standard.checks.length} checks pass. This design is to the standard.` : `${standard.failures.length} of ${standard.checks.length} checks fail. The design is not to the standard until they pass.`;
  else if (state === 'fail') text = `${ofStep.filter(check => !check.pass).length} of ${ofStep.length} checks of this step fail.`;
  else if (state === 'pass') text = ofStep.length === 1 ? 'The one check of this step passes.' : `All ${ofStep.length} checks of this step pass.`;
  else if (state === 'later') text = 'Choose a simulated wearer first.';
  if (!text) return null;
  return <p className="standard-status" data-state={state} role="status">{text}</p>;
}

function Wearer({ wearer, locked, units, standard, onWearer }: Props) {
  const id = useId();
  return <div className="standard-fields">
    <label htmlFor={`${id}-wearer`}>Simulated wearer</label>
    <select id={`${id}-wearer`} value={wearer ?? ''} disabled={locked} onChange={event => { if (event.target.value) onWearer(event.target.value as WearerId); }}>
      <option value="">Choose a simulated wearer</option>
      {WEARERS.map(item => <option key={item.id} value={item.id}>{item.name}: {units.prose(`${(item.heightMm / 10).toFixed(0)} cm, ${item.massKg} kg`)}</option>)}
    </select>
    <p className="measure-note">A lifelike simulated person, not a real one, with {Math.round(WEARERS[0].strength * 100)}% of a healthy older adult’s leg strength. Choosing another works every step and every check again.{standard && standard.design.cords.fitted && !standard.design.cords.fitted.every(Boolean) && ` The suit has one cord, on the ${standard.design.fitted[0] ? 'left' : 'right'} leg; the other leg stands up with its own strength, a healthy older adult’s.`}</p>
  </div>;
}

function Summary({ standard, units, locked, cleared, onClinician }: Props & { standard: HipsStandard }) {
  return <>
    {standard.failures.length > 0 && <div className="standard-fix" role="group" aria-label="What would make each failure pass">
      <p><strong>To pass.</strong> Each failing check, and what would make it pass.</p>
      <ul>{standard.failures.map(check => <li key={check.id}><strong>{check.label}.</strong> {units.prose(check.fix ?? check.text)}</li>)}</ul>
    </div>}
    <CheckList checks={standard.checks} label="Every check" units={units} />
    <label className="measure-check standard-tick">
      <input type="checkbox" checked={cleared === standard.code} disabled={locked || !standard.passes} onChange={event => onClinician(standard.code, event.target.checked)} />
      A clinician will fit it and check the wearer’s technique before anyone wears it
    </label>
    <p className="measure-note">Simulated only: nothing is made or worn until the person says they are ready.</p>
  </>;
}

function CheckList({ checks, label, units }: { checks: HipsCheck[]; label: string; units: Units }) {
  if (!checks.length) return null;
  return <ul className="measure-hand-checks standard-checks" aria-label={label}>
    {checks.map(check => <li key={check.id} data-pass={check.pass}>
      <span className="measure-hand-verdict">{check.pass ? 'Pass' : 'Fail'}</span>
      <div>
        <strong>{check.label}</strong>
        <p>{units.prose(check.text)}</p>
        {!check.pass && check.fix && <p className="standard-remedy"><strong>To pass:</strong> {units.prose(check.fix)}</p>}
        <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
      </div>
    </li>)}
  </ul>;
}
