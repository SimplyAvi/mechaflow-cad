/* The overseer's tablet for the hip assist, beside the simulated wearer: which scenario plays, play and the time, each
 * cord's pull and state, how much of their own strength the wearer is using, who is pressing and the presses that role may
 * make (standard.ts ROLES), and every alert the monitor has raised with who puts it right and how. An alert stays open until it is put right:
 * a cord let go or with its link open by hooking it back on, anything else by a technician's sign-off. Under reduced
 * motion only the slider moves it. */
import { useId, useState } from 'react';
import type { Units } from '../../units/units';
import '../measure.css';
import './hips.css';
import { REPAIRS, ROLES } from './standard';
import { refusedHook, type Played, type Press, type Scenario, type ScenarioId, type Shown } from './scenarios';
import type { HipsBody } from './HipsLayer';
import { CORD_WORDS, HOOKED_ON_CLOSES, type Alert, type Pair } from './suit';

const GROUPS: readonly [Scenario['group'], string][] = [['moves', 'Moves'], ['safety', 'Safety'], ['drills', 'Fault drills']];
const percent = (share: number) => `${Math.round(share * 100)}%`;
/** A joint whose moment the model finds below zero bends the other way: seated, the seat and floor carry the cords' pull to
 * straighten the legs, and standing straight the knee rests on its ligaments. Neither is the wearer's strength. */
const joint = (name: string, share: number) => `${name} ${percent(Math.max(0, share))}`;
/** A joint at both legs: one share when the legs work alike, each leg's when they do not. */
const joints = (name: string, [left, right]: Pair) => joint(name, left) === joint(name, right) ? joint(name, left) : `left ${joint(name, left)}, right ${joint(name, right)}`;
/** A joint's own muscles' moment at both legs, N·m a kilogram: one figure when the legs work alike, each leg's when they do
 * not. A joint whose muscles bend it, as a swinging leg's hamstrings slow the shank, reads none: these are the moments that
 * straighten, which the stairs step sets beside older adults'. */
const perKg = (value: number) => `${Math.max(0, value).toFixed(1)}`;
const moments = (name: string, [left, right]: Pair) => perKg(left) === perKg(right) ? `${name} ${perKg(left)}` : `${name} left ${perKg(left)}, right ${perKg(right)}`;
const strengthWords = ({ effort, sample }: Shown) => !effort ? 'not worked in this scenario'
  : sample.seated && [...effort.knee, ...effort.hip].every(share => share <= 0) ? 'none: the seat and floor carry the cords’ pull'
    : `${joints('knee', effort.knee)}, ${joints('hip', effort.hip)}`;

export function HipsSimBar({ fitted = [true, true], scenarios, played, shown, seconds, playing, open, body, units, reducedMotion, seeThrough, onSeeThrough, onChoose, onPlay, onSeek, onPress, onClose }: {
  /** Which legs wear a cord, the left first: a suit for one leg shows that cord only. */
  fitted?: readonly [boolean, boolean];
  scenarios: readonly Scenario[]; played: Played; shown: Shown; seconds: number; playing: boolean; open: readonly Alert[];
  units: Units;
  /** Whether the wearer's lifelike body is drawn in the view. */
  body: HipsBody; reducedMotion: boolean; seeThrough: boolean; onSeeThrough: (on: boolean) => void;
  onChoose: (id: ScenarioId) => void; onPlay: (on: boolean) => void; onSeek: (seconds: number) => void; onPress: (kind: Press['kind']) => void; onClose: () => void;
}) {
  const id = useId();
  const [role, setRole] = useState(ROLES[0]!.role);
  const may = (kind: Press['kind']) => ROLES.find(item => item.role === role)!.presses.includes(kind);
  const { scenario, duration } = played;
  const live = scenario.live;
  const steady = shown.state.includes('steady');
  const off = shown.state.filter(state => state === 'released' || state === 'open');
  const refused = refusedHook(played, shown.t);
  const raised = shown.alerts.length;
  const signable = open.some(alert => !HOOKED_ON_CLOSES.includes(alert.id));
  return <section className="hand-bar hips-bar" aria-label="Overseer’s tablet" data-workspace-overlay="true" data-covers-left="true" data-scenario={scenario.id}>
    <div className="hand-bar-head">
      <strong>Overseer’s tablet</strong>
      <span className="hand-bar-power">No motor: elastic cords</span>
      <button type="button" className="hand-bar-close" aria-label="Close the overseer’s tablet" onClick={onClose}>×</button>
    </div>
    <label className="hips-bar-choose" htmlFor={`${id}-scenario`}>Scenario</label>
    <select id={`${id}-scenario`} value={scenario.id} onChange={event => onChoose(event.target.value as ScenarioId)}>
      {GROUPS.map(([group, label]) => <optgroup key={group} label={label}>
        {scenarios.filter(item => item.group === group).map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </optgroup>)}
    </select>
    <p className="hand-bar-caption hips-bar-caption">{units.prose(scenario.caption)}</p>
    {body === 'failed' && <p className="hips-bar-note" role="alert">The lifelike body could not be loaded, so the wearer and the suit are not drawn. The tablet’s readings still hold. Close the standard and open it again to try again.</p>}
    <div className="motion-bar-controls">
      {!reducedMotion && <button type="button" onClick={() => onPlay(!playing)}>{playing ? 'Pause' : seconds >= duration ? 'Play again' : 'Play'}</button>}
      <input type="range" aria-label="Scenario time" aria-valuetext={`${seconds.toFixed(1)} of ${duration.toFixed(1)} seconds`}
        min={0} max={duration} step={0.01} value={seconds} onChange={event => onSeek(Number(event.target.value))} />
      <span className="hips-bar-time">{seconds.toFixed(1)} s</span>
      <button type="button" aria-pressed={seeThrough} onClick={() => onSeeThrough(!seeThrough)}>See through</button>
    </div>

    <dl className="hips-bar-cords" aria-label="The cords now">
      {scenario.suit ? (['Left', 'Right'] as const).map((side, i) => !fitted[i] ? null : <div key={side} data-state={shown.state[i]}>
        <dt>{side} cord</dt>
        <dd>{CORD_WORDS[shown.state[i]!]}, {units.text('force', Math.round(shown.tension[i]!))}</dd>
      </div>) : <div>
        <dt>The suit</dt>
        <dd>Not worn in this scenario</dd>
      </div>}
      {shown.muscles ? <div>
        <dt>Their own muscles</dt>
        <dd>{moments('knee', shown.muscles.knee)}, {moments('hip', shown.muscles.hip)} N·m/kg</dd>
      </div> : <div>
        <dt>Their own strength</dt>
        <dd>{strengthWords(shown)}</dd>
      </div>}
    </dl>

    <label className="hips-bar-choose" htmlFor={`${id}-role`}>Pressed by</label>
    <select id={`${id}-role`} value={role} onChange={event => setRole(event.target.value)}>
      {ROLES.map(item => <option key={item.role} value={item.role}>{item.role}</option>)}
    </select>
    <div className="hips-bar-presses" role="group" aria-label="Controls">
      <button type="button" disabled={!live || !may(steady ? 'steady-off' : 'steady-on')} onClick={() => onPress(steady ? 'steady-off' : 'steady-on')}>{steady ? 'Slide back to Rise' : 'Slide to Steady'}</button>
      <button type="button" disabled={!live || !may('release') || off.length === 2} onClick={() => onPress('release')}>Pull the tabs</button>
      <button type="button" disabled={!live || !may('rehook') || off.length === 0} onClick={() => onPress('rehook')}>Hook the cords on</button>
      <button type="button" disabled={!live || !may('repaired') || !signable} onClick={() => onPress('repaired')}>Sign off the repair</button>
    </div>
    {!live && <p className="hips-bar-note">Played as the standard worked it: nothing can be pressed in it.</p>}
    {live && ROLES.find(item => item.role === role)!.presses.length === 0 && <p className="hips-bar-note">The {role.toLowerCase()} presses nothing on the tablet.</p>}
    {live && signable && !may('repaired') && <p className="hips-bar-note">Only a technician signs off a repair.</p>}
    {refused && <p className="hips-bar-note" role="status">Not hooked on: a cord hooks on only with its path short, sitting back with the legs stretched out.</p>}

    <section aria-label="Alerts" className="hips-bar-alerts">
      {raised === 0 ? <p className="hips-bar-note">No alerts.</p> : <ul>
        {shown.alerts.map(alert => {
          const repair = REPAIRS[alert.id], isOpen = alert.closed === null;
          const closed = isOpen ? '' : HOOKED_ON_CLOSES.includes(alert.id) ? ', hooked back on' : ', signed off';
          return <li key={`${alert.id}-${alert.t}`} data-open={isOpen} data-call={alert.call || undefined}>
            <strong>{alert.call ? 'Call: ' : ''}{alert.text}</strong> <span className="hips-bar-time">{alert.t.toFixed(1)} s{closed}</span>
            {isOpen && <p>{repair.who}: {repair.repair}</p>}
          </li>;
        })}
      </ul>}
    </section>
    <p className="hand-bar-note">Simulated person, not a real one. Nothing is saved.</p>
  </section>;
}
