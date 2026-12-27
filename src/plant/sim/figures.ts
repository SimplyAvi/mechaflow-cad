/* The figures a plant is run by, worked out from the simulation's own clock and counts, never estimated:
 * OEE = availability x performance x quality = units right the first time x ideal cycle / elapsed time.
 * Availability is the share of time the line was not down: down is while some station is stopped (DOWN in state.ts)
 * and no station at the end of the line is working, without tracing which stop holds the end up. Performance is how
 * close to its ideal cycle the line made units the rest of the time, and passes 100% only while stock built up before
 * the shift lets it outrun its slowest station. Quality is the share of finished units made right the first time, with
 * no defect and no rework. The plan, takt, is a separate figure: target.
 * A shop's availability follows the line's rule on its own stations and exits. A shop gets no performance, quality or
 * count against plan: its exits make different parts at different rates, so no one count of a shop is set by takt. */
import { badPieces, stationDef } from './engine';
import type { Seconds } from './model';
import { DOWN, STOPPED, type Simulation, type StationStatus } from './state';
import { bookCause, type DowntimeCause } from './upkeep';

export interface ShopFigures {
  area: string;
  name: string;
  availability: number;
  downSeconds: Seconds;
  /** Its stations stopped now, and those waiting on their neighbours. */
  stopped: number;
  waiting: number;
}

export interface Downtime {
  station: string;
  name: string;
  status: StationStatus;
  seconds: Seconds;
}

export interface PlantFigures {
  elapsed: Seconds;
  /** Units the plan asked for by now: elapsed time over takt. */
  target: number;
  finished: number;
  good: number;
  /** Finished units that left with a defect no inspection caught. */
  escaped: number;
  /** Finished units that never needed rework. */
  firstPass: number;
  /** For a plant that sells pieces packed, such as bottles on a pallet: the pieces in the finished units, and those
   * of them right first time. Zero for a plant whose finished unit is what it sells. */
  pieces: number;
  firstPassPieces: number;
  availability: number;
  performance: number;
  quality: number;
  oee: number;
  perHour: number;
  targetPerHour: number;
  downSeconds: Seconds;
  /** Down time by station and cause, longest first. */
  downtime: Downtime[];
  /** Mean minutes from a failure to its station running again, over closed repairs; work that was planned or done
   * on a warning is no repair. */
  meanRepairMinutes: number | null;
  repairs: number;
  openAlarms: number;
  openWorkOrders: number;
}

/** Seconds a station has spent in each status, counting the one it is in now. */
export function timeIn(sim: Simulation, station: string): Record<StationStatus, Seconds> {
  const run = sim.stations[station];
  return { ...run.time, [run.status]: run.time[run.status] + (sim.now - run.since) };
}

export function plantFigures(sim: Simulation): PlantFigures {
  const elapsed = sim.now;
  const takt = sim.def.taktSeconds;
  const finished = sim.finished.length;
  const good = sim.finished.filter(item => item.good).length;
  const downSeconds = sim.lineDown.seconds + (sim.lineDown.since === null ? 0 : elapsed - sim.lineDown.since);
  const running = elapsed - downSeconds;
  const availability = elapsed > 0 ? running / elapsed : 1;
  const performance = running > 0 ? (finished * sim.def.idealCycleSeconds) / running : 0;
  const firstPass = sim.finished.filter(item => item.good && item.unit.reworked === 0).length;
  // A plant that sells pieces packed counts its quality in pieces: one faulty bottle spoils one bottle, not its pallet.
  const pieces = sim.def.product.piece ? sim.finished.reduce((sum, item) => sum + (item.unit.pieces ?? 0), 0) : 0;
  const firstPassPieces = pieces - sim.finished.reduce((sum, item) => sum + badPieces(item.unit), 0);
  const quality = pieces > 0 ? firstPassPieces / pieces : finished > 0 ? firstPass / finished : 0;
  const downtime: Downtime[] = [];
  for (const def of sim.def.stations) {
    const time = timeIn(sim, def.id);
    for (const status of STOPPED) {
      if (time[status] > 0 && DOWN.has(status)) downtime.push({ station: def.id, name: def.name, status, seconds: time[status] });
    }
  }
  downtime.sort((a, b) => b.seconds - a.seconds);
  const closed = sim.workOrders.filter(order => order.closedAt !== null && order.kind !== 'predictive' && order.kind !== 'planned' && order.stoppedAt !== null);
  return {
    elapsed,
    target: Math.floor(elapsed / takt),
    finished,
    good,
    escaped: finished - good,
    firstPass,
    pieces,
    firstPassPieces: pieces > 0 ? firstPassPieces : 0,
    availability,
    performance,
    quality,
    oee: availability * performance * quality,
    perHour: elapsed > 0 ? (finished * 3600) / elapsed : 0,
    targetPerHour: 3600 / takt,
    downSeconds,
    downtime,
    meanRepairMinutes: closed.length ? closed.reduce((sum, order) => sum + (order.closedAt! - order.stoppedAt!), 0) / closed.length / 60 : null,
    repairs: closed.length,
    openAlarms: sim.alarms.filter(alarm => alarm.active || !alarm.acknowledged).length,
    openWorkOrders: sim.workOrders.filter(order => order.state !== 'closed').length,
  };
}

/** Each shop's availability so far and how many of its stations are stopped or waiting now, in the plant's order. */
export function shopFigures(sim: Simulation): ShopFigures[] {
  return sim.def.areas.map(area => {
    const tally = sim.areaDown[area.id];
    const downSeconds = tally.seconds + (tally.since === null ? 0 : sim.now - tally.since);
    const runs = sim.def.stations.filter(station => station.area === area.id).map(station => sim.stations[station.id]);
    return {
      area: area.id,
      name: area.name,
      availability: sim.now > 0 ? (sim.now - downSeconds) / sim.now : 1,
      downSeconds,
      stopped: runs.filter(run => DOWN.has(run.status)).length,
      waiting: runs.filter(run => run.status === 'starved' || run.status === 'blocked').length,
    };
  });
}

export interface StationFigures {
  status: StationStatus;
  made: number;
  madeBad: number;
  rejected: number;
  reworked: number;
  /** Share of the shift it was not stopped for a reason of its own. */
  availability: number;
  /** Share of the shift it was waiting on its neighbours. */
  starved: number;
  blocked: number;
  cycleSeconds: Seconds;
}

export function stationFigures(sim: Simulation, station: string): StationFigures {
  const run = sim.stations[station];
  const time = timeIn(sim, station);
  const elapsed = sim.now || 1;
  const down = [...DOWN].reduce((sum, status) => sum + time[status], 0);
  return {
    status: run.status,
    made: run.made,
    madeBad: run.madeBad,
    rejected: run.rejected,
    reworked: run.reworked,
    availability: 1 - down / elapsed,
    starved: time.starved / elapsed,
    blocked: time.blocked / elapsed,
    cycleSeconds: stationDef(sim, station).cycleSeconds,
  };
}

export interface CauseTime {
  cause: DowntimeCause;
  seconds: Seconds;
  /** The stations it cost time at, the longest first. */
  stations: Array<{ station: string; name: string; seconds: Seconds }>;
}

/** Seconds each station has not worked, by the reason, counting the reason it has now. */
export function causeTime(sim: Simulation, station: string): Partial<Record<DowntimeCause, Seconds>> {
  const run = sim.stations[station];
  const time = { ...run.causeTime };
  if (run.cause) bookCause(time, run.cause, sim.now - run.causeSince);
  return time;
}

/** Where the plant's time went, by cause, the largest first: every station's seconds of not working added up under
 * the reason it had. Stations stop at the same time, so the causes add up to station-time, not to the shift. */
export function downtimeByCause(sim: Simulation): CauseTime[] {
  const causes = new Map<DowntimeCause, CauseTime>();
  for (const def of sim.def.stations) {
    for (const [cause, seconds] of Object.entries(causeTime(sim, def.id)) as Array<[DowntimeCause, Seconds]>) {
      if (!(seconds > 0)) continue;
      const entry = causes.get(cause) ?? { cause, seconds: 0, stations: [] };
      entry.seconds += seconds;
      entry.stations.push({ station: def.id, name: def.name, seconds });
      causes.set(cause, entry);
    }
  }
  for (const entry of causes.values()) entry.stations.sort((a, b) => b.seconds - a.seconds);
  return [...causes.values()].sort((a, b) => b.seconds - a.seconds);
}
