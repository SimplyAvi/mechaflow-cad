import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check } from 'lucide-react';
import { saveFile } from '../print/saveFile';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import {
  byAssembly, bySystem, engineGeometry, lineMassKg, massKg, pieces, raisedBy, valveEvents,
  type CarDesign, type CarPart, type EngineSpec,
} from './design';
import { partsCsv, partsFileName, partsJson } from './partsFile';
import './carLab.css';

type StepId = 'car' | 'engine' | 'drag' | 'cycles' | 'drive' | 'service';

/**
 * The car lab's six steps, in the order a newcomer takes them. `later` says what a later version adds, so nothing reads as
 * simulated that is not; a step without it is whole.
 */
const steps: readonly { id: StepId; name: string; purpose: string; later?: string }[] = [
  { id: 'car', name: 'The car and its parts',
    purpose: 'Start here. See what the MF-1 is, why it is built the way it is, and what it is made of, system by system, before looking at how it performs.' },
  { id: 'engine', name: 'Engine',
    purpose: 'See how the MF16 engine is laid out and what follows from its design: its displacement, its compression and its valve timing.',
    later: 'Torque and power at each engine speed, and how much of the fuel’s energy reaches the crankshaft, come from simulating this engine in a later version.' },
  { id: 'drag', name: 'Drag and top speed',
    purpose: 'See what holds the car back at speed, and how fast it can go in each gear.',
    later: 'Not built yet. A later version builds up the drag from the body’s shape and works out the top speed in each gear, starting from the figures below.' },
  { id: 'cycles', name: 'Fuel on drive cycles',
    purpose: 'See how much fuel the car uses over standard test drives, and the carbon dioxide and range that follow.',
    later: 'Not built yet. A later version drives the car over the WLTC class 3b, EPA city and EPA highway cycles, starting from the figures below.' },
  { id: 'drive', name: 'Drive it',
    purpose: 'Sit in the driver’s seat: the pedals, the gear lever, cruise control, and the warning lights that tell the driver something is wrong.',
    later: 'Driving the car, taking over from cruise control and setting off faults come in a later version. For now this step lists the controls and the lights.' },
  { id: 'service', name: 'Service',
    purpose: 'Look after the car: where a technician fills it, checks it and connects a scan tool.',
    later: 'Trouble codes, live data and maintenance intervals come in a later version. For now this step lists the service points.' },
];

const liters = (units: Units, value: number): string => units.text('volume', value * 1e6, { unit: units.system === 'us' ? 'gal' : 'L' });
// A drag area under a square meter would otherwise drop to mm², a unit no one reads a car's frontal area in.
const squareMeters = (units: Units, value: number): string => units.text('area', value * 1e6, { unit: units.system === 'us' ? 'ft²' : 'm²' });

/** A name as it reads inside a sentence: "Grinding" becomes "grinding", "CNC machining" stays. */
const midSentence = (name: string): string => /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;

interface Guide { hint: string; going?: string; tryThis: string[]; doneWhen?: string }

/** What the rail, the "What is going on" line and the "Try this" list say for each step, with the figures the design gives. */
function guides(design: CarDesign, units: Units): Record<StepId, Guide> {
  const { car, engine } = design;
  const mass = units.text('mass', massKg(design.parts), { digits: 4 });
  const spare = car.massBudgetKg - massKg(design.parts);
  const geometry = engineGeometry(engine);
  const displacement = units.text('volume', geometry.displacementCc * 1000, { digits: 4 });
  const engineLines = design.parts.filter(part => part.system === 'engine').length;
  const widest = valveEvents(engine, engine.camPhasingDeg.intakeAdvance, engine.camPhasingDeg.exhaustRetard);
  const red = design.warnings.find(warning => warning.color === 'red')!;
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
      going: 'the figures marked worked out follow from the design figures, so they cannot disagree with them.',
      tryThis: [
        `Check the displacement: ${engine.cylinders} cylinders of ${units.text('length', engine.boreMm)} bore and ${units.text('length', engine.strokeMm)} stroke make ${displacement}.`,
        `Slide the intake cam advance to ${engine.camPhasingDeg.intakeAdvance}° and the exhaust cam retard to ${engine.camPhasingDeg.exhaustRetard}°: the overlap grows from ${geometry.overlapDeg}° to ${widest.overlapDeg}°.`,
        `Compare the Engine assemblies total, ${engineLines} lines, with the Engine system in step 1.`,
      ],
      doneWhen: 'you have turned a cam phaser and watched the overlap change.',
    },
    drag: { hint: 'Not built yet', tryThis: [] },
    cycles: { hint: 'Not built yet', tryThis: [] },
    drive: {
      hint: 'Controls and warning lights',
      going: `${design.parts.filter(part => part.control === 'driver').length} driver controls and ${design.warnings.length} warning lights, each light with the parts that can turn it on.`,
      tryThis: [`Find the ${red.name} light: it is red, so the driver stops safely now. The ${midSentence(raisedBy(design, red.id)[0].name)} turns it on.`],
    },
    service: {
      hint: 'Service points',
      going: `${design.parts.filter(part => part.control === 'service').length} service points, where a technician fills, checks or connects to the car.`,
      tryThis: [],
    },
  };
}

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="car-lab-figure">
    <dt>{label}</dt>
    <dd>{value}{note && <span>{note}</span>}</dd>
  </div>;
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
            <tr className="car-lab-assembly"><th scope="colgroup" colSpan={8}>{assembly.name}</th></tr>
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

function ValveTimingFigure({ engine, onTurn }: { engine: EngineSpec; onTurn: () => void }) {
  const ids = useId();
  const [advance, setAdvance] = useState(0);
  const [retard, setRetard] = useState(0);
  const events = valveEvents(engine, advance, retard);
  const geometry = engineGeometry(engine);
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
          onChange={event => { setAdvance(Number(event.target.value)); onTurn(); }} />
      </label>
      <label>Exhaust cam retard, {retard}°
        <input type="range" min={0} max={engine.camPhasingDeg.exhaustRetard} step={1} value={retard}
          onChange={event => { setRetard(Number(event.target.value)); onTurn(); }} />
      </label>
      <p className="car-lab-quiet">The phasers turn each camshaft against its sprocket with oil pressure. More overlap at part load keeps some exhaust in the cylinder, which lowers pumping losses and combustion temperature; at idle they rest at {geometry.overlapDeg}°.</p>
    </figcaption>
  </figure>;
}

function EngineStep({ design, onTurn }: { design: CarDesign; onTurn: () => void }) {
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
        <ValveTimingFigure engine={engine} onTurn={onTurn} />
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
          <Figure label="Injection" value={engine.injection} />
          <Figure label="Ignition" value={engine.ignition} />
          <Figure label="Exhaust cleaning" value={engine.emissionsControl} />
          <Figure label="Oil and coolant" value={`${liters(units, engine.oilL)} oil`} note={`${liters(units, engine.coolantL)} coolant`} />
        </dl>
      </section>
    </div>
    <h3>Engine assemblies</h3>
    <div className="car-lab-table">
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

function DragStep({ design }: { design: CarDesign }) {
  const units = useUnits();
  const { car, drivetrain } = design;
  return <dl className="car-lab-figures" aria-label="Figures the drag and top speed start from">
    <Figure label="Drag coefficient" value={`${car.dragCoefficientTarget} target`} />
    <Figure label="Frontal area" value={squareMeters(units, car.frontalAreaM2)} />
    <Figure label="Drag area" value={squareMeters(units, car.dragCoefficientTarget * car.frontalAreaM2)} note="drag coefficient times frontal area, worked out" />
    <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} note="from the parts list" />
    <Figure label="Rolling resistance" value={String(car.tire.rollingResistance)} note={car.tire.size} />
    <Figure label="Tire rolling radius" value={units.text('length', car.tire.rollingRadiusMm)} />
    <Figure label="Gear ratios" value={drivetrain.gearRatios.join(', ')} note={`reverse ${drivetrain.reverseRatio}`} />
    <Figure label="Final drive" value={String(drivetrain.finalDrive)} note={`${drivetrain.drivenWheels.toLowerCase()} wheels driven`} />
  </dl>;
}

function CyclesStep({ design }: { design: CarDesign }) {
  const units = useUnits();
  const { car, engine } = design;
  return <dl className="car-lab-figures" aria-label="Figures the fuel use starts from">
    <Figure label="Fuel" value={engine.fuel.name} note={`${engine.fuel.lowerHeatingValueMjKg} MJ/kg, ${units.text('density', engine.fuel.densityKgL * 1000)}`} />
    <Figure label="Fuel tank" value={liters(units, car.fuelTankL)} />
    <Figure label="Engine" value={`${engine.code}, ${units.text('volume', engineGeometry(engine).displacementCc * 1000, { digits: 4 })}`} note={`${engine.compressionRatio} to 1 compression`} />
    <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} note="from the parts list" />
  </dl>;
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

function DriveStep({ design }: { design: CarDesign }) {
  return <>
    <h3>Driver controls</h3>
    <ControlList label="Driver controls" parts={design.parts.filter(part => part.control === 'driver')} design={design} />
    <h3>Warning lights</h3>
    <p className="car-lab-quiet">Red means stop safely now, amber means have it checked soon, white is a reminder.</p>
    <div className="car-lab-table">
      <table aria-label="Warning lights">
        <thead><tr><th scope="col">Light</th><th scope="col">What it means</th><th scope="col">What the driver does</th><th scope="col">Turned on by</th></tr></thead>
        <tbody>
          {design.warnings.map(warning => <tr key={warning.id}>
            <th scope="row"><span className={`car-lab-light is-${warning.color}`} aria-hidden="true" />{warning.name}<span>{warning.color[0].toUpperCase() + warning.color.slice(1)}</span></th>
            <td>{warning.meaning}</td>
            <td>{warning.driverAction}</td>
            <td>{raisedBy(design, warning.id).map(part => part.name).join(', ')}</td>
          </tr>)}
        </tbody>
      </table>
    </div>
  </>;
}

function ServiceStep({ design }: { design: CarDesign }) {
  return <ControlList label="Service points" parts={design.parts.filter(part => part.control === 'service')} design={design} />;
}

/** The MF-1 car as a guided lab over the workspace: six numbered steps down the left, one open at a time. */
export function CarLab({ design, onClose }: { design: CarDesign; onClose: () => void }) {
  const ids = useId();
  const units = useUnits();
  const view = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [step, setStep] = useState<StepId>('car');
  const [done, setDone] = useState<ReadonlySet<StepId>>(new Set());
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);

  const guide = guides(design, units);
  const index = steps.findIndex(item => item.id === step);
  const current = steps[index];
  const finish = (id: StepId) => setDone(finished => finished.has(id) ? finished : new Set(finished).add(id));
  // Back and Next move the focus to the new step's heading so a screen reader starts there; a press in the rail leaves it in the rail.
  const go = (next: StepId, focusHeading = false) => {
    setStep(next);
    page.current?.scrollTo({ top: 0 });
    if (focusHeading) heading.current?.focus({ preventScroll: true });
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
    engine: <EngineStep design={design} onTurn={() => finish('engine')} />,
    drag: <DragStep design={design} />,
    cycles: <CyclesStep design={design} />,
    drive: <DriveStep design={design} />,
    service: <ServiceStep design={design} />,
  };
  const { going, tryThis, doneWhen } = guide[step];
  const previous = steps[index - 1];
  const next = steps[index + 1];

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
              {going && <p className="car-lab-going"><strong>What is going on:</strong> {going}</p>}
              {current.later && <p className="car-lab-later-note">{current.later}</p>}
            </div>
            {tryThis.length > 0 && <aside className="car-lab-try" aria-label="Try this">
              <h4>Try this</h4>
              <ol>{tryThis.map(item => <li key={item}>{item}</li>)}</ol>
            </aside>}
          </div>
          {bodies[step]}
          <footer className="car-lab-step-foot">
            {previous && <button type="button" onClick={() => go(previous.id, true)}>Back</button>}
            <p>{doneWhen && <><strong>Done when:</strong> {doneWhen}</>}</p>
            {next && <button type="button" className="primary" onClick={() => go(next.id, true)}>Next: {next.name}</button>}
          </footer>
        </section>
      </div>
    </div>
  </div>;
}
