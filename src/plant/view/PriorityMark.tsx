/* An alarm priority's mark outside the floor map: its number in its shape, as the map draws it on a station. */
import type { Alarm } from '../sim';
import { PRIORITY_LOOK, priorityPath } from './look';

export function PriorityMark({ priority }: { priority: Alarm['priority'] }) {
  const look = PRIORITY_LOOK[priority];
  return <svg viewBox="0 0 22 22" width={18} height={18} className={`plant-priority-mark priority-${priority}`} aria-hidden="true">
    <path d={priorityPath(look.shape, 11, 12, 7.5)} />
    <text x={11} y={16} textAnchor="middle">{look.number}</text>
  </svg>;
}
