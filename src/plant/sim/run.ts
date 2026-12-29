/* Moving a plant through time, and acting on it, with the crew planned after every change: what a screen, a test or
 * a film calls. */
import { act, type Outcome, type Target } from './actions';
import { planCrew, performCrew } from './crew';
import { processEvent, refreshAll } from './engine';
import type { RoleId, Seconds } from './model';
import type { ActionId } from './roles';
import type { Simulation } from './state';

/** Runs the events due by this time, in order, those they schedule by then included, refreshing the stations and
 * planning the crew after each. */
function eventsUntil(sim: Simulation, until: Seconds): void {
  while (sim.queue.length && sim.queue[0].at <= until) {
    const event = sim.queue.shift()!;
    sim.now = event.at;
    if (event.kind === 'crew') performCrew(sim, event);
    else processEvent(sim, event);
    refreshAll(sim);
    planCrew(sim);
  }
}

/** Runs every event up to this time, in order, and leaves the clock there. */
export function advance(sim: Simulation, until: Seconds): void {
  planCrew(sim);
  eventsUntil(sim, until);
  sim.now = Math.max(sim.now, until);
  refreshAll(sim);
}

/** How a run ended: the condition held, the clock reached the limit without it, or the run paused before either. */
export type RunEnd = 'held' | 'limit' | 'paused';

/** Runs moment by moment, each moment's events together, until the condition holds or the clock passes the limit.
 * After each moment but the first it asks `goOn`, and pauses when that says no. Called again on a simulation nothing
 * changed in between, it goes on from there, so a run taken in parts ends at the same moment, in the same state, as one
 * taken in one go.
 * A moment runs through eventsUntil, not advance: when the clock stops at a moment's last event, advance's planning
 * before the events and refresh after them only repeat the ones that event already had, which change nothing and, once
 * per moment, cost about 60 percent more time over a long run. */
export function runPart(sim: Simulation, holds: (sim: Simulation) => boolean, limit: Seconds, goOn: () => boolean = () => true): RunEnd {
  planCrew(sim);
  for (let moments = 0; !holds(sim); moments += 1) {
    const next = sim.queue[0];
    if (!next || next.at > limit) {
      advance(sim, limit);
      return holds(sim) ? 'held' : 'limit';
    }
    if (moments > 0 && !goOn()) return 'paused';
    eventsUntil(sim, next.at);
    sim.now = Math.max(sim.now, next.at);
  }
  return 'held';
}

/** Runs moment by moment until the condition holds or the clock passes the limit; says whether it held. */
export function runUntil(sim: Simulation, holds: (sim: Simulation) => boolean, limit: Seconds): boolean {
  return runPart(sim, holds, limit) === 'held';
}

/** A person's action, after which the crew plans what follows from it. */
export function perform(sim: Simulation, person: string, action: ActionId, target: Target): Outcome {
  const outcome = act(sim, person, action, target);
  planCrew(sim);
  return outcome;
}

/** Changes which roles the simulation plays: crew steps planned for a role a person now plays are dropped, and the
 * crew plans the steps of the roles it took on. Other planned steps stay queued; one the person's new role may take is
 * left to them if it comes due while they play that role (performCrew). So on a switch back before it comes due, the
 * crew takes a planned step as planned only if it was planned for someone whose role the person did not take, and
 * otherwise plans it again. */
export function setSimulated(sim: Simulation, roles: Iterable<RoleId>): void {
  sim.simulated = new Set(roles);
  const roleOf = (person: string) => sim.def.people.find(candidate => candidate.id === person)?.role;
  sim.queue = sim.queue.filter(event => event.kind !== 'crew' || sim.simulated.has(roleOf(event.crew!.person)!));
  sim.planned = new Set(sim.queue.flatMap(event => (event.kind === 'crew' ? [event.crew!.key] : [])));
  planCrew(sim);
}
