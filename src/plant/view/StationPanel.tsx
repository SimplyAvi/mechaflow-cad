/* One station up close: what it does, its state and counts, the parts of the product it makes and fits, the controls
 * at its cell that the person's role may use, each machine with its make and model, its wear signals and the ways it
 * fails, its safety cell and its quality checks. */
import { useId, useState } from 'react';
import { ChevronDown, DoorClosed, DoorOpen, Pause, Play, Power, RotateCcw } from 'lucide-react';
import {
  can, hazardsOf, kitFor, level, partsAt, personOf, sees, spareDef, statusNames, type ActionId, type Basis, type EquipmentDef, type FailureModeDef,
  type PartRoute, type Simulation, type Target,
} from '../sim';
import { STATUS_LOOK } from './look';
import { SignalMeter } from './SignalMeter';
import { StepButtons } from './StepButton';
import { heldOf, inSentence, lasting, span, stepsFor } from './words';

interface Props {
  sim: Simulation;
  station: string;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
  onClose: () => void;
}

const STOP_CATEGORY = {
  0: 'stop category 0: power is cut at once',
  1: 'stop category 1: the robots brake to a stop, then power is cut',
  2: 'stop category 2: the robots brake to a stop and stay powered',
} as const;

function causeWords(equipment: EquipmentDef, mode: FailureModeDef): string {
  if (mode.cause === 'wear') {
    const signal = equipment.signals?.find(candidate => candidate.id === mode.signal);
    return `Wears out: follows its ${signal ? inSentence(signal.name) : 'signal'}, which warns at ${signal?.warn}${signal?.alarm === undefined ? '' : `, alarms at ${signal.alarm}`} ${signal?.unit}`;
  }
  const hours = (mode.mtbfHours ?? 0) / (equipment.count ?? 1);
  const every = hours >= 100 ? `${Math.round(hours).toLocaleString('en')} h` : `${Math.round(hours * 10) / 10} h`;
  return `${mode.cause === 'jam' ? 'Jams' : 'Fails without warning'} about once every ${every} of running${equipment.count && equipment.count > 1 ? ` across all ${equipment.count}` : ''}`;
}

/** What a person at the machine may ask for with a reason: a technician to look at something they saw, or the work
 * in the station held for quality. Each shows only to the roles that may ask. */
function AskFor({ sim, station, person, onAct }: Omit<Props, 'onClose'>) {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  const run = sim.stations[station];
  const me = personOf(sim, person);
  const [what, setWhat] = useState('');
  const [saw, setSaw] = useState('');
  const [why, setWhy] = useState('');
  const caption = useId();
  const modes = def.equipment.flatMap(equipment => equipment.failureModes.filter(mode => mode.cause !== 'jam').map(mode => ({
    value: `${equipment.id}|${mode.id}`, label: `${equipment.name}: ${inSentence(mode.name)}`,
  })));
  const chosen = modes.find(mode => mode.value === what);
  const mayCall = can(me.role, 'call-maintenance') && modes.length > 0;
  const mayHold = can(me.role, 'hold-work') && !run.held;
  if (!mayCall && !mayHold) return null;
  return <section className="plant-subsection plant-ask" aria-label="Ask for help">
    <h3>Ask for help</h3>
    {mayCall && <form aria-label="Call maintenance" onSubmit={event => {
      event.preventDefault();
      const [equipment, mode] = what.split('|');
      onAct('call-maintenance', { station, equipment, mode, reason: saw });
      setSaw('');
    }}>
      {/* A failure, named after its machine, often runs past the panel's width, and a closed list draws one line only:
        * the list lies unseen over a face that draws the chosen failure whole, on as many lines as it needs. The list
        * is named by the caption alone, since the label also holds the face's words. */}
      <label className="plant-pick-field"><span id={caption}>What looks wrong</span>
        <span className="plant-pick">
          <select aria-labelledby={caption} value={what} onChange={event => setWhat(event.target.value)}>
            <option value="">Choose</option>
            {modes.map(mode => <option key={mode.value} value={mode.value}>{mode.label}</option>)}
          </select>
          <span className="plant-pick-face" aria-hidden="true"><span>{chosen?.label ?? 'Choose'}</span><ChevronDown size={14} /></span>
        </span>
      </label>
      <label>What you saw<input type="text" value={saw} onChange={event => setSaw(event.target.value)} placeholder="A noise, a leak, a smell" /></label>
      <button type="submit" disabled={!what}>Call maintenance</button>
    </form>}
    {mayHold && <form aria-label="Hold work" onSubmit={event => {
      event.preventDefault();
      onAct('hold-work', { station, reason: why });
      setWhy('');
    }}>
      <label>Why the work is held<input type="text" value={why} onChange={event => setWhy(event.target.value)} placeholder="What looks wrong with it" /></label>
      <button type="submit">Hold the work for quality</button>
    </form>}
  </section>;
}

const words = (id: string): string => id.replace(/-/g, ' ');

/** Where a figure comes from, linked when it has a page. */
function Source({ basis }: { basis: Basis }) {
  return basis.url ? <a href={basis.url} target="_blank" rel="noreferrer">{basis.text}</a> : <>{basis.text}</>;
}

/** Parts of the product with what happens to each here; a long list starts folded so the panel stays short. */
function PartList({ title, routes, says }: { title: string; routes: PartRoute[]; says: (route: PartRoute) => string }) {
  if (!routes.length) return null;
  return <details className="plant-parts" open={routes.length <= 6}>
    <summary>{title} ({routes.length})</summary>
    <ul>{routes.map(route => <li key={route.part}>
      <strong>{route.name}{route.quantity > 1 ? ` × ${route.quantity}` : ''}</strong>: {says(route)}
    </li>)}</ul>
  </details>;
}

export function StationPanel({ sim, station, person, onAct, onClose }: Props) {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  const run = sim.stations[station];
  const me = personOf(sim, person);
  const look = STATUS_LOOK[run.status];
  const Icon = look.icon;
  const mine = stepsFor(sim, person).mine.filter(step => step.target.station === station);
  const guarded = (def.cell?.guards ?? []).some(guard => guard !== 'fence');
  const jam = sim.workOrders.find(order => order.station === station && order.kind === 'jam' && order.state !== 'closed');
  const controls: Array<{ action: ActionId; label: string; icon: typeof Play; show: boolean }> = [
    { action: 'open-guard', label: 'Open the guard', icon: DoorOpen, show: guarded && !run.guardOpen },
    { action: 'close-guard', label: 'Close the guard', icon: DoorClosed, show: run.guardOpen },
    { action: 'reset', label: 'Reset the safety stop', icon: RotateCcw, show: run.safetyLatched },
    { action: 'restart', label: 'Restart', icon: Power, show: run.needsRestart || run.safetyLatched || run.guardOpen },
    { action: 'pause', label: 'Pause', icon: Pause, show: !run.paused },
    { action: 'resume', label: 'Resume', icon: Play, show: run.paused },
  ];
  // A control the person's next step already offers shows once, as that step.
  const usable = controls.filter(control => control.show && can(me.role, control.action) && !mine.some(step => step.action === control.action));
  const inputs = def.inputs.map(input => sim.def.buffers.find(buffer => buffer.id === input.buffer)!);
  const showSignals = sees(me.role, 'signals');
  const counted = (kind: EquipmentDef['kind']): number => def.equipment.filter(equipment => equipment.kind === kind).reduce((sum, equipment) => sum + (equipment.count ?? 1), 0);
  const robots = counted('robot');
  const people = counted('person');
  const runBy = robots ? null : people ? `${people} ${people === 1 ? 'person' : 'people'}` : def.equipment.length ? 'Machines' : null;
  const parts = partsAt(sim.def, station);
  const stationName = (id: string): string => sim.def.stations.find(candidate => candidate.id === id)?.name ?? id;
  const madeHere = (route: PartRoute): string => {
    const here = route.steps.filter(step => step.station === station).map(step => words(step.process)).join(', ');
    return route.fittedAt === station ? here : `${here}; fitted at ${stationName(route.fittedAt)}`;
  };

  return <section className="plant-panel plant-station-panel" aria-labelledby={`station-${station}-title`}>
    <header className="plant-panel-head">
      <h2 id={`station-${station}-title`}>{def.name}</h2>
      <button type="button" onClick={onClose} aria-label={`Close ${def.name}`}>Close</button>
    </header>
    <p>{def.does}</p>
    <p className={`plant-status-line tone-${look.tone}`}>
      <Icon size={16} aria-hidden="true" /> <strong>{statusNames[run.status][0].toUpperCase() + statusNames[run.status].slice(1)}</strong> {lasting(sim.now - run.since)}
    </p>
    <dl className="plant-facts">
      <div><dt>Makes</dt><dd>{def.output.unitName}</dd></div>
      <div><dt>Process</dt><dd>{def.kind[0].toUpperCase()}{def.kind.slice(1).replace(/-/g, ' ')}</dd></div>
      {robots > 0 && <div><dt>Robots</dt><dd>{robots}</dd></div>}
      {runBy && <div><dt>Run by</dt><dd>{runBy}</dd></div>}
      <div><dt>Cycle</dt><dd>{def.cycleSeconds} s</dd></div>
      <div><dt>Made</dt><dd>{run.made}</dd></div>
      <div><dt>Made bad</dt><dd>{run.madeBad}</dd></div>
      {def.reject && <div><dt>Rejected</dt><dd>{run.rejected}</dd></div>}
      {def.quality?.rework && <div><dt>Reworked</dt><dd>{run.reworked}</dd></div>}
      {inputs.map(buffer => <div key={buffer.id}><dt>{buffer.name}</dt><dd>{heldOf(buffer, level(sim, buffer.id))}</dd></div>)}
    </dl>

    {hazardsOf(sim, station).length > 0 && <section className="plant-subsection" aria-label="Hazards and protective equipment">
      <h3>Hazards</h3>
      <ul>{hazardsOf(sim, station).map(hazard => <li key={hazard.id}><strong>{hazard.name}</strong>: wear {hazard.ppe.join(', ')}. {hazard.response}</li>)}</ul>
      {can(me.role, 'wear-ppe') && (sim.safety.ppe[person] === station
        ? <p className="plant-muted">You are wearing {kitFor(sim, station).join(', ')}.</p>
        : <button type="button" onClick={() => onAct('wear-ppe', { station })}>Put on protective equipment</button>)}
    </section>}

    {sim.def.assurance?.estops?.some(zone => zone.stations.includes(station)) && can(me.role, 'emergency-stop') && <section className="plant-subsection" aria-label="Emergency stop">
      {(() => {
        const zone = sim.def.assurance!.estops!.find(candidate => candidate.stations.includes(station))!;
        return sim.safety.pressed[zone.id]
          ? <p className="plant-muted">{zone.name} is stopped. It needs a reset, then a restart of each station.</p>
          : <button type="button" onClick={() => onAct('emergency-stop', { station })}>Emergency stop: {zone.name}</button>;
      })()}
    </section>}

    {(mine.length > 0 || usable.length > 0) && <div className="plant-controls" role="group" aria-label={`What you can do at ${def.name}`}>
      {mine.map(step => <StepButtons key={`${step.action}-${step.target.workOrder ?? step.target.alarm ?? ''}`} sim={sim} person={person} step={step} onAct={onAct} />)}
      {jam && jam.state === 'requested' && run.guardOpen && can(me.role, 'clear-jam') && !mine.some(step => step.action === 'clear-jam')
        && <button type="button" onClick={() => onAct('clear-jam', { station })}>Clear the jam</button>}
      {usable.map(({ action, label, icon: ControlIcon }) => <button key={action} type="button" className="plant-control" onClick={() => onAct(action, { station })}>
        <ControlIcon size={16} aria-hidden="true" /><span>{label}</span>
      </button>)}
    </div>}

    {(parts.made.length > 0 || parts.fitted.length > 0) && <section className="plant-subsection" aria-label="Parts">
      <h3>Parts</h3>
      <PartList title="Made here" routes={parts.made} says={madeHere} />
      <PartList title="Fitted here" routes={parts.fitted} says={route => `${words(route.join)}${route.source === 'buy' ? ', bought in' : ''}`} />
    </section>}
    <AskFor sim={sim} station={station} person={person} onAct={onAct} />

    {def.cell && <section className="plant-subsection" aria-label="Safety cell">
      <h3>Safety cell</h3>
      <p>{def.cell.describe} Opening a guard is {STOP_CATEGORY[def.cell.stopCategory]}.</p>
      <p className="plant-muted">Guard {run.guardOpen ? 'open' : 'closed'}{run.safetyLatched ? ' · safety stop latched until reset' : ''}{run.locks.length ? ` · locked out by ${run.locks.map(lock => personOf(sim, lock.person).name).join(' and ')}` : ''}</p>
    </section>}

    {def.quality && <section className="plant-subsection" aria-label="Quality">
      <h3>Quality</h3>
      {def.quality.inspects && <p>Checks {inSentence(def.quality.inspects.checks)} with {inSentence(def.quality.inspects.method)}; finds {Math.round(def.quality.inspects.detection * 100)}% of what is wrong, and sends it for rework.</p>}
      {def.quality.defectRate !== undefined && <p>About {Math.round(def.quality.defectRate * 1000) / 10}% come out with: {def.quality.defect?.toLowerCase()}.</p>}
      {def.quality.rework && <p>Puts right what the inspection found, then sends it back to be checked again.</p>}
      {def.quality.hold && <p>Holds each batch until {def.quality.hold.reason}; a quality inspector releases it.</p>}
    </section>}

    <section className="plant-subsection" aria-label="Machines">
      <h3>Machines</h3>
      {def.equipment.map(equipment => <article key={equipment.id} className="plant-machine">
        <h4>{equipment.name}</h4>
        <p>{equipment.does}</p>
        {equipment.model && <p className="plant-basis">Model: {equipment.model.name}, from <Source basis={equipment.model.basis} /></p>}
        {equipment.spec && <dl className="plant-spec">{equipment.spec.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
        {showSignals && equipment.signals?.map(signal => <SignalMeter key={signal.id} signal={signal}
          value={run.signals[`${equipment.id}/${signal.id}`]} trend={sim.trends[`${station}/${equipment.id}/${signal.id}`] ?? []} />)}
        {!showSignals && equipment.signals?.length ? <p className="plant-muted">Its wear signals are shown to maintenance, supervisors and engineers.</p> : null}
        {equipment.failureModes.length > 0 && <details className="plant-modes">
          <summary>How it fails and how it is put right ({equipment.failureModes.length})</summary>
          <ul>{equipment.failureModes.map(mode => <li key={mode.id}>
            <strong>{mode.name}</strong>: {causeWords(equipment, mode)}.{' '}
            {mode.effect === 'defects' ? 'Past its warning level it makes bad parts. ' : 'It stops the station. '}
            Put right by {mode.repair.by === 'operator' ? 'an operator' : 'a maintenance technician'} in {mode.repair.minutes} min{mode.repair.lockout ? ', locked out' : ''}: {mode.repair.steps.join('; ').toLowerCase()}.
            {mode.repair.spare ? ` Spare: ${inSentence(mode.repair.spare)}.` : ''}
            {mode.repair.part ? ` Spare part: ${inSentence(spareDef(sim, mode.repair.part).name)}.` : ''}
            {mode.basis ? ` ${mode.basis.text}` : ''}
          </li>)}</ul>
        </details>}
        {equipment.routines?.map(routine => <p key={routine.id} className="plant-muted">{routine.name} every {routine.everyCycles} cycles, {span(routine.seconds)}.</p>)}
      </article>)}
    </section>
  </section>;
}
