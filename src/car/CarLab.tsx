import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { saveFile } from '../print/saveFile';
import { useUnits } from '../units/UnitsContext';
import type { Units } from '../units/units';
import {
  byAssembly, bySystem, engineGeometry, lineMassKg, massKg, pieces, raisedBy, valveEvents,
  type CarDesign, type CarPart, type EngineSpec,
} from './design';
import { partsCsv, partsFileName, partsJson } from './partsFile';
import './carLab.css';

type Tab = 'overview' | 'parts' | 'engine' | 'controls';
const tabs: readonly { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'parts', label: 'Parts list' },
  { id: 'engine', label: 'Engine' },
  { id: 'controls', label: 'Controls and warnings' },
];

/** What the car lab cannot do yet, so nothing reads as simulated that is not. */
const notYet = [
  ['Engine simulation', 'Power and torque at each engine speed, and how much of the fuel’s energy reaches the crankshaft.'],
  ['Drag and top speed', 'The drag coefficient built up from the body’s shape, and the top speed in each gear.'],
  ['Fuel use', 'Fuel, carbon dioxide and range over standard drive cycles.'],
  ['Driver’s seat', 'Driving it with the pedals and gear lever, taking over from cruise control, and faults with their warnings.'],
  ['Service', 'Trouble codes, live data and maintenance intervals.'],
] as const;

const liters = (units: Units, value: number): string => units.text('volume', value * 1e6, { unit: units.system === 'us' ? 'gal' : 'L' });

function Figure({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="car-lab-figure">
    <dt>{label}</dt>
    <dd>{value}{note && <span>{note}</span>}</dd>
  </div>;
}

function Overview({ design, onTab }: { design: CarDesign; onTab: (tab: Tab) => void }) {
  const units = useUnits();
  const { car, drivetrain, engine } = design;
  const mass = massKg(design.parts);
  const geometry = engineGeometry(engine);
  const spare = car.massBudgetKg - mass;
  return <>
    <p className="car-lab-lead">{design.summary}</p>
    <h3>The car</h3>
    <dl className="car-lab-figures" aria-label="Key figures">
      <Figure label="Size" value={`${units.text('length', car.lengthMm)} long`}
        note={`${units.text('length', car.widthMm)} wide, ${units.text('length', car.heightMm)} high, ${units.text('length', car.wheelbaseMm)} wheelbase`} />
      <Figure label="Curb mass" value={units.text('mass', mass, { digits: 4 })}
        note={`${spare >= 0 ? `${units.text('mass', spare)} under` : `${units.text('mass', -spare)} over`} the ${units.text('mass', car.massBudgetKg, { digits: 4 })} budget, from the parts list`} />
      <Figure label="Drag coefficient" value={`${car.dragCoefficientTarget} target`}
        note={`on ${units.text('area', car.frontalAreaM2 * 1e6)} of frontal area`} />
      <Figure label="Engine" value={`${engine.code}, ${units.text('volume', geometry.displacementCc * 1000, { digits: 4 })}`} note={engine.type} />
      <Figure label="Gearbox" value={`${drivetrain.gearRatios.length}-speed`} note={`${drivetrain.gearbox}, final drive ${drivetrain.finalDrive}`} />
      <Figure label="Tires" value={car.tire.size} note={`rolling resistance ${car.tire.rollingResistance}`} />
      <Figure label="Brakes" value={`${units.text('length', car.brakes.frontDiscMm)} front discs`} note={`${units.text('length', car.brakes.rearDiscMm)} rear`} />
      <Figure label="Fuel tank" value={liters(units, car.fuelTankL)} note={engine.fuel.name} />
    </dl>

    <h3>In the car lab</h3>
    <ol className="car-lab-steps" aria-label="What the car lab holds">
      <li><button type="button" onClick={() => onTab('parts')}>Parts list</button><span>Every part, what it is made of, how it is made and whether it is bought, with a download for a plant to build from.</span></li>
      <li><button type="button" onClick={() => onTab('engine')}>Engine</button><span>The engine’s design and what follows from it: displacement, compression and valve timing.</span></li>
      <li><button type="button" onClick={() => onTab('controls')}>Controls and warnings</button><span>What the driver and a technician work, and each warning light with the sensor that turns it on.</span></li>
    </ol>
    <h4 className="car-lab-subhead">Not simulated yet</h4>
    <ul className="car-lab-later" aria-label="Not simulated yet">
      {notYet.map(([name, what]) => <li key={name}><strong>{name}</strong> {what}</li>)}
    </ul>

    <h3>Design decisions</h3>
    <ol className="car-lab-decisions" aria-label="Design decisions">
      {design.decisions.map(decision => <li key={decision.id}>
        <h4>{decision.topic}</h4>
        <p className="car-lab-choice">{decision.choice}</p>
        <p>{decision.why}</p>
        <p className="car-lab-quiet">Also weighed: {decision.alternatives.join('; ')}.</p>
      </li>)}
    </ol>
    <Next tab="parts" onTab={onTab} />
  </>;
}

/** A name as it reads inside a sentence: "Grinding" becomes "grinding", "CNC machining" stays. */
const midSentence = (name: string): string => /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;

const tags = (part: CarPart, design: CarDesign): string[] => [
  ...part.control === 'driver' ? ['Driver control'] : part.control === 'service' ? ['Service point'] : [],
  ...part.feeds?.length ? [`Can turn on: ${part.feeds.map(id => design.warnings.find(item => item.id === id)!.name).join(', ')}`] : [],
];

function PartsList({ design, onTab, onDownload }: { design: CarDesign; onTab: (tab: Tab) => void; onDownload: (extension: 'csv' | 'json') => void }) {
  const units = useUnits();
  const ids = useId();
  const systems = bySystem(design);
  const heaviest = Math.max(...systems.map(item => item.massKg));
  const name = (list: readonly { id: string; name: string }[], id: string) => list.find(item => item.id === id)!.name;
  const massLabel = (label: string) => units.label(label, 'mass');
  return <>
    <dl className="car-lab-figures is-totals" aria-label="Parts list totals">
      <Figure label="Lines" value={String(design.parts.length)} />
      <Figure label="Pieces" value={String(pieces(design.parts))} />
      <Figure label="Curb mass" value={units.text('mass', massKg(design.parts), { digits: 4 })} />
    </dl>
    <p className="car-lab-quiet">Added up from the lines below: every fluid and a full tank, no one aboard. Screws, clips and small fasteners are grouped in kits.</p>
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
        <h3 id={`${ids}-${system.id}-name`}>{system.name}</h3>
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
    <Next tab="engine" onTab={onTab} />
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
        <input type="range" min={0} max={engine.camPhasingDeg.intakeAdvance} step={1} value={advance} onChange={event => setAdvance(Number(event.target.value))} />
      </label>
      <label>Exhaust cam retard, {retard}°
        <input type="range" min={0} max={engine.camPhasingDeg.exhaustRetard} step={1} value={retard} onChange={event => setRetard(Number(event.target.value))} />
      </label>
      <p className="car-lab-quiet">The phasers turn each camshaft against its sprocket with oil pressure. More overlap at part load keeps some exhaust in the cylinder, which lowers pumping losses and combustion temperature; at idle they rest at {geometry.overlapDeg}°.</p>
    </figcaption>
  </figure>;
}

function EngineSheet({ design, onTab }: { design: CarDesign; onTab: (tab: Tab) => void }) {
  const units = useUnits();
  const { engine } = design;
  const geometry = engineGeometry(engine);
  const length = (mm: number) => units.text('length', mm, { digits: 4 });
  const assemblies = byAssembly(design, 'engine');
  return <>
    <p className="car-lab-lead"><strong>{engine.name}.</strong> {engine.type}.</p>
    <p className="car-lab-quiet">The figures marked worked out follow from the design figures above them, so they cannot disagree with them.</p>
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
    <p className="car-lab-later-note">Power, torque and efficiency are not given here: they come from simulating this engine, which the car lab does not do yet.</p>
    <Next tab="controls" onTab={onTab} />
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

function Controls({ design }: { design: CarDesign }) {
  return <>
    <p className="car-lab-lead">What a person works: the driver from the seat, and a technician with the hood up or a scan tool.</p>
    <h3>Driver controls</h3>
    <ControlList label="Driver controls" parts={design.parts.filter(part => part.control === 'driver')} design={design} />
    <h3>Service points</h3>
    <ControlList label="Service points" parts={design.parts.filter(part => part.control === 'service')} design={design} />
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

function Next({ tab, onTab }: { tab: Tab; onTab: (tab: Tab) => void }) {
  return <p className="car-lab-next"><button type="button" className="primary" onClick={() => onTab(tab)}>Next: {tabs.find(item => item.id === tab)!.label}</button></p>;
}

/** The MF-1 car, its parts and its engine, as a page over the workspace. */
export function CarLab({ design, onClose }: { design: CarDesign; onClose: () => void }) {
  const ids = useId();
  const view = useRef<HTMLDivElement>(null);
  const tabButtons = useRef(new Map<Tab, HTMLButtonElement>());
  const [tab, setTab] = useState<Tab>('overview');
  const [status, setStatus] = useState('');
  const [problem, setProblem] = useState('');
  useEffect(() => { view.current?.focus({ preventScroll: true }); }, []);

  const show = (next: Tab) => {
    setTab(next);
    view.current?.scrollTo({ top: 0 });
  };
  const onTabKey = (event: KeyboardEvent) => {
    const index = tabs.findIndex(item => item.id === tab);
    const to = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1;
    if (to < 0) return;
    event.preventDefault();
    show(tabs[to].id);
    tabButtons.current.get(tabs[to].id)?.focus();
  };
  const download = async (extension: 'csv' | 'json') => {
    setProblem('');
    try {
      const text = extension === 'csv' ? partsCsv(design) : partsJson(design);
      const saved = await saveFile(partsFileName(design, extension), new TextEncoder().encode(text), extension === 'csv' ? 'text/csv' : 'application/json');
      setStatus(saved ?? '');
    } catch (cause) {
      setProblem(cause instanceof Error ? cause.message : String(cause));
    }
  };

  return <div ref={view} className="car-lab" role="region" aria-labelledby={`${ids}-title`} tabIndex={-1}>
    <header className="car-lab-bar">
      <h2 id={`${ids}-title`}>Car lab</h2>
      <span className="car-lab-quiet">{design.title}, version {design.version}</span>
      <div className="car-lab-tabs" role="tablist" aria-label="Car lab pages" onKeyDown={onTabKey}>
        {tabs.map(item => <button key={item.id} ref={button => { if (button) tabButtons.current.set(item.id, button); }} type="button" role="tab"
          id={`${ids}-tab-${item.id}`} aria-controls={`${ids}-page`} aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1}
          onClick={() => show(item.id)}>{item.label}</button>)}
      </div>
      <button type="button" className="car-lab-close" onClick={onClose}>Close car lab</button>
    </header>
    <div className="car-lab-page" id={`${ids}-page`} role="tabpanel" aria-labelledby={`${ids}-tab-${tab}`}>
      <p className="car-lab-note">A simulated design. Nothing here has been made, bought or tested, and every figure is a design figure or an estimate.</p>
      <p className="car-lab-status" role="status">{status}</p>
      {problem && <p className="car-lab-problem" role="alert">{problem}</p>}
      {tab === 'overview' && <Overview design={design} onTab={show} />}
      {tab === 'parts' && <PartsList design={design} onTab={show} onDownload={extension => void download(extension)} />}
      {tab === 'engine' && <EngineSheet design={design} onTab={show} />}
      {tab === 'controls' && <Controls design={design} />}
    </div>
  </div>;
}
