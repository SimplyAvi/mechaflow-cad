/* A shop's level: only that shop's stations, laid out as its line, and in words how a stop spreads along it. */
import { sees, shopFigures, type RoleId, type Simulation } from '../sim';
import { FloorMap } from './FloorMap';
import { Legend } from './Legend';
import { spreadWords } from './levels';
import { percent } from './words';

interface ShopProps {
  sim: Simulation;
  role: RoleId;
  area: string;
  selected: string | null;
  onSelect: (station: string) => void;
  /** Under a cell, the line is there for where the stop sits and how it spreads, so it leaves out its key. */
  compact?: boolean;
}

export function ShopLevel({ sim, role, area, selected, onSelect, compact = false }: ShopProps) {
  const shop = sim.def.areas.find(item => item.id === area)!;
  // Availability is a shift figure, so only the roles that see figures read it here.
  const figures = sees(role, 'figures') ? shopFigures(sim).find(item => item.area === area) : undefined;
  const count = sim.def.stations.filter(station => station.area === area).length;
  return <section className={compact ? 'plant-floor-card plant-shop is-compact' : 'plant-floor-card plant-shop'} aria-label={`${shop.name} line`}>
    <div className="plant-floor-head">
      <h2>{shop.name} line <span className="plant-muted">Level 2 · {count} stations, material flowing left to right{figures && ` · ${percent(figures.availability)} available this shift`}</span></h2>
      {!compact && <Legend role={role} />}
    </div>
    {!compact && <p className="plant-shop-does">{shop.does} Click a station to open its cell.</p>}
    <FloorMap sim={sim} role={role} selected={selected} onSelect={onSelect} area={area} />
    <section className="plant-spread" aria-label="How a stop spreads">
      <h3>How a stop spreads along the line</h3>
      <ul>{spreadWords(sim, area).map((line, index) => <li key={index}>{line}</li>)}</ul>
    </section>
  </section>;
}
