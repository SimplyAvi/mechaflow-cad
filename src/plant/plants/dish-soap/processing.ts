/* Processing: the reactor R-311 neutralises the acid into a premix, the mixer M-321 blends the batch in its phases,
 * and the batch goes through the bag filter and the deaerator into a holding tank, where it waits for quality's
 * release before P-361 feeds it to the filler (docs/dish-soap-plant.md#process-steps). */
import type { BufferDef, PhaseDef, SourceDef, StationDef } from '../../sim';
import { LEDGER, drives, m3, part } from './parts';
import {
  DENSITY, FEED_PART_KG, HELD_KG, MIXED_KG, MIXER_COOLING_KWH, MIXER_HEATING_KWH, MIXER_WATER_KG, NEUTRALISATION_KWH, OUT, PREMIX, PREMIX_KG,
  PURGE_PART_KG, RECIPE, mixerCoolingBasis, mixerHeatingBasis, neutralisationBasis, outBasis, recipeBasis,
} from './recipe';
import { cite, estimate } from './sources';

export const buffers: BufferDef[] = [
  { id: 'r-311', name: 'R-311 premix', capacity: m3(4.5, DENSITY.premix), measure: 'kilogram', kind: 'tank', area: 'processing', initial: PREMIX_KG, density: DENSITY.premix },
  { id: 'mixer-clean', name: 'M-321 cleaned and ready', capacity: 1, measure: 'count', kind: 'storage', area: 'processing', initial: 1, waitIs: 'cleaning' },
  { id: 'm-321', name: 'M-321 finished batch', capacity: m3(12, DENSITY.product), measure: 'kilogram', kind: 'tank', area: 'processing', density: DENSITY.product },
  { id: 'qc-lab', name: 'QC-371 batch samples', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'processing', density: DENSITY.product },
  { id: 'retained', name: 'QC-371 retained samples', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'processing', density: DENSITY.product },
  { id: 'filter-waste', name: 'F-331 spent bags and hold-up', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'processing', density: DENSITY.product },
  { id: 'residue', name: 'Product left in M-321 and its line', capacity: 2 * OUT.cleaningLoss, measure: 'kilogram', kind: 'tank', area: 'processing', density: DENSITY.product },
  {
    id: 'holding', name: 'TK-361 and TK-362 holding tanks', capacity: 2 * m3(15, DENSITY.product), measure: 'kilogram', kind: 'tank', area: 'processing',
    initial: 8000, density: DENSITY.product,
  },
  { id: 'tk-363', name: 'TK-363 rework tank', capacity: m3(2, DENSITY.product), measure: 'kilogram', kind: 'tank', area: 'processing', density: DENSITY.product },
];

export const sources: SourceDef[] = [];

const reactorPhases: PhaseDef[] = [
  {
    id: 'charge-water', name: 'Charge water', kind: 'charge', seconds: 600, steps: 10, takes: [{ buffer: 'pw-loop', take: PREMIX.water }],
    does: 'Meters 2,000 kg of purified water in through the dosing skid\'s mass flow meter FT-301.', basis: recipeBasis,
  },
  {
    id: 'charge-caustic', name: 'Charge caustic', kind: 'charge', seconds: 300, steps: 3, takes: [{ buffer: 'tk-113', take: PREMIX.caustic }],
    does: 'Adds 318 kg of 50% caustic soda to the water, never the water to the caustic, and lets the jacket take the heat of dilution.',
    basis: cite('cameo-naoh', 'Caustic soda goes into water, never the reverse; 159 kg of NaOH is about 1% over what the acid needs.'),
  },
  {
    id: 'dose-acid', name: 'Dose acid under cooling', kind: 'dose', seconds: 2280, steps: 19,
    takes: [{ buffer: 'tk-112', take: PREMIX.labsa }, { buffer: 'glycol', take: NEUTRALISATION_KWH }],
    does: 'Doses 1,200 kg of LABSA over 38 minutes while chilled glycol on the jacket takes away the reaction\'s 224 MJ; a dose waits when there is no cooling for it.',
    basis: neutralisationBasis,
  },
  {
    id: 'check-hold', name: 'Check and hold', kind: 'hold', seconds: 900,
    does: 'Agitates for 15 minutes while the pH probe AT-311 confirms the premix is slightly alkaline.', basis: estimate('Estimate: 15 minutes to an even premix.'),
  },
];

const mixerPhases: PhaseDef[] = [
  {
    id: 'prepare', name: 'Check the vessel', kind: 'hold', seconds: 60, takes: [{ buffer: 'mixer-clean', take: 1 }],
    does: 'The batch control confirms the mixer has been cleaned, is empty and has its valves set, and takes it for this batch.',
    basis: estimate('Estimate: a minute of checks; a vessel cannot be in production and in cleaning at once.'),
  },
  {
    id: 'charge-water', name: 'Charge water', kind: 'charge', seconds: 1500, steps: 25,
    takes: [{ buffer: 'pw-loop', take: MIXER_WATER_KG }, { buffer: 'hot-water', take: MIXER_HEATING_KWH }],
    does: 'Meters 4,322 kg of purified water in, warmed to 30 °C on the way.', basis: mixerHeatingBasis,
  },
  {
    id: 'transfer-premix', name: 'Transfer premix', kind: 'transfer', seconds: 1200, steps: 10, takes: [{ buffer: 'r-311', take: PREMIX_KG }],
    does: 'The lobe pump P-312 brings the 3,518 kg premix over from R-311.', basis: estimate('Estimate: 20 minutes at about 10 m³/h.'),
  },
  {
    id: 'add-sles', name: 'Add SLES paste', kind: 'dose', seconds: 1800, steps: 15, takes: [{ buffer: 'tk-111', take: RECIPE.sles }],
    does: 'Adds 1,200 kg of SLES 70% slowly into the water under the high-shear mixer, so the paste never passes through its stiff gel range.',
    basis: cite('silverson-sles', 'SLES paste goes into water under high shear; between about 30 and 60% it forms a stiff gel.'),
  },
  {
    id: 'add-betaine', name: 'Add betaine', kind: 'dose', seconds: 300, steps: 5, takes: [{ buffer: 'tk-114', take: RECIPE.capb }],
    does: 'Adds 500 kg of CAPB 30%.', basis: recipeBasis,
  },
  {
    id: 'cool', name: 'Cool', kind: 'cool', seconds: 1080, steps: 18, takes: [{ buffer: 'glycol', take: MIXER_COOLING_KWH }],
    does: 'Glycol on the jacket brings the batch below 35 °C before anything heat-sensitive goes in.', basis: mixerCoolingBasis,
  },
  {
    id: 'add-minors', name: 'Add minors', kind: 'dose', seconds: 360, steps: 6,
    takes: [{ buffer: 'tk-123', take: RECIPE.preservative }, { buffer: 'tk-121', take: RECIPE.fragrance }, { buffer: 'tk-122', take: RECIPE.dye }],
    does: 'Doses 10 kg of preservative, 30 kg of fragrance and 10 kg of dye solution from the day tanks by loss in weight.', basis: recipeBasis,
  },
  {
    id: 'set-ph', name: 'Set the pH', kind: 'dose', seconds: 300, steps: 2, takes: [{ buffer: 'tk-124', take: RECIPE.citric }],
    does: 'Doses 10 kg of citric acid 50% against the inline pH probe AT-324, to a neat pH of 6.5 to 8.0.', basis: recipeBasis,
  },
  {
    id: 'thicken', name: 'Thicken', kind: 'dose', seconds: 1800, steps: 8, takes: [{ buffer: 'tk-131', take: RECIPE.brine }],
    does: 'Adds 400 kg of 25% brine in eight steps, waiting for each to mix in, until the viscometer AT-323 reads 800 to 1,200 mPa·s.',
    basis: cite('saltcurve', 'Salt thickens the blend up to a peak and thins it beyond, so brine goes in by steps against the reading.'),
  },
  {
    id: 'sample', name: 'Sample', kind: 'sample', seconds: 900,
    does: 'Quality draws the batch sample and the retained sample; the batch is on hold from here until the results are in.',
    basis: estimate('Estimate: 15 minutes to draw, label and log the samples.'),
  },
];

const seconds = (phases: PhaseDef[]): number => phases.reduce((sum, phase) => sum + phase.seconds, 0);

export const stations: StationDef[] = [
  {
    id: 'reactor', name: 'R-311 premix reactor', area: 'processing', kind: 'batch-reactor', cycleSeconds: seconds(reactorPhases),
    does: 'Neutralises LABSA with caustic soda into a 3,518 kg sodium LAS premix under cooling, and keeps it until the mixer calls for it.',
    inputs: [
      { buffer: 'pw-loop', take: PREMIX.water }, { buffer: 'tk-113', take: PREMIX.caustic }, { buffer: 'tk-112', take: PREMIX.labsa },
      { buffer: 'glycol', take: NEUTRALISATION_KWH },
    ],
    output: { buffer: 'r-311', make: PREMIX_KG, unitName: 'Premix' },
    emptyFirst: true,
    phases: reactorPhases,
    power: drives(11, 'the agitator A-311'),
    equipment: [
      part('a-311', 'A-311 agitator', 'machine', 'A pitched-blade turbine with a double mechanical seal that keeps the charge moving past the jacket.', [['Motor', '11 kW, gearbox, variable speed']]),
      part('jacket', 'Glycol cooling jacket', 'vessel', 'Takes away the heat of neutralisation.', [['Duty', 'about 100 kW while the acid is dosed']]),
      part('wd-301', 'WD-301 dosing skid', 'machine', 'Coriolis mass flow meters and double block valves that measure the water, the caustic and the acid in.', [['Meters', 'FT-301, FT-302, FT-303']]),
      part('p-112', 'P-112 LABSA pump', 'pump', 'A rotary lobe pump from TK-112, which the safety controller stops at 40 °C.'),
      part('p-113', 'P-113 caustic pump', 'pump', 'A centrifugal pump from TK-113.'),
      part('tt-311', 'TT-311A and TT-311B temperature sensors', 'sensor', 'One for the controller, which slows the acid above 35 °C, and one for the safety controller, which trips at 40 °C.'),
      part('at-311', 'AT-311 pH probe', 'sensor', 'Confirms the premix ends slightly alkaline.'),
      part('r-311', 'R-311 reactor vessel', 'vessel', 'The 4.5 m³ vessel that holds the charge; the radar level LT-311 and an independent high-high switch watch its fill.', [['Volume', '4.5 m³']]),
    ],
  },
  {
    id: 'mixer', name: 'M-321 main mixer', area: 'processing', kind: 'batch-mixer', cycleSeconds: seconds(mixerPhases),
    does: 'Blends the premix with water, SLES, betaine, the minors and brine into one 10,000 kg batch, phase by phase, and gives up its samples.',
    inputs: [
      { buffer: 'mixer-clean', take: 1 }, { buffer: 'pw-loop', take: MIXER_WATER_KG }, { buffer: 'hot-water', take: MIXER_HEATING_KWH },
      { buffer: 'r-311', take: PREMIX_KG }, { buffer: 'tk-111', take: RECIPE.sles }, { buffer: 'tk-114', take: RECIPE.capb },
      { buffer: 'glycol', take: MIXER_COOLING_KWH }, { buffer: 'tk-123', take: RECIPE.preservative }, { buffer: 'tk-121', take: RECIPE.fragrance },
      { buffer: 'tk-122', take: RECIPE.dye }, { buffer: 'tk-124', take: RECIPE.citric }, { buffer: 'tk-131', take: RECIPE.brine },
    ],
    output: { buffer: 'm-321', make: MIXED_KG, unitName: 'Batch' },
    also: [
      { name: 'Quality control sample', buffer: 'qc-lab', quantity: OUT.qcSamples, unitName: 'Batch sample' },
      { name: 'Retained sample', buffer: 'retained', quantity: OUT.retainedSamples, unitName: 'Retained sample' },
    ],
    emptyFirst: true,
    phases: mixerPhases,
    power: drives(37, 'the 15 kW agitator A-321 and the 22 kW high-shear mixer HS-321'),
    equipment: [
      part('a-321', 'A-321 agitator', 'machine', 'An anchor with scrapers and a pitched-blade turbine on one shaft.', [['Motor', '15 kW, gearbox, variable speed']]),
      part('hs-321', 'HS-321 high-shear mixer', 'machine', 'A rotor-stator mixer in a loop that returns below the surface, so the paste disperses without drawing air in.', [['Motor', '22 kW']]),
      part('wd-301', 'WD-301 dosing skid', 'machine', 'Mass flow meters for the water, SLES, CAPB and brine; the minors are dosed by loss in weight.', [['Meters', 'FT-301, FT-304, FT-305, FT-306']]),
      part('wt-321', 'WT-321 load cells', 'sensor', 'Three load cells under the vessel weigh the batch as it is built.'),
      part('at-323', 'AT-323 inline viscometer', 'sensor', 'Reads viscosity in the high-shear loop, so the brine is dosed against a reading.', [['Range', '0 to 5,000 mPa·s']]),
      part('at-324', 'AT-324 pH probe', 'sensor', 'Reads pH in the high-shear loop, so the citric acid is dosed against a reading.', [['Range', 'pH 2 to 12']]),
      part('p-312', 'P-312 premix pump', 'pump', 'A rotary lobe pump from R-311.'),
      part('p-111', 'P-111 SLES pump', 'pump', 'A rotary lobe pump from TK-111.'),
      part('p-114', 'P-114 CAPB pump', 'pump', 'A centrifugal pump from TK-114.', [['Rate', '10 m³/h'], ['Motor', '4 kW']]),
      part('m-321', 'M-321 mixing vessel', 'vessel', 'The vessel that holds the 10,000 kg batch while it is blended; the load cells and an independent high-high switch watch its fill.'),
      part('dosing-pumps', 'Day tank dosing pumps', 'pump', 'A small pump on each of TK-121 to TK-124.', [['Motor', '0.37 kW each'], ['Rate', 'up to 5 kg/min']]),
    ],
  },
  {
    id: 'transfer', name: 'P-322 transfer to holding', area: 'processing', kind: 'filter-transfer', cycleSeconds: 1800,
    does: 'P-322 pumps the batch through the bag filter and the vacuum deaerator into a holding tank, where it waits for quality\'s release.',
    inputs: [{ buffer: 'm-321', take: MIXED_KG }],
    output: { buffer: 'holding', make: HELD_KG, unitName: 'Soap in holding', moves: true },
    also: [
      { name: 'Filter hold-up', buffer: 'filter-waste', quantity: OUT.filterHoldUp, unitName: 'Filter hold-up' },
      { name: 'Residue for cleaning', buffer: 'residue', quantity: OUT.cleaningLoss, unitName: 'Residue' },
    ],
    roomFirst: true,
    phases: [{
      id: 'filter-deaerate', name: 'Filter and deaerate', kind: 'transfer', seconds: 1800, steps: 30, takes: [{ buffer: 'm-321', take: MIXED_KG }],
      does: 'Moves the batch at about 20 m³/h through the 100 µm bag and the vacuum deaerator, which takes the air out so bottles fill without foam.',
      basis: outBasis,
    }],
    power: drives(11.5, 'the pump P-322 at 7.5 kW, the top of the pump sheet\'s range, and the 4 kW vacuum pump'),
    quality: { hold: { reason: 'the laboratory checks its viscosity, pH, active matter, colour and fragrance' } },
    equipment: [
      part('p-322', 'P-322 transfer pump', 'pump', 'A rotary lobe pump that pushes the batch through the filter and the deaerator.', [['Rate', '20 m³/h'], ['Motor', '7.5 kW']]),
      part('f-331', 'F-331 bag filter', 'vessel', 'A 100 µm polypropylene bag catches gel lumps, undissolved salt and foreign matter.', [['Housing', 'size 2, 20 m³/h']]),
      part('da-341', 'DA-341 vacuum deaerator', 'vessel', 'A thin film under vacuum gives up its air.', [['Vacuum', 'about -0.8 bar gauge'], ['Vacuum pump', '4 kW liquid ring']]),
    ],
  },
  {
    id: 'filler-feed', name: 'P-361 feed to the filler', area: 'processing', kind: 'feed-pump', cycleSeconds: 58,
    does: 'Feeds released soap from the holding tanks to the filler\'s bowl, a hundred kilograms at a time, and sends the line\'s purge to the rework tank.',
    inputs: [{ buffer: 'holding', take: FEED_PART_KG }],
    output: { buffer: 'filler-bowl', make: FEED_PART_KG - PURGE_PART_KG, unitName: 'Soap at the filler', moves: true },
    also: [{ name: 'Line purge', buffer: 'tk-363', quantity: PURGE_PART_KG, unitName: 'Line purge' }],
    power: drives(7.7, 'the pump P-361 at 5.5 kW, inside the pump sheet\'s 3 to 7.5 kW, and one holding tank\'s 2.2 kW agitator'),
    equipment: [
      part('p-361', 'P-361 filler feed pump', 'pump', 'A rotary lobe pump on a variable speed drive that keeps the filler\'s bowl at its level.', [['Rate', 'up to 6 m³/h']]),
      part('agitators', 'Holding tank agitators', 'machine', 'Slow agitators that keep each tank even.', [['Motor', '2.2 kW each']]),
    ],
  },
];
