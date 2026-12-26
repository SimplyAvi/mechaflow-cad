/* One machine's data sheet, opened from the process flow drawing: a drawing of the machine with its stack light and
 * what it holds now, where it is in the simulation, and the nine parts an engineer reads before buying, running or
 * repairing it. Every figure says what it rests on: a linked source, or the word estimate. */
import {
  batchNow, contents, level, measureUnits, roleNames, stackLight, type Basis, type Fact, type SheetFailureMode, type SheetTask, type Simulation,
} from '../sim';
import { sheetOf, shows, symbolName } from './ProcessFlow';
import { LAMP_MEANS, LAMP_WORDS, MachineShape, StackLamp } from './shapes';
import { heldOf, percent } from './words';
import './flow.css';

interface Props {
  sim: Simulation;
  /** The symbol on the drawing the sheet was opened from. */
  symbol: string;
  onStation: (station: string) => void;
  onClose: () => void;
}

function BasisNote({ basis }: { basis: Basis }) {
  const lead = basis.estimate ? (/^estimate/i.test(basis.text) ? '' : 'Estimate: ') : 'Source: ';
  return <span className="plant-basis">{lead}{basis.url ? <a href={basis.url} target="_blank" rel="noreferrer">{basis.text}</a> : basis.text}</span>;
}

function Facts({ title, facts }: { title: string; facts: Fact[] }) {
  return <section className="plant-subsection plant-sheet-part" aria-label={title}>
    <h3>{title}</h3>
    {facts.length
      ? <ul>{facts.map(fact => <li key={fact.text}>{fact.text}{fact.basis && <> <BasisNote basis={fact.basis} /></>}</li>)}</ul>
      : <p className="plant-muted">None.</p>}
  </section>;
}

function FailureMode({ mode }: { mode: SheetFailureMode }) {
  const reading = mode.reading;
  const levels = reading && ([['Warning', reading.warning], ['Alarm', reading.alarm], ['Trip', reading.trip]] as const)
    .flatMap(([level, at]) => (at ? [`${level}: ${at.says}.`] : []));
  return <li>
    <strong>{mode.name}</strong>{mode.code || mode.severity ? ` (${[mode.code, mode.severity].filter(Boolean).join(', ')})` : ''}
    {reading && <p>{reading.name}{reading.unit ? ` (${reading.unit})` : ''}. {levels!.join(' ')}</p>}
    {reading && <p>{reading.action}</p>}
    {mode.basis && <BasisNote basis={mode.basis} />}
  </li>;
}

const every = (task: SheetTask): string => {
  const { hours, cycles, days, when } = task.every;
  const parts = [
    hours ? `${hours.toLocaleString('en')} running hours` : null, cycles ? `${cycles.toLocaleString('en')} cycles` : null, days ? `${days} days` : null,
  ].filter(Boolean);
  return when ?? `Every ${parts.join(' or ')}`;
};

const DRAWING = { w: 250, h: 132, box: { w: 130, h: 96 } };

export function MachineSheet({ sim, symbol: id, onStation, onClose }: Props) {
  const def = sim.def;
  const symbol = def.flowsheet!.symbols.find(candidate => candidate.id === id)!;
  const sheet = sheetOf(def, symbol);
  const light = stackLight(sim, symbol);
  const held = contents(sim, symbol);
  const full = shows(symbol, held);
  // A sheet can cover a family of machines, each at a station of its own: the stations of the machine it was opened
  // from come first, and only their batches are this machine's.
  const own = new Set(symbol.stations ?? []);
  const stations = [...new Set(sheet.at.flatMap(place => ('station' in place ? [place.station] : [])))].map(station => def.stations.find(candidate => candidate.id === station)!)
    .sort((a, b) => Number(own.has(b.id)) - Number(own.has(a.id)));
  const buffers = sheet.at.flatMap(place => ('buffer' in place ? [def.buffers.find(candidate => candidate.id === place.buffer)!] : []));
  const batches = stations.filter(station => own.has(station.id)).flatMap(station => { const now = batchNow(sim, station.id); return now?.batch && now.phase ? [now] : []; });
  // The machine drawn as large as its box allows, keeping its proportions; the vessel's drive stands above its box.
  const scale = Math.min(DRAWING.box.w / symbol.w, DRAWING.box.h / symbol.h);
  const name = symbolName(def, symbol);
  const part = symbol.tag !== undefined || symbol.shape === 'conveyor';

  return <section className="plant-panel plant-sheet" aria-labelledby={`sheet-${id}-title`}>
    <header className="plant-panel-head">
      <h2 id={`sheet-${id}-title`}>{sheet.tag} {sheet.name}</h2>
      <button type="button" onClick={onClose} aria-label={`Close the data sheet of ${sheet.tag}`}>Close</button>
    </header>
    {part && <p className="plant-muted">Opened from {name}.</p>}
    <p>{sheet.purpose}</p>

    <svg className="plant-sheet-drawing" viewBox={`0 0 ${DRAWING.w} ${DRAWING.h}`} role="img" aria-label={`Drawing of ${name}`}>
      <g transform={`translate(${(DRAWING.box.w - symbol.w * scale) / 2 + 8},${(DRAWING.box.h - symbol.h * scale) / 2 + 26}) scale(${scale})`}>
        <MachineShape shape={symbol.shape} w={symbol.w} h={symbol.h} fill={full ? held.fill : 0} arriving={full ? held.arrivingFill : 0} />
      </g>
      <StackLamp x={158} y={22} lamp={light.lamp} unit={22} />
      {(['red', 'blue', 'amber', 'green'] as const).map((lamp, index) => <text key={lamp} x={198} y={37 + index * 22}
        className={lamp === light.lamp ? 'plant-sheet-lamp is-lit' : 'plant-sheet-lamp'}>{LAMP_WORDS[lamp]}</text>)}
    </svg>

    <dl className="plant-facts" aria-label="Now">
      <div><dt>Stack light</dt><dd>{light.lamp ? `${LAMP_WORDS[light.lamp]}: ${LAMP_MEANS[light.lamp]}` : 'Dark'}</dd></div>
      <div><dt>State</dt><dd>{light.says[0].toUpperCase()}{light.says.slice(1)}</dd></div>
      {held && <div><dt>Holds</dt><dd>{heldOf(held.buffer, held.amount)}{held.buffer.kind === 'tank' ? ` (${percent(held.fill)})` : ''}</dd></div>}
      {held && held.arriving > 0 && <div><dt>On its way in</dt><dd>{Math.round(held.arriving).toLocaleString('en')} {measureUnits[held.buffer.measure]}</dd></div>}
      {batches.map(now => <div key={now.station.id}><dt>Batch {now.batch!.number}</dt><dd>Phase {now.index} of {now.of}: {now.phase!.name}</dd></div>)}
    </dl>

    <section className="plant-subsection" aria-label="In the simulation">
      <h3>In the simulation</h3>
      {sheet.outside && <p>{sheet.outside}</p>}
      {stations.length > 0 && <div className="plant-sheet-stations">
        {stations.map(station => <button key={station.id} type="button" onClick={() => onStation(station.id)}>Open {station.name}</button>)}
      </div>}
      {buffers.length > 0 && <ul>{buffers.map(buffer => <li key={buffer.id}>{buffer.name}: {heldOf(buffer, level(sim, buffer.id))}</li>)}</ul>}
    </section>

    <Facts title="Capacity and rate" facts={sheet.capacity} />
    <Facts title="Materials of construction" facts={sheet.materials} />
    <Facts title="Drive and power" facts={sheet.drive} />
    <Facts title="Instruments and signals" facts={sheet.instruments} />
    <Facts title="Interlocks" facts={sheet.interlocks} />
    <section className="plant-subsection plant-sheet-part" aria-label="Failure modes">
      <h3>Failure modes</h3>
      {sheet.failureModes.length ? <ul>{sheet.failureModes.map(mode => <FailureMode key={mode.name} mode={mode} />)}</ul> : <p className="plant-muted">None.</p>}
    </section>
    <section className="plant-subsection plant-sheet-part" aria-label="Maintenance plan">
      <h3>Maintenance plan</h3>
      {sheet.maintenance.length
        ? <ul>{sheet.maintenance.map(task => <li key={task.task}>
          {task.task}. {every(task)}, by {task.by.map(who => (who === 'automatic' ? 'the machine itself' : `the ${roleNames[who].toLowerCase()}`)).join(' or ')}. <BasisNote basis={task.basis} />
        </li>)}</ul>
        : <p className="plant-muted">None.</p>}
    </section>
    <Facts title="Hazards" facts={sheet.hazards} />
  </section>;
}
