/* The levels a person looks at the plant through, after ISA-101's display hierarchy: the whole plant, one shop's line,
 * one cell and the work order at it. The bar names each level and marks the open one. */
import type { Simulation } from '../sim';

export type Level = 'plant' | 'shop' | 'cell' | 'repair';

interface BarProps {
  sim: Simulation;
  level: Level;
  /** The picked station: its shop and its cell are the levels under the plant. */
  station: string | null;
  /** The name of the picked station's work order level, for a role that sees work orders and a station that has one. */
  repair?: string;
  onLevel: (level: Level) => void;
}

export function LevelBar({ sim, level, station, repair, onLevel }: BarProps) {
  const picked = station ? sim.def.stations.find(candidate => candidate.id === station) : undefined;
  const shop = picked ? sim.def.areas.find(area => area.id === picked.area) : undefined;
  const items: Array<{ level: Level; name: string }> = [
    { level: 'plant', name: 'Plant' },
    ...(picked && shop ? [{ level: 'shop' as const, name: shop.name }, { level: 'cell' as const, name: picked.name }] : []),
    ...(picked && repair ? [{ level: 'repair' as const, name: repair }] : []),
  ];
  return <nav className="plant-levels" aria-label="Plant levels">
    <ol>{items.map((item, index) => <li key={item.level}>
      <button type="button" aria-current={level === item.level ? 'page' : undefined} onClick={() => onLevel(item.level)}>
        <span className="plant-level-number" aria-hidden="true">{index + 1}</span>{item.name}
      </button>
    </li>)}</ol>
    {!picked && <p className="plant-muted">Click a station on the map, then its shop or its name here, to look at its line or its cell.</p>}
  </nav>;
}
