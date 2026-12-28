import type { Maintenance, ServiceAction, ServiceItem, ServiceTask } from './design';

/* When the maintenance schedule calls the car in, by the distance it has covered. Each task also falls due after its
 * months, whichever comes first. At the 15,000 km a year the schedule pairs with 12 months the two agree for all but
 * the coolant's first change, so the Service step draws the schedule by distance, gives the months in words and names
 * where they come first. */

/** The distances, in km, at which a task falls due, up to `untilKm`. */
export function dueKm(task: ServiceTask, untilKm: number): number[] {
  const dues: number[] = [];
  for (let km = task.firstKm ?? task.everyKm; km <= untilKm; km += task.everyKm) dues.push(km);
  return dues;
}

/** The first distance from `fromKm` on, that one included, at which a task falls due. */
export function nextDueKm(task: ServiceTask, fromKm: number): number {
  const first = task.firstKm ?? task.everyKm;
  return fromKm <= first ? first : first + Math.ceil((fromKm - first) / task.everyKm) * task.everyKm;
}

/** What one item has done at a visit. Replacing a part covers inspecting it, so a visit at which both fall due replaces. */
export interface VisitLine { item: ServiceItem; action: ServiceAction }
export interface Visit { km: number; lines: VisitLine[] }

/** The service visits from this odometer reading on, a visit at the reading itself first: each distance at which
 * something falls due, with what does, in the schedule's order. */
export function visitsFrom(maintenance: Maintenance, odometerKm: number, count: number): Visit[] {
  const visits: Visit[] = [];
  let from = odometerKm;
  for (let made = 0; made < count; made++) {
    const dues = maintenance.items.flatMap(item => item.tasks.map(task => ({ item, task, km: nextDueKm(task, from) })));
    if (!dues.length) break;
    const km = Math.min(...dues.map(due => due.km));
    const lines: VisitLine[] = [];
    for (const { item, task } of dues.filter(due => due.km === km)) {
      const line = lines.find(entry => entry.item === item);
      if (!line) lines.push({ item, action: task.action });
      else if (task.action === 'replace') line.action = 'replace';
    }
    visits.push({ km, lines });
    from = km + 1;
  }
  return visits;
}
