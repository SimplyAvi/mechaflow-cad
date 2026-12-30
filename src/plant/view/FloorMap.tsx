/* The plant floor from above as a flow: each station a box showing its state in words and icon, the buffers between
 * them with what they hold, and the shops they sit in, band under band where the plant is wider than the map. A
 * station with an open alarm carries its most urgent alarm's priority number in that priority's shape. A station is
 * picked by clicking it or pressing Enter on it. */
import type { KeyboardEvent } from 'react';
import { annunciated, level, measureUnits, sees, statusNames, type BufferDef, type RoleId, type Simulation, type StationDef } from '../sim';
import { BAND_COLUMNS, layoutFloor } from './layout';
import { shopOnly } from './levels';
import { PRIORITIES, PRIORITY_LOOK, priorityNumberY, priorityPath, STATUS_LOOK } from './look';

const COLUMN = 182;
const BOX_W = 138;
/** A box with a one-line name, and what a second line of the name adds to it. */
const BOX_H = 72;
const NAME_LINE = 16;
/** Letters of a name that fit one line of a box. */
const NAME_FITS = 17;
/** Room between two rows of boxes: for a chip above a box, and for one below it on a map that draws those too. */
const GAP = 36;
const GAP_WITH_OUTPUTS = 68;
const LEFT = 84;
const TOP = 60;
const RIGHT = 116;
/** Chips set beside a station at the left edge of the map before they are summed into one. */
const BESIDE = 3;

interface Props {
  sim: Simulation;
  /** The role of the person at the screen: only a role that sees alarms sees each station's count of them. */
  role: RoleId;
  selected: string | null;
  onSelect: (station: string) => void;
  /** Draws only this shop's line: what reaches it from other shops comes in from outside the map, and what it makes
   * for them leaves under the station that makes it. */
  area?: string;
}

interface Chip { key: string; x: number; y: number; text: string; title: string; state: '' | 'is-full' | 'is-empty' }

const chipWidth = (text: string): number => Math.max(38, text.length * 6.8 + 12);

const amount = (buffer: BufferDef, value: number): string =>
  buffer.measure === 'count' ? `${Math.round(value)}/${buffer.capacity}` : `${Math.round(value).toLocaleString('en')} ${measureUnits[buffer.measure]}`;

export function FloorMap({ sim, role, selected, onSelect, area }: Props) {
  const def = area ? shopOnly(sim.def, area) : sim.def;
  const name = area ? `${def.areas[0].name} line` : `${def.name} floor`;
  const { placed, blocks, bands, columns } = layoutFloor(def);
  const cell = new Map(placed.map(item => [item.station.id, item]));
  const bufferDef = (id: string) => def.buffers.find(buffer => buffer.id === id)!;
  const apart = new Set(blocks.filter(block => block.apart).map(block => block.area.id));

  // Which flows are drawn as lines: those between neighbours. A flow to a station elsewhere on the map would cross
  // everything between, so its buffer is drawn at the station that fills it and counted at the one that takes it.
  type Reach = 'near' | 'wrap' | 'far';
  const reach = (feeder: StationDef, taker: StationDef): Reach => {
    const from = cell.get(feeder.id)!;
    const to = cell.get(taker.id)!;
    if (from.band === to.band) {
      if (from.column === to.column) return 'near';
      return from.column < to.column && (feeder.area === taker.area || to.column - from.column === 1) ? 'near' : 'far';
    }
    return feeder.area === taker.area && to.band === from.band + 1 && to.column === 0 && from.column === BAND_COLUMNS - 1 ? 'wrap' : 'far';
  };
  const feedersOf = (buffer: string): StationDef[] =>
    def.stations.filter(station => station.output.buffer === buffer || station.reject === buffer || station.also?.some(side => side.buffer === buffer));
  const links = def.stations.flatMap(taker => taker.inputs.map(input => {
    const feeders = feedersOf(input.buffer);
    const drawn = feeders.filter(feeder => feeder !== taker && reach(feeder, taker) !== 'far');
    return { taker, input, drawn, supply: feeders.length === 0 };
  }));
  const onLine = new Set(links.filter(link => link.drawn.length).map(link => link.input.buffer));
  // A station's product that no line carries is drawn under it, so every tank shows its level once.
  const outputs = def.stations.filter(station => !def.sinks.includes(station.output.buffer) && !onLine.has(station.output.buffer));

  const outsideOf = (taker: StationDef) => links.filter(link => link.taker === taker && link.drawn.length === 0);
  /** Whether what reaches a station from elsewhere is drawn beside it, at the left edge of the map, or above it. */
  const besideOf = (taker: StationDef): boolean => cell.get(taker.id)!.column === 0 && !apart.has(taker.area);

  const twoLines = def.stations.some(station => station.name.length > NAME_FITS);
  const boxH = BOX_H + (twoLines ? NAME_LINE : 0);
  const pitch = boxH + (outputs.length ? GAP_WITH_OUTPUTS : GAP);
  const under = outputs.length ? 22 : 0;
  // A chip above the first station of an area would sit on the area's name, so the whole map gets more headroom.
  const crowded = blocks.some(block => placed.some(item => item.band === block.band && item.column === block.column && item.row === 0
    && item.station.area === block.area.id && !besideOf(item.station) && outsideOf(item.station).length > 0));
  const top = TOP + (crowded ? 14 : 0);
  const bandTop: number[] = [];
  let height = 0;
  for (const rows of bands) {
    bandTop.push(height);
    height += top + (rows - 1) * pitch + boxH + 24 + under;
  }
  const width = LEFT + (columns - 1) * COLUMN + BOX_W + RIGHT;
  const at = new Map(placed.map(item => [item.station.id, { x: LEFT + item.column * COLUMN, y: bandTop[item.band] + top + item.row * pitch }]));

  const reading = (buffer: BufferDef, supply: boolean): Pick<Chip, 'text' | 'title' | 'state'> => {
    const sink = def.sinks.includes(buffer.id);
    const value = sink ? sim.finished.length : level(sim, buffer.id);
    const text = sink ? `${value} out` : amount(buffer, value);
    // A supply is kept topped up and a tank or a store is meant to stand full, so only a full queue between stations
    // holds anything up.
    const full = !supply && !sink && value >= buffer.capacity && buffer.kind !== 'tank' && buffer.kind !== 'storage';
    return { text, title: `${buffer.name}: ${text}`, state: full ? 'is-full' : value <= 0 ? 'is-empty' : '' };
  };

  const edges: Array<{ key: string; path: string }> = [];
  const chips: Chip[] = [];
  const chipped = new Set<string>();
  for (const taker of def.stations) {
    const to = at.get(taker.id)!;
    const mine = links.filter(link => link.taker === taker);
    const middle = to.y + boxH / 2;
    // Lines arrive down a station's left side in the order of its inputs. A station with more inputs than fit there
    // spaces only the ones that are drawn.
    const arriving = taker.inputs.length * 18 <= boxH ? taker.inputs : mine.filter(link => link.drawn.length).map(link => link.input);
    const spread = (input: StationDef['inputs'][number]): number => (arriving.indexOf(input) - (arriving.length - 1) / 2) * 18;

    for (const { input, drawn } of mine) {
      for (const feeder of drawn) {
        const from = at.get(feeder.id)!;
        const key = `${feeder.id}>${input.buffer}>${taker.id}`;
        let path: string;
        let mid: { x: number; y: number };
        // Whether the line crosses the gap between two columns, where a long amount has no room.
        let crosses = false;
        if (reach(feeder, taker) === 'wrap') {
          // The line runs on in the band below: out past the last column, back along the gap between the bands.
          const x1 = from.x + BOX_W;
          const y1 = from.y + boxH / 2;
          const back = bandTop[cell.get(taker.id)!.band] - 2;
          path = `M${x1},${y1} H${x1 + 24} V${back} H${to.x - 30} V${middle} H${to.x}`;
          mid = { x: x1 + 24, y: y1 + 30 };
        } else if (from.x === to.x) {
          // Within one column: a reject goes down on the left, the reworked unit comes back up on the right.
          const down = from.y < to.y;
          const x = from.x + BOX_W / 2 + (down ? -24 : 24);
          const y1 = down ? from.y + boxH : from.y;
          const y2 = down ? to.y : to.y + boxH;
          path = `M${x},${y1} V${y2}`;
          mid = { x, y: (y1 + y2) / 2 };
        } else {
          const x1 = from.x + BOX_W;
          const y1 = from.y + boxH / 2;
          const x2 = to.x;
          const y2 = middle + (taker.inputs.length > 1 ? spread(input) : 0);
          const bend = x2 - 22;
          path = y1 === y2 ? `M${x1},${y1} H${x2}` : `M${x1},${y1} H${bend} V${y2} H${x2}`;
          // In the middle of the gap beside the feeder, where neither box covers it.
          mid = { x: x1 + (COLUMN - BOX_W) / 2, y: y1 };
          crosses = true;
        }
        edges.push({ key, path });
        if (!chipped.has(input.buffer)) {
          const buffer = bufferDef(input.buffer);
          // An amount too long for the gap between two boxes sits above its line instead of under the boxes. The most
          // the buffer can hold decides which, so the chip keeps its place while the amount changes.
          const lifted = crosses && chipWidth(amount(buffer, buffer.capacity)) > COLUMN - BOX_W - 4;
          chips.push({ key, ...(lifted ? { x: mid.x, y: from.y - 11 } : mid), ...reading(buffer, false) });
        }
        chipped.add(input.buffer);
      }
    }

    // What reaches the station from elsewhere: a supply from outside the plant, or a buffer filled somewhere else on
    // the map. One is drawn as its own chip; several are summed into one chip that names them when pointed at.
    const outside = outsideOf(taker);
    const beside = besideOf(taker);
    if (outside.length === 1 || (beside && outside.length <= BESIDE)) {
      for (const { input, supply } of outside) {
        const key = `${input.buffer}>${taker.id}`;
        if (beside) {
          const y = middle + (taker.inputs.indexOf(input) - (taker.inputs.length - 1) / 2) * 18;
          const shown = reading(bufferDef(input.buffer), supply);
          edges.push({ key, path: `M${to.x - 58},${y} H${to.x}` });
          // A long amount moves right to stay on the map.
          chips.push({ key, x: Math.max(to.x - 58, chipWidth(shown.text) / 2 + 2), y, ...shown });
        } else {
          // Away from the left edge it comes in from above, clear of the flow from the station's left.
          const x = to.x + BOX_W - 34;
          edges.push({ key, path: `M${x},${to.y - 30} V${to.y}` });
          chips.push({ key, x, y: to.y - 30, ...reading(bufferDef(input.buffer), supply) });
        }
      }
    } else if (outside.length > 1) {
      const readings = outside.map(link => reading(bufferDef(link.input.buffer), link.supply));
      const key = `feeds>${taker.id}`;
      const chip = { key, text: `${outside.length} feeds`, title: `Fed by ${readings.map(item => item.title).join('; ')}`, state: readings.some(item => item.state === 'is-empty') ? 'is-empty' as const : '' as const };
      if (beside) {
        edges.push({ key, path: `M${to.x - 58},${middle} H${to.x}` });
        chips.push({ ...chip, x: Math.max(to.x - 58, chipWidth(chip.text) / 2 + 2), y: middle });
      } else {
        const x = to.x + BOX_W - 34;
        edges.push({ key, path: `M${x},${to.y - 30} V${to.y}` });
        chips.push({ ...chip, x, y: to.y - 30 });
      }
    }
  }
  for (const station of outputs) {
    const from = at.get(station.id)!;
    const buffer = bufferDef(station.output.buffer);
    const key = `${station.id}>${station.output.buffer}`;
    // A station with a rework station under it has its reject line down its left side and the reworked unit coming
    // back up its right, so its chip starts to the right of both, as wide as the most the buffer can hold.
    const below = links.some(link => link.drawn.includes(station) && at.get(link.taker.id)!.x === from.x && at.get(link.taker.id)!.y > from.y);
    const x = below ? from.x + BOX_W / 2 + 30 + chipWidth(amount(buffer, buffer.capacity)) / 2 : from.x + 36;
    edges.push({ key, path: `M${Math.min(x, from.x + BOX_W - 8)},${from.y + boxH} V${from.y + boxH + 9}` });
    chips.push({ key, x, y: from.y + boxH + 18, ...reading(buffer, false) });
  }
  for (const station of def.stations.filter(candidate => def.sinks.includes(candidate.output.buffer))) {
    const from = at.get(station.id)!;
    const y = from.y + boxH / 2;
    const key = `${station.id}>sink`;
    edges.push({ key, path: `M${from.x + BOX_W},${y} H${from.x + BOX_W + 78}` });
    chips.push({ key, x: from.x + BOX_W + 78, y, ...reading(bufferDef(station.output.buffer), false) });
  }

  const areas = blocks.map(block => {
    const mine = placed.filter(item => item.station.area === block.area.id && item.band === block.band);
    const x1 = Math.min(...mine.map(item => at.get(item.station.id)!.x)) - 18;
    const x2 = Math.max(...mine.map(item => at.get(item.station.id)!.x)) + BOX_W + 18;
    const y1 = bandTop[block.band] + 6;
    const y2 = Math.max(...mine.map(item => at.get(item.station.id)!.y)) + boxH + 14 + under;
    return { key: `${block.area.id}-${block.band}`, name: block.continued ? `${block.area.name}, continued` : block.area.name, x1, x2, y1, y2 };
  });

  const pick = (station: StationDef) => (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(station.id);
    }
  };

  return <figure className={area ? 'plant-floor is-shop' : 'plant-floor'} aria-label={name}>
    {/* A shop of a column or two would grow its boxes to the width of the screen, so it is drawn no larger than life. */}
    <svg viewBox={`0 0 ${width} ${height}`} width="100%" style={area ? { maxWidth: width } : undefined} role="group" aria-label={`${name} map`}>
      <defs>
        <marker id="plant-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
          <path d="M0,0 L8,4 L0,8 z" className="plant-arrowhead" />
        </marker>
      </defs>
      {areas.map(({ key, name, x1, x2, y1, y2 }) => <g key={key} className="plant-area">
        <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} rx={8} />
        <text x={x1 + 10} y={y1 + 16}>{name}</text>
      </g>)}
      {edges.map(edge => <path key={edge.key} d={edge.path} className="plant-flow" markerEnd="url(#plant-arrow)" />)}
      {chips.map(({ key, x, y, text, title, state }) => {
        const w = chipWidth(text);
        return <g key={`chip-${key}`} className={state ? `plant-chip ${state}` : 'plant-chip'}>
          <title>{title}</title>
          <rect x={x - w / 2} y={y - 9} width={w} height={18} rx={9} />
          <text x={x} y={y + 4} textAnchor="middle">{text}</text>
        </g>;
      })}
      {placed.map(({ station }) => {
        const { x, y } = at.get(station.id)!;
        const run = sim.stations[station.id];
        const look = STATUS_LOOK[run.status];
        const Icon = look.icon;
        // Shelved and held-back alarms are off the list, so off the map; an alarm that has only returned to normal waits in the list but marks nothing.
        const open = sees(role, 'alarms') ? sim.alarms.filter(alarm => alarm.station === station.id && annunciated(alarm) && alarm.active) : [];
        const urgent = PRIORITIES.find(priority => open.some(alarm => alarm.priority === priority));
        const mark = urgent && PRIORITY_LOOK[urgent];
        return <g key={station.id} role="button" tabIndex={0} aria-pressed={selected === station.id}
          aria-label={`${station.name}: ${statusNames[run.status]}${mark ? `, alarm priority ${mark.number}, ${mark.label.toLowerCase()}` : ''}`}
          className={`plant-station tone-${look.tone}${selected === station.id ? ' is-selected' : ''}`}
          onClick={() => onSelect(station.id)} onKeyDown={pick(station)}>
          <rect x={x} y={y} width={BOX_W} height={boxH} rx={6} />
          <foreignObject x={x + 10} y={y + 7} width={BOX_W - 18} height={twoLines ? 34 : 18}>
            <div className={twoLines ? 'plant-station-name is-two-lines' : 'plant-station-name'}>{station.name}</div>
          </foreignObject>
          <Icon x={x + 9} y={y + boxH - 42} width={16} height={16} className="plant-station-icon" aria-hidden="true" />
          <text x={x + 30} y={y + boxH - 29} className="plant-station-status">{look.label}</text>
          <text x={x + 10} y={y + boxH - 10} className="plant-station-count">{run.made} made{run.madeBad ? ` · ${run.madeBad} bad` : ''}</text>
          {urgent && mark && <g className={`plant-station-alarm priority-${urgent}`} aria-hidden="true">
            <path d={priorityPath(mark.shape, x + BOX_W - 12, y - 4, 10)} />
            <text x={x + BOX_W - 12} y={priorityNumberY(mark.shape, y - 4, 10)} textAnchor="middle" dominantBaseline="central">{mark.number}</text>
          </g>}
        </g>;
      })}
    </svg>
  </figure>;
}
