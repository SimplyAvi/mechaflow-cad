/* What is wrong with a plant's process flow drawing. The drawing is the plant's own data, so it can name a station, a
 * tank or a data sheet the plant does not have, or leave a machine out; the definition check refuses it then, and a
 * drawing that passes cannot disagree with the simulation it is drawn over. */
import type { DataSheet, FlowSymbol, PlantDefinition, StationDef } from './model';

const feeds = (station: StationDef, buffer: string): boolean =>
  station.output.buffer === buffer || station.reject === buffer || (station.also ?? []).some(side => side.buffer === buffer);

const takes = (station: StationDef, buffer: string): boolean => station.inputs.some(input => input.buffer === buffer);

/** Whether a station takes from a buffer or sends into it: the movements a pipe may carry. */
export const moves = (station: StationDef, buffer: string): boolean => takes(station, buffer) || feeds(station, buffer);

function checkSymbol(def: PlantDefinition, symbol: FlowSymbol, sheet: DataSheet | undefined): string[] {
  const problems: string[] = [];
  const { width, height } = def.flowsheet!;
  if (!sheet) return [`Symbol ${symbol.id} opens data sheet "${symbol.sheet}", which the plant does not have.`];
  if (!(symbol.w > 0 && symbol.h > 0) || symbol.x < 0 || symbol.y < 0 || symbol.x + symbol.w > width || symbol.y + symbol.h > height) {
    problems.push(`Symbol ${symbol.id} does not fit on the drawing.`);
  }
  for (const station of symbol.stations ?? []) {
    if (!sheet.at.some(place => 'station' in place && place.station === station)) {
      problems.push(`Symbol ${symbol.id} names station "${station}", which data sheet ${sheet.tag} does not place its machine in.`);
    }
  }
  if (symbol.buffer !== undefined && !sheet.at.some(place => 'buffer' in place && place.buffer === symbol.buffer)) {
    problems.push(`Symbol ${symbol.id} names buffer "${symbol.buffer}", which data sheet ${sheet.tag} does not place its machine in.`);
  }
  return problems;
}

/** What is wrong with the process flow drawing, in words; an empty list for a plant without one. */
export function checkFlowsheet(def: PlantDefinition): string[] {
  const sheet = def.flowsheet;
  if (!sheet) return [];
  const problems: string[] = [];
  const areas = new Set(def.areas.map(area => area.id));
  const stations = new Map(def.stations.map(station => [station.id, station]));
  const sheets = new Map((def.machines ?? []).map(machine => [machine.tag, machine]));

  for (const section of sheet.sections) {
    if (!areas.has(section.area)) problems.push(`The drawing frames area "${section.area}", which the plant does not have.`);
  }

  const symbols = new Set<string>();
  for (const symbol of sheet.symbols) {
    if (symbols.has(symbol.id)) problems.push(`Two symbols on the drawing carry the id ${symbol.id}.`);
    symbols.add(symbol.id);
    problems.push(...checkSymbol(def, symbol, sheets.get(symbol.sheet)));
  }
  // Every machine is on the drawing: each data sheet has a symbol, and so has each station that runs.
  const drawnSheets = new Set(sheet.symbols.map(symbol => symbol.sheet));
  for (const machine of def.machines ?? []) {
    if (!drawnSheets.has(machine.tag)) problems.push(`Data sheet ${machine.tag} has no symbol on the drawing.`);
  }
  const drawnStations = new Set(sheet.symbols.flatMap(symbol => symbol.stations ?? []));
  for (const station of def.stations) {
    if (!drawnStations.has(station.id)) problems.push(`Station ${station.id} has no symbol on the drawing.`);
  }

  const pipes = new Set<string>();
  for (const pipe of sheet.pipes) {
    if (pipes.has(pipe.id)) problems.push(`Two pipes on the drawing carry the id ${pipe.id}.`);
    pipes.add(pipe.id);
    for (const end of [pipe.from, pipe.to]) {
      if (!symbols.has(end)) problems.push(`Pipe ${pipe.id} ends at symbol "${end}", which the drawing does not have.`);
    }
    if (pipe.points.length < 2) problems.push(`Pipe ${pipe.id} needs a point at each end.`);
    if (!pipe.carries.length) problems.push(`Pipe ${pipe.id} carries nothing.`);
    for (const link of pipe.carries) {
      const station = stations.get(link.station);
      if (!station) problems.push(`Pipe ${pipe.id} names station "${link.station}", which the plant does not have.`);
      else if (!moves(station, link.buffer)) problems.push(`Pipe ${pipe.id}: station ${link.station} neither takes from buffer "${link.buffer}" nor sends into it.`);
    }
  }

  for (const outlet of sheet.outlets ?? []) {
    if (!def.sinks.includes(outlet.sink)) problems.push(`The drawing counts what leaves by "${outlet.sink}", which is not one of the plant's outputs.`);
  }

  for (const id of sheet.batches ?? []) {
    const station = stations.get(id);
    if (!station) problems.push(`The drawing follows the batches of station "${id}", which the plant does not have.`);
    else if (!station.phases) problems.push(`The drawing follows the batches of station ${id}, which has no phases.`);
  }
  return problems;
}
