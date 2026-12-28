/* The lists beside the floor: alarms with their priority and what comes next, work orders with each step from report
 * to restart, the people on shift and what each role may do, held work, and drills. Each shows only to the roles
 * that see it (roles.ts). */
import { useLayoutEffect, useRef, useState } from 'react';
import { Siren } from 'lucide-react';
import {
  alarmFigures, alarmList, alarmState, alarmStateNames, can, heldBatch, jobOf, personOf, PRIORITIES, ROLES, roleDuties, roleNames, rolesFor, spareDef, stationDef, workOf,
  type ActionId, type Alarm, type Simulation, type Target,
} from '../sim';
import { PRIORITY_LOOK } from './look';
import { PriorityMark } from './PriorityMark';
import { clockAt, inSentence, orderProgress, span, stagesOf } from './words';

interface ActProps {
  sim: Simulation;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
}

/** The span the alarm rate is read over: EEMUA 191 and ISA-18.2 set their targets per operator per 10 minutes. */
const RATE_SECONDS = 10 * 60;

/** The form that sets an alarm aside: a reason and a time limit, both asked for, since a shelved alarm comes back. */
function ShelveForm({ alarm, max, onShelve }: { alarm: Alarm; max: number; onShelve: (reason: string, minutes: number) => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [minutes, setMinutes] = useState(String(Math.min(30, max)));
  const form = useRef<HTMLFormElement>(null);
  // While the form is open the alarm's tag and message are pinned over the top of the list (plant.css). The row carries
  // their height, so a control the keyboard moves to scrolls clear of them instead of stopping underneath.
  useLayoutEffect(() => {
    const row = form.current?.closest('li');
    const head = row?.querySelector<HTMLElement>('.plant-alarm-head');
    if (!row || !head || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => row.style.setProperty('--plant-alarm-head', `${head.offsetHeight}px`));
    watch.observe(head);
    return () => { watch.disconnect(); row.style.removeProperty('--plant-alarm-head'); };
  }, [open]);
  if (!open) return <button type="button" onClick={() => setOpen(true)}>Shelve</button>;
  return <form ref={form} className="plant-shelve" aria-label={`Shelve ${alarm.id}`} onSubmit={event => {
    event.preventDefault();
    onShelve(reason, Number(minutes));
    setOpen(false);
  }}>
    <label>Reason<input type="text" value={reason} onChange={event => setReason(event.target.value)} placeholder="Why it can wait" /></label>
    <label>Minutes, {max} at most<input type="number" min={1} max={max} value={minutes} onChange={event => setMinutes(event.target.value)} /></label>
    <button type="submit">Shelve {alarm.id}</button>
    <button type="button" onClick={() => setOpen(false)}>Cancel</button>
  </form>;
}

export function AlarmList({ sim, person, onAct }: ActProps) {
  const me = personOf(sim, person);
  const rules = sim.def.alarmRules;
  const alarms = alarmList(sim);
  const shelved = sim.alarms.filter(alarm => alarm.shelved);
  const heldBack = sim.alarms.filter(alarm => alarm.heldBack && alarm.active);
  const figures = alarmFigures(sim);
  const cleared = sim.alarms.filter(alarm => !alarm.active && alarm.acknowledged).length;
  const stateOf = (alarm: Alarm): string => {
    const state = alarmState(alarm);
    const by = alarm.acknowledged ? ` by ${personOf(sim, alarm.acknowledged.person).name} at ${clockAt(sim, alarm.acknowledged.at)}` : '';
    return `${alarmStateNames[state]}${state === 'acknowledged' || state === 'normal' ? by : ''}.`;
  };
  const row = (alarm: Alarm, extra?: React.ReactNode) => <li key={alarm.id} className={`priority-${alarm.priority}${alarm.acknowledged ? ' is-acknowledged' : ''}`}>
    <span className="plant-priority"><PriorityMark priority={alarm.priority} /> {PRIORITY_LOOK[alarm.priority].label}</span>
    <div>
      <div className="plant-alarm-head">
        <p><strong>{alarm.id}</strong> · {clockAt(sim, alarm.at)} · {stationDef(sim, alarm.station).name}</p>
        <p>{alarm.text}</p>
      </div>
      <p className="plant-muted"><span className="plant-alarm-state">{stateOf(alarm)}</span> {alarm.active ? `Response: ${alarm.next}` : 'The condition has cleared.'}</p>
      {extra}
    </div>
  </li>;
  const recent = sim.alarms.filter(alarm => alarm.at > sim.now - RATE_SECONDS).length;
  return <section className="plant-panel" aria-label="Alarms">
    <div className="plant-panel-head">
      <h2>Alarms <span className="plant-muted">by priority</span></h2>
      <div className="plant-alarm-counts">
        <span>{recent} in the last 10 min</span>
        <ul aria-label="Open by priority">{PRIORITIES.map(priority => <li key={priority} className="plant-alarm-count" aria-label={`${PRIORITY_LOOK[priority].label}: ${figures.open[priority]} open`}>
          <PriorityMark priority={priority} /><span aria-hidden="true">{figures.open[priority]}</span>
        </li>)}</ul>
      </div>
    </div>
    {figures.unacknowledged > 0 && <p className="plant-muted">{figures.unacknowledged} not acknowledged.</p>}
    {figures.flooding && <p className="plant-flood" role="status">
      <Siren size={14} aria-hidden="true" /> Alarm flood: more than {rules?.floodCount} alarms in {span(rules?.floodSeconds ?? 0)}. Low and medium alarms that are not about safety are held back until the rate falls.
    </p>}
    {alarms.length === 0 ? <p className="plant-muted">No open alarms.{cleared ? ` ${cleared} cleared this shift.` : ''}</p>
      : <ul className="plant-alarms" aria-label="Alarm list">{alarms.map(alarm => row(alarm, <div className="plant-alarm-actions">
        {!alarm.acknowledged && can(me.role, 'acknowledge') && <button type="button" onClick={() => onAct('acknowledge', { station: alarm.station, alarm: alarm.id })}>Acknowledge</button>}
        {rules && alarm.active && can(me.role, 'shelve') && (rules.neverShelve.includes(alarm.priority)
          ? <span className="plant-muted">A {alarm.priority} alarm is never shelved.</span>
          : <ShelveForm alarm={alarm} max={rules.shelveMaxMinutes} onShelve={(reason, minutes) => onAct('shelve', { station: alarm.station, alarm: alarm.id, reason, minutes })} />)}
      </div>))}</ul>}
    {shelved.length > 0 && <>
      <h3>Shelved ({shelved.length})</h3>
      <ul className="plant-alarms" aria-label="Shelved alarms">{shelved.map(alarm => row(alarm, <div className="plant-alarm-actions">
        <span>Shelved by {personOf(sim, alarm.shelved!.person).name} until {clockAt(sim, alarm.shelved!.until)}: {alarm.shelved!.reason}</span>
        {can(me.role, 'unshelve') && <button type="button" onClick={() => onAct('unshelve', { station: alarm.station, alarm: alarm.id })}>Put back on the list</button>}
      </div>))}</ul>
    </>}
    {heldBack.length > 0 && <details>
      <summary>Held back during the flood ({heldBack.length})</summary>
      <ul className="plant-alarms" aria-label="Alarms held back">{heldBack.map(alarm => row(alarm))}</ul>
    </details>}
    {rules && <p className="plant-basis">{rules.basis.estimate ? 'Estimate: ' : 'Basis: '}{rules.basis.text}</p>}
  </section>;
}

const KIND_WORDS = { corrective: 'Repair', predictive: 'Planned from a warning', planned: 'Planned maintenance', jam: 'Jam' } as const;

export function WorkOrderList({ sim }: { sim: Simulation }) {
  const orders = [...sim.workOrders].sort((a, b) => Number(a.state === 'closed') - Number(b.state === 'closed') || b.createdAt - a.createdAt);
  return <section className="plant-panel" aria-labelledby="plant-orders-title">
    <h2 id="plant-orders-title">Work orders</h2>
    {orders.length === 0 ? <p className="plant-muted">No work orders yet this shift.</p>
      : <ul className="plant-orders">{orders.map(order => {
        const station = stationDef(sim, order.station);
        const equipment = station.equipment.find(item => item.id === order.equipment)!;
        const mode = workOf(sim, order);
        // An order a person called for says who, where one a reading asked for says so.
        const caller = order.kind === 'predictive' ? order.history[0]?.person : undefined;
        return <li key={order.id} className={order.state === 'closed' ? 'is-closed' : undefined} aria-label={`${order.id}, ${station.name}`}>
          <p><strong>{order.id}</strong> · {caller ? `Called by ${personOf(sim, caller).name}` : KIND_WORDS[order.kind]} · {station.name}</p>
          <p>{equipment.name}: {inSentence(mode.name)}{order.urgent && order.state !== 'closed' ? ' · due now: the reading passed its alarm level' : ''}</p>
          {mode.part && <p className="plant-muted">Spare part: {inSentence(spareDef(sim, mode.part).name)}, {order.partUsed ? 'taken from the store' : `${sim.stock[mode.part] ?? 0} in the store`}.</p>}
          <ol className="plant-stages" aria-label={`${order.id} steps`}>{stagesOf(sim, order).map(stage => <li key={stage.label} className={`is-${stage.state}`}
            aria-current={stage.state === 'current' ? 'step' : undefined}>{stage.label}</li>)}</ol>
          <p className="plant-muted">{orderProgress(sim, order)}</p>
          <details><summary>History</summary><ul>{order.history.map(entry => <li key={`${entry.at}-${entry.text}`}>
            {clockAt(sim, entry.at)} {entry.text}{entry.person ? ` (${personOf(sim, entry.person).name})` : ''}
          </li>)}</ul></details>
        </li>;
      })}</ul>}
  </section>;
}

const ACTION_WORDS: Readonly<Partial<Record<ActionId, string>>> = {
  acknowledge: 'Acknowledge alarms', shelve: 'Shelve an alarm, with a reason and a time limit', 'call-maintenance': 'Call maintenance to a machine',
  'hold-work': 'Hold work for quality', dispatch: 'Send a technician', lock: 'Lock out', 'try-start': 'Verify zero energy', 'find-cause': 'Find the cause',
  repair: 'Repair', unlock: 'Take their own lock off', verify: 'Test a repair', 'sign-off': 'Sign a repaired machine off',
  'approve-restart': 'Approve a restart after a repair', 'clear-jam': 'Clear a jam', reset: 'Reset a safety stop',
  restart: 'Restart a station', 'release-hold': 'Release held work', 'inject-fault': 'Start a drill',
  sample: 'Draw a batch sample', 'enter-results': 'Enter laboratory results', 'rework-batch': 'Send a batch for rework', 'reject-batch': 'Reject a batch',
  'adjust-process': 'Adjust the process', 'emergency-stop': 'Press an emergency stop', 'wear-ppe': 'Put on protective equipment', 'clean-spill': 'Clean up a spill',
  'request-permit': 'Ask for a work permit', 'issue-permit': 'Sign a work permit', 'close-permit': 'Close a work permit', 'bypass-interlock': 'Bypass an interlock',
  'hand-over': 'Hand the shift over',
};

export function PeopleList({ sim, person }: { sim: Simulation; person: string }) {
  return <section className="plant-panel" aria-labelledby="plant-people-title">
    <h2 id="plant-people-title">People on shift</h2>
    <ul className="plant-people">{sim.def.people.map(candidate => {
      const job = jobOf(sim, candidate.id);
      return <li key={candidate.id}>
        <p><strong>{candidate.name}</strong>{candidate.id === person ? ' (you)' : ''} · {roleNames[candidate.role]}{candidate.areas?.length ? `, ${candidate.areas.map(area => sim.def.areas.find(item => item.id === area)?.name).join(', ')}` : ''}</p>
        <p className="plant-muted">{job ? `On ${job.id} at ${stationDef(sim, job.station).name}.` : roleDuties[candidate.role]}</p>
      </li>;
    })}</ul>
    <table className="plant-permissions">
      <caption>Who may do what</caption>
      <thead><tr><th scope="col">Action</th>{ROLES.map(role => <th key={role} scope="col">{roleNames[role]}</th>)}</tr></thead>
      <tbody>{(Object.keys(ACTION_WORDS) as ActionId[]).map(action => <tr key={action}>
        <th scope="row">{ACTION_WORDS[action]}</th>
        {ROLES.map(role => <td key={role}>{rolesFor(action).includes(role) ? 'Yes' : <span className="plant-muted">No</span>}</td>)}
      </tr>)}</tbody>
    </table>
  </section>;
}

/** What waits for a test at stations whose work is held without a batch record, and the latest rejects. */
export function HeldList({ sim, person, onAct }: ActProps) {
  const me = personOf(sim, person);
  const held = sim.def.stations.filter(station => sim.stations[station.id].held && !heldBatch(sim, station.id));
  const rejects = sim.log.filter(entry => entry.kind === 'reject').slice(-5).reverse();
  return <>
    {held.length === 0 ? <p className="plant-muted">Nothing is held for a test.</p>
      : <ul>{held.map(station => <li key={station.id}>
        {station.name} holds its last {station.output.unitName.toLowerCase()} until {station.quality?.hold?.reason ?? 'quality has tested it'}.
        {can(me.role, 'release-hold') && <button type="button" onClick={() => onAct('release-hold', { station: station.id })}>Test and release</button>}
      </li>)}</ul>}
    <h3>Latest rejects</h3>
    {rejects.length === 0 ? <p className="plant-muted">No rejects yet this shift.</p>
      : <ul>{rejects.map(entry => <li key={`${entry.at}-${entry.text}`}>{clockAt(sim, entry.at)} {entry.text}</li>)}</ul>}
  </>;
}

export function HeldWork(props: ActProps) {
  return <section className="plant-panel" aria-labelledby="plant-quality-title">
    <h2 id="plant-quality-title">Quality</h2>
    <HeldList {...props} />
  </section>;
}

export function Drills({ sim, onAct }: Omit<ActProps, 'person'>) {
  const choices = sim.def.stations.flatMap(station => station.equipment.flatMap(equipment => equipment.failureModes.map(mode => ({
    value: `${station.id}|${equipment.id}|${mode.id}`, label: `${station.name}: ${equipment.name}, ${inSentence(mode.name)}`,
  }))));
  const [choice, setChoice] = useState('');
  const [outside, setOutside] = useState('');
  const [safety, setSafety] = useState('');
  const a = sim.def.assurance;
  const upsets = sim.def.stations.flatMap(station => (station.readings ?? []).filter(reading => reading.upset)
    .map(reading => ({ value: `reading|${station.id}|${reading.id}`, label: `${station.name}: ${inSentence(reading.upset!.name)}, pushing ${inSentence(reading.name)} up` })));
  const spills = (a?.spills ?? []).map(spill => ({ value: `tank|${spill.station}|${spill.tank}`, label: `${stationDef(sim, spill.station).name}: a spill from ${spill.tank.toUpperCase()}` }));
  const safetyDrills = [...upsets, ...spills];
  const disturbances = sim.def.disturbances ?? [];
  return <section className="plant-panel" aria-labelledby="plant-drills-title">
    <h2 id="plant-drills-title">Drills</h2>
    <p>A drill makes a machine fail on purpose, so the crew practises the repair. It is marked as a drill in the log.</p>
    <label>Failure to drill
      <select value={choice} onChange={event => setChoice(event.target.value)}>
        <option value="">Choose</option>
        {choices.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
      </select>
    </label>
    <button type="button" disabled={!choice} onClick={() => {
      const [station, equipment, mode] = choice.split('|');
      onAct('inject-fault', { station, equipment, mode });
    }}>Start the drill</button>
    {safetyDrills.length > 0 && <>
      <h3>Safety drills</h3>
      <p>A drill pushes a reading toward its trip limit or spills a tank into its bund, so the crew practises the response.</p>
      <label>Safety drill
        <select value={safety} onChange={event => setSafety(event.target.value)}>
          <option value="">Choose</option>
          {safetyDrills.map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <button type="button" disabled={!safety} onClick={() => {
        const [kind, station, id] = safety.split('|');
        onAct('inject-fault', kind === 'tank' ? { station, tank: id } : { station, reading: id });
      }}>Start the safety drill</button>
    </>}
    {disturbances.length > 0 && <>
      <h3>From outside the machines</h3>
      <p>A disturbance stops every running station it reaches. Nothing is broken: an operator restarts each one.</p>
      <label>Disturbance to drill
        <select value={outside} onChange={event => setOutside(event.target.value)}>
          <option value="">Choose</option>
          {disturbances.map(item => <option key={item.id} value={item.id}>{item.name}: reaches {item.stations.length} stations</option>)}
        </select>
      </label>
      <button type="button" disabled={!outside} onClick={() => onAct('inject-fault', { station: disturbances.find(item => item.id === outside)!.stations[0], disturbance: outside })}>Start the disturbance</button>
    </>}
  </section>;
}
