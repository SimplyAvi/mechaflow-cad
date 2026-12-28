/* A plant as a process flow drawing: where the plant puts each machine and the lines between them, and what is wrong
 * with such a drawing. The drawing is the plant's own data, so it can name a station, a tank or a data sheet the plant
 * does not have, leave a machine out, or run a line between two machines for a movement neither of them makes; the
 * definition check refuses it then. Where the plant sets a symbol and how it bends a line is not checked. */
import type { DataSheet, PlantDefinition, StationDef } from './model';

/** How a machine is drawn on a process flow drawing. The layer names shapes, never machines: a plant picks the shape
 * each of its machines takes. */
export type FlowShape =
  | 'tank' | 'vessel' | 'column' | 'pump' | 'filter' | 'skid' | 'bay' | 'machine' | 'rotary' | 'conveyor' | 'robot' | 'bench' | 'cabinet' | 'utility'
  | 'hopper' | 'jets' | 'reel' | 'printer' | 'scale' | 'camera' | 'case-open' | 'case-packed' | 'case-sealed' | 'turntable';

/** One machine on a process flow drawing. It opens its data sheet, shows the state of the stations that run it as a
 * stack light, and shows the level of the buffer it is when it is a tank. */
export interface FlowSymbol {
  id: string;
  /** The tag of the data sheet it opens. */
  sheet: string;
  /** The tag written under it, where one data sheet covers several machines; the sheet's tag when not given. */
  tag?: string;
  /** A word or two under the tag while nothing is abnormal: what a tank holds, what a machine does. */
  note?: string;
  shape: FlowShape;
  /** Its top left corner and its size, in the drawing's units. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The stations that run it. Each must be a place its data sheet names. */
  stations?: string[];
  /** The buffer whose level it shows. It must be a place its data sheet names. */
  buffer?: string;
  /** Where its tag is written: below it when not given, and `none` for one of several symbols that share a tag. */
  label?: 'below' | 'above' | 'left' | 'right' | 'none';
}

/** One movement of material a pipe carries: a station taking from a buffer or sending into one. */
export interface FlowLink {
  station: string;
  buffer: string;
}

/** A line between two symbols. It is drawn moving while a station is at work on one of the movements it carries. */
export interface FlowPipe {
  id: string;
  from: string;
  to: string;
  carries: FlowLink[];
  /** The line from the edge of one symbol to the edge of the other, corner by corner, as x and y. */
  points: Array<[number, number]>;
}

/** Where finished units leave the drawing: the count of what a sink has taken is written there. */
export interface FlowOutlet {
  sink: string;
  x: number;
  y: number;
}

/** An area's frame on the drawing, with the area's name at its top left. */
export interface FlowSection {
  area: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A plant as a process flow drawing: every machine with a data sheet as a symbol, set out the way the material moves.
 * The plant says where each symbol stands; what a symbol shows and when a pipe moves is read from the simulation, and
 * the definition check refuses a drawing that names anything the plant does not have. */
export interface FlowsheetDef {
  width: number;
  height: number;
  sections: FlowSection[];
  symbols: FlowSymbol[];
  pipes: FlowPipe[];
  outlets?: FlowOutlet[];
  /** The stations whose batch and phase are written above the drawing, in the order the material passes them. */
  batches?: string[];
}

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

  const symbols = new Map<string, FlowSymbol>();
  for (const symbol of sheet.symbols) {
    if (symbols.has(symbol.id)) problems.push(`Two symbols on the drawing carry the id ${symbol.id}.`);
    symbols.set(symbol.id, symbol);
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
    const ends = [pipe.from, pipe.to].flatMap(end => symbols.get(end) ?? []);
    for (const link of pipe.carries) {
      const station = stations.get(link.station);
      if (!station) problems.push(`Pipe ${pipe.id} names station "${link.station}", which the plant does not have.`);
      else if (!moves(station, link.buffer)) problems.push(`Pipe ${pipe.id}: station ${link.station} neither takes from buffer "${link.buffer}" nor sends into it.`);
      // A line moves for the machines it joins: the station at work is one of them, or the tank it draws on or fills is.
      else if (ends.length === 2 && !ends.some(end => end.stations?.includes(link.station) || end.buffer === link.buffer)) {
        problems.push(`Pipe ${pipe.id} carries station ${link.station} moving buffer "${link.buffer}", and neither of its ends is that station or that buffer.`);
      }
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
