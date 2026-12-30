/* The plant overview: the shift on one page for the person who runs it. Output against plan, how the finished units
 * left for quality, and OEE first, then where the time went by cause and by machine, what is open (alarms, work orders, spare parts at their reorder
 * level), what the plant has used of energy and water, and what the next shift takes over, with the latest of the
 * shift log. Grey at rest; colour marks only what is abnormal. */
import { useState } from 'react';
import {
  anyOf, can, causeNames, downtimeByCause, measureUnits, personOf, plantOverview, PRIORITIES, rolesFor, stationDef,
  type ActionId, type Measure, type Overview as PlantOverview, type Simulation, type Target,
} from '../sim';
import { clockAt, orderProgress, percent, span } from './words';
import './overview.css';

interface Props {
  sim: Simulation;
  /** The person at the screen, who hands the shift over when their role may. */
  person: string;
  onAct: (action: ActionId, target: Target) => void;
  onStation: (station: string) => void;
  /** Opens one of the lists beside the drawing. */
  onPanel: (panel: 'alarms' | 'work-orders' | 'maintenance' | 'log') => void;
  /** The lists this person's role has. */
  panels: ReadonlyArray<string>;
}

const count = (value: number): string => Math.round(value).toLocaleString('en');
const amount = (value: number, measure: Measure): string => `${count(value)} ${measureUnits[measure]}`.trim();
const plural = (value: number, one: string, many: string): string => `${count(value)} ${value === 1 ? one : many}`;

/** Made against planned as one bar: the fill is what was made, the mark is the plan by now. */
function PlanBar({ made, planned, label }: { made: number; planned: number; label: string }) {
  const full = Math.max(made, planned, 1) * 1.1;
  return <svg viewBox="0 0 200 14" preserveAspectRatio="none" className="plant-plan-bar" role="img" aria-label={label}>
    <rect x={0} y={3} width={200} height={8} rx={2} className="plant-plan-track" />
    <rect x={0} y={3} width={(made / full) * 200} height={8} rx={2} className="plant-plan-made" />
    <rect x={(planned / full) * 200 - 1} y={0} width={2} height={14} className="plant-plan-mark" />
  </svg>;
}

/**
 * Where the finished units ended up: right first time, put right after a check caught a defect, or gone with a defect
 * no check caught, as one bar whose parts add up to the units made, and the latest that left with a defect by name.
 * Only for a plant that sells what it finishes: one that ships pieces packed counts its quality in pieces, which this
 * split of whole units would contradict.
 */
function QualityCard({ sim, overview }: { sim: Simulation; overview: PlantOverview }) {
  const { figures, escapes } = overview;
  const { unit, units } = sim.def.product;
  const parts = [
    { name: 'Right first time', value: figures.firstPass, className: 'is-first' },
    { name: 'Put right after a check caught a defect', value: figures.good - figures.firstPass, className: 'is-reworked' },
    { name: 'Left with a defect', value: figures.escaped, className: 'is-escaped' },
  ];
  const drawn = parts.filter(part => part.value > 0);
  // A few units in hundreds would be under a unit wide, so each part is drawn at least 4 of the bar's 200 units wide
  // and the whole scaled back to fit with 2 between parts; the counts under the bar are exact.
  const widths = drawn.map(part => Math.max(4, (part.value / figures.finished) * 200));
  const scale = (200 - 2 * (drawn.length - 1)) / widths.reduce((sum, width) => sum + width, 0);
  const starts = widths.map((_, index) => widths.slice(0, index).reduce((sum, width) => sum + width * scale + 2, 0));
  const label = `${plural(figures.finished, unit, units)} made: ${parts.map(part => `${count(part.value)} ${part.name.toLowerCase()}`).join(', ')}`;
  return <section className="plant-card" aria-label="Quality">
    <h3>Quality</h3>
    <p className={figures.escaped ? 'plant-card-hero is-open' : 'plant-card-hero'}><strong>{count(figures.escaped)}</strong> {figures.escaped === 1 ? unit : units} left with a defect <span className="plant-muted">no check caught</span></p>
    {drawn.length > 0 && <svg viewBox="0 0 200 10" preserveAspectRatio="none" className="plant-quality-bar" role="img" aria-label={label}>
      {drawn.map((part, index) => <rect key={part.className} x={starts[index]} y={0} width={widths[index] * scale} height={10} rx={2} className={part.className} />)}
    </svg>}
    <dl className="plant-card-facts plant-quality-split">
      {parts.map(part => <div key={part.className}><dt><span className={`plant-quality-swatch ${part.className}`} aria-hidden="true" />{part.name}</dt><dd>{plural(part.value, unit, units)}</dd></div>)}
    </dl>
    {escapes.length > 0 && <ul className="plant-card-list" aria-label="Left with a defect">{escapes.slice(0, 5).map(escape => <li key={escape.unit}>
      <strong>{escape.unit}</strong> at {clockAt(sim, escape.at)}<br /><span className="plant-muted">{escape.defects.join(', ')}</span>
    </li>)}</ul>}
    {escapes.length > 5 && <p className="plant-muted">The latest 5 of {escapes.length}.</p>}
  </section>;
}

export function Overview({ sim, person, onAct, onStation, onPanel, panels }: Props) {
  const [note, setNote] = useState('');
  const overview = plantOverview(sim);
  const me = personOf(sim, person);
  const handedOver = sim.log.filter(entry => entry.kind === 'handover').at(-1);
  const handerOver = anyOf(rolesFor('hand-over'));
  const { figures, pieces, batches, alarms, orders, spares, meters, handover } = overview;
  const product = sim.def.product;
  const causes = downtimeByCause(sim).filter(item => item.cause !== 'starved' && item.cause !== 'blocked');
  const waits = downtimeByCause(sim).filter(item => item.cause === 'starved' || item.cause === 'blocked');
  const longestCause = Math.max(1, ...causes.map(item => item.seconds));
  const machines = overview.machines.slice(0, 8);
  const low = spares.filter(spare => spare.low);
  const store = [...spares].sort((a, b) => Number(b.low) - Number(a.low) || a.stock - a.reorderAt - (b.stock - b.reorderAt));
  const latest = sim.log.filter(entry => entry.kind !== 'status' && entry.kind !== 'finished').slice(-8).reverse();
  const made = pieces ? pieces.made : figures.finished;
  const planned = pieces ? pieces.planned : figures.target;
  const units = pieces ? pieces.units : product.units;
  const word = (value: number): string => (value === 1 ? (pieces ? pieces.unit : product.unit) : units);
  const counted = (value: number): string => `${count(value)} ${word(value)}`;
  const behind = planned - made;
  const needs = [
    overview.alarmCount > 0 ? `${plural(overview.alarmCount, 'alarm', 'alarms')} on the list, ${alarms.unacknowledged} not acknowledged` : null,
    figures.escaped > 0 ? `${plural(figures.escaped, product.unit, product.units)} left the plant with a defect no check caught` : null,
    orders.open > 0 ? `${plural(orders.open, 'work order', 'work orders')} open${orders.waitingForPart ? `, ${orders.waitingForPart} waiting for a part` : ''}` : null,
    low.length > 0 ? `${plural(low.length, 'spare part', 'spare parts')} at or under the reorder level` : null,
    handover.length > 0 ? `${plural(handover.length, 'thing', 'things')} left open for the next shift (a lock, bypass, hold, permit, pressed emergency stop or spill)` : null,
  ].filter((item): item is string => item !== null);

  return <section className="plant-overview" aria-labelledby="plant-overview-title">
    <header className="plant-overview-head">
      <h2 id="plant-overview-title">Plant overview</h2>
      <p className="plant-muted">The shift on one page at {clockAt(sim)}, {span(sim.now)} in: what the plant made against its plan, where the time went, and what is still open. Read it from the top at handover.</p>
      <p className="plant-overview-needs" role="status">{needs.length ? `Needs attention: ${needs.join('; ')}.` : 'Nothing is waiting: no alarm, work order or low spare part, and nothing is left open for the next shift.'}</p>
    </header>

    <div className="plant-overview-grid">
      <div className="plant-overview-stack">
        <section className="plant-card" aria-label="Output against plan">
          <h3>Output against plan</h3>
          <p className="plant-card-hero"><strong>{count(made)}</strong> {word(made)} made <span className="plant-muted">of {count(planned)} planned by now</span></p>
          <PlanBar made={made} planned={planned} label={`${counted(made)} made of ${count(planned)} planned by now`} />
          <p className={behind > 0 ? 'plant-card-note is-behind' : 'plant-card-note'}>
            {sim.now === 0 ? 'The shift has not started.' : behind > 0 ? `${counted(behind)} behind the plan.` : behind < 0 ? `${counted(-behind)} ahead of the plan.` : 'On the plan.'}
          </p>
          <dl className="plant-card-facts">
            {pieces && <div><dt>{product.units[0].toUpperCase()}{product.units.slice(1)} shipped</dt><dd>{count(figures.finished)} of {count(figures.target)} planned, holding {count(pieces.shipped)} {pieces.units}</dd></div>}
            {sim.def.balance && <div><dt>Product shipped</dt><dd>{amount(overview.shipped, sim.def.balance)}</dd></div>}
            {batches && <div><dt>Batches</dt><dd>{batches.started} made: {batches.released} released, {batches.held} held for quality, {batches.rejected} rejected{batches.reworked > 0 ? `; ${plural(batches.reworked, 'was', 'were')} reworked` : ''}</dd></div>}
          </dl>
        </section>
        {!pieces && <QualityCard sim={sim} overview={overview} />}
      </div>

      <section className="plant-card" aria-label="OEE">
        <h3>Overall equipment effectiveness</h3>
        <p className="plant-card-hero"><strong>{percent(figures.oee)}</strong> OEE <span className="plant-muted">availability × performance × quality</span></p>
        <dl className="plant-card-facts">
          <div><dt>Availability</dt><dd>{percent(figures.availability)}, {span(figures.downSeconds)} with the line down</dd></div>
          <div><dt>Performance</dt><dd>{percent(figures.performance)} against a {count(sim.def.idealCycleSeconds)} s ideal cycle for one {product.unit}</dd></div>
          <div><dt>Quality</dt><dd>{percent(figures.quality)}, {pieces && figures.pieces > 0 ? `${count(figures.firstPassPieces)} of ${plural(figures.pieces, pieces.unit, pieces.units)}` : `${count(figures.firstPass)} of ${plural(figures.finished, product.unit, product.units)}`} right first time</dd></div>
          <div><dt>Mean repair</dt><dd>{figures.meanRepairMinutes === null ? 'No repair closed yet' : `${Math.round(figures.meanRepairMinutes)} min from stop to restart over ${plural(figures.repairs, 'repair', 'repairs')}`}</dd></div>
        </dl>
      </section>

      <section className="plant-card" aria-label="Downtime by cause">
        <h3>Downtime by cause</h3>
        <p className="plant-muted">Every station's stopped time under its reason. Stations stop at the same time, so this is station time, not shift time.</p>
        {causes.length === 0 ? <p className="plant-muted">No station has stopped for a reason of its own yet.</p>
          : <ul className="plant-bars">{causes.map(item => <li key={item.cause}>
            <span>{causeNames[item.cause]}</span>
            <svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><rect x={0} y={1} width={Math.max(2, (item.seconds / longestCause) * 100)} height={8} rx={2} /></svg>
            <span className="plant-bars-value">{span(item.seconds)}</span>
          </li>)}</ul>}
        {waits.length > 0 && <p className="plant-muted">Waiting with nothing wrong at the station: {waits.map(item => `${causeNames[item.cause].toLowerCase()} ${span(item.seconds)}`).join(', ')}.</p>}
      </section>

      <section className="plant-card" aria-label="Downtime by machine">
        <h3>Downtime by machine</h3>
        <p className="plant-muted">The stations stopped longest for reasons of their own. Open one for its state and controls.</p>
        {machines.length === 0 ? <p className="plant-muted">No station has stopped yet.</p>
          : <table className="plant-table">
            <thead><tr><th scope="col">Station</th><th scope="col">Stopped</th><th scope="col">Mostly for</th></tr></thead>
            <tbody>{machines.map(machine => <tr key={machine.station}>
              <th scope="row"><button type="button" className="plant-link" onClick={() => onStation(machine.station)}>{machine.name}</button></th>
              <td>{span(machine.seconds)}</td>
              <td className="plant-table-words">{machine.causes.slice(0, 2).map(item => `${causeNames[item.cause].toLowerCase()} ${span(item.seconds)}`).join(', ')}</td>
            </tr>)}</tbody>
          </table>}
        {overview.machines.length > machines.length && <p className="plant-muted">The longest {machines.length} of {overview.machines.length} stations that stopped.</p>}
      </section>

      <section className="plant-card" aria-label="Open alarms">
        <h3>Open alarms</h3>
        <p className={overview.alarmCount ? 'plant-card-hero is-open' : 'plant-card-hero'}><strong>{overview.alarmCount}</strong> on the list <span className="plant-muted">{alarms.unacknowledged} not acknowledged</span></p>
        <dl className="plant-card-facts">
          <div><dt>By priority</dt><dd>{PRIORITIES.map(priority => `${alarms.open[priority]} ${priority}`).join(', ')}</dd></div>
          <div><dt>Shelved</dt><dd>{alarms.shelved}</dd></div>
          <div><dt>Held back in a flood</dt><dd>{alarms.heldBack}{alarms.flooding ? ', a flood is on now' : ''}; {plural(alarms.floods, 'flood', 'floods')} this shift</dd></div>
          <div><dt>Raised this shift</dt><dd>{alarms.raised}</dd></div>
        </dl>
        {panels.includes('alarms') && <button type="button" onClick={() => onPanel('alarms')}>Open the alarm list</button>}
      </section>

      <section className="plant-card" aria-label="Open work orders">
        <h3>Open work orders</h3>
        <p className={orders.open ? 'plant-card-hero is-open' : 'plant-card-hero'}><strong>{orders.open}</strong> open <span className="plant-muted">{orders.unassigned} with no technician yet, {orders.waitingForPart} waiting for a part, {orders.planned} planned</span></p>
        {orders.list.length > 0 && <ul className="plant-card-list">{orders.list.slice(0, 5).map(order => <li key={order.id}>
          <strong>{order.id}</strong> · {stationDef(sim, order.station).name}<br /><span className="plant-muted">{orderProgress(sim, order)}</span>
        </li>)}</ul>}
        {orders.list.length > 5 && <p className="plant-muted">The first 5 of {orders.list.length}.</p>}
        {panels.includes('work-orders') && <button type="button" onClick={() => onPanel('work-orders')}>Open the work orders</button>}
      </section>

      {spares.length > 0 && <section className="plant-card" aria-label="Spare parts">
        <h3>Spare parts</h3>
        <p className="plant-muted">{low.length ? `${plural(low.length, 'part is', 'parts are')} at or under the reorder level; a repair whose part is missing waits for the delivery.` : 'Every part is above its reorder level.'}</p>
        <table className="plant-table">
          <thead><tr><th scope="col">Part</th><th scope="col">In the store</th><th scope="col">Reorder at</th><th scope="col">On order</th></tr></thead>
          <tbody>{store.slice(0, 6).map(spare => <tr key={spare.id} className={spare.low ? 'is-due' : undefined}>
            <th scope="row">{spare.name}</th>
            <td>{spare.stock}</td>
            <td>{spare.reorderAt}</td>
            <td>{spare.onOrder ? `${spare.onOrder}, here ${spare.arrivesAt !== null && spare.arrivesAt < sim.def.shiftSeconds ? `at ${clockAt(sim, spare.arrivesAt)}` : 'after this shift'}` : 'None'}</td>
          </tr>)}</tbody>
        </table>
        {store.length > 6 && <p className="plant-muted">The 6 nearest their reorder level, of {store.length} kinds in the store.</p>}
        {panels.includes('maintenance') && <button type="button" onClick={() => onPanel('maintenance')}>Open the store and planned maintenance</button>}
      </section>}

      {meters.length > 0 && <section className="plant-card" aria-label="Energy and water">
        <h3>Energy and water</h3>
        <p className="plant-muted">Metered since the shift began{sim.def.balance === 'kilogram' ? ', and for each tonne of product shipped' : ''}.</p>
        <table className="plant-table">
          <thead><tr><th scope="col">Meter</th><th scope="col">Used this shift</th>{sim.def.balance === 'kilogram' && <th scope="col">Per tonne shipped</th>}</tr></thead>
          <tbody>{meters.map(meter => <tr key={meter.id}>
            <th scope="row">{meter.name}</th>
            <td>{amount(meter.quantity, meter.measure)}</td>
            {sim.def.balance === 'kilogram' && <td>{meter.perTonne === null ? 'Nothing shipped yet' : amount(meter.perTonne, meter.measure)}</td>}
          </tr>)}</tbody>
        </table>
      </section>}

      <section className="plant-card plant-card-wide" aria-label="Handover">
        <h3>Handover</h3>
        <p className="plant-muted">What the next shift takes over, then the latest of the shift log, newest first.</p>
        {handover.length === 0 ? <p>Nothing is left open: no lock, bypass, hold, permit, pressed emergency stop or spill.</p>
          : <ul className="plant-card-list" aria-label="Left open">{handover.map((item, index) => <li key={`${item.kind}-${item.station}-${index}`}>{item.text}</li>)}</ul>}
        {latest.length === 0 ? <p className="plant-muted">The shift log has no entry yet.</p>
          : <ol className="plant-log" aria-label="Latest log entries">{latest.map((entry, index) => <li key={`${entry.at}-${index}`} className={entry.kind === 'refused' ? 'is-refused' : undefined}>
            <time>{clockAt(sim, entry.at)}</time><span>{entry.kind === 'refused' ? 'Refused. ' : ''}{entry.text}</span>
          </li>)}</ol>}
        {handedOver && <p className="plant-card-note">Handed over at {clockAt(sim, handedOver.at)} by {personOf(sim, handedOver.person!).name}.</p>}
        {can(me.role, 'hand-over')
          ? <form className="plant-handover" onSubmit={event => { event.preventDefault(); onAct('hand-over', { station: '', reason: note }); setNote(''); }}>
            <label>Note for the next shift<input type="text" value={note} onChange={event => setNote(event.target.value)} placeholder="Optional" /></label>
            <button type="submit">Hand the shift over</button>
          </form>
          : <p className="plant-muted">{handerOver[0].toUpperCase()}{handerOver.slice(1)} hands the shift over: output, OEE, what is open and what is left open go into the shift log with a note.</p>}
        {panels.includes('log') && <button type="button" onClick={() => onPanel('log')}>Open the whole shift log</button>}
      </section>
    </div>
  </section>;
}
