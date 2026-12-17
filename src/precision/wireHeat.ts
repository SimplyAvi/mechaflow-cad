/* How warm a wire runs, and whether the part it goes through can take it.
 *
 * An ESTIMATE, not a thermal simulation. The temperature of a wire follows from the published ampacity
 * of its gauge (`wireRatings.ts`): the table gives the current at which a wire in a cable of up to three reaches
 * its insulation's temperature rating in 40 degrees C air, heat made in the wire goes with the square of the
 * current, and so a smaller current warms it by that share of the rated rise. That is the usual first-order
 * approximation, the one ampacities are derated for ambient temperature with. The table is for no more than
 * three wires carrying current in a cable; more are allowed less by the factor the same page prints.
 *
 * Where the wire meets a part, its heat limit is that of the part's material: the catalog's heat
 * deflection temperature for a plastic, the service temperature for a metal. The wire is kept
 * `HEAT_MARGIN_C` under it, because the table is a starting point. A wire that is too warm is given a
 * larger opening, sized so the air between the bundle and the wall carries the drop (conduction
 * through still air, which ignores the air moving and is on the safe side), or a sleeve or grommet
 * rated for the wire's temperature. Every figure comes with its working.
 *
 * Nothing here knows about the screen: each function takes the units to write its steps in. */

import materials from '../../schema/materials.json';
import type { Units } from '../units/units';
import { resolvePart, type AssemblyDocument } from './documents';
import { bundleDiameterMm } from './routing';
import { OPENING_CLEARANCE_MM } from './wireFit';
import { holeDiameterMm, noAllowance, type PassageAllowance } from './wirePassage';
import { cableRuns, type CableRun } from './wiring';
import {
  DEFAULT_INSULATION_C, RATING_AMBIENT_C, bundleFactor, constants, constantSources, ratedGauges, ratingSource, wireRating,
} from './wireRatings';

/** How far under a material's limit a wire is kept. The table's own page says its figures are a starting point; this is that allowance, in degrees. */
export const HEAT_MARGIN_C = 10;
/** What the table's ampacities are for, and so what the surroundings of a wire are taken to be. */
export const AMBIENT_C = RATING_AMBIENT_C;

/** One wire of a cable: what it is and what it carries. A current of null is one nobody has entered. */
export interface WireLoad { netId: string; name: string; gaugeAwg: number; insulationC: number; currentA: number | null }

/** Bare copper of an AWG conductor, in millimetres. */
export const copperDiameterMm = (awg: number): number => 0.127 * 92 ** ((36 - awg) / 39);
const copperAreaMm2 = (awg: number): number => Math.PI / 4 * copperDiameterMm(awg) ** 2;
/** Ohms a metre of this gauge has at a temperature. */
export const resistancePerM = (awg: number, tempC: number): number =>
  constants.copperResistivity20C * (1 + constants.copperTemperatureCoefficient * (tempC - 20)) / (copperAreaMm2(awg) * 1e-6);

export type WireHeat =
  | { state: 'unknown'; load: WireLoad; why: string }
  | {
    state: 'known'; load: WireLoad & { currentA: number };
    /** What the table says it carries alone, and with its neighbours. */
    ratedA: number; allowedA: number;
    tempC: number; riseC: number;
    /** Watts a metre of it makes at this temperature. */
    heatWPerM: number;
    /** More than the table allows: the wire is hotter than its insulation is rated for. */
    overRating: boolean;
  };

export interface RunHeat {
  wires: WireHeat[];
  /** Wires of the run carrying current, and what the table's ampacity is multiplied by for them. */
  carrying: number;
  factor: number;
  /** The warmest wire, and the heat the wires with a known current make together. */
  hottest: Extract<WireHeat, { state: 'known' }> | null;
  heatWPerM: number;
  bundleMm: number;
}

/** How warm each wire of a run gets, from what it carries. */
export function heatOfRun(loads: WireLoad[]): RunHeat {
  const carrying = loads.filter(load => load.currentA !== null && load.currentA > 0).length;
  const factor = bundleFactor(carrying);
  const wires = loads.map((load): WireHeat => {
    if (load.currentA === null) return { state: 'unknown', load, why: `No current is entered for ${load.name}.` };
    const ratedA = wireRating(load.gaugeAwg, load.insulationC);
    if (ratedA === null) {
      return { state: 'unknown', load, why: `${load.name} is ${load.gaugeAwg} AWG, and the ampacity table has no ${load.insulationC} °C rating for that gauge (it lists ${ratedGauges.at(-1)} to ${ratedGauges[0]} AWG).` };
    }
    const allowedA = ratedA * factor;
    const riseC = (load.insulationC - AMBIENT_C) * (load.currentA / allowedA) ** 2;
    const tempC = AMBIENT_C + riseC;
    const heatWPerM = load.currentA ** 2 * resistancePerM(load.gaugeAwg, tempC);
    return { state: 'known', load: { ...load, currentA: load.currentA }, ratedA, allowedA, tempC, riseC, heatWPerM, overRating: load.currentA > allowedA + 1e-9 };
  });
  const known = wires.filter((wire): wire is Extract<WireHeat, { state: 'known' }> => wire.state === 'known');
  const hottest = known.reduce<typeof known[number] | null>((best, wire) => !best || wire.tempC > best.tempC ? wire : best, null);
  return {
    wires, carrying, factor, hottest,
    heatWPerM: known.reduce((sum, wire) => sum + wire.heatWPerM, 0),
    bundleMm: bundleDiameterMm(loads.map(load => load.gaugeAwg)),
  };
}

/* The part's side. */

export interface HeatLimit {
  materialId: string;
  name: string;
  limitC: number;
  /** What the catalog calls the figure. */
  kind: 'heat deflection temperature' | 'service temperature limit';
}

/** The temperature a part's material should not be taken to, from the catalog: a plastic's heat deflection temperature, else a metal's service limit. Null where the catalog gives neither. */
export function heatLimitOf(materialId: string | null | undefined): HeatLimit | null {
  const found = materials.find(item => item.materialId === materialId);
  if (!found) return null;
  if (found.heatDeflectionTempC) return { materialId: found.materialId, name: found.name, limitC: found.heatDeflectionTempC, kind: 'heat deflection temperature' };
  if (found.maxServiceTempC) return { materialId: found.materialId, name: found.name, limitC: found.maxServiceTempC, kind: 'service temperature limit' };
  return null;
}

/** How a warm run stands against one material it goes through. */
export interface HeatJudgement {
  state: 'pass' | 'fail';
  tempC: number;
  limitC: number;
  /** The warmest the wire may be: the limit less the margin. */
  allowedC: number;
  /** How far over the allowed temperature the wire is, or under (negative). */
  overC: number;
  /** The still-air opening the drop needs, before it is sized as a hole is, in millimetres; null where the wire is cool enough without one. */
  airOpeningMm: number | null;
  /** The hole that gives it, sized where a proposed hole is (`holeDiameterMm`: the cable, the clearance, and what the heat asks for beyond that); null where none is wanted. */
  openingMm: number | null;
  /** The room the heat asks of an opening beyond the cable and the standing clearance. */
  allowance: PassageAllowance;
  /** A sleeve or grommet must be rated for at least this, or null where none is wanted. */
  sleeveC: number | null;
  /** Whether the part's own opening already takes it. */
  openingFits: boolean;
}

/** The opening that lets still air carry the wire's heat down to `allowedC`: radial conduction across the gap, the bundle's diameter times e to the power of 2 pi k times the drop over the heat made a metre. */
export function openingForHeat({ bundleMm, heatWPerM, tempC, allowedC }: { bundleMm: number; heatWPerM: number; tempC: number; allowedC: number }): number | null {
  const drop = tempC - allowedC;
  if (drop <= 0) return null;
  if (heatWPerM <= 0) return null;
  const diameter = bundleMm * Math.exp(2 * Math.PI * constants.airConductivity * drop / heatWPerM);
  return Number.isFinite(diameter) ? diameter : null;
}

/** A run's heat against a material, and against the opening the part has there (null where there is none yet). */
export function judgeHeat(run: RunHeat, limit: HeatLimit, opening: { diameterMm: number } | null): HeatJudgement | null {
  const wire = run.hottest;
  if (!wire) return null;
  const allowedC = limit.limitC - HEAT_MARGIN_C;
  const overC = wire.tempC - allowedC;
  const warm = overC > 0;
  const airOpeningMm = warm ? openingForHeat({ bundleMm: run.bundleMm, heatWPerM: run.heatWPerM, tempC: wire.tempC, allowedC }) : null;
  // One place sizes an opening for a cable: the hole a review proposes. The heat only says how much more room it asks for.
  const allowance: PassageAllowance = airOpeningMm === null ? noAllowance : {
    extraMm: Math.max(0, airOpeningMm - run.bundleMm - OPENING_CLEARANCE_MM),
    why: `A ${wire.load.name} wire is estimated at ${Number(wire.tempC.toFixed(1))} °C against ${Number(allowedC.toFixed(1))} °C that ${limit.name} may be taken to, so it asks for an opening at least ${Number(airOpeningMm.toFixed(2))} mm across (an estimate).`,
  };
  const openingMm = airOpeningMm === null ? null : holeDiameterMm(run.bundleMm, 0, 0, allowance);
  const openingFits = !warm || (opening !== null && openingMm !== null && opening.diameterMm >= openingMm);
  return {
    state: openingFits ? 'pass' : 'fail',
    tempC: wire.tempC, limitC: limit.limitC, allowedC, overC, airOpeningMm, openingMm, allowance,
    sleeveC: warm ? Math.ceil(wire.tempC) : null, openingFits,
  };
}

/* The working, in the words of the screen's units. */

const amps = (units: Units, value: number): string => units.text('current', value, { digits: 3 });
const celsius = (units: Units, value: number): string => units.text('temperature', value, { digits: 3 });
const rise = (units: Units, value: number): string => units.text('temperatureRise', value, { digits: 3 });
const mm = (units: Units, value: number): string => units.text('length', value, { digits: 3 });
const number = (value: number, digits = 3): string => String(Number(value.toPrecision(digits)));

/** How the warmest wire's temperature was worked out, one step each. */
export function wireSteps(run: RunHeat, units: Units): string[] {
  const wire = run.hottest;
  if (!wire) return [];
  const { load } = wire;
  const steps = [
    `${load.name} is ${load.gaugeAwg} AWG with ${load.insulationC} °C insulation, carrying ${amps(units, load.currentA)}. The published table (${ratingSource.publisher}) gives that wire ${amps(units, wire.ratedA)} in a cable in ${celsius(units, AMBIENT_C)} air, which brings it to ${celsius(units, load.insulationC)}.`,
    run.factor < 1
      ? `${run.carrying} wires of this cable carry current, so the table's factor of ${run.factor} applies: ${amps(units, wire.ratedA)} × ${run.factor} = ${amps(units, wire.allowedA)} allowed.`
      : `${run.carrying} wire${run.carrying === 1 ? '' : 's'} of this cable carry${run.carrying === 1 ? 'es' : ''} current, no more than three, so the table's figure stands: ${amps(units, wire.allowedA)} allowed.`,
    `The heat a wire makes goes with the square of the current, so it is warmed by that share of the rated rise: (${rise(units, load.insulationC - AMBIENT_C)}) × (${number(load.currentA)} A ÷ ${number(wire.allowedA)} A)² = ${rise(units, wire.riseC)}.`,
    `Its temperature is ${celsius(units, AMBIENT_C)} + ${rise(units, wire.riseC)} = ${celsius(units, wire.tempC)}. This is an estimate, not a thermal simulation.`,
  ];
  if (wire.overRating) steps.push(`${amps(units, load.currentA)} is over the ${amps(units, wire.allowedA)} the table allows, so the wire is hotter than the ${celsius(units, load.insulationC)} its insulation is rated for.`);
  return steps;
}

/** The wires of a cable run as they are loaded: what each is and what it carries. */
export const loadsOf = (run: CableRun): WireLoad[] => run.conductors.map(({ net }) => ({
  netId: net.id, name: net.name, gaugeAwg: net.gaugeAwg, insulationC: net.insulationC ?? DEFAULT_INSULATION_C, currentA: net.currentA ?? null,
}));

/** How warm a cable run's wires get. */
export const heatOfCable = (run: CableRun): RunHeat => heatOfRun(loadsOf(run));

/** The room a heat asks of an opening a cable run goes through in one part, for a hole or groove proposed there to be sized with.
 * No room (and no word of heat) where no current is entered, the part has no material limit, or the wire runs cool enough. */
export function heatAllowance(assembly: AssemblyDocument, runKey: string, instanceId: string, units: Units): PassageAllowance {
  const run = cableRuns(assembly).find(item => item.key === runKey);
  const instance = assembly.instances.find(item => item.id === instanceId);
  if (!run || !instance) return noAllowance;
  const heat = heatOfCable(run);
  const limit = heatLimitOf(resolvePart(assembly, instance.reference).material?.materialId);
  const judgement = limit && heat.hottest ? judgeHeat(heat, limit, null) : null;
  if (!limit || !judgement || !heat.hottest) return noAllowance;
  const wire = heat.hottest;
  if (judgement.airOpeningMm === null) {
    return { extraMm: 0, why: `Wire heat was looked at: ${wire.load.name} is estimated at ${celsius(units, wire.tempC)}, ${rise(units, -judgement.overC)} under the ${celsius(units, judgement.allowedC)} that ${limit.name} may be taken to, so the opening needs no more room for it. An estimate, not a thermal simulation.` };
  }
  return { ...judgement.allowance, why: `${units.prose(judgement.allowance.why!)} Or put a sleeve or grommet rated for at least ${celsius(units, judgement.sleeveC!)} in the opening. An estimate, not a thermal simulation.` };
}

/** How a run stands against one material, one step each: the limit, the margin, and the opening or sleeve that would do. */
export function materialSteps(run: RunHeat, limit: HeatLimit, judgement: HeatJudgement, opening: { diameterMm: number } | null, units: Units): string[] {
  const wire = run.hottest!;
  const steps = [
    `${limit.name} has a ${limit.kind} of ${celsius(units, limit.limitC)} in the catalog. The wire is kept ${rise(units, HEAT_MARGIN_C)} under it, because the table is a starting point: ${celsius(units, judgement.allowedC)}.`,
    judgement.overC > 0
      ? `The wire is estimated at ${celsius(units, wire.tempC)}, ${rise(units, judgement.overC)} over that.`
      : `The wire is estimated at ${celsius(units, wire.tempC)}, ${rise(units, -judgement.overC)} under that.`,
  ];
  if (judgement.overC <= 0) return steps;
  const resistance = resistancePerM(wire.load.gaugeAwg, wire.tempC);
  steps.push(
    `The wires of this cable make ${number(run.heatWPerM)} W in each metre (current² × the resistance of copper, ${number(resistance, 3)} Ω a metre for ${wire.load.gaugeAwg} AWG at ${celsius(units, wire.tempC)}).`,
  );
  if (judgement.openingMm !== null && judgement.airOpeningMm !== null) {
    const ratio = judgement.airOpeningMm / run.bundleMm;
    steps.push(
      `Still air across a gap lowers the temperature by 2π × k × (drop) ÷ (heat a metre), with k = ${constants.airConductivity} W/(m·K) for air. For a drop of ${rise(units, judgement.overC)} ${units.system === 'metric' ? '' : ` (the formula takes it as ${number(judgement.overC)} K)`}: ln(opening ÷ cable) = 2π × ${constants.airConductivity} × ${number(judgement.overC)} ÷ ${number(run.heatWPerM)} = ${number(Math.log(ratio))}.`,
      `So the opening must be ${number(ratio)} times the ${mm(units, run.bundleMm)} cable: ${mm(units, judgement.airOpeningMm)}. This takes the wall to carry the heat away, so treat it as a minimum.`,
      `A hole for a cable is sized in one place, where a hole is proposed for it: the cable, ${mm(units, OPENING_CLEARANCE_MM)} of clearance, and ${mm(units, judgement.allowance.extraMm)} more for the heat, rounded up to ${mm(units, judgement.openingMm)}.`,
    );
    if (opening) steps.push(`The opening there is ${mm(units, opening.diameterMm)}${judgement.openingFits ? ', wide enough.' : ', too narrow.'}`);
  }
  steps.push(`Or put a sleeve or grommet in the opening, rated for at least ${celsius(units, judgement.sleeveC!)}, the wire's temperature, so the plastic does not touch it.`);
  return steps;
}

/** Where the figures come from, short enough to sit over the working. */
export const workingSource = (): string => `Estimate from the ${ratingSource.publisher.split(',')[0]} ampacity table. Not a thermal simulation.`;

/** The full citations, the last step of the working. */
export const sourceSteps = (): string[] => [
  `Sources: the ampacity table is ${ratingSource.title}, ${ratingSource.publisher}, ${ratingSource.url}, read ${ratingSource.retrieved}. Copper: ${constantSources.copper}. Air: ${constantSources.air}. Wire size: ${constantSources.gauge}.`,
];
