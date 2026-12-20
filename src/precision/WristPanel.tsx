/* The wrist control's own panel: move a wrist and the gripper in the view answers. The slider is the rule, painted:
 * one end closes the hand, the other opens it, and the middle leaves it be. See docs/wrist-control.md. */
import { useState, type CSSProperties, type FormEvent } from 'react';
import { useUnits } from '../units/UnitsContext';
import type { AssemblyDocument, WristControl } from './documents';
import type { Assembling } from './useAssembly';
import {
  degrees, radians, SAMPLE_SECONDS, sensorsWired, WRIST_ANGLE_LIMITS, WRIST_HOLD_LIMITS, WRIST_REACH, wristDrive, type WristSim,
} from './wrist';
import './wrist.css';

const whole = (angle: number) => Math.round(angle);
const angleText = (wristRad: number): string => {
  const angle = whole(degrees(wristRad));
  return angle === 0 ? 'level' : `${Math.abs(angle)}\u00b0 ${angle > 0 ? 'up' : 'down'}`;
};
const seconds = (value: number) => `${Number(value.toFixed(1))} s`;

/** The rule in the words a wearer would use. */
export function wristRules(control: WristControl): { when: string; then: string }[] {
  const up = whole(degrees(control.openAboveRad)), down = whole(-degrees(control.closeBelowRad));
  return [
    { when: `Wrist up ${up}\u00b0 or more${control.openHoldS > 0 ? `, held ${seconds(control.openHoldS)}` : ''}`, then: 'the hand opens' },
    { when: `Wrist down ${down}\u00b0 or more`, then: 'the hand closes' },
    { when: 'Anything in between', then: 'the hand stays as it is, so a wobble does not drop the load' },
  ];
}

/** What the hand is doing about the wrist, in a sentence. */
export function wristSentence(control: WristControl, sim: WristSim): string {
  const at = sim.wristRad >= control.openAboveRad - 1e-9 ? 'up' : sim.wristRad <= control.closeBelowRad + 1e-9 ? 'down' : 'between';
  if (at === 'between') return `In between: the hand stays ${sim.hand}.`;
  if (at === 'down') return 'Lowered far enough: the hand closes.';
  if (sim.hand === 'open') return 'Raised far enough: the hand opens.';
  return `Raised far enough: keep it there ${seconds(Math.max(0.1, control.openHoldS - sim.raisedS))} more to open.`;
}

/** A forearm and hand from the side, with the sensor on each and the two fingers as far open as the jaws are. */
function WristPicture({ sim }: { sim: WristSim }) {
  const spread = 8 + 24 * sim.jaw;
  return <svg className="wrist-picture" viewBox="0 4 164 116" role="img" aria-label={`Forearm and hand from the side: wrist ${angleText(sim.wristRad)}, hand ${sim.hand}`}>
    <path className="wrist-level" d="M92 62 H158" />
    <rect className="wrist-limb" x="6" y="52" width="86" height="20" rx="10" />
    <rect className="wrist-sensor" x="46" y="45" width="22" height="7" rx="2" />
    <g transform={`rotate(${-degrees(sim.wristRad)} 92 62)`}>
      <rect className="wrist-limb" x="86" y="54" width="40" height="16" rx="8" />
      <rect className="wrist-sensor" x="99" y="47" width="22" height="7" rx="2" />
      <path className="wrist-finger" d="M123 62 h22" transform={`rotate(${-spread} 123 62)`} />
      <path className="wrist-finger" d="M123 62 h22" transform={`rotate(${spread} 123 62)`} />
    </g>
    <circle className="wrist-pivot" cx="92" cy="62" r="4" />
  </svg>;
}

/** Where on the slider an angle sits, as a share of its length. */
const share = (angle: number) => `${((angle + WRIST_REACH) / (2 * WRIST_REACH)) * 100}%`;

function Settings({ control, assembling }: { control: WristControl; assembling: Assembling }) {
  const saved = [String(whole(degrees(control.openAboveRad))), String(whole(-degrees(control.closeBelowRad))), String(control.openHoldS)];
  const [fields, setFields] = useState(saved);
  const [problem, setProblem] = useState('');
  const set = (at: number) => (value: string) => setFields(fields.map((field, index) => index === at ? value : field));
  const apply = (event: FormEvent) => {
    event.preventDefault();
    const [open, close, hold] = fields.map(field => field.trim() === '' ? NaN : Number(field.replace(',', '.')));
    const within = (value: number, { min, max }: { min: number; max: number }) => value >= min && value <= max;
    if (!within(open!, WRIST_ANGLE_LIMITS) || !within(close!, WRIST_ANGLE_LIMITS)) {
      setProblem(`Each angle is a number from ${WRIST_ANGLE_LIMITS.min} to ${WRIST_ANGLE_LIMITS.max}.`);
      return;
    }
    if (!within(hold!, WRIST_HOLD_LIMITS)) { setProblem(`The hold is a number of seconds from ${WRIST_HOLD_LIMITS.min} to ${WRIST_HOLD_LIMITS.max}.`); return; }
    setProblem('');
    assembling.saveWrist({ ...control, openAboveRad: radians(open!), closeBelowRad: radians(-close!), openHoldS: hold! });
  };
  const field = (label: string, at: number) => <label>
    <span>{label}</span>
    <input inputMode="decimal" value={fields[at]} onChange={event => set(at)(event.target.value)} />
  </label>;
  return <form className="wrist-settings" aria-label="Wrist thresholds" onSubmit={apply} noValidate>
    {field('Opens at, degrees up', 0)}
    {field('Closes at, degrees down', 1)}
    {field('Hold before opening, s', 2)}
    {problem && <p className="wrist-problem" role="alert">{problem}</p>}
    <p className="wrist-note">Starting values, not from a study. Set them to the range the wearer can move comfortably.</p>
    <button type="submit" disabled={fields.every((value, at) => value === saved[at])}>Save thresholds</button>
  </form>;
}

export function WristPanel({ assembly, assembling, onSelect, onWiring, onClose }: {
  assembly: AssemblyDocument; assembling: Assembling; onSelect: (instanceId: string) => void; onWiring: () => void; onClose: () => void;
}) {
  const units = useUnits();
  const control = assembly.wristControl, run = assembling.wrist;
  const found = run?.drive ?? wristDrive(assembly, assembling.rebuilt, assembling.library);
  const drive = 'why' in found ? null : found;
  const sim = run?.sim;
  const name = (id: string) => assembly.instances.find(item => item.id === id)!.name;
  const gap = sim && drive ? drive.closedGapMm + (drive.openGapMm - drive.closedGapMm) * sim.jaw : null;

  return <aside className="wrist-panel" aria-label="Wrist control">
    <div className="queue-heading">
      <h2>Wrist control</h2>
      <button type="button" className="panel-close" aria-label="Close wrist control" onClick={onClose}>×</button>
    </div>
    <div className="wrist-scroll">
      {!control ? <section className="wrist-start">
        <p>The person moves their wrist and the gripper follows: wrist up opens the hand, wrist down closes it. No switch.</p>
        <p>This adds two motion sensors to the design, one worn on the back of the hand and one on the forearm. The angle between them is the wrist’s, so lifting the whole arm does not move the hand.</p>
        {!drive && <p className="wrist-problem">{'why' in found ? found.why : ''}</p>}
        <button type="button" className="is-primary" onClick={() => assembling.addWrist()}>Add wrist control</button>
      </section> : <>
        {drive && sim ? <section className="wrist-try" aria-label="Try the wrist">
          <p className={`wrist-hand is-${sim.hand}`} role="status">Hand {sim.hand}</p>
          <WristPicture sim={sim} />
          <p className="wrist-sentence">{wristSentence(control, sim)}</p>
          <div className={sim.hand === 'closed' && sim.raisedS > 0 ? 'wrist-hold is-counting' : 'wrist-hold'} aria-hidden="true">
            <span style={{ width: `${control.openHoldS > 0 ? Math.min(1, sim.raisedS / control.openHoldS) * 100 : 0}%` }} />
          </div>
          <label className="wrist-slider">
            <span><span>Wrist angle</span><strong>{angleText(sim.wristRad)}</strong></span>
            <input type="range" min={-WRIST_REACH} max={WRIST_REACH} step={1} value={whole(degrees(sim.wristRad))} aria-valuetext={angleText(sim.wristRad)}
              style={{ '--close-at': share(degrees(control.closeBelowRad)), '--open-at': share(degrees(control.openAboveRad)) } as CSSProperties}
              onChange={event => assembling.moveWrist(radians(Number(event.target.value)))} />
          </label>
          <p className="wrist-scale" aria-hidden="true"><span>Down closes</span><span>Stays</span><span>Up opens</span></p>
          {!run.instant && <div className="wrist-sample">
            <button type="button" onClick={() => assembling.playWristSample(!run.playing)}>{run.playing ? 'Pause' : 'Play sample motion'}</button>
            {run.sample !== null && <input type="range" aria-label="Sample motion time" min={0} max={SAMPLE_SECONDS} step={0.1} value={run.sample}
              aria-valuetext={`${run.sample.toFixed(1)} of ${SAMPLE_SECONDS} seconds`} onChange={event => assembling.seekWristSample(Number(event.target.value))} />}
          </div>}
          {gap !== null && <p className="wrist-gap">Jaws {units.text('length', gap, { digits: 3 })} apart.</p>}
        </section> : <p className="wrist-problem">{'why' in found ? found.why : ''}</p>}

        <section aria-label="How the wrist drives the hand">
          <h3>How the wrist drives the hand</h3>
          <ul className="wrist-rules">{wristRules(control).map(rule => <li key={rule.when}><strong>{rule.when}:</strong> {rule.then}.</li>)}</ul>
          <Settings key={JSON.stringify(control)} control={control} assembling={assembling} />
        </section>

        <section aria-label="Parts of the wrist control">
          <h3>In the design</h3>
          <ul className="wrist-parts">
            <li><span>Reads</span><span className="wrist-sensors">
              {[control.handSensorId, control.forearmSensorId].map(id => <button type="button" key={id} onClick={() => onSelect(id)}>{name(id)}</button>)}
            </span></li>
            {drive && <li><span>Drives</span>{drive.servo
              ? <button type="button" onClick={() => onSelect(drive.servo!.id)}>{drive.servo.name}</button>
              : <span>the gripper’s pinion. No library servo is mated to the gripper body yet.</span>}</li>}
            <li><span>Wiring</span>{sensorsWired(assembly, control) ? <span>Both sensors are wired.</span>
              : <span>Not wired yet. <button type="button" onClick={onWiring}>Open Wiring</button></span>}</li>
          </ul>
          <p className="wrist-note">A preview of the rule, not a program for a board: sensor noise, drift and a lost signal are not modelled, and nothing is saved by moving the wrist.</p>
          <button type="button" className="wrist-remove" onClick={() => assembling.removeWrist()}>Remove wrist control and its sensors</button>
        </section>
      </>}
    </div>
  </aside>;
}
