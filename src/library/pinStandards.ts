/* Dowel pins (ISO 8734, ISO 2338) and clevis pins (ISO 2341): what a referenced size means. A hole
 * or a fastener feature stores only the reference; the sizes it comes in, the hole it wants, how
 * tightly it goes in and what it shears at all come from the cited table that the screws are in.
 * `standards.ts` hands a pin reference to this file. See docs/standard-parts.md. */
import data from '../../data/standard-components.seed.json';
import type { PinFit, PinGrade, PinReference, PinType } from '../precision/documents';

export interface PinTypeInfo {
  label: string;
  standard: string;
  sourceId: string;
  grades: PinGrade[];
  fits: PinFit[];
  /** The tolerance class of the pin's diameter. */
  tolerance: 'm6' | 'h11';
}
type TypeData = PinTypeInfo & {
  lengthRangeMm: Record<string, number[]>;
  /** Lengths of the series this standard leaves out. */
  withoutLengthsMm?: number[];
  headMm?: Record<string, number[]>;
  splitPinMm?: Record<string, number[]>;
};
interface GradeInfo { label: string; shearMpa?: number; tensileMpa?: number; basis: string; sourceIds: string[] }

const pins = data.pins;
const types = pins.types as unknown as Record<PinType, TypeData>;
export const pinTypes = pins.types as unknown as Record<PinType, PinTypeInfo>;
export const pinTypeIds = Object.keys(pins.types) as PinType[];
export const pinGrades = pins.grades as unknown as Record<PinGrade, GradeInfo>;
/** The sizes the standard-parts browser lists. Every other size in the table is reached by its reference. */
export const listedPins = pins.listed as Record<PinType, string[]>;

export const pinDiameters = (type: PinType): number[] => Object.keys(types[type].lengthRangeMm).map(Number).sort((a, b) => a - b);
export function pinLengths(type: PinType, diameterMm: number): number[] {
  const range = types[type]?.lengthRangeMm[String(diameterMm)];
  if (!range) return [];
  const [least, most] = range, without = types[type].withoutLengthsMm ?? [];
  return pins.lengthsMm.filter(length => length >= least && length <= most && !without.includes(length));
}

export const pinTypeName = (type: PinType): string => types[type].label.toLowerCase();
/** A pin's steel as a sentence names it: "hardened steel", "A1 stainless". */
export const pinGradeName = (grade: PinGrade): string => grade === 'A1' ? pinGrades[grade].label : pinGrades[grade].label.toLowerCase();
const gradeText = (grade: PinGrade): string => grade === 'hardened' ? '' : grade === 'St' ? ', unhardened steel' : ', A1 stainless';

/** "Ø6 × 30 hardened dowel pin", "Ø8 × 40 clevis pin, unhardened steel". */
export const pinName = ({ type, diameterMm, lengthMm, grade }: Omit<PinReference, 'lengthMm'> & { lengthMm: number | null }): string =>
  `Ø${diameterMm}${lengthMm === null ? '' : ` × ${lengthMm}`} ${pinTypeName(type)}${gradeText(grade)}`;

/** The way the standard writes the pin when it is ordered. */
export function pinDesignation({ type, diameterMm, lengthMm, grade }: PinReference): string {
  const size = `${diameterMm} × ${lengthMm}`;
  if (type === 'dowel-hardened') return `ISO 8734 - ${size} - A - St`;
  if (type === 'clevis') return `ISO 2341 - B - ${size} - St`;
  return `ISO 2338 - ${diameterMm} m6 × ${lengthMm} - ${grade}`;
}

/** Why the table has no such pin, or null when it does. */
export function pinProblem({ type, diameterMm, grade }: Pick<PinReference, 'type' | 'diameterMm' | 'grade'>): string | null {
  if (!types[type]) return 'That kind of pin is not in the table.';
  if (!types[type].lengthRangeMm[String(diameterMm)]) return `There is no Ø${diameterMm} mm ${pinTypeName(type)} in the table.`;
  if (!types[type].grades.includes(grade)) return `A ${pinTypeName(type)} is not listed in ${pinGrades[grade] ? pinGradeName(grade) : grade}.`;
  return null;
}

/** The nearest size the table has for `type`, the larger of two equally near. */
const nearestPinDiameter = (type: PinType, diameterMm: number): number =>
  pinDiameters(type).reduce((best, size) => Math.abs(size - diameterMm) <= Math.abs(best - diameterMm) ? size : best);

/** A reference to `type` of this diameter, keeping what still applies of `held`. */
export function pinReferenceFor(type: PinType, diameterMm: number, held?: { grade?: string }): Omit<PinReference, 'lengthMm'> {
  const offered = types[type].grades;
  return { component: 'pin', type, diameterMm: nearestPinDiameter(type, diameterMm), grade: offered.find(grade => grade === held?.grade) ?? offered[0] };
}

/* The hole a pin wants, and how tightly it goes in. */

export const pinFitLabels: Record<PinFit, string> = { press: 'Press fit, H7', slip: 'Sliding fit, E7', clearance: 'Clearance fit, H11' };
export const pinFitsOfType = (type: PinType): PinFit[] => types[type].fits;
const holeClass: Record<PinFit, 'H7' | 'E7' | 'H11'> = { press: 'H7', slip: 'E7', clearance: 'H11' };
export const pinHoleClass = (fit: PinFit): string => holeClass[fit];

const limitsOf = (name: string, diameterMm: number): [upper: number, lower: number] => {
  const band = pins.bandsUpToMm.findIndex(upTo => diameterMm <= upTo);
  const [upper, lower] = (pins.limitsUm as Record<string, number[][]>)[name][band];
  return [upper, lower];
};
export interface PinFitLimits {
  holeClass: string; pinClass: string;
  /** `[upper, lower]` deviations from the nominal diameter, in µm. */
  holeUm: [number, number]; pinUm: [number, number];
  /** Hole less pin, in µm, at the tightest and the loosest: below zero is interference. */
  leastUm: number; mostUm: number;
}
export function pinFitLimits(type: PinType, diameterMm: number, fit: PinFit): PinFitLimits {
  const pinClass = types[type].tolerance, holeUm = limitsOf(holeClass[fit], diameterMm), pinUm = limitsOf(pinClass, diameterMm);
  return { holeClass: holeClass[fit], pinClass, holeUm, pinUm, leastUm: holeUm[1] - pinUm[0], mostUm: holeUm[0] - pinUm[1] };
}
/** "H7 hole on an m6 pin: from 12 µm of interference to 3 µm of clearance". */
export function pinFitText(type: PinType, diameterMm: number, fit: PinFit): string {
  const { holeClass: hole, pinClass, leastUm, mostUm } = pinFitLimits(type, diameterMm, fit);
  const range = leastUm >= 0 ? `${leastUm} to ${mostUm} µm of clearance`
    : mostUm <= 0 ? `${-mostUm} to ${-leastUm} µm of interference`
      : `from ${-leastUm} µm of interference to ${mostUm} µm of clearance`;
  return `${hole} hole on an ${pinClass} pin: ${range}`;
}

/* The pin's own shape. */

export interface PinDims {
  diameterMm: number;
  /** A dowel's chamfer at each end. */
  chamferMm: number;
  /** A clevis pin's head, and its split pin hole's diameter and distance from the far end. */
  head: { diameterMm: number; heightMm: number; splitHoleMm: number; splitHoleFromEndMm: number } | null;
}
export function pinDims({ type, diameterMm }: Pick<PinReference, 'type' | 'diameterMm'>): PinDims {
  const key = String(diameterMm), head = types[type].headMm?.[key], split = types[type].splitPinMm?.[key];
  return {
    diameterMm,
    chamferMm: head ? 0 : (pins.chamferMm as Record<string, number>)[key],
    head: head && split ? { diameterMm: head[0], heightMm: head[1], splitHoleMm: split[0], splitHoleFromEndMm: split[1] } : null,
  };
}

/* Strength */

/** The shear strength the table gives a pin of this steel, in MPa. */
export const pinShearMpa = (grade: PinGrade): number => {
  const info = pinGrades[grade];
  return info.shearMpa ?? Math.round(pins.shearShare * info.tensileMpa!);
};
const areaMm2 = (diameterMm: number) => Math.PI / 4 * diameterMm ** 2;
/** What one shear plane of a pin carries, in N, at the table's strength or the designer's own. */
export const pinShearPerPlaneN = ({ diameterMm, grade }: Pick<PinReference, 'diameterMm' | 'grade'>, strengthMpa?: number): number =>
  Math.round((strengthMpa ?? pinShearMpa(grade)) * areaMm2(diameterMm));
/** The working behind that figure, in words. */
export function pinShearBasis({ diameterMm, grade }: Pick<PinReference, 'diameterMm' | 'grade'>, strengthMpa?: number): string {
  const area = `${Math.round(areaMm2(diameterMm) * 100) / 100} mm² of its cross-section`;
  if (strengthMpa !== undefined) return `${strengthMpa} MPa shear strength, as you stated it, × ${area}.`;
  return `${pinShearMpa(grade)} MPa × ${area}. ${pinGrades[grade].basis}`;
}
/** What the table's shear strength of this steel rests on. */
export const pinShearSourceIds = (grade: PinGrade): string[] => pinGrades[grade].sourceIds;
