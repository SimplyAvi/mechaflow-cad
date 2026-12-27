/* The shift so far laid out against its hours, after the other design's shift swimlanes: a lane per shop marking each
 * stop of one of its stations and each time the whole shop waited on its neighbours, then, for the roles that see
 * them, a lane of work orders from report to close in the steps they took, and a lane of alarms at their times. */
import { sees, STOPPED, stationDef, statusNames, type Alarm, type RoleId, type Simulation, type StationStatus } from '../sim';
import { listWords } from './levels';
import { relayOf, type Lane } from './relay';
import { clockAt, span } from './words';

/** A shop waits only once all its stations have waited this long together, so the gap between two units on a line
 * making about one a minute is no wait. */
export const LEAST_WAIT = 120;

/** A station's stop from the status it stopped in to the one it ran again from; a routine such as tip dressing is part
 * of running, so it is no stop. `to` is null while it lasts. */
export interface StopMark {
  station: string;
  from: number;
  to: number | null;
  /** Each status the stop went through, in the order it first went into each. */
  statuses: StationStatus[];
  words: string;
}

/** A time every station of a shop was starved or blocked, with no stop of its own. */
export interface WaitMark {
  from: number;
  to: number | null;
  starved: boolean;
  blocked: boolean;
  words: string;
}

export interface ShopLane {
  area: string;
  name: string;
  stops: StopMark[];
  waits: WaitMark[];
}

/** A stretch of a work order between two of its steps, in the lane of the role that took the step that ends it. */
export interface RepairPart {
  from: number;
  to: number;
  lane: Lane;
  /** The step under way, still to be taken. */
  current: boolean;
}

export interface RepairMark {
  order: string;
  station: string;
  from: number;
  to: number | null;
  parts: RepairPart[];
  words: string;
}

export interface AlarmMark {
  alarm: string;
  station: string;
  at: number;
  priority: Alarm['priority'];
  words: string;
}

export interface Timeline {
  shift: number;
  now: number;
  /** Seconds into the shift of each whole hour, the first and the last included. */
  hours: number[];
  shops: ShopLane[];
  /** Left out for a role that does not see work orders, or alarms. */
  repairs?: RepairMark[];
  alarms?: AlarmMark[];
}

const isStop = (status: StationStatus): boolean => STOPPED.has(status) && status !== 'routine';
const isWaiting = (status: StationStatus): boolean => status === 'starved' || status === 'blocked';

function between(sim: Simulation, from: number, to: number | null): string {
  return `${clockAt(sim, from)} to ${to === null ? 'now' : clockAt(sim, to)}, ${span((to ?? sim.now) - from)}`;
}

export function stopsOf(sim: Simulation, station: string): StopMark[] {
  const name = stationDef(sim, station).name;
  const statuses = sim.stations[station].statuses;
  const stops: StopMark[] = [];
  let open: { from: number; statuses: StationStatus[] } | null = null;
  const close = (to: number | null) => {
    const [first, ...then] = open!.statuses;
    const how = then.length ? `${statusNames[first]}, then ${listWords(then.map(status => statusNames[status]))}` : statusNames[first];
    stops.push({ station, from: open!.from, to, statuses: open!.statuses, words: `${name} ${how}, ${between(sim, open!.from, to)}` });
    open = null;
  };
  statuses.forEach(({ status, at }, index) => {
    const next = statuses[index + 1];
    // Several changes in one instant leave only the last standing.
    if (next && next.at <= at) return;
    if (isStop(status)) {
      open ??= { from: at, statuses: [] };
      if (!open.statuses.includes(status)) open.statuses.push(status);
    } else if (open) close(at);
  });
  if (open) close(null);
  return stops;
}

export function waitsOf(sim: Simulation, area: string): WaitMark[] {
  const stations = sim.def.stations.filter(station => station.area === area).map(station => station.id);
  const name = sim.def.areas.find(item => item.id === area)!.name;
  const changes = stations.flatMap(station => sim.stations[station].statuses.map(change => ({ station, ...change })))
    .sort((a, b) => a.at - b.at);
  const current = new Map<string, StationStatus>();
  const waits: WaitMark[] = [];
  let open: { from: number; starved: boolean; blocked: boolean } | null = null;
  const close = (to: number | null) => {
    if ((to ?? sim.now) - open!.from >= LEAST_WAIT) {
      const { from, starved, blocked } = open!;
      const how = starved && blocked ? 'waited on its neighbours' : starved ? 'had nothing to work on' : 'had no room for its work';
      waits.push({ from, to, starved, blocked, words: `${name} ${how}, ${between(sim, from, to)}` });
    }
    open = null;
  };
  changes.forEach((change, index) => {
    current.set(change.station, change.status);
    // Every change at one instant is applied before the shop is judged.
    if (changes[index + 1]?.at === change.at) return;
    const all = [...current.values()];
    if (current.size === stations.length && all.every(isWaiting)) {
      open ??= { from: change.at, starved: false, blocked: false };
      open.starved ||= all.includes('starved');
      open.blocked ||= all.includes('blocked');
    } else if (open) close(change.at);
  });
  if (open) close(null);
  return waits;
}

export function repairsOf(sim: Simulation): RepairMark[] {
  return sim.workOrders.map(order => {
    const relay = relayOf(sim, order);
    const end = order.closedAt ?? sim.now;
    const parts: RepairPart[] = [];
    let from = order.createdAt;
    for (const step of relay.steps) {
      if (step.state === 'done' && step.at !== undefined) {
        if (step.at > from) parts.push({ from, to: step.at, lane: step.lane, current: false });
        from = Math.max(from, step.at);
      } else if (step.state === 'current') {
        if (end > from) parts.push({ from, to: end, lane: step.lane, current: true });
        break;
      }
    }
    const name = stationDef(sim, order.station).name;
    return {
      order: order.id, station: order.station, from: order.createdAt, to: order.closedAt, parts,
      words: `${order.id} at ${name}, ${between(sim, order.createdAt, order.closedAt)}: ${relay.progress}`,
    };
  });
}

const PRIORITY_WORDS: Readonly<Record<Alarm['priority'], string>> = { critical: '1, critical', high: '2, high', medium: '3, medium', low: '4, low' };

export function alarmsOf(sim: Simulation): AlarmMark[] {
  return sim.alarms.map(alarm => ({
    alarm: alarm.id, station: alarm.station, at: alarm.at, priority: alarm.priority,
    words: `${alarm.id} at ${clockAt(sim, alarm.at)}, priority ${PRIORITY_WORDS[alarm.priority]}: ${alarm.text}`,
  }));
}

export function timelineOf(sim: Simulation, role: RoleId): Timeline {
  const shift = sim.def.shiftSeconds;
  const hours = Array.from({ length: Math.floor(shift / 3600) + 1 }, (_, hour) => hour * 3600);
  const shops = sim.def.areas.map(area => ({
    area: area.id,
    name: area.name,
    stops: sim.def.stations.filter(station => station.area === area.id).flatMap(station => stopsOf(sim, station.id))
      .sort((a, b) => a.from - b.from),
    waits: waitsOf(sim, area.id),
  }));
  return {
    shift, now: sim.now, hours, shops,
    repairs: sees(role, 'work-orders') ? repairsOf(sim) : undefined,
    alarms: sees(role, 'alarms') ? alarmsOf(sim) : undefined,
  };
}
