/* The plant's drawing: its process flow where the plant gives one, with the station map one click away and the
 * batches under way beneath either, and the plant overview beside them for a role that may read it. A plant with one
 * drawing and no overview for the role shows its station map alone. On the station map, a level under the plant (a
 * shop's line or a cell) takes the place of the whole floor. */
import type { ReactNode } from 'react';
import type { RoleId, Simulation } from '../sim';
import { BatchStrip } from './BatchStrip';
import { FloorMap } from './FloorMap';
import { Legend } from './Legend';
import { ProcessFlow } from './ProcessFlow';
import { areaWords } from './words';

export type Drawing = 'flow' | 'map' | 'overview';
const DRAWINGS: Readonly<Record<Drawing, { name: string; says: string }>> = {
  flow: { name: 'Process flow', says: 'Every machine, in the order the product meets it. Click one to open its data sheet.' },
  map: { name: 'Station map', says: 'Every station and what waits between them. Click one for its state, controls and checks.' },
  overview: { name: 'Overview', says: 'The shift in figures: output, lost time, what is open and what the plant used.' },
};

/** The drawings a plant has for a role, the first being the one it opens on. */
export const drawingsFor = (sim: Simulation, overview: boolean): Drawing[] =>
  [...(sim.def.flowsheet ? ['flow' as const] : []), 'map' as const, ...(overview ? ['overview' as const] : [])];

interface Props {
  sim: Simulation;
  role: RoleId;
  playing: boolean;
  station: string | null;
  machine: string | null;
  /** The drawing shown, one of `drawings`. */
  drawing: Drawing;
  drawings: Drawing[];
  onDrawing: (drawing: Drawing) => void;
  /** The overview, drawn when it is the one shown. */
  overview: ReactNode;
  /** A level under the plant, drawn in place of the whole floor on the station map. */
  under?: ReactNode;
  onStation: (station: string) => void;
  onMachine: (symbol: string) => void;
}

export function PlantDrawing({ sim, role, playing, station, machine, drawing, drawings, onDrawing, overview, under, onStation, onMachine }: Props) {
  const areas = sim.def.areas.length;
  const map = under ?? <section className="plant-floor-card" aria-label="Plant floor">
    <div className="plant-floor-head">
      <h2>Plant floor <span className="plant-muted">{areas} {areaWords(sim.def).many}, material flowing left to right and on into the band below</span></h2>
      <Legend role={role} />
    </div>
    <FloorMap sim={sim} role={role} selected={station} onSelect={onStation} />
  </section>;
  if (drawings.length === 1) return map;
  return <>
    <div className="plant-drawing-head">
      <div className="plant-speed" role="radiogroup" aria-label="Drawing">
        {drawings.map(item => <button key={item} type="button" role="radio" aria-checked={drawing === item}
          onClick={() => onDrawing(item)}>{DRAWINGS[item].name}</button>)}
      </div>
      <p className="plant-muted">{DRAWINGS[drawing].says}</p>
    </div>
    {drawing === 'overview' ? overview : drawing === 'flow' ? <ProcessFlow sim={sim} playing={playing} selected={machine} onOpen={onMachine} /> : map}
    {drawing !== 'overview' && sim.def.flowsheet && <BatchStrip sim={sim} />}
  </>;
}
