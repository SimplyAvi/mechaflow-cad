/* Whether a parallel key and a retaining ring take the load stated across them, at the project's required
 * safety factor. A key is judged by its shear and by the pressure on the two keyseats, a ring by the
 * capacities DIN 471 publishes for the ring and for its groove. Everything is judged against yield, or
 * against the standard's figure. Fatigue, shock and the shaft's own strength in torsion and bending are
 * not counted. See docs/shafts.md. */
import type { CheckEntry, CheckFigure } from '../checks/types';
import type { KeyCheck, KeyReference, PartDocument, RingCheck } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import { printMaterial } from '../precision/printing';
import type { Units } from '../units/units';
import { bearingLengthMm, grooveYieldMpa, keySeat, keyYieldMpa, ringSize, shearYield } from './shaftStandards';

export const KEY_SOURCE = 'Key shear and keyseat bearing against yield, shear yield 0.577 of tensile (von Mises)';
export const RING_SOURCE = 'DIN 471 load capacities of the ring and its groove';

/** A strength the check rests on, and where it came from. */
export interface Strength { mpa: number; from: string }

/** The yield strength of a part's material. A printed part is taken across its layers, its weaker way. */
export function partYield(part: PartDocument): Strength | undefined {
  const printed = printMaterial(part);
  if (printed) return { mpa: printed.acrossLayers.strengthMpa, from: `${printed.name}, printed, across the layers` };
  const material = materialOptions.find(item => item.materialId === part.material?.materialId);
  return material?.yieldStrengthMpa ? { mpa: material.yieldStrengthMpa, from: material.name } : undefined;
}

export interface Judgement {
  state: 'pass' | 'fail' | 'not-checked';
  why: string;
  caution?: string;
  fix?: string;
  figures?: CheckEntry['figures'];
}

const factorText = (factor: number) => Number(factor.toFixed(2)).toString();
const times = (limit: number, load: number) => `${(Math.floor(limit / load * 10 + 1e-9) / 10).toLocaleString('en-US')} times the load`;
const TOLERANCE = 1e-9;
/** A limit of the design, and what is asked of it with the safety factor on, in the same measure. */
interface Limit { name: string; limit: number; note: string }

/** The verdict on a load against its limits. `missing` names a limit that could not be worked out. */
function judge(units: Units, quantity: 'force' | 'torque', load: number, factor: number, limits: Limit[], missing: string | null, words: { load: string; holds: string; fails: string }): Judgement {
  const text = (value: number) => units.text(quantity, value);
  const rows: CheckFigure[] = limits.map(item => ({
    name: item.name, takes: text(load * factor), limit: text(item.limit), share: item.limit > 0 ? load * factor / item.limit : Infinity, note: item.note,
  }));
  const figures = { caption: `With the safety factor of ${factorText(factor)}, what each takes against what it can take`, rows };
  const weakest = limits.reduce((best, item) => item.limit < best.limit ? item : best);
  const against = `${weakest.name.toLowerCase()} takes ${text(weakest.limit)} against ${text(load)}`;
  if (load > weakest.limit * (1 + TOLERANCE)) return { state: 'fail', why: `${words.fails}: ${against}.`, figures };
  if (load * factor > weakest.limit * (1 + TOLERANCE)) {
    return { state: 'fail', why: `Inside the safety factor of ${factorText(factor)}: ${against}, only ${times(weakest.limit, load)}.`, figures };
  }
  if (missing) return { state: 'not-checked', why: missing, figures };
  return { state: 'pass', why: `${words.holds}: ${against}, ${times(weakest.limit, load)}.`, figures };
}

export interface KeyInput {
  units: Units;
  factor: number;
  diameterMm: number;
  surfaceLengthMm: number;
  internal: boolean;
  reference: KeyReference;
  check: KeyCheck;
  /** The part the keyway is cut in. */
  own: Strength | undefined;
}

/** A key under its stated torque. `diameterMm`, `surfaceLengthMm` and `internal` are of the round face it was cut in. */
export function judgeKey({ units, factor, diameterMm, surfaceLengthMm, internal, reference, check, own }: KeyInput): Judgement | undefined {
  if (!check.torqueNm) return undefined;
  const seat = keySeat(reference.standard, diameterMm);
  if (!seat) return undefined;
  const length = bearingLengthMm(reference, seat.widthMm, surfaceLengthMm);
  if (length <= 0) return { state: 'fail', why: 'The key has no straight length to carry load.', fix: 'Make the key longer, or use square ends (form B).' };
  const keyMpa = check.keyStrengthMpa ?? keyYieldMpa(reference.grade, seat.heightMm);
  const partMpa: Strength | undefined = check.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'as stated' } : own;
  const mating = check.matingStrengthMpa;
  const [shaft, hub] = internal ? [mating === undefined ? undefined : { mpa: mating, from: 'as stated' }, partMpa] : [partMpa, mating === undefined ? undefined : { mpa: mating, from: 'as stated' }];
  // A force at the shaft's surface, as the torque it makes, in N·m.
  const torque = (forceN: number) => forceN * diameterMm / 2000;
  const mpa = (value: number) => units.text('stress', value);
  const long = units.text('length', length);
  const limits: Limit[] = [{ name: 'Key shear', limit: torque(shearYield.share * keyMpa * seat.widthMm * length), note: `${long} of key, ${mpa(keyMpa)} yield` }];
  for (const [name, contact, strength] of [['Shaft keyseat bearing', seat.shaftContactMm, shaft], ['Hub keyseat bearing', seat.hubContactMm, hub]] as const) {
    if (!strength) continue;
    limits.push({
      name, limit: torque(Math.max(0, contact) * length * Math.min(keyMpa, strength.mpa)),
      note: keyMpa < strength.mpa ? `The key yields first, at ${mpa(keyMpa)}` : `${strength.from}, ${mpa(strength.mpa)} yield`,
    });
  }
  const ownName = internal ? 'hub' : 'shaft';
  const missing = partMpa ? null : `This ${ownName} has no yield strength, so the bearing on its keyseat is not judged. Give the part a material, or state its strength.`;
  const result = judge(units, 'torque', check.torqueNm, factor, limits, missing, { load: 'torque', holds: 'The key holds', fails: 'The key fails' });
  return {
    ...result,
    ...result.state === 'fail' && { fix: `Use a longer ${length < surfaceLengthMm ? 'key' : ownName}, a larger shaft, a stronger material, or lower the torque.` },
    ...result.state === 'pass' && mating === undefined && { caution: `The ${internal ? 'shaft' : 'hub'} is not checked: state its yield strength.` },
  };
}

export interface RingInput {
  units: Units;
  factor: number;
  diameterMm: number;
  /** The length of the round face, and how far from one end of it the groove starts. */
  surfaceLengthMm: number;
  atMm: number;
  check: RingCheck | undefined;
  own: Strength | undefined;
}

/** A retaining ring: its edge margin at both ends always, and its capacity where an axial load is stated. */
export function judgeRing({ units, factor, diameterMm, surfaceLengthMm, atMm, check, own }: RingInput): Judgement | undefined {
  const ring = ringSize(diameterMm);
  if (!ring) return undefined;
  const marginMm = Math.max(0, Math.min(atMm, surfaceLengthMm - atMm - ring.grooveWidthMm));
  const close = marginMm < ring.edgeMarginMm - 1e-6
    ? `The groove is ${units.text('length', marginMm)} from the end: DIN 471 asks for at least ${units.text('length', ring.edgeMarginMm)}.` : null;
  const marginFix = `Move the groove to at least ${units.text('length', ring.edgeMarginMm)} from both ends.`;
  if (!check?.axialN) return close ? { state: 'fail', why: close, fix: marginFix } : undefined;
  const strength: Strength | undefined = check.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'as stated' } : own;
  const chamfered = check.abutment === 'chamfered';
  const limits: Limit[] = [{
    name: 'Ring', limit: chamfered ? ring.ringLoadChamferedN : ring.ringLoadN,
    note: chamfered ? `Against a chamfer or radius of up to ${units.text('length', ring.chamferMm)}` : 'Against a sharp-edged face',
  }];
  if (strength) {
    limits.push({
      name: 'Groove', limit: ring.grooveLoadN * strength.mpa / grooveYieldMpa,
      note: `${strength.from}, ${units.text('stress', strength.mpa)} yield`,
    });
  }
  const missing = strength ? null : 'This shaft has no yield strength, so its groove is not judged. Give the part a material, or state its strength.';
  const result = judge(units, 'force', check.axialN, factor, limits, missing, { load: 'axial load', holds: 'The ring holds', fails: 'The ring or its groove fails' });
  return {
    ...result,
    ...close && { state: 'fail' as const, why: [close, result.state === 'fail' ? result.why : ''].filter(Boolean).join(' ') },
    ...(close || result.state === 'fail') && { fix: close ? marginFix : 'Use a larger shaft or a stronger material, give the abutment a sharp edge, or lower the load.' },
  };
}
