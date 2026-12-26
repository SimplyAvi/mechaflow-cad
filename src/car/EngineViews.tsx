import { memo, useDeferredValue, useId, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { useUnits } from '../units/UnitsContext';
import { fromStored, toStored, type Quantity, type Units } from '../units/units';
import { valveEvents, type EngineSpec } from './design';
import { bestPoint, fullLoadCurve, fullLoadTorque, peak, percentShares, readMap, type CycleResult, type EngineMap, type MapReading } from './engineSim';
import { cycleFor, type MapProgress } from './engineStore';
import { Figure } from './Figure';

/* Figures as they read on screen. */

const whole = (value: number): string => Math.round(value).toLocaleString('en-US');
const fixed = (value: number, digits: number): string => value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const figures = (value: number, digits = 3): string => value.toLocaleString('en-US', { maximumSignificantDigits: digits });
export const rpmText = (rpm: number): string => `${whole(rpm)} rpm`;
export const percent = (share: number, digits = 1): string => `${fixed(share * 100, digits)} %`;
/** Spark timing in words. The model counts degrees after top dead center, so a spark before it is negative there. */
const sparkText = (deg: number): string => {
  const whole = Math.round(deg);
  return whole === 0 ? 'at top dead center' : `${Math.abs(whole)}° ${whole > 0 ? 'after' : 'before'} top dead center`;
};

/** One of the model's quantities as these views show it: in one unit whatever its size, so a chart's scale and the
 * figures beside it agree. Each takes the figure in the model's own unit. */
interface Shown {
  unit: string;
  /** "151 N·m". */
  text: (value: number, digits?: number) => string;
  /** "151.5", for a table column headed with the unit. */
  figure: (value: number, digits?: number) => string;
  /** The number a chart plots. */
  number: (value: number) => number;
  /** A number on a chart's scale, back in the model's unit. */
  model: (shown: number) => number;
}

interface Display { torque: Shown; pressure: Shown; volume: Shown; fuel: Shown; power: Shown; temperature: (kelvin: number) => string }

/** How this unit system shows what the engine model works out. */
export function display(units: Units): Display {
  const us = units.system === 'us';
  // `perModel` is how many of the unit the project stores the quantity in make one of the model's.
  const of = (quantity: Quantity, unit: string, perModel: number, each = ''): Shown => ({
    unit: `${unit}${each}`,
    text: (value, digits) => `${units.text(quantity, value * perModel, { unit, digits })}${each}`,
    figure: (value, digits) => units.figure(quantity, value * perModel, { unit, digits }),
    number: value => fromStored(quantity, value * perModel, unit),
    model: shown => toStored(quantity, shown, unit) / perModel,
  });
  return {
    torque: of('torque', us ? 'lbf·ft' : 'N·m', 1),
    // The model works in bar, a tenth of the megapascal stress is stored in.
    pressure: of('stress', us ? 'psi' : 'bar', 0.1),
    // The model's cubic centimeter is 1,000 of the cubic millimeters volume is stored in.
    volume: of('volume', us ? 'in³' : 'cm³', 1000),
    // Fuel flow is a volume each hour, and a liter is a million cubic millimeters.
    fuel: of('volume', us ? 'gal' : 'L', 1e6, '/h'),
    // The model works in kilowatts and power is stored in watts.
    power: of('power', 'kW', 1000),
    temperature: kelvin => units.text('temperature', kelvin - 273.15),
  };
}

/* What every chart here is drawn with. */

const linear = (from: number, to: number, start: number, end: number) => (value: number): number => start + (value - from) / (to - from) * (end - start);
const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** A round step that splits `span` into about `about` parts: 1, 2, 2.5 or 5 times a power of ten. */
function roundStep(span: number, about: number): number {
  const raw = span / about, power = 10 ** Math.floor(Math.log10(raw)), lead = raw / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 2.5 ? 2.5 : lead <= 5 ? 5 : 10) * power;
}
const ticks = (low: number, high: number, step: number): number[] => {
  const list: number[] = [];
  for (let value = Math.ceil(low / step - 1e-9) * step; value <= high + step * 1e-9; value += step) list.push(Number(value.toPrecision(12)));
  return list;
};
/** 1, 2 and 5 in each power of ten between two values, for an axis that is read in ratios. */
const ratioTicks = (low: number, high: number): number[] => {
  const list: number[] = [];
  for (let power = Math.floor(Math.log10(low)); power <= Math.ceil(Math.log10(high)); power++) {
    for (const lead of [1, 2, 5]) if (lead * 10 ** power >= low && lead * 10 ** power <= high) list.push(lead * 10 ** power);
  }
  return list;
};

/** The width an element is given, so a chart is drawn one unit to the pixel and its lettering keeps its size in a narrow window. */
function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(520);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const measure = (): void => {
      const measured = Math.round(element.getBoundingClientRect().width);
      if (measured > 0) setWidth(measured);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

const Simulated = () => <span className="car-lab-badge">simulated</span>;

function Card({ name, hint, children }: { name: string; hint: string; children: ReactNode }) {
  const id = useId();
  return <section className="car-lab-card" aria-labelledby={id}>
    <header><h4 id={id}>{name}</h4><Simulated /></header>
    <p className="car-lab-quiet">{hint}</p>
    {children}
  </section>;
}

function Reading({ label, items }: { label: string; items: readonly (readonly [string, string, string?])[] }) {
  return <dl className="car-lab-reading" aria-label={label} aria-live="polite">
    {items.map(([name, value, note]) => <div key={name}>
      <dt>{name}</dt>
      <dd>{value}{note && <span>{note}</span>}</dd>
    </div>)}
  </dl>;
}

/* Curves and the efficiency map. */

interface LineChartProps {
  name: string;
  title: string;
  width: number;
  xs: readonly number[];
  ys: readonly number[];
  /** The speeds named under the plot, or none where the chart below carries them. */
  xTicks: readonly number[] | null;
  peak: { index: number; label: string };
  cursor: number;
  onCursor: (index: number) => void;
}

/** One figure against engine speed at full load, with its peak named and the speed being read marked. */
function LineChart({ name, title, width, xs, ys, xTicks, peak: top, cursor, onCursor }: LineChartProps) {
  const height = xTicks ? 196 : 176;
  const left = 40, right = 14, upper = 26, lower = height - (xTicks ? 26 : 6);
  const lowest = Math.min(...ys), highest = Math.max(...ys);
  // A curve that stays in the upper half of its range is read from a floor near its lowest point, not from zero.
  const from = lowest > 0.45 * highest ? lowest : 0;
  const step = roundStep(highest - from, 4);
  const floor = Math.floor(from / step) * step, ceiling = Math.ceil(highest / step) * step;
  const x = linear(xs[0]!, xs[xs.length - 1]!, left, width - right);
  const y = linear(floor, ceiling, lower, upper);
  const peakX = x(xs[top.index]!), peakY = y(ys[top.index]!);
  const pick = (event: PointerEvent<SVGRectElement>): void => {
    const at = event.clientX - event.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
    onCursor(xs.reduce((nearest, value, index) => (Math.abs(x(value) - at) < Math.abs(x(xs[nearest]!) - at) ? index : nearest), 0));
  };
  return <div className="car-lab-chart">
    <p className="car-lab-chart-title">{title}</p>
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={name}>
      {ticks(floor, ceiling, step).map(value => <g key={value}>
        <line className="car-lab-grid" x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
        <text x={left - 6} y={y(value) + 4} textAnchor="end">{figures(value)}</text>
      </g>)}
      {xTicks?.map(value => <text key={value} x={x(value)} y={lower + 16} textAnchor="middle">{whole(value)}</text>)}
      <line className="car-lab-redline" x1={width - right} x2={width - right} y1={upper - 8} y2={lower} />
      <text x={width - right - 5} y={upper - 12} textAnchor="end">redline</text>
      <line className="car-lab-cursor" x1={x(xs[cursor]!)} x2={x(xs[cursor]!)} y1={upper} y2={lower} />
      <path className="car-lab-line" d={xs.map((value, index) => `${index ? 'L' : 'M'} ${x(value).toFixed(1)} ${y(ys[index]!).toFixed(1)}`).join(' ')} />
      <circle className="car-lab-dot" cx={peakX} cy={peakY} r={4} />
      <text className="car-lab-direct" x={peakX} y={peakY - 10} textAnchor={peakX > 0.7 * width ? 'end' : peakX < 0.3 * width ? 'start' : 'middle'}>{top.label}</text>
      <circle className="car-lab-dot is-read" cx={x(xs[cursor]!)} cy={y(ys[cursor]!)} r={5} />
      <rect className="car-lab-hit" x={left} y={0} width={width - left - right} height={height} onPointerMove={pick} onPointerDown={pick} />
    </svg>
  </div>;
}

/** The least torque the map is read at: under it the fuel for each kWh climbs without limit. */
const LIGHTEST_NM = 5;
/** Fuel-per-kWh classes of the map, from the least fuel: the sequential blue ramp, darkest for the best. */
const HEAT = ['#0e3d7e', '#1757ac', '#2370cd', '#338ced', '#6aabf1', '#9dc8f7', '#cce3fd'];

/** Where each class of the map ends, in g/kWh. The first holds the best point with a little room round it, on a round
 * figure, and is the island the step asks a person to find; the rest widen as fuel use climbs toward light load. */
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

/** The coloured field of the map. It is drawn once for a width: moving the operating point over it draws nothing here again. */
const HeatField = memo(function HeatField({ bands, geometry, clip }: { bands: Band[]; geometry: MapGeometry; clip: string }) {
  const { x, y } = mapScales(geometry);
  return <g clipPath={`url(#${clip})`} shapeRendering="crispEdges">
    {bands.flatMap(band => band.runs.map(run => <rect key={`${band.from}/${run.from}`} x={x(band.from)} y={y(run.to)}
      width={x(band.to) - x(band.from) + 0.5} height={y(run.from) - y(run.to) + 0.5} fill={HEAT[run.level]} />))}
  </g>;
});

interface MapChartProps {
  engine: EngineSpec;
  map: EngineMap;
  width: number;
  classes: readonly number[];
  best: MapReading;
  point: { rpm: number; torqueNm: number };
  onPoint: (rpm: number, torqueNm: number) => void;
  shown: Display;
}

function MapChart({ engine, map, width, classes, best, point, onPoint, shown }: MapChartProps) {
  const clip = useId().replace(/:/g, '');
  const dragging = useRef(false);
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
  const { x, y } = mapScales(geometry);
  const { left, right, upper, lower, height } = geometry;
  const line = curve.map(item => `${x(item.rpm).toFixed(1)} ${y(item.torqueNm).toFixed(1)}`);
  const pick = (event: PointerEvent<SVGRectElement>): void => {
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const rpm = geometry.firstRpm + (event.clientX - box.left - left) / (width - right - left) * (geometry.lastRpm - geometry.firstRpm);
    onPoint(Math.round(rpm / 50) * 50, Math.round((lower - (event.clientY - box.top)) / (lower - upper) * topNm));
  };
  const pointX = x(point.rpm), pointY = y(point.torqueNm);
  const speedTicks = ticks(geometry.firstRpm, geometry.lastRpm, width < 420 ? 2000 : 1000);
  return <svg className="car-lab-map" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`Efficiency map: fuel for each kWh at every engine speed and torque under the full-load line. The operating point is at ${rpmText(point.rpm)} and ${shown.torque.text(point.torqueNm)}.`}>
    <defs><clipPath id={clip}><path d={`M ${x(geometry.firstRpm)} ${lower} L ${line.join(' L ')} L ${x(geometry.lastRpm)} ${lower} Z`} /></clipPath></defs>
    {ticks(0, shown.torque.number(topNm), step).map(value => <g key={value}>
      <line className="car-lab-grid" x1={left} x2={width - right} y1={y(shown.torque.model(value))} y2={y(shown.torque.model(value))} />
      <text x={left - 6} y={y(shown.torque.model(value)) + 4} textAnchor="end">{figures(value)}</text>
    </g>)}
    {speedTicks.map(value => <text key={value} x={x(value)} y={lower + 16} textAnchor="middle">{whole(value)}</text>)}
    <HeatField bands={bands} geometry={geometry} clip={clip} />
    <path className="car-lab-full-load" d={`M ${line.join(' L ')}`} />
    <circle className="car-lab-best" cx={x(best.rpm)} cy={y(best.torqueNm)} r={4} />
    {/* The line climbs to the right of the best point, so its label sits to the left, over the clear side. */}
    <text className="car-lab-direct" x={x(best.rpm) + 6} y={y(best.torqueNm) - 10} textAnchor="end">best {percent(best.brakeEfficiency)}</text>
    <circle className="car-lab-point" cx={pointX} cy={pointY} r={7} />
    <text className="car-lab-direct is-haloed" x={pointX + (pointX > 0.6 * width ? -12 : 12)} y={pointY + 4} textAnchor={pointX > 0.6 * width ? 'end' : 'start'}>
      {rpmText(point.rpm)}, {shown.torque.text(point.torqueNm)}
    </text>
    <rect className="car-lab-hit is-drag" x={left - 8} y={0} width={width - left - right + 16} height={lower + 4}
      onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
      onPointerMove={event => { if (dragging.current) pick(event); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} />
  </svg>;
}

function CurvesAndMap({ engine, map, onFound }: { engine: EngineSpec; map: EngineMap; onFound: () => void }) {
  const units = useUnits();
  const shown = display(units);
  const curve = useMemo(() => fullLoadCurve(map), [map]);
  const best = useMemo(() => bestPoint(engine, map), [engine, map]);
  const classes = useMemo(() => fuelClasses(best), [best]);
  const [curvesBox, curvesWidth] = useWidth<HTMLDivElement>();
  const [mapBox, mapWidth] = useWidth<HTMLDivElement>();
  const [read, setRead] = useState(() => Math.max(0, curve.findIndex(item => item.rpm >= 2000)));
  const [point, setPoint] = useState({ rpm: 2000, torqueNm: 50 });

  const speeds = curve.map(item => item.rpm);
  const most = { torque: peak(curve, item => item.torqueNm), power: peak(curve, item => item.powerKw) };
  const torqueText = shown.torque.text, powerText = shown.power.text;
  const at = curve[read]!, cycle = map.columns[read]!.fullLoad;
  const heldBack = cycle.sparkDeg - cycle.bestSparkDeg;
  const first = speeds[0]!, last = speeds[speeds.length - 1]!;
  const speedTicks = ticks(first, last, curvesWidth < 420 ? 2000 : 1000);
  const targets = engine.targets;

  const move = (rpm: number, torqueNm: number): void => {
    const speed = clamp(rpm, first, last);
    const full = fullLoadTorque(map, speed);
    // The torque slider moves in whole newton meters and full-load torque is not one. The browser rounds the slider to
    // its nearest notch and reports that back, so within half a notch of the line the point is on it; otherwise a
    // full-load torque with a fraction under one half could never be held.
    const torque = torqueNm > full - 0.5 ? full : Math.max(torqueNm, LIGHTEST_NM);
    setPoint({ rpm: speed, torqueNm: torque });
    if (readMap(engine, map, speed, torque)!.bsfcGKwh <= classes[0]!) onFound();
  };
  const reading = readMap(engine, map, point.rpm, point.torqueNm)!;
  const onLine = reading.loadShare > 0.9995;
  const classNames = [`up to ${classes[0]}`, ...classes.slice(1).map((limit, index) => `${classes[index]} to ${limit}`), `over ${classes[classes.length - 1]}`];

  return <div className="car-lab-sim">
    <Card name="Full-load torque and power" hint="The engine with its throttle wide open. Point at a curve, or move the slider, to read both at one speed.">
      <div ref={curvesBox}>
        <LineChart name={`Torque at full load from ${rpmText(first)} to ${rpmText(last)}: it peaks at ${torqueText(most.torque.torqueNm)} at ${rpmText(most.torque.rpm)}.`}
          title={`Torque at full load, ${shown.torque.unit}`} width={curvesWidth} xs={speeds} ys={curve.map(item => shown.torque.number(item.torqueNm))} xTicks={null}
          peak={{ index: curve.indexOf(most.torque), label: `${torqueText(most.torque.torqueNm)} at ${rpmText(most.torque.rpm)}` }} cursor={read} onCursor={setRead} />
        <LineChart name={`Power at full load from ${rpmText(first)} to ${rpmText(last)}: it peaks at ${powerText(most.power.powerKw)} at ${rpmText(most.power.rpm)}.`}
          title={`Power at full load, ${shown.power.unit}, against engine speed, rpm`} width={curvesWidth} xs={speeds} ys={curve.map(item => shown.power.number(item.powerKw))} xTicks={speedTicks}
          peak={{ index: curve.indexOf(most.power), label: `${powerText(most.power.powerKw)} at ${rpmText(most.power.rpm)}` }} cursor={read} onCursor={setRead} />
      </div>
      <label className="car-lab-slider">Engine speed to read, {rpmText(at.rpm)}
        <input type="range" min={0} max={curve.length - 1} step={1} value={read} aria-valuetext={rpmText(at.rpm)} onChange={event => setRead(Number(event.target.value))} />
      </label>
      <Reading label="The curves at one speed" items={[
        ['Engine speed', rpmText(at.rpm)],
        ['Torque', torqueText(at.torqueNm)],
        ['Power', powerText(at.powerKw)],
        ['Spark', sparkText(cycle.sparkDeg), heldBack > 0.5 ? `held back ${fixed(heldBack, 0)}° by the knock limit` : 'at its best timing'],
        ['Air filling', percent(cycle.volumetricEfficiency, 0), 'of the cylinders’ volume, at the test air density'],
      ]} />
      <dl className="car-lab-figures is-totals" aria-label="Peaks beside their targets">
        <Figure label="Peak torque" value={`${torqueText(most.torque.torqueNm)} at ${rpmText(most.torque.rpm)}`}
          note={`The target was ${torqueText(targets.torqueNm)} near ${rpmText(targets.torqueRpm)}.`} />
        <Figure label="Peak power" value={`${powerText(most.power.powerKw)} at ${rpmText(most.power.rpm)}`}
          note={`The target was ${powerText(targets.powerKw)} near ${rpmText(targets.powerRpm)}.`} />
      </dl>
      <details className="car-lab-values">
        <summary>The curves as a table</summary>
        <div className="car-lab-table is-short">
          <table aria-label="Full-load torque and power">
            <thead><tr><th scope="col">Engine speed (rpm)</th><th scope="col">Torque ({shown.torque.unit})</th><th scope="col">Power ({shown.power.unit})</th></tr></thead>
            <tbody>{curve.map(item => <tr key={item.rpm}>
              <th scope="row">{whole(item.rpm)}</th><td>{shown.torque.figure(item.torqueNm, 4)}</td><td>{shown.power.figure(item.powerKw)}</td>
            </tr>)}</tbody>
          </table>
        </div>
      </details>
    </Card>

    <Card name="Efficiency map" hint="The engine at every throttle opening. Drag the orange point, or move the sliders, to read it at any speed and torque.">
      <p className="car-lab-chart-title">Fuel for each kWh of work, over torque, {shown.torque.unit}, and engine speed, rpm</p>
      <div ref={mapBox}>
        <MapChart engine={engine} map={map} width={mapWidth} classes={classes} best={best} point={point} onPoint={move} shown={shown} />
      </div>
      <ul className="car-lab-scale" aria-label="Fuel for each kWh, by color">
        {classNames.map((name, level) => <li key={name}><span style={{ background: HEAT[level] }} />{name}</li>)}
        <li className="car-lab-quiet">g/kWh; darker is less fuel for the same work</li>
        <li><span className="is-line" />full-load line</li>
        <li><span className="is-best" />best point</li>
        <li><span className="is-point" />operating point</li>
      </ul>
      <div className="car-lab-sliders">
        <label className="car-lab-slider">Engine speed, {rpmText(point.rpm)}
          <input type="range" min={first} max={last} step={50} value={point.rpm} aria-valuetext={rpmText(point.rpm)}
            onChange={event => move(Number(event.target.value), point.torqueNm)} />
        </label>
        <label className="car-lab-slider">Torque, {torqueText(point.torqueNm)}
          <input type="range" min={LIGHTEST_NM} max={Math.ceil(most.torque.torqueNm)} step={1} value={point.torqueNm}
            aria-valuetext={`${torqueText(point.torqueNm)}${onLine ? ', full load' : ''}`} onChange={event => move(point.rpm, Number(event.target.value))} />
        </label>
      </div>
      <Reading label="The engine at the operating point" items={[
        ['Engine speed', rpmText(reading.rpm)],
        ['Torque', torqueText(reading.torqueNm), onLine ? 'on the full-load line' : undefined],
        ['Fuel for each kWh', `${whole(reading.bsfcGKwh)} g/kWh`],
        ['Brake efficiency', percent(reading.brakeEfficiency)],
        ['Power', powerText(reading.powerKw)],
        ['Fuel flow', shown.fuel.text(reading.fuelKgS * 3600 / engine.fuel.densityKgL)],
        ['Load', percent(reading.loadShare, 0), 'of full-load torque at this speed'],
      ]} />
      <dl className="car-lab-figures is-totals" aria-label="Best point beside its target">
        <Figure label="Best point" value={`${percent(best.brakeEfficiency)} at ${rpmText(best.rpm)}`}
          note={`${whole(best.bsfcGKwh)} g/kWh at ${torqueText(best.torqueNm)}, on the full-load line. The target was ${percent(targets.brakeEfficiency, 0)}.`} />
      </dl>
    </Card>
  </div>;
}

/** The engine's torque and power curves and its efficiency map, or how far their simulation has come. */
export function CurvesView({ engine, progress, onFound }: { engine: EngineSpec; progress: MapProgress; onFound: () => void }) {
  if (progress.map) return <CurvesAndMap engine={engine} map={progress.map} onFound={onFound} />;
  return <div className="car-lab-simulating" aria-live="polite">
    <p><strong>Simulating the engine:</strong> {progress.done} of {progress.of} engine speeds.</p>
    <progress max={Math.max(progress.of, 1)} value={progress.done} aria-label="Engine speeds simulated" />
    <p className="car-lab-quiet">Each speed is run with the throttle wide open and at five part throttles, cycle after cycle until one repeats the one before.</p>
  </div>;
}

/* One cycle. */

const strokes = [
  { name: 'Intake', from: -360 }, { name: 'Compression', from: -180 }, { name: 'Power', from: 0 }, { name: 'Exhaust', from: 180 },
] as const;
const strokeAt = (deg: number): string => strokes[Math.min(3, Math.floor((deg + 360) / 180))]!.name.toLowerCase();
const angleText = (deg: number): string => `${Math.abs(deg)}° ${deg < 0 ? 'before' : 'after'} firing top dead center`;

interface CycleChartProps { cycle: CycleResult; engine: EngineSpec; width: number; angle: number; onAngle: (deg: number) => void; shown: Display }

/** Cylinder pressure against crank angle over the four strokes, with the valves' open spans under it. */
function PressureChart({ cycle, engine, width, angle, onAngle, shown }: CycleChartProps) {
  const trace = cycle.trace!;
  const height = 300, left = 40, right = 12, upper = 24, lower = height - 54;
  const bars = trace.pressurePa.map(pa => shown.pressure.number(pa / 1e5));
  const highest = Math.max(...bars);
  const step = roundStep(highest * 1.1, 4);
  const ceiling = Math.ceil(highest * 1.1 / step) * step;
  const x = linear(-360, 360, left, width - right), y = linear(0, ceiling, lower, upper);
  // The row at −360° is the cycle's end as well as its start.
  const path = [...trace.crankDeg.map((deg, index) => [deg, bars[index]!] as const), [360, bars[0]!] as const]
    .map(([deg, bar], index) => `${index ? 'L' : 'M'} ${x(deg).toFixed(1)} ${y(bar).toFixed(1)}`).join(' ');
  const events = valveEvents(engine, cycle.intakeAdvanceDeg, cycle.exhaustRetardDeg);
  // Each valve's span crosses the end of the trace, so it is drawn as the part before it and the part after.
  const spans = [
    { kind: 'intake', row: lower + 28, parts: [[-360, -180 + events.intakeClosesAfterBdcDeg], [360 - events.intakeOpensBeforeTdcDeg, 360]] },
    { kind: 'exhaust', row: lower + 38, parts: [[180 - events.exhaustOpensBeforeBdcDeg, 360], [-360, -360 + events.exhaustClosesAfterTdcDeg]] },
  ];
  const peakIndex = bars.indexOf(highest);
  const peakX = x(trace.crankDeg[peakIndex]!), peakY = y(highest);
  const index = angle + 360;
  const pick = (event: PointerEvent<SVGRectElement>): void => {
    const at = event.clientX - event.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
    onAngle(clamp(Math.round(-360 + (at - left) / (width - right - left) * 720), -360, 359));
  };
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`Cylinder pressure over the four strokes at ${rpmText(cycle.rpm)}: it peaks at ${shown.pressure.text(cycle.peakPressureBar)}, ${angleText(Math.round(cycle.peakPressureDeg))}.`}>
    {strokes.map((stroke, order) => <g key={stroke.name}>
      {order % 2 === 1 && <rect className="car-lab-stroke" x={x(stroke.from)} y={upper} width={x(stroke.from + 180) - x(stroke.from)} height={lower - upper} />}
      <text x={x(stroke.from + 90)} y={upper - 8} textAnchor="middle">{stroke.name}</text>
      <text x={x(stroke.from)} y={lower + 16} textAnchor={order ? 'middle' : 'start'}>{order % 2 ? 'BDC' : 'TDC'}</text>
    </g>)}
    <text x={x(360)} y={lower + 16} textAnchor="end">TDC</text>
    {ticks(0, ceiling, step).map(value => <g key={value}>
      <line className="car-lab-grid" x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
      <text x={left - 6} y={y(value) + 4} textAnchor="end">{figures(value)}</text>
    </g>)}
    <line className="car-lab-reference" x1={x(cycle.sparkDeg)} x2={x(cycle.sparkDeg)} y1={upper + 18} y2={lower} />
    <text x={x(cycle.sparkDeg) - 5} y={upper + 14} textAnchor="end">spark</text>
    <line className="car-lab-cursor" x1={x(angle)} x2={x(angle)} y1={upper} y2={lower} />
    <path className="car-lab-line" d={path} />
    <circle className="car-lab-dot" cx={peakX} cy={peakY} r={4} />
    <text className="car-lab-direct" x={peakX + 9} y={peakY + 4}>peak {shown.pressure.text(cycle.peakPressureBar)}</text>
    <circle className="car-lab-dot is-read" cx={x(angle)} cy={y(bars[index]!)} r={5} />
    {spans.flatMap(span => span.parts.map(([from, to]) => <line key={`${span.kind}${from}`} className={`car-lab-valve is-${span.kind}`}
      x1={x(from!) + 3} x2={x(to!) - 3} y1={span.row} y2={span.row} />))}
    <rect className="car-lab-hit" x={left} y={0} width={width - left - right} height={lower} onPointerMove={pick} onPointerDown={pick} />
  </svg>;
}

/** Cylinder pressure against the volume above the piston, both in ratios, where the work loop and the pumping loop show. */
function LoopChart({ cycle, width, angle, shown }: Omit<CycleChartProps, 'engine' | 'onAngle'>) {
  const trace = cycle.trace!;
  const height = 300, left = 40, right = 12, upper = 24, lower = height - 54;
  const volumes = trace.volumeM3.map(m3 => shown.volume.number(m3 * 1e6)), bars = trace.pressurePa.map(pa => shown.pressure.number(pa / 1e5));
  const span = (values: number[], room: number): [number, number] => [Math.min(...values) / room, Math.max(...values) * room];
  const [small, large] = span(volumes, 1.12), [low, high] = span(bars, 1.35);
  const x = (value: number): number => linear(Math.log(small), Math.log(large), left, width - right)(Math.log(value));
  const y = (value: number): number => linear(Math.log(low), Math.log(high), lower, upper)(Math.log(value));
  const index = angle + 360;
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label="Cylinder pressure against the volume above the piston: the upper loop is the work the gas does, the lower loop the work of pumping.">
    {ratioTicks(low, high).map(value => <g key={value}>
      <line className="car-lab-grid" x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
      <text x={left - 6} y={y(value) + 4} textAnchor="end">{figures(value, 2)}</text>
    </g>)}
    {ratioTicks(small, large).map(value => <text key={value} x={x(value)} y={lower + 16} textAnchor="middle">{figures(value, 2)}</text>)}
    <path className="car-lab-line" d={`${volumes.map((volume, at) => `${at ? 'L' : 'M'} ${x(volume).toFixed(1)} ${y(bars[at]!).toFixed(1)}`).join(' ')} Z`} />
    <circle className="car-lab-dot is-read" cx={x(volumes[index]!)} cy={y(bars[index]!)} r={5} />
  </svg>;
}

/** Where the fuel's energy goes, in the order the bar is drawn. Text on a segment is white, or dark where the fill is light. */
const energyParts = [
  { key: 'crankshaftJ', name: 'Crankshaft', what: 'the work that reaches the flywheel', fill: '#225f9f', ink: 'white' },
  { key: 'frictionJ', name: 'Friction', what: 'pistons, bearings, the valve gear and the oil and water pumps', fill: '#d98a1f', ink: '#1c2733' },
  { key: 'pumpingJ', name: 'Pumping', what: 'drawing air past the throttle and pushing the exhaust out', fill: '#7a5fd0', ink: 'white' },
  { key: 'coolantJ', name: 'Coolant', what: 'heat through the cylinder walls into the coolant', fill: '#1f9d8a', ink: 'white' },
  { key: 'exhaustJ', name: 'Exhaust', what: 'heat that leaves with the exhaust gas', fill: '#b4541c', ink: 'white' },
  { key: 'unburnedJ', name: 'Unburned fuel', what: 'fuel that leaves the cylinder without burning', fill: '#7a8a9b', ink: 'white' },
] as const;

/** The cycle's fuel energy by where it goes, as percentages to one decimal that add up to exactly 100. The crankshaft's
 * share is the brake efficiency shown beside it, so it is rounded as that is and the rest make up the hundred. */
export function energyShares(cycle: CycleResult): { name: string; share: number }[] {
  const shares = percentShares(energyParts.map(part => cycle.energy[part.key]), 0, cycle.energy.fuelJ);
  return energyParts.map((part, index) => ({ name: part.name, share: shares[index]! }));
}

function EnergyShares({ cycle, cylinders }: { cycle: CycleResult; cylinders: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const shares = energyShares(cycle).map(part => part.share);
  return <>
    <div ref={box} className="car-lab-energy-bar" role="img"
      aria-label={`Where the fuel’s energy goes: ${energyParts.map((part, index) => `${part.name.toLowerCase()} ${fixed(shares[index]!, 1)} %`).join(', ')}.`}>
      {energyParts.map((part, index) => <span key={part.key} style={{ flexGrow: shares[index], background: part.fill, color: part.ink }}>
        {/* A share is printed on its segment only where the segment is wide enough to hold it. */}
        {shares[index]! / 100 * width >= 52 ? `${fixed(shares[index]!, 1)} %` : ''}
      </span>)}
    </div>
    <div className="car-lab-table is-short">
      <table aria-label="Where the fuel’s energy goes">
        <thead><tr><th scope="col">Share</th><th scope="col">Of the fuel’s energy</th><th scope="col">What it is</th></tr></thead>
        <tbody>{energyParts.map((part, index) => <tr key={part.key}>
          <th scope="row"><i className="car-lab-swatch" style={{ background: part.fill }} />{part.name}</th>
          <td>{fixed(shares[index]!, 1)} %</td><td>{part.what}</td>
        </tr>)}</tbody>
        <tfoot><tr><th scope="row">Fuel burned</th><td>{fixed(shares.reduce((sum, share) => sum + share, 0), 1)} %</td>
          <td>{figures(cycle.energy.fuelJ / cylinders)} J in each cylinder each cycle</td></tr></tfoot>
      </table>
    </div>
  </>;
}

/** One cylinder through its four strokes at a chosen speed and load: its pressure, what it leaves at the crankshaft and where the rest goes. */
export function CycleView({ engine }: { engine: EngineSpec }) {
  const units = useUnits();
  const shown = display(units);
  const [rpm, setRpm] = useState(2000);
  const [load, setLoad] = useState(30);
  const [angle, setAngle] = useState<number | null>(null);
  // The sliders move at once; the cycle they ask for follows when it has been simulated.
  const shownRpm = useDeferredValue(rpm), shownLoad = useDeferredValue(load);
  const cycle = useMemo(() => cycleFor(engine, shownRpm, shownLoad), [engine, shownRpm, shownLoad]);
  const [pressureBox, pressureWidth] = useWidth<HTMLDivElement>();
  const [loopBox, loopWidth] = useWidth<HTMLDivElement>();
  const trace = cycle.trace!;
  const read = angle ?? Math.round(cycle.peakPressureDeg);
  const row = read + 360;
  const heldBack = cycle.sparkDeg - cycle.bestSparkDeg;
  const pressure = shown.pressure.text;
  return <div className="car-lab-cycle" aria-busy={shownRpm !== rpm || shownLoad !== load}>
    <div className="car-lab-sliders">
      <label className="car-lab-slider">Engine speed, {rpmText(rpm)}
        <input type="range" min={engine.idleRpm} max={engine.redlineRpm} step={250} value={rpm} aria-valuetext={rpmText(rpm)} onChange={event => setRpm(Number(event.target.value))} />
      </label>
      <label className="car-lab-slider">Load, {load} % of full-load torque
        <input type="range" min={10} max={100} step={5} value={load} aria-valuetext={`${load} % of full-load torque`} onChange={event => setLoad(Number(event.target.value))} />
      </label>
    </div>
    <div className="car-lab-sim is-cycle">
      <Card name="Cylinder pressure over the four strokes" hint="One cylinder, from the piston starting down on the intake stroke to the end of the exhaust stroke. Point at the curve, or move the slider, to read one instant.">
        <p className="car-lab-chart-title">Pressure, {shown.pressure.unit}, against crank angle</p>
        <div ref={pressureBox}><PressureChart cycle={cycle} engine={engine} width={pressureWidth} angle={read} onAngle={setAngle} shown={shown} /></div>
        <p className="car-lab-quiet car-lab-keys">
          <span><span className="car-lab-key is-intake" />Intake valves open</span>
          <span><span className="car-lab-key is-exhaust" />Exhaust valves open</span>
          <span>TDC is top dead center, the piston at the top; BDC is bottom dead center.</span>
        </p>
        <label className="car-lab-slider">Crank angle to read, {angleText(read)}
          <input type="range" min={-360} max={359} step={1} value={read} aria-valuetext={angleText(read)} onChange={event => setAngle(Number(event.target.value))} />
        </label>
        <Reading label="The cylinder at one instant" items={[
          ['Crank angle', angleText(read), `${strokeAt(read)} stroke`],
          ['Pressure', pressure(trace.pressurePa[row]! / 1e5)],
          ['Gas temperature', shown.temperature(trace.temperatureK[row]!)],
          ['Volume above the piston', shown.volume.text(trace.volumeM3[row]! * 1e6)],
        ]} />
      </Card>
      <Card name="Pressure against volume" hint="The same cycle as a loop. The area inside the upper loop is the work the gas does on the piston; the thin lower loop is the work the piston spends moving gas in and out.">
        <p className="car-lab-chart-title">Pressure, {shown.pressure.unit}, against the volume above the piston, {shown.volume.unit}; both scales step in ratios</p>
        <div ref={loopBox}><LoopChart cycle={cycle} width={loopWidth} angle={read} shown={shown} /></div>
      </Card>
    </div>
    <h3>What this cycle gives</h3>
    <dl className="car-lab-figures" aria-label="What this cycle gives">
      <Figure label="Torque" value={shown.torque.text(cycle.torqueNm)} note={`${shown.power.text(cycle.powerKw)} at ${rpmText(cycle.rpm)}`} />
      <Figure label="Brake efficiency" value={percent(cycle.brakeEfficiency)} note={`${whole(cycle.bsfcGKwh)} g of fuel for each kWh`} />
      <Figure label="Peak pressure" value={pressure(cycle.peakPressureBar)} note={angleText(Math.round(cycle.peakPressureDeg))} />
      <Figure label="Spark" value={sparkText(cycle.sparkDeg)}
        note={heldBack > 0.5 ? `held back ${fixed(heldBack, 0)}° from its best timing by the knock limit` : 'at its best timing'} />
      <Figure label="Manifold pressure" value={pressure(cycle.manifoldPa / 1e5)} note={shownLoad === 100 ? 'throttle wide open' : 'held down by the throttle'} />
      <Figure label="Air filling" value={percent(cycle.volumetricEfficiency, 0)} note="of the cylinders’ volume, at the test air density" />
      <Figure label="Burned gas kept" value={percent(cycle.residualShare, 0)} note="of the charge, left from the cycle before" />
      <Figure label="Exhaust gas" value={shown.temperature(cycle.exhaustTemperatureK)} note={`the gas peaks at ${shown.temperature(cycle.peakTemperatureK)} in the cylinder`} />
    </dl>
    <h3>Mean effective pressures</h3>
    <p className="car-lab-quiet">Each is the work of one cycle spread over the displacement, so engines of any size compare. What reaches the crankshaft is what the gas does on the piston, less pumping and friction.</p>
    <dl className="car-lab-figures" aria-label="Mean effective pressures">
      <Figure label="On the piston" value={pressure(cycle.imepBar)} note="compression and power strokes, gross indicated" />
      <Figure label="Pumping" value={pressure(cycle.pmepBar)} note="exhaust and intake strokes" />
      <Figure label="Friction" value={pressure(cycle.fmepBar)} note="rubbing parts and the engine’s own pumps" />
      <Figure label="At the crankshaft" value={pressure(cycle.bmepBar)} note="brake" />
    </dl>
    <h3>Where the fuel’s energy goes</h3>
    <EnergyShares cycle={cycle} cylinders={engine.cylinders} />
  </div>;
}

