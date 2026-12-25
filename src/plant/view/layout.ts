/* Where each station sits on the floor map, worked out from the plant's own flow so any plant draws without a layout
 * of its own. Each area is a block of its stations: a station's column is one past the furthest station of its area
 * that feeds it, a station that only feeds another sits just before it, stations in a column are ordered by where
 * their feeders sit to keep lines from crossing, and a rework station sits under the station that rejects to it,
 * since its work goes back there. The blocks follow one another from left to right in bands of at most six columns,
 * so a big plant stays as readable as a small one at the width of a screen: a block that does not fit starts a new
 * band, a line longer than a band runs on in the next one, and an area whose stations do not feed one another is set
 * out in rows. */
import type { AreaDef, PlantDefinition, StationDef } from '../sim';

/** Columns across the map. */
export const BAND_COLUMNS = 6;
/** Stations across an area whose stations do not feed one another. */
const APART_COLUMNS = 4;

export interface Placed { station: StationDef; band: number; column: number; row: number }

/** An area's stations in one band. A line longer than a band has a block in each band it runs through. */
export interface Block {
  area: AreaDef;
  band: number;
  column: number;
  columns: number;
  /** A later part of a line that began in the band above. */
  continued: boolean;
  /** Its stations do not feed one another, so no flow runs through it from left to right. */
  apart: boolean;
}

export interface FloorLayout {
  placed: Placed[];
  blocks: Block[];
  /** How many rows each band has. */
  bands: number[];
  columns: number;
}

export function layoutFloor(def: PlantDefinition): FloorLayout {
  const feedersOf = (station: StationDef): StationDef[] => def.stations.filter(candidate =>
    station.inputs.some(input => candidate.output.buffer === input.buffer));
  const rejectorOf = (station: StationDef): StationDef | undefined => def.stations.find(candidate =>
    candidate.area === station.area && candidate.reject !== undefined && station.inputs.every(input => input.buffer === candidate.reject));

  // Columns within each area, from its own flow.
  const local = new Map<string, number>();
  const visiting = new Set<string>();
  const columnOf = (station: StationDef): number => {
    const known = local.get(station.id);
    if (known !== undefined) return known;
    visiting.add(station.id);
    const feeders = feedersOf(station).filter(feeder => feeder.area === station.area && !visiting.has(feeder.id) && rejectorOf(feeder) === undefined);
    const value = feeders.length ? Math.max(...feeders.map(columnOf)) + 1 : 0;
    visiting.delete(station.id);
    local.set(station.id, value);
    return value;
  };
  const main = def.stations.filter(station => rejectorOf(station) === undefined);
  for (const station of main) columnOf(station);
  for (const station of main) {
    if (local.get(station.id) !== 0) continue;
    const takers = main.filter(candidate => candidate !== station && candidate.area === station.area && feedersOf(candidate).includes(station));
    if (takers.length) local.set(station.id, Math.max(0, Math.min(...takers.map(taker => local.get(taker.id)!)) - 1));
  }
  for (const station of def.stations) {
    const rejector = rejectorOf(station);
    if (rejector) local.set(station.id, local.get(rejector.id)!);
  }

  // Blocks into bands.
  const cell = new Map<string, { band: number; column: number; row?: number }>();
  const blocks: Block[] = [];
  let band = 0;
  let used = 0;
  for (const area of def.areas) {
    const mine = def.stations.filter(station => station.area === area.id);
    if (!mine.length) continue;
    const flow = Math.max(...mine.map(station => local.get(station.id)!)) + 1;
    const apart = flow === 1 && mine.length > 2;
    const width = apart ? Math.min(APART_COLUMNS, mine.length) : flow;
    if (width > BAND_COLUMNS) {
      if (used > 0) band += 1;
      const lines = Math.ceil(width / BAND_COLUMNS);
      for (let line = 0; line < lines; line += 1) {
        blocks.push({ area, band: band + line, column: 0, columns: Math.min(BAND_COLUMNS, width - line * BAND_COLUMNS), continued: line > 0, apart });
      }
      for (const station of mine) {
        const column = local.get(station.id)!;
        cell.set(station.id, { band: band + Math.floor(column / BAND_COLUMNS), column: column % BAND_COLUMNS });
      }
      band += lines - 1;
      used = width - (lines - 1) * BAND_COLUMNS;
      continue;
    }
    if (used + width > BAND_COLUMNS) {
      band += 1;
      used = 0;
    }
    blocks.push({ area, band, column: used, columns: width, continued: false, apart });
    mine.forEach((station, index) => cell.set(station.id, apart
      ? { band, column: used + index % APART_COLUMNS, row: Math.floor(index / APART_COLUMNS) }
      : { band, column: used + local.get(station.id)! }));
    used += width;
  }

  // Rows, band by band and column by column, so a station's feeders to its left have theirs.
  const bands: number[] = [];
  for (let index = 0; index <= band; index += 1) {
    for (let column = 0; column < BAND_COLUMNS; column += 1) {
      const here = def.stations.filter(station => cell.get(station.id)?.band === index && cell.get(station.id)!.column === column && cell.get(station.id)!.row === undefined);
      const flowing = here.filter(station => !rejectorOf(station));
      const centre = (station: StationDef): number => {
        const rows = feedersOf(station).map(feeder => cell.get(feeder.id)).filter(at => at?.band === index && at.row !== undefined).map(at => at!.row!);
        return rows.length ? rows.reduce((sum, value) => sum + value, 0) / rows.length : def.stations.indexOf(station);
      };
      const order = flowing.map(station => ({ station, centre: centre(station) })).sort((a, b) => a.centre - b.centre);
      order.forEach(({ station }, place) => { cell.get(station.id)!.row = place; });
      here.filter(station => rejectorOf(station)).forEach((station, place) => { cell.get(station.id)!.row = flowing.length + place; });
    }
    bands.push(Math.max(1, ...[...cell.values()].filter(at => at.band === index).map(at => at.row! + 1)));
  }

  const placed = def.stations.filter(station => cell.has(station.id)).map(station => {
    const at = cell.get(station.id)!;
    return { station, band: at.band, column: at.column, row: at.row! };
  });
  return { placed, blocks, bands, columns: Math.max(1, ...placed.map(item => item.column + 1)) };
}
