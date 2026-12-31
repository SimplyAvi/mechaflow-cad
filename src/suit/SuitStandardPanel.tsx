/* The suit standard, step by step: the wearer, the limbs, the core, each module by its own standard, the seven checks of
 * the suit as one thing, its stops, and the result with one code and one parts list. Nothing here decides anything:
 * standard.ts does, the same way every time. See docs/suit-standard.md. */
import { useId } from 'react';
import { capital, type Side } from '../body/sides';
import { StepDecisions, StepRail, useStepFocus } from '../measure/StandardShell';
import '../measure/hand/standard.css';
import { WEARERS, type WearerId } from '../measure/hips/design';
import type { Units } from '../units/units';
import type { SuitConfig } from './core';
import { suitProgress } from './progress';
import { rowsOf } from './rows';
import { SuitFigure } from './SuitFigure';
import { Tiles, WornList } from './SuitWorn';
import { SETS, STEPS, SUIT_STANDARD, motorsOf, setOf, suitName, toggled, wearersStop, type CheckState, type StepId, type SuitCheck, type SuitDesign, type TogetherId } from './standard';
import './suit.css';

interface Props {
  units: Units;
  locked: boolean;
  config: SuitConfig;
  wearer: WearerId;
  /** The standard's suit, once worked out, or what stopped it. */
  design: SuitDesign | null;
  working: boolean;
  problem: string;
  viewing: StepId;
  onView: (step: StepId) => void;
  /** The whole-suit check picked out, whose mark is ringed on the body. */
  selected: TogetherId | null;
  onSelect: (check: TogetherId | null) => void;
  onWearer: (wearer: WearerId) => void;
  onLimbs: (config: SuitConfig) => void;
  /** Opens a module's own standard, where the design has one. */
  onArmStandard?: () => void;
  onHipsStandard?: () => void;
  onExport: (design: SuitDesign) => void;
  /** What the last export said. */
  exported: string;
  onClose: () => void;
}

const SHORT: Readonly<Record<StepId, string>> = { wearer: 'Wearer', limbs: 'Limbs', core: 'Core', arms: 'Arms', legs: 'Legs', together: 'Together', stops: 'Stops', result: 'Result' };
const NEXT: Readonly<Record<StepId, string>> = {
  wearer: 'Next: Limbs shows what is worn for the limbs picked.',
  limbs: 'Next: Core sizes the harness for every module, then Arms and Legs run AS-1 and HU-2.',
  core: 'Next: Arms runs the arm assist standard for each arm module.',
  arms: 'Next: Legs runs the hip assist standard with everything else that is worn.',
  legs: 'Next: Together checks the suit as one thing.',
  together: 'Next: Stops shows where the wearer’s stop is for this suit.',
  stops: 'Next: Result gives the suit code and one parts list.',
  result: '',
};
const STATE_WORDS: Readonly<Record<CheckState, string>> = { pass: 'Pass', fail: 'Fail', 'not-run': 'Not run yet', 'not-part': 'Not part of this suit' };
const COUNT_WORDS: Readonly<Record<CheckState, [string, string]>> = { pass: ['passes', 'pass'], fail: ['fails', 'fail'], 'not-run': ['not run yet', 'not run yet'], 'not-part': ['not part of this suit', 'not part of this suit'] };
const LIMBS = [['arm', 'right'], ['arm', 'left'], ['leg', 'right'], ['leg', 'left']] as const;

export function SuitStandardPanel(props: Props) {
  const { units, design, working, problem, viewing, onView, config } = props;
  const id = useId();
  const states = suitProgress(design);
  const index = STEPS.findIndex(step => step.id === viewing);
  const info = STEPS[index]!, step = design?.steps[index] ?? null;
  const { heading, scroller } = useStepFocus(viewing);
  const name = suitName(config);

  return <aside className="precision-queue standard-panel suit-standard" aria-label="Suit standard">
    <div className="queue-heading">
      <h2>Suit standard</h2>
      <span>{SUIT_STANDARD.id}</span>
      <button type="button" className="panel-close" aria-label="Close the suit standard" onClick={props.onClose}>×</button>
    </div>
    <div className="standard-head">
      <p className="standard-for">{name}</p>
      <p className="standard-code" role="status" aria-live="polite">
        {design ? <>Suit code <strong data-code={design.code}>{design.code}</strong></> : working ? 'Working out the suit: every module’s own standard, then the suit as one…' : 'No suit code yet.'}
      </p>
    </div>
    <StepRail steps={STEPS} short={SHORT} states={states} viewing={viewing} onView={onView} />
    <div ref={scroller} className="standard-scroll">
      <section key={viewing} className="standard-step" aria-labelledby={`${id}-title`}>
        <p className="standard-number">Step {index + 1} of {STEPS.length}</p>
        <h3 id={`${id}-title`} ref={heading} tabIndex={-1}>{info.title}</h3>
        <p className="standard-aim">{units.prose(info.aim)}</p>
        {problem && <p className="standard-problem" role="alert">{problem}</p>}
        {viewing === 'wearer' && <Wearer {...props} />}
        {viewing === 'limbs' && <Limbs {...props} headingId={`${id}-worn`} />}
        {viewing === 'core' && design && <Checks label="Checks of the core" units={units} checks={design.core.checks.map(check => ({ id: check.id, label: check.label, state: check.pass ? 'pass' as const : 'fail' as const, text: check.text, basis: check.basis, fix: null }))} />}
        {(viewing === 'arms' || viewing === 'legs') && design && <Modules design={design} standard={viewing === 'arms' ? 'AS-1' : 'HU-2'} onOpen={viewing === 'arms' ? props.onArmStandard : props.onHipsStandard} />}
        {viewing === 'together' && design && <Together {...props} design={design} />}
        {viewing === 'result' && design && <Result {...props} design={design} />}
        {step && <StepDecisions step={step} units={units} />}
        {NEXT[viewing] && <p className="measure-note suit-next">{NEXT[viewing]}</p>}
      </section>
    </div>
    <div className="standard-foot">
      <button type="button" disabled={index === 0} onClick={() => onView(STEPS[index - 1]!.id)}>Back</button>
      <span />
      <button type="button" disabled={index === STEPS.length - 1} onClick={() => onView(STEPS[index + 1]!.id)}>Next step</button>
    </div>
  </aside>;
}

function Wearer({ wearer, locked, units, onWearer }: Props) {
  const id = useId();
  return <div className="standard-fields">
    <label htmlFor={`${id}-wearer`}>Simulated wearer</label>
    <select id={`${id}-wearer`} value={wearer} disabled={locked} onChange={event => onWearer(event.target.value as WearerId)}>
      {WEARERS.map(item => <option key={item.id} value={item.id}>{item.name}: {units.prose(`${(item.heightMm / 10).toFixed(0)} cm, ${item.massKg} kg`)}</option>)}
    </select>
    <p className="measure-note">A lifelike simulated person, not a real one, with {Math.round(WEARERS[0].strength * 100)}% of a healthy older adult’s leg strength. Choosing another works every module and every check again.</p>
  </div>;
}

function Limbs({ config, design, locked, onLimbs, headingId }: Props & { headingId: string }) {
  const set = setOf(config);
  const has = (limb: 'arm' | 'leg', side: Side) => (limb === 'arm' ? config.arms : config.legs).includes(side);
  // The last limb cannot be dropped: a suit needs one.
  const only = config.arms.length + config.legs.length === 1;
  const flip = (limb: 'arm' | 'leg', side: Side) => { if (!locked && !(only && has(limb, side))) onLimbs(toggled(config, limb, side)); };
  return <>
    <div className="suit-change">
      <SuitFigure config={config} onToggle={locked ? undefined : flip} label={`The wearer from the front in the ${suitName(config).toLowerCase()}`} />
      <div>
        <div className="suit-limbs" role="group" aria-label="Limbs">
          {LIMBS.map(([limb, side]) => <label key={`${limb}-${side}`}>
            <input type="checkbox" checked={has(limb, side)} disabled={locked || (only && has(limb, side))} onChange={() => flip(limb, side)} />
            {capital(side)} {limb}
          </label>)}
        </div>
        <div className="suit-sets" role="group" aria-label="Sets">
          {SETS.map(item => <button key={item.id} type="button" disabled={locked} aria-pressed={set === item.id} onClick={() => { if (set !== item.id) onLimbs(item.config); }}>{item.label}</button>)}
        </div>
        <p className="measure-note">Click a limb to add its module, or a picked one to drop it. Sides are the wearer’s own.</p>
      </div>
    </div>
    <h4 id={headingId}>Worn</h4>
    {design ? <WornList rows={rowsOf(design)} labelledBy={headingId} /> : <p className="measure-note">Working out what is worn…</p>}
    <Tiles motors={motorsOf(config)} weight={design ? `${design.mass.totalKg.toFixed(2)} kg` : '…'} stop={wearersStop(config)} />
  </>;
}

function Modules({ design, standard, onOpen }: { design: SuitDesign; standard: 'AS-1' | 'HU-2'; onOpen?: () => void }) {
  const modules = design.modules.filter(module => module.standard === standard);
  if (!modules.length) return null;
  return <>
    <ul className="measure-hand-checks standard-checks" aria-label={`Modules against ${standard}`}>
      {modules.map(module => <li key={module.name} data-pass={module.passes === true} data-module={module.name}>
        <span className="measure-hand-verdict">{module.passes === null ? 'Not sized' : module.passes ? 'Pass' : 'Fail'}</span>
        <div>
          <strong>{module.name} · {standard}</strong>
          <p>{module.code ? `Design code ${module.code}. ` : ''}{module.passes ? 'Every check of its own standard passes.' : module.failing.length ? `Fails: ${module.failing.join('; ')}.` : 'Its own standard cannot be run until it is sized.'}</p>
        </div>
      </li>)}
    </ul>
    {onOpen && <div className="standard-actions"><button type="button" onClick={onOpen}>{standard === 'AS-1' ? 'Open the arm standard' : 'Open the hip standard'}</button></div>}
  </>;
}

interface Row { id: string; label: string; state: CheckState; text: string; basis: string; fix: string | null }
function Checks({ checks, label, units }: { checks: Row[]; label: string; units: Units }) {
  return <ul className="measure-hand-checks standard-checks" aria-label={label}>
    {checks.map(check => <li key={check.id} data-pass={check.state === 'pass'}>
      <span className="measure-hand-verdict">{STATE_WORDS[check.state]}</span>
      <div>
        <strong>{check.label}</strong>
        <p>{units.prose(check.text)}</p>
        {check.state === 'fail' && check.fix && <p className="standard-remedy"><strong>To pass:</strong> {units.prose(sentence(check.fix))}</p>}
        <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
      </div>
    </li>)}
  </ul>;
}

const sentence = (text: string): string => text[0]!.toUpperCase() + text.slice(1);
const counted = (checks: readonly SuitCheck[]) => (['pass', 'fail', 'not-run', 'not-part'] as const).map(state => ({ state, count: checks.filter(check => check.state === state).length })).filter(item => item.count > 0);

function Together({ design, units, selected, onSelect, onView }: Props & { design: SuitDesign }) {
  return <>
    <p className="suit-counts" role="status">
      {counted(design.checks).map(({ state, count }) => <span key={state} data-state={state}><i aria-hidden="true" />{count} {COUNT_WORDS[state][count === 1 ? 0 : 1]}</span>)}
    </p>
    <ol className="suit-checks" aria-label="Checks of the whole suit">
      {design.checks.map(check => <li key={check.id} data-check={check.id} data-state={check.state} data-selected={selected === check.id || undefined}>
        <button type="button" className="suit-check" aria-pressed={selected === check.id} disabled={check.state === 'not-part'} onClick={() => onSelect(selected === check.id ? null : check.id)}>
          <span className="suit-badge" aria-hidden="true">{check.state === 'pass' ? '✓' : check.state === 'fail' ? '!' : check.number}</span>
          <span className="suit-check-name">{check.number}. {check.label}</span>
          <span className="suit-check-state">{STATE_WORDS[check.state]}</span>
          <span className="suit-check-value">{units.prose(check.value)}</span>
        </button>
        {(selected === check.id || check.state === 'fail') && <div className="suit-check-more">
          <p>{units.prose(check.text)}</p>
          {check.state === 'fail' && check.fix && <div className="suit-fix">
            <p><strong>What would pass:</strong> {units.prose(check.fix)}</p>
            {design.arms.length > 0 && (check.id === 'standing' || check.id === 'mass') && <button type="button" className="suit-link" onClick={() => onView('arms')}>Show the lightest arms</button>}
          </div>}
          <details><summary>Where the limit comes from</summary><p>{units.prose(check.basis)}</p></details>
        </div>}
      </li>)}
    </ol>
    <p className="measure-note">Each number is marked on the body where the check acts. Pick a row to ring its mark.</p>
  </>;
}

function Result({ design, units, locked, onExport, exported }: Props & { design: SuitDesign }) {
  const id = useId();
  const moduleFails = design.modules.filter(module => module.passes === false);
  const verdict = design.passes ? 'pass' : design.failures.length || moduleFails.length ? 'fail' : 'later';
  return <>
    <p className="standard-status" data-state={verdict} role="status">
      {design.passes ? `Every module passes its own standard and all ${design.checks.filter(check => check.state !== 'not-part').length} whole-suit checks pass. This suit is to the standard.`
        : verdict === 'fail' ? `This suit is not to the standard: ${[design.failures.length ? `${design.failures.length} whole-suit ${design.failures.length === 1 ? 'check fails' : 'checks fail'}` : '', moduleFails.length ? `${moduleFails.length} ${moduleFails.length === 1 ? 'module fails' : 'modules fail'} its own standard` : ''].filter(Boolean).join(' and ')}.`
          : `Nothing fails, and this suit is not to the standard yet: ${design.open.map(check => check.label.toLowerCase()).join('; ')} cannot be run yet.`}
    </p>
    {(design.failures.length > 0 || moduleFails.length > 0) && <div className="standard-fix" role="group" aria-label="What would make each failure pass">
      <p><strong>To pass.</strong> Each failure, and what would make it pass.</p>
      <ul>
        {design.failures.map(check => <li key={check.id}><strong>{check.label}.</strong> {units.prose(sentence(check.fix ?? check.text))}</li>)}
        {moduleFails.map(module => <li key={module.name}><strong>{module.name}.</strong> Fails {module.failing.join('; ')}. Its own standard says what would pass.</li>)}
      </ul>
    </div>}
    <Modules design={design} standard="AS-1" />
    <Modules design={design} standard="HU-2" />
    <Checks label="Every check of the whole suit" units={units} checks={design.checks.map(check => ({ ...check, label: `${check.number}. ${check.label}` }))} />
    <table className="standard-table suit-parts" aria-describedby={`${id}-parts`}>
      <caption id={`${id}-parts`}>One parts list for the {design.name.toLowerCase()}</caption>
      <thead><tr><th scope="col">Part</th><th scope="col">Of</th><th scope="col">Mass</th></tr></thead>
      <tbody>
        {design.parts.map((part, i) => <tr key={i}><th scope="row">{part.name}</th><td>{part.module}</td><td>{part.grams === null ? 'Not sized' : `${Math.round(part.grams)} g`}</td></tr>)}
        <tr><th scope="row">The whole suit</th><td /><td>{design.mass.totalKg.toFixed(2)} kg</td></tr>
      </tbody>
    </table>
    <div className="standard-actions">
      <button type="button" disabled={locked} onClick={() => onExport(design)}>Export the suit sheet</button>
    </div>
    {exported && <p className="measure-note" role="status">{exported}</p>}
    <p className="measure-note">Simulated only: nothing is made or worn. The legs and the hand ends work with no power.</p>
  </>;
}
