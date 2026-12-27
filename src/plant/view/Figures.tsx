/* The shift so far, beside the floor map so it stays in view: OEE and its three factors, output against plan, each
 * shop's availability, and where the lost time went, each bar with its name and minutes written beside it. */
import { plantFigures, shopFigures, statusNames, type Simulation } from '../sim';
import { clockAt, percent, span } from './words';

/** The longest stops shown; the rest are in each station's panel. */
const LOST_SHOWN = 3;

export function Figures({ sim }: { sim: Simulation }) {
  const figures = plantFigures(sim);
  const shops = shopFigures(sim);
  const lost = figures.downtime.slice(0, LOST_SHOWN);
  const longest = Math.max(1, ...lost.map(item => item.seconds));
  const units = sim.def.product.units;
  const factors: Array<{ label: string; value: string; note: string }> = [
    { label: 'Availability', value: percent(figures.availability), note: `${span(figures.downSeconds)} down` },
    { label: 'Performance', value: percent(figures.performance), note: `${sim.def.idealCycleSeconds} s ideal cycle` },
    { label: 'Quality', value: percent(figures.quality), note: `${figures.firstPass} right first time` },
  ];
  const tiles: Array<{ label: string; value: string; note: string }> = [
    { label: `${units[0].toUpperCase()}${units.slice(1)} made`, value: String(figures.finished), note: `${figures.target} planned by now` },
    { label: 'Per hour', value: String(Math.round(figures.perHour)), note: `plan ${Math.round(figures.targetPerHour)}` },
    { label: 'Mean repair', value: figures.meanRepairMinutes === null ? 'None yet' : `${Math.round(figures.meanRepairMinutes)} min`, note: `${figures.repairs} ${figures.repairs === 1 ? 'repair' : 'repairs'}, stop to restart` },
  ];
  return <section className="plant-panel plant-figures" aria-labelledby="plant-figures-title">
    <h2 id="plant-figures-title">Shift so far <span className="plant-muted">{clockAt(sim, 0)} to {clockAt(sim)}</span></h2>
    <div className="plant-oee">
      <div className="plant-hero">
        <p className="plant-tile-label">OEE</p>
        <p className="plant-hero-value">{percent(figures.oee)}</p>
        <p className="plant-tile-note">availability × performance × quality</p>
      </div>
      <dl className="plant-factors">{factors.map(tile => <div key={tile.label} className="plant-tile">
        <dt className="plant-tile-label">{tile.label}</dt>
        <dd className="plant-tile-value">{tile.value}</dd>
        <dd className="plant-tile-note">{tile.note}</dd>
      </div>)}</dl>
    </div>
    <dl className="plant-tiles">{tiles.map(tile => <div key={tile.label} className="plant-tile">
      <dt className="plant-tile-label">{tile.label}</dt>
      <dd className="plant-tile-value">{tile.value}</dd>
      <dd className="plant-tile-note">{tile.note}</dd>
    </div>)}</dl>
    <div className="plant-shops">
      <h3>Each shop's availability</h3>
      <ul>{shops.map(shop => <li key={shop.area} aria-label={`${shop.name}: ${percent(shop.availability)} available${shop.stopped ? `, ${shop.stopped} stopped` : ''}${shop.waiting ? `, ${shop.waiting} waiting` : ''}`}>
        <span className="plant-shop-name" aria-hidden="true">{shop.name}</span>
        <svg viewBox="0 0 100 8" preserveAspectRatio="none" className="plant-shop-bar" aria-hidden="true">
          <rect x={0} y={1} width={100} height={6} rx={3} className="plant-shop-track" />
          <rect x={0} y={1} width={Math.max(2, shop.availability * 100)} height={6} rx={3} className={shop.stopped ? 'plant-shop-fill is-stopped' : 'plant-shop-fill'} />
        </svg>
        <span className="plant-shop-value" aria-hidden="true">{percent(shop.availability)}</span>
      </li>)}</ul>
    </div>
    <div className="plant-lost">
      <h3>Where the time went</h3>
      {lost.length === 0 ? <p className="plant-muted">No station has stopped yet.</p>
        : <ul>{lost.map(item => <li key={`${item.station}-${item.status}`}>
          <span className="plant-lost-name">{item.name}, {statusNames[item.status]}</span>
          <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="plant-lost-bar" aria-hidden="true">
            <rect x={0} y={1} width={Math.max(2, (item.seconds / longest) * 100)} height={8} rx={2}><title>{`${item.name}, ${statusNames[item.status]}: ${span(item.seconds)}`}</title></rect>
          </svg>
          <span className="plant-lost-value">{span(item.seconds)}</span>
        </li>)}</ul>}
    </div>
  </section>;
}
