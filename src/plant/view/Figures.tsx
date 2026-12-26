/* The shift's figures as a plant reads them: OEE and its three factors, output against plan, and where the lost
 * time went, ranked, each bar with its station, reason and minutes written beside it. */
import { plantFigures, statusNames, type Simulation } from '../sim';
import { percent, span } from './words';

export function Figures({ sim }: { sim: Simulation }) {
  const figures = plantFigures(sim);
  const lost = figures.downtime.slice(0, 5);
  const longest = Math.max(1, ...lost.map(item => item.seconds));
  const units = sim.def.product.units;
  const tiles: Array<{ label: string; value: string; note: string }> = [
    { label: 'Availability', value: percent(figures.availability), note: `${span(figures.downSeconds)} with the line down` },
    { label: 'Performance', value: percent(figures.performance), note: `against a ${sim.def.idealCycleSeconds} s ideal cycle` },
    { label: 'Quality', value: percent(figures.quality), note: `${figures.firstPass} right first time, ${figures.good - figures.firstPass} reworked` },
    { label: `${units[0].toUpperCase()}${units.slice(1)} made`, value: String(figures.finished), note: `${figures.target} planned by now` },
    { label: 'Per hour', value: String(Math.round(figures.perHour)), note: `plan ${Math.round(figures.targetPerHour)}` },
    { label: 'Mean repair', value: figures.meanRepairMinutes === null ? 'None yet' : `${Math.round(figures.meanRepairMinutes)} min`, note: `${figures.repairs} ${figures.repairs === 1 ? 'repair' : 'repairs'}, stop to restart` },
  ];
  return <section className="plant-figures" aria-labelledby="plant-figures-title">
    <h2 id="plant-figures-title" className="plant-visually-hidden">Shift figures</h2>
    <div className="plant-hero">
      <p className="plant-tile-label">OEE</p>
      <p className="plant-hero-value">{percent(figures.oee)}</p>
      <p className="plant-tile-note">availability × performance × quality</p>
    </div>
    <dl className="plant-tiles">{tiles.map(tile => <div key={tile.label} className="plant-tile">
      <dt className="plant-tile-label">{tile.label}</dt>
      <dd className="plant-tile-value">{tile.value}</dd>
      <dd className="plant-tile-note">{tile.note}</dd>
    </div>)}</dl>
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
