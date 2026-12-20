/* Which part is what in the wiring. A placed component, or the plan node it stands for, is tagged with a role of the wiring plan, and
 * Wire the arm and its checks find parts by that tag alone, so a design made from no template is wired like one that was. The industrial
 * arm template tags its own nodes (`data/system-templates.json`); anything else is tagged by the user. See docs/wiring-electronics.md. */
import { editDocument } from '../precision/documentFile';
import {
  WIRING_ROLES, type AssemblyDocument, type AssemblyInstance, type Port, type SystemNode, type WiringRole,
} from '../precision/documents';
import { nodeInstances } from '../precision/nodeParts';
import { armTemplateNodeKeys } from '../precision/systemTemplates';
import { pinKey, pruneWiring } from '../precision/wiring';
import type { LibraryItem } from './catalog';
import { pinRolesOf, pinsWithRole } from './roles';

/** Whether the design came from the industrial arm template, whose words for its own parts the wiring keeps. */
export const isArmDesign = (assembly: AssemblyDocument): boolean => assembly.nodes.some(node => node.origin?.templateId === 'arm-industrial');

const ARM_LABELS: Record<WiringRole, string> = {
  controller: 'Controller', 'yaw-driver': 'Yaw motor driver', 'elbow-driver': 'Elbow motor driver', supply: 'Power supply', converter: 'Servo converter',
  fuse: 'Motor rail fuse', stop: 'Emergency stop', relay: 'Motor power relay', 'yaw-end-stop': 'Yaw end stop', 'elbow-end-stop': 'Elbow end stop',
  'yaw-motor': 'Yaw motor', 'elbow-motor': 'Elbow motor', servo: 'Gripper servo',
  'hand-sensor': 'Hand motion sensor', 'forearm-sensor': 'Forearm motion sensor',
};
/** The same places in a design that has no yaw or elbow to speak of. */
const LABELS: Record<WiringRole, string> = {
  ...ARM_LABELS, 'yaw-driver': 'Motor 1 driver', 'elbow-driver': 'Motor 2 driver', 'yaw-end-stop': 'Motor 1 end stop', 'elbow-end-stop': 'Motor 2 end stop',
  'yaw-motor': 'Motor 1', 'elbow-motor': 'Motor 2', servo: 'Servo',
};
export const roleLabels = (assembly: AssemblyDocument): Record<WiringRole, string> => isArmDesign(assembly) ? ARM_LABELS : LABELS;

/** The plan nodes each component stands for, by component id. */
export function componentNodes(assembly: AssemblyDocument): Map<string, SystemNode[]> {
  const found = new Map<string, SystemNode[]>();
  for (const node of assembly.nodes) for (const instance of nodeInstances(assembly, node)) {
    found.set(instance.id, [...found.get(instance.id) ?? [], node]);
  }
  return found;
}

/** Each component's roles, by component id: its own tag, else its plan nodes' roles. A component with neither is left out. */
export function componentRoles(assembly: AssemblyDocument): Map<string, WiringRole[]> {
  const nodes = componentNodes(assembly);
  return new Map(assembly.instances.flatMap(instance => {
    const roles = instance.wiringRole ? [instance.wiringRole] : nodes.get(instance.id)?.flatMap(node => node.wiringRole ? [node.wiringRole] : []) ?? [];
    return roles.length ? [[instance.id, [...new Set(roles)]] as const] : [];
  }));
}

/** The components that have each role, the one the wiring takes first. Where the arm template tags two nodes with one role (its yaw
 * motor may be the shoulder's), its order decides; otherwise the order the components were placed in. */
export function roleHolders(assembly: AssemblyDocument): Map<WiringRole, AssemblyInstance[]> {
  const nodes = componentNodes(assembly);
  const found = new Map<WiringRole, Map<string, { instance: AssemblyInstance; rank: number }>>();
  for (const instance of assembly.instances) {
    const associations = instance.wiringRole ? [{ role: instance.wiringRole, node: undefined }] : (nodes.get(instance.id) ?? [])
      .flatMap(node => node.wiringRole ? [{ role: node.wiringRole, node }] : []);
    for (const { role, node } of associations) {
      const at = node?.origin ? armTemplateNodeKeys(role).indexOf(node.origin.nodeKey) : -1;
      const items = found.get(role) ?? new Map<string, { instance: AssemblyInstance; rank: number }>();
      const previous = items.get(instance.id);
      if (!previous || at >= 0 && at < previous.rank) items.set(instance.id, { instance, rank: at < 0 ? Number.MAX_SAFE_INTEGER : at });
      found.set(role, items);
    }
  }
  return new Map([...found].map(([role, items]) => [role, [...items.values()].sort((a, b) => a.rank - b.rank).map(item => item.instance)]));
}

/** What is being tagged. */
export type RoleTarget = { instanceId: string } | { nodeId: string };

const proposedNodes = (assembly: AssemblyDocument): SystemNode[] => assembly.proposals.flatMap(proposal => proposal.changes)
  .flatMap(change => change.collection === 'nodes' && change.after ? [change.after] : []);

/** For each role, the parts other than the target that have it, which setting it on the target takes it from: the placed ones, and the
 * plan nodes still to be placed. A role no other part has is left out. */
export function takenRoles(assembly: AssemblyDocument, target: RoleTarget): Map<WiringRole, { placed: string[]; planned: string[] }> {
  const own = 'nodeId' in target ? assembly.nodes.find(node => node.id === target.nodeId) : undefined;
  const skip = new Set(own ? nodeInstances(assembly, own).map(item => item.id) : ['instanceId' in target ? target.instanceId : '']);
  const roles = componentRoles(assembly);
  const taken = new Map<WiringRole, { placed: string[]; planned: string[] }>();
  const of = (role: WiringRole) => taken.get(role) ?? taken.set(role, { placed: [], planned: [] }).get(role)!;
  for (const item of assembly.instances) {
    for (const role of roles.get(item.id) ?? []) if (!skip.has(item.id)) of(role).placed.push(item.name);
  }
  for (const node of assembly.nodes) {
    if (node.wiringRole && node.id !== own?.id && !nodeInstances(assembly, node).length) of(node.wiringRole).planned.push(node.name);
  }
  return taken;
}

function tagRole(assembly: AssemblyDocument, target: RoleTarget, role: WiringRole | null): AssemblyDocument {
  const instance = 'instanceId' in target ? assembly.instances.find(item => item.id === target.instanceId) : undefined;
  const associated = instance ? componentNodes(assembly).get(instance.id) ?? [] : [];
  const inherited = associated.filter(item => item.wiringRole);
  const node = 'nodeId' in target ? assembly.nodes.find(item => item.id === target.nodeId)
    : instance && (!instance.wiringRole && associated.length === 1 ? associated[0]
      : associated.length > 1 && inherited.length === 1 ? inherited[0] : undefined);
  if (!instance && !node) throw Error('That part is no longer in this design.');
  if (role && !WIRING_ROLES.includes(role)) throw Error(`${role} is not a wiring role.`);
  const placed = node ? nodeInstances(assembly, node).map(item => item.id) : [];
  // Which record carries the tag: the node when it speaks for exactly the target, else the component itself.
  const onNode = node && (!instance || (placed.length === 1 && placed[0] === instance.id));
  const own = new Set(instance ? [instance.id] : placed);

  return editDocument(assembly, draft => {
    // The accepted nodes and the proposals that add them are kept alike, so undoing and accepting again keeps the choice.
    const tag = (nodeId: string, value: WiringRole | null) => {
      for (const item of [...draft.nodes, ...proposedNodes(draft)].filter(entry => entry.id === nodeId)) {
        if (value) item.wiringRole = value; else delete item.wiringRole;
      }
    };
    if (role) {
      for (const item of [...draft.nodes, ...proposedNodes(draft)]) if (item.wiringRole === role && item.id !== node?.id) tag(item.id, null);
      for (const item of draft.instances) if (item.wiringRole === role && !own.has(item.id)) delete item.wiringRole;
    }
    if (node?.wiringRole && instance && !onNode && placed.length > 1) {
      for (const item of draft.instances) if (placed.includes(item.id) && item.id !== instance.id && !item.wiringRole) item.wiringRole = node.wiringRole;
      tag(node.id, null);
    }
    // A component's own tag would hide the node's.
    for (const item of draft.instances) if (own.has(item.id)) delete item.wiringRole;
    if (onNode) { tag(node.id, role); return; }
    const mine = draft.instances.find(item => item.id === instance!.id)!;
    if (role) mine.wiringRole = role;
  });
}

/** The component the wiring takes for a role, by id. */
export const roleHolder = (assembly: AssemblyDocument, role: WiringRole): string | undefined => roleHolders(assembly).get(role)?.[0]?.id;

/** The two motion sensors of a wrist control. */
export const SENSOR_ROLES = ['hand-sensor', 'forearm-sensor'] as const;

/** Take off the wires Wire the arm ran for sensor roles that have moved, so it can run them again for the parts that have them now: the
 * address wire of a sensor whose role changed, and every one of them of a part that is no sensor any more. Wires made by hand stay. */
function dropSensorWiring(draft: AssemblyDocument, before: readonly (string | undefined)[], after: readonly (string | undefined)[]): void {
  const changed = draft.instances.filter(item => before.includes(item.id) && before.indexOf(item.id) !== after.indexOf(item.id));
  const ids = changed.map(item => item.id), gone = ids.filter(id => !after.includes(id));
  for (const net of draft.nets) {
    if (net.metadata.arm === undefined) continue;
    const off = net.metadata.arm === 'sensor-address' ? ids : gone;
    net.pins = net.pins.filter(pin => !off.includes(pin.instanceId));
  }
  const stale = new Set(changed.flatMap(item => pinsWithRole(draft, item, ['i2c-address', 'logic-out'])).map(pinKey));
  if (draft.unusedPins) draft.unusedPins = draft.unusedPins.filter(pin => !stale.has(pinKey(pin)));
  pruneWiring(draft);
}

/** Tag a component or a plan node with a role, or clear it. A role is one part's: any other that had it loses it. A component that alone
 * stands for a plan node is tagged on the node, so a different library part chosen for the node keeps the role. A wrist control reads the
 * parts with the two sensor roles, so it follows them: one sensor given the other's role swaps with it, and a sensor role left with no
 * placed part takes the control away. The wires planned for sensor roles that move come off with them. */
export function setWiringRole(assembly: AssemblyDocument, target: RoleTarget, role: WiringRole | null): AssemblyDocument {
  const control = assembly.wristControl;
  let next = tagRole(assembly, target, role);
  const holders = (of: AssemblyDocument) => SENSOR_ROLES.map(item => roleHolder(of, item));
  if (control) {
    const { handSensorId, forearmSensorId } = control;
    const [hand, forearm] = holders(next);
    if (hand === forearmSensorId && !forearm) next = tagRole(next, { instanceId: handSensorId }, 'forearm-sensor');
    else if (forearm === handSensorId && !hand) next = tagRole(next, { instanceId: forearmSensorId }, 'hand-sensor');
  }
  const before = holders(assembly), after = holders(next);
  if (before.every((id, at) => id === after[at])) return next;
  return editDocument(next, draft => {
    dropSensorWiring(draft, before, after);
    if (!control) return;
    const [hand, forearm] = after;
    if (hand && forearm && hand !== forearm) draft.wristControl = { ...control, handSensorId: hand, forearmSensorId: forearm };
    else delete draft.wristControl;
  });
}

const BY_CATEGORY: Partial<Record<LibraryItem['category'], WiringRole[]>> = {
  controller: ['controller'], driver: ['yaw-driver', 'elbow-driver'], supply: ['supply'], converter: ['converter'], fuse: ['fuse'],
  estop: ['stop'], relay: ['relay'], 'limit-switch': ['yaw-end-stop', 'elbow-end-stop'], sensor: ['hand-sensor', 'forearm-sensor'],
};

/** The roles a library part is made for, to list first. A suggestion only: any part may be given any role. */
export function rolesFitting(item: LibraryItem | undefined, ports: readonly Port[]): WiringRole[] {
  if (!item) return [];
  if (item.category !== 'motor') return BY_CATEGORY[item.category] ?? [];
  const pins = ports.flatMap(port => Object.values(pinRolesOf(port)));
  if (pins.includes('phase-a-plus')) return ['yaw-motor', 'elbow-motor'];
  return pins.includes('signal') ? ['servo'] : [];
}
