/* The plant's services: the clean-in-place skid that washes the mixer after every batch, the wastewater plant that
 * takes its rinse water, and the utilities every other area draws on: compressed air, chilled glycol and hot water
 * (docs/dish-soap-plant.md#cleaning). A utility is a station that makes what it supplies into a small store, so a
 * station that needs it waits when the store is empty. */
import type { BufferDef, PhaseDef, SourceDef, StationDef } from '../../sim';
import { LEDGER, drives, m3, part } from './parts';
import { DENSITY, OUT } from './recipe';
import { cite, estimate } from './sources';

/** What one clean of the mixer and its line uses, in kilograms and kilowatt-hours. */
export const CIP = {
  /** Recovered final-rinse water from the last clean, used for this clean's pre-rinse. */
  preRinse: 1000,
  /** Fresh water and 50% caustic that make up what the caustic step loses: 100 kg at 1.5% caustic. */
  makeUpWater: 97,
  makeUpCaustic: 3,
  rinse: 1000,
  finalRinse: 1000,
  preRinseHeat: 25,
  causticHeat: 50,
} as const;

/** What a clean sends to the wastewater plant: the product it washed out, the pre-rinse, the caustic bleed and the
 * rinse. The final rinse goes back to the recovered water tank. */
const CIP_TO_WASTEWATER_KG = OUT.cleaningLoss + CIP.preRinse + CIP.makeUpWater + CIP.makeUpCaustic + CIP.rinse;

/** Cooling, heat and air each utility makes in one cycle. */
const CHILLER_KWH_PER_MINUTE = 2.5;
const HEATER_KWH_PER_MINUTE = 5;
const HEATER_EFFICIENCY = 0.9;
const COMPRESSOR_L_PER_CYCLE = 500;
const WASTEWATER_KG_PER_CYCLE = 100;

export const buffers: BufferDef[] = [
  { id: 'cip-recovered', name: 'CIP recovered water tank', capacity: m3(3, DENSITY.water), measure: 'kilogram', kind: 'tank', area: 'cleaning', initial: CIP.preRinse, density: DENSITY.water },
  { id: 'ww-eq', name: 'WW-601 equalisation tank', capacity: m3(50, DENSITY.water), measure: 'kilogram', kind: 'tank', area: 'wastewater', initial: 5000, density: DENSITY.water },
  { id: 'sewer', name: 'Water sent to the sewer', capacity: LEDGER, measure: 'kilogram', kind: 'storage', area: 'wastewater', density: DENSITY.water },
  { id: 'air', name: 'Compressed air receiver', capacity: 3000, measure: 'litre', kind: 'tank', area: 'utilities', initial: 3000 },
  { id: 'glycol', name: 'Chilled glycol buffer tank', capacity: 20, measure: 'kilowatt-hour', kind: 'tank', area: 'utilities', initial: 20 },
  { id: 'gas', name: 'Gas supply', capacity: 2 * HEATER_KWH_PER_MINUTE / HEATER_EFFICIENCY, measure: 'kilowatt-hour', kind: 'storage', area: 'utilities' },
  { id: 'hot-water', name: 'Hot water circuit', capacity: 45, measure: 'kilowatt-hour', kind: 'tank', area: 'utilities', initial: 45 },
];

export const sources: SourceDef[] = [
  { id: 'gas-main', name: 'Natural gas from the main', into: 'gas', quantity: HEATER_KWH_PER_MINUTE / HEATER_EFFICIENCY, unitName: 'Gas' },
];

const cipSteps = cite('tractian-cip', 'A pre-rinse of 3 to 5 minutes, a 1 to 2% caustic step of 15 to 30 minutes at 70 to 85 °C, a rinse of 3 to 5 minutes and a final rinse.');

const cipPhases: PhaseDef[] = [
  {
    id: 'drain', name: 'Drain', kind: 'transfer', seconds: 60, takes: [{ buffer: 'residue', take: OUT.cleaningLoss }],
    does: 'Opens the route once the batch has left and lets what clings to the mixer and its line run down to the return pump.',
    basis: estimate('Estimate: 30 kg of a 10,000 kg batch stays on the walls, the agitator and the line.'),
  },
  {
    id: 'pre-rinse', name: 'Pre-rinse', kind: 'rinse', seconds: 300, steps: 5,
    takes: [{ buffer: 'cip-recovered', take: CIP.preRinse }, { buffer: 'hot-water', take: CIP.preRinseHeat }],
    does: 'Flushes the product out with the last clean\'s final-rinse water, warmed to about 40 °C, and sends it to the wastewater plant.',
    basis: cipSteps,
  },
  {
    id: 'caustic-wash', name: 'Caustic wash', kind: 'wash', seconds: 1200, steps: 10,
    takes: [{ buffer: 'tk-113', take: CIP.makeUpCaustic }, { buffer: 'pw-loop', take: CIP.makeUpWater }, { buffer: 'hot-water', take: CIP.causticHeat }],
    does: 'Circulates 1.5% caustic at 75 °C through the spray balls and back to its tank, making up what the step loses with fresh caustic and water.',
    basis: cipSteps,
  },
  {
    id: 'rinse', name: 'Rinse', kind: 'rinse', seconds: 300, steps: 5, takes: [{ buffer: 'pw-loop', take: CIP.rinse }],
    does: 'Rinses the caustic out with purified water, which goes to the wastewater plant.', basis: cipSteps,
  },
  {
    id: 'final-rinse', name: 'Final rinse', kind: 'rinse', seconds: 300, steps: 5, takes: [{ buffer: 'pw-loop', take: CIP.finalRinse }],
    does: 'Rinses with purified water until the return conductivity matches the supply, and keeps that water for the next pre-rinse.', basis: cipSteps,
  },
];

export const stations: StationDef[] = [
  {
    id: 'cip', name: 'CIP-501 cleaning skid', area: 'cleaning', kind: 'clean-in-place', cycleSeconds: cipPhases.reduce((sum, phase) => sum + phase.seconds, 0),
    does: 'Cleans the mixer and its transfer line after each batch has left, step by step, and hands the mixer back cleaned.',
    inputs: [
      { buffer: 'residue', take: OUT.cleaningLoss }, { buffer: 'cip-recovered', take: CIP.preRinse },
      { buffer: 'hot-water', take: CIP.preRinseHeat + CIP.causticHeat }, { buffer: 'tk-113', take: CIP.makeUpCaustic },
      { buffer: 'pw-loop', take: CIP.makeUpWater + CIP.rinse + CIP.finalRinse },
    ],
    output: { buffer: 'ww-eq', make: CIP_TO_WASTEWATER_KG, unitName: 'Rinse water' },
    also: [
      { name: 'Recovered final rinse', buffer: 'cip-recovered', quantity: CIP.finalRinse, unitName: 'Recovered rinse water' },
      { name: 'Cleaned mixer', buffer: 'mixer-clean', quantity: 1, unitName: 'M-321 cleaned and ready' },
    ],
    phases: cipPhases,
    power: drives(11.5, 'the 7.5 kW supply pump P-501 and the 4 kW return pump P-502'),
    equipment: [
      part('p-501', 'P-501 CIP supply pump', 'pump', 'A centrifugal pump fast enough that the lines see 1.5 m/s.', [['Rate', '20 m³/h'], ['Motor', '7.5 kW']]),
      part('p-502', 'P-502 CIP return pump', 'pump', 'Brings the solution back from the vessel\'s outlet.', [['Motor', '4 kW']]),
      part('tanks', 'Caustic, acid and recovered water tanks', 'vessel', 'Three 3 m³ tanks; the caustic stays in its tank between cleans.', [['Caustic', '1.5%'], ['Acid', '1%, used where scale is expected']]),
      part('heater', 'CIP plate heat exchanger', 'machine', 'Heats the solutions from the hot water circuit.'),
      part('at-501', 'AT-501 and AT-502 conductivity', 'sensor', 'Read the caustic strength on supply and the rinse\'s end on return.', [['1% caustic', 'about 40 mS/cm at 25 °C']]),
    ],
  },
  {
    id: 'wastewater', name: 'WW-601 wastewater plant', area: 'wastewater', kind: 'wastewater', cycleSeconds: 72,
    does: 'Evens out the rinse water\'s flow and strength, corrects its pH, floats out the solids and sends it to the sewer at 5 m³/h.',
    inputs: [{ buffer: 'ww-eq', take: WASTEWATER_KG_PER_CYCLE }],
    output: { buffer: 'sewer', make: WASTEWATER_KG_PER_CYCLE, unitName: 'Treated water', moves: true },
    power: drives(10, 'the mixers, dosing pumps and recycle pump, about 10 kW in all'),
    equipment: [
      part('ph', 'pH correction', 'machine', 'Doses acid or caustic until the outlet reads pH 6 to 9; outside it the discharge stops.'),
      part('daf', 'Dissolved air flotation unit', 'machine', 'Floats surfactant foam and solids off as sludge.', [['Rate', '5 m³/h (estimate)']]),
      part('ww-eq', 'Equalisation tank', 'vessel', 'Holds the rinse water until the pH correction and the flotation unit can take it; a high-high level switch closes its inlet.'),
    ],
  },
  {
    id: 'compressor', name: 'AC-701 air compressor', area: 'utilities', kind: 'compressor', cycleSeconds: 6,
    does: 'Makes dry, clean compressed air at 7.5 bar into the receiver for valves, cylinders, the air rinser and the palletiser\'s gripper.',
    inputs: [],
    output: { buffer: 'air', make: COMPRESSOR_L_PER_CYCLE, unitName: 'Compressed air' },
    power: drives(31.5, 'the 30 kW compressor and the 1.5 kW dryer'),
    equipment: [
      part('ac-701', 'AC-701 screw compressor', 'machine', 'An oil-injected rotary screw compressor.', [['Rate', '5 m³/min of free air at 7.5 bar'], ['Motor', '30 kW']]),
      part('ad-702', 'AD-702 refrigerated dryer', 'machine', 'Dries the air to a pressure dew point of +3 °C and filters it.', [['Class', 'ISO 8573-1 class 4 for water'], ['Power', '1.5 kW']]),
    ],
  },
  {
    id: 'chiller', name: 'CH-711 glycol chiller', area: 'utilities', kind: 'chiller', cycleSeconds: 60,
    does: 'Chills 30% propylene glycol to 5 °C for the reactor\'s jacket during neutralisation and the mixer\'s before the minors go in.',
    inputs: [],
    output: { buffer: 'glycol', make: CHILLER_KWH_PER_MINUTE, unitName: 'Cooling' },
    power: drives(55, 'the chiller\'s compressors, fans and glycol pumps, about 55 kW'),
    equipment: [
      part('ch-711', 'CH-711 air-cooled chiller', 'machine', 'Refrigerant compressors, a condenser with fans and an evaporator on the glycol.', [['Cooling', '150 kW at 5 °C glycol'], ['Power', 'about 55 kW']]),
      part('glycol-pumps', 'Glycol pumps', 'pump', 'Circulate glycol through the buffer tank and the jackets.'),
    ],
  },
  {
    id: 'hot-water-generator', name: 'HW-721 hot water generator', area: 'utilities', kind: 'hot-water', cycleSeconds: 60,
    does: 'Heats water to 85 °C for the CIP solutions through the plate heat exchanger E-722, and a tempered 55 °C circuit for the mixer\'s jacket.',
    inputs: [{ buffer: 'gas', take: HEATER_KWH_PER_MINUTE / HEATER_EFFICIENCY }],
    output: { buffer: 'hot-water', make: HEATER_KWH_PER_MINUTE, unitName: 'Heat' },
    power: drives(3, 'the circulating pumps, 3 kW'),
    equipment: [
      part('hw-721', 'HW-721 hot water boiler', 'machine', 'A gas-fired packaged boiler.', [['Output', '300 kW'], ['Efficiency', '90% (estimate)']]),
      part('e-722', 'E-722 plate heat exchanger', 'machine', 'Keeps the hot water circuit apart from the CIP and sanitisation circuits.'),
      part('tv-723', 'TV-723 tempering valve', 'tool', 'Blends the tempered circuit down to 55 °C; an independent switch closes it at 60 °C.'),
    ],
  },
];
