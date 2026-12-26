/* The plant's drawing: its process flow where the plant gives one, with the station map one click away, and the
 * batches under way beneath either. A plant without a process flow shows its station map alone. */
import { useState } from 'react';
import type { RoleId, Simulation } from '../sim';
import { BatchStrip } from './BatchStrip';
import { FloorMap } from './FloorMap';
import { ProcessFlow } from './ProcessFlow';

type Drawing = 'flow' | 'map';
const DRAWINGS: Readonly<Record<Drawing, { name: string; says: string }>> = {
  flow: { name: 'Process flow', says: 'Every machine, in the order the product meets it. Click one to open its data sheet.' },
  map: { name: 'Station map', says: 'Every station and what waits between them. Click one for its state, controls and checks.' },
};

interface Props {
  sim: Simulation;
  role: RoleId;
  playing: boolean;
  station: string | null;
  machine: string | null;
  onStation: (station: string) => void;
  onMachine: (symbol: string) => void;
}

export function PlantDrawing({ sim, role, playing, station, machine, onStation, onMachine }: Props) {
  const [drawing, setDrawing] = useState<Drawing>('flow');
  const map = <FloorMap sim={sim} role={role} selected={station} onSelect={onStation} />;
  if (!sim.def.flowsheet) return map;
  return <>
    <div className="plant-drawing-head">
      <div className="plant-speed" role="radiogroup" aria-label="Drawing">
        {(['flow', 'map'] as const).map(item => <button key={item} type="button" role="radio" aria-checked={drawing === item}
          onClick={() => setDrawing(item)}>{DRAWINGS[item].name}</button>)}
      </div>
      <p className="plant-muted">{DRAWINGS[drawing].says}</p>
    </div>
    {drawing === 'flow' ? <ProcessFlow sim={sim} playing={playing} selected={machine} onOpen={onMachine} /> : map}
    <BatchStrip sim={sim} />
  </>;
}
