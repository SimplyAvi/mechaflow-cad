/* What is wrong with a plant's quality and safety data: every station, buffer, signal, phase, hazard and correction
 * it names has to exist, or a screen would show a blank and a run would stop on a missing record. */
import type { PlantDefinition } from './model';

export function checkAssurance(def: PlantDefinition): string[] {
  const a = def.assurance;
  if (!a) return [];
  const problems: string[] = [];
  const buffers = new Set(def.buffers.map(buffer => buffer.id));
  const stations = new Map(def.stations.map(station => [station.id, station]));
  const buffer = (id: string, what: string): void => { if (!buffers.has(id)) problems.push(`${what} names buffer "${id}", which the plant does not have.`); };
  const station = (id: string, what: string) => {
    const found = stations.get(id);
    if (!found) problems.push(`${what} names station "${id}", which the plant does not have.`);
    return found;
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.startDate)) problems.push(`The shift's start date "${a.startDate}" is not a date written year-month-day.`);
  if (a.batch) {
    const quality = a.batch;
    station(quality.station, 'Batch quality');
    buffer(quality.reject, 'Batch quality\'s reject');
    const trims = new Set(quality.trims.map(trim => trim.id));
    for (const trim of quality.trims) buffer(trim.buffer, `Correction ${trim.id}`);
    for (const check of quality.checks) {
      if (check.low === undefined && check.high === undefined) problems.push(`Test ${check.id} has no limit to pass or fail against.`);
      if (check.fix === 'reject') continue;
      for (const id of [check.fix.below, check.fix.above]) if (id !== undefined && !trims.has(id)) problems.push(`Test ${check.id} is mended by correction "${id}", which the batch does not list.`);
    }
  }
  if (a.chart) {
    const chart = a.chart;
    // A chart's spread signal may be missing from a machine that does not wear: the chart then keeps its own spread.
    station(chart.station, `Chart ${chart.id}`);
  }
  for (const zone of a.estops ?? []) for (const id of zone.stations) station(id, `Emergency stop ${zone.id}`);
  for (const spill of a.spills ?? []) {
    const found = station(spill.station, `The spill from ${spill.tank}`);
    buffer(spill.tank, 'A spill\'s tank');
    buffer(spill.bund, 'A spill\'s bund');
    buffer(spill.sendTo, 'A spill\'s clean-up');
    if (found && !found.hazards?.some(hazard => hazard.id === spill.hazard)) problems.push(`The spill from ${spill.tank} names hazard "${spill.hazard}", which ${spill.station} does not have.`);
  }
  for (const permit of a.permits ?? []) for (const cover of permit.covers) {
    const found = station(cover.station, `Permit ${permit.id}`);
    if (found && cover.equipment && !found.equipment.some(item => item.id === cover.equipment)) problems.push(`Permit ${permit.id} covers equipment "${cover.equipment}", which ${cover.station} does not have.`);
  }
  for (const item of def.stations) for (const reading of item.readings ?? []) {
    if (reading.of.kind === 'level') buffer(reading.of.buffer, `Reading ${reading.id}`);
    else {
      const { phase, coolWith } = reading.of;
      if (!item.phases?.some(candidate => candidate.id === phase)) problems.push(`Reading ${reading.id} follows phase "${phase}", which ${item.id} does not have.`);
      station(coolWith, `Reading ${reading.id}`);
    }
    if (!(reading.high < reading.highHigh)) problems.push(`Reading ${reading.id} must alarm below the level it trips at.`);
  }
  return problems;
}
