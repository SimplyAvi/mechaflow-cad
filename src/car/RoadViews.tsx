import { useId, useMemo, useRef, useState, type PointerEvent } from 'react';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { Card, Reading, clamp, display, figures, fixed, linear, percent, roundStep, rpmText, ticks, useWidth, whole, type Display } from './charts';
import { spoilerPitch, tireSize, type CarDesign, type CarSpec } from './design';
import type { EngineMap } from './engineSim';
import type { MapProgress } from './engineStore';
import { Figure } from './Figure';
import {
  KMH, airDragN, dragBuildUp, engineRpmAt, fastest, gearCurve, roadCar, roadModel, roadPowerKw, roadSpeedMs, shownShares, spoilerStudyPitches, sprint,
  topSpeeds,
  type DragBuildUp, type DragFeatureId, type GearTop, type RoadCar,
} from './roadSim';

/* Figures as they read on screen. */

const ordinals = ['1st', '2nd', '3rd', '4th', '5th', '6th'];
/** "1st, 2nd and 3rd". */
const inWords = (gears: readonly number[]): string => {
  const names = gears.map(gear => ordinals[gear - 1]!);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0]!;
};
/** The speeds the readouts are quoted at, in km/h: round figures in the unit system on screen. */
export const quotedSpeeds = (shown: Display): { cruise: [number, number]; sprint: number } =>
  shown.speed.unit === 'mph' ? { cruise: [shown.speed.model(60), shown.speed.model(75)], sprint: shown.speed.model(60) } : { cruise: [100, 120], sprint: 100 };
/** "209 km/h in 5th". */
export const topSpeedText = (shown: Display, top: GearTop): string => `${shown.speed.text(top.speedMs * KMH)} in ${ordinals[top.gear - 1]}`;
export const dragCoefficientText = (cd: number): string => fixed(cd, 3);
/** A share of the drag coefficient as one line of the build-up adds it or takes it off. */
const shareText = (cd: number): string => `${cd < -0.00005 ? '−' : ''}${fixed(Math.abs(cd), 4)}`;
const changeText = (cd: number): string => cd < -0.00005 ? `takes off ${fixed(-cd, 4)}` : `adds ${fixed(Math.abs(cd), 4)}`;
export const pitchText = (deg: number): string => `${deg}°`;

/* The drag build-up. */

type Point = readonly [number, number];
const along = (from: Point, to: Point, share: number): Point => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
/** A curve from one point to another, pulled toward a third, as the points along it between two shares of its length. */
const bend = (from: Point, pull: Point, to: Point, start = 0, end = 1): Point[] =>
  Array.from({ length: 9 }, (_item, i) => {
    const t = start + (end - start) * i / 8;
    return along(along(from, pull, t), along(pull, to, t), t);
  });

/** The car from the side, in millimeters from its nose and up from the road. Its length, height, wheelbase, overhangs,
 * ground clearance and wheels are the design's; the outline between them is a sketch of a hatchback, split where one
 * feature of the drag build-up ends and the next begins. */
function sideView(car: CarSpec) {
  const L = car.lengthMm, H = car.heightMm, floor = car.groundClearanceMm;
  const at = (x: number, y: number): Point => [x * L, y * H];
  const sill = floor + 0.07 * H;
  const noseLow: Point = [0.012 * L, sill], nose = at(0, 0.3), hoodEdge = at(0.035, 0.5), cowl = at(0.29, 0.66), screenTop = at(0.43, 0.985);
  const roofPull = at(0.55, 1.02), roofRear = at(0.845, 0.965), glassFoot = at(0.955, 0.66), tail = at(1, 0.58);
  const tailLow: Point = [0.985 * L, sill], floorRear: Point = [0.96 * L, floor], floorFront: Point = [0.04 * L, floor];
  const outline: { feature: DragFeatureId; points: Point[] }[] = [
    { feature: 'front', points: [floorFront, noseLow, nose, ...bend(nose, hoodEdge, cowl, 0, 0.5)] },
    { feature: 'screen', points: [...bend(nose, hoodEdge, cowl, 0.5, 1), screenTop] },
    { feature: 'roof', points: bend(screenTop, roofPull, roofRear) },
    { feature: 'rear', points: [roofRear, ...bend(glassFoot, at(1, 0.66), tail), tailLow, floorRear] },
    { feature: 'underbody', points: [floorRear, floorFront] },
  ];
  const radius = tireSize(car.tire.size).diameterMm / 2;
  const axles = [car.frontOverhangMm, car.frontOverhangMm + car.wheelbaseMm];
  return {
    outline, radius, axles,
    glass: [at(0.31, 0.67), at(0.44, 0.95), at(0.8, 0.93), at(0.9, 0.69)],
    mirror: at(0.315, 0.69),
    grille: [at(0.004, 0.17), at(0.001, 0.28)] as const,
    liftFoot: at(0.55, 1.04),
    // The spoiler carries on from the roof's rear edge: 30 % as long as the rear window's slope, as in the study its drag comes from.
    spoiler: { hinge: roofRear, lengthMm: 0.3 * Math.hypot(glassFoot[0] - roofRear[0], glassFoot[1] - roofRear[1]), roofDeg: Math.atan2(roofRear[1] - roofPull[1], roofRear[0] - roofPull[0]) * 180 / Math.PI },
  };
}

/** How far the pointer travels up the screen to tilt the spoiler one degree: little enough that the whole range is
 * reached inside the picture, since a pointer let go over a bar above it picks that bar. */
const PIXELS_PER_DEGREE = 2;

interface SideViewProps { car: CarSpec; width: number; picked: DragFeatureId; onPick: (id: DragFeatureId) => void; pitch: number; onPitch: (deg: number) => void }

function SideView({ car, width, picked, onPick, pitch, onPitch }: SideViewProps) {
  const view = useMemo(() => sideView(car), [car]);
  const grabbed = useRef<{ y: number; pitch: number } | null>(null);
  const edge = 10, liftRoom = 30;
  const scale = (width - 2 * edge) / car.lengthMm;
  const height = Math.round(car.heightMm * scale) + liftRoom + 8;
  const x = (mm: number): number => edge + mm * scale, y = (mm: number): number => liftRoom + (car.heightMm - mm) * scale;
  const path = (points: readonly Point[]): string => points.map(([px, py], i) => `${i ? 'L' : 'M'} ${x(px).toFixed(1)} ${y(py).toFixed(1)}`).join(' ');
  const body = `${view.outline.map((part, i) => path(part.points).replace(/^M/, i ? 'L' : 'M')).join(' ')} Z`;
  const [liftX, liftY] = [x(view.liftFoot[0]), y(view.liftFoot[1])];
  const marks: Record<DragFeatureId, string> = {
    ...Object.fromEntries(view.outline.map(part => [part.feature, path(part.points)])) as Record<'front' | 'screen' | 'roof' | 'rear' | 'underbody', string>,
    surface: `${path(view.glass)} Z`,
    cooling: path(view.grille),
    wheels: '',
    lift: `M ${liftX} ${liftY} V ${liftY - 22} M ${liftX - 5} ${liftY - 15} L ${liftX} ${liftY - 23} L ${liftX + 5} ${liftY - 15}`,
  };
  const wheelRadius = view.radius * scale;
  const pick = (id: DragFeatureId) => ({ onPointerEnter: () => onPick(id), onPointerDown: () => onPick(id) });
  const slope = (view.spoiler.roofDeg + pitch) * Math.PI / 180;
  const [hingeX, hingeY] = [x(view.spoiler.hinge[0]), y(view.spoiler.hinge[1])];
  const [tipX, tipY] = [x(view.spoiler.hinge[0] + view.spoiler.lengthMm * Math.cos(slope)), y(view.spoiler.hinge[1] + view.spoiler.lengthMm * Math.sin(slope))];
  return <svg className="car-lab-side" width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`The MF-1 from the side, to scale, with the part of the body each bar of the drag build-up stands for marked on it. Its roof spoiler is tilted up ${pitchText(pitch)}.`}>
    <line className="car-lab-road" x1={0} x2={width} y1={y(0)} y2={y(0)} />
    <path className="car-lab-body-shape" d={body} />
    <path className="car-lab-glass" d={marks.surface} />
    <ellipse className="car-lab-glass" cx={x(view.mirror[0])} cy={y(view.mirror[1])} rx={0.02 * car.lengthMm * scale} ry={0.03 * car.heightMm * scale} />
    {view.axles.map(axle => <g key={axle}>
      <circle className="car-lab-arch" cx={x(axle)} cy={y(view.radius)} r={wheelRadius + 0.012 * car.lengthMm * scale} />
      <circle className="car-lab-tire" cx={x(axle)} cy={y(view.radius)} r={wheelRadius} />
      <circle className="car-lab-rim" cx={x(axle)} cy={y(view.radius)} r={wheelRadius * 0.62} />
    </g>)}
    {(Object.keys(marks) as DragFeatureId[]).map(id => <g key={id} className={`car-lab-zone${id === picked ? ' is-picked' : ''}`} {...pick(id)}>
      {id === 'wheels' ? view.axles.map(axle => <circle key={axle} cx={x(axle)} cy={y(view.radius)} r={wheelRadius} />) : <path d={marks[id]} />}
      {id === 'surface' && <ellipse cx={x(view.mirror[0])} cy={y(view.mirror[1])} rx={0.02 * car.lengthMm * scale} ry={0.03 * car.heightMm * scale} />}
    </g>)}
    <line className="car-lab-spoiler" x1={hingeX} y1={hingeY} x2={tipX} y2={tipY} />
    <circle className="car-lab-point" cx={tipX} cy={tipY} r={6} />
    <rect className="car-lab-hit is-drag is-tilt" x={hingeX - 14} y={hingeY - 34} width={Math.max(44, tipX - hingeX + 28)} height={56}
      onPointerDown={event => { grabbed.current = { y: event.clientY, pitch }; event.currentTarget.setPointerCapture(event.pointerId); onPick('rear'); }}
      onPointerMove={event => { if (grabbed.current) onPitch(grabbed.current.pitch + (grabbed.current.y - event.clientY) / PIXELS_PER_DEGREE); }}
      onPointerUp={() => { grabbed.current = null; }} onPointerCancel={() => { grabbed.current = null; }} />
  </svg>;
}

function DragCard({ design, build, pitch, onPitch }: { design: CarDesign; build: DragBuildUp; pitch: number; onPitch: (deg: number) => void }) {
  const units = useUnits();
  const shown = display(units);
  const { car } = design;
  const [box, width] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<DragFeatureId>('wheels');
  const road = roadCar(design, build.cd);
  const { shares, total } = shownShares(build);
  const largest = Math.max(...build.features.map(feature => feature.cd));
  const feature = build.features.find(item => item.id === picked)!;
  const [, cruise] = quotedSpeeds(shown).cruise;
  const dragN = airDragN(road, cruise / KMH);
  const length = (mm: number): string => units.text('length', mm, { digits: 4 });
  const pick = (id: DragFeatureId) => ({ onClick: () => setPicked(id), onFocus: () => setPicked(id), onPointerEnter: () => setPicked(id) });
  const designed = car.aero.spoilerPitchDeg;
  const tilt = (deg: number): void => {
    onPitch(clamp(Math.round(deg), spoilerPitch.leastDeg, spoilerPitch.mostDeg));
    setPicked('rear');
  };

  return <Card name="Drag build-up" hint="Each part of the body adds its share to the drag coefficient. Point at a bar or at the car, or press a bar, to see what it stands for. Drag the orange tip of the roof spoiler up, or move its slider, to tilt it.">
    <p className="car-lab-chart-title">Drag coefficient, built up from the body’s shape</p>
    <ul className="car-lab-bars" aria-label="Drag coefficient by feature">
      {build.features.map((item, i) => <li key={item.id}>
        <button type="button" aria-pressed={item.id === picked} {...pick(item.id)}>
          <span>{item.name}</span>
          <span className="car-lab-bar-track" aria-hidden="true"><span style={{ width: `${item.cd / largest * 100}%` }} /></span>
          <span>{fixed(shares[i]!, 4)}</span>
        </button>
      </li>)}
      <li className="is-total"><span>MF-1, all together</span><span /><span>{fixed(total, 4)}</span></li>
    </ul>
    <div ref={box}><SideView car={car} width={width} picked={picked} onPick={setPicked} pitch={pitch} onPitch={tilt} /></div>
    <p className="car-lab-quiet">Side view to scale: {length(car.lengthMm)} long, {length(car.heightMm)} high, {length(car.wheelbaseMm)} between the axles. The outline between them is a sketch.</p>
    <label className="car-lab-slider">Roof spoiler angle, {pitchText(pitch)}
      <input type="range" min={spoilerPitch.leastDeg} max={spoilerPitch.mostDeg} step={1} value={pitch}
        aria-valuetext={pitch ? `tilted up ${pitchText(pitch)} from the line of the roof` : 'in line with the roof'} onChange={event => tilt(Number(event.target.value))} />
    </label>
    <p className="car-lab-quiet">The spoiler’s effect is an estimate: what a study of a roof spoiler on a simplified hatchback body found in line with the roof, {spoilerStudyPitches.slice(1).map(deg => `at ${pitchText(deg)}`).join(' and ')} (Cheng and Mansor, 2017), with straight lines between.</p>
    <Reading label="The feature picked" items={[
      ['Feature', feature.name],
      ['Its drag coefficient', fixed(shares[build.features.indexOf(feature)]!, 4), `${percent(feature.cd / build.cd, 0)} of the car’s`],
      ...feature.lines.map(line => [line.name, line.form, line.rating === null ? changeText(line.cd) : `rated ${line.rating}`] as const),
    ]} />
    <Reading label="The car’s drag" items={[
      ['Drag coefficient', dragCoefficientText(build.cd), pitch === designed ? 'as designed' : `the design has ${dragCoefficientText(dragBuildUp(car).cd)}`],
      ['Roof spoiler', pitch ? `tilted up ${pitchText(pitch)}` : 'in line with the roof', pitch === designed ? 'as designed' : `the design has ${pitchText(designed)}`],
      ['Frontal area', units.text('area', car.frontalAreaM2 * 1e6, { unit: units.system === 'us' ? 'ft²' : 'm²' })],
      ['Drag area', units.text('area', road.dragAreaM2 * 1e6, { unit: units.system === 'us' ? 'ft²' : 'm²' }), 'coefficient times frontal area'],
      [`Air drag at ${shown.speed.text(cruise)}`, shown.force.text(dragN)],
      ['Power it takes', shown.power.text(dragN * cruise / KMH / 1000)],
    ]} />
    <dl className="car-lab-figures is-totals" aria-label="Drag coefficient beside its target">
      <Figure label="Drag coefficient" value={`${dragCoefficientText(build.cd)} built up`}
        note={`The target was ${car.dragCoefficientTarget}. The method is a screening estimate, good to about 7 %; nothing here was measured in a wind tunnel.`} />
    </dl>
    <details className="car-lab-values">
      <summary>The build-up as a table</summary>
      <div className="car-lab-table is-short">
        <table aria-label="Drag build-up">
          <thead><tr><th scope="col">Feature</th><th scope="col">What is rated</th><th scope="col">MF-1’s form</th><th scope="col">Rating</th><th scope="col">Drag coefficient</th></tr></thead>
          <tbody>{build.features.flatMap(item => item.lines.map(line => <tr key={`${item.id}/${line.name}`}>
            <th scope="row">{item.name}</th><td>{line.name}</td><td>{line.form}</td><td>{line.rating ?? '–'}</td><td>{shareText(line.cd)}</td>
          </tr>))}</tbody>
        </table>
      </div>
    </details>
  </Card>;
}

/* Power in each gear against the road. */

/** The road speed the gear chart ends at, in km/h, and the 6th gear ratios that keep that gear's peak on it. */
const CHART_KMH = 300;
export const SIXTH = { tallest: 0.6, step: 0.01 };
/** The shortest 6th a person can set: a step under 5th, so the gears still fall in order. */
export const shortestSixth = (design: CarDesign): number => Math.round((design.drivetrain.gearRatios[4]! - SIXTH.step) * 100) / 100;

interface GearChartProps { car: RoadCar; map: EngineMap; tops: readonly (GearTop | null)[]; width: number; shown: Display; onPeak: (speedKmh: number) => void }

/** The moved gear's point, and how far in px the middle of a gear's number keeps from what it stands beside. A digit of
 * the chart's 11 px lettering reaches about 5 px from its middle with its halo. From the top speed's line it keeps 9;
 * from the middle of the moved gear's point, the point's radius and 7; and to the right of the line 20, because the
 * road's curve leans that way as it climbs past the peaks and is about 12 px out at the height of a number's top. */
const POINT_RADIUS = 7, NUMBER_ROOM = 9, POINT_ROOM = POINT_RADIUS + 7, ROAD_ROOM = 20;

/**
 * Where a gear's number stands along the chart, in px. It stands over its peak, but 5th peaks a few km/h past the top
 * speed and a 6th made nearly as short does too, which would put both numbers on the dashed line, on the road's curve
 * and on each other. So near the line a fixed gear's number steps to its left, clear of the moved gear's point as well,
 * and the moved gear's steps to its right, past the road's curve.
 */
export function gearNumberX(peakX: number, moved: boolean, topX: number, movedX: number): number {
  const nearLine = (at: number): boolean => at > topX - NUMBER_ROOM && at < topX + ROAD_ROOM;
  if (moved) return nearLine(peakX) ? topX + ROAD_ROOM : peakX;
  const besideMoved = Math.min(peakX, movedX - POINT_ROOM);
  return nearLine(besideMoved) ? topX - NUMBER_ROOM : besideMoved;
}

function GearChart({ car, map, tops, width, shown, onPeak }: GearChartProps) {
  const clip = useId().replace(/:/g, '');
  const dragging = useRef(false);
  const height = width < 420 ? 280 : 340, left = 40, right = 14, upper = 34, lower = height - 26;
  const curves = car.gearRatios.map((_ratio, index) => gearCurve(car, map, index + 1));
  const most = Math.max(...curves[0]!.map(point => point.wheelKw));
  const step = roundStep(shown.power.number(most), 4);
  const ceiling = shown.power.model(Math.ceil(shown.power.number(most) * 1.08 / step) * step);
  const x = linear(0, CHART_KMH, left, width - right), y = linear(0, ceiling, lower, upper);
  const top = fastest(tops);
  const road = Array.from({ length: 61 }, (_item, i) => i * CHART_KMH / 60).map(kmh => `${x(kmh).toFixed(1)} ${y(roadPowerKw(car, kmh / KMH)).toFixed(1)}`);
  const speedStep = roundStep(shown.speed.number(CHART_KMH), width < 420 ? 4 : 8);
  const peaks = curves.map(curve => curve.reduce((best, point) => (point.wheelKw > best.wheelKw ? point : best)));
  const topX = x(top.speedMs * KMH), movedX = x(peaks[peaks.length - 1]!.speedMs * KMH);
  const pick = (event: PointerEvent<SVGRectElement>): void => {
    const at = event.clientX - event.currentTarget.ownerSVGElement!.getBoundingClientRect().left;
    onPeak((at - left) / (width - right - left) * CHART_KMH);
  };
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`Power at the wheels in each of ${car.gearRatios.length} gears against road speed, with the power the road takes. The curves cross the road’s at each gear’s top speed; the car’s is ${topSpeedText(shown, top)}.`}>
    <defs><clipPath id={clip}><rect x={left} y={upper - 4} width={width - left - right} height={lower - upper + 4} /></clipPath></defs>
    {ticks(0, shown.power.number(ceiling), step).map(value => <g key={value}>
      <line className="car-lab-grid" x1={left} x2={width - right} y1={y(shown.power.model(value))} y2={y(shown.power.model(value))} />
      <text x={left - 6} y={y(shown.power.model(value)) + 4} textAnchor="end">{figures(value)}</text>
    </g>)}
    {ticks(0, shown.speed.number(CHART_KMH), speedStep).map(value => <text key={value} x={x(shown.speed.model(value))} y={lower + 16} textAnchor="middle">{whole(value)}</text>)}
    <g clipPath={`url(#${clip})`}>
      <path className="car-lab-full-load" d={`M ${road.join(' L ')}`} />
      {curves.map((curve, index) => <path key={index} className={`car-lab-line${index === curves.length - 1 ? ' is-moved' : ''}`}
        d={curve.map((point, i) => `${i ? 'L' : 'M'} ${x(point.speedMs * KMH).toFixed(1)} ${y(point.wheelKw).toFixed(1)}`).join(' ')} />)}
    </g>
    <line className="car-lab-reference" x1={topX} x2={topX} y1={upper - 16} y2={lower} />
    {peaks.map((peak, index) => {
      const last = index === peaks.length - 1;
      return <g key={index}>
        {last && <circle className="car-lab-point" cx={movedX} cy={y(peak.wheelKw)} r={POINT_RADIUS} />}
        <text className="car-lab-direct is-haloed" x={gearNumberX(x(peak.speedMs * KMH), last, topX, movedX)} y={y(peak.wheelKw) - (last ? 12 : 7)} textAnchor="middle">{index + 1}</text>
      </g>;
    })}
    <text className="car-lab-direct" x={topX - 6} y={upper - 20} textAnchor="end">top speed {topSpeedText(shown, top)}</text>
    <circle className="car-lab-best" cx={topX} cy={y(roadPowerKw(car, top.speedMs))} r={4} />
    <rect className="car-lab-hit is-drag" x={left} y={upper} width={width - left - right} height={lower - upper}
      onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
      onPointerMove={event => { if (dragging.current) pick(event); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }} />
  </svg>;
}

/** The car with another 6th gear. */
const regeared = (car: RoadCar, sixth: number): RoadCar => ({ ...car, gearRatios: [...car.gearRatios.slice(0, 5), sixth] });

/** What stopped a gear at its top speed, in words. */
const limitText = (top: GearTop): string => top.limit === 'redline' ? 'the redline' : 'the road taking all the power';

function GearCard({ design, map, cd, onRegeared }: { design: CarDesign; map: EngineMap; cd: number; onRegeared: () => void }) {
  const units = useUnits();
  const shown = display(units);
  const { engine } = design;
  const [box, width] = useWidth<HTMLDivElement>();
  const designed = design.drivetrain.gearRatios[5]!;
  const [sixth, setSixth] = useState(designed);
  const shortest = shortestSixth(design);
  const car = regeared(roadCar(design, cd), sixth);
  const tops = topSpeeds(car, engine, map);
  const quoted = quotedSpeeds(shown);
  const run = sprint(car, engine, map, quoted.sprint / KMH);
  const top = fastest(tops), inSixth = tops[5];
  const peakRpm = gearCurve(car, map, 6).reduce((best, point) => (point.wheelKw > best.wheelKw ? point : best)).rpm;
  const regear = (ratio: number): void => {
    const next = clamp(Math.round(ratio / SIXTH.step) * SIXTH.step, SIXTH.tallest, shortest);
    setSixth(Number(next.toFixed(2)));
    onRegeared();
  };
  // The peak of 6th sits where the pointer is: the ratio that puts the engine's peak-power speed at that road speed.
  const peakTo = (speedKmh: number): void => regear(sixth * roadSpeedMs(car, 6, peakRpm) * KMH / Math.max(speedKmh, 1));
  const speedPerThousand = (gear: number): string => shown.speed.figure(roadSpeedMs(car, gear, 1000) * KMH);

  return <Card name="Power in each gear" hint="Where a gear’s curve crosses the road’s, the car goes no faster in that gear. Drag the orange 6th gear peak, or move the slider, to regear it.">
    <p className="car-lab-chart-title">Power at the wheels in each gear and power the road takes, {shown.power.unit}, against road speed, {shown.speed.unit}</p>
    <div ref={box}><GearChart car={car} map={map} tops={tops} width={width} shown={shown} onPeak={peakTo} /></div>
    <ul className="car-lab-scale" aria-label="What the chart draws">
      <li><span className="is-line is-series" />gears 1 to 5</li>
      <li><span className="is-point" />6th gear, the one you move</li>
      <li><span className="is-line" />power the road takes</li>
      <li><span className="is-best" />top speed</li>
    </ul>
    <label className="car-lab-slider">6th gear ratio, {fixed(sixth, 2)}
      <input type="range" min={SIXTH.tallest} max={shortest} step={SIXTH.step} value={sixth} aria-valuetext={`${fixed(sixth, 2)} to 1`}
        onChange={event => regear(Number(event.target.value))} />
    </label>
    <Reading label="Top speed and 6th gear" items={[
      ['Top speed', topSpeedText(shown, top), `stopped by ${limitText(top)}`],
      ['6th gear ratio', fixed(sixth, 2), sixth === designed ? 'as designed' : `the design has ${fixed(designed, 2)}`],
      ['Top speed in 6th', inSixth ? shown.speed.text(inSixth.speedMs * KMH) : 'none', inSixth ? `at ${rpmText(inSixth.rpm)}` : 'too tall to hold any speed'],
      ...quoted.cruise.map(kmh => [`Engine speed at ${shown.speed.text(kmh)} in 6th`, rpmText(engineRpmAt(car, 6, kmh / KMH))] as const),
      [`0 to ${shown.speed.text(quoted.sprint)}`, run ? `${fixed(run.seconds, 1)} s` : 'not reached', run ? `through ${inWords(run.gears)}` : undefined],
    ]} />
    <p className="car-lab-quiet">On a level road in still air, with a {units.text('mass', roadModel.driverKg)} driver aboard: {units.text('mass', car.massKg, { digits: 4 })} in all.
      {' '}{percent(roadModel.drivelineEfficiency, 0)} of the engine’s power reaches the road, and the air is the engine’s test air, {units.text('density', roadModel.airDensityKgM3, { unit: units.system === 'us' ? 'lb/ft³' : 'kg/m³' })}.</p>
    <p className="car-lab-quiet">The gears drive the {design.drivetrain.drivenWheels.toLowerCase()} wheels through a {design.drivetrain.finalDrive} final drive; reverse is {design.drivetrain.reverseRatio}.
      {' '}The {design.car.tire.size} tires roll on a {units.text('length', design.car.tire.rollingRadiusMm)} radius, with a rolling resistance of {design.car.tire.rollingResistance}.</p>
    <details className="car-lab-values">
      <summary>Each gear as a table</summary>
      <div className="car-lab-table is-short">
        <table aria-label="Top speed in each gear">
          <thead><tr><th scope="col">Gear</th><th scope="col">Ratio</th><th scope="col">{shown.speed.unit} at 1,000 rpm</th><th scope="col">Top speed ({shown.speed.unit})</th>
            <th scope="col">Engine speed there (rpm)</th><th scope="col">Stopped by</th></tr></thead>
          <tbody>{tops.map((gearTop, index) => <tr key={index}>
            <th scope="row">{ordinals[index]}</th><td>{fixed(car.gearRatios[index]!, 2)}</td><td>{speedPerThousand(index + 1)}</td>
            <td>{gearTop ? shown.speed.figure(gearTop.speedMs * KMH, 4) : '–'}</td><td>{gearTop ? whole(gearTop.rpm) : '–'}</td>
            <td>{gearTop ? limitText(gearTop) : 'too tall to hold any speed'}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>
  </Card>;
}

/** The drag build-up, which needs no engine, beside each gear's power against the road, which waits for the engine's map. */
export function DragView({ design, progress, onRegeared }: { design: CarDesign; progress: MapProgress; onRegeared: () => void }) {
  const [pitch, setPitch] = useState(design.car.aero.spoilerPitchDeg);
  const build = useMemo(() => dragBuildUp(design.car, pitch), [design, pitch]);
  return <div className="car-lab-sim">
    <DragCard design={design} build={build} pitch={pitch} onPitch={setPitch} />
    {progress.map ? <GearCard design={design} map={progress.map} cd={build.cd} onRegeared={onRegeared} />
      : <div className="car-lab-simulating" aria-live="polite">
        <p><strong>Simulating the engine:</strong> {progress.done} of {progress.of} engine speeds.</p>
        <progress max={Math.max(progress.of, 1)} value={progress.done} aria-label="Engine speeds simulated" />
        <p className="car-lab-quiet">Top speed in each gear needs the engine’s power at every speed, so it waits for the engine’s simulation.</p>
      </div>}
  </div>;
}

/** What the car lab's rail and its Try this list quote from this step, for the car as designed. */
export function dragSummary(design: CarDesign, map: EngineMap | null, units: Units) {
  const shown = display(units);
  const build = dragBuildUp(design.car);
  const largest = build.features.reduce((best, feature) => (feature.cd > best.cd ? feature : best));
  const { shares, total } = shownShares(build);
  const largestCd = shares[build.features.indexOf(largest)]!;
  const tiltedCd = dragBuildUp(design.car, spoilerPitch.mostDeg).cd;
  if (!map) return { shown, build, total, largest, largestCd, tiltedCd, top: null };
  const car = roadCar(design, build.cd);
  const tall = regeared(car, SIXTH.tallest);
  const [, cruise] = quotedSpeeds(shown).cruise;
  return {
    shown, build, total, largest, largestCd, tiltedCd, cruise,
    top: fastest(topSpeeds(car, design.engine, map)), tiltedTop: fastest(topSpeeds(roadCar(design, tiltedCd), design.engine, map)),
    cruiseRpm: engineRpmAt(car, 6, cruise / KMH), tallRpm: engineRpmAt(tall, 6, cruise / KMH), tallTop: topSpeeds(tall, design.engine, map)[5]!,
  };
}
