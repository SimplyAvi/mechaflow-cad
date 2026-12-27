/* One work order up close, the fourth level under a station's cell: the repair as a relay between the roles that take
 * its steps, each step in its taker's lane with the one under way lit; the steps in order with who took each and when,
 * and the button for the person whose step it is; what must be true before the restart; the locks on the cell; what
 * the stop has cost; and the record of every entry. It shows to the roles that see work orders (roles.ts). */
import { Circle, CircleCheck, Lock } from 'lucide-react';
import { useEffect, useRef } from 'react';
import {
  anyOf, equipmentDef, modeDef, personOf, roleNames, rolesFor, type ActionId, type Simulation, type Target, type WorkOrder,
} from '../sim';
import { relayOf, signOffsOf, stopOf, type Lane, type Relay, type RelayStep } from './relay';
import { StepButtons } from './StepButton';
import { clockAt, span, stepsFor } from './words';

interface Props {
  sim: Simulation;
  order: WorkOrder;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
}

const laneName = (lane: Lane): string => (lane === 'plant' ? 'The plant' : roleNames[lane]);

/** The work order's name as a level: a jam is cleared, anything else repaired. */
export const repairLevelName = (order: WorkOrder): string => `${order.kind === 'jam' ? 'Jam' : 'Repair'} ${order.id}`;

export function RepairLevel({ sim, order, person, onAct }: Props) {
  const relay = relayOf(sim, order);
  const station = sim.def.stations.find(candidate => candidate.id === order.station)!;
  const equipment = equipmentDef(sim, order.station, order.equipment).name;
  const mode = modeDef(sim, order.station, order.equipment, order.mode);
  return <section className="plant-floor-card plant-repair" aria-label={`${repairLevelName(order)} at ${station.name}`}>
    <div className="plant-floor-head">
      <h2>{repairLevelName(order)} <span className="plant-muted">Level 4 · {station.name}, {equipment}: {mode.name.toLowerCase()}</span></h2>
      <p className="plant-repair-progress">{relay.progress}</p>
    </div>
    <RelayLanes sim={sim} relay={relay} />
    <div className="plant-cell-grid">
      <div className="plant-cell-main">
        <StepList sim={sim} relay={relay} person={person} onAct={onAct} />
        <Record sim={sim} order={order} />
      </div>
      <div className="plant-cell-side">
        <SignOffs sim={sim} order={order} />
        {order.kind !== 'jam' && <Locks sim={sim} order={order} />}
        <StopCost sim={sim} order={order} />
      </div>
    </div>
  </section>;
}

/** What a step's box in the relay says under its name: who took it and when, that it is under way or waiting, or
 * nothing yet. */
function boxWords(sim: Simulation, step: RelayStep): string {
  if (step.state === 'current') return step.held ? 'waiting' : 'now';
  if (step.state === 'next') return '';
  const at = step.at === undefined ? '' : clockAt(sim, step.at);
  return step.by ? `${step.by.name.split(' ')[0]} ${at}` : step.owner === 'Not needed' ? 'not needed' : at;
}

// Each box leaves this share of its column clear on either side (plant.css, .plant-relay-step's margin); the links
// between boxes start and end there. A grid item's percentage margin is of its column's width, so the drawing and the
// boxes agree at any width.
const GAP = 0.06;
// The narrowest a step's column gets, so a two-line name and its taker's first name and time stay inside the box; a
// narrower floor scrolls the relay sideways. The lane names' column is 8.5rem (plant.css).
const COLUMN = 96;

/** The relay drawn as lanes, one per role, the steps left to right with a link from each to the next. */
function RelayLanes({ sim, relay }: { sim: Simulation; relay: Relay }) {
  const { steps, lanes } = relay;
  const columns = steps.length;
  const row = (step: RelayStep): number => lanes.indexOf(step.lane);
  const x = (column: number): number => (column / columns) * 100;
  const y = (lane: number): number => ((lane + 0.5) / lanes.length) * 100;
  const links = steps.slice(1).map((step, index) => {
    const from = steps[index];
    const start = `M ${x(index + 1 - GAP)} ${y(row(from))}`;
    const path = row(from) === row(step)
      ? `${start} H ${x(index + 1 + GAP)}`
      : `${start} H ${x(index + 1)} V ${y(row(step))} H ${x(index + 1 + GAP)}`;
    return <path key={step.id} d={path} className={step.state === 'next' ? 'is-next' : 'is-done'} />;
  });
  const scroller = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLLIElement>(null);
  const lit = useRef<HTMLLIElement>(null);
  const current = steps.find(step => step.state === 'current')?.id;
  // In a window too narrow for every step the relay scrolls sideways under its lane names, which stay put; each time
  // the work moves on, the step under way is brought to the middle of the lanes if it is not wholly in view, so
  // whoever looks sees whose turn it is without scrolling.
  useEffect(() => {
    const view = scroller.current;
    const box = lit.current;
    if (!view || !box || view.scrollWidth <= view.clientWidth) return;
    const names = labels.current?.offsetWidth ?? 0;
    const left = box.getBoundingClientRect().left - view.getBoundingClientRect().left + view.scrollLeft;
    const right = left + box.offsetWidth;
    if (left >= view.scrollLeft + names && right <= view.scrollLeft + view.clientWidth) return;
    view.scrollLeft = (left + right) / 2 - (names + view.clientWidth) / 2;
  }, [relay.order.id, current]);
  return <figure className="plant-relay" aria-labelledby="plant-relay-caption">
    <figcaption id="plant-relay-caption">Who takes each step <span className="plant-muted">a lane per role; the lit step is under way</span></figcaption>
    <div className="plant-relay-scroll" ref={scroller}>
      <div className="plant-relay-body" style={{ gridTemplateRows: `repeat(${lanes.length}, var(--plant-lane))`, minWidth: `calc(8.5rem + ${columns * COLUMN}px)` }}>
        <ul className="plant-relay-lanes" aria-hidden="true">
          {lanes.map((lane, index) => <li key={lane} ref={index ? undefined : labels}>{laneName(lane)}</li>)}
        </ul>
        <div className="plant-relay-track" style={{ gridRow: `1 / span ${lanes.length}` }}>
          <svg className="plant-relay-links" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{links}</svg>
          <ol aria-label={`Who takes each step of ${relay.order.id}`} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${lanes.length}, var(--plant-lane))` }}>
            {steps.map((step, index) => <li key={step.id} className={`plant-relay-step is-${step.state}`} style={{ gridRow: row(step) + 1, gridColumn: index + 1 }}
              aria-current={step.state === 'current' ? 'step' : undefined} ref={step.state === 'current' ? lit : undefined}>
              <strong>{step.label}</strong>
              <span className="plant-visually-hidden">: {laneName(step.lane)}, {step.state === 'done' ? `done by ${step.owner}` : step.state === 'current' ? (step.held ? 'waiting' : 'under way') : 'to come'}</span>
              <span aria-hidden="true">{boxWords(sim, step)}</span>
            </li>)}
          </ol>
        </div>
      </div>
    </div>
  </figure>;
}

/** The steps in order: what each means, who took it and when or who takes it, and the button for one's own step. */
function StepList({ sim, relay, person, onAct }: { sim: Simulation; relay: Relay; person: string; onAct: Props['onAct'] }) {
  const mine = stepsFor(sim, person).mine.find(step => step.target.workOrder === relay.order.id);
  const taken = (step: RelayStep): string => {
    if (step.state === 'done') return step.at === undefined ? step.owner : `${step.owner}, ${clockAt(sim, step.at)}`;
    if (step.state === 'current') return step.held ? `Waiting, then ${step.owner}` : `Now: ${step.owner}`;
    return step.owner;
  };
  return <section className="plant-panel plant-repair-steps" aria-label="Steps">
    <h2>Steps <span className="plant-muted">one owner each</span></h2>
    <ol>{relay.steps.map((step, index) => <li key={step.id} className={`is-${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
      <span className="plant-repair-number" aria-hidden="true">{step.state === 'done' ? '✓' : index + 1}</span>
      <div>
        <p><strong>{step.label}</strong> <span className="plant-muted">{laneName(step.lane)} · {taken(step)}</span></p>
        <p className="plant-repair-what">{step.what}</p>
        {step.state === 'current' && (mine
          ? <StepButtons sim={sim} person={person} step={mine} onAct={onAct} />
          : <p className="plant-repair-waiting">{step.pending ? `Waiting for ${step.owner}.` : relay.progress}</p>)}
      </div>
    </li>)}</ol>
  </section>;
}

/** What must be true before the station runs again, each ticked once it is, and who restarts it then. */
function SignOffs({ sim, order }: { sim: Simulation; order: WorkOrder }) {
  const jam = order.kind === 'jam';
  const last = order.history.find(entry => entry.stage === (jam ? 'restarted' : 'approved'));
  const then = last?.person
    ? `${jam ? 'Restarted' : 'Restart approved'} by ${personOf(sim, last.person).name} at ${clockAt(sim, last.at)}.`
    : jam ? `Then ${anyOf(rolesFor('restart'))} restarts it at the cell.` : `Then ${anyOf(rolesFor('approve-restart'))} approves the restart.`;
  return <section className="plant-panel plant-repair-signoffs" aria-label="Before restart">
    <h2>Before restart <span className="plant-muted">all must be true</span></h2>
    <ul>{signOffsOf(sim, order).map(signOff => <li key={signOff.label} className={signOff.met ? 'is-met' : 'is-open'}>
      {signOff.met ? <CircleCheck size={16} aria-hidden="true" /> : <Circle size={16} aria-hidden="true" />}
      <span>{signOff.label}<span className="plant-visually-hidden">{signOff.met ? ': yes' : ': not yet'}</span></span>
    </li>)}</ul>
    <p className="plant-muted">{then}</p>
  </section>;
}

/** Each person's lock and tag on the cell's energy: nobody works inside a cell that can move. */
function Locks({ sim, order }: { sim: Simulation; order: WorkOrder }) {
  const { locks } = sim.stations[order.station];
  return <section className="plant-panel plant-repair-locks" aria-label="Locks on the cell">
    <h2>Locks on the cell <span className="plant-muted">{locks.length ? `${locks.length} on` : 'none on'}</span></h2>
    {locks.length
      ? <ul>{locks.map(lock => <li key={lock.person}><Lock size={14} aria-hidden="true" /> {personOf(sim, lock.person).name}&apos;s lock and tag, on since {clockAt(sim, lock.at)}</li>)}</ul>
      : <p className="plant-muted">{order.state === 'closed' ? 'Every lock came off before the restart.' : 'Only the person who puts a lock on takes it off.'}</p>}
  </section>;
}

/** How long the station has stood for this work and the cycles that time would have run. */
function StopCost({ sim, order }: { sim: Simulation; order: WorkOrder }) {
  const stop = stopOf(sim, order);
  const cycle = sim.def.stations.find(station => station.id === order.station)!.cycleSeconds;
  return <section className="plant-panel plant-repair-cost" aria-label="Cost of this stop">
    <h2>Cost of this stop <span className="plant-muted">simulated</span></h2>
    {stop
      ? <p><strong>{span(stop.seconds)}</strong> stopped{order.state === 'closed' ? '' : ' so far'}, time for {stop.cycles} of its {cycle} s cycles.</p>
      : <p>Still running: it stops for the repair once the technician is there and the cycle under way ends.</p>}
  </section>;
}

/** Every entry on the work order, with its time and who made it: the record a later review reads. */
function Record({ sim, order }: { sim: Simulation; order: WorkOrder }) {
  return <section className="plant-panel plant-repair-record" aria-label="Record">
    <h2>Record <span className="plant-muted">every entry, with who and when</span></h2>
    <ol>{order.history.map((entry, index) => <li key={index}>
      <time>{clockAt(sim, entry.at)}</time>
      <span>{entry.text}</span>
      {entry.person && <span className="plant-muted">{personOf(sim, entry.person).name}</span>}
    </li>)}</ol>
  </section>;
}
