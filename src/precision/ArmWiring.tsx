/* The arm's wiring in the Wiring panel: what its placed electronics, motors and servo call for, joined in one step you can undo, and
 * every pin that matters either wired or left alone on purpose, with a reason. Nothing here is an electrical simulation. */
import { useId, useState, type FormEvent } from 'react';
import { pinCoverage, planArmWiring, wireTheArm, type PinCoverage, type PlannedWire, type WireState } from '../library/armWiring';
import type { LibraryView } from '../library/view';
import { useUnits } from '../units/UnitsContext';
import type { AssemblyDocument } from './documents';
import { clearUnused, markUnused } from './wiring';

type Apply = (next: () => AssemblyDocument, label: string, message: string) => boolean;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const stateWords: Record<WireState, string> = { wired: 'Wired', 'to-wire': 'To wire', 'to-finish': 'Partly wired', conflict: 'Wired differently' };

/** Say why an open pin is left alone. */
function Leave({ row, assembly, apply }: { row: PinCoverage; assembly: AssemblyDocument; apply: Apply }) {
  const [reason, setReason] = useState('');
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (apply(() => markUnused(assembly, row.pin, reason), 'Mark pin unused', `${row.name} is left unconnected on purpose.`)) setReason('');
  };
  return <form className="pin-leave" onSubmit={send} aria-label={`Leave ${row.name} unconnected`}>
    <input aria-label={`Why ${row.name} is unconnected`} placeholder="Why it is left alone" value={reason} onChange={event => setReason(event.target.value)} />
    <button type="submit" disabled={!reason.trim()}>Mark unused</button>
  </form>;
}

function Wires({ wires }: { wires: PlannedWire[] }) {
  const units = useUnits();
  return <table className="net-table arm-wires" aria-label="Wires the arm calls for">
    <thead><tr><th scope="col">Wire</th><th scope="col">State</th></tr></thead>
    <tbody>{wires.map(wire => <tr key={wire.key} aria-label={`${wire.name}, ${stateWords[wire.state]}`}>
      <td>
        <span className="net-name">{wire.name}</span>
        {wire.pins.length > 0 && <ul>{wire.names.map(name => <li key={name}>{name}</li>)}</ul>}
        <p className="wiring-note">{wire.why}</p>
        {wire.pins.length > 0 && <p className="wiring-note">{wire.gaugeAwg} AWG{wire.currentA !== null && `, ${units.text('current', wire.currentA, { digits: 3 })} per wire`}. {wire.basis}</p>}
        {wire.missing.length > 0 && <p className="wiring-note">Waiting: {wire.missing.join('; ')}.</p>}
        {wire.conflict && <p className="wiring-note">{wire.conflict}. Left as you made it.</p>}
      </td>
      <td>{stateWords[wire.state]}</td>
    </tr>)}</tbody>
  </table>;
}

export function ArmWiring({ assembly, library, apply }: { assembly: AssemblyDocument; library: LibraryView; apply: Apply }) {
  const id = useId();
  const plan = planArmWiring(assembly, library);
  const placed = plan.wires.some(wire => wire.pins.length > 1) || plan.unused.length > 0;
  if (!placed) return null;
  const rows = pinCoverage(assembly, plan);
  const wired = rows.filter(row => row.state === 'wired'), left = rows.filter(row => row.state === 'unused'), open = rows.filter(row => row.state === 'open');
  const wireIt = () => apply(() => wireTheArm(assembly, library), 'Wire the arm', 'Wired the arm from its placed parts: every pin that matters is wired or left alone with a reason.');

  return <section aria-labelledby={`${id}-arm`} className="arm-wiring">
    <h3 id={`${id}-arm`}>The arm&rsquo;s wiring<span>{count(wired.length, 'pin')} wired · {left.length} left alone · {open.length} open</span></h3>
    <p className="wiring-note">Each driver, switch, supply, motor and the servo is joined by the pins the library says they are. The stop is in series with the relay coil, so pressing it opens the motor supply. Releasing it closes the contact again and nothing here needs a reset, so motor power comes back on its own. This is wiring from the parts you placed, not an electrical simulation.</p>
    <div className="wiring-actions">
      <button type="button" className="is-primary" onClick={wireIt} disabled={plan.todo === 0}>{plan.todo === 0 ? 'The arm is wired' : 'Wire the arm'}</button>
    </div>
    {plan.absent.length > 0 && <p className="wiring-note">Not placed yet: {plan.absent.join(', ')}. Wires to them wait for them.</p>}
    <details className="arm-review">
      <summary>Review the {count(plan.wires.filter(wire => wire.pins.length > 1).length, 'wire')}</summary>
      <Wires wires={plan.wires.filter(wire => wire.pins.length > 1 || wire.missing.length > 0)} />
    </details>
    <h4>Pins that matter</h4>
    {open.length === 0 ? <p className="wiring-note" role="status">Every pin that matters is connected or marked unused.</p>
      : <ul className="pin-open" aria-label="Open pins">{open.map(row => <li key={`${row.pin.instanceId}${row.pin.portId}${row.pin.pin}`}>
        <span>{row.name}</span>
        <Leave row={row} assembly={assembly} apply={apply} />
      </li>)}</ul>}
    {left.length > 0 && <details className="arm-unused">
      <summary>{count(left.length, 'pin')} left alone on purpose</summary>
      <ul aria-label="Unused pins">{left.map(row => <li key={`${row.pin.instanceId}${row.pin.portId}${row.pin.pin}`}>
        <strong>{row.name}</strong>
        <span className="wiring-note">{row.reason}</span>
        <button type="button" aria-label={`Ask about ${row.name} again`} onClick={() => apply(() => clearUnused(assembly, row.pin), 'Ask about pin again', `${row.name} is asked about again.`)}>Ask again</button>
      </li>)}</ul>
    </details>}
  </section>;
}
