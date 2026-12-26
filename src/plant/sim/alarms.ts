/* An alarm's life after ISA-18.2: raised and unacknowledged, acknowledged, returned to normal, set aside on a shelf by
 * a person for a limited time with a reason, or held back because it came during a flood. A plant that gives no alarm
 * rules shelves nothing and holds nothing back. */
import { log, schedule } from './engine';
import type { AlarmPriority, AlarmRules } from './model';
import type { Alarm, SimEvent, Simulation } from './state';

/** The states of ISA-18.2's alarm state model that a plant here can reach. */
export type AlarmState = 'unacknowledged' | 'acknowledged' | 'returned' | 'shelved' | 'held-back' | 'normal';

export const alarmStateNames: Readonly<Record<AlarmState, string>> = {
  unacknowledged: 'Unacknowledged',
  acknowledged: 'Acknowledged',
  returned: 'Returned to normal, not acknowledged',
  shelved: 'Shelved',
  'held-back': 'Held back during a flood',
  normal: 'Returned to normal',
};

export function alarmState(alarm: Alarm): AlarmState {
  if (alarm.shelved) return 'shelved';
  if (alarm.heldBack) return 'held-back';
  if (alarm.active) return alarm.acknowledged ? 'acknowledged' : 'unacknowledged';
  return alarm.acknowledged ? 'normal' : 'returned';
}

/** Highest first, the order an alarm list is read in. */
export const PRIORITIES: readonly AlarmPriority[] = ['critical', 'high', 'medium', 'low'];

/** Whether an alarm asks the operator for anything now: on the list, neither shelved nor held back. */
export const annunciated = (alarm: Alarm): boolean => !alarm.shelved && !alarm.heldBack && (alarm.active || !alarm.acknowledged);

/** The alarms an operator's list shows, highest priority first, the newest first within a priority. */
export const alarmList = (sim: Simulation): Alarm[] =>
  sim.alarms.filter(annunciated).sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority) || b.at - a.at);

export const flooding = (sim: Simulation): boolean => sim.flood.since !== null;

/** Seconds between two looks at whether a flood is over. */
const FLOOD_CHECK = 60;

const prune = (sim: Simulation, rules: AlarmRules): void => {
  sim.flood.recent = sim.flood.recent.filter(at => at > sim.now - rules.floodSeconds);
};

/** Counts a new alarm toward the flood rate, starts a flood when the rate passes the plant's limit, and during one
 * holds back the alarms that can wait: low and medium priority, never one about safety. */
export function annunciate(sim: Simulation, alarm: Alarm): void {
  const rules = sim.def.alarmRules;
  if (!rules) return;
  prune(sim, rules);
  sim.flood.recent.push(sim.now);
  if (sim.flood.since === null && sim.flood.recent.length > rules.floodCount) {
    sim.flood.since = sim.now;
    sim.flood.floods += 1;
    log(sim, { kind: 'flood', text: `Alarm flood: ${sim.flood.recent.length} alarms in ${Math.round(rules.floodSeconds / 60)} minutes. Low and medium alarms are held back until it is over.` });
    schedule(sim, { at: sim.now + FLOOD_CHECK, kind: 'flood-check' });
  }
  if (sim.flood.since !== null && alarm.kind !== 'safety' && (alarm.priority === 'low' || alarm.priority === 'medium')) {
    alarm.heldBack = true;
    sim.flood.heldBack += 1;
  }
}

/** Ends a flood once the rate has fallen, and puts back on the list the held-back alarms that still stand. */
export function floodCheck(sim: Simulation): void {
  const rules = sim.def.alarmRules;
  if (!rules || sim.flood.since === null) return;
  prune(sim, rules);
  if (sim.flood.recent.length >= rules.floodEndCount) {
    schedule(sim, { at: sim.now + FLOOD_CHECK, kind: 'flood-check' });
    return;
  }
  const began = sim.flood.since;
  sim.flood.since = null;
  let back = 0;
  for (const alarm of sim.alarms) {
    // One that returned to normal while held back never asked for anything: it stays held back, in the record only.
    if (!alarm.heldBack || !alarm.active) continue;
    alarm.heldBack = false;
    back += 1;
  }
  log(sim, { kind: 'flood', text: `Alarm flood over after ${Math.round((sim.now - began) / 60)} min; ${back} held-back ${back === 1 ? 'alarm is' : 'alarms are'} back on the list.` });
}

/** A shelved alarm's time is up: it is back on the list, as it was before it was shelved. */
export function unshelve(sim: Simulation, event: SimEvent): void {
  const alarm = sim.alarms.find(candidate => candidate.id === event.alarm);
  if (!alarm?.shelved || alarm.shelved.until !== event.at) return;
  alarm.shelved = null;
  log(sim, { kind: 'alarm', station: alarm.station, text: `${alarm.id} is back from the shelf: its time is up${alarm.active ? '' : ', and it has returned to normal'}.` });
}

export interface AlarmFigures {
  /** On the list now, by priority. */
  open: Record<AlarmPriority, number>;
  unacknowledged: number;
  shelved: number;
  heldBack: number;
  flooding: boolean;
  floods: number;
  /** The most alarms raised in any one window of the flood rule so far, the figure ISA-18.2 judges a console by. */
  raised: number;
}

export function alarmFigures(sim: Simulation): AlarmFigures {
  const open: Record<AlarmPriority, number> = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const alarm of sim.alarms) if (annunciated(alarm)) open[alarm.priority] += 1;
  return {
    open,
    unacknowledged: sim.alarms.filter(alarm => annunciated(alarm) && !alarm.acknowledged).length,
    shelved: sim.alarms.filter(alarm => alarm.shelved).length,
    heldBack: sim.alarms.filter(alarm => alarm.heldBack && alarm.active).length,
    flooding: flooding(sim),
    floods: sim.flood.floods,
    raised: sim.alarms.length,
  };
}
