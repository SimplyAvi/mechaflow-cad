/* Industry-standard screws, bolts, nuts, washers and pins: what a referenced size means. A hole or a
 * fastener feature stores only the reference (type, thread, length, grade); the dimensions, the
 * hole it wants, its strength and the library part it is all come from the cited table here, so
 * changing the size moves everything with it. A pin reference is read by `pinStandards.ts` and handed
 * on from here, so a hole, a fastener feature and a library part take either. See docs/standard-parts.md. */
import data from '../../data/standard-components.seed.json';
import seeded from '../../data/standard-parts.seed.json';
import type { HoleFit, HoleStandard, PinFit, PinReference, PinType, ScrewGrade, ScrewReference, ScrewType, ShearPlane } from '../precision/documents';
import type { PrimitiveFeature, StackSection } from '../precision/model';
import { threadSize, threadSizes } from '../precision/threads';
import type { LibraryItem, Mass, Rating, Source } from './catalog';
import {
  pinDesignation, pinDims, pinFitsOfType, pinGrades, pinLengths, pinName, pinProblem, pinShearBasis, pinShearMpa, pinShearPerPlaneN, pinShearSourceIds, pinTypes,
} from './pinStandards';

export const componentSources: Source[] = data.sources;

const INCH_MM = 25.4;
const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;

export type FastenerSeries = 'metric' | 'inch';
export interface ScrewTypeInfo {
  label: string;
  standard: Partial<Record<FastenerSeries, string>>;
  sourceIds: Partial<Record<FastenerSeries, string>>;
  head: 'socket' | 'hex' | 'round' | 'none';
  grades: Partial<Record<FastenerSeries, ScrewGrade[]>>;
}
/** `[head diameter or width across flats, head height, socket size]`, in the series' unit. */
type Dims = number[];
type TypeData = ScrewTypeInfo & { metric: Record<string, Dims>; inch?: Record<string, Dims>; pitchMm?: Record<string, number>; pilotShare?: number; pilotSourceId?: string };
const types = data.screwTypes as unknown as Record<ScrewType, TypeData>;
export const screwTypes = data.screwTypes as unknown as Record<ScrewType, ScrewTypeInfo>;
export const screwTypeIds = Object.keys(data.screwTypes) as ScrewType[];

export interface GradeInfo {
  label: string;
  /** Absent where no strength is published for the screw, which is then never judged. */
  tensileMpa?: number;
  proofMpa?: number;
  proofName?: string;
  /** The share of tensile strength a plane through the thread carries in shear. */
  threadShear: number;
  sourceId: string;
  over16?: { tensileMpa: number; proofMpa: number };
}
export const grades = data.grades as unknown as Record<ScrewGrade, GradeInfo>;
/** Through the plain shank every class carries 0.6 of its tensile strength (EN 1993-1-8). */
export const SHANK_SHEAR = 0.6;
/** A button head's low head is allowed this share of the class's tensile figure; our allowance, not a published one. */
export const BUTTON_HEAD_SHARE = 0.8;

/* Threads and sizes */

export interface ThreadInfo {
  designation: string;
  series: 'Metric coarse' | 'Metric fine' | 'UNC' | 'UNF' | 'ST';
  diameterMm: number;
  pitchMm: number;
}
const tapping: ThreadInfo[] = Object.entries(types['self-tapping'].pitchMm!).map(([designation, pitchMm]) =>
  ({ designation, series: 'ST', diameterMm: Number(designation.slice(2)), pitchMm }));
export const threadInfo = (designation: string): ThreadInfo | undefined =>
  threadSize(designation) ?? tapping.find(size => size.designation === designation);
export const seriesOf = (designation: string): FastenerSeries => /UN[CF]$/.test(designation) ? 'inch' : 'metric';

/** The key a size table is read by: the nominal size without its pitch, `M8` or `1/4`. */
export const sizeKey = (designation: string): string =>
  seriesOf(designation) === 'inch' ? designation.slice(0, designation.indexOf('-')) : designation.split('x')[0];
/** What a library part of this thread is called: a metric coarse thread by its size alone, `M5`. */
export const threadKey = (designation: string): string =>
  threadInfo(designation)?.series === 'Metric coarse' ? sizeKey(designation) : designation;
export const designationOfKey = (key: string): string | undefined =>
  threadInfo(key)?.designation ?? threadSizes.find(size => size.series === 'Metric coarse' && sizeKey(size.designation) === key)?.designation;

const dimsOf = (type: ScrewType, designation: string): Dims | undefined => {
  const table = types[type]?.[seriesOf(designation)];
  return table?.[sizeKey(designation)];
};
/** The thread sizes the table has this screw in, smallest first within each series. */
export const threadsOfType = (type: ScrewType): ThreadInfo[] =>
  type === 'self-tapping' ? tapping : threadSizes.filter(size => dimsOf(type, size.designation));
export const gradesOfType = (type: ScrewType, designation: string): ScrewGrade[] => types[type].grades[seriesOf(designation)] ?? [];
export const lengthsOf = (designation: string): number[] =>
  seriesOf(designation) === 'inch' ? data.inch.lengthsIn.map(value => round(value * INCH_MM, 4)) : data.metric.lengthsMm;

const FRACTIONS = 16;
/** A length as it is ordered: `20 mm`, or `3/4 in` for an inch thread. */
export function lengthText(designation: string, lengthMm: number): string {
  if (seriesOf(designation) !== 'inch') return `${round(lengthMm, 2)} mm`;
  const sixteenths = lengthMm / INCH_MM * FRACTIONS;
  if (Math.abs(sixteenths - Math.round(sixteenths)) > 1e-3) return `${round(lengthMm / INCH_MM)} in`;
  let numerator = Math.round(sixteenths), denominator = FRACTIONS;
  const whole = Math.floor(numerator / denominator);
  numerator %= denominator;
  while (numerator && numerator % 2 === 0) { numerator /= 2; denominator /= 2; }
  return `${[whole || '', numerator ? `${numerator}/${denominator}` : ''].filter(Boolean).join(' ')} in`;
}

export const typeName = (type: ScrewType): string => types[type].label.toLowerCase();
export const standardName = (type: ScrewType, designation: string): string => types[type].standard[seriesOf(designation)] ?? '';
const gradeText = (grade: ScrewGrade): string => grade === '45H' ? 'class 45H' : grade === 'tapping' ? 'hardened' : /^\d/.test(grade) && grade.includes('.') ? `class ${grade}` : grade;

/** "M5 × 20 socket head cap screw, class 8.8". */
export const screwName = ({ type, thread, lengthMm, grade }: Omit<ScrewReference, 'lengthMm'> & { lengthMm: number | null }): string =>
  `${threadKey(thread)}${lengthMm === null ? '' : ` × ${seriesOf(thread) === 'inch' ? lengthText(thread, lengthMm) : round(lengthMm, 2)}`} ${typeName(type)}, ${gradeText(grade)}`;

type ScrewKey = Pick<ScrewReference, 'type' | 'thread' | 'grade'> & { component?: 'screw' };
type PinKey = Pick<PinReference, 'component' | 'type' | 'diameterMm' | 'grade'>;
/** A screw or a pin, as a fastener feature names one. */
export type ComponentReference = ScrewReference | PinReference;
const isPin = <T extends { component?: string }>(reference: T): reference is Extract<T, { component?: 'pin' }> => reference.component === 'pin';

/** Why the table has no such screw or pin, or null when it does. */
export function referenceProblem(reference: ScrewKey | PinKey): string | null {
  if (isPin(reference)) return pinProblem(reference);
  const { type, thread, grade } = reference as ScrewKey;
  if (!types[type]) return 'That kind of screw is not in the table.';
  if (!threadInfo(thread) || !dimsOf(type, thread)) return `There is no ${thread} ${typeName(type)} in the table.`;
  if (!gradesOfType(type, thread).includes(grade)) return `A ${thread} ${typeName(type)} is not listed in grade ${grade}.`;
  return null;
}

/** A reference to `type` in `thread`, keeping what still applies of `held`. */
export function referenceFor(type: ScrewType, thread: string, held?: { grade?: ScrewGrade }): { component: 'screw'; type: ScrewType; thread: string; grade: ScrewGrade } {
  const offered = gradesOfType(type, thread);
  return { component: 'screw', type, thread, grade: held?.grade && offered.includes(held.grade) ? held.grade : offered[0] };
}

/* The hole a screw wants */

export const fitLabels: Record<HoleFit, string> = { close: 'Close clearance', normal: 'Normal clearance', loose: 'Loose clearance', tapped: 'Tap drill', pilot: 'Pilot' };
export const fitsOfType = (type: ScrewType): HoleFit[] =>
  type === 'self-tapping' ? ['pilot'] : type === 'set' ? ['tapped'] : ['normal', 'close', 'loose', 'tapped'];
export const isThreadedFit = (fit: HoleFit): boolean => fit === 'tapped' || fit === 'pilot';
/** The thread of a hole that a screw of `thread`, a library key, does not go into, however close the two drills are. */
export const otherThread = (thread: string, carried: { designation: string }[] = []): string | undefined =>
  carried.map(item => threadKey(item.designation)).find(key => key !== thread);

type ScrewHole = { component?: 'screw'; type: ScrewType; thread: string; fit: HoleFit };
type PinHole = { component: 'pin'; type: PinType; diameterMm: number; fit: PinFit };
/** The diameter of a hole made for this screw or pin, or undefined where the table has none. A pin's hole is
 * its nominal size, and the fit says which way the tolerance goes. */
export function holeDiameterMm(standard: ScrewHole | PinHole): number | undefined {
  if (standard.component === 'pin') return pinLengths(standard.type, standard.diameterMm).length && pinFitsOfType(standard.type).includes(standard.fit) ? standard.diameterMm : undefined;
  const { type, thread, fit } = standard;
  const size = threadInfo(thread);
  if (!size || !dimsOf(type, thread)) return undefined;
  if (fit === 'pilot') return round(size.diameterMm * types['self-tapping'].pilotShare!);
  if (size.series === 'ST') return undefined;
  if (fit === 'tapped') {
    if (seriesOf(thread) === 'inch') {
      const inches = (data.inch.tapDrillIn as Record<string, number>)[thread];
      return inches === undefined ? undefined : round(inches * INCH_MM);
    }
    // The usual metric tap drill is the diameter less one pitch, ordered to a tenth.
    return size.series === 'Metric coarse' && size.diameterMm >= 3 && size.diameterMm <= 8
      ? Math.round((size.diameterMm - size.pitchMm) * 10 + 1e-6) / 10 : round(size.diameterMm - size.pitchMm);
  }
  const column = { close: 0, normal: 1, loose: 2 }[fit];
  if (seriesOf(thread) === 'inch') {
    const inches = (data.inch.clearanceIn as Record<string, number[]>)[sizeKey(thread)]?.[column];
    return inches === undefined ? undefined : round(inches * INCH_MM);
  }
  return (data.metric.clearanceMm as Record<string, number[]>)[sizeKey(thread)]?.[column];
}

/** Whether a hole is still the size its reference says. A diameter typed by hand is its own size. */
export const followsStandard = (diameterMm: number, standard: HoleStandard): boolean => {
  const wanted = holeDiameterMm(standard);
  return wanted !== undefined && Math.abs(wanted - diameterMm) < 1e-3;
};

/* Strength */

/** The area of a thread that carries tension (ISO 898-1 for metric, the Unified form for inch). */
export function stressAreaMm2(designation: string): number {
  const size = threadInfo(designation)!;
  const d = size.diameterMm - (seriesOf(designation) === 'inch' ? 0.9743 : 0.9382) * size.pitchMm;
  return Math.PI / 4 * d * d;
}
const gradeAt = (grade: ScrewGrade, diameterMm: number): GradeInfo => {
  const info = grades[grade];
  return info.over16 && diameterMm > 16 ? { ...info, ...info.over16 } : info;
};

/** What one shear plane of a screw carries, in N, or undefined where no strength is published for it. */
export function shearPerPlaneN({ thread, grade }: Pick<ScrewReference, 'thread' | 'grade'>, through: ShearPlane['through']): number | undefined {
  const size = threadInfo(thread);
  if (!size) return undefined;
  const info = gradeAt(grade, size.diameterMm);
  if (info.tensileMpa === undefined) return undefined;
  const share = through === 'shank' ? SHANK_SHEAR : info.threadShear;
  const area = through === 'shank' ? Math.PI / 4 * size.diameterMm ** 2 : stressAreaMm2(thread);
  return Math.round(share * info.tensileMpa * area);
}
/** The working behind that figure, in words. */
export function shearBasis({ thread, grade }: Pick<ScrewReference, 'thread' | 'grade'>, through: ShearPlane['through']): string {
  const size = threadInfo(thread)!, info = gradeAt(grade, size.diameterMm);
  return `${through === 'shank' ? SHANK_SHEAR : info.threadShear} × ${info.tensileMpa} MPa tensile strength × ${round(through === 'shank' ? Math.PI / 4 * size.diameterMm ** 2 : stressAreaMm2(thread), 2)} mm² ${through === 'shank' ? 'plain shank' : 'thread stress area'}, after EN 1993-1-8.`;
}

/** What it takes to strip a thread of `engagementMm`, in N, where the softer side shears at `shearMpa`. */
export function stripCapacityN(designation: string, engagementMm: number, shearMpa: number): number {
  const size = threadInfo(designation)!;
  return 0.5 * Math.PI * (size.diameterMm - 0.64952 * size.pitchMm) * Math.max(0, engagementMm) * shearMpa;
}

/** What a screw or a pin is called, with its length where one is given. */
export const referenceName = (reference: (Omit<ScrewReference, 'lengthMm'> | Omit<PinReference, 'lengthMm'>) & { lengthMm: number | null }): string =>
  isPin(reference) ? pinName(reference) : screwName(reference);

/* Library parts */

/** Whether a screw takes its size from the hole it is driven into, with no washer or nut: a set or a tapping screw. */
export const followsHole = (type: ScrewReference['type'] | undefined): boolean => type === 'set' || type === 'self-tapping';
/** A screw's head and shank in the units of the model, with its origin under the head (a set screw's at
 * its top) and the shank running along -Z. */
export function screwDims({ type, thread }: Pick<ScrewReference, 'type' | 'thread'>): { diameterMm: number; headMm: number; headHeightMm: number; socketMm: number } {
  const size = threadInfo(thread)!, dims = dimsOf(type, thread)!;
  const scale = seriesOf(thread) === 'inch' ? INCH_MM : 1;
  const [head = 0, height = 0, socket = 0] = dims.map(value => round(value * scale));
  return { diameterMm: size.diameterMm, headMm: head, headHeightMm: height, socketMm: socket };
}

const circle = (sizeMm: number, lengthMm: number, shape: StackSection['shape'] = 'circle'): StackSection => ({ shape, sizeMm, boreMm: null, lengthMm });

export function screwGeometry(reference: ScrewReference): PrimitiveFeature {
  const { diameterMm, headMm, headHeightMm } = screwDims(reference);
  const shank = circle(diameterMm, reference.lengthMm);
  const head = types[reference.type].head;
  return { kind: 'stack', baseMm: -reference.lengthMm, sections: head === 'none' ? [shank] : [shank, circle(headMm, headHeightMm, head === 'hex' ? 'hexagon' : 'circle')] };
}

/** The envelope of a screw or a pin: its origin under the head (a headless one at its top), running along -Z. */
export function referenceGeometry(reference: ComponentReference): PrimitiveFeature {
  if (!isPin(reference)) return screwGeometry(reference);
  const { diameterMm, head } = pinDims(reference);
  const shank = circle(diameterMm, reference.lengthMm);
  return { kind: 'stack', baseMm: -reference.lengthMm, sections: head ? [shank, circle(head.diameterMm, head.heightMm)] : [shank] };
}

const STEEL = '#9aa7b5';
const STEEL_G_PER_MM3 = 0.00785;
/** The source of a mass worked out here from the part's size, because none is published. */
export const ESTIMATED_MASS_SOURCE = 'mechaflow-estimate';
const estimatedMass = (volumeMm3: number): Mass => ({
  g: Math.round(volumeMm3 * STEEL_G_PER_MM3 * 100) / 100, sourceId: ESTIMATED_MASS_SOURCE,
  note: 'Estimated from its size as solid steel; no published mass is recorded for this one.',
});
componentSources.push({
  id: ESTIMATED_MASS_SOURCE, issuingBody: 'MechaFlow', identifier: 'Estimate', title: 'Mass estimated from size',
  url: 'https://github.com/SimplyAvi/mechaflow-cad/blob/main/docs/standard-parts.md', retrievedOn: '2026-12-18', summary: 'Volume of the simplified shape at 7.85 g/cm³.',
});
const volumeOf = (geometry: PrimitiveFeature): number => geometry.kind !== 'stack' ? 0 : geometry.sections.reduce((sum, section) => {
  const area = section.shape === 'hexagon' ? Math.sqrt(3) / 2 * section.sizeMm ** 2 : Math.PI / 4 * section.sizeMm ** 2;
  return sum + (area - Math.PI / 4 * (section.boreMm ?? 0) ** 2) * section.lengthMm;
}, 0);
const factsWithMass = (item: LibraryItem): LibraryItem => item.mass ? { ...item, facts: [...item.facts, ['Mass', `${item.mass.g} g, estimated`]] } : item;

const ratingsOf = (reference: ScrewReference): Rating[] => {
  const size = threadInfo(reference.thread)!, info = gradeAt(reference.grade, size.diameterMm);
  const shear = shearPerPlaneN(reference, 'threads');
  if (info.proofMpa === undefined || shear === undefined) return [];
  const button = reference.type === 'button-head';
  const proofName = info.proofName ?? 'proof stress';
  return [
    {
      quantity: 'axialN', limit: Math.round(info.proofMpa * stressAreaMm2(reference.thread) * (button ? BUTTON_HEAD_SHARE : 1)),
      label: 'Proof load (tension)', sourceId: info.sourceId, derived: true,
      basis: `${info.label}: ${info.proofMpa} MPa ${proofName} × ${round(stressAreaMm2(reference.thread), 2)} mm² stress area.${button ? ` Taken at ${BUTTON_HEAD_SHARE * 100}% because the low button head holds less than the thread: an allowance of MechaFlow's, not a published figure.` : ''}`,
    },
    { quantity: 'shearN', limit: shear, label: 'Shear, estimated', sourceId: 'en1993-1-8', derived: true, basis: `One shear plane through the thread: ${shearBasis(reference, 'threads')}` },
  ];
};

function screwItem(reference: ScrewReference): LibraryItem {
  const { type, thread, lengthMm, grade } = reference;
  const info = types[type], size = threadInfo(thread)!, dims = screwDims(reference), series = seriesOf(thread);
  const geometry = screwGeometry(reference);
  const name = screwName(reference);
  return factsWithMass({
    itemId: screwItemId(reference), version: '1.0.0', category: 'screw', name: name.charAt(0).toUpperCase() + name.slice(1),
    designation: `${standardName(type, thread)} ${threadKey(thread)} × ${series === 'inch' ? lengthText(thread, lengthMm) : lengthMm} ${grade === 'tapping' ? '' : grade}`.trim(),
    thread: threadKey(thread), lengthMm,
    facts: [
      ['Type', info.label], ['Thread', `${thread}, ${round(size.pitchMm, 3)} mm pitch`], ['Length', `${lengthText(thread, lengthMm)}${info.head === 'none' ? '' : ' under head'}`],
      ...info.head === 'none' ? [] : [[info.head === 'hex' ? 'Head across flats' : 'Head', info.head === 'hex' ? `${dims.headMm} × ${dims.headHeightMm} mm` : `Ø${dims.headMm} × ${dims.headHeightMm} mm`] as [string, string]],
      ...dims.socketMm ? [['Hex socket', `${dims.socketMm} mm`] as [string, string]] : [],
      ...grades[grade].tensileMpa === undefined ? [['Strength', 'No published figure, so it is never called strong enough'] as [string, string]] : [['Stress area', `${round(stressAreaMm2(thread), 2)} mm²`] as [string, string]],
    ],
    geometry, color: STEEL, ratings: ratingsOf(reference), price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [...new Set([info.sourceIds[series]!, grades[grade].sourceId, ...grades[grade].tensileMpa === undefined ? [] : ['en1993-1-8'], ESTIMATED_MASS_SOURCE])],
  });
}

function nutItem(designation: string): LibraryItem | undefined {
  const size = threadSize(designation);
  if (!size || size.series === 'Metric fine') return undefined;
  const inch = seriesOf(designation) === 'inch';
  const found = ((inch ? data.inch.nutsIn : data.metric.nuts) as Record<string, number[]>)[sizeKey(designation)];
  if (!found) return undefined;
  const [flats, height] = found.map(value => round(value * (inch ? INCH_MM : 1)));
  const geometry: PrimitiveFeature = { kind: 'stack', baseMm: 0, sections: [{ shape: 'hexagon', sizeMm: flats, boreMm: size.diameterMm, lengthMm: height }] };
  const thread = threadKey(designation);
  return factsWithMass({
    itemId: `nut~${designation}`, version: '1.0.0', category: 'nut', name: `${thread} hex nut`,
    designation: `${inch ? 'ASME B18.2.2' : 'ISO 4032'} ${thread}`, thread, lengthMm: height,
    facts: [['Across flats', `${flats} mm`], ['Height', `${height} mm`]],
    geometry, color: STEEL, ratings: [], price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [inch ? 'fasten-b1822-11' : 'eu-iso4032', 'mechaflow-estimate'],
  });
}

/** A washer of a nominal size, `M10` or `1/4`: the pitch of the screw through it does not matter. */
function washerItem(key: string): LibraryItem | undefined {
  const inch = key in data.inch.washersIn;
  const found = ((inch ? data.inch.washersIn : data.metric.washers) as Record<string, number[]>)[key];
  if (!found) return undefined;
  const [hole, outer, height] = found.map(value => round(value * (inch ? INCH_MM : 1)));
  const geometry: PrimitiveFeature = { kind: 'stack', baseMm: 0, sections: [{ shape: 'circle', sizeMm: outer, boreMm: hole, lengthMm: height }] };
  return factsWithMass({
    itemId: `washer~${key}`, version: '1.0.0', category: 'washer', name: `${key} plain washer`,
    designation: `${inch ? 'ASME B18.21.1' : 'ISO 7089'} ${key}`, thread: key, lengthMm: height,
    facts: [['Hole', `Ø${hole} mm`], ['Outside', `Ø${outer} mm`], ['Thickness', `${height} mm`]],
    geometry, color: STEEL, ratings: [], price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [inch ? 'fasten-b18211-11' : 'eu-iso7089', 'mechaflow-estimate'],
  });
}

function pinItem(reference: PinReference): LibraryItem {
  const { type, diameterMm, lengthMm, grade } = reference;
  const info = pinTypes[type], { head, chamferMm } = pinDims(reference);
  const geometry = referenceGeometry(reference);
  const name = pinName(reference);
  return factsWithMass({
    itemId: pinItemId(reference), version: '1.0.0', category: 'pin', name: name.charAt(0).toUpperCase() + name.slice(1),
    designation: pinDesignation(reference), lengthMm,
    facts: [
      ['Type', info.label], ['Standard', info.standard], ['Diameter', `Ø${diameterMm} mm, ${info.tolerance}`], ['Length', `${lengthMm} mm${head ? ' under head' : ''}`],
      ...head ? [['Head', `Ø${head.diameterMm} × ${head.heightMm} mm`], ['Split pin hole', `Ø${head.splitHoleMm} mm, ${head.splitHoleFromEndMm} mm from the end`]] as [string, string][] : [],
      ...chamferMm ? [['Chamfer', `${chamferMm} mm`] as [string, string]] : [],
      ['Steel', pinGrades[grade].label], ['Shear strength', `${pinShearMpa(grade)} MPa, estimated`],
    ],
    geometry, color: STEEL,
    ratings: [{
      quantity: 'shearN', limit: pinShearPerPlaneN(reference), label: 'Shear, estimated', sourceId: pinShearSourceIds(grade)[0], derived: true,
      basis: `One shear plane: ${pinShearBasis(reference)}`,
    }],
    price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [...new Set([info.sourceId, ...pinShearSourceIds(grade), ESTIMATED_MASS_SOURCE])],
  });
}

/* Identity. The sizes the priced library already holds keep their ids, so nothing is bought twice. */

const seededScrew = ({ type, thread, lengthMm, grade }: ScrewReference): string | undefined => {
  if (type !== 'socket-head' || grade !== '8.8' || threadInfo(thread)?.series !== 'Metric coarse') return undefined;
  const size = seeded.screws.sizes.find(item => item.thread === sizeKey(thread));
  return size?.lengthsMm.includes(lengthMm) ? `iso4762-${size.thread.toLowerCase()}x${lengthMm}-8.8` : undefined;
};
export const screwItemId = (reference: ScrewReference): string =>
  seededScrew(reference) ?? ['screw', reference.type, reference.thread, round(reference.lengthMm, 4), reference.grade].join('~');
export const pinItemId = ({ type, diameterMm, lengthMm, grade }: PinReference): string =>
  ['pin', type, diameterMm, round(lengthMm, 4), grade].join('~');
/** The library part a screw or a pin is. */
export const referenceItemId = (reference: ComponentReference): string => isPin(reference) ? pinItemId(reference) : screwItemId(reference);
/** The reference a pin's id stands for. */
export function pinOfItemId(itemId: string): PinReference | undefined {
  const [prefix, type, diameter, length, grade] = itemId.split('~');
  if (prefix !== 'pin') return undefined;
  const reference: PinReference = { component: 'pin', type: type as PinType, diameterMm: Number(diameter), lengthMm: Number(length), grade: grade as PinReference['grade'] };
  return reference.lengthMm > 0 && !pinProblem(reference) ? reference : undefined;
}
export const nutItemId = (designation: string): string | undefined => {
  if (seeded.nuts.sizes.some(size => size.thread === threadKey(designation))) return `iso4032-${threadKey(designation).toLowerCase()}-${seeded.nuts.propertyClass}`;
  return nutItem(designation)?.itemId;
};
export const washerItemId = (designation: string): string | undefined => {
  if (seriesOf(designation) === 'metric' && seeded.washers.sizes.some(size => size.thread === sizeKey(designation))) return `iso7089-${sizeKey(designation).toLowerCase()}`;
  return washerItem(sizeKey(designation))?.itemId;
};

/** The reference an id made here, or by the priced socket head table, stands for. */
export function screwOfItemId(itemId: string): ScrewReference | undefined {
  const priced = /^iso4762-(m\d+)x(\d+)-8\.8$/.exec(itemId);
  if (priced) {
    const thread = designationOfKey(priced[1].toUpperCase());
    return thread ? { component: 'screw', type: 'socket-head', thread, lengthMm: Number(priced[2]), grade: '8.8' } : undefined;
  }
  const [prefix, type, thread, length, grade] = itemId.split('~');
  if (prefix !== 'screw') return undefined;
  const reference: ScrewReference = { component: 'screw', type: type as ScrewType, thread, lengthMm: Number(length), grade: grade as ScrewGrade };
  return reference.lengthMm > 0 && !referenceProblem(reference) ? reference : undefined;
}

const made = new Map<string, LibraryItem | undefined>();
/** The library part a table id names, expanded from its size table when first asked for. */
export function standardItem(itemId: string): LibraryItem | undefined {
  if (made.has(itemId)) return made.get(itemId);
  const [prefix, designation] = itemId.split('~');
  const reference = prefix === 'screw' ? screwOfItemId(itemId) : undefined;
  const pin = prefix === 'pin' ? pinOfItemId(itemId) : undefined;
  const item = reference ? screwItem(reference)
    : pin ? pinItem(pin)
      : prefix === 'nut' ? nutItem(designation)
        : prefix === 'washer' ? washerItem(designation) : undefined;
  if (['screw', 'pin', 'nut', 'washer'].includes(prefix)) made.set(itemId, item);
  return item;
}

/** The planes a screw or a pin is judged across. `caution` is what to read before trusting the count,
 * and `strengthMpa` is a pin's shear strength where the designer states one. */
export interface ShearLoading { count: number; through: ShearPlane['through']; caution?: string; strengthMpa?: number }
/** A screw or a pin as it is loaded here: its shear rating across `count` planes, a screw's through the thread
 * or the plain shank. One plane through the thread is the screw as listed, and one at the table's strength the pin. */
export function acrossPlanes(item: LibraryItem, { count, through, caution, strengthMpa }: ShearLoading): LibraryItem {
  const pin = pinOfItemId(item.itemId);
  if (pin) {
    if (count === 1 && strengthMpa === undefined) return item;
    return acrossRating(item, pinShearPerPlaneN(pin, strengthMpa) * count, count, pinShearBasis(pin, strengthMpa), caution, strengthMpa !== undefined);
  }
  const reference = screwOfItemId(item.itemId);
  if (!reference || count === 1 && through === 'threads') return item;
  const each = shearPerPlaneN(reference, through);
  return each === undefined ? item : acrossRating(item, each * count, count, shearBasis(reference, through), caution);
}
const acrossRating = (item: LibraryItem, limit: number, count: number, basis: string, caution?: string, stated = false): LibraryItem => ({
  ...item,
  ratings: item.ratings.map(rating => rating.quantity === 'shearN' ? {
    ...rating, limit, label: `Shear across ${count} ${count === 1 ? 'plane' : 'planes'}, estimated`,
    basis: `${count} shear ${count === 1 ? 'plane' : 'planes'}, each: ${basis}`,
    ...caution && { caution }, ...stated && { stated },
  } : rating),
});
