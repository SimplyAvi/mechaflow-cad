/* The plant as a process flow drawing: every machine that has a data sheet as a symbol where the plant put it, with
 * its stack light, the level of what it holds, and the lines between them moving while material moves. It follows
 * high-performance HMI practice: grey while normal, an outline in colour only for a machine that is stopped, waits for
 * a person or warns, and never colour alone, since the lit lamp's place, the outline and the words say it too. A
 * machine is picked by clicking it or pressing Enter on it, which opens its data sheet. */
import type { KeyboardEvent } from 'react';
import { TriangleAlert, UserRound } from 'lucide-react';
import {
  batchNow, carrying, contents, flowing, stackLight, type Contents, type DataSheet, type FlowSymbol, type PlantDefinition, type Simulation,
  type StackLight,
} from '../sim';
import { LAMP_MEANS, LAMP_WORDS, MachineShape, StackLamp } from './shapes';
import { percent } from './words';
import './flow.css';

interface Props {
  sim: Simulation;
  /** Whether the shift's clock runs: the lines that carry something move only then. */
  playing: boolean;
  selected: string | null;
  onOpen: (symbol: string) => void;
}

export const sheetOf = (def: PlantDefinition, symbol: FlowSymbol): DataSheet => def.machines!.find(machine => machine.tag === symbol.sheet)!;

/** A symbol's name in words: its own tag where its data sheet covers several machines, and for a stretch of
 * conveyor what that stretch is. */
export function symbolName(def: PlantDefinition, symbol: FlowSymbol): string {
  const sheet = sheetOf(def, symbol);
  if (symbol.tag) return `${symbol.tag}${symbol.note ? ` ${symbol.note}` : ''} (${sheet.name})`;
  const buffer = symbol.shape === 'conveyor' ? def.buffers.find(candidate => candidate.id === symbol.buffer) : undefined;
  return buffer ? `${sheet.tag} ${buffer.name}` : `${sheet.tag} ${sheet.name}`;
}

/** The shapes that show how full they are. */
const HOLDS: ReadonlySet<FlowSymbol['shape']> = new Set(['tank', 'vessel', 'utility', 'conveyor']);
export const shows = (symbol: FlowSymbol, held: Contents | null): held is Contents => held !== null && HOLDS.has(symbol.shape);

/** What a symbol says to someone who cannot see it: its name, its light in words, and how full it is. */
export const symbolSays = (def: PlantDefinition, symbol: FlowSymbol, light: StackLight, held: Contents | null): string =>
  `${symbolName(def, symbol)}: ${light.says}${shows(symbol, held) && symbol.shape !== 'conveyor' ? `, ${percent(held.fill)} full` : ''}`;

/** A machine's outline: in colour for stopped and for waiting on a person, amber for a maintenance warning, dashed
 * for one that waits for material or room, and plain grey otherwise. */
type Tone = 'red' | 'blue' | 'warned' | 'waiting' | 'normal';
const toneOf = (sim: Simulation, symbol: FlowSymbol, light: StackLight): Tone => {
  if (light.lamp === 'red' || light.lamp === 'blue') return light.lamp;
  if (light.lamp !== 'amber') return 'normal';
  const warned = sim.alarms.some(alarm => alarm.active && alarm.kind === 'warning' && (symbol.stations ?? []).includes(alarm.station));
  return warned ? 'warned' : 'waiting';
};

const LAMP_UNIT = 4;
/** Where a symbol's stack light stands: in its top right corner, beside a pump, over a conveyor that runs across and
 * to the right of one that runs down. */
function lampAt(symbol: FlowSymbol): { x: number; y: number } {
  if (symbol.shape === 'pump') return { x: symbol.x + symbol.w - 2, y: symbol.y - 9 };
  if (symbol.shape === 'conveyor') {
    return symbol.w >= symbol.h ? { x: symbol.x + symbol.w / 2 - LAMP_UNIT * 0.75, y: symbol.y - 4 * LAMP_UNIT - 2 } : { x: symbol.x + symbol.w + 2, y: symbol.y };
  }
  return { x: symbol.x + symbol.w - LAMP_UNIT * 1.5 - 3.5, y: symbol.y + 3.5 };
}

const LINE = 11;
function labelAt(symbol: FlowSymbol): { x: number; y: number; anchor: 'start' | 'middle' | 'end' } | null {
  switch (symbol.label ?? 'below') {
    case 'none': return null;
    case 'above': return { x: symbol.x + symbol.w / 2, y: symbol.y - 5, anchor: 'middle' };
    case 'left': return { x: symbol.x - 6, y: symbol.y + symbol.h / 2, anchor: 'end' };
    case 'right': return { x: symbol.x + symbol.w + 6, y: symbol.y + symbol.h / 2, anchor: 'start' };
    case 'below': return { x: symbol.x + symbol.w / 2, y: symbol.y + symbol.h + 14, anchor: 'middle' };
  }
}

/** The lines under a symbol's tag: the batch and the phase it has reached, for the vessel its one station makes a batch
 * in, and otherwise the symbol's own note. */
function notesOf(sim: Simulation, symbol: FlowSymbol): string[] {
  const now = symbol.stations?.length === 1 && symbol.buffer !== undefined ? batchNow(sim, symbol.stations[0]) : null;
  if (now?.batch && now.phase && now.station.output.buffer === symbol.buffer) return [`Batch ${now.batch.number}, phase ${now.index} of ${now.of}`, now.phase.name];
  return symbol.note ? [symbol.note] : [];
}

export function ProcessFlow({ sim, playing, selected, onOpen }: Props) {
  const def = sim.def;
  const drawing = def.flowsheet!;
  const areaName = (id: string) => def.areas.find(area => area.id === id)!.name;
  const pick = (symbol: FlowSymbol) => (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onOpen(symbol.id);
    }
  };

  return <figure className="plant-floor plant-flowsheet" aria-label={`${def.name} process flow`}>
    <div className="plant-flow-scroll">
      <svg viewBox={`0 0 ${drawing.width} ${drawing.height}`} width="100%" role="group" aria-label={`${def.name} process flow drawing`}
        className={playing ? 'is-playing' : undefined}>
        <defs>
          <marker id="plant-flow-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto-start-reverse">
            <path d="M0,0.5 L8,4 L0,7.5 z" className="plant-arrowhead" />
          </marker>
        </defs>
        {drawing.sections.map(section => <g key={section.area} className="plant-area plant-flow-section">
          <rect x={section.x} y={section.y} width={section.w} height={section.h} rx={6} />
          <text x={section.x + 8} y={section.y + 14}>{areaName(section.area)}</text>
        </g>)}

        {drawing.pipes.map(pipe => {
          const moving = pipe.carries.some(link => flowing(sim, link));
          return <polyline key={pipe.id} points={pipe.points.map(point => point.join(',')).join(' ')} markerEnd="url(#plant-flow-arrow)"
            className={moving ? 'plant-pipe is-moving' : 'plant-pipe'} data-pipe={pipe.id} />;
        })}

        {drawing.symbols.map(symbol => {
          const light = stackLight(sim, symbol);
          const held = contents(sim, symbol);
          const tone = toneOf(sim, symbol, light);
          const full = shows(symbol, held);
          const label = labelAt(symbol);
          const lamp = lampAt(symbol);
          const notes = symbol.label === 'above' ? [] : notesOf(sim, symbol);
          const running = symbol.shape === 'conveyor' && symbol.buffer !== undefined && carrying(sim, symbol.buffer);
          const Badge = tone === 'red' ? TriangleAlert : tone === 'blue' ? UserRound : null;
          return <g key={symbol.id} role="button" tabIndex={0} aria-pressed={selected === symbol.id} aria-label={symbolSays(def, symbol, light, held)}
            data-symbol={symbol.id} data-lamp={light.lamp ?? 'dark'}
            className={`plant-flowsymbol is-${tone}${selected === symbol.id ? ' is-selected' : ''}${running ? ' is-running' : ''}`}
            onClick={() => onOpen(symbol.id)} onKeyDown={pick(symbol)}>
            <title>{`${symbolName(def, symbol)}: ${light.lamp ? `${LAMP_WORDS[light.lamp].toLowerCase()} light, ` : ''}${light.says}`}</title>
            <rect className="plant-flowsymbol-ring" x={symbol.x - 3} y={symbol.y - 3} width={symbol.w + 6} height={symbol.h + 6} rx={5} />
            <g transform={`translate(${symbol.x},${symbol.y})`}>
              <MachineShape shape={symbol.shape} w={symbol.w} h={symbol.h} fill={full ? held.fill : 0} arriving={full ? held.arrivingFill : 0} />
              {full && symbol.shape !== 'conveyor' && <text className="plant-flowsymbol-level" textAnchor="middle" x={symbol.w / 2}
                y={symbol.shape === 'vessel' ? symbol.h - 8 : symbol.shape === 'utility' ? symbol.h - 14 : Math.max(symbol.h / 2 + 8, 32)}>{percent(held.fill)}</text>}
            </g>
            <StackLamp x={lamp.x} y={lamp.y} lamp={light.lamp} unit={LAMP_UNIT} />
            {Badge && <g className="plant-flowsymbol-badge" aria-hidden="true">
              <circle cx={symbol.x + 1} cy={symbol.y + 1} r={7.5} />
              <Badge x={symbol.x - 4} y={symbol.y - 4} width={10} height={10} />
            </g>}
            {label && <text className="plant-flowsymbol-tag" x={label.x} y={label.y} textAnchor={label.anchor}>{symbol.tag ?? symbol.sheet}</text>}
            {label && notes.map((note, index) => <text key={note} className="plant-flowsymbol-note" x={label.x} y={label.y + LINE * (index + 1)}
              textAnchor={label.anchor}>{note}</text>)}
          </g>;
        })}

        {(drawing.outlets ?? []).map(outlet => {
          // A unit that leaves the plant is no longer in any buffer, so the count is the simulation's own.
          const count = sim.finished.length;
          const word = count === 1 ? def.product.unit : def.product.units;
          return <g key={outlet.sink} className="plant-outlet" role="img" aria-label={`${count} ${word} finished`}>
            <path d={`M${outlet.x - 10},${outlet.y} H${outlet.x + 10}`} className="plant-pipe" markerEnd="url(#plant-flow-arrow)" />
            <text className="plant-outlet-count" x={outlet.x} y={outlet.y - 7} textAnchor="middle">{count}</text>
            <text className="plant-flowsymbol-note" x={outlet.x} y={outlet.y + 14} textAnchor="middle">{word}</text>
          </g>;
        })}
      </svg>
    </div>
    <ul className="plant-legend" aria-label="How to read the drawing">
      <li className="plant-legend-lamps">
        <svg viewBox="0 0 7 16" width="9" height="20" aria-hidden="true"><StackLamp x={0.5} y={1} lamp={null} unit={LAMP_UNIT} /></svg>
        <span>Stack light, top to bottom: {(['red', 'blue', 'amber', 'green'] as const).map((lamp, index) => <span key={lamp}>
          {index > 0 && ', '}<i className={`plant-legend-dot lamp-${lamp}`} aria-hidden="true" /><strong>{LAMP_WORDS[lamp].toLowerCase()}</strong> {LAMP_MEANS[lamp]}
        </span>)}.</span>
      </li>
      <li><i className="plant-legend-swatch is-level" aria-hidden="true" />Grey fill: what a tank holds.</li>
      <li><i className="plant-legend-swatch is-arriving" aria-hidden="true" />Lighter, dashed: pumped in and not yet released.</li>
      <li><i className="plant-legend-line" aria-hidden="true" />Dashed line: material moving.</li>
    </ul>
  </figure>;
}
