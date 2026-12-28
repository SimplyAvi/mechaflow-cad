import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { saveFile } from '../print/saveFile';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import { display, fixed, midSentence, percent, rpmText, whole } from './charts';
import {
  byAssembly, bySystem, engineGeometry, lineMassKg, massKg, pieces, raisedBy, spoilerPitch, valveEvents,
  type CarDesign, type CarPart, type CarWarning, type EngineSpec,
} from './design';
import { CurvesView, CycleView, energyShares } from './EngineViews';
import { bestPoint, fullLoadCurve, peak, phasing, readMap, type EngineMap } from './engineSim';
import { cycleFor, useEngineMap, type MapProgress } from './engineStore';
import { Figure } from './Figure';
import { partsCsv, partsFileName, partsJson } from './partsFile';
import { CyclesView, LATER_SHIFT_RPM, cycleText, cyclesSummary } from './CycleViews';
import { HOT_LIMIT_C, HOT_TORQUE_SHARE, MISFIRE_WINDOW_REVS, RED_HOT_C, fault } from './driveSim';
import { DriveView, driveGoing, gearWord, type DriveSession } from './DriveViews';
import { TRY_ODOMETER, ServiceView, andList, kmOf, serviceGoing } from './ServiceViews';
import { visitsFrom } from './maintenance';
import { DragView, SIXTH, dragCoefficientText, dragSummary, pitchText, topSpeedText } from './RoadViews';
import { KMH, dragBuildUp, engineRpmAt, roadCar } from './roadSim';
import './carLab.css';

type StepId = 'car' | 'engine' | 'drag' | 'cycles' | 'drive' | 'service';

/** The car lab's six steps, in the order a newcomer takes them. */
const steps: readonly { id: StepId; name: string; purpose: string }[] = [
  { id: 'car', name: 'The car and its parts',
    purpose: 'Start here. See what the MF-1 is, why it is built the way it is, and what it is made of, system by system, before looking at how it performs.' },
  { id: 'engine', name: 'Engine',
    purpose: 'See how the MF16 engine is laid out, how one cylinder makes its work, and how much torque, power and fuel use follow at every speed and load.' },
  { id: 'drag', name: 'Drag and top speed',
    purpose: 'See what holds the car back at speed, and how fast it can go in each gear.' },
  { id: 'cycles', name: 'Fuel on drive cycles',
    purpose: 'See how much fuel the car uses over standard test drives, and the carbon dioxide and range that follow.' },
  { id: 'drive', name: 'Drive it',
    purpose: 'Sit in the driver’s seat. Drive with the pedals and gear lever, let cruise control or an automatic run drive, take over, and inject faults to see the warnings.' },
  { id: 'service', name: 'Service',
    purpose: 'Look after the car. Read the trouble codes a drive stored and the engine controller’s live data, replace the broken part and clear its code, and see when each part is due for service.' },
];

/** The Engine step's views, in the order Next takes them. */
type EngineView = 'sheet' | 'cycle' | 'curves';
const engineViews: readonly { id: EngineView; name: string }[] = [
  { id: 'sheet', name: 'Design sheet' }, { id: 'cycle', name: 'Cycle' }, { id: 'curves', name: 'Curves and efficiency map' },
];

const liters = (units: Units, value: number): string => units.text('volume', value * 1e6, { unit: units.system === 'us' ? 'gal' : 'L' });
// A drag area under a square meter would otherwise drop to mm², a unit no one reads a car's frontal area in.
const squareMeters = (units: Units, value: number): string => units.text('area', value * 1e6, { unit: units.system === 'us' ? 'ft²' : 'm²' });

interface Guide { hint: string; going?: string; tryThis: string[]; doneWhen?: string }

/** What the Engine step says for the view that is open, with the figures its simulation gives. The cycles and the map it
 * names are simulated only for the view that shows them. */
function engineGuide(design: CarDesign, units: Units, view: EngineView, map: EngineMap | null): Pick<Guide, 'going' | 'tryThis'> {
  const { engine } = design;
  const shown = display(units);
  if (view === 'cycle') {
    const light = cycleFor(engine, 2000, 30), idle = cycleFor(engine, engine.idleRpm, 10), full = cycleFor(engine, 2500, 100);
    const of = (cycle: typeof light, name: string): string => `${energyShares(cycle).find(part => part.name === name)!.share.toFixed(1)} %`;
    return {
      going: 'one cylinder is followed through its four strokes at the speed and load you set. Every figure here comes from the simulation.',
      tryThis: [
        `Read the peak pressure at ${rpmText(2000)} and 30 % load: ${shown.pressure.text(light.peakPressureBar)}, ${Math.round(light.peakPressureDeg)}° after top dead center.`,
        `Slide to ${rpmText(engine.idleRpm)} and 10 % load: pumping takes ${of(idle, 'Pumping')} of the fuel’s energy and the crankshaft gets ${of(idle, 'Crankshaft')}.`,
        `Slide to ${rpmText(2500)} and 100 % load: the crankshaft’s share rises to ${of(full, 'Crankshaft')}.`,
      ],
    };
  }
  if (view === 'curves') {
    const going = `the curves are the simulated engine with its throttle wide open, from ${rpmText(engine.idleRpm)} to ${rpmText(engine.redlineRpm)}. The map is the same engine at every throttle opening; darker means less fuel for each kWh of work.`;
    if (!map) return { going, tryThis: [] };
    const most = peak(fullLoadCurve(map), point => point.torqueNm), best = bestPoint(engine, map);
    return {
      going,
      tryThis: [
        `Read the torque curve at ${rpmText(most.rpm)}: its peak, ${shown.torque.text(most.torqueNm)}.`,
        `Move the point up to the full-load line at ${rpmText(best.rpm)}: ${percent(best.brakeEfficiency)} efficiency, in the darkest band.`,
        `Move it to ${rpmText(2000)} and ${shown.torque.text(50)}, like steady cruising: efficiency falls to ${percent(readMap(engine, map, 2000, 50)!.brakeEfficiency)}.`,
      ],
    };
  }
  const geometry = engineGeometry(engine);
  const widest = valveEvents(engine, engine.camPhasingDeg.intakeAdvance, engine.camPhasingDeg.exhaustRetard);
  return {
    going: 'the figures marked worked out follow from the design figures, so they cannot disagree with them.',
    tryThis: [
      `Check the displacement: ${engine.cylinders} cylinders of ${units.text('length', engine.boreMm)} bore and ${units.text('length', engine.strokeMm)} stroke make ${units.text('volume', geometry.displacementCc * 1000, { digits: 4 })}.`,
      `Slide the intake cam advance to ${engine.camPhasingDeg.intakeAdvance}° and the exhaust cam retard to ${engine.camPhasingDeg.exhaustRetard}°: the overlap grows from ${geometry.overlapDeg}° to ${widest.overlapDeg}°.`,
      `Compare the Engine assemblies total, ${design.parts.filter(part => part.system === 'engine').length} lines, with the Engine system in step 1.`,
    ],
  };
}

/** What the Drag and top speed step says, with the figures its simulation gives for the car as designed. Top speed
 * waits for the engine's map. */
function dragGuide(design: CarDesign, units: Units, map: EngineMap | null): Guide {
  const { shown, build, total, largest, largestCd, tiltedCd, top, tiltedTop, cruise, cruiseRpm, tallRpm, tallTop } = dragSummary(design, map, units);
  const coefficient = `Cd ${dragCoefficientText(build.cd)}`;
  const tilt = `Tilt the roof spoiler up to ${pitchText(spoilerPitch.mostDeg)}: the drag coefficient goes from ${dragCoefficientText(build.cd)} to ${dragCoefficientText(tiltedCd)}`;
  return {
    hint: top ? `${coefficient}, ${shown.speed.text(top.speedMs * KMH)}` : coefficient,
    going: 'the drag coefficient is built up from the form of each part of the body, and each gear’s power at the wheels is set against the power the road takes. Every figure here comes from the simulation.',
    tryThis: [
      `Point at ${largest.name} in the drag build-up: the largest share, ${fixed(largestCd, 4)} of ${fixed(total, 4)}.`,
      top ? `${tilt}, and the top speed from ${shown.speed.text(top.speedMs * KMH)} to ${shown.speed.text(tiltedTop.speedMs * KMH)}.` : `${tilt}.`,
      ...top ? [
        `Read the top speed: ${topSpeedText(shown, top)}, where that gear’s curve crosses the road’s.`,
        `Slide the 6th gear ratio to ${fixed(SIXTH.tallest, 2)}: at ${shown.speed.text(cruise)} the engine turns ${rpmText(tallRpm)}, down from ${rpmText(cruiseRpm)}, and 6th tops out at ${tallTop ? shown.speed.text(tallTop.speedMs * KMH) : 'no speed at all'}.`,
      ] : [],
    ],
    doneWhen: 'you have regeared 6th and read what it does to its top speed.',
  };
}

/** What the Fuel on drive cycles step says, with the figures its simulation gives for the car as designed. The cycles
 * wait for the engine's map. */
function cyclesGuide(design: CarDesign, units: Units, map: EngineMap | null): Guide {
  const going = 'the car as designed is driven over each cycle a second at a time. The gear for each second follows the UN rule test drivers use, the force at the wheels comes from the road model of the drag step, and the fuel from the engine’s map. Every figure here comes from the simulation.';
  const doneWhen = 'you have driven all three cycles.';
  const summary = cyclesSummary(design, map, units);
  if (!summary) return { hint: 'WLTC, EPA city and highway', going, tryThis: [], doneWhen };
  const { text, shown, wltc, city, highway, combined, later, top, topGear, density } = summary;
  return {
    hint: `${text.economy(wltc.lPer100Km)} on the WLTC`,
    going,
    tryThis: [
      `Read the WLTC: ${text.economy(wltc.lPer100Km)}, ${text.co2(wltc.co2GKm)} of carbon dioxide and ${text.range(wltc.rangeKm)} on a full tank.`,
      `Read the second the WLTC peaks, at ${whole(top.t)} s: ${shown.speed.text(top.speedKmh)} in ${topGear} at ${rpmText(top.rpm)}, burning ${shown.fuel.text(top.fuelKgS * 3600 / density)}.`,
      `Choose EPA city, then EPA highway: ${text.economy(city.lPer100Km)} and ${text.economy(highway.lPer100Km)}, ${text.economy(combined)} combined.`,
      `Drag the dashed shift-up line on the map to ${rpmText(LATER_SHIFT_RPM)}: the dots move right, and the WLTC takes ${text.economy(later.lPer100Km)}.`,
    ],
    doneWhen,
  };
}

/** What the Drive it step says, with the figures the design gives. A drive under way puts what it is doing this moment
 * in the "What is going on" line instead. */
function driveGuide(design: CarDesign, units: Units): Guide {
  const shown = display(units);
  const road = roadCar(design, dragBuildUp(design.car).cd);
  const top = design.drivetrain.gearRatios.length;
  const cruising = `${whole(shown.speed.number(100))} ${shown.speed.unit} in ${gearWord(top)} at about ${rpmText(Math.round(engineRpmAt(road, top, 100 / KMH) / 100) * 100)}`;
  // A figure and its unit kept on one line.
  const celsius = (value: number): string => shown.temperature(value + 273.15).replace(' ', '\u00a0');
  const hot = design.warnings.find(warning => warning.id === 'coolant-temperature')!;
  return {
    hint: 'Cruise control, take over, faults',
    going: `cruise control is holding ${cruising}. Press the brake or clutch to cancel it; press RES + to resume.`,
    tryThis: [
      `Read the cluster: cruise control holds ${cruising}.`,
      'Press the brake: cruise cancels and the car slows. Let the brake go and press RES + to speed back up.',
      'Run WLTC automatically, then take over with the accelerator.',
      `Inject Overheating and watch the coolant: at ${celsius(HOT_LIMIT_C)} the controller limits torque to ${percent(HOT_TORQUE_SHARE, 0)}, and at ${celsius(RED_HOT_C)} the red ${hot.name} light comes on.`,
    ],
    doneWhen: 'you have taken over once and seen one warning.',
  };
}

/** What the Service step says, with the codes the drive stores and the visits the schedule makes. A drive under way puts
 * what the scan tool reads in the "What is going on" line instead. */
function serviceGuide(design: CarDesign, units: Units): Guide {
  const distance = cycleText(units).range;
  const misfire = fault('misfire');
  const coil = design.parts.find(part => part.id === misfire.repair)!;
  const odometer = kmOf(TRY_ODOMETER[units.system], units);
  const [next] = visitsFrom(design.maintenance, odometer, 1);
  const replaced = next!.lines.filter(line => line.action === 'replace').map(line => `the ${midSentence(line.item.name)}`);
  return {
    hint: 'Codes, live data, schedule',
    going: 'the scan tool waits for the drive of the Drive it step, which starts once the engine is simulated.',
    tryThis: [
      `In Drive it, inject ${misfire.name}, then come back: the scan tool reads ${misfire.code} and the freeze frame stored with it.`,
      `Press Clear codes before you repair it: the light goes off, and after ${whole(MISFIRE_WINDOW_REVS)} revolutions the misfire monitor stores ${misfire.code} again.`,
      `Press Install a new ${midSentence(coil.name)}, then Clear codes: this time the code stays cleared.`,
      `Drag the odometer to ${distance(odometer)}: the next visit, at ${distance(next!.km)}, replaces ${andList(replaced)}.`,
    ],
    doneWhen: 'you have replaced a broken part and cleared its trouble code.',
  };
}

/** What the rail, the "What is going on" line and the "Try this" list say for each step, with the figures the design gives. */
function guides(design: CarDesign, units: Units, engineView: EngineView, map: EngineMap | null): Record<StepId, Guide> {
  const { car, engine } = design;
  const mass = units.text('mass', massKg(design.parts), { digits: 4 });
  const spare = car.massBudgetKg - massKg(design.parts);
  const geometry = engineGeometry(engine);
  const displacement = units.text('volume', geometry.displacementCc * 1000, { digits: 4 });
  const engineLines = design.parts.filter(part => part.system === 'engine').length;
  return {
    car: {
      hint: `${design.parts.length} lines, ${mass}`,
      going: `the parts list adds up ${design.parts.length} lines, ${pieces(design.parts)} pieces, to a ${mass} curb mass: every fluid and a full tank, no one aboard.`,
      tryThis: [
        `Read the curb mass: ${mass}, ${spare >= 0 ? `${units.text('mass', spare)} under` : `${units.text('mass', -spare)} over`} the ${units.text('mass', car.massBudgetKg, { digits: 4 })} budget.`,
        'Open a design decision to read why it was made and what else was weighed.',
        `Press Engine under Systems by mass to jump to its ${engineLines} lines.`,
        `Download the list as CSV or JSON: ${design.parts.length} rows, the same as the screen.`,
      ],
      doneWhen: 'you have downloaded the parts list.',
    },
    engine: {
      hint: `${engine.code}, ${displacement}`,
      ...engineGuide(design, units, engineView, map),
      doneWhen: 'you have found the best-efficiency island on the efficiency map.',
    },
    drag: dragGuide(design, units, map),
    cycles: cyclesGuide(design, units, map),
    drive: driveGuide(design, units),
    service: serviceGuide(design, units),
  };
}

const tags = (part: CarPart, design: CarDesign): string[] => [
  ...part.control === 'driver' ? ['Driver control'] : part.control === 'service' ? ['Service point'] : [],
  ...part.feeds?.length ? [`Can turn on: ${part.feeds.map(id => design.warnings.find(item => item.id === id)!.name).join(', ')}`] : [],
];

function CarStep({ design, onDownload }: { design: CarDesign; onDownload: (extension: 'csv' | 'json') => void }) {
  const units = useUnits();
  const ids = useId();
  const { car, drivetrain, engine } = design;
  const geometry = engineGeometry(engine);
  const systems = bySystem(design);
  const heaviest = Math.max(...systems.map(item => item.massKg));
  const name = (list: readonly { id: string; name: string }[], id: string) => list.find(item => item.id === id)!.name;
  const massLabel = (label: string) => units.label(label, 'mass');
  return <>
    <p className="car-lab-lead">{design.summary}</p>
    <dl className="car-lab-figures" aria-label="Key figures">
      <Figure label="Size" value={`${units.text('length', car.lengthMm)} long`}
        note={`${units.text('length', car.widthMm)} wide, ${units.text('length', car.heightMm)} high, ${units.text('length', car.wheelbaseMm)} wheelbase`} />
      <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} note="from the parts list" />
      <Figure label="Drag coefficient" value={`${car.dragCoefficientTarget} target`}
        note={`on ${squareMeters(units, car.frontalAreaM2)} of frontal area`} />
      <Figure label="Engine" value={`${engine.code}, ${units.text('volume', geometry.displacementCc * 1000, { digits: 4 })}`} note={engine.type} />
      <Figure label="Gearbox" value={`${drivetrain.gearRatios.length}-speed`} note={`${drivetrain.gearbox}, final drive ${drivetrain.finalDrive}`} />
      <Figure label="Tires" value={car.tire.size} note={`rolling resistance ${car.tire.rollingResistance}`} />
      <Figure label="Brakes" value={`${units.text('length', car.brakes.frontDiscMm)} front discs`} note={`${units.text('length', car.brakes.rearDiscMm)} rear`} />
      <Figure label="Fuel tank" value={liters(units, car.fuelTankL)} note={engine.fuel.name} />
    </dl>

    <h3>Why it is built this way</h3>
    <ol className="car-lab-decisions" aria-label="Design decisions">
      {design.decisions.map(decision => <li key={decision.id}>
        <details>
          <summary><span><span className="car-lab-topic">{decision.topic}</span>{decision.choice}</span></summary>
          <p>{decision.why}</p>
          <p className="car-lab-quiet">Also weighed: {decision.alternatives.join('; ')}.</p>
        </details>
      </li>)}
    </ol>

    <h3>Parts list</h3>
    <dl className="car-lab-figures is-totals" aria-label="Parts list totals">
      <Figure label="Lines" value={String(design.parts.length)} />
      <Figure label="Pieces" value={String(pieces(design.parts))} />
      <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} />
    </dl>
    <p className="car-lab-quiet">Screws, clips and small fasteners are grouped in kits.</p>
    <div className="car-lab-actions">
      <button type="button" onClick={() => onDownload('csv')}>Download CSV</button>
      <button type="button" onClick={() => onDownload('json')}>Download JSON</button>
      <span className="car-lab-quiet">A spreadsheet to read, and the same list with its ids for a tool to build from.</span>
    </div>

    <nav className="car-lab-systems" aria-label="Systems by mass">
      {systems.map(({ group, massKg: mass }) => <button key={group.id} type="button"
        onClick={() => window.document.getElementById(`${ids}-${group.id}`)?.scrollIntoView({ block: 'start' })}>
        <span>{group.name}</span><span>{units.text('mass', mass)}</span>
        <span className="car-lab-mass" aria-hidden="true"><span style={{ width: `${mass / heaviest * 100}%` }} /></span>
      </button>)}
    </nav>

    {systems.map(({ group: system, lines, pieces: count, massKg: mass }) => <section key={system.id} id={`${ids}-${system.id}`} className="car-lab-system"
      aria-labelledby={`${ids}-${system.id}-name`}>
      <header>
        <h4 id={`${ids}-${system.id}-name`}>{system.name}</h4>
        <span className="car-lab-quiet">{lines} lines, {count} pieces, {units.text('mass', mass)}</span>
      </header>
      <p className="car-lab-quiet">{system.role}</p>
      <div className="car-lab-table">
        <table aria-label={`Parts of ${system.name}`}>
          <thead><tr>
            <th scope="col">Number</th><th scope="col">Part</th><th scope="col">Quantity</th>
            <th scope="col">{massLabel('Each')}</th><th scope="col">{massLabel('Line')}</th>
            <th scope="col">Material</th><th scope="col">How it is made</th><th scope="col">Make or buy</th>
          </tr></thead>
          {byAssembly(design, system.id).map(({ group: assembly, parts }) => <tbody key={assembly.id}>
            <tr className="car-lab-assembly"><th scope="rowgroup" colSpan={8}>{assembly.name}</th></tr>
            {parts.map(part => <tr key={part.id}>
              <td className="car-lab-number">{part.number}</td>
              <th scope="row">{part.name}<span>{part.role}</span>
                {tags(part, design).map(tag => <span key={tag} className="car-lab-tag">{tag}</span>)}
              </th>
              <td>{part.quantity}</td>
              <td>{units.figure('mass', part.unitMassKg)}</td>
              <td>{units.figure('mass', lineMassKg(part))}</td>
              <td>{name(design.materials, part.material)}</td>
              <td>{part.process.map((id, index) => index ? midSentence(name(design.processes, id)) : name(design.processes, id)).join(', then ')}</td>
              <td>{part.source === 'make' ? 'Make' : 'Buy'}</td>
            </tr>)}
          </tbody>)}
        </table>
      </div>
    </section>)}
  </>;
}

/** Where a crank angle, clockwise from top dead center, falls on a circle. */
const at = (radius: number, degrees: number): [number, number] => {
  const turn = degrees * Math.PI / 180;
  return [120 + radius * Math.sin(turn), 120 - radius * Math.cos(turn)];
};
const arc = (radius: number, from: number, to: number): string => {
  const [x1, y1] = at(radius, from);
  const [x2, y2] = at(radius, to);
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${radius} ${radius} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
};

function ValveTimingFigure({ engine }: { engine: EngineSpec }) {
  const ids = useId();
  const [advance, setAdvance] = useState(0);
  const [retard, setRetard] = useState(0);
  const events = valveEvents(engine, advance, retard);
  const geometry = engineGeometry(engine);
  const midSpeed = 2500;
  const scheduled = phasing(engine, midSpeed);
  return <figure className="car-lab-timing" aria-labelledby={`${ids}-caption`}>
    <svg viewBox="0 0 240 240" role="img" aria-label={`Valve timing: intake opens ${events.intakeOpensBeforeTdcDeg}° before top dead center and closes ${events.intakeClosesAfterBdcDeg}° after bottom dead center; exhaust opens ${events.exhaustOpensBeforeBdcDeg}° before bottom dead center and closes ${events.exhaustClosesAfterTdcDeg}° after top dead center`}>
      <circle cx="120" cy="120" r="100" className="car-lab-dial" />
      <line x1="120" y1="12" x2="120" y2="228" className="car-lab-dial" />
      <path d={arc(92, -events.intakeOpensBeforeTdcDeg, 180 + events.intakeClosesAfterBdcDeg)} className="car-lab-intake" />
      <path d={arc(74, 180 - events.exhaustOpensBeforeBdcDeg, 360 + events.exhaustClosesAfterTdcDeg)} className="car-lab-exhaust" />
      <path d={arc(56, -events.intakeOpensBeforeTdcDeg, events.exhaustClosesAfterTdcDeg)} className="car-lab-overlap" />
      <text x="120" y="8" textAnchor="middle">TDC</text>
      <text x="120" y="239" textAnchor="middle">BDC</text>
      <text x="120" y="116" textAnchor="middle" className="car-lab-dial-figure">{events.overlapDeg}°</text>
      <text x="120" y="132" textAnchor="middle">overlap</text>
    </svg>
    <figcaption id={`${ids}-caption`}>
      <p><span className="car-lab-key is-intake" />Intake open {geometry.intakeDurationDeg}° of crank turn</p>
      <p><span className="car-lab-key is-exhaust" />Exhaust open {geometry.exhaustDurationDeg}°</p>
      <p><span className="car-lab-key is-overlap" />Both open round top dead center: <strong aria-live="polite">{events.overlapDeg}°</strong></p>
      <label>Intake cam advance, {advance}°
        <input type="range" min={0} max={engine.camPhasingDeg.intakeAdvance} step={1} value={advance}
          onChange={event => setAdvance(Number(event.target.value))} />
      </label>
      <label>Exhaust cam retard, {retard}°
        <input type="range" min={0} max={engine.camPhasingDeg.exhaustRetard} step={1} value={retard}
          onChange={event => setRetard(Number(event.target.value))} />
      </label>
      <p className="car-lab-quiet">The phasers turn each camshaft against its sprocket with oil pressure. The engine controller sets them by engine speed, and the simulation follows it: at {rpmText(midSpeed)} the intake camshaft is advanced {scheduled.intakeAdvanceDeg}° and the exhaust camshaft retarded {scheduled.exhaustRetardDeg}°, {valveEvents(engine, scheduled.intakeAdvanceDeg, scheduled.exhaustRetardDeg).overlapDeg}° of overlap, which keeps some burned gas in the cylinder; at idle they rest at {geometry.overlapDeg}°.</p>
    </figcaption>
  </figure>;
}

function EngineStep({ design, view, progress, onFound }: { design: CarDesign; view: EngineView; progress: MapProgress; onFound: () => void }) {
  if (view === 'cycle') return <CycleView engine={design.engine} />;
  if (view === 'curves') return <CurvesView engine={design.engine} progress={progress} onFound={onFound} />;
  return <EngineSheet design={design} />;
}

function EngineSheet({ design }: { design: CarDesign }) {
  const units = useUnits();
  const { engine } = design;
  const geometry = engineGeometry(engine);
  const length = (mm: number) => units.text('length', mm, { digits: 4 });
  const assemblies = byAssembly(design, 'engine');
  return <>
    <p className="car-lab-lead"><strong>{engine.name}.</strong> {engine.type}.</p>
    <div className="car-lab-sheet">
      <section aria-label="Cylinders and crank">
        <h3>Cylinders and crank</h3>
        <dl>
          <Figure label="Cylinders" value={String(engine.cylinders)} note={engine.arrangement} />
          <Figure label="Bore" value={length(engine.boreMm)} />
          <Figure label="Stroke" value={length(engine.strokeMm)} />
          <Figure label="Displacement" value={units.text('volume', geometry.displacementCc * 1000, { digits: 4 })} note="worked out" />
          <Figure label="Stroke to bore" value={geometry.strokeToBore.toFixed(2)} note="worked out" />
          <Figure label="Connecting rod" value={length(engine.connectingRodMm)} note={`${geometry.rodRatio.toFixed(2)} times the crank throw, worked out`} />
          <Figure label="Compression ratio" value={`${engine.compressionRatio} to 1`}
            note={`${units.text('volume', geometry.clearancePerCylinderCc * 1000)} above each piston at top dead center, worked out`} />
          <Figure label="Firing order" value={engine.firingOrder.join('-')} />
        </dl>
      </section>
      <section aria-label="Valves and camshafts">
        <h3>Valves and camshafts</h3>
        <dl>
          <Figure label="Valves" value={`${engine.valvesPerCylinder} a cylinder`} note={engine.camshafts} />
          <Figure label="Intake valves" value={length(engine.intakeValveMm)} note={`${length(engine.intakeLiftMm)} lift`} />
          <Figure label="Exhaust valves" value={length(engine.exhaustValveMm)} note={`${length(engine.exhaustLiftMm)} lift`} />
        </dl>
        <ValveTimingFigure engine={engine} />
      </section>
      <section aria-label="Speeds">
        <h3>Speeds</h3>
        <dl>
          <Figure label="Idle" value={`${engine.idleRpm.toLocaleString('en-US')} rpm`} />
          <Figure label="Redline" value={`${engine.redlineRpm.toLocaleString('en-US')} rpm`} />
          <Figure label="Fuel cut" value={`${engine.fuelCutRpm.toLocaleString('en-US')} rpm`} />
          <Figure label="Mean piston speed at the redline" value={`${geometry.pistonSpeedAtRedlineMs.toFixed(1)} m/s`} note="worked out" />
        </dl>
      </section>
      <section aria-label="Fuel, air and ignition">
        <h3>Fuel, air and ignition</h3>
        <dl>
          <Figure label="Fuel" value={engine.fuel.name} note={`${engine.fuel.lowerHeatingValueMjKg} MJ/kg, ${units.text('density', engine.fuel.densityKgL * 1000)}, ${engine.fuel.stoichiometricAirFuel} parts of air to one of fuel`} />
          <Figure label="Throttle" value={length(engine.throttleBoreMm)} note="bore, electronic" />
          <Figure label="Intake runners" value={`${length(engine.intakeRunnerLengthMm)} long`} note={`${length(engine.intakeRunnerDiameterMm)} across, one a cylinder`} />
          <Figure label="Injection" value={engine.injection} />
          <Figure label="Ignition" value={engine.ignition} />
          <Figure label="Exhaust cleaning" value={engine.emissionsControl} />
          <Figure label="Oil and coolant" value={`${liters(units, engine.oilL)} oil`} note={`${liters(units, engine.coolantL)} coolant`} />
        </dl>
      </section>
    </div>
    <h3>Engine assemblies</h3>
    <div className="car-lab-table is-tally">
      <table aria-label="Engine assemblies">
        <thead><tr><th scope="col">Assembly</th><th scope="col">Lines</th><th scope="col">Pieces</th><th scope="col">{units.label('Mass', 'mass')}</th></tr></thead>
        <tbody>
          {assemblies.map(({ group, lines, pieces: count, massKg: mass }) => <tr key={group.id}>
            <th scope="row">{group.name}</th><td>{lines}</td><td>{count}</td><td>{units.figure('mass', mass)}</td>
          </tr>)}
        </tbody>
        <tfoot><tr>
          <th scope="row">Engine</th>
          <td>{assemblies.reduce((sum, item) => sum + item.lines, 0)}</td>
          <td>{assemblies.reduce((sum, item) => sum + item.pieces, 0)}</td>
          <td>{units.figure('mass', assemblies.reduce((sum, item) => sum + item.massKg, 0))}</td>
        </tr></tfoot>
      </table>
    </div>
  </>;
}

function ControlList({ label, parts, design }: { label: string; parts: CarPart[]; design: CarDesign }) {
  return <ul className="car-lab-controls" aria-label={label}>
    {parts.map(part => <li key={part.id}>
      <h4>{part.name}</h4>
      <p>{part.role}</p>
      {part.feeds?.length ? <p className="car-lab-quiet">Can turn on {part.feeds.map(id => design.warnings.find(item => item.id === id)!.name).join(', ')}</p> : null}
    </li>)}
  </ul>;
}

/** The Warning lights table's columns after the light itself, each with what it shows of a light. */
const lightColumns: readonly (readonly [string, (design: CarDesign, warning: CarWarning) => string])[] = [
  ['What it means', (_, warning) => warning.meaning],
  ['What the driver does', (_, warning) => warning.driverAction],
  ['Turned on by', (design, warning) => raisedBy(design, warning.id).map(part => part.name).join(', ')],
];

/** The controls and lights as listed in the design. The drive above them redraws every frame; these stay as they are. */
const DriveStep = memo(function DriveStep({ design }: { design: CarDesign }) {
  return <>
    <h3>Driver controls</h3>
    <ControlList label="Driver controls" parts={design.parts.filter(part => part.control === 'driver')} design={design} />
    <h3>Warning lights</h3>
    <p className="car-lab-quiet">Red means stop safely now, amber means have it checked soon, white is a reminder.</p>
    {/* With little room each row is laid out as a block (carLab.css), and some browsers stop exposing a table as one once
        CSS changes its parts' display, so every part names its role. Each cell's own label is for the eye alone: a
        screen reader hears the column's name from the header row. */}
    <div className="car-lab-table is-stacked">
      <table role="table" aria-label="Warning lights">
        <thead role="rowgroup"><tr role="row">
          <th role="columnheader" scope="col">Light</th>
          {lightColumns.map(([column]) => <th key={column} role="columnheader" scope="col">{column}</th>)}
        </tr></thead>
        <tbody role="rowgroup">
          {design.warnings.map(warning => <tr key={warning.id} role="row">
            <th role="rowheader" scope="row"><span className={`car-lab-light is-${warning.color}`} aria-hidden="true" />{warning.name}<span>{warning.color[0].toUpperCase() + warning.color.slice(1)}</span></th>
            {lightColumns.map(([column, shown]) => <td key={column} role="cell">
              <span className="car-lab-cell-label" aria-hidden="true">{column}</span>{shown(design, warning)}
            </td>)}
          </tr>)}
        </tbody>
      </table>
    </div>
  </>;
});

/** The service points as listed in the design. The scan tool above them redraws every frame of the drive; these stay as they are. */
const ServiceStep = memo(function ServiceStep({ design }: { design: CarDesign }) {
  return <ControlList label="Service points" parts={design.parts.filter(part => part.control === 'service')} design={design} />;
});

/** The MF-1 car as a guided lab over the workspace: six numbered steps down the left, one open at a time. */
export function CarLab({ design, onClose }: { design: CarDesign; onClose: () => void }) {
  const ids = useId();
  const units = useUnits();
  const view = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<StepId>('car');
  const [engineView, setEngineView] = useState<EngineView>('sheet');
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // Every step but the first reads the engine's map, the Service step through the drive, so whichever is opened first
  // starts its simulation, and the map is usually there by the time the next one asks for it.
  const progress = useEngineMap(design.engine, step !== 'car');
  // The drive is kept here, so Drive it and Service read the one drive, which waits where it was while any other step is open.
  const [drive, setDrive] = useState<DriveSession | null>(null);
  const [finished, setFinished] = useState<ReadonlySet<StepId>>(new Set());
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);

  // A drive under way redraws the lab every frame, and the guides work out top speeds and drive cycles.
  const guide = useMemo(() => guides(design, units, step === 'engine' ? engineView : 'sheet', progress.map), [design, units, step, engineView, progress.map]);
  const index = steps.findIndex(item => item.id === step);
  const current = steps[index];
  const finish = useCallback((id: StepId) => setFinished(now => now.has(id) ? now : new Set(now).add(id)), []);
  // Drive it and Service are done by what happens in the drive, which goes on while either is open and keeps what the
  // driver and the technician have done through a reset.
  const done: ReadonlySet<StepId> = new Set([...finished,
    ...drive?.state.tookOver && drive.state.sawWarning ? ['drive' as const] : [], ...drive?.state.serviced ? ['service' as const] : []]);
  // Back and Next move the focus to the new step's heading so a screen reader starts there; a press in the rail leaves it in the rail.
  const go = (next: StepId, focusHeading = false, view?: EngineView) => {
    setStep(next);
    if (view) setEngineView(view);
    page.current?.scrollTo({ top: 0 });
    if (focusHeading) heading.current?.focus({ preventScroll: true });
  };
  // The arrow keys move along the views as they do along any row of tabs, and the view follows the focus.
  const viewKey = (event: KeyboardEvent, position: number) => {
    const to = event.key === 'ArrowRight' ? position + 1 : event.key === 'ArrowLeft' ? position - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? engineViews.length - 1 : -1;
    const target = engineViews[to];
    if (!target) return;
    event.preventDefault();
    setEngineView(target.id);
    tabs.current[to]?.focus();
  };
  const download = async (extension: 'csv' | 'json') => {
    setProblem('');
    try {
      const text = extension === 'csv' ? partsCsv(design) : partsJson(design);
      const saved = await saveFile(partsFileName(design, extension), new TextEncoder().encode(text), extension === 'csv' ? 'text/csv' : 'application/json');
      setStatus(saved ?? '');
      if (saved) finish('car');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const bodies: Record<StepId, ReactNode> = {
    car: <CarStep design={design} onDownload={extension => void download(extension)} />,
    engine: <div role="tabpanel" id={`${ids}-view`} aria-labelledby={`${ids}-view-${engineView}`}>
      <EngineStep design={design} view={engineView} progress={progress} onFound={() => finish('engine')} />
    </div>,
    drag: <DragView design={design} progress={progress} onRegeared={() => finish('drag')} />,
    cycles: <CyclesView design={design} progress={progress} onDriven={() => finish('cycles')} />,
    drive: <>
      <DriveView design={design} progress={progress} session={drive} onSession={setDrive} />
      <DriveStep design={design} />
    </>,
    service: <>
      <ServiceView design={design} progress={progress} session={drive} onSession={setDrive} />
      <h3>Service points</h3>
      <ServiceStep design={design} />
    </>,
  };
  const { tryThis, doneWhen } = guide[step];
  const going = !drive ? guide[step].going : step === 'drive' ? driveGoing(drive, units) : step === 'service' ? serviceGoing(drive, units) : guide[step].going;
  const previous = steps[index - 1];
  const next = steps[index + 1];
  // Inside the Engine step, Back and Next walk its views before they leave it.
  const viewAt = step === 'engine' ? engineViews.findIndex(item => item.id === engineView) : -1;
  const viewBefore = engineViews[viewAt - 1], viewAfter = viewAt < 0 ? undefined : engineViews[viewAt + 1];
  const enter = (to: StepId): EngineView | undefined => to !== 'engine' ? undefined : to === previous?.id ? 'curves' : 'sheet';

  return <div ref={view} className="car-lab" role="region" aria-labelledby={`${ids}-title`} tabIndex={-1}>
    <header className="car-lab-bar">
      <h2 id={`${ids}-title`}>Car lab</h2>
      <span className="car-lab-quiet">{design.title}, version {design.version}</span>
      <button type="button" className="car-lab-close" onClick={onClose}>Close car lab</button>
    </header>
    <div className="car-lab-body">
      <nav className="car-lab-rail" aria-label="Car lab steps">
        <p className="car-lab-kicker">{steps.length} steps</p>
        <ol>
          {steps.map((item, position) => <li key={item.id}>
            <button type="button" aria-current={item.id === step ? 'step' : undefined} className={done.has(item.id) ? 'is-done' : undefined}
              onClick={() => go(item.id)}>
              <span className="car-lab-step-number" aria-hidden="true">{done.has(item.id) ? <Check size={14} strokeWidth={3} /> : position + 1}</span>
              <span className="car-lab-step-name">{item.name}{done.has(item.id) && <span className="sr-only">, done</span>}</span>
              <span className="car-lab-step-hint">{guide[item.id].hint}</span>
            </button>
          </li>)}
        </ol>
      </nav>
      <div ref={page} className="car-lab-page">
        <p className="car-lab-note">A simulated design. Nothing here has been made, bought or tested, and every figure is a design figure or an estimate.</p>
        <p className="car-lab-status" role="status">{status}</p>
        {problem && <p className="car-lab-problem" role="alert">{problem}</p>}
        <section className="car-lab-step" aria-labelledby={`${ids}-step`}>
          <div className="car-lab-step-head">
            <div>
              <p className="car-lab-kicker">Step {index + 1} of {steps.length}</p>
              <h3 id={`${ids}-step`} ref={heading} tabIndex={-1}>{current.name}</h3>
              <p className="car-lab-purpose">{current.purpose}</p>
              {step === 'engine' && <div className="car-lab-views" role="tablist" aria-label="Engine views">
                {engineViews.map((item, position) => <button key={item.id} type="button" role="tab" id={`${ids}-view-${item.id}`} ref={element => { tabs.current[position] = element; }}
                  aria-selected={item.id === engineView} aria-controls={`${ids}-view`} tabIndex={item.id === engineView ? 0 : -1}
                  onClick={() => setEngineView(item.id)} onKeyDown={event => viewKey(event, position)}>
                  <span aria-hidden="true">{'abc'[position]}</span>{item.name}
                </button>)}
              </div>}
              {going && <p className="car-lab-going"><strong>What is going on:</strong> {going}</p>}
            </div>
            {tryThis.length > 0 && <aside className="car-lab-try" aria-label="Try this">
              <h4>Try this</h4>
              <ol>{tryThis.map(item => <li key={item}>{item}</li>)}</ol>
            </aside>}
          </div>
          {bodies[step]}
          <footer className="car-lab-step-foot">
            {viewBefore ? <button type="button" onClick={() => go(step, true, viewBefore.id)}>Back</button>
              : previous && <button type="button" onClick={() => go(previous.id, true, enter(previous.id))}>Back</button>}
            <p>{doneWhen && <><strong>Done when:</strong> {doneWhen}</>}</p>
            {viewAfter ? <button type="button" className="primary" onClick={() => go(step, true, viewAfter.id)}>Next: {viewAfter.name}</button>
              : next && <button type="button" className="primary" onClick={() => go(next.id, true, enter(next.id))}>Next: {next.name}</button>}
          </footer>
        </section>
      </div>
    </div>
  </div>;
}
