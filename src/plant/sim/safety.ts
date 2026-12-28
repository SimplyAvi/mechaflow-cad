/* Safety: emergency stops that stop a whole zone and need a person to reset and then restart it, protective equipment
 * a person puts on before work at a hazardous station, permits before confined-space and hot work, a supervisor's
 * bypass of an interlock that ends by itself, readings that alarm and trip a station at a high-high level, and a
 * spill that someone in protective equipment cleans from its bund. The actions (actions.ts) call these. */
import { amountIn, clearAlarm, freeze, halted, inSentence, level, log, planOf, raiseAlarm, schedule, stationDef, takeFromBuffer } from './engine';
import type { HazardDef, Permit, PermitDef, ReadingDef } from './assurance';
import type { PersonDef, RoleId } from './model';
import type { Simulation, StationRun, WorkOrder } from './state';

type Outcome = { ok: true; text: string } | { ok: false; reason: string };
const no = (reason: string): Outcome => ({ ok: false, reason });
const name = (sim: Simulation, station: string): string => stationDef(sim, station).name;

// ---- emergency stops ----

/** The stations that stop together with this one: its emergency stop zone, or itself. */
export function zoneOf(sim: Simulation, station: string): { id: string; name: string; stations: string[] } {
  const zone = sim.def.assurance?.estops?.find(candidate => candidate.stations.includes(station));
  return zone ?? { id: station, name: name(sim, station), stations: [station] };
}

export function emergencyStop(sim: Simulation, person: PersonDef, station: string): Outcome {
  const zone = zoneOf(sim, station);
  if (sim.safety.pressed[zone.id]) return no(`the emergency stop of ${zone.name} is pressed already.`);
  sim.safety.pressed[zone.id] = { by: person.id, at: sim.now };
  for (const id of zone.stations) {
    const run = sim.stations[id];
    run.estop = zone.id;
    run.safetyLatched = true;
    freeze(sim, run);
  }
  raiseAlarm(sim, {
    station, priority: 'critical', kind: 'safety', text: `Emergency stop pressed at ${name(sim, station)}: ${zone.name} stopped.`,
    next: 'Make the area safe, then reset the stop at the button and restart. Nothing starts by itself.',
  });
  return { ok: true, text: `pressed the emergency stop at ${name(sim, station)}; ${zone.name} stopped (${zone.stations.length} ${zone.stations.length === 1 ? 'station' : 'stations'}).` };
}

/** Resetting a zone's stop lets each of its stations wait for a restart; nothing runs yet. */
export function resetZone(sim: Simulation, run: StationRun): number {
  const members = sim.def.stations.filter(item => sim.stations[item.id].estop === run.estop && sim.stations[item.id].safetyLatched && !sim.stations[item.id].guardOpen);
  for (const member of members) {
    sim.stations[member.id].safetyLatched = false;
    sim.stations[member.id].needsRestart = true;
  }
  if (run.estop) delete sim.safety.pressed[run.estop];
  return members.length;
}

/** The other stations of a zone that wait for a restart after the same stop. */
export const zoneWaiting = (sim: Simulation, run: StationRun): StationRun[] =>
  run.estop ? Object.values(sim.stations).filter(other => other !== run && other.estop === run.estop && other.needsRestart) : [];

// ---- protective equipment ----

export const hazardsOf = (sim: Simulation, station: string): HazardDef[] => stationDef(sim, station).hazards ?? [];

export const kitFor = (sim: Simulation, station: string): string[] => [...new Set(hazardsOf(sim, station).flatMap(hazard => hazard.ppe))];

/** Words for a list: a, b and c. */
const list = (items: string[]): string => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}` : items[0] ?? '');

export function wearPpe(sim: Simulation, person: PersonDef, station: string): Outcome {
  const kit = kitFor(sim, station);
  if (!kit.length) return no(`${name(sim, station)} has no hazard that asks for protective equipment.`);
  if (sim.safety.ppe[person.id] === station) return no('you are wearing it already.');
  sim.safety.ppe[person.id] = station;
  return { ok: true, text: `put on ${list(kit)} for ${name(sim, station)}.` };
}

/** Work that needs protective equipment on: a person who is not at the screen is simulated, and dresses as the rule asks. */
const NEEDS_PPE: ReadonlySet<string> = new Set(['lock', 'find-cause', 'repair', 'clear-jam', 'clean-spill', 'sample']);

export function ppeRefusal(sim: Simulation, person: PersonDef, action: string, station: string): string | null {
  if (!NEEDS_PPE.has(action)) return null;
  const kit = kitFor(sim, station);
  if (!kit.length || sim.safety.ppe[person.id] === station) return null;
  if (sim.simulated.has(person.role)) {
    sim.safety.ppe[person.id] = station;
    log(sim, { kind: 'action', station, person: person.id, text: `${person.name} put on ${list(kit)} for ${name(sim, station)}.` });
    return null;
  }
  const hazard = hazardsOf(sim, station)[0];
  return `put on protective equipment first: ${list(kit)}, for ${inSentence(hazard.name)}.`;
}

// ---- permits ----

export const permitDefFor = (sim: Simulation, station: string, equipment: string): PermitDef | undefined =>
  sim.def.assurance?.permits?.find(permit => permit.covers.some(cover => cover.station === station && (!cover.equipment || cover.equipment === equipment)));

const live = (sim: Simulation, permit: Permit): boolean => permit.issuedBy !== null && permit.closedAt === null && (permit.expiresAt ?? Infinity) > sim.now;

/** The permit that covers a repair now, issued and not closed or run out. */
export const permitFor = (sim: Simulation, order: WorkOrder): Permit | undefined =>
  sim.safety.permits.find(permit => permit.workOrder === order.id && live(sim, permit));

/** A permit asked for and not yet signed, or signed and still in force, for this repair. One that has run out no longer
 * counts: the work needs a new one. */
export const openPermit = (sim: Simulation, order: WorkOrder): Permit | undefined =>
  sim.safety.permits.find(permit => permit.workOrder === order.id && permit.closedAt === null && permit.def !== 'interlock-bypass' && (permit.expiresAt ?? Infinity) > sim.now);

export function requestPermit(sim: Simulation, person: PersonDef, order: WorkOrder | undefined): Outcome {
  if (!order) return no('there is no repair to ask a permit for.');
  const def = permitDefFor(sim, order.station, order.equipment);
  if (!def) return no(`work at ${name(sim, order.station)} needs no permit.`);
  if (openPermit(sim, order)) return no(`a permit for ${order.id} is open already.`);
  const permit: Permit = {
    id: `P-${String(sim.safety.permits.length + 1).padStart(3, '0')}`, def: def.id, station: order.station, equipment: order.equipment,
    requestedBy: person.id, workOrder: order.id, issuedBy: null, at: sim.now, expiresAt: null, closedAt: null,
  };
  sim.safety.permits.push(permit);
  return { ok: true, text: `asked for a ${def.name.toLowerCase()} permit (${permit.id}) for ${order.id} at ${name(sim, order.station)}.` };
}

export function issuePermit(sim: Simulation, person: PersonDef, permitId: string | undefined): Outcome {
  const permit = sim.safety.permits.find(candidate => candidate.id === permitId);
  if (!permit || permit.closedAt !== null) return no('that permit is not open.');
  if (permit.issuedBy) return no(`${permit.id} is signed already.`);
  if (permit.requestedBy === person.id) return no('a permit is signed by someone other than the person who asked for it.');
  if (permit.def === 'interlock-bypass') {
    const run = sim.stations[permit.station];
    if (run.bypass) return no(`the interlocks of ${name(sim, permit.station)} are bypassed already.`);
    permit.issuedBy = person.id;
    permit.expiresAt = sim.now + permit.minutes! * 60;
    run.bypass = { by: person.id, until: permit.expiresAt, permit: permit.id };
    schedule(sim, { at: permit.expiresAt, kind: 'bypass-end', station: permit.station });
    raiseAlarm(sim, {
      station: permit.station, priority: 'medium', kind: 'safety', text: `The interlocks of ${name(sim, permit.station)} are bypassed (${permit.id}): ${permit.reason}`,
      next: 'Close the permit as soon as the work is done; the bypass ends by itself after its time.',
    });
    return { ok: true, text: `approved a bypass of the interlocks at ${name(sim, permit.station)} for ${permit.minutes} minutes (${permit.id}): ${permit.reason}` };
  }
  const def = sim.def.assurance!.permits!.find(candidate => candidate.id === permit.def)!;
  permit.issuedBy = person.id;
  permit.expiresAt = sim.now + def.minutes * 60;
  return { ok: true, text: `signed ${permit.id}, the ${def.name.toLowerCase()} permit for ${name(sim, permit.station)}, for ${def.minutes} minutes after checking: ${list(def.checks)}.` };
}

const BEFORE_REPAIR_ENDS = ['requested', 'assigned', 'on-site', 'locked-out', 'zero-energy', 'diagnosed', 'in-repair'];

export function closePermit(sim: Simulation, person: PersonDef, permitId: string | undefined): Outcome {
  const permit = sim.safety.permits.find(candidate => candidate.id === permitId);
  if (!permit || permit.closedAt !== null) return no('that permit is not open.');
  const order = sim.workOrders.find(candidate => candidate.id === permit.workOrder);
  if (order && permit.issuedBy && BEFORE_REPAIR_ENDS.includes(order.state)) return no(`${order.id} is not finished: close ${permit.id} once the work is done and everyone is out.`);
  if (permit.def === 'interlock-bypass') {
    if (permit.issuedBy) bypassEnd(sim, permit.station);
    else permit.closedAt = sim.now;
    return { ok: true, text: `closed ${permit.id}: the interlocks of ${name(sim, permit.station)} work again.` };
  }
  permit.closedAt = sim.now;
  return { ok: true, text: `closed ${permit.id}: the work is done and everyone is out.` };
}

// ---- interlock bypass ----

/** Asks for a bypass of a cell's interlocks; it starts when a supervisor signs the permit and ends when the permit is closed or its time is up. */
export function bypassInterlock(sim: Simulation, person: PersonDef, station: string, reason: string | undefined, minutes: number | undefined): Outcome {
  const longest = sim.def.assurance?.bypassMinutes ?? 30;
  if (sim.stations[station].bypass || sim.safety.permits.some(permit => permit.def === 'interlock-bypass' && permit.station === station && permit.closedAt === null)) {
    return no(`a bypass of the interlocks of ${name(sim, station)} is asked for or running already.`);
  }
  if (!reason?.trim()) return no('say why: a bypass is signed with its reason.');
  if (!minutes || minutes <= 0) return no('say for how long: a bypass ends by itself.');
  if (minutes > longest) return no(`a bypass lasts ${longest} minutes at most.`);
  const permit: Permit = {
    id: `P-${String(sim.safety.permits.length + 1).padStart(3, '0')}`, def: 'interlock-bypass', station, requestedBy: person.id, issuedBy: null,
    at: sim.now, expiresAt: null, closedAt: null, reason: reason.trim(), minutes,
  };
  sim.safety.permits.push(permit);
  return { ok: true, text: `asked a shift supervisor for a bypass of the interlocks at ${name(sim, station)} for ${minutes} minutes (${permit.id}): ${reason.trim()}` };
}

export function bypassEnd(sim: Simulation, station: string): void {
  const run = sim.stations[station];
  if (!run.bypass) return;
  const permit = sim.safety.permits.find(candidate => candidate.id === run.bypass!.permit);
  if (permit) permit.closedAt = sim.now;
  run.bypass = null;
  for (const alarm of sim.alarms.filter(candidate => candidate.station === station && candidate.active && candidate.kind === 'safety' && candidate.text.startsWith(`The interlocks of ${name(sim, station)} are bypassed`))) clearAlarm(sim, alarm);
  log(sim, { kind: 'action', station, text: `The bypass at ${name(sim, station)} ended.` });
  if (run.guardOpen && !run.safetyLatched) {
    run.safetyLatched = true;
    freeze(sim, run);
    raiseAlarm(sim, { station, priority: 'high', kind: 'safety', text: `The bypass ended with the guard open at ${name(sim, station)}: its machines stopped.`, next: 'Close the guard, reset at the cell, then restart.' });
  }
}

// ---- readings and trips ----

export const READING_SECONDS = 60;
const COOLING_K_PER_MINUTE = 1;

const brim = (sim: Simulation, reading: ReadingDef): number => {
  if (reading.of.kind !== 'level') return 1;
  const buffer = sim.def.buffers.find(candidate => candidate.id === (reading.of as { buffer: string }).buffer)!;
  return buffer.capacity / reading.of.workingShare;
};

export const readingKey = (station: string, reading: string): string => `${station}/${reading}`;

/** What a reading reads now: its last value, or where it starts. */
export function readingNow(sim: Simulation, station: string, reading: ReadingDef): number {
  const stored = sim.safety.readings[readingKey(station, reading.id)];
  if (stored !== undefined) return stored;
  return reading.of.kind === 'level' ? 100 * level(sim, reading.of.buffer) / brim(sim, reading) : reading.of.startC;
}

export function scheduleReadings(sim: Simulation): void {
  if (sim.def.stations.some(station => station.readings?.length)) schedule(sim, { at: sim.now + READING_SECONDS, kind: 'readings' });
}

/** Reads every station's readings once a minute, warns at the high level and trips the station at the high-high one. */
export function readingsEvent(sim: Simulation): void {
  scheduleReadings(sim);
  for (const def of sim.def.stations) {
    const run = sim.stations[def.id];
    for (const reading of def.readings ?? []) {
      const id = readingKey(def.id, reading.id);
      const upset = sim.safety.upsets[id];
      let value = readingNow(sim, def.id, reading);
      if (reading.of.kind === 'level') {
        const excess = upset ? upset.perMinute * (sim.now - upset.since) / 60 : 0;
        value = 100 * level(sim, reading.of.buffer) / brim(sim, reading) + excess;
      } else {
        const step = run.step === null ? null : planOf(def)?.[run.step];
        const running = run.status === 'working' && step?.phase.id === reading.of.phase;
        if (running) {
          const cooled = !sim.stations[reading.of.coolWith].fault && !halted(sim.stations[reading.of.coolWith]);
          value += reading.of.riseC * (cooled ? reading.of.cooledShare : 1) * READING_SECONDS / step!.phase.seconds + (upset ? upset.perMinute : 0);
        } else {
          value = Math.max(reading.of.startC, value - COOLING_K_PER_MINUTE);
        }
      }
      sim.safety.readings[id] = value;
      const alarming = sim.alarms.find(alarm => alarm.station === def.id && alarm.kind === 'warning' && alarm.active && alarm.text.startsWith(reading.name));
      if (value >= reading.highHigh && !run.tripped) {
        trip(sim, def.id, reading, value);
      } else if (value >= reading.high && value < reading.highHigh && !alarming) {
        raiseAlarm(sim, {
          station: def.id, priority: 'high', kind: 'warning', text: `${reading.name} is high: ${value.toFixed(1)} ${reading.unit} (high ${reading.high}, trip at ${reading.highHigh}).`,
          next: 'Find why it is rising and bring it down before it trips the station.',
        });
      } else if (value < reading.high && alarming) {
        clearAlarm(sim, alarming);
      }
    }
  }
}

function trip(sim: Simulation, station: string, reading: ReadingDef, value: number): void {
  const run = sim.stations[station];
  run.tripped = reading.id;
  run.tripApproved = false;
  run.needsRestart = true;
  freeze(sim, run);
  delete sim.safety.upsets[readingKey(station, reading.id)];
  sim.safety.trips += 1;
  raiseAlarm(sim, {
    station, priority: 'critical', kind: 'trip', text: `${reading.name} reached its high-high limit (${value.toFixed(1)} ${reading.unit}, trip at ${reading.highHigh}): ${name(sim, station)} tripped.`,
    next: 'Find the cause. The station restarts only when the reading is back under its high level.',
  });
}

/** The role whose approval a tripped station still waits for, or null. */
export function tripApproval(sim: Simulation, station: string): RoleId | null {
  const run = sim.stations[station];
  const reading = stationDef(sim, station).readings?.find(candidate => candidate.id === run.tripped);
  return reading?.approvedBy && !run.tripApproved ? reading.approvedBy : null;
}

/** Why a station that tripped may not restart yet, or null. */
export function tripRefusal(sim: Simulation, station: string): string | null {
  const run = sim.stations[station];
  const reading = stationDef(sim, station).readings?.find(candidate => candidate.id === run.tripped);
  if (!reading) return null;
  const value = readingNow(sim, station, reading);
  return value >= reading.high ? `${reading.name} is still ${value.toFixed(1)} ${reading.unit}, above its high level of ${reading.high}: wait for it to come down.` : null;
}

export function startUpset(sim: Simulation, person: PersonDef, station: string, readingId: string): Outcome {
  const reading = stationDef(sim, station).readings?.find(candidate => candidate.id === readingId);
  if (!reading?.upset) return no('that reading has no drill.');
  const id = readingKey(station, reading.id);
  if (sim.safety.upsets[id]) return no('that drill is under way.');
  sim.safety.upsets[id] = { since: sim.now, perMinute: reading.upset.perMinute };
  return { ok: true, text: `started a drill: ${inSentence(reading.upset.name)} at ${name(sim, station)}.` };
}

// ---- spills ----

export function startSpill(sim: Simulation, person: PersonDef, tank: string): Outcome {
  const def = sim.def.assurance?.spills?.find(candidate => candidate.tank === tank);
  if (!def) return no('that tank has no bund to spill into.');
  if (sim.safety.spills.some(spill => spill.tank === tank && spill.cleanedAt === null)) return no('a spill from that tank is waiting to be cleaned up.');
  const taken = takeFromBuffer(sim, tank, def.quantity);
  const quantity = taken.reduce((sum, unit) => sum + unit.quantity, 0);
  sim.buffers[def.bund].units.push(...taken);
  const hazard = hazardsOf(sim, def.station).find(candidate => candidate.id === def.hazard)!;
  sim.safety.spills.push({ id: `SP-${String(sim.safety.spills.length + 1).padStart(2, '0')}`, station: def.station, tank, bund: def.bund, sendTo: def.sendTo, at: sim.now, quantity, cleanedAt: null });
  raiseAlarm(sim, {
    station: def.station, priority: 'high', kind: 'safety', text: `Spill at ${name(sim, def.station)}: ${amountIn(sim, tank, Math.round(quantity))} of ${inSentence(hazard.name)} in the bund.`,
    next: `Wear ${list(hazard.ppe)}. ${hazard.response}`,
  });
  return { ok: true, text: `started a drill: ${amountIn(sim, tank, Math.round(quantity))} of ${inSentence(hazard.name)} spilled into the bund at ${name(sim, def.station)}.` };
}

export function cleanSpill(sim: Simulation, person: PersonDef, station: string): Outcome {
  const spill = sim.safety.spills.find(candidate => candidate.station === station && candidate.cleanedAt === null);
  if (!spill) return no('there is no spill here.');
  const units = sim.buffers[spill.bund].units.splice(0);
  sim.buffers[spill.sendTo].units.push(...units);
  spill.cleanedAt = sim.now;
  for (const alarm of sim.alarms.filter(candidate => candidate.station === station && candidate.kind === 'safety' && candidate.active && candidate.text.startsWith('Spill'))) clearAlarm(sim, alarm);
  return { ok: true, text: `cleaned up ${spill.id}: ${amountIn(sim, spill.tank, Math.round(spill.quantity))} pumped from the bund to ${sim.def.buffers.find(item => item.id === spill.sendTo)!.name}.` };
}
