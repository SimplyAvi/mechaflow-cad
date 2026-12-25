/* Where each station sits on the floor map, worked out from the plant's own flow so any plant draws without a layout
 * of its own: a station's column is one past the furthest station that feeds it, stations in a column are ordered
 * by where their feeders sit to keep lines from crossing, and a rework station sits under the station that rejects
 * to it, since its work goes back there. */
import type { PlantDefinition, StationDef } from '../sim';

export interface Placed { station: StationDef; column: number; row: number }
export interface FloorLayout { placed: Placed[]; columns: number; rows: number }

export function layoutFloor(def: PlantDefinition): FloorLayout {
  const feedersOf = (station: StationDef): StationDef[] => def.stations.filter(candidate =>
    station.inputs.some(input => candidate.output.buffer === input.buffer));
  const rejectorOf = (station: StationDef): StationDef | undefined => def.stations.find(candidate =>
    candidate.reject !== undefined && station.inputs.every(input => input.buffer === candidate.reject));

  const column = new Map<string, number>();
  const visiting = new Set<string>();
  const columnOf = (station: StationDef): number => {
    const known = column.get(station.id);
    if (known !== undefined) return known;
    const rejector = rejectorOf(station);
    if (rejector) {
      const placed = columnOf(rejector);
      column.set(station.id, placed);
      return placed;
    }
    visiting.add(station.id);
    const feeders = feedersOf(station).filter(feeder => !visiting.has(feeder.id) && rejectorOf(feeder) === undefined);
    const value = feeders.length ? Math.max(...feeders.map(columnOf)) + 1 : 0;
    visiting.delete(station.id);
    column.set(station.id, value);
    return value;
  };
  for (const station of def.stations) columnOf(station);

  const columns = Math.max(0, ...column.values()) + 1;
  const row = new Map<string, number>();
  for (let index = 0; index < columns; index += 1) {
    const here = def.stations.filter(station => column.get(station.id) === index);
    const main = here.filter(station => !rejectorOf(station));
    const centre = (station: StationDef): number => {
      const rows = feedersOf(station).map(feeder => row.get(feeder.id)).filter((value): value is number => value !== undefined);
      return rows.length ? rows.reduce((sum, value) => sum + value, 0) / rows.length : def.stations.indexOf(station);
    };
    [...main].sort((a, b) => centre(a) - centre(b)).forEach((station, place) => row.set(station.id, place));
    here.filter(station => rejectorOf(station)).forEach((station, place) => row.set(station.id, main.length + place));
  }
  const placed = def.stations.map(station => ({ station, column: column.get(station.id)!, row: row.get(station.id)! }));
  return { placed, columns, rows: Math.max(1, ...placed.map(item => item.row + 1)) };
}
