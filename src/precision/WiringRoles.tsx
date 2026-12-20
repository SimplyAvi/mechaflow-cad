/* Saying which part is what in the wiring: a picker for one component or plan node, and the list of every component that could be wired. */
import { useState, type ReactNode } from 'react';
import { electricalPorts } from '../library/roles';
import { itemFor, type LibraryView } from '../library/view';
import {
  componentRoles, roleHolders, roleLabels, rolesFitting, setWiringRole, takenRoles, type RoleTarget,
} from '../library/wiringRoles';
import { resolvePart, WIRING_ROLES, type AssemblyDocument, type WiringRole } from './documents';

/** One step Undo can take back, and what to say about it. */
export type ApplyRole = (next: () => AssemblyDocument, label: string, message: string) => unknown;

const listed = (names: string[]) => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/** The role of one part, with the roles it is made for listed first. Choosing a role another part has moves it here, and says so. */
export function RoleSelect({ assembly, target, name, value, fitting = [], id, label, describedBy, disabled, apply }: {
  assembly: AssemblyDocument; target: RoleTarget;
  /** What the part is called, for what is said when its role changes. */
  name: string;
  value: WiringRole | undefined;
  fitting?: readonly WiringRole[];
  id?: string; label?: string; describedBy?: string; disabled?: boolean;
  apply: ApplyRole;
}) {
  const labels = roleLabels(assembly);
  const others = takenRoles(assembly, target);
  const option = (role: WiringRole) => {
    const { placed, planned } = (role !== value && others.get(role)) || { placed: [], planned: [] };
    const taken = placed.length ? ` (now ${listed(placed)})` : planned.length ? ` (planned: ${listed(planned)})` : '';
    return <option key={role} value={role}>{labels[role]}{taken}</option>;
  };
  const rest = WIRING_ROLES.filter(role => !fitting.includes(role));
  const choose = (role: WiringRole | null) => {
    const held = role ? others.get(role) : undefined;
    const from = held ? [...held.placed, ...held.planned] : [];
    const next = setWiringRole(assembly, target, role);
    const before = assembly.wristControl, after = next.wristControl;
    const swapped = before && after?.handSensorId === before.forearmSensorId && after.forearmSensorId === before.handSensorId;
    const moved = swapped ? ` ${listed(from)} took its place as the other sensor.`
      : from.length ? ` ${listed(from)} no longer ${from.length === 1 ? 'is' : 'are'}.` : '';
    const ended = before && !after ? ' The wrist control is removed: it needs both sensor roles.' : '';
    const pins = (of: AssemblyDocument) => of.nets.reduce((sum, net) => sum + net.pins.length, 0);
    const unwired = pins(next) < pins(assembly) ? ' The sensor wires planned for the old roles came off: wire again.' : '';
    apply(() => next, `Wiring role of ${name}`, `${role ? `${name} is wired as ${labels[role]}.${moved}` : `${name} has no wiring role.`}${ended}${unwired}`);
  };
  return <select id={id} aria-label={label} aria-describedby={describedBy} disabled={disabled} value={value ?? ''}
    onChange={event => choose(event.target.value ? event.target.value as WiringRole : null)}>
    <option value="">No role</option>
    {fitting.length > 0 ? <>
      <optgroup label="Made for this part">{fitting.map(option)}</optgroup>
      <optgroup label="Other roles">{rest.map(option)}</optgroup>
    </> : rest.map(option)}
  </select>;
}

/** The components with a connector, or already with a role: what each one is. */
export function roleCandidates(assembly: AssemblyDocument) {
  const roles = componentRoles(assembly);
  return assembly.instances.flatMap(instance => {
    const ports = electricalPorts(assembly, instance);
    const component = roles.get(instance.id) ?? [];
    const role = component.length === 1 ? component[0] : undefined;
    return ports.length || role ? [{ instance, ports, role }] : [];
  });
}

export function WiringRoles({ assembly, library, apply, about }: {
  assembly: AssemblyDocument; library: LibraryView; apply: ApplyRole;
  /** What giving roles does, shown with the list. */
  about?: ReactNode;
}) {
  const parts = roleCandidates(assembly).map(part => ({
    ...part, fitting: rolesFitting(itemFor(resolvePart(assembly, part.instance.reference), library), part.ports),
  }));
  const assigned = parts.filter(part => part.role).length;
  // Open when giving roles is the thing to do: library parts made for one are placed and none has one yet. Parts the user wires
  // by hand, and a design that came tagged, keep it folded away.
  const [open, setOpen] = useState(() => !assigned && parts.some(part => part.fitting.length > 0));
  const holders = roleHolders(assembly);
  return <details className="wiring-roles" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Which part does what <span>{assigned} of {parts.length} with a role</span></summary>
    {about && <p className="wiring-note">{about}</p>}
    <ul aria-label="Wiring roles">{parts.map(({ instance, fitting, role }) => {
      const used = role && holders.get(role)?.[0];
      return <li key={instance.id}>
        <span>{instance.name}</span>
        <RoleSelect assembly={assembly} target={{ instanceId: instance.id }} name={instance.name} label={`Wiring role of ${instance.name}`}
          value={role} fitting={fitting} apply={apply} />
        {used && used.id !== instance.id && <p className="wiring-note">Not wired: {used.name} has this role too and is the one used.</p>}
      </li>;
    })}</ul>
  </details>;
}
