/* Whether a parallel key and a retaining ring take the load stated across them, at the project's required
 * safety factor. A key is judged by its shear and by the pressure on the two keyseats, a ring by the
 * capacities DIN 471 and DIN 472 publish for the ring and for its groove. Everything is judged against yield, or
 * against the standard's figure. Fatigue, shock and the shaft's own strength in torsion and bending are
 * not counted. See docs/shafts.md. */
import type { CheckEntry, CheckFigure } from '../checks/types';
import type { Span } from '../kernel/types';
import type { KeyCheck, KeyReference, PartDocument, RingCheck } from '../precision/documents';
import { materialOptions } from '../precision/massProperties';
import { printMaterial } from '../precision/printing';
import { joinSpans } from '../precision/shaftSeat';
import type { Units } from '../units/units';
import { bearingLengthMm, grooveYieldMpa, keySeat, keyYieldMpa, ringSize, ringStandardNames, shearYield, type KeyPlace, type RingStandard } from './shaftStandards';

export const KEY_SOURCE = 'Key shear and keyseat bearing against yield, shear yield 0.577 of tensile (von Mises)';
export const ringSourceText = (standard: RingStandard): string => `${ringStandardNames[standard]} load capacities of the ring and its groove`;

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
/** A limit of the design, and what is asked of it with the safety factor on, in the same measure. `load` is
 * what this limit takes, where it is not the load the others do. */
export interface Limit { name: string; limit: number; note: string; load?: number }

/** The verdict on a load against its limits. `missing` names a limit that could not be worked out. */
export function judge(units: Units, quantity: 'force' | 'torque', common: number, factor: number, limits: Limit[], missing: string | null, words: { holds: string; fails: string }): Judgement {
  const text = (value: number) => units.text(quantity, value);
  const taken = (item: Limit) => item.load ?? common;
  const share = (item: Limit) => item.limit > 0 ? taken(item) / item.limit : Infinity;
  const rows: CheckFigure[] = limits.map(item => ({
    name: item.name, takes: text(taken(item) * factor), limit: text(item.limit), share: share(item) * factor, note: item.note,
  }));
  const figures = { caption: `With the safety factor of ${factorText(factor)}, what each takes against what it can take`, rows };
  const weakest = limits.reduce((best, item) => share(item) > share(best) ? item : best);
  const load = taken(weakest);
  const against = `${weakest.name.toLowerCase()} takes ${text(weakest.limit)} against ${text(load)}`;
  if (load > weakest.limit * (1 + TOLERANCE)) return { state: 'fail', why: `${words.fails}: ${against}.`, figures };
  if (load * factor > weakest.limit * (1 + TOLERANCE)) {
    return { state: 'fail', why: `Inside the safety factor of ${factorText(factor)}: ${against}, only ${times(weakest.limit, load)}.`, figures };
  }
  if (missing) return { state: 'not-checked', why: missing, figures };
  return { state: 'pass', why: `${words.holds}: ${against}, ${times(weakest.limit, load)}.`, figures };
}

export interface KeyInput extends KeyPlace {
  units: Units;
  factor: number;
  diameterMm: number;
  reference: KeyReference;
  check: KeyCheck;
  /** The part the keyway is cut in. */
  own: Strength | undefined;
}

/** A key under its stated torque. `diameterMm`, `material` and `internal` are of the round face it was cut in. */
export function judgeKey({ units, factor, diameterMm, material, atMm, internal, reference, check, own }: KeyInput): Judgement | undefined {
  if (!check.torqueNm) return undefined;
  const seat = keySeat(reference.standard, diameterMm);
  if (!seat) return undefined;
  const length = bearingLengthMm(reference, seat.widthMm, { internal, atMm, material });
  const ownName = internal ? 'hub' : 'shaft';
  if (length <= 0) return { state: 'fail', why: `The key has no straight length on this ${ownName} to carry load.`, fix: 'Make the key longer, or use square ends (form B).' };
  const keyMpa = check.keyStrengthMpa ?? keyYieldMpa(reference.grade, seat.heightMm);
  const partMpa: Strength | undefined = check.strengthMpa !== undefined ? { mpa: check.strengthMpa, from: 'as stated' } : own;
  const mating = check.matingStrengthMpa;
  const [shaft, hub] = internal ? [mating === undefined ? undefined : { mpa: mating, from: 'as stated' }, partMpa] : [partMpa, mating === undefined ? undefined : { mpa: mating, from: 'as stated' }];
  // A force at the shaft's surface, as the torque it makes, in N·m.
  const torque = (forceN: number) => forceN * diameterMm / 2000;
  const mpa = (value: number) => units.text('stress', value);
  const long = units.text('length', length);
  const limits: Limit[] = [{ name: 'Key shear', limit: torque(shearYield.share * keyMpa * seat.widthMm * length), note: `${long} of key${internal ? '' : ', all of it in the hub'}, ${mpa(keyMpa)} yield` }];
  for (const [name, contact, strength] of [['Shaft keyseat bearing', seat.shaftContactMm, shaft], ['Hub keyseat bearing', seat.hubContactMm, hub]] as const) {
    if (!strength) continue;
    limits.push({
      name, limit: torque(Math.max(0, contact) * length * Math.min(keyMpa, strength.mpa)),
      note: keyMpa < strength.mpa ? `The key yields first, at ${mpa(keyMpa)}` : `${strength.from}, ${mpa(strength.mpa)} yield`,
    });
  }
  const surfaceMm = material.reduce((sum, span) => sum + span.toMm - span.fromMm, 0);
  const missing = partMpa ? null : `This ${ownName} has no yield strength, so the bearing on its keyseat is not judged. Give the part a material, or state its strength.`;
  const result = judge(units, 'torque', check.torqueNm, factor, limits, missing, { holds: 'The key holds', fails: 'The key fails' });
  return {
    ...result,
    ...result.state === 'fail' && { fix: `Use a longer ${length < surfaceMm - 1e-6 ? 'key' : ownName}, a larger shaft, a stronger material, or lower the torque.` },
    ...result.state === 'pass' && mating === undefined && { caution: `The ${internal ? 'shaft' : 'hub'} is not checked: state its yield strength.` },
  };
}

export interface RingInput {
  units: Units;
  factor: number;
  diameterMm: number;
  /** Where the round face is along the shaft, and how far from one end of it the groove starts. */
  material: Span[];
  atMm: number;
  check: RingCheck | undefined;
  own: Strength | undefined;
  /** DIN 472 for a ring in a bore; DIN 471, round a shaft, where not said. */
  standard?: RingStandard;
}

/** A retaining ring: its edge margin on both sides always, and its capacity where an axial load is stated. */
export function judgeRing({ units, factor, diameterMm, material, atMm, check, own, standard = 'din471' }: RingInput): Judgement | undefined {
  const ring = ringSize(diameterMm, standard), bore = standard === 'din472', round = bore ? 'bore' : 'shaft';
  if (!ring) return undefined;
  const toMm = atMm + ring.grooveWidthMm;
  const lands = joinSpans([...material, { fromMm: atMm, toMm }]);
  const land = lands.findIndex(span => atMm <= span.toMm);
  const before = atMm - lands[land].fromMm, after = lands[land].toMm - toMm, marginMm = Math.min(before, after);
  const edge = land === (before <= after ? 0 : lands.length - 1) ? 'end' : `next gap in the ${round}`;
  const close = marginMm < ring.edgeMarginMm - 1e-6
    ? `The groove is ${units.text('length', marginMm)} from the ${edge}: ${ringStandardNames[standard]} asks for at least ${units.text('length', ring.edgeMarginMm)}.` : null;
  const marginFix = `Move the groove to at least ${units.text('length', ring.edgeMarginMm)} from both ends and from any gap or other groove.`;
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
  const missing = strength ? null : `This ${bore ? 'part' : 'shaft'} has no yield strength, so its groove is not judged. Give the part a material, or state its strength.`;
  const result = judge(units, 'force', check.axialN, factor, limits, missing, { holds: 'The ring holds', fails: 'The ring or its groove fails' });
  return {
    ...result,
    ...close && { state: 'fail' as const, why: [close, result.state === 'fail' ? result.why : ''].filter(Boolean).join(' ') },
    ...(close || result.state === 'fail') && { fix: close ? marginFix : `Use a larger ${round} or a stronger material, give the abutment a sharp edge, or lower the load.` },
  };
}
