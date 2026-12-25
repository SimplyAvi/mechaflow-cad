import type { DataSheet } from '../../../sim/model';

/** A data sheet as docs/dish-soap-plant.md words it. Where each machine sits in the simulation is added in one place,
 * beside the plant's stations and tanks (index.ts), so a sheet's text does not name them. */
export type SheetText = Omit<DataSheet, 'at' | 'outside'>;
