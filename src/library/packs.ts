/* A pack made of battery cells: cells in series add voltage, cells in parallel add charge. The mass is the cells' own;
 * a case, a holder and a protection board are not here. See docs/standard-parts.md. */
import type { PrimitiveFeature } from '../precision/model';
import type { Battery, LibraryItem } from './catalog';

/** The most cells a pack of this library is made of in either direction; a larger one is not a thing to hold in the hand. */
export const MAX_SERIES = 24;
export const MAX_PARALLEL = 8;

export interface PackRef { cellId: string; series: number; parallel: number }

export const packItemId = ({ cellId, series, parallel }: PackRef): string => `pack~${cellId}~${series}s${parallel}p`;

/** The pack an id names, or undefined for an id that is not one or names a count out of range. */
export function packOfItemId(itemId: string): PackRef | undefined {
  const [prefix, cellId, shape, ...extra] = itemId.split('~');
  const match = /^([1-9]\d*)s([1-9]\d*)p$/.exec(shape ?? '');
  if (prefix !== 'pack' || !cellId || !match || extra.length) return undefined;
  const series = Number(match[1]), parallel = Number(match[2]);
  return series <= MAX_SERIES && parallel <= MAX_PARALLEL ? { cellId, series, parallel } : undefined;
}

/** Cells laid side by side in a row of `series`, with a second row for each parallel cell: the simplest shape that holds them. */
function envelopeOf(cell: LibraryItem, { series, parallel }: Pick<PackRef, 'series' | 'parallel'>): PrimitiveFeature {
  const section = cell.geometry.kind === 'stack' ? cell.geometry.sections[0] : undefined;
  const diameter = section?.sizeMm ?? 21.4, length = section?.lengthMm ?? 70;
  return { kind: 'box', size: [series * diameter, parallel * diameter, length] };
}

const round = (value: number, digits = 1) => Number(value.toFixed(digits));

/** The pack of `series` × `parallel` of `cell`, or undefined where `cell` is not a battery cell. */
export function packItem(cell: LibraryItem, series: number, parallel: number): LibraryItem | undefined {
  const base = cell.battery;
  if (cell.category !== 'cell' || !base || !cell.mass || !Number.isInteger(series) || !Number.isInteger(parallel) || series < 1 || parallel < 1) return undefined;
  const cells = series * parallel;
  const nominalV = round(base.nominalV * series, 2), capacityAh = round(base.capacityAh * parallel, 2), minCapacityAh = round(base.minCapacityAh * parallel, 2);
  const energyWh = round(nominalV * capacityAh, 1);
  const battery: Battery = { series, parallel, nominalV, capacityAh, minCapacityAh, energyWh };
  const volts = cell.ratings.find(rating => rating.quantity === 'voltageV');
  const discharge = cell.ratings.find(rating => rating.quantity === 'currentA' && /discharge/i.test(rating.label));
  const charge = cell.ratings.find(rating => rating.quantity === 'currentA' && /charge current/i.test(rating.label) && !/discharge/i.test(rating.label));
  const temperature = cell.ratings.find(rating => rating.quantity === 'temperatureC');
  const designation = `${series}S${parallel}P`;
  const massG = round(cell.mass.g * cells, 2);
  const shape = `${series} in series${parallel > 1 ? `, ${parallel} in parallel` : ''}`;
  return {
    itemId: packItemId({ cellId: cell.itemId, series, parallel }), version: '1.0.0', category: 'battery',
    name: `${designation} pack of ${cell.designation} cells (${nominalV} V, ${Math.round(energyWh)} Wh)`,
    designation: `${designation} ${cell.designation}`,
    facts: [
      ['Cells', `${cells}, ${shape}`],
      ['Nominal voltage', `${nominalV} V`],
      ['Capacity', `${capacityAh} Ah typical, ${minCapacityAh} Ah at the least the maker guarantees`],
      ['Energy', `${energyWh} Wh typical (${nominalV} V × ${capacityAh} Ah), ${round(nominalV * minCapacityAh, 1)} Wh at the least capacity. Worked out here`],
      ['Envelope', `${round(series * 21.4)} × ${round(parallel * 21.4)} × 70 mm`],
      ['Envelope basis', 'The cells side by side. The case, holder, wiring and protection board are not drawn or weighed'],
      ['Mass', `${massG} g: ${cells} × ${cell.mass.g} g, the cells only. A case, wiring and protection board come on top`],
    ],
    geometry: envelopeOf(cell, { series, parallel }),
    color: cell.color,
    ratings: [
      ...volts ? [{ ...volts, min: round((volts.min ?? 0) * series, 2), limit: round(volts.limit * series, 2), label: 'Pack voltage, end of discharge to end of charge', basis: `Worked out here: ${series} × the cell's range of ${volts.min} to ${volts.limit} V. The pack's own protection board may cut in sooner.`, derived: true }] : [],
      ...discharge ? [{ ...discharge, limit: round(discharge.limit * parallel, 2), label: 'Maximum continuous discharge current', basis: `Worked out here: ${parallel} × the cell's ${discharge.limit} A, with the cells sharing the current equally. The wiring and protection board may allow less.`, derived: true }] : [],
      ...charge ? [{ ...charge, limit: round(charge.limit * parallel, 2), label: 'Maximum continuous charge current', basis: `Worked out here: ${parallel} × the cell's ${charge.limit} A, with the cells sharing the current equally.`, derived: true }] : [],
      ...temperature ? [temperature] : [],
    ],
    price: null,
    mass: { g: massG, sourceId: cell.mass.sourceId, note: `${cells} × ${cell.mass.g} g, the cell's maximum weight. The case, wiring and protection board are not included.` },
    battery,
    sourceIds: cell.sourceIds,
  };
}
