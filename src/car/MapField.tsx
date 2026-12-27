import { memo, useId, useMemo, type ReactNode } from 'react';
import { figures, linear, percent, roundStep, ticks, whole, type Display } from './charts';
import type { EngineSpec } from './design';
import { fullLoadCurve, fullLoadTorque, readMap, type EngineMap, type MapReading } from './engineSim';

/* The efficiency map as the Engine step and the Fuel on drive cycles step both draw it: its scales, its coloured field
 * under the full-load line, the best point and the legend. Each step draws what it adds over the field. */

/** Fuel-per-kWh classes of the map, from the least fuel: the sequential blue ramp, darkest for the best. */
const HEAT = ['#0e3d7e', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7', '#cce3fd'];

/** Where each class of the map ends, in g/kWh. The first holds the best point with a little room round it, on a round
 * figure, and is the island the Engine step asks a person to find; the rest widen as fuel use climbs toward light load. */
export function fuelClasses(best: MapReading): number[] {
  const island = Math.ceil(best.bsfcGKwh / 5) * 5 + 5;
  return [0, 10, 25, 45, 95, 195].map(above => island + above);
}

interface Band { from: number; to: number; runs: { from: number; to: number; level: number }[] }

/** The map as columns of colour: each column is one stretch of speed, cut where the class changes on the way up. */
function heatBands(engine: EngineSpec, map: EngineMap, classes: readonly number[], topNm: number): Band[] {
  const first = map.columns[0]!.rpm, last = map.columns[map.columns.length - 1]!.rpm;
  const bands: Band[] = [];
  for (let from = first; from < last; from += 125) {
    const to = Math.min(from + 125, last), rpm = (from + to) / 2;
    const full = fullLoadTorque(map, rpm);
    const runs: Band['runs'] = [];
    for (let low = 0; low < topNm; low += 2) {
      // What lies above the full-load line is clipped away, so it takes the colour of the line under it.
      const fuel = readMap(engine, map, rpm, Math.min(low + 1, full))!.bsfcGKwh;
      const found = classes.findIndex(limit => fuel <= limit);
      const level = found < 0 ? classes.length : found;
      const before = runs[runs.length - 1];
      if (before?.level === level) before.to = low + 2;
      else runs.push({ from: low, to: low + 2, level });
    }
    bands.push({ from, to, runs });
  }
  return bands;
}

interface MapGeometry { width: number; height: number; left: number; right: number; upper: number; lower: number; firstRpm: number; lastRpm: number; topNm: number }
const mapScales = (g: MapGeometry) => ({ x: linear(g.firstRpm, g.lastRpm, g.left, g.width - g.right), y: linear(0, g.topNm, g.lower, g.upper) });

/** The coloured field of the map. It is drawn once for a width: what moves over it draws nothing here again. */
const HeatField = memo(function HeatField({ bands, geometry, clip }: { bands: Band[]; geometry: MapGeometry; clip: string }) {
  const { x, y } = mapScales(geometry);
  return <g clipPath={`url(#${clip})`} shapeRendering="crispEdges">
    {bands.flatMap(band => band.runs.map(run => <rect key={`${band.from}/${run.from}`} x={x(band.from)} y={y(run.to)}
      width={x(band.to) - x(band.from) + 0.5} height={y(run.from) - y(run.to) + 0.5} fill={HEAT[run.level]} />))}
  </g>;
});

/** Where the map is drawn at this width: its scales, and the engine speed and torque a point on the screen stands for. */
export interface MapFrame {
  geometry: MapGeometry;
  x: (rpm: number) => number;
  y: (torqueNm: number) => number;
  /** The engine speed and torque under a pointer at these coordinates within the drawing. */
  at: (px: number, py: number) => { rpm: number; torqueNm: number };
  bands: Band[];
  /** The full-load line as the points of a path. */
  line: string[];
  /** The torque axis's step, in the unit on screen. */
  step: number;
}

export function useMapFrame(engine: EngineSpec, map: EngineMap, width: number, classes: readonly number[], shown: Display): MapFrame {
  const curve = useMemo(() => fullLoadCurve(map), [map]);
  const highest = shown.torque.number(Math.max(...curve.map(item => item.torqueNm)));
  const step = roundStep(highest, 8);
  // The axis is laid out in the unit on screen and the field under it in the model's.
  const topNm = shown.torque.model(Math.ceil(highest / step) * step);
  const geometry: MapGeometry = useMemo(() => ({
    width, height: width < 420 ? 280 : 340, left: 40, right: 14, upper: 14, lower: (width < 420 ? 280 : 340) - 26,
    firstRpm: curve[0]!.rpm, lastRpm: curve[curve.length - 1]!.rpm, topNm,
  }), [width, curve, topNm]);
  const bands = useMemo(() => heatBands(engine, map, classes, topNm), [engine, map, classes, topNm]);
  // One frame for as long as the drawing does not change, so what is drawn from it alone need not be drawn again.
  return useMemo(() => {
    const { x, y } = mapScales(geometry);
    const { left, right, upper, lower, firstRpm, lastRpm } = geometry;
    return {
      geometry, x, y, bands, step,
      at: (px: number, py: number) => ({
        rpm: firstRpm + (px - left) / (geometry.width - right - left) * (lastRpm - firstRpm),
        torqueNm: (lower - py) / (lower - upper) * geometry.topNm,
      }),
      line: curve.map(item => `${x(item.rpm).toFixed(1)} ${y(item.torqueNm).toFixed(1)}`),
    };
  }, [geometry, bands, step, curve]);
}

/** The map's drawing with what a step adds over its field. */
export function MapField({ frame, best, shown, label, children }: { frame: MapFrame; best: MapReading; shown: Display; label: string; children: ReactNode }) {
  const clip = useId().replace(/:/g, '');
  const { geometry, x, y, line, step } = frame;
  const { width, height, left, right, lower } = geometry;
  return <svg className="car-lab-map" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
    <defs><clipPath id={clip}><path d={`M ${x(geometry.firstRpm)} ${lower} L ${line.join(' L ')} L ${x(geometry.lastRpm)} ${lower} Z`} /></clipPath></defs>
    {ticks(0, shown.torque.number(geometry.topNm), step).map(value => <g key={value}>
      <line className="car-lab-grid" x1={left} x2={width - right} y1={y(shown.torque.model(value))} y2={y(shown.torque.model(value))} />
      <text x={left - 6} y={y(shown.torque.model(value)) + 4} textAnchor="end">{figures(value)}</text>
    </g>)}
    {ticks(geometry.firstRpm, geometry.lastRpm, width < 420 ? 2000 : 1000).map(value => <text key={value} x={x(value)} y={lower + 16} textAnchor="middle">{whole(value)}</text>)}
    <HeatField bands={frame.bands} geometry={geometry} clip={clip} />
    <path className="car-lab-full-load" d={`M ${line.join(' L ')}`} />
    <circle className="car-lab-best" cx={x(best.rpm)} cy={y(best.torqueNm)} r={4} />
    {/* The line climbs to the right of the best point, so its label sits to the left, over the clear side. */}
    <text className="car-lab-direct" x={x(best.rpm) + 6} y={y(best.torqueNm) - 10} textAnchor="end">best {percent(best.brakeEfficiency)}</text>
    {children}
  </svg>;
}

/** The map's legend: each class of fuel for each kWh by its colour, then what a step draws over the field. */
export function MapScale({ classes, children }: { classes: readonly number[]; children: ReactNode }) {
  const names = [`up to ${classes[0]}`, ...classes.slice(1).map((limit, index) => `${classes[index]} to ${limit}`), `over ${classes[classes.length - 1]}`];
  return <ul className="car-lab-scale" aria-label="Fuel for each kWh, by color">
    {names.map((name, level) => <li key={name}><span style={{ background: HEAT[level] }} />{name}</li>)}
    <li className="car-lab-quiet">g/kWh; darker is less fuel for the same work</li>
    <li><span className="is-line" />full-load line</li>
    <li><span className="is-best" />best point</li>
    {children}
  </ul>;
}
