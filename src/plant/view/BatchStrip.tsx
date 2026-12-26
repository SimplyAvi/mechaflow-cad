/* The batches the plant is making, one card for each vessel the drawing follows: the batch, the phase it has reached
 * of how many, how far along it is, and what it waits for when it waits. Between batches a card says why the vessel
 * stands and which batch it made last. */
import { Hourglass } from 'lucide-react';
import { batchNow, statusNames, waitsFor, type BatchNow, type Simulation } from '../sim';
import { clockAt, percent } from './words';

const sentence = (words: string): string => words[0].toUpperCase() + words.slice(1);
const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]);

/** Why a vessel with no batch under way stands, in a few words. */
function standing(sim: Simulation, now: BatchNow): string {
  const status = sim.stations[now.station.id].status;
  if (status === 'blocked') return 'Waits for what it made to leave';
  if (status !== 'starved') return sentence(statusNames[status]);
  const lacked = waitsFor(sim, now.station.id).map(buffer => buffer.name);
  return lacked.length ? `Waits for ${listed(lacked)}` : 'Between batches';
}

export function BatchStrip({ sim }: { sim: Simulation }) {
  const followed = (sim.def.flowsheet?.batches ?? []).map(id => batchNow(sim, id)!);
  if (!followed.length) return null;
  return <ol className="plant-batches" aria-label="Batches">
    {followed.map(now => {
      const status = sim.stations[now.station.id].status;
      const waiting = now.lacks.length > 0;
      return <li key={now.station.id} className={waiting ? 'plant-batch is-waiting' : 'plant-batch'} data-station={now.station.id}>
        <span className="plant-batch-station">{now.station.name}</span>
        {now.batch && now.phase ? <>
          <strong>{now.phase.name}</strong>
          <span className="plant-muted">Batch {now.batch.number}, phase {now.index} of {now.of}{status === 'working' || waiting ? '' : `, ${statusNames[status]}`}</span>
          {waiting
            ? <span className="plant-batch-waits"><Hourglass size={13} aria-hidden="true" /> Waits for {listed(now.lacks.map(buffer => buffer.name))}</span>
            : <span className="plant-batch-bar" role="progressbar" aria-label={`${now.station.name} batch progress`} aria-valuemin={0} aria-valuemax={100}
              aria-valuenow={Math.round(now.done * 100)}><span style={{ width: percent(now.done) }} /></span>}
        </> : <>
          <strong>{standing(sim, now)}</strong>
          <span className="plant-muted">{now.last ? `Last made: batch ${now.last.number}, at ${clockAt(sim, now.last.endedAt ?? sim.now)}` : 'No batch made yet this shift'}</span>
        </>}
      </li>;
    })}
  </ol>;
}
