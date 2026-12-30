/* One cell up close, the third level under the plant and its shop: the cell from above with its robots and machines by
 * group, its guards and the group that failed; each wear reading against its normal band; the most urgent reading
 * over the shift so far; and what the open alarm there means, with the response and the person's own step.
 * Readings show only to the roles that see signals, and the alarm only to those that see alarms (roles.ts). */
import { useState, type PointerEvent } from 'react';
import {
  annunciated, anyOf, modeDef, past, personOf, ROLES, sees, statusNames, type ActionId, type SafetyCellDef, type Simulation, type StationDef, type Target,
} from '../sim';
import { alarmMeaning, cellGroups, healthiest, PLACE_WORDS, placeOn, readingsAt, troubledmost, ZONE_WORDS, type CellGroup, type Reading } from './levels';
import { PRIORITY_LOOK } from './look';
import { PriorityMark } from './PriorityMark';
import { StepButtons } from './StepButton';
import { clockAt, listWords, stepsFor } from './words';

interface Props {
  sim: Simulation;
  station: string;
  person: string;
  onAct: (action: ActionId, target: Target) => void;
}

const round = (value: number): number => Math.round(value * 100) / 100;

export function CellLevel({ sim, station, person, onAct }: Props) {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  const run = sim.stations[station];
  const me = personOf(sim, person);
  const signals = sees(me.role, 'signals');
  const groups = cellGroups(sim, station);
  const robots = groups.filter(group => group.equipment.kind === 'robot').reduce((sum, group) => sum + group.count, 0);
  const readings = readingsAt(sim, station);
  return <section className="plant-floor-card plant-cell" aria-label={`Cell: ${def.name}`}>
    <div className="plant-floor-head">
      <h2>{def.name} <span className="plant-muted">Level 3 · from above{robots ? `, ${robots} robots` : ''} · {statusNames[run.status]}</span></h2>
    </div>
    <Neighbours sim={sim} station={def} />
    <div className="plant-cell-grid">
      <div className="plant-cell-main">
        <CellDrawing sim={sim} station={def} groups={groups} wear={signals} alarms={sees(me.role, 'alarms')} />
        {signals && readings[0] && <TrendChart sim={sim} station={def} reading={readings[0]} />}
      </div>
      <div className="plant-cell-side">
        <Readings readings={readings} shown={signals} />
        {sees(me.role, 'alarms') && <AlarmResponse sim={sim} station={def} person={person} onAct={onAct} />}
      </div>
    </div>
  </section>;
}

/** The stations either side of the cell and their states: where its work comes from and where it goes. */
function Neighbours({ sim, station }: { sim: Simulation; station: StationDef }) {
  const name = (other: StationDef) => `${other.name} (${statusNames[sim.stations[other.id].status]})`;
  const from = sim.def.stations.filter(other => other !== station
    && station.inputs.some(input => other.output.buffer === input.buffer || other.reject === input.buffer));
  const to = sim.def.stations.filter(other => other !== station
    && other.inputs.some(input => input.buffer === station.output.buffer || input.buffer === station.reject));
  const supplies = station.inputs.filter(input => !sim.def.stations.some(other => other.output.buffer === input.buffer || other.reject === input.buffer))
    .map(input => sim.def.buffers.find(buffer => buffer.id === input.buffer)!.name.toLowerCase());
  const finished = sim.def.sinks.includes(station.output.buffer);
  return <p className="plant-cell-neighbours">
    <span><strong>From</strong> {listWords([...from.map(name), ...supplies])}</span>
    <span><strong>To</strong> {finished ? 'the finished goods' : listWords(to.map(name))}</span>
  </p>;
}

const W = 640;
const H = 300;
const CY = 150;
/** The fence's corners, with the line running through it from left to right. */
const FENCE = { x1: 150, x2: 490, y1: 36, y2: 264 };
const DOOR = { x1: 420, x2: 458 };
/** Robots and people drawn in each row above and below the line before a group is drawn by fewer than it has. */
const ROW = 8;

const GUARD_WORDS: Readonly<Record<SafetyCellDef['guards'][number], string>> = {
  fence: 'a fence',
  'interlocked-door': 'an interlocked door',
  'light-curtain': 'a light curtain at the entry',
  'area-scanner': 'an area scanner',
  'speed-and-separation': 'speed and separation monitoring',
  'power-and-force-limit': 'robots limited in power and force',
  'two-hand-control': 'a two-hand control',
};

interface Drawn { group: CellGroup; index: number; more: number }

/** The robots and people to draw: every one while they fit two rows, else each group by its share of the room, the
 * last one drawn saying how many more it stands for. */
function drawnOf(groups: CellGroup[]): Drawn[] {
  const around = groups.filter(group => group.place === 'around');
  const total = around.reduce((sum, group) => sum + group.count, 0);
  return around.flatMap(group => {
    const drawn = total <= 2 * ROW ? group.count : Math.max(1, Math.floor((group.count * 2 * ROW) / total));
    return Array.from({ length: drawn }, (_, index) => ({ group, index, more: index === drawn - 1 ? group.count - drawn : 0 }));
  });
}

function stateWords(sim: Simulation, station: StationDef, group: CellGroup): string {
  if (group.state === 'failed') {
    const fault = sim.stations[station.id].fault!;
    return `Failed: ${modeDef(sim, station.id, fault.equipment, fault.mode).name.toLowerCase()}`;
  }
  return group.state === 'worn' ? 'Wearing: a reading has passed its warning level' : 'No fault';
}

/** `wear` and `alarms`: whether the person's role sees readings and alarms, so a worn group and a fault's priority
 * show only to those that do. */
function CellDrawing({ sim, station, groups, wear, alarms }: { sim: Simulation; station: StationDef; groups: CellGroup[]; wear: boolean; alarms: boolean }) {
  const run = sim.stations[station.id];
  const guards = station.cell?.guards ?? [];
  const walled = guards.includes('fence') || guards.includes('interlocked-door');
  const shown = (group: CellGroup): CellGroup['state'] => (group.state === 'worn' && !wear ? 'ok' : group.state);
  const onLine = groups.filter(group => group.place === 'on-line');
  const carrier = groups.find(group => group.place === 'conveyor');
  const symbols = drawnOf(groups);
  const top = symbols.slice(0, Math.ceil(symbols.length / 2));
  const bottom = symbols.slice(top.length);
  const failed = groups.find(group => group.state === 'failed');
  const fault = run.fault;
  const priority = fault && alarms ? sim.alarms.find(alarm => alarm.id === fault.alarm)?.priority : undefined;
  const slot = (count: number, index: number) => FENCE.x1 + 20 + ((index + 0.5) * (FENCE.x2 - FENCE.x1 - 40)) / count;
  const units = run.current ?? [];
  const doorOpen = run.guardOpen;
  const summary = [
    `${station.name} from above.`,
    ...groups.map(group => `${group.letter}: ${group.equipment.name}, ${PLACE_WORDS[group.place]}, ${stateWords(sim, station, { ...group, state: shown(group) }).toLowerCase()}.`),
    guards.length ? `Guarded by ${listWords(guards.map(guard => GUARD_WORDS[guard]))}${guards.includes('interlocked-door') ? `; the door is ${doorOpen ? 'open' : 'closed'}` : ''}.` : 'No guards: people work at the line.',
  ].join(' ');

  // With a machine on the line the robots reach to its edge, so their arms keep clear of its name.
  const arm = onLine.length ? 48 : 26;
  const robot = ({ group, index, more }: Drawn, x: number, above: boolean) => {
    const y = above ? 76 : 224;
    const reach = above ? CY - arm : CY + arm;
    const state = shown(group);
    return <g key={`${group.letter}${index}`} className={`plant-cell-robot is-${state}`}>
      <line x1={x} y1={y} x2={x} y2={reach} className="plant-cell-arm" />
      <circle cx={x} cy={reach} r={4} className="plant-cell-tool" />
      {group.equipment.kind === 'person'
        ? <><circle cx={x} cy={y - 5} r={6} className="plant-cell-base" /><path d={`M${x - 11},${y + 12} a11,9 0 0,1 22,0 z`} className="plant-cell-base" /></>
        : <circle cx={x} cy={y} r={12} className="plant-cell-base" />}
      <text x={x} y={above ? y - 20 : y + 28} textAnchor="middle" className="plant-cell-label">{group.letter}{index + 1}{more ? ` +${more}` : ''}</text>
    </g>;
  };

  return <figure className="plant-cell-drawing" aria-label={`${station.name} from above`}>
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={summary}>
      <defs>
        <marker id="plant-cell-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M0,0 L8,4 L0,8 z" className="plant-arrowhead" />
        </marker>
      </defs>
      <g className={carrier ? `plant-cell-conveyor is-${shown(carrier)}` : 'plant-cell-conveyor'}>
        <rect x={16} y={CY - 22} width={W - 32} height={44} rx={4} />
        {Array.from({ length: Math.floor((W - 48) / 18) }, (_, index) => <line key={index} x1={28 + index * 18} x2={28 + index * 18} y1={CY - 22} y2={CY + 22} className="plant-cell-slat" />)}
        {/* The name wraps within the space left of the guard, which runs down FENCE.x1. */}
        {carrier && <foreignObject x={16} y={CY + 25} width={FENCE.x1 - 24} height={40}>
          <p className="plant-cell-conveyor-name">{carrier.letter} · {carrier.equipment.name}</p>
        </foreignObject>}
      </g>
      <path d={`M26,${CY} H80`} className="plant-flow" markerEnd="url(#plant-cell-arrow)" />
      <path d={`M${W - 84},${CY} H${W - 30}`} className="plant-flow" markerEnd="url(#plant-cell-arrow)" />

      {walled && <g className="plant-cell-fence">
        <path d={[
          `M${FENCE.x1},${CY - 30} V${FENCE.y1} H${FENCE.x2} V${CY - 30}`,
          `M${FENCE.x2},${CY + 30} V${FENCE.y2} H${guards.includes('interlocked-door') ? DOOR.x2 : FENCE.x1}`,
          guards.includes('interlocked-door') ? `M${DOOR.x1},${FENCE.y2} H${FENCE.x1} V${CY + 30}` : `V${CY + 30}`,
        ].join(' ')} className={guards.includes('fence') ? 'is-fence' : 'is-enclosure'} />
        <text x={FENCE.x2} y={FENCE.y1 - 6} textAnchor="end" className="plant-cell-label">{guards.includes('fence') ? 'Fence' : 'Enclosure'}</text>
      </g>}
      {guards.includes('light-curtain') && <g className="plant-cell-curtain">
        <line x1={FENCE.x1} x2={FENCE.x1} y1={CY - 30} y2={CY + 30} />
        <text x={FENCE.x1 - 6} y={CY - 34} textAnchor="end" className="plant-cell-label">Light curtain</text>
      </g>}
      {guards.includes('area-scanner') && <rect x={FENCE.x1} y={FENCE.y1} width={FENCE.x2 - FENCE.x1} height={FENCE.y2 - FENCE.y1} rx={40} className="plant-cell-scanned" />}
      {guards.includes('interlocked-door') && <g className={doorOpen ? 'plant-cell-door is-open' : 'plant-cell-door'}>
        <line x1={DOOR.x1} y1={FENCE.y2} x2={doorOpen ? DOOR.x1 + 19 : DOOR.x2} y2={doorOpen ? FENCE.y2 + 33 : FENCE.y2} />
        <text x={DOOR.x1 - 8} y={FENCE.y2 + 22} textAnchor="end" className="plant-cell-label">Door, interlocked: {doorOpen ? 'open' : 'closed'}</text>
      </g>}

      {onLine.map((group, index) => {
        const x = slot(onLine.length, index);
        const width = Math.min(160, (FENCE.x2 - FENCE.x1 - 40) / onLine.length - 12);
        const name = `${group.letter} · ${group.equipment.name}`;
        return <g key={group.letter} className={`plant-cell-machine is-${shown(group)}`}>
          <rect x={x - width / 2} y={CY - 44} width={width} height={88} rx={6} />
          <text x={x} y={CY - 30} textAnchor="middle" className="plant-cell-label">{name.length * 6.4 + 16 < width ? name : group.letter}</text>
        </g>;
      })}
      <g className={units.length ? 'plant-cell-unit' : 'plant-cell-unit is-empty'}>
        <rect x={W / 2 - 62} y={CY - 20} width={124} height={40} rx={8} />
        <text x={W / 2} y={units.length > 1 ? CY - 3 : CY + 4} textAnchor="middle">{units.length ? units[0].name : 'Empty'}</text>
        {units.length > 1 && <text x={W / 2} y={CY + 12} textAnchor="middle" className="plant-cell-label">and {units.length - 1} more</text>}
      </g>
      {top.map((symbol, index) => robot(symbol, slot(top.length, index), true))}
      {bottom.map((symbol, index) => robot(symbol, slot(bottom.length, index), false))}

      {failed && <foreignObject x={8} y={FENCE.y1} width={FENCE.x1 - 20} height={CY - 46 - FENCE.y1}>
        <p className="plant-cell-callout is-failed">
          {priority && <PriorityMark priority={priority} />}
          <strong>{failed.letter} failed:</strong> {stateWords(sim, station, failed).replace(/^Failed: /, '')}
        </p>
      </foreignObject>}
      <foreignObject x={FENCE.x2 + 10} y={FENCE.y1} width={W - FENCE.x2 - 16} height={CY - 46 - FENCE.y1}>
        <p className={run.safetyLatched || run.guardOpen ? 'plant-cell-callout is-safety' : 'plant-cell-callout'}>
          {run.safetyLatched ? 'Safety stop latched until reset' : run.guardOpen ? 'Guard open: robots stopped' : guards.length ? 'Guards closed' : 'Not a guarded cell'}
          {run.locks.length > 0 && <><br />Locked out by {listWords(run.locks.map(lock => personOf(sim, lock.person).name))}</>}
        </p>
      </foreignObject>
    </svg>
    <figcaption>
      <ul className="plant-cell-key">{groups.map(group => <li key={group.letter} className={`is-${shown(group)}`}>
        <span className="plant-cell-letter" aria-hidden="true">{group.letter}</span>
        <span><strong>{group.equipment.name}</strong> {PLACE_WORDS[group.place]} · {stateWords(sim, station, { ...group, state: shown(group) })}</span>
      </li>)}</ul>
      <p className="plant-muted">{guards.length ? `Guarded by ${listWords(guards.map(guard => GUARD_WORDS[guard]))}.` : 'No guards: people work at the line.'}</p>
    </figcaption>
  </figure>;
}

/** The reading's place between a fresh machine's value and a little past its limit, so the zone past the limit shows. */
const bandOf = (reading: Reading) => {
  const { signal, value } = reading;
  return placeOn(healthiest(signal, [signal.start, value]), troubledmost(signal, [signal.limit + (signal.limit - signal.start) * 0.15, value]));
};

function Readings({ readings, shown }: { readings: Reading[]; shown: boolean }) {
  return <section className="plant-panel plant-readings" aria-label="Readings">
    <h3>Readings <span className="plant-muted">against the normal band, the most urgent first</span></h3>
    {!shown ? <p className="plant-muted">Readings are shown only to {anyOf(ROLES.filter(role => sees(role, 'signals')))}.</p>
      : readings.length === 0 ? <p className="plant-muted">Nothing here has a wear reading: its machines fail without warning or jam.</p>
        : <ul>{readings.map(reading => {
          const { equipment, signal, value, zone, warned } = reading;
          const at = bandOf(reading);
          const B = 300;
          return <li key={`${equipment.id}/${signal.id}`} className={`plant-reading zone-${warned && zone === 'normal' ? 'warning' : zone}`}>
            <p className="plant-reading-head"><span>{equipment.name}: {signal.name.toLowerCase()}</span><span><strong>{round(value)} {signal.unit}</strong> · <span className="plant-reading-zone">{warned && zone === 'normal' ? 'Back under its warning level' : ZONE_WORDS[zone]}</span></span></p>
            <svg viewBox={`0 0 ${B} 16`} width="100%" aria-hidden="true">
              <rect x={0} y={5} width={at(signal.warn) * B} height={6} className="plant-band-normal" />
              <rect x={at(signal.warn) * B} y={5} width={(at(signal.limit) - at(signal.warn)) * B} height={6} className="plant-band-warning" />
              <rect x={at(signal.limit) * B} y={5} width={(1 - at(signal.limit)) * B} height={6} className="plant-band-limit" />
              <line x1={at(signal.warn) * B} x2={at(signal.warn) * B} y1={1} y2={15} className="plant-band-warn-mark" />
              <line x1={at(signal.limit) * B} x2={at(signal.limit) * B} y1={1} y2={15} className="plant-band-limit-mark" />
              <circle cx={Math.min(B - 5, Math.max(5, at(value) * B))} cy={8} r={5} className="plant-band-now" />
            </svg>
            <p className="plant-muted">Normal band {signal.start} to {signal.warn} · warning {signal.warn} · limit {signal.limit} {signal.unit}</p>
          </li>;
        })}</ul>}
  </section>;
}

const CHART = { left: 46, right: 548, top: 14, bottom: 188 };

/** The most urgent reading, over the shift so far: the normal band shaded, the warning level dashed, the limit
 * as a line, the moment it first passed its warning level marked, and the time now. Pointing at the chart reads it. */
function TrendChart({ sim, station, reading }: { sim: Simulation; station: StationDef; reading: Reading }) {
  const [hover, setHover] = useState<number | null>(null);
  const { signal, trend, equipment } = reading;
  const values = trend.map(([, value]) => value);
  const ends = [signal.start, signal.limit + (signal.limit - signal.start) * 0.1, ...values];
  const low = Math.min(...ends);
  const high = Math.max(...ends);
  const x = (seconds: number) => CHART.left + (seconds / sim.def.shiftSeconds) * (CHART.right - CHART.left);
  const y = (value: number) => CHART.bottom - ((value - low) / (high - low || 1)) * (CHART.bottom - CHART.top);
  const hours = Array.from({ length: Math.floor(sim.def.shiftSeconds / 3600) + 1 }, (_, index) => index * 3600);
  const crossed = trend.find(([, value]) => past(signal, value, signal.warn));
  const points = trend.map(([at, value]) => `${round(x(at))},${round(y(value))}`).join(' ');
  const last = trend[trend.length - 1];
  const read = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const seconds = (((event.clientX - box.left) / box.width) * 640 - CHART.left) / (CHART.right - CHART.left) * sim.def.shiftSeconds;
    let nearest = 0;
    trend.forEach(([at], index) => { if (Math.abs(at - seconds) < Math.abs(trend[nearest][0] - seconds)) nearest = index; });
    setHover(trend.length ? nearest : null);
  };
  const pointed = hover === null ? undefined : trend[hover];
  return <figure className="plant-panel plant-trend" aria-label={`${equipment.name}: ${signal.name.toLowerCase()} this shift`}>
    <h3>{signal.name} this shift <span className="plant-muted">{equipment.name} · {signal.unit} · shaded is the normal band, dashed amber the warning level, red the limit</span></h3>
    <svg viewBox="0 0 640 214" width="100%" role="img"
      aria-label={last ? `${signal.name} from ${round(trend[0][1])} ${signal.unit} at ${clockAt(sim, trend[0][0])} to ${round(last[1])} ${signal.unit} at ${clockAt(sim, last[0])}; ${crossed ? `first past its warning level of ${signal.warn} at ${clockAt(sim, crossed[0])}` : `not yet past its warning level of ${signal.warn}`}; limit ${signal.limit} ${signal.unit}.` : `No ${signal.name.toLowerCase()} read yet this shift.`}>
      <rect x={CHART.left} y={Math.min(y(signal.warn), y(signal.start))} width={CHART.right - CHART.left} height={Math.abs(y(signal.start) - y(signal.warn))} className="plant-trend-band" />
      {hours.map(at => <g key={at}>
        <line x1={x(at)} x2={x(at)} y1={CHART.top} y2={CHART.bottom} className="plant-trend-grid" />
        <text x={x(at)} y={CHART.bottom + 16} textAnchor="middle" className="plant-cell-label">{clockAt(sim, at)}</text>
      </g>)}
      <text x={CHART.left - 6} y={y(signal.start) + 4} textAnchor="end" className="plant-cell-label">{signal.start}</text>
      <line x1={CHART.left} x2={CHART.right} y1={y(signal.warn)} y2={y(signal.warn)} className="plant-trend-warn" />
      <text x={CHART.right + 6} y={y(signal.warn) + 4} className="plant-trend-warn-label">warning {signal.warn}</text>
      <line x1={CHART.left} x2={CHART.right} y1={y(signal.limit)} y2={y(signal.limit)} className="plant-trend-limit" />
      <text x={CHART.right + 6} y={y(signal.limit) + 4} className="plant-trend-limit-label">limit {signal.limit}</text>
      <text x={CHART.right + 6} y={(y(signal.start) + y(signal.warn)) / 2 + 4} className="plant-cell-label">normal band</text>
      <polyline points={points} className="plant-trend-line" />
      {/* Before its first crossing the line runs under the warning level, so the words sit above it to the left; with
          no room there they go into the rest of the shift, right of now, where nothing is drawn yet. */}
      {crossed && <g className="plant-trend-crossed">
        <circle cx={x(crossed[0])} cy={y(crossed[1])} r={5} />
        <text x={x(crossed[0]) - 170 < CHART.left ? x(sim.now) + 8 : x(crossed[0]) - 8} y={y(signal.warn) - 8}
          textAnchor={x(crossed[0]) - 170 < CHART.left ? 'start' : 'end'}>{clockAt(sim, crossed[0])} past its warning level</text>
      </g>}
      <line x1={x(sim.now)} x2={x(sim.now)} y1={CHART.top} y2={CHART.bottom} className="plant-trend-now" />
      <text x={x(sim.now)} y={CHART.top - 3} textAnchor="middle" className="plant-trend-now-label">now {clockAt(sim)}</text>
      {pointed && <g className="plant-trend-pointer" aria-hidden="true">
        <line x1={x(pointed[0])} x2={x(pointed[0])} y1={CHART.top} y2={CHART.bottom} />
        <circle cx={x(pointed[0])} cy={y(pointed[1])} r={5} />
        <text x={Math.min(CHART.right - 4, x(pointed[0]) + 8)} y={CHART.top + 14} textAnchor={x(pointed[0]) + 120 > CHART.right ? 'end' : 'start'}>{clockAt(sim, pointed[0])} · {round(pointed[1])} {signal.unit}</text>
      </g>}
      <rect x={CHART.left} y={CHART.top} width={CHART.right - CHART.left} height={CHART.bottom - CHART.top} className="plant-trend-hit"
        onPointerMove={read} onPointerLeave={() => setHover(null)} />
    </svg>
    <p className="plant-muted">One reading a cycle at {station.name}. Maintenance is asked for when it passes its warning level, before it reaches its limit.</p>
  </figure>;
}

/** The most urgent open alarm at the station, as a person deciding what to do needs it: what it is, its likely cause,
 * what happens if nobody acts, the response, and the step that waits for the person at the screen. */
function AlarmResponse({ sim, station, person, onAct }: { sim: Simulation; station: StationDef; person: string; onAct: Props['onAct'] }) {
  const open = sim.alarms.filter(alarm => alarm.station === station.id && annunciated(alarm) && alarm.active)
    .sort((a, b) => PRIORITY_LOOK[a.priority].number - PRIORITY_LOOK[b.priority].number || a.at - b.at);
  const alarm = open[0];
  const steps = stepsFor(sim, person);
  const mine = steps.mine.filter(step => step.target.station === station.id);
  const others = steps.others.filter(({ step }) => step.target.station === station.id);
  if (!alarm) {
    return <section className="plant-panel plant-response" aria-label="Alarm response">
      <h3>Alarm response</h3>
      <p className="plant-muted">No alarm is open at {station.name}.</p>
    </section>;
  }
  const meaning = alarmMeaning(sim, alarm);
  return <section className={`plant-panel plant-response priority-${alarm.priority}`} aria-label="Alarm response">
    <h3>Alarm response</h3>
    <dl>
      <div><dt>Alarm</dt><dd className="plant-response-alarm"><PriorityMark priority={alarm.priority} /><span><strong>{alarm.id}</strong> · {PRIORITY_LOOK[alarm.priority].label} · {clockAt(sim, alarm.at)}: {alarm.text}{/[.!?]$/.test(alarm.text) ? '' : '.'} {alarm.acknowledged ? `Acknowledged by ${personOf(sim, alarm.acknowledged.person).name}.` : 'Unacknowledged.'}</span></dd></div>
      <div><dt>Likely cause</dt><dd>{meaning.cause}</dd></div>
      <div><dt>If nobody acts</dt><dd>{meaning.ifNobodyActs}</dd></div>
      <div><dt>Response</dt><dd>{alarm.next}</dd></div>
    </dl>
    {mine.length > 0
      ? <div className="plant-response-steps" role="group" aria-label="Your step here">
        {mine.map(step => <StepButtons key={`${step.action}-${step.target.workOrder ?? step.target.alarm ?? ''}`} sim={sim} person={person} step={step} onAct={onAct} />)}
      </div>
      : <p className="plant-muted">Nothing here waits for you.{others.length ? ` Next: ${others[0].step.text}, a job for ${others[0].step.person ? others[0].people[0].name : anyOf(others[0].step.roles)}.` : ''}</p>}
    {open.length > 1 && <p className="plant-muted">{open.length - 1} more {open.length === 2 ? 'alarm is' : 'alarms are'} open here, in the alarm list.</p>}
  </section>;
}

