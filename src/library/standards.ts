/* Industry-standard screws, bolts, nuts, washers, pins, inserts, rivets, springs and couplings: what a
 * referenced size means. A hole or a fastener feature stores only the reference (type, thread, length,
 * grade); the dimensions, the hole it wants, its strength and the library part it is all come from the cited
 * table here, so changing the size moves everything with it. A pin reference is read by `pinStandards.ts`,
 * and an insert, rivet, spring or coupling by `fittingStandards.ts`, and handed on from here, so a hole, a
 * fastener feature and a library part take any of them. See docs/standard-parts.md. */
import data from '../../data/standard-components.seed.json';
import seeded from '../../data/standard-parts.seed.json';
import type { FastenerReference, FittingReference, HoleFit, HoleSeat, HoleStandard, PinFit, PinReference, PinType, ScrewGrade, ScrewHoleStandard, ScrewReference, ScrewType, ShearPlane } from '../precision/documents';
import { sectionAreaMm2, type PrimitiveFeature, type StackSection } from '../precision/model';
import { threadSize, threadSizes } from '../precision/threads';
import type { LibraryItem, Mass, Rating, Source } from './catalog';
import {
  pinDesignation, pinDims, pinFitsOfType, pinGrades, pinLengths, pinName, pinProblem, pinShearBasis, pinShearMpa, pinShearPerPlaneN, pinShearSourceIds, pinTypes,
} from './pinStandards';
import {
  couplingHub, couplingMaxSpeedRpm, couplingSourceIds, fittingDesignation, fittingHoleMm, fittingItemId, fittingName, fittingOfItemId, fittingProblem,
  insertSize, insertSourceId, isFittingReference, rivetGrip, rivetSize, rivetSourceId, spiderLabel, spiderRating, springRateTolerance, springSeriesInfo, springSize, springSourceId,
} from './fittingStandards';

export const componentSources: Source[] = data.sources;

const INCH_MM = 25.4;
const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;

export type FastenerSeries = 'metric' | 'inch';
export interface ScrewTypeInfo {
  label: string;
  standard: Partial<Record<FastenerSeries, string>>;
  sourceIds: Partial<Record<FastenerSeries, string>>;
  head: 'socket' | 'hex' | 'round' | 'countersunk' | 'none';
  grades: Partial<Record<FastenerSeries, ScrewGrade[]>>;
}
/** `[head diameter or width across flats, head height, socket size]`, in the series' unit. */
type Dims = number[];
type TypeData = ScrewTypeInfo & {
  metric: Record<string, Dims>; inch?: Record<string, Dims>; pitchMm?: Record<string, number>; pilotShare?: number; pilotSourceId?: string;
  /** `[diameter, depth]` of the counterbore a head of each size sits in, where a standard gives one. */
  counterbore?: { standard: Record<FastenerSeries, string>; sourceId: string; metric: Record<string, Dims>; inch: Record<string, Dims> };
  /** The included angle of the head and of the countersink it sits in. */
  countersink?: { angleDeg: Record<FastenerSeries, number>; sourceId: string };
};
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
/** A button head's low head, or a countersunk head, is allowed this share of the class's tensile figure; our
 * allowance, not a published one. */
export const REDUCED_HEAD_SHARE = 0.8;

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
/** The head height a screw's overall length includes, so no screw is that short: a countersunk one's. */
const headInLengthMm = (type: ScrewType, designation: string): number =>
  types[type].head === 'countersunk' ? screwDims({ type, thread: designation }).headHeightMm : 0;
/** The lengths a kind of screw is offered in. */
export const lengthsFor = (type: ScrewType, designation: string): number[] => {
  const head = headInLengthMm(type, designation);
  return lengthsOf(designation).filter(length => length > head);
};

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
const gradeText = (grade: ScrewGrade): string => grade === '45H' ? 'class 45H' : grade === 'tapping' ? 'hardened' : grade === 'F912' ? 'alloy steel'
  : grade.startsWith('J429-') ? `SAE grade ${grade.slice(5)}` : /^\d/.test(grade) && grade.includes('.') ? `class ${grade}` : grade;
/** The grade as a choice in a list reads it. */
export const gradeLabel = (grade: ScrewGrade): string => grade === 'tapping' ? 'Hardened' : grade === 'F912' ? 'Alloy (F912)'
  : grade.startsWith('J429-') ? `Grade ${grade.slice(5)}` : grade;

/** "M5 × 20 socket head cap screw, class 8.8". */
export const screwName = ({ type, thread, lengthMm, grade }: Omit<ScrewReference, 'lengthMm'> & { lengthMm: number | null }): string =>
  `${threadKey(thread)}${lengthMm === null ? '' : ` × ${seriesOf(thread) === 'inch' ? lengthText(thread, lengthMm) : round(lengthMm, 2)}`} ${typeName(type)}, ${gradeText(grade)}`;

type ScrewKey = Pick<ScrewReference, 'type' | 'thread' | 'grade'> & { component?: 'screw'; lengthMm?: number | null };
type PinKey = Pick<PinReference, 'component' | 'type' | 'diameterMm' | 'grade'>;
/** A standard part, as a fastener feature names one. */
export type ComponentReference = FastenerReference;
const isPin = <T extends { component?: string }>(reference: T): reference is Extract<T, { component?: 'pin' }> => reference.component === 'pin';

/** Why the table has no such part, or null when it does. */
export function referenceProblem(reference: ScrewKey | PinKey | FittingReference): string | null {
  if (isPin(reference)) return pinProblem(reference);
  if (isFittingReference(reference)) return fittingProblem(reference);
  const { type, thread, grade, lengthMm } = reference as ScrewKey;
  if (!types[type]) return 'That kind of screw is not in the table.';
  if (!threadInfo(thread) || !dimsOf(type, thread)) return `There is no ${thread} ${typeName(type)} in the table.`;
  if (!gradesOfType(type, thread).includes(grade)) return `A ${thread} ${typeName(type)} is not listed in grade ${grade}.`;
  if (lengthMm && lengthMm <= headInLengthMm(type, thread)) return `A ${thread} ${typeName(type)} is longer than its head: ${lengthText(thread, lengthMm)} is not.`;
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
/** The diameter of a hole made for this part, or undefined where the table has none. A pin's hole is
 * its nominal size, and the fit says which way the tolerance goes. */
export function holeDiameterMm(standard: ScrewHole | PinHole | Exclude<HoleStandard, { component?: 'screw' } | { component: 'pin' }>): number | undefined {
  if (standard.component === 'pin') return pinLengths(standard.type, standard.diameterMm).length && pinFitsOfType(standard.type).includes(standard.fit) ? standard.diameterMm : undefined;
  if (standard.component === 'insert' || standard.component === 'rivet' || standard.component === 'spring') return fittingHoleMm(standard);
  const { type, thread, fit } = standard as ScrewHole;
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

/* The seat a head sits in */

/** The kind of seat a head of this screw can be sunk into: a counterbore or a countersink, where the table has one. */
export const seatOfType = (type: ScrewType): HoleSeat | undefined =>
  types[type].countersink ? 'countersink' : types[type].counterbore ? 'counterbore' : undefined;

export interface SeatDims {
  kind: HoleSeat;
  /** Across the seat at the face. */
  diameterMm: number;
  /** How far the seat goes in from the face: the flat floor of a counterbore, or where a countersink meets the hole. */
  depthMm: number;
  /** The included angle of a countersink. */
  angleDeg?: number;
  standard: string;
}
/** The seat a hole made for a screw has, sized from the screw: none for a hole that asks for none, or whose
 * screw and size have none listed. */
export function seatDims({ type, thread, fit, seat }: Pick<ScrewHoleStandard, 'type' | 'thread' | 'fit' | 'seat'>): SeatDims | undefined {
  if (!seat || isThreadedFit(fit) || seat !== seatOfType(type)) return undefined;
  const series = seriesOf(thread), bore = holeDiameterMm({ type, thread, fit });
  if (bore === undefined) return undefined;
  if (seat === 'countersink') {
    const angleDeg = types[type].countersink!.angleDeg[series], diameterMm = screwDims({ type, thread }).headMm;
    // For a flush head the countersink is as wide as the head's sharp edge (ISO 10642 and ASME B18.3 figures).
    return { kind: seat, diameterMm, depthMm: round((diameterMm - bore) / 2 / Math.tan(angleDeg * Math.PI / 360)), angleDeg, standard: standardName(type, thread) };
  }
  const table = types[type].counterbore!, found = table[series][sizeKey(thread)];
  if (!found) return undefined;
  const [diameterMm, depthMm] = found.map(value => round(value * (series === 'inch' ? INCH_MM : 1)));
  return { kind: seat, diameterMm, depthMm, standard: table.standard[series] };
}
/** The seat a drawn hole has: the one it asks for, while it is still the size its screw needs. */
export const seatMade = (diameterMm: number, standard: HoleStandard | undefined): SeatDims | undefined =>
  standard?.component === 'screw' && followsStandard(diameterMm, standard) ? seatDims(standard) : undefined;
/** Why a hole cannot have the seat it asks for, or null. */
export const seatProblem = (standard: HoleStandard): string | null => standard.component !== 'screw' || !standard.seat || seatDims(standard) ? null
  : `No ${standard.seat} is listed for a ${fitLabels[standard.fit].toLowerCase()} hole for a ${threadKey(standard.thread)} ${typeName(standard.type)}.`;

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

/** What a standard part is called, with its length where one is given. */
export const referenceName = (reference: HoleStandard | FastenerReference): string =>
  reference.component === 'pin' ? pinName(reference) : reference.component === 'screw' ? screwName(reference) : fittingName(reference);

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
  // A countersunk screw's length is overall: its head is the top of it, flush with the face it sits in.
  const sections = head === 'none' ? [shank] : head === 'countersunk'
    ? [circle(diameterMm, round(reference.lengthMm - headHeightMm, 4)), { ...circle(headMm, headHeightMm), fromSizeMm: diameterMm }]
    : [shank, circle(headMm, headHeightMm, head === 'hex' ? 'hexagon' : 'circle')];
  return { kind: 'stack', baseMm: -reference.lengthMm, sections };
}
/** Whether a screw's length is measured overall, with nothing of it above its origin. */
export const overallLength = (type: ScrewType): boolean => ['none', 'countersunk'].includes(types[type].head);

const tube = (sizeMm: number, boreMm: number, lengthMm: number): StackSection => ({ shape: 'circle', sizeMm, boreMm, lengthMm });
/** The envelope of a part that is neither a screw nor a pin. An insert's origin is at the face it is pressed
 * in from, a rivet's under its head, both running along -Z; a spring and a coupling stand on theirs, along +Z. */
function fittingGeometry(reference: FittingReference): PrimitiveFeature {
  switch (reference.component) {
    case 'insert': {
      const { outerMm } = insertSize(reference.thread, reference.lengthMm)!;
      return { kind: 'stack', baseMm: -reference.lengthMm, sections: [tube(outerMm, Number(reference.thread.slice(1).split('x')[0]), reference.lengthMm)] };
    }
    case 'rivet': {
      const { headMm, headHeightMm } = rivetSize(reference.diameterMm)!;
      return { kind: 'stack', baseMm: -reference.lengthMm, sections: [circle(reference.diameterMm, reference.lengthMm), circle(headMm, headHeightMm)] };
    }
    case 'spring': {
      const { rodMm } = springSize(reference)!;
      return { kind: 'stack', baseMm: 0, sections: [tube(reference.holeMm, rodMm, reference.lengthMm)] };
    }
    case 'coupling': {
      const { lengthMm, hubMm } = couplingHub(reference.sizeMm)!;
      return { kind: 'stack', baseMm: 0, sections: [tube(reference.sizeMm, reference.boreMm, hubMm), circle(reference.sizeMm, round(lengthMm - 2 * hubMm, 4)), tube(reference.sizeMm, reference.matingBoreMm, hubMm)] };
    }
  }
}

/** The envelope of a standard part. A screw or pin has its origin under the head (a headless one at its top), running along -Z. */
export function referenceGeometry(reference: ComponentReference): PrimitiveFeature {
  if (isFittingReference(reference)) return fittingGeometry(reference);
  if (!isPin(reference)) return screwGeometry(reference);
  const { diameterMm, head } = pinDims(reference);
  const shank = circle(diameterMm, reference.lengthMm);
  return { kind: 'stack', baseMm: -reference.lengthMm, sections: head ? [shank, circle(head.diameterMm, head.heightMm)] : [shank] };
}

const STEEL = '#9aa7b5';
const STEEL_G_PER_MM3 = 0.00785;
/** The source of a mass worked out here from the part's size, because none is published. */
export const ESTIMATED_MASS_SOURCE = 'mechaflow-estimate';
const estimatedMass = (volumeMm3: number, gPerMm3 = STEEL_G_PER_MM3, as = 'solid steel'): Mass => ({
  g: Math.round(volumeMm3 * gPerMm3 * 100) / 100, sourceId: ESTIMATED_MASS_SOURCE,
  note: `Estimated from its size as ${as}; no published mass is recorded for this one.`,
});
componentSources.push({
  id: ESTIMATED_MASS_SOURCE, issuingBody: 'MechaFlow', identifier: 'Estimate', title: 'Mass estimated from size',
  url: 'https://github.com/SimplyAvi/mechaflow-cad/blob/main/docs/standard-parts.md', retrievedOn: '2026-12-18', summary: 'Volume of the simplified shape at 7.85 g/cm³.',
});
const volumeOf = (geometry: PrimitiveFeature): number => geometry.kind !== 'stack' ? 0 : geometry.sections.reduce((sum, section) => {
  return sum + sectionAreaMm2(section) * section.lengthMm;
}, 0);
const factsWithMass = (item: LibraryItem): LibraryItem => item.mass ? { ...item, facts: [...item.facts, ['Mass', `${item.mass.g} g, estimated`]] } : item;

const ratingsOf = (reference: ScrewReference): Rating[] => {
  const size = threadInfo(reference.thread)!, info = gradeAt(reference.grade, size.diameterMm);
  const shear = shearPerPlaneN(reference, 'threads');
  if (info.proofMpa === undefined || shear === undefined) return [];
  const low = reference.type === 'button-head' ? 'low button head' : reference.type === 'countersunk' ? 'countersunk head' : undefined;
  const proofName = info.proofName ?? 'proof stress';
  return [
    {
      quantity: 'axialN', limit: Math.round(info.proofMpa * stressAreaMm2(reference.thread) * (low ? REDUCED_HEAD_SHARE : 1)),
      label: 'Proof load (tension)', sourceId: info.sourceId, derived: true,
      basis: `${info.label}: ${info.proofMpa} MPa ${proofName} × ${round(stressAreaMm2(reference.thread), 2)} mm² stress area.${low ? ` Taken at ${REDUCED_HEAD_SHARE * 100}% because the ${low} holds less than the thread: an allowance of MechaFlow's, not a published figure.` : ''}`,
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
      ['Type', info.label], ['Thread', `${thread}, ${round(size.pitchMm, 3)} mm pitch`], ['Length', `${lengthText(thread, lengthMm)}${info.head === 'none' ? '' : info.head === 'countersunk' ? ' overall, head included' : ' under head'}`],
      ...info.head === 'none' ? [] : [[info.head === 'hex' ? 'Head across flats' : 'Head', info.head === 'hex' ? `${dims.headMm} × ${dims.headHeightMm} mm` : `Ø${dims.headMm} × ${dims.headHeightMm} mm`] as [string, string]],
      ...dims.socketMm ? [['Hex socket', `${dims.socketMm} mm`] as [string, string]] : [],
      ...types[type].countersink ? [['Head angle', `${types[type].countersink!.angleDeg[series]}°`] as [string, string]] : [],
      ...grades[grade].tensileMpa === undefined ? [['Strength', 'No published figure, so it is never called strong enough'] as [string, string]] : [['Stress area', `${round(stressAreaMm2(thread), 2)} mm²`] as [string, string]],
    ],
    geometry, color: STEEL, ratings: ratingsOf(reference), price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [...new Set([info.sourceIds[series]!, grades[grade].sourceId, ...grades[grade].tensileMpa === undefined ? [] : ['en1993-1-8'], ESTIMATED_MASS_SOURCE])],
  });
}

/** The inch table a nut comes from: a hex bolt takes the finished hex nut (ASME B18.2.2), anything else the
 * machine screw nut, and each falls back on the other where its own table has no such size. */
function inchNut(designation: string, finished: boolean): { found: number[]; finished: boolean } | undefined {
  const key = sizeKey(designation);
  const machine = (data.inch.nutsIn as Record<string, number[]>)[key], hex = (data.inch.hexNutsIn as Record<string, number[]>)[key];
  if (hex && (finished || !machine)) return { found: hex, finished: true };
  return machine && { found: machine, finished: false };
}
function nutItem(designation: string, finished = false): LibraryItem | undefined {
  const size = threadSize(designation);
  if (!size || size.series === 'Metric fine') return undefined;
  const inch = seriesOf(designation) === 'inch';
  const table = inch ? inchNut(designation, finished) : undefined;
  const found = inch ? table?.found : (data.metric.nuts as Record<string, number[]>)[sizeKey(designation)];
  if (!found) return undefined;
  // Its own id only where the two tables both list the size.
  const own = Boolean(table?.finished && (data.inch.nutsIn as Record<string, number[]>)[sizeKey(designation)]);
  const [flats, height] = found.map(value => round(value * (inch ? INCH_MM : 1)));
  const geometry: PrimitiveFeature = { kind: 'stack', baseMm: 0, sections: [{ shape: 'hexagon', sizeMm: flats, boreMm: size.diameterMm, lengthMm: height }] };
  const thread = threadKey(designation);
  return factsWithMass({
    itemId: `nut~${designation}${own ? '~hex' : ''}`, version: '1.0.0', category: 'nut', name: `${thread} ${own ? 'finished hex' : 'hex'} nut`,
    designation: `${inch ? 'ASME B18.2.2' : 'ISO 4032'} ${thread}`, thread, lengthMm: height,
    facts: [['Across flats', `${flats} mm`], ['Height', `${height} mm`]],
    geometry, color: STEEL, ratings: [], price: null, mass: estimatedMass(volumeOf(geometry)),
    sourceIds: [inch ? table!.finished ? 'aft-hexnut' : 'fasten-b1822-11' : 'eu-iso4032', 'mechaflow-estimate'],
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

const BRASS = '#c2a14d', ALUMINIUM = '#b9c1c9';
const SPRING_COLORS: Record<string, string> = { green: '#3f8f57', blue: '#3d6cae', red: '#ad4a40', yellow: '#bf9f34' };
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** An insert, a rivet, a die spring or a coupling as a library part. */
function fittingItem(reference: FittingReference): LibraryItem {
  const geometry = fittingGeometry(reference), volume = volumeOf(geometry);
  const common = {
    itemId: fittingItemId(reference), version: '1.0.0', category: reference.component, name: capitalized(fittingName(reference)),
    designation: fittingDesignation(reference), geometry, price: null,
  };
  switch (reference.component) {
    case 'insert': {
      const size = insertSize(reference.thread, reference.lengthMm)!;
      return factsWithMass({
        ...common, thread: threadKey(reference.thread), lengthMm: size.lengthMm, color: BRASS, ratings: [],
        facts: [['Thread', `${reference.thread}`], ['Length', `${size.lengthMm} mm`], ['Outside', `Ø${size.outerMm} mm over the knurls`], ['Hole', `Ø${size.holeMm} mm`], ['Wall round the hole', `${size.wallMm} mm at least`]],
        mass: estimatedMass(volume, 0.0085, 'a brass sleeve'), sourceIds: [insertSourceId, ESTIMATED_MASS_SOURCE],
      });
    }
    case 'rivet': {
      const size = rivetSize(reference.diameterMm)!, grip = rivetGrip(reference.diameterMm, reference.lengthMm)!;
      const load = (quantity: 'shearN' | 'axialN', limit: number, label: string): Rating => ({
        quantity, limit, label, sourceId: rivetSourceId, basis: `ISO 15977 least ${label.toLowerCase()} of a class ${reference.strengthClass} AlA/St rivet, tested in one shear plane or one pull.`,
      });
      return factsWithMass({
        ...common, lengthMm: reference.lengthMm, color: ALUMINIUM,
        facts: [['Diameter', `Ø${size.diameterMm} mm`], ['Nominal length', `${reference.lengthMm} mm`], ['Grip', `${grip.fromMm} to ${grip.toMm} mm`], ['Head', `Ø${size.headMm} × ${size.headHeightMm} mm`], ['Hole', `Ø${size.holeMm} to ${size.holeMaxMm} mm`], ['Blind side', `up to ${reference.lengthMm + size.blindMm} mm before setting`]],
        ratings: [load('shearN', size.shearN[reference.strengthClass], 'Shear load'), load('axialN', size.tensileN[reference.strengthClass], 'Tensile load')],
        mass: estimatedMass(volume, 0.0027, 'solid aluminium'), sourceIds: [rivetSourceId, ESTIMATED_MASS_SOURCE],
      });
    }
    case 'spring': {
      const size = springSize(reference)!, info = springSeriesInfo[reference.series];
      return factsWithMass({
        ...common, lengthMm: size.lengthMm, color: SPRING_COLORS[info.color],
        facts: [['Series', `${info.label}, ${info.color}`], ['Hole', `Ø${size.holeMm} mm`], ['Rod', `Ø${size.rodMm} mm`], ['Free length', `${size.lengthMm} mm`], ['Spring rate', `${size.rateNmm} N/mm, ±${springRateTolerance * 100}%`], ['Longest-life deflection', `${size.longLifeMm} mm`], ['Most deflection', `${size.maxMm} mm`]],
        ratings: [{ quantity: 'axialN', limit: Math.round(size.rateNmm * size.maxMm), label: 'Largest working force', sourceId: springSourceId, derived: true, basis: `${size.rateNmm} N/mm × ${size.maxMm} mm, the most deflection the series allows.` }],
        mass: estimatedMass(volume / 2, STEEL_G_PER_MM3, 'a steel coil filling half its tube'), sourceIds: [springSourceId, ESTIMATED_MASS_SOURCE],
      });
    }
    case 'coupling': {
      const hub = couplingHub(reference.sizeMm)!, rating = spiderRating(reference.spider, reference.sizeMm)!;
      return factsWithMass({
        ...common, lengthMm: hub.lengthMm, color: ALUMINIUM,
        facts: [['Bores', `${reference.boreMm} mm and ${reference.matingBoreMm} mm`], ['Outside', `Ø${reference.sizeMm} mm`], ['Length', `${hub.lengthMm} mm`], ['Shaft depth in each hub', `${hub.hubMm} mm`], ['Spider', spiderLabel(reference.spider)], ['Peak torque', `${rating.peakNm} N·m`], ['Misalignment', `${rating.angularDeg}° angular, ${rating.parallelMm} mm parallel`]],
        ratings: [
          { quantity: 'torqueNm', limit: rating.nominalNm, label: 'Nominal torque', sourceId: couplingSourceIds[1], basis: `The maker's nominal torque of a ${reference.spider} spider of this size; the spider limits the coupling.` },
          { quantity: 'speedRpm', limit: couplingMaxSpeedRpm, label: 'Maximum speed', sourceId: couplingSourceIds[1], basis: 'The maker\'s maximum speed.' },
        ],
        mass: estimatedMass(volume, 0.00278, 'aluminium hubs'), sourceIds: [...couplingSourceIds, ESTIMATED_MASS_SOURCE],
      });
    }
  }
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
/** The library part a standard part's reference names. */
export const referenceItemId = (reference: ComponentReference): string =>
  isFittingReference(reference) ? fittingItemId(reference) : isPin(reference) ? pinItemId(reference) : screwItemId(reference);
/** The reference a pin's id stands for. */
export function pinOfItemId(itemId: string): PinReference | undefined {
  const [prefix, type, diameter, length, grade] = itemId.split('~');
  if (prefix !== 'pin') return undefined;
  const reference: PinReference = { component: 'pin', type: type as PinType, diameterMm: Number(diameter), lengthMm: Number(length), grade: grade as PinReference['grade'] };
  return reference.lengthMm > 0 && !pinProblem(reference) ? reference : undefined;
}
/** The nut that goes with a screw of this thread, and of this kind where the kind matters. */
export const nutItemId = (designation: string, type?: ScrewType): string | undefined => {
  if (seeded.nuts.sizes.some(size => size.thread === threadKey(designation))) return `iso4032-${threadKey(designation).toLowerCase()}-${seeded.nuts.propertyClass}`;
  return nutItem(designation, type === 'hex')?.itemId;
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
  const [prefix, designation, variant] = itemId.split('~');
  const reference = prefix === 'screw' ? screwOfItemId(itemId) : undefined;
  const pin = prefix === 'pin' ? pinOfItemId(itemId) : undefined;
  const fitting = fittingOfItemId(itemId);
  const item = reference ? screwItem(reference)
    : pin ? pinItem(pin)
      : fitting ? fittingItem(fitting)
        : prefix === 'nut' ? nutItem(designation, variant === 'hex')
          : prefix === 'washer' ? washerItem(designation) : undefined;
  if (['screw', 'pin', 'nut', 'washer', 'insert', 'rivet', 'spring', 'coupling'].includes(prefix)) made.set(itemId, item);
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
