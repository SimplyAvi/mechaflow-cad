/* The key to the floor map: how each station state looks, and, for a role that sees alarms, each alarm priority's
 * number and shape. */
import { sees, type RoleId, type StationStatus } from '../sim';
import { PRIORITIES, PRIORITY_LOOK, STATUS_LOOK } from './look';
import { PriorityMark } from './PriorityMark';

/** Every state a station shows, in the order a person meets them: normal, waiting, then each kind of stop. */
const SHOWN: readonly StationStatus[] = [
  'working', 'starved', 'blocked', 'faulted', 'tripped', 'safety-stop', 'locked-out', 'in-repair', 'awaiting-restart', 'held', 'routine', 'paused', 'planned-stop',
];

export function Legend({ role }: { role: RoleId }) {
  return <div className="plant-key">
    <ul aria-label="Station states">{SHOWN.map(status => {
      const look = STATUS_LOOK[status];
      const Icon = look.icon;
      return <li key={status} className={`tone-${look.tone}`}>
        <svg viewBox="0 0 22 14" width={22} height={14} className={`plant-key-swatch tone-${look.tone}`} aria-hidden="true"><rect x={1} y={1} width={20} height={12} rx={3} /></svg>
        <Icon size={14} className="plant-station-icon" aria-hidden="true" />
        <span>{look.label}</span>
      </li>;
    })}</ul>
    {sees(role, 'alarms') && <ul aria-label="Alarm priorities">{PRIORITIES.map(priority => <li key={priority}>
      <PriorityMark priority={priority} />
      <span>{PRIORITY_LOOK[priority].label}</span>
    </li>)}</ul>}
  </div>;
}
