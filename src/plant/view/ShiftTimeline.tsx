/* The shift timeline under each level of the plant screen (timeline.ts): a lane per shop, then repairs and alarms for
 * the roles that see them, against the shift's hours with a line at now. Picking a stop or an alarm picks its station,
 * as a click on the map does; picking a work order opens it at the repair level. */
import type { CSSProperties } from 'react';
import type { RoleId, Simulation, WorkOrder } from '../sim';
import { STATUS_LOOK } from './look';
import { PriorityMark } from './PriorityMark';
import type { Lane } from './relay';
import { timelineOf } from './timeline';
import { clockAt } from './words';

/** Marks that would overlap go to rows of their own, the earliest free row first; items come in order of start. */
function rowsOf<T>(items: readonly T[], from: (item: T) => number, to: (item: T) => number): number[] {
  const ends: number[] = [];
  return items.map(item => {
    const free = ends.findIndex(end => end <= from(item));
    const row = free < 0 ? ends.length : free;
    ends[row] = to(item);
    return row;
  });
}

/** An alarm's mark is drawn about this many seconds wide on a track the width of a wide window, so alarms closer than
 * this take rows of their own. */
const ALARM_WIDTH = 600;

interface Look { look: string; words: string }

const LEADER: Look = { look: 'is-leader', words: "A team leader's or supervisor's step" };
/** How a work order's parts look, by the lane of who took the step each part leads up to; the key lists those drawn. */
const LANE_LOOK: Readonly<Record<Lane, Look>> = {
  plant: { look: 'is-plant', words: 'The station' },
  operator: { look: 'is-operator', words: "An operator's step" },
  'team-leader': LEADER,
  supervisor: LEADER,
  maintenance: { look: 'is-maintenance', words: "A technician's step" },
  quality: { look: 'is-quality', words: "A quality inspector's step" },
  engineer: { look: 'is-engineer', words: "The plant engineer's step" },
  admin: { look: 'is-admin', words: "The administrator's step" },
};
/** The step under way is drawn one way whoever's it is, since nobody has taken it yet. */
const UNDER_WAY: Look = { look: 'is-current', words: 'The step under way' };

export function ShiftTimeline({ sim, role, selected, onStation, onOrder }: {
  sim: Simulation;
  role: RoleId;
  selected: string | null;
  onStation: (station: string) => void;
  onOrder: (order: WorkOrder) => void;
}) {
  const line = timelineOf(sim, role);
  const x = (at: number) => `${(Math.min(at, line.shift) / line.shift) * 100}%`;
  const place = (from: number, to: number | null, row = 0): CSSProperties =>
    ({ left: x(from), width: x((to ?? line.now) - from), '--plant-row': row } as CSSProperties);
  const lane = (rows: number[]): CSSProperties => ({ '--plant-rows': Math.max(1, ...rows.map(row => row + 1)) } as CSSProperties);

  const repairs = line.repairs ?? [];
  const repairRows = rowsOf(repairs, repair => repair.from, repair => repair.to ?? line.now);
  const alarms = line.alarms ?? [];
  const alarmRows = rowsOf(alarms, alarm => alarm.at, alarm => alarm.at + ALARM_WIDTH);
  const order = (id: string) => sim.workOrders.find(item => item.id === id)!;
  const drawn = repairs.flatMap(repair => repair.parts);
  const key = [...new Set([
    ...drawn.filter(part => !part.current).map(part => LANE_LOOK[part.lane]),
    ...drawn.filter(part => part.current).map(() => UNDER_WAY),
  ])];

  return <section className="plant-timeline" aria-label="Shift timeline">
    <div className="plant-timeline-head">
      <h2>Shift timeline <span className="plant-muted">a lane per shop: a box for each stop, coloured as on the map, and
        a dashed outline while the whole shop waited on its neighbours. The blue line is now, {clockAt(sim)}; pick a mark to
        look at it.</span></h2>
    </div>
    <div className="plant-timeline-body" style={{ '--plant-now': x(line.now), '--plant-hours': line.hours.length - 1 } as CSSProperties}>
      {line.shops.map(shop => {
        const rows = rowsOf(shop.stops, stop => stop.from, stop => stop.to ?? line.now);
        return <div key={shop.area} className="plant-timeline-lane" role="group" aria-label={shop.name}>
          <span className="plant-timeline-name">{shop.name}</span>
          <ul className="plant-timeline-track" style={lane(rows)}>
            {shop.waits.map(wait => <li key={wait.from} className="plant-timeline-wait" style={place(wait.from, wait.to)} title={wait.words}>
              <span className="plant-visually-hidden">{wait.words}</span>
            </li>)}
            {shop.stops.map((stop, index) => <li key={`${stop.station}-${stop.from}`} className="plant-timeline-mark" style={place(stop.from, stop.to, rows[index])}>
              <button type="button" aria-label={stop.words} title={stop.words} onClick={() => onStation(stop.station)}
                className={`plant-timeline-stop tone-${STATUS_LOOK[stop.statuses[0]].tone}${stop.station === selected ? ' is-selected' : ''}`} />
            </li>)}
          </ul>
        </div>;
      })}
      {line.repairs && <div className="plant-timeline-lane is-repairs" role="group" aria-label="Repairs">
        <span className="plant-timeline-name">Repairs</span>
        <ul className="plant-timeline-track" style={lane(repairRows)}>
          {repairs.map((repair, index) => {
            const length = Math.max(1, (repair.to ?? line.now) - repair.from);
            return <li key={repair.order} className="plant-timeline-mark" style={place(repair.from, repair.to, repairRows[index])}>
              <button type="button" className={`plant-timeline-repair${repair.station === selected ? ' is-selected' : ''}`} aria-label={repair.words}
                title={repair.words} onClick={() => onOrder(order(repair.order))}>
                {repair.parts.map(part => <span key={part.from} className={part.current ? UNDER_WAY.look : LANE_LOOK[part.lane].look}
                  style={{ left: `${((part.from - repair.from) / length) * 100}%`, width: `${((part.to - part.from) / length) * 100}%` }} />)}
              </button>
            </li>;
          })}
        </ul>
      </div>}
      {line.alarms && <div className="plant-timeline-lane is-alarms" role="group" aria-label="Alarms">
        <span className="plant-timeline-name">Alarms</span>
        <ul className="plant-timeline-track" style={lane(alarmRows)}>
          {alarms.map((alarm, index) => <li key={alarm.alarm} className="plant-timeline-point" style={{ left: x(alarm.at), '--plant-row': alarmRows[index] } as CSSProperties}>
            <button type="button" aria-label={alarm.words} title={alarm.words} onClick={() => onStation(alarm.station)}
              className={alarm.station === selected ? 'is-selected' : undefined}><PriorityMark priority={alarm.priority} /></button>
          </li>)}
        </ul>
      </div>}
      <div className="plant-timeline-axis" aria-hidden="true">
        <span className="plant-timeline-name" />
        <ol>{line.hours.map(hour => <li key={hour} style={{ left: x(hour) }}>{clockAt(sim, hour)}</li>)}</ol>
      </div>
    </div>
    {key.length > 0 && <ul className="plant-timeline-key" aria-label="Repair steps">
      {key.map(item => <li key={item.look}><span className={item.look} aria-hidden="true" />{item.words}</li>)}
    </ul>}
  </section>;
}
