import { createContext, useContext, useEffect, useRef, useState, type Dispatch, type KeyboardEvent, type PointerEvent, type SetStateAction } from 'react';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { Card, clamp, display, fixed, percent, rpmText, whole, type Display } from './charts';
import { cycleText } from './CycleViews';
import type { CarDesign, CarWarning } from './design';
import type { MapProgress } from './engineStore';
import {
  BRAKE_OVERRIDE_S, CLUTCH_DOWN, COOLANT_MOST_C, CRUISE_LEAST_MS, HOT_LIFTED_C, HOT_LIMIT_C, HOT_TORQUE_SHARE, MISFIRE_WINDOW_REVS, OIL_SWITCH_BAR,
  PEDAL_FAULT_TORQUE_SHARE, RED_HOT_C, STALL_RPM,
  advance, driveCar, fault, faults, fuelNow, lightsOf, messageOf, moveLever, pressCruise, pressStart, resetDrive, setPedal, startAutomatic, startDrive,
  toggleFault,
  type ClusterMessage, type CruiseButton, type DriveCar, type DriveState, type Gear, type LogLine, type PedalId,
} from './driveSim';
import { KMH } from './roadSim';

/* The Drive it step: the instrument cluster, the pedals and the gear lever, cruise control, the automatic run of the WLTC,
 * the faults the lab can set off and what the engine controller did about them. The drive itself is driveSim's; this
 * draws it and hands it the driver's moves. */

/** How many times faster than real time the drive's clock runs; nought holds it still. */
export type ClockRate = 0 | 1 | 10 | 60;
const clockRates: readonly { rate: ClockRate; name: string }[] = [
  { rate: 0, name: 'Paused' }, { rate: 1, name: 'Real time' }, { rate: 10, name: '10×' }, { rate: 60, name: '60×' },
];

/** A drive in progress. The car lab holds it, so the drive is where it was left when a person comes back to the step. */
export interface DriveSession { car: DriveCar; state: DriveState; rate: ClockRate }

/** The most of a frame's time the clock takes at once, in seconds of real time: a window left in the background stops
 * its frames, and the drive picks up where it was rather than leaping on by the minutes it was hidden. */
const MOST_FRAME_S = 0.1;

const ordinals = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];
/** "3rd", "reverse", "neutral". */
export const gearWord = (gear: Gear): string => gear === 'R' ? 'reverse' : gear === 'N' ? 'neutral' : ordinals[gear - 1]!;
/** What the cluster shows for the gear. */
const gearMark = (gear: Gear): string => String(gear);

export interface Words {
  shown: Display;
  units: Units;
  speed: (ms: number) => string;
  temperature: (celsius: number) => string;
  economy: (state: DriveState, car: DriveCar) => string;
}

export function words(units: Units): Words {
  const shown = display(units);
  const text = cycleText(units);
  return {
    shown, units,
    speed: ms => `${whole(shown.speed.number(Math.abs(ms) * KMH))} ${shown.speed.unit}`,
    temperature: celsius => shown.temperature(celsius + 273.15),
    economy: (state, car) => {
      if (!state.running) return 'engine stopped';
      if (state.fuelKgS === 0) return 'none burned';
      const now = fuelNow(state, car);
      return 'lPerH' in now ? shown.fuel.text(now.lPerH, 2) : text.economy(now.lPer100Km);
    },
  };
}

/** The "What is going on" line: what the car is doing this moment. */
export function driveGoing(session: DriveSession, units: Units): string {
  const { state, car } = session;
  const w = words(units);
  const gear = `in ${gearWord(state.gear)}`;
  if (state.auto) {
    const cycle = car.wltc.cycle;
    return `the automatic run is driving the ${cycle.name}: ${whole(state.auto.t)} of ${whole(cycle.speedsKmh.length - 1)} s, ${w.speed(state.speedMs)} ${gear}. Press a pedal or move the gear lever to take over.`;
  }
  if (!state.running) return 'the engine is stopped. Press the clutch all the way down, then Start engine.';
  const { cruise } = state;
  if (cruise.mode === 'holding') {
    return `cruise control is holding ${w.speed(cruise.setMs!)} ${gear} at about ${rpmText(Math.round(state.rpm / 100) * 100)}. Press the brake or clutch to cancel it; press RES + to resume.`;
  }
  const moving = Math.abs(state.speedMs) * KMH >= 1 ? `you are driving at ${w.speed(state.speedMs)} ${gear}` : `the car is standing ${gear}`;
  const ready = cruise.mode === 'ready'
    ? cruise.setMs === null ? ' Cruise control is on: press SET − to hold the speed you are at.' : ` Cruise control is on with ${w.speed(cruise.setMs)} set: press RES + to go back to it.`
    : '';
  return `${moving}, the engine at ${rpmText(state.rpm)}.${ready}`;
}

/* The cluster. */

/** The lights the drive can turn on, in the order the cluster shows them. */
const CLUSTER_LIGHTS = ['check-engine', 'reduced-power', 'oil-pressure', 'coolant-temperature', 'charging', 'low-fuel'];

const messageText: Record<ClusterMessage, string> = {
  stalled: 'Engine stalled: clutch down, then Start',
  'out-of-fuel': 'Out of fuel',
  oil: 'Oil pressure low: stop the engine',
  'hot-stop': 'Engine hot: stop safely',
  'hot-power': 'Engine hot: power reduced',
  misfire: 'Engine misfiring: drive gently',
  pedal: 'Pedal fault: power reduced',
};
const redMessages: ReadonlySet<ClusterMessage> = new Set(['oil', 'hot-stop', 'out-of-fuel']);

interface DialProps { label: string; value: number; most: number; minor: number; labelEvery: number; labelOf: (value: number) => string; red?: number; caption: string }

/** A round gauge: 270° of sweep from its lower left, round clockwise, to its lower right. */
function Dial({ label, value, most, minor, labelEvery, labelOf, red, caption }: DialProps) {
  const angle = (of: number): number => (-135 + 270 * clamp(of / most, 0, 1)) * Math.PI / 180;
  const at = (of: number, radius: number): [number, number] => [100 + radius * Math.sin(angle(of)), 100 - radius * Math.cos(angle(of))];
  const marks: number[] = [];
  for (let mark = 0; mark <= most + 1e-9; mark += minor) marks.push(mark);
  const arc = (from: number, to: number, radius: number): string => {
    const [x1, y1] = at(from, radius), [x2, y2] = at(to, radius);
    return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${(to - from) / most * 270 > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
  };
  const [tipX, tipY] = at(value, 74);
  return <svg className="car-lab-gauge" viewBox="0 0 200 200" role="img" aria-label={label}>
    <circle className="car-lab-gauge-face" cx={100} cy={100} r={97} />
    {red !== undefined && <path className="car-lab-gauge-red" d={arc(red, most, 86)} />}
    {marks.map(mark => {
      const labelled = Math.abs(mark / labelEvery - Math.round(mark / labelEvery)) < 1e-9;
      const [x1, y1] = at(mark, 90), [x2, y2] = at(mark, labelled ? 78 : 83), [tx, ty] = at(mark, 60);
      return <g key={mark}>
        <line className="car-lab-gauge-tick" x1={x1} y1={y1} x2={x2} y2={y2} />
        {labelled && <text x={tx} y={ty + 5} textAnchor="middle">{labelOf(mark)}</text>}
      </g>;
    })}
    <text className="car-lab-gauge-caption" x={100} y={150} textAnchor="middle">{caption}</text>
    <line className="car-lab-gauge-needle" x1={100} y1={100} x2={tipX} y2={tipY} />
    <circle className="car-lab-gauge-hub" cx={100} cy={100} r={7} />
  </svg>;
}

function Cluster({ session, warnings, w }: { session: DriveSession; warnings: readonly CarWarning[]; w: Words }) {
  const { state, car } = session;
  const { shown } = w;
  const lights = lightsOf(state);
  const message = messageOf(state);
  const us = shown.speed.unit === 'mph';
  const speedMost = us ? 160 : 240;
  const { cruise } = state;
  // Short, as a cluster's are: the readout gives cruise control half its width, under 80 px in a window about 1,230 px wide.
  const setSpeed = cruise.setMs === null ? null : whole(shown.speed.number(cruise.setMs * KMH));
  const cruiseText = cruise.mode === 'holding' ? `Cruise ${setSpeed}`
    : cruise.mode === 'ready' ? setSpeed === null ? 'Cruise on' : `Set ${setSpeed}` : 'Cruise off';
  const coolantShare = clamp((state.coolantC - 50) / (COOLANT_MOST_C - 50), 0, 1);
  const fuelShare = clamp(state.tankL / car.tankL, 0, 1);
  const tank = cycleText(w.units).volume(state.tankL);
  return <section className="car-lab-cluster" aria-label="Instrument cluster">
    <div className="car-lab-gauges">
      <Dial label={`Rev counter: ${rpmText(state.rpm)}, redline ${rpmText(car.engine.redlineRpm)}`} value={state.rpm} most={8000} minor={500} labelEvery={1000}
        labelOf={value => String(value / 1000)} red={car.engine.redlineRpm} caption="×1000 rpm" />
      <div className="car-lab-readout">
        <dl aria-label="Cluster readout">
          <div className="is-speed"><dt className="sr-only">Speed</dt><dd>{w.speed(state.speedMs)}</dd></div>
          <div className={`is-cruise is-${cruise.mode}`}><dt className="sr-only">Cruise control</dt><dd>{cruiseText}</dd></div>
          <div className="is-gear"><dt>Gear</dt><dd>{gearMark(state.gear)}</dd></div>
          <div className="is-rpm"><dt className="sr-only">Engine speed</dt><dd>{rpmText(state.rpm)}</dd></div>
          <div className="is-now"><dt>Now</dt><dd>{w.economy(state, car)}</dd></div>
          <div className="is-coolant"><dt>Coolant</dt><dd>{w.temperature(state.coolantC)}</dd></div>
          <div className="is-bar"><dt><span aria-hidden="true">C</span><span className="sr-only">Coolant gauge</span></dt>
            <dd><span className="car-lab-level" aria-hidden="true"><span className={state.coolantC >= RED_HOT_C ? 'is-red' : undefined} style={{ width: `${coolantShare * 100}%` }} /></span>
              <span aria-hidden="true">H</span><span className="sr-only">{percent(coolantShare, 0)} of the way to hot</span></dd></div>
          <div className="is-bar"><dt><span aria-hidden="true">E</span><span className="sr-only">Fuel left</span></dt>
            <dd><span className="car-lab-level" aria-hidden="true"><span className={lights['low-fuel'] ? 'is-amber' : undefined} style={{ width: `${fuelShare * 100}%` }} /></span>
              <span aria-hidden="true">F</span><span className="sr-only">{tank}</span></dd></div>
        </dl>
        <p className={`car-lab-cluster-message${message && redMessages.has(message) ? ' is-red' : ''}`} role="status">{message ? messageText[message] : ''}</p>
      </div>
      <Dial label={`Speedometer: ${w.speed(state.speedMs)}`} value={shown.speed.number(Math.abs(state.speedMs) * KMH)} most={speedMost} minor={us ? 10 : 20}
        labelEvery={us ? 20 : 40} labelOf={value => String(value)} caption={shown.speed.unit} />
    </div>
    <ul className="car-lab-tells" aria-label="Lights on the cluster">
      {CLUSTER_LIGHTS.map(id => {
        const warning = warnings.find(item => item.id === id)!;
        const lit = lights[id];
        return <li key={id} className={`is-${warning.color}${lit ? ' is-lit' : ''}${lit === 'flashing' ? ' is-flashing' : ''}`}>
          <span className="car-lab-tell" aria-hidden="true" />{warning.name}<span className="sr-only">, {lit ?? 'off'}</span>
        </li>;
      })}
      <li className={`is-green${cruise.mode === 'holding' ? ' is-lit' : ''}`}>
        <span className="car-lab-tell" aria-hidden="true" />Cruise<span className="sr-only">, {cruise.mode === 'holding' ? 'on' : 'off'}</span>
      </li>
    </ul>
  </section>;
}

/* The controls. */

/** The pad's height, in px: the pedal's travel is the track's height less the pad's. */
const PAD_PX = 36;

/** A pedal, pressed by dragging its pad down or with the arrow keys. It stays where it is left, as a pedal does under a foot. */
function Pedal({ name, value, onChange }: { name: string; value: number; onChange: (value: number) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const at = (event: PointerEvent<HTMLDivElement>): void => {
    const box = track.current!.getBoundingClientRect();
    onChange(clamp((event.clientY - box.top - PAD_PX / 2) / (box.height - PAD_PX), 0, 1));
  };
  const key = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by: Record<string, number> = { ArrowUp: 0.05, ArrowRight: 0.05, ArrowDown: -0.05, ArrowLeft: -0.05, PageUp: 0.25, PageDown: -0.25 };
    const to = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : event.key in by ? Math.round((value + by[event.key]!) * 100) / 100 : null;
    if (to === null) return;
    event.preventDefault();
    onChange(clamp(to, 0, 1));
  };
  const pressed = Math.round(value * 100);
  return <div className="car-lab-pedal">
    <div ref={track} className="car-lab-pedal-track" role="slider" tabIndex={0} aria-label={name} aria-orientation="vertical"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={pressed} aria-valuetext={`${pressed} % pressed`} onKeyDown={key}
      onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); at(event); }}
      onPointerMove={event => { if (dragging.current) at(event); }}
      onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
      <span className="car-lab-pedal-pad" style={{ top: `calc((100% - ${PAD_PX}px) * ${value})` }} />
    </div>
    <span className="car-lab-pedal-name" aria-hidden="true">{name}</span>
    <span className="car-lab-quiet" aria-hidden="true">{pressed} %</span>
  </div>;
}

/* The gear lever's gate: reverse and the odd gears across the top, the even gears across the bottom, neutral the bar
 * between. */
const GATE = { left: 22, spacing: 40, top: 30, middle: 70, bottom: 110, height: 140 };
interface Slot { gear: Gear; x: number; y: number }
function gateSlots(gears: number): Slot[] {
  const column = (index: number): number => GATE.left + GATE.spacing * index;
  const slots: Slot[] = [{ gear: 'R', x: column(0), y: GATE.top }];
  for (let gear = 1; gear <= gears; gear++) slots.push({ gear, x: column(Math.ceil(gear / 2)), y: gear % 2 ? GATE.top : GATE.bottom });
  return slots;
}

function GearGate({ gear, gears, onMove }: { gear: Gear; gears: number; onMove: (to: Gear) => void }) {
  const slots = gateSlots(gears);
  const last = slots[slots.length - 1]!.x;
  const neutral: Slot = { gear: 'N', x: (slots[1]!.x + slots[3]!.x) / 2, y: GATE.middle };
  const width = last + 56;
  const svg = useRef<SVGSVGElement>(null);
  const [held, setHeld] = useState<[number, number] | null>(null);
  // The knob follows the pointer along the gate: the nearest point of the bar or of a slot.
  const along = (event: PointerEvent<SVGSVGElement>): [number, number] => {
    const box = svg.current!.getBoundingClientRect();
    const px = (event.clientX - box.left) * width / box.width, py = (event.clientY - box.top) * GATE.height / box.height;
    const candidates: [number, number][] = [[clamp(px, slots[0]!.x, last), GATE.middle]];
    for (const slot of slots) candidates.push([slot.x, slot.y < GATE.middle ? clamp(py, slot.y, GATE.middle) : clamp(py, GATE.middle, slot.y)]);
    return candidates.reduce((best, point) => Math.hypot(point[0] - px, point[1] - py) < Math.hypot(best[0] - px, best[1] - py) ? point : best);
  };
  // Let go less than halfway along a slot, the lever springs back to neutral.
  const dropped = ([x, y]: [number, number]): Gear => {
    const reach = (y - GATE.middle) / (GATE.bottom - GATE.middle);
    if (Math.abs(reach) < 0.5) return 'N';
    return slots.find(slot => Math.abs(slot.x - x) < 1 && Math.sign(slot.y - GATE.middle) === Math.sign(reach))?.gear ?? 'N';
  };
  const knob = held ?? (() => { const slot = slots.find(item => item.gear === gear) ?? neutral; return [slot.x, slot.y] as [number, number]; })();
  return <div className="car-lab-gate" style={{ width }}>
    <svg ref={svg} width={width} height={GATE.height} viewBox={`0 0 ${width} ${GATE.height}`} aria-hidden="true"
      onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); setHeld(along(event)); }}
      onPointerMove={event => { if (held) setHeld(along(event)); }}
      onPointerUp={() => { if (held) { onMove(dropped(held)); setHeld(null); } }} onPointerCancel={() => setHeld(null)}>
      <rect className="car-lab-gate-plate" x={2} y={2} width={width - 4} height={GATE.height - 4} rx={12} />
      <path className="car-lab-gate-slot" d={[`M ${slots[0]!.x} ${GATE.middle} H ${last}`, ...slots.map(slot => `M ${slot.x} ${GATE.middle} V ${slot.y}`)].join(' ')} />
      <circle className="car-lab-gate-knob" cx={knob[0]} cy={knob[1]} r={13} />
      <text className="car-lab-gate-mark" x={knob[0]} y={knob[1] + 5} textAnchor="middle">{held ? '' : gearMark(gear)}</text>
    </svg>
    <div role="group" aria-label="Gear lever">
      {[...slots, { ...neutral, x: last + 30 }].map(slot => {
        const top = slot.gear === 'N' ? GATE.middle : slot.y < GATE.middle ? slot.y - 20 : slot.y + 20;
        return <button key={String(slot.gear)} type="button" className="car-lab-gate-gear" style={{ left: slot.x, top }} aria-pressed={slot.gear === gear}
          aria-label={slot.gear === 'R' ? 'Gear R, reverse' : slot.gear === 'N' ? 'Gear N, neutral' : `Gear ${slot.gear}`} onClick={() => onMove(slot.gear)}>
          {gearMark(slot.gear)}
        </button>;
      })}
    </div>
  </div>;
}

/** What a refused move tells the driver, beside the controls. */
function refusalText(line: LogLine, car: DriveCar, w: Words): string | null {
  switch (line.kind) {
    case 'gear-refused':
      if (line.why === 'clutch') return `Press the clutch past ${percent(CLUTCH_DOWN, 0)} to move the lever into ${gearWord(line.gear)}.`;
      if (line.why === 'moving') return line.gear === 'R' ? 'Stop the car before you select reverse.' : 'Stop the car before you select a forward gear.';
      return `${ordinals[(line.gear as number) - 1]} would turn the engine at ${rpmText(line.rpm!)}, past its ${rpmText(car.engine.fuelCutRpm)} fuel cut. Slow down first.`;
    case 'start-refused': return `Press the clutch past ${percent(CLUTCH_DOWN, 0)} to start the engine.`;
    case 'cruise-refused':
      switch (line.why) {
        case 'off': return 'Press CRUISE first to switch cruise control on.';
        case 'slow': return `Cruise control holds no speed under ${w.speed(CRUISE_LEAST_MS)}.`;
        case 'gear': return 'Cruise control needs the engine running in a forward gear.';
        case 'clutch': return 'Let the clutch out first.';
        case 'brake': return 'Let the brake go first.';
        case 'nothing-set': return 'No speed is set yet: press SET − at the speed to hold.';
        case 'unavailable': return `Cruise control is off while the accelerator pedal’s sensors disagree (${fault('pedal-sensor').code}).`;
      }
      return null;
    default: return null;
  }
}

const takenBy: Record<'accelerator' | 'brake' | 'clutch' | 'lever' | 'cruise' | 'start', string> = {
  accelerator: 'accelerator pressed', brake: 'brake pressed', clutch: 'clutch pressed', lever: 'gear lever moved', cruise: 'a cruise control button pressed', start: 'Start pressed',
};

/** A line of the controller's log, as what was done and why. Refused moves are told beside the controls instead. */
function logText(line: LogLine, car: DriveCar, w: Words): { action: string; reason: string } | null {
  const { shown } = w;
  switch (line.kind) {
    case 'cruise-on': return { action: 'Cruise control on', reason: 'CRUISE pressed; SET − holds the speed you are at' };
    case 'cruise-off': return { action: 'Cruise control off', reason: 'CRUISE pressed' };
    case 'cruise-set': return { action: `Cruise holding ${w.speed(line.setMs)}`, reason: 'SET − pressed' };
    case 'cruise-resume': return { action: `Cruise holding ${w.speed(line.setMs)} again`, reason: 'RES + pressed' };
    case 'cruise-change': return { action: `Cruise set to ${w.speed(line.setMs)}`, reason: `SET − lowers it and RES + raises it, one ${shown.speed.unit} a press` };
    case 'cruise-cancel': {
      const why = { brake: 'brake pressed', clutch: 'clutch pressed', button: 'CANCEL pressed', neutral: 'gear lever moved to neutral', stall: 'the engine stopped',
        'pedal-sensor': 'the accelerator pedal’s sensors disagree, so cruise control is off until they agree' }[line.by];
      return { action: 'Cruise cancelled', reason: why };
    }
    case 'brake-override': return { action: 'Engine torque cut', reason: `brake and accelerator held together for ${BRAKE_OVERRIDE_S} s: the brake wins` };
    case 'start': return { action: 'Engine started', reason: 'Start pressed with the clutch down' };
    case 'stall': return { action: 'Engine stalled', reason: `engine speed fell under ${rpmText(STALL_RPM)} at ${w.speed(line.speedMs)}` };
    case 'out-of-fuel': return { action: 'Engine stopped', reason: 'the tank is empty' };
    case 'auto-start': return { action: 'Automatic run started', reason: `driving the ${car.wltc.cycle.name} in the gears of the fuel step` };
    case 'auto-end': {
      const text = cycleText(w.units), liters = line.fuelKg / car.engine.fuel.densityKgL;
      return { action: 'Automatic run finished', reason: `${text.distance(line.distanceKm)} on ${text.volume(liters)}, ${text.economy(liters / line.distanceKm * 100)}` };
    }
    case 'take-over': return { action: 'Driver took over', reason: `${takenBy[line.by]} ${whole(line.cycleS)} s into the WLTC, at ${w.speed(line.speedMs)}` };
    case 'fault-on': return { action: `Fault set off: ${fault(line.fault).name}`, reason: fault(line.fault).cause };
    case 'fault-off': return { action: `Fault repaired: ${fault(line.fault).name}`, reason: 'its code stays stored until Clear codes in Service, or Stop and reset, erases it' };
    case 'hot-limit': return { action: `Fan on full, torque limited to ${percent(HOT_TORQUE_SHARE, 0)}`,
      reason: `coolant ${w.temperature(line.coolantC)}, over the ${w.temperature(HOT_LIMIT_C)} limit; code ${fault('overheating').code} stored` };
    case 'hot-red': return { action: 'Engine temperature light on', reason: `coolant ${w.temperature(line.coolantC)}: stop safely and switch the engine off` };
    case 'hot-lifted': return { action: 'Torque limit lifted', reason: `coolant back to ${w.temperature(line.coolantC)}, under ${w.temperature(HOT_LIFTED_C)}` };
    case 'oil-low': return { action: `Oil pressure light on, code ${fault('oil-pressure').code} stored`,
      reason: `${shown.pressure.text(line.bar)} at ${rpmText(line.rpm)}, under the ${shown.pressure.text(OIL_SWITCH_BAR)} the switch closes at` };
    case 'misfire-counted': return { action: `Check engine light flashing, code ${fault('misfire').code} stored`,
      reason: `cylinder 3 has not fired for ${whole(MISFIRE_WINDOW_REVS)} revolutions, enough to overheat the catalytic converter` };
    case 'cylinder-cut': return { action: 'Fuel to cylinder 3 cut', reason: 'its unburnt fuel would overheat the catalytic converter; the check engine light stays on' };
    case 'cylinder-restored': return { action: 'Fuel to cylinder 3 restored', reason: 'the misfire is repaired' };
    case 'pedal-disagree': return { action: `Power reduced, code ${fault('pedal-sensor').code} stored`,
      reason: `the pedal’s sensors read ${fixed(line.sensor1V, 2)} V and ${fixed(line.sensor2V, 2)} V, and the second should read half the first; torque held to ${percent(PEDAL_FAULT_TORQUE_SHARE, 0)} and cruise control off` };
    case 'pedal-agree': return { action: 'Full power back', reason: 'the accelerator pedal’s sensors agree again' };
    case 'codes-cleared': return { action: `Trouble codes cleared: ${line.cleared.join(', ')}`,
      reason: 'Clear codes pressed in Service: the check engine light goes off and each monitor starts again' };
    case 'reset': return { action: 'Drive reset', reason: 'a new drive: faults repaired and codes cleared' };
    default: return null;
  }
}

/** The seconds since the drive started, as the log shows them. */
export const clock = (t: number): string => `${whole(Math.floor(t))} s`;
/** The log's newest lines shown. */
const LOG_SHOWN = 10;

/** What a step that reads the drive shows until the engine's map is simulated. */
export function Simulating({ progress, why = 'The drive needs the engine’s torque and fuel at every speed and load. The page stays usable meanwhile.' }: { progress: MapProgress; why?: string }) {
  return <div className="car-lab-simulating" aria-live="polite">
    <p><strong>Simulating the engine:</strong> {progress.done} of {progress.of} engine speeds.</p>
    <progress max={Math.max(progress.of, 1)} value={progress.done} aria-label="Engine speeds simulated" />
    <p className="car-lab-quiet">{why}</p>
  </div>;
}

export type SessionSetter = Dispatch<SetStateAction<DriveSession | null>>;

/** The drive's clock is held, as it is while the car lab's tab is not the one shown, so the drive waits where it was. */
export const DriveHeld = createContext(false);

/** Starts the drive once the engine's map is in, and runs its clock while the step that calls it is open. The Drive it
 * and Service steps both read the one drive, and only one of them is open at a time, so only one clock runs. */
export function useDriveSession(design: CarDesign, map: MapProgress['map'], session: DriveSession | null, onSession: SessionSetter): void {
  const ready = session !== null;
  const rate = session?.rate ?? 0;
  const held = useContext(DriveHeld);

  useEffect(() => {
    if (!map || ready) return;
    const car = driveCar(design, map);
    onSession(current => current ?? { car, state: startDrive(car), rate: 1 });
  }, [design, map, ready, onSession]);

  // Each frame moves the drive on by the frame's time at the chosen rate.
  useEffect(() => {
    if (!ready || rate === 0 || held) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function tick(now: number) {
      const seconds = Math.min((now - last) / 1000, MOST_FRAME_S) * rate;
      last = now;
      if (seconds > 0) onSession(current => current && { ...current, state: advance(current.state, current.car, seconds) });
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, rate, held, onSession]);
}

/** The drive's clock: how fast it runs, and how long the drive has gone on. */
export function ClockButtons({ session, onSession }: { session: DriveSession; onSession: SessionSetter }) {
  return <>
    <div className="car-lab-drive-row" role="group" aria-label="Clock">
      {clockRates.map(item => <button key={item.rate} type="button" aria-pressed={item.rate === session.rate} className={item.rate === session.rate ? 'is-on' : undefined}
        onClick={() => onSession(current => current && { ...current, rate: item.rate })}>{item.name}</button>)}
    </div>
    <p className="car-lab-quiet">Drive time {clock(session.state.t)}</p>
  </>;
}

interface DriveViewProps {
  design: CarDesign;
  progress: MapProgress;
  session: DriveSession | null;
  onSession: SessionSetter;
}

export function DriveView({ design, progress, session, onSession }: DriveViewProps) {
  const units = useUnits();
  const w = words(units);
  useDriveSession(design, progress.map, session, onSession);

  if (!session) return <Simulating progress={progress} />;
  const { state, car } = session;
  const drive = (change: (state: DriveState, car: DriveCar) => DriveState) =>
    onSession(current => current && { ...current, state: change(current.state, current.car) });
  const stepMs = w.shown.speed.model(1) / KMH;
  const newest = state.log[state.log.length - 1];
  const notice = newest ? refusalText(newest, car, w) : null;
  // A line's place among every line the drive has logged stays the same as older lines drop off the front of the log.
  const first = state.logged - state.log.length;
  const lines = state.log.map((line, index) => ({ line, n: first + index, text: logText(line, car, w) })).filter(item => item.text).slice(-LOG_SHOWN).reverse();
  const cruiseButtons: readonly { id: CruiseButton; name: string }[] = [
    { id: 'cruise', name: 'CRUISE' }, { id: 'set', name: 'SET −' }, { id: 'resume', name: 'RES +' }, { id: 'cancel', name: 'CANCEL' },
  ];
  const pedals: readonly { id: PedalId; name: string }[] = [{ id: 'clutch', name: 'Clutch' }, { id: 'brake', name: 'Brake' }, { id: 'accelerator', name: 'Accelerator' }];
  const cycleSeconds = car.wltc.cycle.speedsKmh.length - 1;

  return <div className="car-lab-drive"><div className="car-lab-drive-grid">
    <div className="car-lab-drive-main">
      <Cluster session={session} warnings={design.warnings} w={w} />
      <p className="car-lab-quiet">Road: flat and dry, air at {w.temperature(Math.round(car.airC))}.</p>
      <Card name="Controls" hint="Drag the pedals and the lever, or use the arrow keys. A pedal stays where you leave it.">
        <div className="car-lab-drive-controls">
          <div className="car-lab-pedals" role="group" aria-label="Pedals">
            {pedals.map(pedal => <Pedal key={pedal.id} name={pedal.name} value={state.pedals[pedal.id]} onChange={value => drive(now => setPedal(now, pedal.id, value))} />)}
          </div>
          <GearGate gear={state.gear} gears={car.road.gearRatios.length} onMove={to => drive((now, seat) => moveLever(now, seat, to))} />
          <div className="car-lab-drive-buttons">
            <p className="car-lab-kicker">Engine</p>
            {/* Start engine and Run WLTC automatically are aria-disabled, not disabled, while they cannot act: a button
                disabled by its own press drops the focus to the page, and the keyboard and a screen reader lose their place. */}
            <div><button type="button" aria-disabled={state.running} onClick={() => drive(pressStart)}>{state.running ? 'Engine running' : 'Start engine'}</button></div>
            <p className="car-lab-kicker">Cruise control</p>
            <div className="car-lab-drive-row" role="group" aria-label="Cruise control">
              {cruiseButtons.map(button => <button key={button.id} type="button" aria-pressed={button.id === 'cruise' ? state.cruise.mode !== 'off' : undefined}
                className={button.id === 'cruise' && state.cruise.mode !== 'off' ? 'is-on' : undefined}
                onClick={() => drive(now => pressCruise(now, button.id, stepMs))}>{button.name}</button>)}
            </div>
            <p className="car-lab-kicker">Automatic run</p>
            <div className="car-lab-drive-row">
              {/* Pressed again during the run, startAutomatic would start it over from standing. */}
              <button type="button" aria-disabled={state.auto !== null} onClick={() => drive((now, seat) => now.auto ? now : startAutomatic(now, seat))}>Run WLTC automatically</button>
              <button type="button" onClick={() => drive(resetDrive)}>Stop and reset</button>
            </div>
            {state.auto && <p className="car-lab-quiet">{whole(state.auto.t)} of {whole(cycleSeconds)} s of the WLTC, at most {fixed(state.auto.furthestKmh, 1)} km/h off its speed so far.</p>}
            <p className="car-lab-kicker">Clock</p>
            <ClockButtons session={session} onSession={onSession} />
          </div>
        </div>
        <p className="car-lab-drive-notice" role="status">{notice ?? ''}</p>
      </Card>
    </div>
    <div className="car-lab-drive-side">
      <Card name="Inject a fault" hint="See the warning and what the engine controller does. Press a fault again to repair it.">
        <div className="car-lab-faults">
          {faults.map(item => <button key={item.id} type="button" aria-pressed={state.faults[item.id]} onClick={() => drive(now => toggleFault(now, item.id))}>
            <span>{item.name}</span><span className="car-lab-code">{item.code}</span>
          </button>)}
        </div>
      </Card>
      <Card name="What the engine controller did" hint="Newest first, by the drive’s clock.">
        <div role="log" aria-label="What the engine controller did">
          <ol className="car-lab-log">
            {lines.map(({ line, n, text }) => <li key={n}>
              <span className="car-lab-log-time">{clock(line.t)}</span>
              <span><strong>{text!.action}</strong><span>{text!.reason}</span></span>
            </li>)}
          </ol>
        </div>
        <h5 className="car-lab-kicker">Stored trouble codes</h5>
        {state.codes.length ? <ul className="car-lab-codes" aria-label="Stored trouble codes">
          {state.codes.map(code => <li key={code.code}>
            <span className="car-lab-code">{code.code}</span>{faults.find(item => item.code === code.code)?.codeTitle}<span className="car-lab-quiet">, stored at {clock(code.t)}</span>
          </li>)}
        </ul> : <p className="car-lab-quiet">None yet.</p>}
      </Card>
    </div>
  </div></div>;
}
