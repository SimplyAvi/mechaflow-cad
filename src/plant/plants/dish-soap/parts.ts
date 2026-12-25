/* Small builders the dish soap plant's areas share. */
import type { EquipmentDef, EquipmentKind, StationDef } from '../../sim';
import { estimate } from './sources';

/** A machine inside a station. Its failure modes are listed on its data sheet (sheets/); none is given to the
 * engine, so no machine of this plant fails in a run. */
export const part = (id: string, name: string, kind: EquipmentKind, does: string, spec?: Array<[string, string]>): EquipmentDef =>
  ({ id, name, kind, does, ...(spec ? { spec } : {}), failureModes: [] });

/** What a station's drives draw while it works: the ratings on its data sheet added up, taken as drawn in full. */
export const drives = (kW: number, of: string): NonNullable<StationDef['power']> =>
  ({ kW, basis: estimate(`Estimate: ${of}, from the data sheet's drive ratings, taken as drawn in full whenever the station works.`) });

/** What a tank of this many cubic metres holds, in kilograms, at this many kilograms a litre. */
export const m3 = (cubicMetres: number, density: number): number => Math.round(cubicMetres * 1000 * density);
