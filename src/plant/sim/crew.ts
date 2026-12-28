/* The simulated crew: everyone the person at the screen is not. It takes each pending step that no role at the
 * screen may take, after the time a person would need for it, through the same checked actions a person uses, so
 * the crew can be refused too. Who goes: the person a step names, else the first allowed role's people, those who
 * look after the station's area first. */
import { act, jobOf, pendingSteps, personOf, stepKey, waitsForPerson, type PendingStep } from './actions';
import { schedule, stationDef } from './engine';
import type { PersonDef } from './model';
import type { SimEvent, Simulation } from './state';

function chooseCrew(sim: Simulation, step: PendingStep): PersonDef | undefined {
  if (step.person) return personOf(sim, step.person);
  const area = stationDef(sim, step.target.station).area;
  const candidates = sim.def.people.filter(person => step.roles.includes(person.role) && sim.simulated.has(person.role));
  const rank = (person: PersonDef): number =>
    step.roles.indexOf(person.role) * 2 + (person.areas?.length && !person.areas.includes(area) ? 1 : 0);
  return [...candidates].sort((a, b) => rank(a) - rank(b))[0];
}

const freeTechnician = (sim: Simulation): PersonDef | undefined =>
  sim.def.people.find(person => person.role === 'maintenance' && !jobOf(sim, person.id));

/** Schedules each step the crew should take and has not planned yet. */
export function planCrew(sim: Simulation): void {
  // Steps planned for the same moment are taken in this order, so a breakdown and work a reading's alarm level calls
  // for get the free technician before work that can wait.
  const canWait = (step: PendingStep): number => {
    const order = step.action === 'dispatch' ? sim.workOrders.find(candidate => candidate.id === step.target.workOrder) : undefined;
    return order && order.kind !== 'corrective' && order.kind !== 'jam' && !order.urgent ? 1 : 0;
  };
  for (const step of [...pendingSteps(sim)].sort((a, b) => canWait(a) - canWait(b))) {
    if (waitsForPerson(sim, step)) continue;
    const key = stepKey(step);
    if (sim.planned.has(key)) continue;
    const person = chooseCrew(sim, step);
    if (!person) continue;
    let technician: string | undefined;
    if (step.action === 'dispatch') {
      technician = person.role === 'maintenance' ? person.id : freeTechnician(sim)?.id;
      if (!technician) continue;
    }
    sim.planned.add(key);
    schedule(sim, {
      at: sim.now + step.after, kind: 'crew', station: step.target.station,
      crew: { key, person: person.id, action: step.action, station: step.target.station, alarm: step.target.alarm, workOrder: step.target.workOrder, technician },
    });
  }
}

export function performCrew(sim: Simulation, event: SimEvent): void {
  const step = event.crew!;
  sim.planned.delete(step.key);
  // The crew takes a step only while planCrew would still offer it. Since it was planned, someone may have taken it
  // (trying it again would only log a refusal for work that is done), or the person at the screen may have switched to
  // a role that may take it, which leaves it to them. This is checked when the step comes due rather than at the
  // switch, because a step blocked at the switch may be offered again before it comes due, and is then the person's.
  const offered = pendingSteps(sim).find(pending => stepKey(pending) === step.key);
  if (!offered || waitsForPerson(sim, offered)) return;
  let technician = step.technician;
  // The technician chosen when the step was planned may have taken another job since: send whoever is free now, and
  // when nobody is, leave the step to be planned again.
  if (step.action === 'dispatch' && technician && jobOf(sim, technician)) {
    technician = freeTechnician(sim)?.id;
    if (!technician) return;
  }
  act(sim, step.person, step.action, { station: step.station, alarm: step.alarm, workOrder: step.workOrder, technician });
}
