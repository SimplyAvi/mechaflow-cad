import { memo, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useUnits } from '../units/UnitsContext';
import { convert, type Units } from '../units/units';
import { Card, Reading, Simulated, clamp, display, figures, fixed, linear, percent, roundStep, rpmText, ticks, useWidth, whole, type Display } from './charts';
import type { CarDesign, EngineSpec } from './design';
import {
  FUEL_CUT_ABOVE_RPM, cycleDistanceKm, cycleFigures, cycleIds, driveCycle, epaCombined, gearRule, leastShiftUpRpm, litersOf, runCycle,
  type CycleFigures, type CycleId, type CycleRun, type CycleSecond, type DriveCycle,
} from './cycleSim';
import { bestPoint, type EngineMap } from './engineSim';
import type { MapProgress } from './engineStore';
import { Figure } from './Figure';
import { MapField, MapScale, fuelClasses, useMapFrame, type MapFrame } from './MapField';
import { dragBuildUp, roadCar } from './roadSim';
import { useTick } from './tryThis';

/* Figures as they read on screen. Fuel for a distance reads in liters for each 100 km in metric units and in miles for
 * each US gallon in US units, with the other beside it, since the cycles come from Europe and from the US. */

const KM_PER_MILE = convert('distance', 1, 'mi', 'km');
const LITERS_PER_GALLON = convert('volume', 1, 'gal', 'L');
const mpg = (lPer100Km: number): number => 100 / lPer100Km * LITERS_PER_GALLON / KM_PER_MILE;
const inLiters = (lPer100Km: number): string => `${fixed(lPer100Km, 1)} L/100 km`;
const inMpg = (lPer100Km: number): string => `${fixed(mpg(lPer100Km), 1)} mpg`;

export interface CycleText {
  economy: (lPer100Km: number) => string;
  /** The economy in the other system's unit. */
  otherEconomy: (lPer100Km: number) => string;
  co2: (gPerKm: number) => string;
  distance: (km: number) => string;
  /** A distance to the nearest whole unit. */
  range: (km: number) => string;
  volume: (liters: number) => string;
}

export function cycleText(units: Units): CycleText {
  const us = units.system === 'us';
  return {
    economy: us ? inMpg : inLiters,
    otherEconomy: us ? inLiters : inMpg,
    co2: gPerKm => us ? `${whole(gPerKm * KM_PER_MILE)} g/mi` : `${whole(gPerKm)} g/km`,
    distance: km => us ? `${fixed(km / KM_PER_MILE, 2)} mi` : `${fixed(km, 2)} km`,
    range: km => us ? `${whole(km / KM_PER_MILE)} mi` : `${whole(km)} km`,
    volume: liters => units.text('volume', liters * 1e6, { unit: us ? 'gal' : 'L', digits: 3 }),
  };
}

const ordinals = ['1st', '2nd', '3rd', '4th', '5th', '6th'];

/** What the car is doing in a second, in words. */
function doing(second: CycleSecond): string {
  const gear = second.gear === null ? '' : ordinals[second.gear - 1]!;
  switch (second.state) {
    case 'stopped': return 'Standing, the engine idling';
    case 'rolling': return 'Rolling out of gear, the engine idling';
    case 'slipping': return 'Pulling away in 1st, the clutch slipping';
    case 'pulling': return `Driving in ${gear}`;
    case 'coasting':
      if (second.fuelKgS === 0) return `Slowing in ${gear}, the fuel cut off`;
      // Above the cut speed a second still burns fuel only when the road asks the engine to push, not to keep turning.
      return second.rpm > FUEL_CUT_ABOVE_RPM ? `Slowing in ${gear}, the engine still pushing, so it burns some fuel` : `Slowing in ${gear}, on just enough fuel to keep turning`;
  }
}

/** The phase of a cycle a second falls in, if it has phases. */
const phaseAt = (cycle: DriveCycle, t: number): string | undefined => cycle.phases.find(phase => t < phase.endS)?.name;
/** Where the time cursor starts on a cycle: at its top speed, the second the engine works hardest to hold. */
const topSecond = (cycle: DriveCycle): number => {
  const speeds = cycle.speedsKmh;
  return speeds.reduce((best, speed, t) => (speed > speeds[best]! ? t : best), 0);
};

/* The cycle against time. */

interface TraceProps { cycle: DriveCycle; run: CycleRun | null; engine: EngineSpec; width: number; t: number; onTime: (t: number) => void; shown: Display }

/** The speed the cycle asks for against time, with its phases, and under it the fuel the engine burns each second once
 * the run is there. The second being read is marked on both. */
function CycleTrace({ cycle, run, engine, width, t, onTime, shown }: TraceProps) {
  const dragging = useRef(false);
  const narrow = width < 420;
  const left = 40, right = 14;
  const speeds = cycle.speedsKmh, last = speeds.length - 1;
  const x = linear(0, last, left, width - right);
  const speedTop = shown.speed.number(Math.max(...speeds));
  const speedStep = roundStep(speedTop, 4);
  const speedHeight = narrow ? 170 : 200, upper = 22, speedLower = speedHeight - (run ? 6 : 26);
  const ySpeed = linear(0, Math.ceil(speedTop / speedStep) * speedStep, speedLower, upper);
  const flow = run?.seconds.map(second => shown.fuel.number(second.fuelKgS * 3600 / engine.fuel.densityKgL)) ?? [];
  const flowTop = Math.max(...flow, 0);
  const flowStep = roundStep(flowTop || 1, 3);
  const flowHeight = narrow ? 110 : 130, flowUpper = 10, flowLower = flowHeight - 26;
  const yFlow = linear(0, Math.ceil(flowTop / flowStep) * flowStep || 1, flowLower, flowUpper);
  const timeTicks = ticks(0, last, narrow ? 600 : 300);
  const at = x(t + 0.5);
  const mean = (speeds[t]! + speeds[t + 1]!) / 2;
  const pick = (event: PointerEvent<SVGRectElement>): void => {
    const px = event.clientX - event.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
    onTime(clamp(Math.floor((px - left) / (width - right - left) * last), 0, last - 1));
  };
  const hit = (height: number) => <rect className="car-lab-hit is-drag" x={left} y={0} width={width - left - right} height={height}
    onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
    onPointerMove={event => { if (dragging.current) pick(event); }}
    onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} />;
  const timeAxis = (y: number) => timeTicks.map(value => <text key={value} x={x(value)} y={y} textAnchor="middle">{whole(value)}</text>);
  const phases = cycle.phases.map((phase, i) => ({ name: phase.name, from: i ? cycle.phases[i - 1]!.endS : 0, to: phase.endS }));
  return <div className="car-lab-chart">
    <p className="car-lab-chart-title">Speed, {shown.speed.unit}{run ? '' : ', against time, s'}</p>
    <svg width={width} height={speedHeight} viewBox={`0 0 ${width} ${speedHeight}`} role="img"
      aria-label={`${cycle.name}: the speed to drive at each second for ${whole(last)} s, up to ${shown.speed.text(Math.max(...speeds))}${phases.length ? `, in ${phases.length} phases: ${phases.map(phase => phase.name).join(', ')}` : ''}. The time cursor is at ${whole(t)} s.`}>
      {phases.map((phase, i) => <g key={phase.name}>
        {i % 2 === 1 && <rect className="car-lab-phase" x={x(phase.from)} y={upper - 16} width={x(phase.to) - x(phase.from)} height={speedLower - upper + 16} />}
        <text x={(x(phase.from) + x(phase.to)) / 2} y={upper - 6} textAnchor="middle">{narrow ? phase.name.split(' ').map(word => word[0]).join('') : phase.name}</text>
      </g>)}
      {ticks(0, shown.speed.number(Math.max(...speeds)) + speedStep, speedStep).filter(value => ySpeed(value) >= upper - 0.5).map(value => <g key={value}>
        <line className="car-lab-grid" x1={left} x2={width - right} y1={ySpeed(value)} y2={ySpeed(value)} />
        <text x={left - 6} y={ySpeed(value) + 4} textAnchor="end">{figures(value)}</text>
      </g>)}
      {!run && timeAxis(speedLower + 16)}
      <path className="car-lab-line" d={speeds.map((speed, i) => `${i ? 'L' : 'M'} ${x(i).toFixed(1)} ${ySpeed(shown.speed.number(speed)).toFixed(1)}`).join(' ')} />
      <line className="car-lab-cursor" x1={at} x2={at} y1={upper} y2={speedLower} />
      <circle className="car-lab-point" cx={at} cy={ySpeed(shown.speed.number(mean))} r={6} />
      {hit(speedHeight)}
    </svg>
    {run && <>
      <p className="car-lab-chart-title">Fuel flow, {shown.fuel.unit}, against time, s</p>
      <svg width={width} height={flowHeight} viewBox={`0 0 ${width} ${flowHeight}`} role="img"
        aria-label={`The fuel the engine burns each second over the ${cycle.name}: most while the car speeds up, none while it slows with the fuel cut off.`}>
        {ticks(0, flowTop + flowStep, flowStep).filter(value => yFlow(value) >= flowUpper - 0.5).map(value => <g key={value}>
          <line className="car-lab-grid" x1={left} x2={width - right} y1={yFlow(value)} y2={yFlow(value)} />
          <text x={left - 6} y={yFlow(value) + 4} textAnchor="end">{figures(value)}</text>
        </g>)}
        {timeAxis(flowLower + 16)}
        <path className="car-lab-flow" d={`M ${x(0)} ${flowLower} ${flow.map((value, i) => `L ${x(i).toFixed(1)} ${yFlow(value).toFixed(1)} L ${x(i + 1).toFixed(1)} ${yFlow(value).toFixed(1)}`).join(' ')} L ${x(last)} ${flowLower} Z`} />
        <line className="car-lab-cursor" x1={at} x2={at} y1={flowUpper} y2={flowLower} />
        <circle className="car-lab-dot is-read" cx={at} cy={yFlow(flow[t]!)} r={4} />
        {hit(flowHeight)}
      </svg>
    </>}
  </div>;
}

/* The cycle on the engine's map. */

/** Each second the engine drives the wheels, as a dot at its speed and torque. Drawn once for a run and a drawing. */
const CycleDots = memo(function CycleDots({ run, frame }: { run: CycleRun; frame: MapFrame }) {
  return <g className="car-lab-seconds">
    {run.seconds.filter(second => second.torqueNm > 0).map(second => <circle key={second.t} cx={frame.x(second.rpm)} cy={frame.y(second.torqueNm)} r={2.5} />)}
  </g>;
});

/** A press on the map: on the dots, it reads the second nearest the pointer; on the shift-up line, where it began and the
 * line's speed then, so a drag moves the line by as much as the pointer moves. */
type Press = { on: 'dots' } | { on: 'line'; px: number; py: number; fromRpm: number; moved: boolean };
/** How far a press on the shift-up line moves, in px, before it drags the line rather than reading a dot. */
const DRAG_PX = 3;

interface CycleMapProps {
  engine: EngineSpec;
  map: EngineMap;
  run: CycleRun;
  t: number;
  onTime: (t: number) => void;
  shiftUpRpm: number;
  onShiftUp: (rpm: number) => void;
  shown: Display;
}

function CycleMap({ engine, map, run, t, onTime, shiftUpRpm, onShiftUp, shown }: CycleMapProps) {
  // Measured here, not in the step: the map first appears once the engine is simulated, after the step has mounted.
  const [box, width] = useWidth<HTMLDivElement>();
  const best = useMemo(() => bestPoint(engine, map), [engine, map]);
  const classes = useMemo(() => fuelClasses(best), [best]);
  const frame = useMapFrame(engine, map, width, classes, shown);
  const grabbed = useRef<Press | null>(null);
  const { x, y } = frame;
  const { left, right, upper, lower } = frame.geometry;
  const second = run.seconds[t]!;
  const lineX = x(shiftUpRpm);
  const pulling = useMemo(() => run.seconds.filter(item => item.torqueNm > 0), [run]);
  const pickDot = (px: number, py: number): void => {
    let nearest: CycleSecond | null = null, distance = Infinity;
    for (const item of pulling) {
      const away = Math.hypot(x(item.rpm) - px, y(item.torqueNm) - py);
      if (away < distance) { nearest = item; distance = away; }
    }
    if (nearest) onTime(nearest.t);
  };
  const point = (event: PointerEvent<SVGRectElement>) => {
    const box = event.currentTarget.ownerSVGElement!.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top] as const;
  };
  const move = (event: PointerEvent<SVGRectElement>): void => {
    const press = grabbed.current;
    const [px, py] = point(event);
    if (press?.on === 'dots') pickDot(px, py);
    if (press?.on !== 'line' || (!press.moved && Math.hypot(px - press.px, py - press.py) < DRAG_PX)) return;
    press.moved = true;
    onShiftUp(press.fromRpm + frame.at(px, py).rpm - frame.at(press.px, press.py).rpm);
  };
  const grabDots = (event: PointerEvent<SVGRectElement>): void => {
    grabbed.current = { on: 'dots' };
    event.currentTarget.setPointerCapture(event.pointerId);
    move(event);
  };
  // The line's strip lies over the dots of steady cruising, just above the shift-up speed: a press there drags the line
  // only once the pointer moves, and one that stays put reads the dot under it.
  const grabLine = (event: PointerEvent<SVGRectElement>): void => {
    const [px, py] = point(event);
    grabbed.current = { on: 'line', px, py, fromRpm: shiftUpRpm, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const letGo = (event: PointerEvent<SVGRectElement>): void => {
    const press = grabbed.current;
    grabbed.current = null;
    if (press?.on === 'line' && !press.moved) pickDot(...point(event));
  };
  const cancel = (): void => { grabbed.current = null; };
  const lit = second.torqueNm > 0;
  const litX = x(second.rpm), litY = y(second.torqueNm);
  const lineLabelRight = lineX < 0.6 * width;
  return <div ref={box}><MapField frame={frame} best={best} shown={shown}
    label={`Efficiency map with a dot for each of the ${whole(pulling.length)} seconds of the ${run.cycle.name} the engine drives the wheels. The car shifts up from ${rpmText(shiftUpRpm)}. ${lit ? `The second being read, ${whole(t)} s, is at ${rpmText(second.rpm)} and ${shown.torque.text(second.torqueNm)}.` : `At ${whole(t)} s the engine is not driving the wheels.`}`}>
    <CycleDots run={run} frame={frame} />
    <line className="car-lab-reference" x1={lineX} x2={lineX} y1={upper} y2={lower} />
    {/* At the foot of the line, where it stays clear of the best point's label near the top. */}
    <text className="car-lab-direct is-haloed" x={lineX + (lineLabelRight ? 6 : -6)} y={lower - 6} textAnchor={lineLabelRight ? 'start' : 'end'}>shift up {rpmText(shiftUpRpm)}</text>
    {lit && <>
      <circle className="car-lab-point" cx={litX} cy={litY} r={7} />
      <text className="car-lab-direct is-haloed" x={litX + (litX > 0.6 * width ? -12 : 12)} y={litY + 4} textAnchor={litX > 0.6 * width ? 'end' : 'start'}>{whole(t)} s</text>
    </>}
    <rect className="car-lab-hit is-drag" x={left - 8} y={0} width={width - left - right + 16} height={lower + 4}
      onPointerDown={grabDots} onPointerMove={move} onPointerUp={letGo} onPointerCancel={cancel} />
    <rect className="car-lab-hit is-drag is-slide" x={lineX - 8} y={upper} width={16} height={lower - upper}
      onPointerDown={grabLine} onPointerMove={move} onPointerUp={letGo} onPointerCancel={cancel} />
  </MapField></div>;
}

/* The step. */

/** The steps the shift-up slider moves in, in rpm, and how far above the rule's least it goes. */
const SHIFT_STEP = 62.5;
const SHIFT_MOST = 3000;

/** The car as designed, over all three cycles, with the car shifting up from this engine speed. */
export function cycleRuns(design: CarDesign, map: EngineMap, shiftUpRpm = 0): Record<CycleId, CycleRun> {
  const car = roadCar(design, dragBuildUp(design.car).cd);
  const rule = gearRule(design.engine, map, shiftUpRpm);
  return Object.fromEntries(cycleIds.map(id => [id, runCycle(car, design.engine, map, driveCycle(id), rule)])) as Record<CycleId, CycleRun>;
}

/* With little room, each row of these tables is laid out as a block, as the Drive step's warning lights are (CarLab.tsx and
 * carLab.css), so every part names its role and each figure carries its column's name for the eye. */

/** A figure under its column's name, which shows only while the row is a block. */
const Cell = ({ column, children }: { column: string; children: string }) =>
  <td role="cell"><span className="car-lab-cell-label" aria-hidden="true">{column}</span>{children}</td>;
const Head = ({ columns }: { columns: readonly string[] }) =>
  <thead role="rowgroup"><tr role="row">{columns.map(column => <th key={column} role="columnheader" scope="col">{column}</th>)}</tr></thead>;

const resultColumns = ['Cycle', 'Length', 'Time', 'Average speed', 'Fuel use', 'Carbon dioxide', 'Range on a full tank'] as const;

function ResultsTable({ design, runs, driven, text, shown }: { design: CarDesign; runs: Record<CycleId, CycleRun>; driven: ReadonlySet<CycleId>; text: CycleText; shown: Display }) {
  const figuresOf = (id: CycleId): CycleFigures => cycleFigures(design.engine, design.car.fuelTankL, runs[id]);
  const combined = driven.has('udds') && driven.has('hwfet') ? epaCombined(figuresOf('udds').lPer100Km, figuresOf('hwfet').lPer100Km) : null;
  const combinedCo2 = combined === null ? null : epaCombined(figuresOf('udds').co2GKm, figuresOf('hwfet').co2GKm);
  const [, length, time, speed, economy, co2, range] = resultColumns;
  return <div className="car-lab-table is-short is-stacked">
    <table role="table" aria-label="The three cycles side by side">
      <Head columns={resultColumns} />
      <tbody role="rowgroup">
        {cycleIds.map(id => {
          const run = runs[id];
          if (!driven.has(id)) return <tr key={id} role="row"><th role="rowheader" scope="row">{run.cycle.name}</th><td role="cell" colSpan={6} className="car-lab-quiet">Not driven yet: choose it above.</td></tr>;
          const result = figuresOf(id);
          return <tr key={id} role="row">
            <th role="rowheader" scope="row">{run.cycle.name}</th>
            <Cell column={length}>{text.distance(run.distanceKm)}</Cell><Cell column={time}>{`${whole(run.seconds.length)} s`}</Cell>
            <Cell column={speed}>{shown.speed.text(run.distanceKm / run.seconds.length * 3600)}</Cell>
            <Cell column={economy}>{text.economy(result.lPer100Km)}</Cell><Cell column={co2}>{text.co2(result.co2GKm)}</Cell>
            <Cell column={range}>{text.range(result.rangeKm)}</Cell>
          </tr>;
        })}
      </tbody>
      <tfoot role="rowgroup"><tr role="row">
        <th role="rowheader" scope="row">EPA combined<span>55 % city, 45 % highway</span></th>
        {combined === null ? <td role="cell" colSpan={6} className="car-lab-quiet">Drive EPA city and EPA highway to combine them.</td> : <>
          <td role="cell" colSpan={3} className="car-lab-quiet">By distance, as the EPA weighs them</td>
          <Cell column={economy}>{text.economy(combined)}</Cell><Cell column={co2}>{text.co2(combinedCo2!)}</Cell>
          <Cell column={range}>{text.range(design.car.fuelTankL / combined * 100)}</Cell>
        </>}
      </tr></tfoot>
    </table>
  </div>;
}

const phaseColumns = ['Phase', 'Time', 'Length', 'Top speed', 'Fuel use', 'Carbon dioxide'] as const;

function PhaseTable({ design, run, text, shown }: { design: CarDesign; run: CycleRun; text: CycleText; shown: Display }) {
  const [, time, length, top, economy, co2] = phaseColumns;
  return <div className="car-lab-table is-short is-stacked">
    <table role="table" aria-label={`Each phase of the ${run.cycle.name}`}>
      <Head columns={phaseColumns} />
      <tbody role="rowgroup">{run.phases.map(phase => {
        const result = cycleFigures(design.engine, design.car.fuelTankL, run, phase.fromS, phase.toS);
        return <tr key={phase.name} role="row">
          <th role="rowheader" scope="row">{phase.name}</th><Cell column={time}>{`${whole(phase.toS - phase.fromS)} s`}</Cell>
          <Cell column={length}>{text.distance(cycleDistanceKm(run.cycle, phase.fromS, phase.toS))}</Cell>
          <Cell column={top}>{shown.speed.text(Math.max(...run.cycle.speedsKmh.slice(phase.fromS, phase.toS + 1)), 4)}</Cell>
          <Cell column={economy}>{text.economy(result.lPer100Km)}</Cell><Cell column={co2}>{text.co2(result.co2GKm)}</Cell>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

function GearTable({ design, run, text }: { design: CarDesign; run: CycleRun; text: CycleText }) {
  const rows = [null, ...design.drivetrain.gearRatios.map((_ratio, index) => index + 1)].map(gear => {
    const part = run.seconds.filter(second => second.gear === gear);
    return {
      gear, seconds: part.length, km: part.reduce((sum, second) => sum + second.speedKmh / 3600, 0),
      liters: litersOf(design.engine, part.reduce((sum, second) => sum + second.fuelKgS, 0)),
    };
  });
  return <div className="car-lab-table is-short">
    <table aria-label={`Time and fuel in each gear over the ${run.cycle.name}`}>
      <thead><tr><th scope="col">Gear</th><th scope="col">Time</th><th scope="col">Distance</th><th scope="col">Fuel used</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.gear ?? 'none'}>
        <th scope="row">{row.gear === null ? 'Out of gear' : ordinals[row.gear - 1]}</th><td>{whole(row.seconds)} s</td><td>{text.distance(row.km)}</td><td>{text.volume(row.liters)}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}

/** `onDriven` is called once each of the three cycles has been shown with its results. */
interface CyclesViewProps { design: CarDesign; progress: MapProgress; onDriven: () => void }

/** The three drive cycles: each one's speed against time, where it runs the engine on the map, and the fuel it takes. */
export function CyclesView({ design, progress, onDriven }: CyclesViewProps) {
  const units = useUnits();
  const tick = useTick();
  const shown = display(units);
  const text = cycleText(units);
  const { engine } = design;
  const map = progress.map;
  const [id, setId] = useState<CycleId>('wltc');
  const cycle = driveCycle(id);
  const [t, setT] = useState(() => topSecond(cycle));
  const least = map ? leastShiftUpRpm(engine, map) : engine.idleRpm;
  const [shiftUp, setShiftUp] = useState<number | null>(null);
  const shiftUpRpm = shiftUp ?? least;
  const runs = useMemo(() => map ? cycleRuns(design, map, shiftUpRpm) : null, [design, map, shiftUpRpm]);
  const run = runs?.[id] ?? null;
  // The cycles shown with their results before the one on screen, which counts too once its results are there.
  const [seen, setSeen] = useState<ReadonlySet<CycleId>>(new Set());
  const driven: ReadonlySet<CycleId> = runs ? new Set([...seen, id]) : seen;
  const [traceBox, traceWidth] = useWidth<HTMLDivElement>();

  const choose = (next: CycleId): void => {
    setId(next);
    setT(topSecond(driveCycle(next)));
    if (!runs) return;
    const now = new Set([...seen, id, next]);
    setSeen(now);
    if (now.size === cycleIds.length) onDriven();
    if (now.has('udds') && now.has('hwfet')) tick('cycles-epa');
  };
  const slide = (rpm: number): void => {
    const most = Math.max(least, SHIFT_MOST);
    const next = clamp(least + Math.round((rpm - least) / SHIFT_STEP) * SHIFT_STEP, least, most);
    setShiftUp(next);
    if (next === LATER_SHIFT_RPM) tick('cycles-shift');
  };
  // The reading starts at the second the cycle peaks; any other second is one read.
  const readAt = (second: number): void => {
    setT(second);
    if (second !== topSecond(cycle)) tick('cycles-read');
  };
  const last = cycle.speedsKmh.length - 1;
  const second = run?.seconds[t];
  const usedL = run ? litersOf(engine, run.seconds.slice(0, t + 1).reduce((sum, item) => sum + item.fuelKgS, 0)) : 0;
  const drivenKm = cycleDistanceKm(cycle, 0, t + 1);
  const result = run ? cycleFigures(engine, design.car.fuelTankL, run) : null;
  const phase = phaseAt(cycle, t);

  return <div className="car-lab-cycles">
    <div className="car-lab-choice" role="group" aria-label="Drive cycle">
      {cycleIds.map(item => {
        const cycleResult = runs && driven.has(item) ? cycleFigures(engine, design.car.fuelTankL, runs[item]) : null;
        return <button key={item} type="button" aria-pressed={item === id} onClick={() => choose(item)}>
          <span>{driveCycle(item).name}</span>
          <span className="car-lab-quiet">{cycleResult ? text.economy(cycleResult.lPer100Km) : driven.has(item) ? '' : 'not driven yet'}</span>
        </button>;
      })}
    </div>
    <p className="car-lab-quiet">{cycle.name}: {whole(last)} s over {text.distance(cycleDistanceKm(cycle))}, a speed for each second as published in {cycle.source}.</p>

    {run && result ? <><header><h3>Fuel on the {cycle.name}</h3><Simulated /></header>
    <dl className="car-lab-figures is-totals" aria-label={`Fuel on the ${cycle.name}`}>
      <Figure label="Fuel use" value={text.economy(result.lPer100Km)} note={text.otherEconomy(result.lPer100Km)} />
      <Figure label="Carbon dioxide" value={text.co2(result.co2GKm)} note="all the fuel’s carbon, burned" />
      <Figure label="Range on a full tank" value={text.range(result.rangeKm)} note={`on ${text.volume(design.car.fuelTankL)}`} />
      <Figure label="Fuel for the cycle" value={text.volume(result.fuelL)} note={`over ${text.distance(run.distanceKm)} in ${whole(run.seconds.length)} s`} />
    </dl></> : <div className="car-lab-simulating" aria-live="polite">
      <p><strong>Simulating the engine:</strong> {progress.done} of {progress.of} engine speeds.</p>
      <progress max={Math.max(progress.of, 1)} value={progress.done} aria-label="Engine speeds simulated" />
      <p className="car-lab-quiet">The fuel each second takes is read from the engine’s map, so the cycles wait for the engine’s simulation. The speed to drive is already here.</p>
    </div>}

    <div className="car-lab-sim">
      <Card name="Speed and fuel over the cycle" hint="Drag along the chart, or move the slider, to read any second of the cycle.">
        <div ref={traceBox}><CycleTrace cycle={cycle} run={run} engine={engine} width={traceWidth} t={t} onTime={readAt} shown={shown} /></div>
        <label className="car-lab-slider">Time to read, {whole(t)} s
          <input type="range" min={0} max={last - 1} step={1} value={t} aria-valuetext={`${whole(t)} s${phase ? `, ${phase} phase` : ''}`} onChange={event => readAt(Number(event.target.value))} />
        </label>
        <Reading label="The second being read" items={[
          ['Time', `${whole(t)} s`, phase ? `${phase} phase` : undefined],
          ['Speed', shown.speed.text(second?.speedKmh ?? (cycle.speedsKmh[t]! + cycle.speedsKmh[t + 1]!) / 2), 'over this second'],
          ...second ? [
            ['The car', doing(second)] as const,
            ['Engine speed', rpmText(second.rpm)] as const,
            ['Torque', second.torqueNm > 0 ? shown.torque.text(second.torqueNm) : 'none', second.short ? 'all it has: the car falls behind' : undefined] as const,
            ['Fuel flow', shown.fuel.text(second.fuelKgS * 3600 / engine.fuel.densityKgL)] as const,
            ['Used so far', text.volume(usedL), `over ${text.distance(drivenKm)}`] as const,
          ] : [],
        ]} />
      </Card>

      {run && map && result && <Card name="Where the cycle runs the engine" hint="Each dot is one second the engine drives the wheels. Point at a dot to read that second, and drag the dashed line, or move the slider, to shift up later.">
        <p className="car-lab-chart-title">The {cycle.name} on the efficiency map: torque, {shown.torque.unit}, against engine speed, rpm</p>
        <CycleMap engine={engine} map={map} run={run} t={t} onTime={readAt} shown={shown} shiftUpRpm={shiftUpRpm} onShiftUp={slide} />
        <MapScale classes={fuelClasses(bestPoint(engine, map))}>
          <li><span className="is-second" />a second of the cycle</li>
          <li><span className="is-point" />the second being read</li>
          <li><span className="is-line is-dashed" />shift-up speed</li>
        </MapScale>
        <label className="car-lab-slider">Shift up from, {rpmText(shiftUpRpm)}
          <input type="range" min={least} max={Math.max(least, SHIFT_MOST)} step={SHIFT_STEP} value={shiftUpRpm}
            aria-valuetext={`${rpmText(shiftUpRpm)}${shiftUp === null || shiftUpRpm === least ? ', the rule’s least' : ''}`} onChange={event => slide(Number(event.target.value))} />
        </label>
        <Reading label="The cycle on the map" items={[
          ['Shift up from', rpmText(shiftUpRpm), shiftUpRpm === least ? 'the least the rule allows' : `the rule allows ${rpmText(least)}`],
          ['Engine pulling', `${whole(result.pullingS)} s`, `of ${whole(run.seconds.length)} s`],
          ['Fuel cut off', `${whole(result.fuelCutS)} s`, 'slowing in gear'],
          ['Fuel at idle', percent(result.idleShare), 'standing or rolling out of gear'],
          ['Engine efficiency', percent(result.efficiency), `over the cycle; ${percent(bestPoint(engine, map).brakeEfficiency)} at its best point`],
        ]} />
        <details className="car-lab-values">
          <summary>Each gear as a table</summary>
          <GearTable design={design} run={run} text={text} />
        </details>
      </Card>}
    </div>

    {runs && <>
      <header><h3>The three cycles side by side</h3><Simulated /></header>
      <ResultsTable design={design} runs={runs} driven={driven} text={text} shown={shown} />
      {run && run.phases.length > 0 && <>
        <header><h3>Each phase of the {cycle.name}</h3><Simulated /></header>
        <PhaseTable design={design} run={run} text={text} shown={shown} />
      </>}
    </>}
  </div>;
}

// The runs a guide quotes, for each design and map: the guide is worked out again whenever the car lab draws.
const quoted = new WeakMap<CarDesign, WeakMap<EngineMap, { asDesigned: Record<CycleId, CycleRun>; later: Record<CycleId, CycleRun> }>>();
/** The later shift-up speed the guide asks a person to try. */
export const LATER_SHIFT_RPM = 2500;

/** What the car lab's rail and its Try this list quote from this step, for the car as designed. Nothing until the
 * engine's map is there. */
export function cyclesSummary(design: CarDesign, map: EngineMap | null, units: Units) {
  if (!map) return null;
  let forDesign = quoted.get(design);
  if (!forDesign) quoted.set(design, forDesign = new WeakMap());
  let runs = forDesign.get(map);
  if (!runs) forDesign.set(map, runs = { asDesigned: cycleRuns(design, map), later: cycleRuns(design, map, LATER_SHIFT_RPM) });
  const result = (id: CycleId, set: Record<CycleId, CycleRun> = runs!.asDesigned) => cycleFigures(design.engine, design.car.fuelTankL, set[id]);
  const wltc = runs.asDesigned.wltc;
  const top = wltc.seconds[topSecond(wltc.cycle)]!;
  return {
    text: cycleText(units), shown: display(units), wltc: result('wltc'), city: result('udds'), highway: result('hwfet'),
    combined: epaCombined(result('udds').lPer100Km, result('hwfet').lPer100Km), later: result('wltc', runs.later), top,
    topGear: top.gear === null ? 'out of gear' : ordinals[top.gear - 1]!, density: design.engine.fuel.densityKgL,
  };
}
