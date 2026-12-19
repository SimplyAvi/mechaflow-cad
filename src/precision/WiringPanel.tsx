import { useId, useState, type ComponentProps, type FormEvent } from 'react';
import { StateTag } from '../checks/ChecksPanel';
import type { CheckEntry, ShowTarget } from '../checks/types';
import { typedLength } from '../units/typedLength';
import { useUnits } from '../units/UnitsContext';
import { FigureWorking } from './FigureWorking';
import { DEFAULT_INSULATION_C, insulationNote, insulationRatings } from './wireRatings';
import { Vector3 } from 'three';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { resolvePart, type AssemblyDocument, type PartDocument, type RouteWaypoint, type SignalType } from './documents';
import { billOfMaterials, bomCsv, harnessOf, netColors, wireVizYaml, colorName } from './harness';
import { poseMatrix } from './mates';
import { newerParts } from './nodeParts';
import type { RunCheck } from './routing';
import type { Documents } from './useDocuments';
import { isLibraryPart } from '../library/part';
import { PassagePanel } from './PassagePanel';
import { ArmWiring } from './ArmWiring';
import { PinRules } from './PinRules';
import type { LibraryView } from '../library/view';
import {
  connectorName, connectorsOf, connectPins, netOf, pairPins, pinName, removeNet, setRoute, signalNames, updateNet, type Connector,
} from './wiring';

/** What a library part says about where its pins come from, when it does. */
function pinoutOf(port: PartDocument['ports'][number]): { pinout: 'published' | 'generic'; basis: string; pinNotes?: string[] } | null {
  const { pinout, basis, pinNotes } = port.metadata;
  if ((pinout !== 'published' && pinout !== 'generic') || typeof basis !== 'string') return null;
  return { pinout, basis, ...Array.isArray(pinNotes) && pinNotes.every(note => typeof note === 'string') ? { pinNotes: pinNotes as string[] } : {} };
}

/* The wiring of an assembly, beside the view: what is connected, where the wire runs,
 * whether it survives the joints, and what to buy. */

const gauges = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const endValue = (connector: Connector) => JSON.stringify([connector.instanceId, connector.portId]);
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** Cable lengths and radii to about a tenth of a millimetre, which is finer than anyone cuts. */
const places: Record<AuthoringUnit, number> = { mm: 1, cm: 2, m: 4, in: 2 };
export const wireLength = (mm: number, units: AuthoringUnit) => `${Number(lengthFromMm(mm, units).toFixed(places[units]))} ${units}`;

function download(name: string, text: string, type: string) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 0);
}

interface PanelProps {
  documents: Documents;
  assembly: AssemblyDocument;
  /** The assembly is worn, so its harness files carry the clinician note. */
  worn: boolean;
  /** What the project's library parts are, for the wiring the arm's parts call for. */
  library: LibraryView;
  checks: RunCheck[];
  units: AuthoringUnit;
  /** The run marked in the view. */
  selected: string | null;
  onSelect: (key: string | null) => void;
  /** How each run stands against the solids of the parts: the `wires:` rows of the Checks panel, as they read now. */
  against: { entries: CheckEntry[]; running: boolean; onCheck: () => void; onShow: (target: ShowTarget) => void };
  /** Pinning a point on a part to give a cable a way through it. */
  openings: Omit<ComponentProps<typeof PassagePanel>, 'assembly'>;
  onUpdate: (instanceId: string, part: PartDocument) => void;
  onOpenPart: (instanceId: string) => void;
  onClose: () => void;
}

/** Choose two connectors, then which pin meets which. Pins of the same label are paired already. */
function ConnectForm({ assembly, connectors, apply }: {
  assembly: AssemblyDocument; connectors: Connector[]; apply: (next: () => AssemblyDocument, label: string, message: string) => boolean;
}) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [chosen, setChosen] = useState<Record<string, string>>({});
  // With only two connectors there is nothing to choose.
  const only = connectors.length === 2 ? connectors.map(endValue) : null;
  const first = connectors.find(item => endValue(item) === (from || only?.[0]));
  const second = connectors.find(item => endValue(item) === (to || only?.[1]) && item !== first);
  const paired = first && second ? pairPins(first.port, second.port) : [];
  const keyOf = (pin: string) => `${first && endValue(first)}>${second && endValue(second)}>${pin}`;
  const pairs = first && second ? first.port.pins.map((pin, i) => [pin, chosen[keyOf(pin)] ?? paired[i] ?? ''] as const) : [];
  const end = (connector: Connector, pin: string) => ({ instanceId: connector.instanceId, portId: connector.portId, pin });
  // A pair already on one net needs no wire.
  const fresh = pairs.filter(([pin, other]) => {
    if (!other) return false;
    const net = netOf(assembly, end(first!, pin));
    return !net || net !== netOf(assembly, end(second!, other));
  });
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!fresh.length) return;
    const done = apply(
      () => connectPins(assembly, fresh.map(([pin, other]) => [end(first!, pin), end(second!, other)])),
      'Connect pins', `Connected ${count(fresh.length, 'pin')} of ${connectorName(first!)} to ${connectorName(second!)}.`,
    );
    if (done) setChosen({});
  };
  const select = (label: string, value: Connector | undefined, set: (next: string) => void, other?: Connector) => <label>{label}
    <select value={value ? endValue(value) : ''} onChange={event => set(event.target.value)}>
      <option value="" disabled>Choose a connector</option>
      {connectors.filter(item => item !== other).map(item => <option key={endValue(item)} value={endValue(item)}>{connectorName(item)}</option>)}
    </select>
  </label>;

  return <form className="wiring-connect" onSubmit={send} aria-label="Connect pins">
    {select('From', first, setFrom)}
    {select('To', second, setTo, first)}
    {pairs.length > 0 && <fieldset>
      <legend>Pins</legend>
      {pairs.map(([pin, other]) => <label key={keyOf(pin)} className="pin-pair">
        <span>{pin}</span>
        <select aria-label={`Pin for ${pin}`} value={other} onChange={event => setChosen(current => ({ ...current, [keyOf(pin)]: event.target.value }))}>
          <option value="">Not connected</option>
          {second!.port.pins.map(option => <option key={option}>{option}</option>)}
        </select>
      </label>)}
    </fieldset>}
    <button type="submit" className="is-primary" disabled={!fresh.length}>{fresh.length ? `Connect ${count(fresh.length, 'pin')}` : 'Connect'}</button>
    {first && second && !fresh.length && pairs.some(([, other]) => other) && <p className="wiring-note">These pins are already connected.</p>}
  </form>;
}

/** What one wire carries, typed in amperes (or milliamperes) and kept when the field is left or Enter is pressed: one step for Undo, not one a key. Empty says none is known. */
function CurrentField({ assembly, net, apply }: { assembly: AssemblyDocument; net: AssemblyDocument['nets'][number]; apply: Parameters<typeof ConnectForm>[0]['apply'] }) {
  const units = useUnits();
  const shown = net.currentA === undefined ? '' : units.value('current', net.currentA);
  const [draft, setDraft] = useState<{ of: string; text: string } | null>(null);
  const text = draft && draft.of === shown ? draft.text : shown;
  const commit = () => {
    if (text.trim() === shown.trim()) { setDraft(null); return; }
    const typed = text.trim();
    const parsed = typed ? units.read('current', typed, net.currentA) : null;
    if (parsed && !parsed.ok) { apply(() => { throw Error(parsed.reason); }, 'Enter current', ''); return; }
    const value = parsed ? parsed.value : null;
    apply(() => updateNet(assembly, net.id, { currentA: value }), 'Enter wire current', value === null ? `${net.name} has no current entered.` : `${net.name} carries ${units.text('current', value)}.`);
    setDraft(null);
  };
  return <label className="net-current">{units.label('Current', 'current')}
    <input inputMode="decimal" aria-label={`Current of ${net.name}`} value={text} placeholder="Not set"
      onChange={event => setDraft({ of: shown, text: event.target.value })} onBlur={commit}
      onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); commit(); } }} />
  </label>;
}

function NetTable({ assembly, apply }: { assembly: AssemblyDocument; apply: Parameters<typeof ConnectForm>[0]['apply'] }) {
  const units = useUnits();
  const colors = netColors(assembly);
  return <table className="net-table" aria-label="Nets">
    <thead><tr><th scope="col">Net</th><th scope="col">Type</th><th scope="col">AWG</th></tr></thead>
    <tbody>{assembly.nets.map(net => {
      const pins = net.pins.map(pin => pinName(assembly, pin));
      return <tr key={net.id} aria-label={`${net.name}, ${signalNames[net.signal]}, ${net.gaugeAwg} AWG, ${pins.join(' to ')}`}>
        <td>
          <span className="net-name"><span className={`wire-swatch wire-${colors.get(net.id)}`} title={`${colorName(colors.get(net.id)!)} wire`} />{net.name}</span>
          <ul>{pins.map(pin => <li key={pin}>{pin}</li>)}</ul>
          <CurrentField assembly={assembly} net={net} apply={apply} />
          {typeof net.metadata.currentBasis === 'string' && net.currentA !== undefined && <p className="wiring-note">{net.metadata.currentBasis}</p>}
          <label className="net-current">Insulation
            <select aria-label={`Insulation rating of ${net.name}`} value={net.insulationC ?? DEFAULT_INSULATION_C}
              onChange={event => apply(() => updateNet(assembly, net.id, { insulationC: Number(event.target.value) === DEFAULT_INSULATION_C ? null : Number(event.target.value) }), 'Change insulation rating', `${net.name}'s insulation is rated ${units.text('temperature', Number(event.target.value), { digits: 3 })}.`)}>
              {insulationRatings.map(value => <option key={value} value={value} title={insulationNote(value)}>{units.text('temperature', value, { digits: 3 })}</option>)}
            </select>
          </label>
          <button type="button" className="net-remove" aria-label={`Remove net ${net.name}`}
            onClick={() => apply(() => removeNet(assembly, net.id), `Remove net ${net.name}`, `Removed net ${net.name}.`)}>Remove</button>
        </td>
        <td><select aria-label={`Signal type of ${net.name}`} value={net.signal}
          onChange={event => apply(() => updateNet(assembly, net.id, { signal: event.target.value as SignalType }), 'Change signal type', `${net.name} is a ${signalNames[event.target.value as SignalType].toLowerCase()} net.`)}>
          {Object.entries(signalNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></td>
        <td><select aria-label={`Wire gauge of ${net.name}`} value={net.gaugeAwg}
          onChange={event => apply(() => updateNet(assembly, net.id, { gaugeAwg: Number(event.target.value) }), 'Change wire gauge', `${net.name} is ${event.target.value} AWG.`)}>
          {[...new Set([...gauges, net.gaugeAwg])].sort((a, b) => a - b).map(value => <option key={value} value={value}>{value}</option>)}
        </select></td>
      </tr>;
    })}</tbody>
  </table>;
}

/** The choices about one run, edited together and applied as one step. */
function RouteForm({ assembly, check, units, apply }: {
  assembly: AssemblyDocument; check: RunCheck; units: AuthoringUnit; apply: Parameters<typeof ConnectForm>[0]['apply'];
}) {
  const { run } = check;
  const text = (mm: number | null | undefined) => mm === null || mm === undefined ? '' : String(Number(lengthFromMm(mm, units).toFixed(4)));
  const fields = (points: RouteWaypoint[]) => points.map(point => ({ instanceId: point.instanceId, at: point.atMm.map(value => text(value)) }));
  const [length, setLength] = useState(() => text(run.route?.lengthMm));
  const [radius, setRadius] = useState(() => text(run.route?.minBendRadiusMm));
  const [via, setVia] = useState(() => fields(check.via));
  const [edited, setEdited] = useState(false);
  const [problem, setProblem] = useState('');
  const change = (next: typeof via) => { setVia(next); setEdited(true); setProblem(''); };
  const label = `${check.names[0]} to ${check.names[1]}`;

  const millimetres = (value: string, what: string, positive = true) => {
    const mm = typedLength(value, units);
    if (!Number.isFinite(mm) || (positive && mm <= 0) || Math.abs(mm) > 100000) throw Error(`Enter ${what}.`);
    return mm;
  };
  const send = (event: FormEvent) => {
    event.preventDefault();
    try {
      const change = {
        lengthMm: length.trim() ? millimetres(length, 'a cut length greater than zero, or leave it blank') : null,
        minBendRadiusMm: radius.trim() ? millimetres(radius, 'a bend radius greater than zero, or leave it blank') : null,
        via: edited ? via.map((point, i) => ({
          instanceId: point.instanceId,
          atMm: point.at.map(value => millimetres(value, `all three coordinates of waypoint ${i + 1}`, false)) as [number, number, number],
        })) : run.route?.via ?? null,
      };
      apply(() => setRoute(assembly, run.ends, change), 'Edit cable route', `Updated the route from ${label}.`);
      setProblem('');
    } catch (cause) { setProblem(cause instanceof Error ? cause.message : String(cause)); }
  };
  /** A new waypoint starts halfway along the route, on the component it leaves from. */
  const add = () => {
    const world = check.points.map(point => {
      const instance = assembly.instances.find(item => item.id === point.instanceId)!;
      return new Vector3(...point.atMm).applyMatrix4(poseMatrix(instance));
    });
    const instance = assembly.instances.find(item => item.id === run.ends[0].instanceId)!;
    const middle = world.length ? world[1].clone().add(world[world.length - 2]).multiplyScalar(0.5) : new Vector3();
    const local = middle.applyMatrix4(poseMatrix(instance).invert());
    const at = Math.ceil(via.length / 2);
    change([...via.slice(0, at), { instanceId: instance.id, at: local.toArray().map(value => text(Math.round(value * 10) / 10)) }, ...via.slice(at)]);
  };

  return <form className="route-form" onSubmit={send} aria-label={`Route from ${label}`} noValidate>
    <label>Cut length ({units})
      <input inputMode="decimal" value={length} placeholder={check.cutMm === null ? 'Automatic' : `Automatic: ${text(check.cutMm)}`} onChange={event => setLength(event.target.value)} />
    </label>
    <label>Minimum bend radius ({units})
      <input inputMode="decimal" value={radius} placeholder={`Estimate: ${text(Math.ceil(check.bend.requiredMm * 10) / 10)}`} onChange={event => setRadius(event.target.value)} />
    </label>
    <fieldset>
      <legend>Waypoints{check.automatic && !edited ? ' (automatic)' : ''}</legend>
      <p className="wiring-note">Each moves with its component, in that part's coordinates.</p>
      {via.map((point, i) => <div key={i} className="waypoint" role="group" aria-label={`Waypoint ${i + 1}`}>
        <select aria-label={`Waypoint ${i + 1} component`} value={point.instanceId}
          onChange={event => change(via.map((other, j) => j === i ? { ...other, instanceId: event.target.value } : other))}>
          {assembly.instances.map(instance => <option key={instance.id} value={instance.id}>{instance.name}</option>)}
        </select>
        {(['X', 'Y', 'Z'] as const).map((axis, k) => <label key={axis}>{axis}
          <input inputMode="decimal" aria-label={`Waypoint ${i + 1} ${axis} (${units})`} value={point.at[k]}
            onChange={event => change(via.map((other, j) => j === i ? { ...other, at: other.at.map((value, n) => n === k ? event.target.value : value) } : other))} />
        </label>)}
        <button type="button" aria-label={`Remove waypoint ${i + 1}`} onClick={() => change(via.filter((_, j) => j !== i))}>×</button>
      </div>)}
      <button type="button" onClick={add} disabled={!check.points.length}>Add waypoint</button>
    </fieldset>
    {problem && <p className="wiring-problem" role="alert">{problem}</p>}
    <div className="wiring-actions">
      {run.route?.via && <button type="button" onClick={() => apply(() => setRoute(assembly, run.ends, { via: null }), 'Automatic route', `The route from ${label} is automatic again.`)}>Automatic route</button>}
      <button type="submit" className="is-primary">Apply route</button>
    </div>
  </form>;
}

/** What the cable does at the parts it meets, for one run: its verdict in the words the Checks panel uses, and where it goes wrong. */
function Against({ entries, onShow }: { entries: CheckEntry[]; onShow: (target: ShowTarget) => void }) {
  const units = useUnits();
  return <>{entries.map(entry => <div key={entry.id} className={`run-parts is-${entry.state}`} role="status">
    <p><StateTag state={entry.state} caution={entry.caution} /> <span>{entry.why}</span></p>
    {entry.state !== 'pass' && entry.fix && <p className="run-parts-fix">{entry.fix}</p>}
    {entry.working && <FigureWorking source={entry.working.source} steps={entry.working.steps} units={units} />}
    {entry.state === 'fail' && <button type="button" aria-label={`Show me: ${entry.title}`} onClick={() => onShow(entry.show)}>Show me</button>}
  </div>)}</>;
}

function Runs({ assembly, checks, units, selected, onSelect, apply, against }: {
  assembly: AssemblyDocument; checks: RunCheck[]; units: AuthoringUnit; selected: string | null;
  onSelect: (key: string | null) => void; apply: Parameters<typeof ConnectForm>[0]['apply']; against: PanelProps['against'];
}) {
  return <ul className="run-list" aria-label="Cable runs">{checks.map(check => {
    const { run, names, findings } = check;
    const open = selected === run.key;
    const problems = findings.filter(item => item.severity === 'problem').length;
    return <li key={run.key} className={`run${open ? ' is-selected' : ''}`}>
      <button type="button" className="run-title" aria-expanded={open} onClick={() => onSelect(open ? null : run.key)}>
        <span>{names[0]}</span> <span aria-hidden="true">→</span><span className="sr-only">to</span> <span>{names[1]}</span>
      </button>
      <p className="run-facts">
        <span className={`run-state is-${problems ? 'problem' : findings.length ? 'warning' : 'ok'}`}>{problems ? count(problems, 'problem') : findings.length ? 'Check' : 'Clear'}</span>
        {count(run.conductors.length, 'wire')}
        {check.cutMm !== null && ` · cut ${wireLength(check.cutMm, units)}`}
      </p>
      {findings.length > 0 && <ul className="run-findings">
        {findings.map(finding => <li key={finding.text} className={`is-${finding.severity}`}>{finding.text}</li>)}
      </ul>}
      <Against entries={against.entries.filter(entry => entry.show.kind === 'wire' && entry.show.runKey === run.key)} onShow={against.onShow} />
      {open && <>
        {check.cutMm !== null && <dl className="run-lengths">
          <div><dt>Path now</dt><dd>{wireLength(check.lengthMm, units)}</dd></div>
          {check.joints.length > 0 && <div><dt>Longest over {check.joints.join(', ')}</dt><dd>{wireLength(check.requiredMm, units)}</dd></div>}
          <div><dt>Tightest bend</dt><dd>{check.bend.tightestMm === null ? 'Straight' : wireLength(check.bend.tightestMm, units)}</dd></div>
        </dl>}
        <RouteForm key={JSON.stringify([run.route, check.via, units])} assembly={assembly} check={check} units={units} apply={apply} />
      </>}
    </li>;
  })}</ul>;
}

function Materials({ assembly, worn, checks, units, onDownload }: {
  assembly: AssemblyDocument; worn: boolean; checks: RunCheck[]; units: AuthoringUnit; onDownload: (name: string) => void;
}) {
  const id = useId();
  const harness = harnessOf(assembly, checks);
  const file = assembly.name.replace(/[^\p{L}\p{N} ._-]+/gu, '-');
  const unrouted = checks.filter(check => check.cutMm === null).length;
  const save = (name: string, text: string, type: string) => { download(name, text, type); onDownload(name); };
  return <section aria-labelledby={id}>
    <h3 id={id}>Bill of materials</h3>
    <table className="bom-table" aria-label="Harness bill of materials">
      <thead><tr><th scope="col">Item</th><th scope="col">Quantity</th></tr></thead>
      <tbody>{billOfMaterials(harness).map(line => <tr key={line.description}>
        <td>{line.description}</td>
        <td>{line.unit === 'mm' ? wireLength(line.quantity, units) : `${line.quantity} ${line.unit}`}</td>
      </tr>)}</tbody>
    </table>
    {unrouted > 0 && <p className="wiring-note">Wire for {count(unrouted, 'run')} without a route is not counted.</p>}
    <div className="wiring-actions">
      <button type="button" onClick={() => save(`${file}.harness.yml`, wireVizYaml(assembly.name, harness, worn), 'application/yaml')}>Download WireViz</button>
      <button type="button" onClick={() => save(`${file}.harness-bom.csv`, bomCsv(harness, worn), 'text/csv')}>Download CSV</button>
    </div>
  </section>;
}

export function WiringPanel({ documents, assembly, worn, library, checks, units, selected, onSelect, against, openings, onUpdate, onOpenPart, onClose }: PanelProps) {
  const id = useId();
  const [problem, setProblem] = useState<{ base: AssemblyDocument; text: string } | null>(null);
  const [basis, setBasis] = useState<string | null>(null);
  const connectors = connectorsOf(assembly);
  const problems = checks.reduce((sum, check) => sum + check.findings.filter(item => item.severity === 'problem').length, 0);

  /** Each change is one step Undo can take back. */
  const apply = (next: () => AssemblyDocument, label: string, message: string) => {
    try {
      documents.apply(next(), label, message);
      setProblem(null);
      return true;
    } catch (cause) {
      setProblem({ base: assembly, text: cause instanceof Error ? cause.message : String(cause) });
      return false;
    }
  };
  const updates = newerParts(assembly, documents.savedDocuments.map(item => item.file.document));
  const components = assembly.instances.map(instance => {
    const part = resolvePart(assembly, instance.reference);
    const newer = updates.get(instance.id);
    return { instance, part, newer, ports: connectors.filter(item => item.instanceId === instance.id) };
  });
  const outdated = components.filter(item => item.newer);
  const bought = components.some(item => isLibraryPart(item.part));
  const wired = connectors.reduce((sum, item) => sum + item.port.pins.filter(pin => netOf(assembly, { instanceId: item.instanceId, portId: item.portId, pin })).length, 0);
  const pins = connectors.reduce((sum, item) => sum + item.port.pins.length, 0);

  return <aside className="wiring-panel" aria-label="Wiring">
    <div className="queue-heading">
      <h2>Wiring</h2>
      {assembly.nets.length > 0 && <span>{count(assembly.nets.length, 'net')}{problems > 0 && ` · ${count(problems, 'problem')}`}</span>}
      <button type="button" className="panel-close" aria-label="Close wiring" onClick={onClose}>×</button>
    </div>
    <div className="wiring-scroll">
      {outdated.map(({ instance, newer }) => <div key={instance.id} className="wiring-update">
        <p>{instance.name} has a newer saved revision.</p>
        <button type="button" onClick={() => onUpdate(instance.id, newer!)}>Use revision {newer!.revision}</button>
      </div>)}
      {problem?.base === assembly && <p className="wiring-problem" role="alert">{problem.text}</p>}
      <ArmWiring assembly={assembly} library={library} apply={apply} />
      <PinRules assembly={assembly} library={library} apply={apply} />
      {!assembly.instances.length ? <p className="wiring-empty">Insert components first. Wires run between their connectors.</p>
        : connectors.length < 2 ? <p className="wiring-empty">
          {connectors.length ? 'Only one connector so far. A wire needs two.' : 'No component has a connector yet.'} Open a part, add one with Connector, save it, then use the new revision here.
          {bought && ' A library part is used as it is. Motors in the standard library carry their lead connectors; your own parts need theirs before you save them to My library.'}
        </p>
          : <section aria-labelledby={`${id}-connect`}>
            <h3 id={`${id}-connect`}>Connect</h3>
            <ConnectForm assembly={assembly} connectors={connectors} apply={apply} />
          </section>}
      {assembly.nets.length > 0 && <>
        <section aria-labelledby={`${id}-nets`}>
          <h3 id={`${id}-nets`}>Nets</h3>
          <NetTable assembly={assembly} apply={apply} />
        </section>
        <section aria-labelledby={`${id}-runs`}>
          <h3 id={`${id}-runs`}>Cable runs</h3>
          <Against entries={against.entries.filter(entry => entry.show.kind === 'wire' && entry.show.runKey === null)} onShow={against.onShow} />
          <Runs assembly={assembly} checks={checks} units={units} selected={selected} onSelect={onSelect} apply={apply} against={against} />
          <div className="wiring-actions">
            <button type="button" disabled={against.running} onClick={against.onCheck}>{against.running ? 'Checking…' : 'Check against the parts'}</button>
          </div>
          <p className="wiring-note">Each cable is drawn as thick as its wires make it and checked against the exact solid of every part, along its straight segments with the assembly as it stands. A cable through a part needs an opening in it. Each wire's heat is estimated from the current you enter for it, against the part it goes through; voltage drop is not analyzed.</p>
          <p className="wiring-note">Bends and length are checked at sampled joint positions; where the cable meets the parts is not swept through the joints' travel.</p>
        </section>
        <PassagePanel assembly={assembly} {...openings} />
        <Materials assembly={assembly} worn={worn} checks={checks} units={units} onDownload={name => documents.announce(`Downloaded ${name}`)} />
      </>}
      {components.length > 0 && <section aria-labelledby={`${id}-components`}>
        <h3 id={`${id}-components`}>Components{pins > 0 && <span>{wired} of {count(pins, 'pin')} wired</span>}</h3>
        <ul className="wiring-components">{components.map(({ instance, part, ports }) => <li key={instance.id}>
          <div>
            <strong>{instance.name}</strong>
            <span>{ports.length ? ports.map(item => `${item.port.name}: ${item.port.pins.join(', ')}`).join(' · ') : 'No connectors'}</span>
            {ports.filter(item => pinoutOf(item.port)).map(item => <span key={item.portId} className="wiring-pinout">
              {ports.length > 1 ? `${item.port.name}: ` : ''}{pinoutOf(item.port)!.pinout === 'published' ? 'Pinout from the maker’s listing' : 'Generic pinout, check the maker’s datasheet'}
              {' '}<button type="button" className="wiring-basis-toggle" aria-expanded={basis === item.portId} aria-label={`What the ${item.port.name} pinout of ${instance.name} rests on`}
                onClick={() => setBasis(basis === item.portId ? null : item.portId)}>{basis === item.portId ? 'Hide' : 'Why'}</button>
              {basis === item.portId && <span role="note" className="wiring-basis">{pinoutOf(item.port)!.basis}
                {pinoutOf(item.port)!.pinNotes && ` ${item.port.pins.map((pin, i) => `${pin}: ${pinoutOf(item.port)!.pinNotes![i]}`).join('; ')}.`}</span>}
            </span>)}
          </div>
          {isLibraryPart(part) ? <span className="wiring-library">Library part</span>
            : <button type="button" aria-label={`Open part of ${instance.name}`} onClick={() => onOpenPart(instance.id)}>Open part</button>}
        </li>)}</ul>
      </section>}
    </div>
  </aside>;
}
