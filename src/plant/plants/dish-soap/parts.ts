/* Small builders the dish soap plant's areas share. */
import type { EquipmentDef, EquipmentKind, StationDef } from '../../sim';
import { estimate } from './sources';

/** A machine inside a station. Its failure modes are listed on its data sheet (sheets/) and given to the engine from
 * there (failures.ts), so the list here starts empty. */
export const part = (id: string, name: string, kind: EquipmentKind, does: string, spec?: Array<[string, string]>): EquipmentDef =>
  ({ id, name, kind, does, ...(spec ? { spec } : {}), failureModes: [] });

/** What a station's drives draw while it works: the ratings on its data sheet added up, taken as drawn in full. */
export const drives = (kW: number, of: string): NonNullable<StationDef['power']> =>
  ({ kW, basis: estimate(`Estimate: ${of}, from the data sheet's drive ratings, taken as drawn in full whenever the station works.`) });

/** The capacity of a ledger: a store for what has left the flow for good (samples, waste, the sewer, the warehouse).
 * It takes whatever arrives, so its level is the total sent there, and it is sized never to fill. */
export const LEDGER = 100_000_000;

/** What a tank of this many cubic metres holds, in kilograms, at this many kilograms a litre. */
export const m3 = (cubicMetres: number, density: number): number => Math.round(cubicMetres * 1000 * density);
