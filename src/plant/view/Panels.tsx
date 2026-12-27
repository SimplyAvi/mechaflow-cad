/* The lists beside the floor: alarms with their priority and what comes next, work orders with each step from report
 * to restart, the people on shift and what each role may do, held work, and drills. Each shows only to the roles
 * that see it (roles.ts). */
import { useState } from 'react';
import {
  can, jobOf, personOf, ROLES, roleDuties, roleNames, rolesFor, stationDef, type ActionId, type Alarm, type Simulation, type Target,
} from '../sim';
import { PRIORITIES, PRIORITY_LOOK } from './look';
import { PriorityMark } from './PriorityMark';
import { clockAt, orderProgress, stagesOf } from './words';

interface ActProps {
  sim: Simulation;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
}

/** The span the alarm rate is read over: EEMUA 191 and ISA-18.2 set their targets per operator per 10 minutes. */
const RATE_SECONDS = 10 * 60;

export function AlarmList({ sim, person, onAct }: ActProps) {
  const me = personOf(sim, person);
  const alarms = sim.alarms
    .filter(alarm => alarm.active || !alarm.acknowledged)
    .sort((a, b) => Number(Boolean(a.acknowledged)) - Number(Boolean(b.acknowledged))
      || PRIORITY_LOOK[a.priority].number - PRIORITY_LOOK[b.priority].number || b.at - a.at);
  const cleared = sim.alarms.filter(alarm => !alarm.active && alarm.acknowledged).length;
  const recent = sim.alarms.filter(alarm => alarm.at > sim.now - RATE_SECONDS).length;
  const count = (priority: Alarm['priority']) => alarms.filter(alarm => alarm.priority === priority).length;
  return <section className="plant-panel" aria-labelledby="plant-alarms-title">
    <div className="plant-panel-head">
      <h2 id="plant-alarms-title">Alarms <span className="plant-muted">by priority</span></h2>
      <p className="plant-alarm-counts">
        <span>{recent} in the last 10 min</span>
        {PRIORITIES.map(priority => <span key={priority} className="plant-alarm-count" aria-label={`${PRIORITY_LOOK[priority].label}: ${count(priority)} open`}>
          <PriorityMark priority={priority} /><span aria-hidden="true">{count(priority)}</span>
        </span>)}
      </p>
    </div>
    {alarms.length === 0 ? <p className="plant-muted">No open alarms.{cleared ? ` ${cleared} cleared this shift.` : ''}</p>
      : <ul className="plant-alarms">{alarms.map(alarm => <li key={alarm.id} className={`priority-${alarm.priority}${alarm.acknowledged ? ' is-acknowledged' : ''}`}>
        <span className="plant-priority"><PriorityMark priority={alarm.priority} /> {PRIORITY_LOOK[alarm.priority].label}</span>
        <div>
          <p><strong>{alarm.id}</strong> · {clockAt(sim, alarm.at)} · {stationDef(sim, alarm.station).name}</p>
          <p>{alarm.text}</p>
          <p className="plant-muted">{alarm.acknowledged ? `Acknowledged by ${personOf(sim, alarm.acknowledged.person).name}. ` : 'Not acknowledged. '}{alarm.active ? `Response: ${alarm.next}` : 'Cleared.'}</p>
        </div>
        {!alarm.acknowledged && can(me.role, 'acknowledge') && <button type="button" onClick={() => onAct('acknowledge', { station: alarm.station, alarm: alarm.id })}>Acknowledge</button>}
      </li>)}</ul>}
  </section>;
}

const KIND_WORDS = { corrective: 'Repair', predictive: 'Planned from a warning', jam: 'Jam' } as const;

export function WorkOrderList({ sim }: { sim: Simulation }) {
  const orders = [...sim.workOrders].sort((a, b) => Number(a.state === 'closed') - Number(b.state === 'closed') || b.createdAt - a.createdAt);
  return <section className="plant-panel" aria-labelledby="plant-orders-title">
    <h2 id="plant-orders-title">Work orders</h2>
    {orders.length === 0 ? <p className="plant-muted">No work orders yet this shift.</p>
      : <ul className="plant-orders">{orders.map(order => {
        const station = stationDef(sim, order.station);
        const equipment = station.equipment.find(item => item.id === order.equipment)!;
        const mode = equipment.failureModes.find(item => item.id === order.mode)!;
        return <li key={order.id} className={order.state === 'closed' ? 'is-closed' : undefined} aria-label={`${order.id}, ${station.name}`}>
          <p><strong>{order.id}</strong> · {KIND_WORDS[order.kind]} · {station.name}</p>
          <p>{equipment.name}: {mode.name.toLowerCase()}</p>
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
  acknowledge: 'Acknowledge alarms', dispatch: 'Send a technician', lock: 'Lock out', repair: 'Repair', unlock: 'Take their own lock off',
  verify: 'Test a repair', 'approve-restart': 'Approve a restart after a repair', 'clear-jam': 'Clear a jam', reset: 'Reset a safety stop',
  restart: 'Restart a station', 'release-hold': 'Release held work', 'inject-fault': 'Start a drill',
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

export function HeldWork({ sim, person, onAct }: ActProps) {
  const me = personOf(sim, person);
  const held = sim.def.stations.filter(station => sim.stations[station.id].held);
  const rejects = sim.log.filter(entry => entry.kind === 'reject').slice(-5).reverse();
  return <section className="plant-panel" aria-labelledby="plant-quality-title">
    <h2 id="plant-quality-title">Quality</h2>
    {held.length === 0 ? <p className="plant-muted">Nothing is held for a test.</p>
      : <ul>{held.map(station => <li key={station.id}>
        {station.name} holds its last {station.output.unitName.toLowerCase()} until {station.quality?.hold?.reason}.
        {can(me.role, 'release-hold') && <button type="button" onClick={() => onAct('release-hold', { station: station.id })}>Test and release</button>}
      </li>)}</ul>}
    <h3>Latest rejects</h3>
    {rejects.length === 0 ? <p className="plant-muted">No rejects yet this shift.</p>
      : <ul>{rejects.map(entry => <li key={`${entry.at}-${entry.text}`}>{clockAt(sim, entry.at)} {entry.text}</li>)}</ul>}
  </section>;
}

export function Drills({ sim, onAct }: Omit<ActProps, 'person'>) {
  const choices = sim.def.stations.flatMap(station => station.equipment.flatMap(equipment => equipment.failureModes.map(mode => ({
    value: `${station.id}|${equipment.id}|${mode.id}`, label: `${station.name}: ${equipment.name}, ${mode.name.toLowerCase()}`,
  }))));
  const [choice, setChoice] = useState('');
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
  </section>;
}
