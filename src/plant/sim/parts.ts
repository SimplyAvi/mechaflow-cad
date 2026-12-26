/* Where each part of a plant's product is made and fitted, read from its part routes (model.ts), and the checks that
 * keep a route on the plant's own flow: every step at a station that does its process and that the one before it
 * feeds, and every part reaching the station that fits it, and from there the plant's output. */
import type { PartRoute, PlantDefinition } from './model';

/** The stations each station sends its units to, through its output or reject buffer. */
function nextStations(def: PlantDefinition): Map<string, string[]> {
  const next = new Map<string, string[]>();
  for (const station of def.stations) {
    const out = [station.output.buffer, station.reject].filter((buffer): buffer is string => Boolean(buffer));
    next.set(station.id, def.stations.filter(taker => taker.inputs.some(input => out.includes(input.buffer))).map(taker => taker.id));
  }
  return next;
}

/** Whether a unit leaving one station can reach another, or is already there. */
export function reaches(def: PlantDefinition, from: string, to: string, next = nextStations(def)): boolean {
  const seen = new Set([from]);
  const queue = [from];
  while (queue.length) {
    const station = queue.shift()!;
    if (station === to) return true;
    for (const following of next.get(station) ?? []) {
      if (!seen.has(following)) {
        seen.add(following);
        queue.push(following);
      }
    }
  }
  return false;
}

/** What a station makes of the product's parts, and what it fits to it. */
export function partsAt(def: PlantDefinition, station: string): { made: PartRoute[]; fitted: PartRoute[] } {
  const routes = def.parts ?? [];
  return {
    made: routes.filter(route => route.steps.some(step => step.station === station)),
    fitted: routes.filter(route => route.fittedAt === station),
  };
}

export function checkParts(def: PlantDefinition): string[] {
  const problems: string[] = [];
  const stations = new Set(def.stations.map(station => station.id));
  const next = nextStations(def);
  const ends = def.stations.filter(station => def.sinks.includes(station.output.buffer)).map(station => station.id);
  const seen = new Set<string>();
  for (const route of def.parts ?? []) {
    const named = `Part ${route.part}`;
    if (seen.has(route.part)) problems.push(`${named} has two routes.`);
    seen.add(route.part);
    if (!(route.quantity > 0)) problems.push(`${named} needs a quantity above zero.`);
    if (!stations.has(route.fittedAt)) {
      problems.push(`${named} is fitted at station "${route.fittedAt}", which the plant does not have.`);
      continue;
    }
    if (!ends.some(end => reaches(def, route.fittedAt, end, next))) problems.push(`${named} is fitted at ${route.fittedAt}, which does not lead to the plant's output.`);
    if (route.source === 'make') {
      if (!route.steps.length) problems.push(`${named} is made in the plant but has no steps.`);
      if (route.delivery) problems.push(`${named} is made in the plant but names a delivery.`);
      const path = [...route.steps.map(step => step.station), route.fittedAt];
      for (const step of route.steps) {
        const station = def.stations.find(candidate => candidate.id === step.station);
        if (!station) problems.push(`${named} has a step at station "${step.station}", which the plant does not have.`);
        else if (!station.processes?.includes(step.process)) {
          problems.push(`${named} has its ${step.process} step at ${step.station}, which does ${station.processes?.length ? station.processes.join(', ') : 'no process it names'}.`);
        }
      }
      for (let i = 1; i < path.length; i += 1) {
        if (stations.has(path[i - 1]) && stations.has(path[i]) && !reaches(def, path[i - 1], path[i], next)) {
          problems.push(`${named} goes from ${path[i - 1]} to ${path[i]}, which the first does not lead to.`);
        }
      }
    } else {
      if (route.steps.length) problems.push(`${named} is bought but has steps in the plant.`);
      const source = def.sources.find(candidate => candidate.id === route.delivery);
      const fitter = def.stations.find(station => station.id === route.fittedAt)!;
      if (!source) problems.push(`${named} is bought but its delivery "${route.delivery ?? ''}" is not one of the plant's sources.`);
      else if (!fitter.inputs.some(input => input.buffer === source.into)) problems.push(`${named} is delivered by ${source.id}, which does not feed ${route.fittedAt}, the station that fits it.`);
    }
  }
  return problems;
}
