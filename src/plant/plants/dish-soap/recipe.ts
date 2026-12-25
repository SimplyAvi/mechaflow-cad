/* The dish soap plant's recipe and its mass balance, as docs/dish-soap-plant.md sets them out: what one 10,000 kg
 * batch takes, what the reactor and the mixer each charge, where every kilogram of the batch goes, and the rates the
 * plant runs at. The stations are built from these figures, and the plant's tests read their expected values here. */
import type { Basis } from '../../sim';
import { cite, citeEstimate, estimate } from './sources';

/** Kilograms of each material in one batch (docs/dish-soap-plant.md#recipe). */
export const RECIPE = {
  water: 6322,
  labsa: 1200,
  caustic: 318,
  sles: 1200,
  capb: 500,
  brine: 400,
  citric: 10,
  preservative: 10,
  fragrance: 30,
  dye: 10,
} as const;

export const BATCH_KG = 10000;

export const recipeBasis: Basis = citeEstimate('us11884898', 'The plant\'s own formula at about 22% surfactant, inside the 15 to 40% the patent prefers.');

/** What the reactor R-311 charges to make one premix, in kilograms. */
export const PREMIX = { water: 2000, caustic: RECIPE.caustic, labsa: RECIPE.labsa } as const;
export const PREMIX_KG = 3518;

/** The purified water the mixer M-321 charges itself; the rest of the batch's water came in with the premix. */
export const MIXER_WATER_KG = 4322;

/** Heat the neutralisation gives off, which the jacket takes away while the acid is dosed: 3,933 mol at 57 kJ/mol is
 * 224 MJ, 62.2 kWh. */
export const NEUTRALISATION_KWH = 62.2;
export const neutralisationBasis: Basis = cite('neutralisation-heat', 'A strong acid and base release 57 to 58 kJ per mole of water formed; 3,933 mol of acid give 224 MJ.');

/** Cooling the mixer asks before the minors go in: about 3 K off 9,540 kg at 3.8 kJ/(kg·K), 109 MJ. */
export const MIXER_COOLING_KWH = 30;
export const mixerCoolingBasis: Basis = estimate('Estimate: about 3 K off the 9,540 kg in the mixer at 3.8 kJ/(kg·K), to bring it below 35 °C.');

/** Heat that brings the mixer's water charge from about 18 °C to 30 °C: 4,322 kg at 4.18 kJ/(kg·K) over 12 K. */
export const MIXER_HEATING_KWH = 60;
export const mixerHeatingBasis: Basis = estimate('Estimate: 4,322 kg of water warmed 12 K, from about 18 °C to the 30 °C the charge asks.');

/** Where one batch goes, in kilograms (docs/dish-soap-plant.md#out-of-the-batch). */
export const OUT = {
  qcSamples: 3,
  retainedSamples: 2,
  filterHoldUp: 5,
  cleaningLoss: 30,
  /** Line purge and the contents of rejected bottles together. */
  rework: 15,
  bottled: 9945,
} as const;

export const outBasis: Basis = estimate('Estimate: the batch\'s losses by route, which add up with the bottles to 10,000 kg.');

/** What leaves the mixer for the filter, the deaerator and a holding tank, and what arrives there. */
export const MIXED_KG = BATCH_KG - OUT.qcSamples - OUT.retainedSamples;
export const HELD_KG = MIXED_KG - OUT.filterHoldUp - OUT.cleaningLoss;

/** Of the rework, the part that is line purge; the rest is what rejected bottles held. */
export const PURGE_KG = 10;
/** P-361 feeds the filler in parts of this size, and each part gives up its share of the purge on the way, so a
 * batch's 9,960 kg reach the filler as 9,950 kg in a hundred parts. */
export const FEED_PART_KG = HELD_KG / 100;
export const PURGE_PART_KG = PURGE_KG / 100;

export const FILL_KG = 0.52;
export const fillBasis: Basis = citeEstimate('eec76-211', 'Target 520.0 g: 2.5 g over the 517.5 g that 500 mL weighs at 1.035 g/mL, so the average-quantity rules are met.');

export const BOTTLES_PER_CASE = 12;
export const CASES_PER_PALLET = 108;
export const palletBasis: Basis = estimate('Estimate: 18 cases a layer and 6 layers on a 1,200 by 1,000 mm pallet.');

/** Bottles the plan asks of one batch (docs/dish-soap-plant.md#out-of-the-batch): 9,945 kg at 520.0 g. */
export const BOTTLES_PER_BATCH = 19125;

/** Shares of bottles each machine makes bad, set so that about ten bottles a batch are rejected and their 5 kg, with
 * the 10 kg of purge, make the 15 kg of rework the mass balance plans. */
export const DEFECTS = { underfilled: 0.0002, label: 0.0002, code: 0.0001 } as const;
export const defectBasis: Basis = estimate('Estimate: about ten rejected bottles in a batch of 19,135 filled, well under the readings at which each machine warns.');

/** Kilograms per litre. */
export const DENSITY = {
  water: 1,
  sles: 1.1,
  labsa: 1.06,
  caustic: 1.52,
  capb: 1.04,
  brine: 1.19,
  fragrance: 0.85,
  citric: 1.24,
  premix: 1.05,
  product: 1.035,
} as const;

/** The line's pace, bottles a minute, and what the other machines are rated at. */
export const RATE = { filler: 120, upstream: 180, downstream: 150, cases: 12 } as const;

/** Six batches a day, 30 a week (docs/dish-soap-plant.md#timing-and-capacity). */
export const BATCHES_PER_DAY = 6;
