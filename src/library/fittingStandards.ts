/* Heat-set threaded inserts, blind rivets (ISO 15977), die springs (ISO 10243) and jaw couplings: what a
 * referenced size means. A hole or a fastener feature stores only the reference; the sizes it comes in, the
 * hole it wants and what it takes all come from the cited tables that the screws and pins are in.
 * `standards.ts` hands these references to this file. See docs/standard-parts.md. */
import data from '../../data/standard-components.seed.json';
import type { CouplingReference, FittingReference, InsertReference, RivetReference, SpiderGrade, SpringReference, SpringSeries } from '../precision/documents';

const SAME_MM = 1e-3;
const same = (a: number, b: number) => Math.abs(a - b) < SAME_MM;
const nominalOf = (thread: string) => thread.split('x')[0];

/* Heat-set inserts */

export interface InsertSize {
  thread: string;
  lengthMm: number;
  /** Across its knurls. */
  outerMm: number;
  pilotMm: number;
  /** The hole it is pressed into. */
  holeMm: number;
  /** The least material its maker asks for round that hole. */
  wallMm: number;
}
export const insertSourceId = data.threadedInserts.sourceId;
const inserts: InsertSize[] = Object.entries(data.threadedInserts.sizes as Record<string, number[][]>).flatMap(([thread, rows]) =>
  rows.map(([lengthMm, outerMm, pilotMm, holeMm, wallMm]) => ({ thread, lengthMm, outerMm, pilotMm, holeMm, wallMm })));
export const insertThreads: string[] = Object.keys(data.threadedInserts.sizes);
export const insertLengths = (thread: string): number[] => inserts.filter(item => item.thread === thread).map(item => item.lengthMm);
export const insertSize = (thread: string, lengthMm: number): InsertSize | undefined => inserts.find(item => item.thread === thread && same(item.lengthMm, lengthMm));
/** The reference for a thread's insert: the length asked for, or the longest its maker has. */
export function insertReferenceFor(thread: string, lengthMm?: number): InsertReference {
  const offered = insertThreads.includes(thread) ? thread : 'M3x0.5';
  const lengths = insertLengths(offered);
  return { component: 'insert', thread: offered, lengthMm: lengthMm !== undefined && lengths.includes(lengthMm) ? lengthMm : Math.max(...lengths) };
}
export const insertName = ({ thread, lengthMm }: InsertReference): string => `${nominalOf(thread)} × ${lengthMm} heat-set threaded insert`;

/* Blind rivets */

export interface RivetSize {
  diameterMm: number;
  holeMm: number;
  /** The widest hole the standard allows. */
  holeMaxMm: number;
  headMm: number;
  headHeightMm: number;
  /** How far the body and mandrel end can reach past the nominal length on the blind side, at most. */
  blindMm: number;
  shearN: Record<RivetReference['strengthClass'], number>;
  tensileN: Record<RivetReference['strengthClass'], number>;
  /** Each nominal length with the thinnest and thickest material it grips. */
  grips: { lengthMm: number; fromMm: number; toMm: number }[];
}
export const rivetSourceId = data.blindRivets.sourceId;
type RivetRow = Omit<RivetSize, 'diameterMm' | 'holeMm' | 'holeMaxMm' | 'grips'> & { holeMm: number[]; gripsMm: number[][] };
const rivets: RivetSize[] = Object.entries(data.blindRivets.sizes as unknown as Record<string, RivetRow>).map(([diameter, { holeMm, gripsMm, ...row }]) => ({
  ...row, diameterMm: Number(diameter), holeMm: holeMm[0], holeMaxMm: holeMm[1], grips: gripsMm.map(([lengthMm, fromMm, toMm]) => ({ lengthMm, fromMm, toMm })),
})).sort((a, b) => a.diameterMm - b.diameterMm);
export const rivetDiameters = rivets.map(item => item.diameterMm);
export const rivetClasses: RivetReference['strengthClass'][] = ['L', 'H'];
export const rivetSize = (diameterMm: number): RivetSize | undefined => rivets.find(item => same(item.diameterMm, diameterMm));
export const rivetLengths = (diameterMm: number): number[] => rivetSize(diameterMm)?.grips.map(item => item.lengthMm) ?? [];
export const rivetGrip = (diameterMm: number, lengthMm: number) => rivetSize(diameterMm)?.grips.find(item => same(item.lengthMm, lengthMm));
/** Whether a rivet of this length grips material this thick. */
export const rivetGrips = (diameterMm: number, lengthMm: number, thickMm: number): boolean => {
  const grip = rivetGrip(diameterMm, lengthMm);
  return Boolean(grip && thickMm >= grip.fromMm - SAME_MM && thickMm <= grip.toMm + SAME_MM);
};
export function rivetReferenceFor(diameterMm: number, held?: { strengthClass?: RivetReference['strengthClass']; lengthMm?: number | null }): RivetReference {
  const size = rivets.reduce((best, item) => Math.abs(item.diameterMm - diameterMm) < Math.abs(best.diameterMm - diameterMm) ? item : best);
  const lengths = size.grips.map(item => item.lengthMm), asked = held?.lengthMm ?? 10;
  return { component: 'rivet', diameterMm: size.diameterMm, strengthClass: held?.strengthClass ?? 'L', lengthMm: lengths.reduce((best, item) => Math.abs(item - asked) < Math.abs(best - asked) ? item : best) };
}
export const rivetName = ({ diameterMm, lengthMm, strengthClass }: Omit<RivetReference, 'lengthMm'> & { lengthMm: number | null }): string =>
  `Ø${diameterMm}${lengthMm === null ? '' : ` × ${lengthMm}`} blind rivet, class ${strengthClass}`;

/* Die springs */

interface SeriesInfo { label: string; color: string; deflectionShare: number[] }
export const springSourceId = data.dieSprings.sourceId;
export const springSeriesInfo = data.dieSprings.series as Record<SpringSeries, SeriesInfo>;
export const springSeriesIds = Object.keys(data.dieSprings.series) as SpringSeries[];
export const springLengths: number[] = data.dieSprings.lengthsMm;
const springHoleData = data.dieSprings.holes as unknown as Record<string, { rodMm: number; rateNmm: Record<SpringSeries, number[]> }>;
export const springHoles: number[] = Object.keys(springHoleData).map(Number).sort((a, b) => a - b);
export const springRateTolerance = data.dieSprings.rateToleranceShare;

export interface SpringSize {
  series: SpringSeries;
  holeMm: number;
  lengthMm: number;
  rodMm: number;
  rateNmm: number;
  /** The deflection the maker allows for its longest life, and the most it allows at all. */
  longLifeMm: number;
  maxMm: number;
}
export function springSize({ series, holeMm, lengthMm }: Omit<SpringReference, 'component'>): SpringSize | undefined {
  const hole = springHoleData[String(holeMm)], at = springLengths.findIndex(item => same(item, lengthMm)), info = springSeriesInfo[series];
  if (!hole || at < 0 || !info) return undefined;
  const share = (value: number) => Math.round(value * lengthMm * 100) / 100;
  return { series, holeMm, lengthMm, rodMm: hole.rodMm, rateNmm: hole.rateNmm[series][at], longLifeMm: share(info.deflectionShare[0]), maxMm: share(Math.max(...info.deflectionShare)) };
}
export function springReferenceFor(holeMm: number, held?: { series?: SpringSeries; lengthMm?: number }): SpringReference {
  const hole = springHoles.reduce((best, item) => Math.abs(item - holeMm) < Math.abs(best - holeMm) ? item : best);
  const asked = held?.lengthMm ?? 38;
  return { component: 'spring', series: held?.series ?? 'medium', holeMm: hole, lengthMm: springLengths.reduce((best, item) => Math.abs(item - asked) < Math.abs(best - asked) ? item : best) };
}
export const springName = ({ series, holeMm, lengthMm }: SpringReference): string => `${springSeriesInfo[series].label.toLowerCase()} die spring ${holeMm} × ${lengthMm}`;

/* Jaw couplings */

interface HubInfo { model: string; spiderModel: string; lengthMm: number; hubMm: number; boresMm: number[] }
export const couplingSourceIds = [data.jawCouplings.sourceId, data.jawCouplings.spiderSourceId];
export const couplingMaxSpeedRpm = data.jawCouplings.maxSpeedRpm;
const hubs = data.jawCouplings.sizes as unknown as Record<string, HubInfo>;
const spiders = data.jawCouplings.spiders as unknown as Record<SpiderGrade, { label: string; sizes: Record<string, number[]> }>;
export const couplingSizes: number[] = Object.keys(hubs).map(Number).sort((a, b) => a - b);
export const spiderGrades = Object.keys(spiders) as SpiderGrade[];
export const spiderLabel = (spider: SpiderGrade): string => spiders[spider].label;
export const couplingHub = (sizeMm: number): HubInfo | undefined => hubs[String(sizeMm)];
export interface SpiderRating { nominalNm: number; peakNm: number; angularDeg: number; parallelMm: number }
export function spiderRating(spider: SpiderGrade, sizeMm: number): SpiderRating | undefined {
  const row = spiders[spider]?.sizes[String(sizeMm)];
  return row && { nominalNm: row[0], peakNm: row[1], angularDeg: row[2], parallelMm: row[3] };
}
/** The size nearest `sizeMm` with both bores nearest those asked for. */
export function couplingReferenceFor(sizeMm: number, held?: Partial<Omit<CouplingReference, 'component' | 'sizeMm'>>): CouplingReference {
  const size = couplingSizes.reduce((best, item) => Math.abs(item - sizeMm) < Math.abs(best - sizeMm) ? item : best);
  const bores = hubs[String(size)].boresMm;
  const near = (asked: number) => bores.reduce((best, item) => Math.abs(item - asked) < Math.abs(best - asked) ? item : best);
  return { component: 'coupling', sizeMm: size, boreMm: near(held?.boreMm ?? 5), matingBoreMm: near(held?.matingBoreMm ?? 8), spider: held?.spider ?? '92Y' };
}
export const couplingName = ({ sizeMm, boreMm, matingBoreMm }: CouplingReference): string => `Jaw coupling ${boreMm} × ${matingBoreMm} mm, Ø${sizeMm}`;

/* Any of them */

/** Why the tables have no such part, or null. */
export function fittingProblem(reference: FittingReference): string | null {
  switch (reference.component) {
    case 'insert': return insertSize(reference.thread, reference.lengthMm) ? null : `The table has no ${nominalOf(reference.thread)} insert ${reference.lengthMm} mm long.`;
    case 'rivet': return rivetGrip(reference.diameterMm, reference.lengthMm) ? null : `ISO 15977 has no Ø${reference.diameterMm} rivet ${reference.lengthMm} mm long.`;
    case 'spring': return springSize(reference) ? null : `The table has no ${reference.series} die spring for a ${reference.holeMm} mm hole, ${reference.lengthMm} mm long.`;
    case 'coupling': {
      const bores = couplingHub(reference.sizeMm)?.boresMm;
      if (!bores) return `The table has no jaw coupling ${reference.sizeMm} mm across.`;
      const wrong = [reference.boreMm, reference.matingBoreMm].find(bore => !bores.includes(bore));
      return wrong === undefined ? null : `The ${reference.sizeMm} mm coupling has no ${wrong} mm bore: its bores are ${bores.join(', ')} mm.`;
    }
  }
}

/** What each is called by its standard, or by its maker where no standard covers it. */
export function fittingDesignation(reference: FittingReference): string {
  switch (reference.component) {
    case 'insert': return `CNC Kitchen heat-set insert ${nominalOf(reference.thread)} × ${reference.lengthMm}`;
    case 'rivet': return `ISO 15977 - ${reference.diameterMm} × ${reference.lengthMm} - AlA/St - ${reference.strengthClass}`;
    case 'spring': return `ISO 10243 ${springSeriesInfo[reference.series].color} die spring ${reference.holeMm} × ${reference.lengthMm}`;
    case 'coupling': {
      const hub = couplingHub(reference.sizeMm)!;
      return `Ruland ${hub.model}-${reference.boreMm}-A + ${hub.model}-${reference.matingBoreMm}-A + ${hub.spiderModel}-${reference.spider}`;
    }
  }
}
export function fittingName(reference: InsertReference | SpringReference | CouplingReference | (Omit<RivetReference, 'lengthMm'> & { lengthMm: number | null })): string {
  switch (reference.component) {
    case 'insert': return insertName(reference);
    case 'rivet': return rivetName(reference);
    case 'spring': return springName(reference);
    case 'coupling': return couplingName(reference);
  }
}

/** The hole a part is made for wants: an insert's installation hole, a rivet's drill size, a spring's pocket. */
export function fittingHoleMm(reference: InsertReference | Omit<RivetReference, 'lengthMm'> | SpringReference): number | undefined {
  switch (reference.component) {
    case 'insert': return insertSize(reference.thread, reference.lengthMm)?.holeMm;
    case 'rivet': return rivetSize(reference.diameterMm)?.holeMm;
    case 'spring': return springHoles.includes(reference.holeMm) ? reference.holeMm : undefined;
  }
}

export const isFittingReference = (reference: { component?: string }): reference is FittingReference =>
  ['insert', 'rivet', 'spring', 'coupling'].includes(reference.component ?? '');

export function fittingItemId(reference: FittingReference): string {
  switch (reference.component) {
    case 'insert': return ['insert', reference.thread, reference.lengthMm].join('~');
    case 'rivet': return ['rivet', reference.diameterMm, reference.lengthMm, reference.strengthClass].join('~');
    case 'spring': return ['spring', reference.series, reference.holeMm, reference.lengthMm].join('~');
    case 'coupling': return ['coupling', reference.sizeMm, reference.boreMm, reference.matingBoreMm, reference.spider].join('~');
  }
}
/** The reference a part's id stands for, where the table has it. */
export function fittingOfItemId(itemId: string): FittingReference | undefined {
  const [prefix, a, b, c, d] = itemId.split('~');
  const found: FittingReference | undefined = prefix === 'insert' ? { component: 'insert', thread: a, lengthMm: Number(b) }
    : prefix === 'rivet' ? { component: 'rivet', diameterMm: Number(a), lengthMm: Number(b), strengthClass: c as RivetReference['strengthClass'] }
      : prefix === 'spring' ? { component: 'spring', series: a as SpringSeries, holeMm: Number(b), lengthMm: Number(c) }
        : prefix === 'coupling' ? { component: 'coupling', sizeMm: Number(a), boreMm: Number(b), matingBoreMm: Number(c), spider: d as SpiderGrade } : undefined;
  if (!found || fittingItemId(found) !== itemId || fittingProblem(found)) return undefined;
  if (found.component === 'rivet' && !rivetClasses.includes(found.strengthClass)) return undefined;
  if (found.component === 'coupling' && !spiderGrades.includes(found.spider)) return undefined;
  return found;
}

/** The part a new fitting of one kind starts as. */
export function newFitting(component: FittingReference['component']): FittingReference {
  switch (component) {
    case 'insert': return insertReferenceFor('M3x0.5');
    case 'rivet': return rivetReferenceFor(4);
    case 'spring': return springReferenceFor(16);
    case 'coupling': return couplingReferenceFor(19.1);
  }
}
