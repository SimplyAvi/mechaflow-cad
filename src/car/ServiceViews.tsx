import { memo, useRef, useState, type PointerEvent } from 'react';
import { useUnits } from '../units/UnitsContext';
import { convert, type Units } from '../units/units';
import { Card, Reading, clamp, fixed, midSentence, percent, roundStep, rpmText, ticks, useWidth, whole } from './charts';
import { cycleText } from './CycleViews';
import type { CarDesign, Maintenance, ServiceAction, ServiceItem, ServiceTask } from './design';
import { ClockButtons, Simulating, clock, gearWord, useDriveSession, words, type DriveSession, type SessionSetter, type Words } from './DriveViews';
import { HOT_LIMIT_C, OIL_SWITCH_BAR, clearCodes, faultOfCode, lightsOf, misfireCount, pedalVolts, repairFault, type ClearedCodes, type DriveState } from './driveSim';
import type { MapProgress } from './engineStore';
import { dueKm, visitsFrom } from './maintenance';
import { useTick } from './tryThis';

/* The Service step: what a scan tool on the diagnostic connector reads from the engine controller during the drive of
 * the Drive it step, the part to replace for each stored code, and the maintenance schedule by the odometer. */

const KM_PER_MILE = convert('distance', 1, 'mi', 'km');

/** How far the schedule's chart reaches, in km: past the coolant's first change at 210,000 km to the visit after it. */
export const SCHEDULE_KM = 240_000;
/** The distance a year that the schedule's columns pair with 12 months. */
const YEAR_KM = 15_000;
/** The odometer moves in whole steps of the unit it is shown in. */
const ODOMETER_STEP: Record<Units['system'], number> = { metric: 1000, us: 500 };
/** The distance the step's "Try this" asks for: a round figure in each unit system. */
export const TRY_ODOMETER: Record<Units['system'], number> = { metric: 40_000, us: 25_000 };

/** A distance in the unit system's own unit, in km. */
export const kmOf = (shown: number, units: Units): number => units.system === 'us' ? shown * KM_PER_MILE : shown;

/** "a", "a and b", "a, b and c". */
export const andList = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;

/** The "What is going on" line while the scan tool reads the drive. */
export function serviceGoing(session: DriveSession, units: Units): string {
  const { state } = session;
  const w = words(units);
  const codes = state.codes.map(item => item.code);
  const stored = codes.length ? `${codes.length === 1 ? 'one code' : `${codes.length} codes`} stored, ${andList(codes)}` : 'no codes stored';
  const doing = state.running ? `at ${w.speed(state.speedMs)} in ${gearWord(state.gear)}` : 'with the engine stopped';
  return `the scan tool is reading the drive from Drive it, ${doing}: ${stored}, and the check engine light ${lightsOf(state)['check-engine'] ?? 'off'}.`;
}

/* The trouble codes. */

/** What the scan tool says of the last Clear codes. The drive time makes each clear's words new, so a screen reader
 * reads a second clear that ends as the first did. */
function clearedText({ t, cleared, stillFaulty, stillHot }: ClearedCodes, w: Words): string {
  const back = [
    stillFaulty.length ? `${andList(stillFaulty)} will come back: ${stillFaulty.length === 1 ? 'its fault is' : 'their faults are'} still there for the monitor to find. Replace the part, then clear the code again.` : '',
    stillHot.length ? `${andList(stillHot)} will come back: the thermostat is new, but the coolant is still over ${w.temperature(HOT_LIMIT_C)}. Let it cool, then clear the code again.` : '',
  ].filter(Boolean);
  const stays = cleared.length === 1 ? 'Its fault is repaired, so it stays cleared.' : 'Their faults are repaired, so they stay cleared.';
  return `Cleared ${andList(cleared)}, ${clock(t)} into the drive. ${back.length ? back.join(' ') : stays}`;
}

function TroubleCodes({ design, session, onSession, w }: { design: CarDesign; session: DriveSession; onSession: SessionSetter; w: Words }) {
  const { state } = session;
  const clearButton = useRef<HTMLButtonElement>(null);
  const change = (to: (state: DriveState) => DriveState) => onSession(current => current && { ...current, state: to(current.state) });
  const partName = (id: string): string => midSentence(design.parts.find(part => part.id === id)?.name ?? id);
  const frame = state.freezeFrame;
  const none = !state.codes.length;
  return <Card name="Trouble codes" hint="What a scan tool on the diagnostic connector reads from the engine controller.">
    <Reading label="Engine controller status" items={[
      ['Check engine light', lightsOf(state)['check-engine'] ?? 'off'],
      ['Stored codes', whole(state.codes.length)],
    ]} />
    {state.codes.length ? <ul className="car-lab-service-codes" aria-label="Trouble codes read">
      {state.codes.map(code => {
        const fault = faultOfCode(code.code)!;
        return <li key={code.code}>
          <p><span className="car-lab-code">{code.code}</span> <strong>{fault.codeTitle}</strong></p>
          <p className="car-lab-quiet">Stored {clock(code.t)} into the drive. Likely cause: {midSentence(fault.cause)}</p>
          {state.faults[fault.id]
            // "Install a new", not "Replace": two of the parts' names end "with ...", which would read as what replaces them.
            // The button goes once the part is new, so the focus moves on to Clear codes, the next thing to press.
            ? <button type="button" onClick={() => { change(now => repairFault(now, fault.id)); clearButton.current?.focus(); }}>Install a new {partName(fault.repair)}</button>
            : <p className="car-lab-service-fixed">Repaired: the {partName(fault.repair)} is new. Clear codes to erase the code.</p>}
        </li>;
      })}
    </ul> : <p className="car-lab-quiet">No codes stored. Inject a fault in Drive it, and the monitor that finds it stores its code here.</p>}
    {/* aria-disabled, not disabled, so the button keeps the focus once its press has cleared every code. */}
    <div><button type="button" ref={clearButton} aria-disabled={none} onClick={() => { if (!none) change(clearCodes); }}>Clear codes</button></div>
    <p className="car-lab-service-status" role="status">{state.lastClear ? clearedText(state.lastClear, w) : ''}</p>
    <h5 className="car-lab-kicker">Freeze frame</h5>
    {frame ? <>
      <p className="car-lab-quiet">The engine as it was when <span className="car-lab-code">{frame.code}</span> was stored, {clock(frame.t)} into the drive.</p>
      <Reading label="Freeze frame" items={[
        ['Engine speed', rpmText(frame.rpm)],
        ['Vehicle speed', w.speed(frame.speedMs)],
        ['Coolant temperature', w.temperature(frame.coolantC)],
        ['Calculated load', percent(frame.calculatedLoad, 0)],
      ]} />
    </> : <p className="car-lab-quiet">None: the controller keeps one with the first code it stores.</p>}
  </Card>;
}

/* The live data. */

function LiveData({ session, onSession, w }: { session: DriveSession; onSession: SessionSetter; w: Words }) {
  const { state, car } = session;
  const [sensor1, sensor2] = pedalVolts(state);
  // These change every frame, so a screen reader is not told each change; the clock's Paused holds them still to read.
  return <Card name="Live data" hint="The engine controller’s signals during the drive of Drive it, which goes on while this step is open. Pause the clock to hold them still.">
    <h5 className="car-lab-kicker">Clock</h5>
    <ClockButtons session={session} onSession={onSession} />
    <h5 className="car-lab-kicker">By SAE J1979 parameter ID</h5>
    <Reading live={false} label="Standard live data" items={[
      ['Engine speed', rpmText(state.rpm), 'PID 0C'],
      ['Vehicle speed', w.speed(state.speedMs), 'PID 0D'],
      ['Coolant temperature', w.temperature(state.coolantC), 'PID 05'],
      ['Calculated load', percent(state.calculatedLoad, 0), 'PID 04'],
      ['Engine fuel rate', w.shown.fuel.text(state.fuelKgS * 3600 / car.engine.fuel.densityKgL, 3), 'PID 5E'],
      ['Fuel tank level', percent(state.tankL / car.tankL, 0), 'PID 2F'],
    ]} />
    <h5 className="car-lab-kicker">The maker’s own</h5>
    <Reading live={false} label="The maker’s live data" items={[
      ['Oil pressure', w.shown.pressure.text(state.oilBar, 2), state.oilBar < OIL_SWITCH_BAR ? 'under the switch: light on' : undefined],
      ['Pedal sensor 1', `${fixed(sensor1, 2)} V`],
      ['Pedal sensor 2', `${fixed(sensor2, 2)} V`, 'half of sensor 1 when healthy'],
      ['Cylinder 3 misfires', whole(misfireCount(state)), 'counted until its fuel is cut'],
      ['Cooling fan', state.fan ? 'on' : 'off'],
    ]} />
  </Card>;
}

/* The maintenance schedule. */

function taskWords(task: ServiceTask, distance: (km: number) => string): string {
  const at = (km: number, months: number | null): string => months === null ? distance(km) : `${distance(km)} or ${whole(months)} months`;
  const every = `every ${at(task.everyKm, task.everyMonths)}`;
  return `${task.action} ${task.firstKm === null ? every : `first at ${at(task.firstKm, task.firstMonths)}, then ${every}`}`;
}

/** "Inspect every 15,000 km or 12 months; replace every 45,000 km or 36 months". */
export function itemWords(item: ServiceItem, distance: (km: number) => string): string {
  if (!item.tasks.length) return 'No scheduled service';
  const text = item.tasks.map(task => taskWords(task, distance)).join('; ');
  return text[0]!.toUpperCase() + text.slice(1);
}

/** Where the months bring a task in before its distance, for a car driven `YEAR_KM` a year. */
function monthsFirst(maintenance: Maintenance, distance: (km: number) => string): string {
  const early = maintenance.items.flatMap(item => item.tasks.flatMap(task => {
    const pairs: [boolean, number | null, number | null][] = [[true, task.firstKm, task.firstMonths], [false, task.everyKm, task.everyMonths]];
    return pairs.flatMap(([first, km, months]) => {
      if (km === null || months === null || months / 12 * YEAR_KM >= km) return [];
      const what = task.action === 'replace' ? 'change' : 'inspection';
      return [`the ${midSentence(item.name)}’s ${first ? 'first ' : ''}${what}, due at ${whole(months)} months, about ${distance(months / 12 * YEAR_KM)}, before its ${distance(km)}`];
    });
  }));
  const driven = `Each line falls due at its distance or its months, whichever comes first. Driven ${distance(YEAR_KM)} a year, the two come together`;
  return early.length ? `${driven}, but for ${andList(early)}.` : `${driven}.`;
}

interface Mark { km: number; action: ServiceAction }
/** Where an item falls due on the chart; a visit that both inspects and replaces it replaces it. */
function marksOf(item: ServiceItem): Mark[] {
  const at = new Map<number, ServiceAction>();
  for (const task of item.tasks) for (const km of dueKm(task, SCHEDULE_KM)) if (at.get(km) !== 'replace') at.set(km, task.action);
  return [...at].map(([km, action]) => ({ km, action })).sort((a, b) => a.km - b.km);
}

// The scan tool above it redraws every frame of the drive; the schedule reads only the design, the units and its odometer.
const Schedule = memo(function Schedule({ design, units }: { design: CarDesign; units: Units }) {
  const distance = cycleText(units).range;
  const step = ODOMETER_STEP[units.system];
  const most = Math.floor(SCHEDULE_KM / kmOf(step, units)) * step;
  // Kept as dragged, in km. What is read is rounded to the unit's step, so its figures stay round in either unit system.
  const [odometerKm, setOdometerKm] = useState(0);
  const rounded = (km: number): number => clamp(Math.round(km / kmOf(step, units)) * step, 0, most);
  const shownOdometer = rounded(odometerKm);
  const tick = useTick();
  const move = (km: number): void => {
    setOdometerKm(km);
    if (rounded(km) === TRY_ODOMETER[units.system]) tick('service-odometer');
  };
  const atKm = kmOf(shownOdometer, units);
  const [box, width] = useWidth<HTMLDivElement>();
  const narrow = width < 560;
  const dragging = useRef(false);
  const pick = (event: PointerEvent<HTMLDivElement>): void => {
    const area = event.currentTarget.getBoundingClientRect();
    move(clamp((event.clientX - area.left) / area.width, 0, 1) * SCHEDULE_KM);
  };
  const at = (km: number): string => `${km / SCHEDULE_KM * 100}%`;
  const [next, after] = visitsFrom(design.maintenance, atKm, 2);
  const unit = units.system === 'us' ? 'mi' : 'km';
  const thousands = SCHEDULE_KM / kmOf(1000, units);
  const axis = ticks(0, thousands, roundStep(thousands, narrow ? 4 : 8));
  const due = (action: ServiceAction) => next?.lines.filter(line => line.action === action) ?? [];

  return <Card name="Maintenance schedule" hint="Drag the odometer line across the chart, or move the slider, to see the next visit. A filled dot replaces the part; a hollow one inspects it.">
    <div ref={box} className={`car-lab-schedule${narrow ? ' is-narrow' : ''}`}>
      <ul aria-label="Maintenance schedule">
        {design.maintenance.items.map(item => <li key={item.id}>
          <span className="car-lab-schedule-name"><strong>{item.name}</strong><span>{itemWords(item, distance)}</span></span>
          <span className="car-lab-schedule-track" aria-hidden="true">
            {marksOf(item).map(mark => <span key={mark.km} style={{ left: at(mark.km) }}
              className={`car-lab-schedule-mark is-${mark.action}${mark.km === next?.km ? ' is-next' : mark.km < atKm ? ' is-past' : ''}`} />)}
          </span>
        </li>)}
      </ul>
      <div className="car-lab-schedule-axis" aria-hidden="true">
        <span>Odometer, 1,000 {unit}</span>
        <span className="car-lab-schedule-track">{axis.map(value => <span key={value} style={{ left: at(kmOf(value * 1000, units)) }}>{whole(value)}</span>)}</span>
      </div>
      <div className="car-lab-schedule-drag" aria-hidden="true"
        onPointerDown={event => { dragging.current = true; event.currentTarget.setPointerCapture(event.pointerId); pick(event); }}
        onPointerMove={event => { if (dragging.current) pick(event); }}
        onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
        <span className="car-lab-schedule-odometer" style={{ left: at(atKm) }} />
      </div>
    </div>
    <label className="car-lab-slider">Odometer, {distance(atKm)}
      <input type="range" min={0} max={most} step={step} value={shownOdometer} aria-valuetext={distance(atKm)}
        onChange={event => move(kmOf(Number(event.target.value), units))} />
    </label>
    <Reading label="Next service visit" items={next ? [
      ['Next visit', distance(next.km), next.km === atKm ? 'due now' : `in ${distance(next.km - atKm)}`],
      ...after ? [['The visit after', distance(after.km)] as const] : [],
    ] : [['Next visit', 'none scheduled']]} />
    {next && <div className="car-lab-visit">
      {(['replace', 'inspect'] as const).filter(action => due(action).length).map(action => {
        const heading = `${action === 'replace' ? 'Replace' : 'Inspect'} at ${distance(next.km)}`;
        return <div key={action}>
          <h5 className="car-lab-kicker">{heading}</h5>
          <ul aria-label={heading}>{due(action).map(line => <li key={line.item.id}>{line.item.name}</li>)}</ul>
        </div>;
      })}
    </div>}
    <p className="car-lab-quiet">{monthsFirst(design.maintenance, distance)} The schedule is {midSentence(design.maintenance.basis)}.</p>
  </Card>;
});

/* The step. */

interface ServiceViewProps {
  design: CarDesign;
  progress: MapProgress;
  session: DriveSession | null;
  onSession: SessionSetter;
}

export function ServiceView({ design, progress, session, onSession }: ServiceViewProps) {
  const units = useUnits();
  const w = words(units);
  useDriveSession(design, progress.map, session, onSession);

  return <div className="car-lab-service">
    {session ? <div className="car-lab-service-grid">
      <TroubleCodes design={design} session={session} onSession={onSession} w={w} />
      <LiveData session={session} onSession={onSession} w={w} />
    </div> : <Simulating progress={progress}
      why="The scan tool reads the drive of the Drive it step, which needs the engine’s torque and fuel at every speed and load. The maintenance schedule below is here already." />}
    <Schedule design={design} units={units} />
  </div>;
}
