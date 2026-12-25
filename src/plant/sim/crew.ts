/* The simulated crew: everyone the person at the screen is not. It takes each pending step that no role at the
 * screen may take, after the time a person would need for it, through the same checked actions a person uses, so
 * the crew can be refused too. Who goes: the person a step names, else the first allowed role's people, those who
 * look after the station's area first. */
import { act, pendingSteps, personOf, waitsForPerson, type PendingStep } from './actions';
import { schedule, stationDef } from './engine';
import type { PersonDef } from './model';
import type { SimEvent, Simulation } from './state';

const OPEN_STATES = new Set(['assigned', 'on-site', 'locked-out', 'in-repair', 'repaired', 'verified']);

function chooseCrew(sim: Simulation, step: PendingStep): PersonDef | undefined {
  if (step.person) return personOf(sim, step.person);
  const area = stationDef(sim, step.target.station).area;
  const candidates = sim.def.people.filter(person => step.roles.includes(person.role) && sim.simulated.has(person.role));
  const rank = (person: PersonDef): number =>
    step.roles.indexOf(person.role) * 2 + (person.areas?.length && !person.areas.includes(area) ? 1 : 0);
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}

const freeTechnician = (sim: Simulation): PersonDef | undefined =>
  sim.def.people.find(person => person.role === 'maintenance'
    && !sim.workOrders.some(order => order.assignee === person.id && OPEN_STATES.has(order.state)));

/** Schedules each step the crew should take and has not planned yet. */
export function planCrew(sim: Simulation): void {
  for (const step of pendingSteps(sim)) {
    if (waitsForPerson(sim, step)) continue;
    const stepKey = `${step.action}:${step.target.workOrder ?? step.target.alarm ?? step.target.station}`;
    if (sim.planned.has(stepKey)) continue;
    const person = chooseCrew(sim, step);
    if (!person) continue;
    let technician: string | undefined;
    if (step.action === 'dispatch') {
      technician = person.role === 'maintenance' ? person.id : freeTechnician(sim)?.id;
      if (!technician) continue;
    }
    sim.planned.add(stepKey);
    schedule(sim, {
      at: sim.now + step.after, kind: 'crew', station: step.target.station,
      crew: { key: stepKey, person: person.id, action: step.action, station: step.target.station, alarm: step.target.alarm, workOrder: step.target.workOrder, technician },
    });
  }
}

export function performCrew(sim: Simulation, event: SimEvent): void {
  const step = event.crew!;
  sim.planned.delete(step.key);
  act(sim, step.person, step.action, { station: step.station, alarm: step.alarm, workOrder: step.workOrder, technician: step.technician });
}
