/* Small builders the dish soap plant's areas share. */
import type { EquipmentDef, EquipmentKind, StationDef } from '../../sim';
import { estimate } from './sources';

/** A machine inside a station. Its failure modes are on its data sheet (sheets/) and are not simulated yet: the
 * plant's failures are a step of their own, which turns those rows into the layer's failure modes. */
export const part = (id: string, name: string, kind: EquipmentKind, does: string, spec?: Array<[string, string]>): EquipmentDef =>
  ({ id, name, kind, does, ...(spec ? { spec } : {}), failureModes: [] });

/** What a station's drives draw while it works: the ratings on its data sheet added up, taken as drawn in full. */
export const drives = (kW: number, of: string): NonNullable<StationDef['power']> =>
  ({ kW, basis: estimate(`Estimate: ${of}, from the data sheet's drive ratings, taken as drawn in full whenever the station works.`) });

/** What a tank of this many cubic metres holds, in kilograms, at this many kilograms a litre. */
export const m3 = (cubicMetres: number, density: number): number => Math.round(cubicMetres * 1000 * density);
