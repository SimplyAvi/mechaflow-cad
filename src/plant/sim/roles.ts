/* Who in a plant may do what, and see what. The split follows how plants divide the work: operators run and stop
 * the stations and clear jams, technicians lock out and repair, quality releases held work, a team leader or
 * supervisor decides when a repaired machine runs again, engineers set up drills, and an administrator manages
 * people and settings but runs no machine. A lock is a person's own: only the person who put it on may take it off
 * (OSHA 29 CFR 1910.147). See docs/plant-simulation.md#roles. */
import type { RoleId } from './model';

export type ActionId =
  | 'acknowledge'
  | 'shelve'
  | 'unshelve'
  | 'call-maintenance'
  | 'hold-work'
  | 'dispatch'
  | 'lock'
  | 'try-start'
  | 'find-cause'
  | 'unlock'
  | 'repair'
  | 'clear-jam'
  | 'verify'
  | 'sign-off'
  | 'approve-restart'
  | 'open-guard'
  | 'close-guard'
  | 'reset'
  | 'restart'
  | 'pause'
  | 'resume'
  | 'release-hold'
  | 'sample'
  | 'enter-results'
  | 'rework-batch'
  | 'reject-batch'
  | 'adjust-process'
  | 'emergency-stop'
  | 'wear-ppe'
  | 'clean-spill'
  | 'request-permit'
  | 'issue-permit'
  | 'close-permit'
  | 'bypass-interlock'
  | 'hand-over'
  | 'inject-fault';

export type PanelId = 'floor' | 'alarms' | 'signals' | 'work-orders' | 'maintenance' | 'quality' | 'safety' | 'figures' | 'overview' | 'people' | 'drills' | 'log';

/** Every role, in the order a plant's people are listed: from the floor up, the administrator last. */
export const ROLES: readonly RoleId[] = ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer', 'admin'];

export const roleNames: Readonly<Record<RoleId, string>> = {
  operator: 'Operator',
  'team-leader': 'Team leader',
  maintenance: 'Maintenance technician',
  quality: 'Quality inspector',
  supervisor: 'Shift supervisor',
  engineer: 'Plant engineer',
  admin: 'Administrator',
};

export const roleDuties: Readonly<Record<RoleId, string>> = {
  operator: 'Runs the stations: answers alarms and, where the plant allows, shelves them, clears jams, calls maintenance, holds work, and resets and restarts after a guard opens; where the plant asks, adjusts the process, signs a repaired machine back and cleans up a spill.',
  'team-leader': 'Leads a team on the line: does what an operator does, sends a technician, and approves a restart after a repair.',
  maintenance: 'Keeps machines running: takes work orders, locks a machine out, repairs it, tests it and takes their lock off; where the plant asks, proves it dead, finds the cause and asks for a permit.',
  quality: 'Owns the checks: reads what inspections find, holds work and releases work held for a test; where the plant tests its batches, samples a batch, enters its results and reworks or rejects it.',
  supervisor: 'Runs the shift: sees every figure, sends technicians, approves restarts and hands the shift over; where the plant has permits, issues them and signs a bypass.',
  engineer: 'Improves the plant: reads every signal and failure, and sets up drills that make a machine fail on purpose.',
  admin: 'Manages people and settings. Runs no machine, so a mistake in an account cannot start one.',
};

const allowed: Readonly<Record<ActionId, readonly RoleId[]>> = {
  acknowledge: ['operator', 'team-leader', 'supervisor'],
  // Shelving hides an alarm from the people who answer it, so only they may shelve it or bring it back.
  shelve: ['operator', 'team-leader', 'supervisor'],
  unshelve: ['operator', 'team-leader', 'supervisor'],
  'call-maintenance': ['operator', 'team-leader'],
  'hold-work': ['operator', 'team-leader', 'quality'],
  dispatch: ['team-leader', 'supervisor', 'maintenance'],
  lock: ['maintenance'],
  'try-start': ['maintenance'],
  'find-cause': ['maintenance'],
  unlock: ['maintenance'],
  repair: ['maintenance'],
  'clear-jam': ['operator', 'team-leader'],
  verify: ['maintenance'],
  // The person who runs the machine takes it back; the technician who repaired it does not sign for their own work.
  'sign-off': ['operator', 'team-leader'],
  'approve-restart': ['team-leader', 'supervisor'],
  // Opening a door is something anyone on the floor can do, so the simulation lets them, and the guard stops the cell.
  'open-guard': ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer'],
  'close-guard': ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer'],
  reset: ['operator', 'team-leader', 'maintenance'],
  restart: ['operator', 'team-leader', 'supervisor'],
  pause: ['operator', 'team-leader', 'supervisor'],
  resume: ['operator', 'team-leader', 'supervisor'],
  'release-hold': ['quality'],
  // Only quality draws samples and decides on a batch: an operator may hold it, never wave it through.
  sample: ['quality'],
  'enter-results': ['quality'],
  'rework-batch': ['quality'],
  'reject-batch': ['quality'],
  'adjust-process': ['operator', 'team-leader'],
  // A button within reach of anyone on the floor.
  'emergency-stop': ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer'],
  'wear-ppe': ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer'],
  'clean-spill': ['operator', 'team-leader'],
  'request-permit': ['maintenance'],
  // A permit is signed by someone who is not doing the work; a bypass of an interlock only by the shift supervisor.
  'issue-permit': ['supervisor'],
  'close-permit': ['maintenance', 'supervisor'],
  'bypass-interlock': ['operator', 'team-leader', 'maintenance'],
  // The supervisor keeps the shift log for the handover, so the handover is theirs to write.
  'hand-over': ['supervisor'],
  'inject-fault': ['engineer'],
};

// The overview joins the store, the work orders and the shift log to the figures, so it goes to the two roles that
// already see each of them.
const visible: Readonly<Record<RoleId, readonly PanelId[]>> = {
  operator: ['floor', 'alarms', 'quality', 'safety', 'figures'],
  'team-leader': ['floor', 'alarms', 'work-orders', 'quality', 'safety', 'figures'],
  maintenance: ['floor', 'alarms', 'signals', 'work-orders', 'maintenance', 'safety'],
  quality: ['floor', 'alarms', 'quality', 'safety', 'figures'],
  supervisor: ['floor', 'alarms', 'signals', 'work-orders', 'maintenance', 'quality', 'safety', 'figures', 'overview', 'people', 'log'],
  engineer: ['floor', 'alarms', 'signals', 'work-orders', 'maintenance', 'quality', 'safety', 'figures', 'overview', 'drills', 'log'],
  admin: ['floor', 'people'],
};

export const can = (role: RoleId, action: ActionId): boolean => allowed[action].includes(role);
export const sees = (role: RoleId, panel: PanelId): boolean => visible[role].includes(panel);
/** The roles that may take an action, for a refusal that says who to ask. */
export const rolesFor = (action: ActionId): readonly RoleId[] => allowed[action];

/** Any one of these roles, as a sentence names them: an operator; a team leader, shift supervisor or maintenance technician. */
export function anyOf(roles: readonly RoleId[]): string {
  const names = roles.map(role => roleNames[role].toLowerCase());
  const words = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1]}` : names[0];
  return `${/^[aeiou]/.test(words) ? 'an' : 'a'} ${words}`;
}
