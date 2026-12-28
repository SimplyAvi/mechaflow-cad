/* The dish soap plant: a 10,000 kg batch of hand dishwashing liquid from raw materials to wrapped pallets of 500 mL
 * bottles, with the utilities, the cleaning and the wastewater plant it needs (docs/dish-soap-plant.md). Every machine
 * can fail the ways its data sheet lists (failures.ts): readings trend toward their warning and alarm levels, jams and
 * breakdowns stop stations, planned maintenance falls due, and people answer, repair and return each to service. */
import type { AreaDef, PersonDef, PlantDefinition } from '../../sim';
import { assurance, buffers as assuranceBuffers, withAssurance } from './assurance';
import { alarmRules, disturbances, repairChecks, spares, withFailures } from './failures';
import { flowsheet } from './flowsheet';
import * as packaging from './packaging';
import * as processing from './processing';
import * as receiving from './receiving';
import { BOTTLES_PER_BATCH, BOTTLES_PER_CASE, CASES_PER_PALLET, RATE } from './recipe';
import * as services from './services';
import { machines } from './sheets';

const SHIFT_SECONDS = 12 * 3600;
const BATCHES_PER_SHIFT = 3;
const BOTTLES_PER_PALLET = BOTTLES_PER_CASE * CASES_PER_PALLET;

const areas: AreaDef[] = [
  { id: 'receiving', name: 'Receiving and storage', does: 'Unloads tankers, drums and bags and stores every raw material until a batch calls for it.' },
  { id: 'water', name: 'Purified water', does: 'Filters, softens, desalts and disinfects mains water and keeps it moving round a loop to every point of use.' },
  { id: 'processing', name: 'Processing', does: 'Neutralises the acid into a premix, blends each batch in the mixer, and filters and holds it until quality releases it.' },
  { id: 'packaging', name: 'Packaging line L-401', does: 'Fills, caps, labels, codes and checks 120 bottles a minute, packs them twelve to a case and stacks the cases on pallets.' },
  { id: 'cleaning', name: 'Cleaning', does: 'Cleans the mixer and its line in place after every batch, without taking anything apart.' },
  { id: 'wastewater', name: 'Wastewater', does: 'Collects rinse water, corrects its pH and takes out solids before it goes to the sewer.' },
  { id: 'utilities', name: 'Utilities', does: 'Supplies compressed air, chilled glycol and hot water to the machines that draw on them.' },
  { id: 'control', name: 'Control system', does: 'Runs the batch phases, the interlocks, the alarms and the records.' },
];

// Made-up names: everyone here is simulated. The shift has no team leader; its supervisor approves restarts.
const people: PersonDef[] = [
  { id: 'ines', name: 'Inés Duarte', role: 'operator', areas: ['receiving', 'water', 'processing', 'cleaning', 'wastewater', 'utilities'] },
  { id: 'kofi', name: 'Kofi Mensah', role: 'operator', areas: ['packaging'] },
  { id: 'marta', name: 'Marta Lindqvist', role: 'maintenance' },
  { id: 'ravi', name: 'Ravi Patel', role: 'maintenance' },
  { id: 'hana', name: 'Hana Sato', role: 'quality' },
  { id: 'owen', name: 'Owen Clarke', role: 'supervisor' },
  { id: 'lucia', name: 'Lucía Ferrer', role: 'engineer' },
  { id: 'noor', name: 'Noor Haddad', role: 'admin' },
];

export const dishSoapPlant: PlantDefinition = {
  id: 'dish-soap',
  name: 'Dish soap plant',
  summary: 'Makes dish soap in 10,000 kg batches and fills 500 mL bottles, 12 to a case, 108 cases to a pallet.',
  product: { name: 'Pallet of dish soap', unit: 'pallet', units: 'pallets', measure: 'count', piece: { station: 'filler', unit: 'bottle', units: 'bottles', perUnit: BOTTLES_PER_PALLET } },
  balance: 'kilogram',
  // Three batches a shift, six a day: 57,375 bottles in twelve hours.
  taktSeconds: SHIFT_SECONDS / (BATCHES_PER_SHIFT * BOTTLES_PER_BATCH / BOTTLES_PER_PALLET),
  // The filler is the line's slowest machine: a pallet's 1,296 bottles at 120 a minute.
  idealCycleSeconds: BOTTLES_PER_PALLET * 60 / RATE.filler,
  shiftSeconds: SHIFT_SECONDS,
  shiftStart: { hour: 6, minute: 0 },
  areas,
  buffers: [...receiving.buffers, ...processing.buffers, ...packaging.buffers, ...services.buffers, ...assuranceBuffers],
  sources: [...receiving.sources, ...processing.sources, ...packaging.sources, ...services.sources],
  stations: withAssurance(withFailures([...receiving.stations, ...processing.stations, ...packaging.stations, ...services.stations], machines)),
  sinks: ['warehouse'],
  people,
  // The laboratory's full check of a batch takes 30 to 60 minutes; the batch waits in its holding tank meanwhile.
  // Work a warning asks for is planned for a gap: a technician is sent after an hour and a half, or at once when the
  // reading passes its alarm level.
  crew: { release: 30 * 60, planned: 90 * 60 },
  spares,
  disturbances,
  alarmRules,
  repairChecks,
  machines,
  flowsheet,
  assurance,
  meters: [
    { id: 'mains-water', name: 'Mains water', buffer: 'mains' },
    { id: 'sewer', name: 'Water to the sewer', buffer: 'sewer', reads: 'held' },
    { id: 'gas', name: 'Natural gas', buffer: 'gas' },
  ],
};
