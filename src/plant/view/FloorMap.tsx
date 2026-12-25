/* The plant floor from above as a flow: each station a box showing its state in words and icon, the buffers between
 * them with what they hold, and the shops they sit in. A station is picked by clicking it or pressing Enter on it. */
import type { KeyboardEvent } from 'react';
import { level, sees, statusNames, type BufferDef, type RoleId, type Simulation, type StationDef } from '../sim';
import { layoutFloor } from './layout';
import { STATUS_LOOK } from './look';

const COLUMN = 182;
const ROW = 108;
const BOX_W = 138;
const BOX_H = 72;
const LEFT = 84;
const TOP = 60;
const RIGHT = 116;

interface Props {
  sim: Simulation;
  /** The role of the person at the screen: only a role that sees alarms sees each station's count of them. */
  role: RoleId;
  selected: string | null;
  onSelect: (station: string) => void;
}

const amount = (buffer: BufferDef, value: number): string =>
  buffer.measure === 'count' ? `${Math.round(value)}/${buffer.capacity}` : `${Math.round(value).toLocaleString('en')} ${buffer.measure === 'litre' ? 'L' : 'kg'}`;

export function FloorMap({ sim, role, selected, onSelect }: Props) {
  const def = sim.def;
  const { placed, columns, rows } = layoutFloor(def);
  const at = new Map(placed.map(item => [item.station.id, { x: LEFT + item.column * COLUMN, y: TOP + item.row * ROW }]));
  const width = LEFT + (columns - 1) * COLUMN + BOX_W + RIGHT;
  const height = TOP + (rows - 1) * ROW + BOX_H + 24;
  const bufferDef = (id: string) => def.buffers.find(buffer => buffer.id === id)!;
  const chipped = new Set<string>();

  const columnOf = new Map(placed.map(item => [item.station.id, item.column]));
  const edges: Array<{ key: string; path: string; chip?: { x: number; y: number; buffer: BufferDef; supply?: boolean } }> = [];
  for (const taker of def.stations) {
    const to = at.get(taker.id)!;
    for (const input of taker.inputs) {
      const feeders = def.stations.filter(station => station.output.buffer === input.buffer || station.reject === input.buffer);
      if (!feeders.length) {
        const supply = { buffer: bufferDef(input.buffer), supply: true };
        if (columnOf.get(taker.id) === 0) {
          const y = to.y + BOX_H / 2 + (taker.inputs.indexOf(input) - (taker.inputs.length - 1) / 2) * 18;
          edges.push({ key: `${input.buffer}>${taker.id}`, path: `M${to.x - 58},${y} H${to.x}`, chip: { x: to.x - 58, y, ...supply } });
        } else {
          // A supply into a station further down the line comes in from above, clear of the flow from its left.
          const x = to.x + BOX_W - 34;
          edges.push({ key: `${input.buffer}>${taker.id}`, path: `M${x},${to.y - 30} V${to.y}`, chip: { x, y: to.y - 30, ...supply } });
        }
        continue;
      }
      for (const feeder of feeders) {
        const from = at.get(feeder.id)!;
        const chip = !chipped.has(input.buffer);
        chipped.add(input.buffer);
        let path: string;
        let mid: { x: number; y: number };
        if (from.x === to.x) {
          // Within one column: a reject goes down on the left, the reworked unit comes back up on the right.
          const down = from.y < to.y;
          const x = from.x + BOX_W / 2 + (down ? -24 : 24);
          const y1 = down ? from.y + BOX_H : from.y;
          const y2 = down ? to.y : to.y + BOX_H;
          path = `M${x},${y1} V${y2}`;
          mid = { x, y: (y1 + y2) / 2 };
        } else {
          const x1 = from.x + BOX_W;
          const y1 = from.y + BOX_H / 2;
          const x2 = to.x;
          const y2 = to.y + BOX_H / 2 + (taker.inputs.length > 1 ? (taker.inputs.indexOf(input) - (taker.inputs.length - 1) / 2) * 18 : 0);
          const bend = x2 - 22;
          path = y1 === y2 ? `M${x1},${y1} H${x2}` : `M${x1},${y1} H${bend} V${y2} H${x2}`;
          mid = { x: (x1 + bend) / 2, y: y1 };
        }
        edges.push({ key: `${feeder.id}>${input.buffer}>${taker.id}`, path, chip: chip ? { ...mid, buffer: bufferDef(input.buffer) } : undefined });
      }
    }
  }
  for (const station of def.stations.filter(candidate => def.sinks.includes(candidate.output.buffer))) {
    const from = at.get(station.id)!;
    const y = from.y + BOX_H / 2;
    edges.push({ key: `${station.id}>sink`, path: `M${from.x + BOX_W},${y} H${from.x + BOX_W + 78}`, chip: { x: from.x + BOX_W + 78, y, buffer: bufferDef(station.output.buffer) } });
  }

  const areas = def.areas.map(area => {
    const mine = placed.filter(item => item.station.area === area.id);
    if (!mine.length) return null;
    const x1 = Math.min(...mine.map(item => at.get(item.station.id)!.x)) - 18;
    const x2 = Math.max(...mine.map(item => at.get(item.station.id)!.x)) + BOX_W + 18;
    const y2 = Math.max(...mine.map(item => at.get(item.station.id)!.y)) + BOX_H + 14;
    return { area, x1, x2, y2 };
  }).filter(item => item !== null);

  const pick = (station: StationDef) => (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(station.id);
    }
  };

  return <figure className="plant-floor" aria-label={`${def.name} floor`}>
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" role="group" aria-label={`${def.name} floor map`}>
      <defs>
        <marker id="plant-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" className="plant-arrowhead" />
        </marker>
      </defs>
      {areas.map(({ area, x1, x2, y2 }) => <g key={area.id} className="plant-area">
        <rect x={x1} y={6} width={x2 - x1} height={y2 - 6} rx={8} />
        <text x={x1 + 10} y={22}>{area.name}</text>
      </g>)}
      {edges.map(edge => <path key={edge.key} d={edge.path} className="plant-flow" markerEnd="url(#plant-arrow)" />)}
      {edges.filter(edge => edge.chip).map(({ key, chip }) => {
        const { x, y, buffer, supply } = chip!;
        const value = def.sinks.includes(buffer.id) ? sim.finished.length : level(sim, buffer.id);
        const text = def.sinks.includes(buffer.id) ? `${value} out` : amount(buffer, value);
        const w = Math.max(38, text.length * 6.8 + 12);
        // A supply is kept topped up, so only a buffer between stations is full in a way that holds anything up.
        const full = !supply && !def.sinks.includes(buffer.id) && value >= buffer.capacity;
        return <g key={`chip-${key}`} className={full ? 'plant-chip is-full' : value <= 0 ? 'plant-chip is-empty' : 'plant-chip'}>
          <title>{`${buffer.name}: ${text}`}</title>
          <rect x={x - w / 2} y={y - 9} width={w} height={18} rx={9} />
          <text x={x} y={y + 4} textAnchor="middle">{text}</text>
        </g>;
      })}
      {placed.map(({ station }) => {
        const { x, y } = at.get(station.id)!;
        const run = sim.stations[station.id];
        const look = STATUS_LOOK[run.status];
        const Icon = look.icon;
        const alarms = sees(role, 'alarms') ? sim.alarms.filter(alarm => alarm.station === station.id && alarm.active).length : 0;
        return <g key={station.id} role="button" tabIndex={0} aria-pressed={selected === station.id}
          aria-label={`${station.name}: ${statusNames[run.status]}`} className={`plant-station tone-${look.tone}${selected === station.id ? ' is-selected' : ''}`}
          onClick={() => onSelect(station.id)} onKeyDown={pick(station)}>
          <rect x={x} y={y} width={BOX_W} height={BOX_H} rx={6} />
          <text x={x + 10} y={y + 21} className="plant-station-name">{station.name}</text>
          <Icon x={x + 9} y={y + 30} width={16} height={16} className="plant-station-icon" aria-hidden="true" />
          <text x={x + 30} y={y + 43} className="plant-station-status">{look.label}</text>
          <text x={x + 10} y={y + 62} className="plant-station-count">{run.made} made{run.madeBad ? ` · ${run.madeBad} bad` : ''}</text>
          {alarms > 0 && <g className="plant-station-alarm" aria-hidden="true">
            <path d={`M${x + BOX_W - 14},${y - 8} l10,10 l-10,10 l-10,-10 z`} />
            <text x={x + BOX_W - 14} y={y + 6} textAnchor="middle">{alarms}</text>
          </g>}
        </g>;
      })}
    </svg>
  </figure>;
}
