/* What keeps the plant running, for the roles that look after it: the condition readings nearest their levels, the
 * planned tasks and how far each counter has run, the spare parts store, and the shift log with who did what and
 * when. Each list says where its figures come from. */
import { useState } from 'react';
import {
  arrivalOf, personOf, taskCounters, type LogEntry, type SignalDef, type Simulation, type StationDef, type EquipmentDef,
} from '../sim';
import { levelsOf, SignalMeter, ZONE_WORDS, zoneOf } from './SignalMeter';
import { clockAt } from './words';
import './upkeep.css';

interface Reading {
  station: StationDef;
  equipment: EquipmentDef;
  signal: SignalDef;
  value: number;
  /** How far it has gone from healthy to its limit, 0 to 1. */
  gone: number;
}

/** Every condition reading in the plant, the one nearest its limit first. */
export function readingsOf(sim: Simulation): Reading[] {
  return sim.def.stations.flatMap(station => station.equipment.flatMap(equipment => (equipment.signals ?? []).map(signal => {
    const value = sim.stations[station.id].signals[`${equipment.id}/${signal.id}`];
    return { station, equipment, signal, value, gone: Math.max(0, Math.min(1, (value - signal.start) / (signal.limit - signal.start || 1))) };
  }))).sort((a, b) => b.gone - a.gone);
}

const number = (value: number): string => (Math.round(value * 10) / 10).toLocaleString('en');

export function MaintenancePanel({ sim, onStation }: { sim: Simulation; onStation: (station: string) => void }) {
  const readings = readingsOf(sim);
  const watched = readings.filter(reading => zoneOf(reading.signal, reading.value) !== 'normal');
  const [all, setAll] = useState(false);
  const shown = all ? readings : watched.length ? watched : readings.slice(0, 3);
  const counters = taskCounters(sim).sort((a, b) => b.used - a.used);
  const spares = sim.def.spares ?? [];
  return <section className="plant-panel" aria-labelledby="plant-maintenance-title">
    <h2 id="plant-maintenance-title">Maintenance</h2>

    <section className="plant-subsection" aria-label="Condition readings">
      <h3>Condition readings</h3>
      <p className="plant-muted">
        {readings.length} readings are trended. {watched.length ? `${watched.length} ${watched.length === 1 ? 'is' : 'are'} past a level` : 'None is past a level; the three nearest their limits are shown'}.
        A reading past its warning asks for a work order that can be planned; past its alarm level the work is due now; at its limit the machine fails.
      </p>
      <ul className="plant-readings">{shown.map(({ station, equipment, signal, value }) => <li key={`${station.id}/${equipment.id}/${signal.id}`}
        aria-label={`${equipment.name}, ${signal.name}: ${ZONE_WORDS[zoneOf(signal, value)].toLowerCase()}; ${levelsOf(signal)}`}>
        <button type="button" className="plant-link" onClick={() => onStation(station.id)}>{equipment.name}, {station.name}</button>
        <SignalMeter signal={signal} value={value} trend={sim.trends[`${station.id}/${equipment.id}/${signal.id}`] ?? []} />
      </li>)}</ul>
      {readings.length > shown.length || all ? <button type="button" aria-pressed={all} onClick={() => setAll(!all)}>{all ? 'Show only readings past a level' : `Show all ${readings.length} readings`}</button> : null}
    </section>

    {counters.length > 0 && <section className="plant-subsection" aria-label="Planned maintenance">
      <h3>Planned maintenance</h3>
      <p className="plant-muted">Each task falls due when its machine has run its hours or cycles since the task was last done. A due task raises a work order and an amber light, and no alarm.</p>
      <table className="plant-table">
        <thead><tr><th scope="col">Task</th><th scope="col">Run since done</th><th scope="col">Due at</th><th scope="col">Used</th></tr></thead>
        <tbody>{counters.map(({ station, equipment, task, hours, cycles, used, order }) => <tr key={`${station.id}/${equipment.id}/${task.id}`} className={used >= 1 ? 'is-due' : undefined}>
          <th scope="row">{task.name}<span className="plant-muted"> · {equipment.name}</span></th>
          <td>{task.every.cycles ? `${number(cycles)} cycles` : `${number(hours)} h`}</td>
          <td>{task.every.cycles ? `${task.every.cycles.toLocaleString('en')} cycles` : `${task.every.hours!.toLocaleString('en')} h`}</td>
          <td>{order ? <strong>Due: {order.id}</strong> : `${Math.floor(Math.min(1, used) * 100)}%`}</td>
        </tr>)}</tbody>
      </table>
    </section>}

    {spares.length > 0 && <section className="plant-subsection" aria-label="Spare parts">
      <h3>Spare parts store</h3>
      <p className="plant-muted">A repair takes its part from the store. At or under the reorder level more are ordered, and a repair whose part is missing waits for the delivery.</p>
      <table className="plant-table">
        <thead><tr><th scope="col">Part</th><th scope="col">In the store</th><th scope="col">Reorder at</th><th scope="col">On order</th></tr></thead>
        <tbody>{spares.map(spare => {
          const arrives = arrivalOf(sim, spare.id);
          const ordered = sim.onOrder.filter(order => order.part === spare.id).reduce((sum, order) => sum + order.quantity, 0);
          return <tr key={spare.id} className={(sim.stock[spare.id] ?? 0) === 0 ? 'is-due' : undefined}>
            <th scope="row">{spare.name}</th>
            <td>{sim.stock[spare.id] ?? 0}</td>
            <td>{spare.reorderAt}</td>
            <td>{ordered ? `${ordered}, here ${arrives !== null && arrives < sim.def.shiftSeconds ? `at ${clockAt(sim, arrives)}` : 'after this shift'}` : 'None'}</td>
          </tr>;
        })}</tbody>
      </table>
      {spares[0].basis && <p className="plant-basis">{spares[0].basis.estimate ? 'Estimate: ' : 'Basis: '}{spares[0].basis.text.replace(/^Estimate: /, '')}</p>}
    </section>}
  </section>;
}

const LOG_GROUPS: ReadonlyArray<{ id: string; label: string; kinds: ReadonlyArray<LogEntry['kind']> }> = [
  { id: 'people', label: 'What people did', kinds: ['action', 'refused', 'drill'] },
  { id: 'alarms', label: 'Alarms and stops', kinds: ['fault', 'warning', 'alarm', 'flood', 'status'] },
  { id: 'upkeep', label: 'Repairs and stock', kinds: ['repair', 'routine', 'stock'] },
  { id: 'quality', label: 'Quality', kinds: ['reject', 'rework', 'escaped'] },
];

/** The shift log: every entry with its time on the shift clock and, where a person did it, who. */
export function ShiftLog({ sim }: { sim: Simulation }) {
  const [group, setGroup] = useState('people');
  const kinds = LOG_GROUPS.find(candidate => candidate.id === group)!.kinds;
  const entries = sim.log.filter(entry => kinds.includes(entry.kind));
  const latest = entries.slice(-60).reverse();
  /** The person an entry's words begin with, so the name can be set apart from what they did. */
  const who = (entry: LogEntry): string | null => {
    const name = entry.person ? personOf(sim, entry.person).name : null;
    return name && entry.text.startsWith(name) ? name : null;
  };
  return <section className="plant-panel" aria-labelledby="plant-log-title">
    <h2 id="plant-log-title">Shift log</h2>
    <p className="plant-muted">Everything is recorded with its time on the shift clock and who did it. The newest is first.</p>
    <div className="plant-speed" role="radiogroup" aria-label="Entries to show">
      {LOG_GROUPS.map(item => <button key={item.id} type="button" role="radio" aria-checked={group === item.id} onClick={() => setGroup(item.id)}>{item.label}</button>)}
    </div>
    {latest.length === 0 ? <p className="plant-muted">Nothing of this kind yet this shift.</p>
      : <ol className="plant-log" aria-label="Log entries">{latest.map((entry, index) => <li key={`${entry.at}-${index}`} className={entry.kind === 'refused' ? 'is-refused' : undefined}>
        <time>{clockAt(sim, entry.at)}</time>
        <span>{entry.kind === 'refused' ? 'Refused. ' : ''}{who(entry) ? <><strong>{who(entry)}</strong>{entry.text.slice(who(entry)!.length)}</> : entry.text}</span>
      </li>)}</ol>}
    {entries.length > latest.length && <p className="plant-muted">The latest {latest.length} of {entries.length} entries.</p>}
  </section>;
}
