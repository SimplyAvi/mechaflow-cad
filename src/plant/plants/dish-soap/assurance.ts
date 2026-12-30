/* Quality, safety and the roles' parts for the dish soap plant: what a batch is tested for, the fill weight chart,
 * how bottles are coded, the emergency stop zones, the hazards and protective equipment of the stations that handle
 * chemicals, the readings that trip a station, spills and permits (docs/dish-soap-plant.md, "Quality specification
 * and checks" and "Safety"). The layer runs them (src/plant/sim/quality.ts and safety.ts). */
import type { AssuranceDef, BufferDef, HazardDef, ReadingDef, StationDef } from '../../sim';
import { LEDGER } from './parts';
import { DENSITY } from './recipe';
import { cite, citeEstimate, estimate } from './sources';

const SPEC = (text: string) => citeEstimate('ars1465', text);

export const buffers: BufferDef[] = [
  { id: 'off-spec', name: 'Rejected batches, to disposal', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'processing', density: DENSITY.product },
  { id: 'bund-labsa', name: 'Bund of the LABSA tank', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'receiving' },
  { id: 'bund-caustic', name: 'Bund of the caustic tank', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'receiving' },
];

const FILL_SIGNAL = 'filling-heads/nozzle-valve-seal-wear';

export const assurance: AssuranceDef = {
  startDate: '2027-01-04',
  words: { item: 'bottle', items: 'bottles', released: 'the holding tanks', next: 'the filler', adjusts: 'the filling heads', adjusted: 'the filler' },
  bypassMinutes: 30,
  batch: {
    station: 'transfer',
    labMinutes: 45,
    reject: 'off-spec',
    trims: [
      { id: 'brine', buffer: 'tk-131', quantity: 40, what: '25% brine' },
      { id: 'water', buffer: 'tk-205', quantity: 40, what: 'purified water' },
      { id: 'citric', buffer: 'tk-124', quantity: 10, what: 'citric acid solution' },
      { id: 'dye', buffer: 'tk-122', quantity: 5, what: '1% dye solution' },
    ],
    maxRounds: 2,
    checks: [
      { id: 'viscosity', name: 'Viscosity', unit: 'mPa·s', low: 800, high: 1200, mean: 1000, sd: 100, decimals: 0, fix: { below: 'brine', above: 'water' }, method: 'Brookfield RT, spindle 31, at 20 °C', basis: SPEC('800 to 1,200 mPa·s at 20 °C, the plant\'s range inside the 300 to 2,000 of US11884898; the spread between batches is an estimate.') },
      { id: 'ph', name: 'pH, neat', unit: '', low: 6.5, high: 8, mean: 7.2, sd: 0.35, decimals: 1, fix: { above: 'citric' }, method: 'pH meter at 20 °C', basis: SPEC('6.5 to 8.0, an estimate inside the standard\'s range; the spread is an estimate.') },
      { id: 'active', name: 'Anionic active matter', unit: '%', low: 20, high: 21.6, mean: 20.8, sd: 0.4, decimals: 1, fix: { above: 'water' }, method: 'ISO 2271 two-phase titration', basis: SPEC('20.0 to 21.6%, target 20.8%, from the recipe; the spread is an estimate.') },
      { id: 'salt', name: 'Sodium chloride', unit: '%', low: 1.1, high: 1.4, mean: 1.25, sd: 0.08, decimals: 2, fix: { below: 'brine', above: 'water' }, method: 'Chloride titration', basis: estimate('Estimate: 1.10 to 1.40%, inside the 0.05 to 2% of US11884898.') },
      { id: 'colour', name: 'Colour and fragrance against the standard', unit: 'of 10', low: 8, mean: 9.3, sd: 0.6, decimals: 1, least: 0, most: 10, fix: { below: 'dye' }, method: 'Panel against the retained standard, neat and at 60 °C', basis: SPEC('Match the retained standard; the 0 to 10 score is the plant\'s own scale (estimate).') },
      { id: 'microbes', name: 'Microbial count', unit: 'CFU/g', high: 100, mean: 12, sd: 28, decimals: 0, least: 0, fix: 'reject', method: 'Plate count', basis: citeEstimate('iso17516', 'Under 100 CFU/g: the tighter of ISO 17516\'s two limits; a contaminated batch is not reworked.') },
    ],
  },
  chart: {
    id: 'fill-weight', name: 'Fill weight chart', station: 'filler', unit: 'g', target: 520, sd: 1.7, spreadSignal: FILL_SIGNAL, subgroup: 5, everySeconds: 300,
    driftPerHour: 0.5, lower: 502, upper: 538,
    basis: cite('nist-rules', 'One subgroup of five bottles every five minutes against the Western Electric rules; the filler\'s spread of 1.7 g at the start of the shift, and a drift of 0.5 g an hour, are estimates.'),
  },
  estops: [
    { id: 'line-l401', name: 'Packaging line L-401', stations: ['unscrambler', 'rinser', 'filler', 'labeller', 'coder', 'checkweigher', 'vision', 'rework', 'case-erector', 'case-packer', 'case-sealer'] },
    { id: 'palletising', name: 'Palletising cell PZ-413', stations: ['palletiser', 'wrapper', 'pallet-labeller'] },
    { id: 'batch-house', name: 'Batch house', stations: ['mixer', 'transfer', 'filler-feed'] },
  ],
  spills: [
    { station: 'unload-caustic', tank: 'tk-113', bund: 'bund-caustic', sendTo: 'ww-eq', quantity: 200, hazard: 'naoh', basis: cite('hse-bunds', 'A tank stands in a bund; what escapes is pumped out after the water in the bund is checked. The 200 kg drill is an estimate.') },
    { station: 'unload-labsa', tank: 'tk-112', bund: 'bund-labsa', sendTo: 'ww-eq', quantity: 200, hazard: 'labsa', basis: cite('hse-bunds', 'A tank stands in a bund; what escapes is pumped out after the water in the bund is checked. The 200 kg drill is an estimate.') },
  ],
  permits: [
    {
      id: 'confined-space', kind: 'confined-space', name: 'Confined space entry', minutes: 120,
      covers: [{ station: 'reactor', equipment: 'a-311' }, { station: 'mixer', equipment: 'a-321' }],
      checks: ['the vessel isolated, locked and emptied', 'oxygen between 19.5 and 23.5%', 'combustibles under 10% of the lower flammable limit', 'an attendant outside with a rescue call'],
      basis: cite('osha-confined', 'A permit signed by the entry supervisor, the atmosphere tested, an attendant outside; it lasts no longer than the job. The two hours are an estimate.'),
    },
    {
      id: 'hot-work', kind: 'hot-work', name: 'Hot work', minutes: 90,
      covers: [{ station: 'hot-water-generator' }],
      checks: ['combustibles moved 10.7 m away', 'a fire watch for the work and 60 minutes after it', 'the area swept and the extinguisher in reach'],
      basis: cite('nfpa51b', 'Combustibles away, a fire watch during the work and for an hour after it. The 90 minutes are an estimate.'),
    },
  ],
};

const hazard = (id: string, name: string, kind: HazardDef['kind'], ppe: string[], response: string, basis: HazardDef['basis']): HazardDef => ({ id, name, kind, ppe, response, basis });

const caustic = hazard('naoh', 'Sodium hydroxide 50%', 'corrosive', ['nitrile gloves', 'chemical goggles', 'a face shield'], 'Stop the transfer, keep people back, contain it in the bund, flush skin and eyes for 15 minutes at the eyewash, pump the bund out once cleaned.', cite('sds-naoh', 'H290, H314 severe skin burns and eye damage, H318; Danger.'));
const labsa = hazard('labsa', 'LABSA', 'corrosive', ['rubber gloves', 'an apron', 'a face shield'], 'Stop the transfer, keep it away from caustic, contain it in the bund, flush skin and eyes for 15 minutes.', cite('sds-labsa', 'H290, H302, H314; Danger; reacts violently with caustic.'));
const sles = hazard('sles', 'SLES 70%', 'irritant', ['chemical goggles', 'gloves'], 'Contain the spill, flush eyes for 15 minutes, wash the floor: it is very slippery.', cite('sds-sles', 'H315, H318, H412; Danger.'));
const capb = hazard('capb', 'CAPB 30% (cocamidopropyl betaine)', 'irritant', ['chemical goggles', 'gloves'], 'Contain the spill, flush eyes for 15 minutes, wash the floor: it is slippery and harms water life, so keep it out of drains.', cite('sds-capb', 'H318 serious eye damage, H412; Danger.'));
const citric = hazard('citric', 'Citric acid 50%', 'irritant', ['safety glasses with side shields', 'gloves'], 'Flush eyes for 15 minutes and wipe up what spilled.', cite('sds-citric', 'H319 eye irritation; Warning.'));
const preservative = hazard('preservative', 'Preservative (MIT and BIT blend)', 'irritant', ['gloves', 'chemical goggles'], 'Close transfers, flush skin and eyes for 15 minutes; the concentrate is toxic if inhaled.', cite('sds-preservative', 'H318, H317 skin sensitisation, H412; Danger.'));
const fragrance = hazard('fragrance', 'Fragrance oil', 'flammable', ['gloves', 'chemical goggles'], 'No flame or spark: the oil is combustible (flash point 74 °C); bond and earth drums; wipe up and flush eyes if splashed.', cite('sds-fragrance', 'H227 combustible, H304, H315, H319, H317; Danger.'));
const hot = hazard('hot', 'Hot water at 85 °C', 'hot', ['heat-resistant gloves', 'a face shield'], 'Keep people back, close the valve, cool a scald under running water for 20 minutes.', estimate('Estimate: the circuit runs at 85 °C, from the design.'));
const cleaning = hazard('cleaning', 'Cleaning caustic and acid', 'corrosive', ['chemical gloves', 'goggles', 'a face shield'], 'Stop the cleaning, rinse with water, flush skin and eyes for 15 minutes.', estimate('Estimate: caustic and acid cleaning solutions are corrosive.'));

const hazards: Record<string, HazardDef[]> = {
  'unload-caustic': [caustic], 'unload-labsa': [labsa], 'unload-sles': [sles], 'unload-capb': [capb],
  'decant-citric': [citric], 'decant-preservative': [preservative], 'decant-fragrance': [fragrance],
  // The dye is a 1% solution with no classified hazard, so its station asks for no protective equipment.
  reactor: [caustic, labsa], mixer: [sles, fragrance], cip: [cleaning], 'hot-water-generator': [hot], wastewater: [cleaning],
};

const levelReading = (id: string, tank: string, name: string): ReadingDef => ({
  id, name, unit: '% of the brim', of: { kind: 'level', buffer: tank, workingShare: 0.85 }, high: 90, highHigh: 95,
  upset: { name: 'Inlet valve passing after its charge', perMinute: 1.5 },
  basis: cite('api2350', 'An independent high-high level switch closes the inlet above the high alarm; the tank\'s working volume is 85% of its brim, an estimate.'),
});

const readings: Record<string, ReadingDef[]> = {
  'unload-caustic': [levelReading('level-tk-113', 'tk-113', 'TK-113 level')],
  'unload-labsa': [levelReading('level-tk-112', 'tk-112', 'TK-112 level')],
  'unload-sles': [levelReading('level-tk-111', 'tk-111', 'TK-111 level')],
  'unload-capb': [levelReading('level-tk-114', 'tk-114', 'TK-114 level')],
  reactor: [{
    id: 'tt-311b', name: 'R-311 temperature', unit: '°C',
    of: { kind: 'temperature', startC: 25, riseC: 18, phase: 'dose-acid', cooledShare: 0.45, coolWith: 'chiller' },
    high: 35, highHigh: 40, upset: { name: 'Loss of cooling while the acid is dosed', perMinute: 2 }, approvedBy: 'supervisor',
    basis: cite('hse-reaction', 'The controller slows the acid above 35 °C and an independent sensor trips it at 40 °C; the premix warms about 18 K without cooling and 45% of that with it (estimate).'),
  }],
};

/** The stations with the hazards, readings and coding that belong to them. */
export const withAssurance = (stations: StationDef[]): StationDef[] => stations.map(station => ({
  ...station,
  ...(hazards[station.id] ? { hazards: hazards[station.id] } : {}),
  ...(readings[station.id] ? { readings: readings[station.id] } : {}),
  ...(station.id === 'coder' ? { codes: { prefix: 'L', shelfLifeMonths: 36 } } : {}),
}));
