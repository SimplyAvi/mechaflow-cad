/* O-rings, gasket cord and the grooves they sit in. A groove stores only the seal it is made for, plus
 * whatever the designer typed over; its depth, width and limits come from the cited tables here, so
 * changing the seal moves the groove with it. AS568 rings follow Parker's handbook; metric rings and
 * cord follow Trelleborg's catalog, after ISO 3601-2. See docs/seals.md. */
import data from '../../data/standard-components.seed.json';
import type { GroovePlacement, PartFeature, SealGrooveFeature, SealPath, SealReference } from '../precision/documents';

const INCH_MM = 25.4;
const round = (value: number, places = 3) => Math.round(value * 10 ** places) / 10 ** places;
const EPSILON = 1e-6;

/** The most of a groove a ring may fill: Parker asks for at least a tenth left empty (handbook 3.7). */
export const MAX_FILL_PERCENT = 90;
/** The least of a wall or floor that counts as being there: it only tells a wall from none. */
export const MIN_WALL_MM = 0.01;
/** Below this inside diameter both makers say the usual stretch cannot always be held. */
export const SMALL_RING_MM = 20;

interface ParkerGland { depthIn: number[]; widthIn: number[]; radiusIn: number[]; squeezePct: number[]; gasWidthIn?: number[]; clearanceIn?: number[] }
interface ParkerSeries { first: string; last: string; crossSectionIn: number; face: ParkerGland; radial: ParkerGland }
const parker = data.seals.parkerGlands as ParkerSeries[];
const dashes = data.seals.as568InsideDiameterIn as Record<string, number>;
const housing = data.seals.metricHousingMm;
const compression = data.seals.metricCompressionPct;

/** How far each maker wants a ring stretched, in percent: over a shaft groove's floor, and off a face groove's
 * inner wall under pressure from outside, with the stretch a groove of no given diameter is sized for. */
const stretchLimits: Record<Gland['sourceId'], { shaft: [number, number]; wall: [number, number]; wallAim: number }> = {
  'parker-ord5700': { shaft: [0, 5], wall: [0, 3], wallAim: 0 },
  'trelleborg-oring-2024': { shaft: [2, 8], wall: [1, 3], wallAim: 2 },
};

const seriesOfDash = (dash: string): ParkerSeries | undefined =>
  dash in dashes ? parker.find(series => Number(dash) >= Number(series.first) && Number(dash) <= Number(series.last)) : undefined;

export interface As568Size { dash: string; insideDiameterMm: number; crossSectionMm: number }
export const as568Sizes: As568Size[] = Object.entries(dashes)
  .map(([dash, inches]) => ({ dash, insideDiameterMm: round(inches * INCH_MM), crossSectionMm: round(seriesOfDash(dash)!.crossSectionIn * INCH_MM, 2) }))
  .sort((a, b) => Number(a.dash) - Number(b.dash));

/** The cross-sections metric rings are offered in (ISO 3601-1). */
export const metricSections = [1.8, 2.65, 3.55, 5.3, 7];
/** Cord comes in those and in the inch ring sections. */
export const cordSections = [1.78, 1.8, 2.62, 2.65, 3.53, 3.55, 5.3, 5.33, 6.99, 7];

export interface SealSize { crossSectionMm: number; /** Null for cord, which is cut to the groove. */ insideDiameterMm: number | null }

export function sealSize(seal: SealReference): SealSize | null {
  if (seal.series === 'as568') {
    const size = as568Sizes.find(item => item.dash === seal.dash);
    return size ? { crossSectionMm: size.crossSectionMm, insideDiameterMm: size.insideDiameterMm } : null;
  }
  if (!housing.some(row => Math.abs(row[0] - seal.crossSectionMm) < EPSILON)) return null;
  return { crossSectionMm: seal.crossSectionMm, insideDiameterMm: seal.series === 'metric' ? seal.insideDiameterMm : null };
}

/** A seal's size in a few characters, for the tree. */
export function sealLabel(seal: SealReference): string {
  if (seal.series === 'as568') return `AS568-${seal.dash}`;
  if (seal.series === 'metric') return `${round(seal.insideDiameterMm, 2)} × ${seal.crossSectionMm}`;
  return `Ø${seal.crossSectionMm} cord`;
}

/** What the seal is bought as. */
export function sealName(seal: SealReference): string {
  const size = sealSize(seal);
  if (seal.series === 'as568') return `AS568-${seal.dash} O-ring`;
  if (seal.series === 'metric') return `O-ring ${round(seal.insideDiameterMm, 2)} × ${seal.crossSectionMm} mm`;
  return `O-ring cord Ø${size?.crossSectionMm ?? seal.crossSectionMm} mm`;
}

/* The groove a seal wants */

export interface Gland {
  /** From the groove floor to the mating surface: what the ring is squeezed into. */
  depthMm: number;
  widthMm: number;
  /** Parker's narrower face groove for vacuum and gases. */
  gasWidthMm?: number;
  cornerRadiusMm: number;
  /** The room left between this part and the one it seals against. */
  gapMm: number;
  squeezePct: [number, number];
  sourceId: 'parker-ord5700' | 'trelleborg-oring-2024';
  basis: string;
}

const middle = ([low, high]: number[]) => (low + high) / 2;

/** Metric compression limits between the tabulated sections lie on the straight line between them. */
function compressionAt(crossSectionMm: number, application: 'axial' | 'radial'): [number, number] {
  const above = compression.findIndex(row => row.crossSectionMm >= crossSectionMm);
  const to = compression[above < 0 ? compression.length - 1 : above], from = compression[above > 0 ? above - 1 : 0];
  const span = to.crossSectionMm - from.crossSectionMm;
  const share = span ? Math.min(1, Math.max(0, (crossSectionMm - from.crossSectionMm) / span)) : 0;
  return [0, 1].map(i => round(from[application][i] + (to[application][i] - from[application][i]) * share, 1)) as [number, number];
}

/** The published groove for a seal, on a flat face or round a shaft or bore. Null when the seal is not in the tables. */
export function glandFor(seal: SealReference, on: GroovePlacement['on']): Gland | null {
  const size = sealSize(seal);
  if (!size) return null;
  if (seal.series === 'as568') {
    const series = seriesOfDash(seal.dash)!, radial = on === 'round', row = radial ? series.radial : series.face;
    // A radial groove takes the low end of the chart's bands, which is what design table 4-2 dimensions;
    // a face groove the middle of them.
    const pick = radial ? (band: number[]) => band[0] : middle;
    const mm = (inches: number) => round(inches * INCH_MM, 3);
    return {
      depthMm: mm(pick(row.depthIn)), widthMm: mm(pick(row.widthIn)), cornerRadiusMm: mm(middle(row.radiusIn)),
      ...row.gasWidthIn && { gasWidthMm: mm(middle(row.gasWidthIn)) },
      gapMm: row.clearanceIn ? mm(row.clearanceIn[0] / 2) : 0,
      squeezePct: row.squeezePct as [number, number], sourceId: 'parker-ord5700',
      basis: `Parker O-Ring Handbook, design chart ${radial ? '4-2 (static radial seal)' : '4-3 (face seal)'}`,
    };
  }
  const [, staticDepth, radialWidth, axialDepth, axialWidth, radius] = housing.find(row => Math.abs(row[0] - size.crossSectionMm) < EPSILON)!;
  const radial = on === 'round';
  return {
    depthMm: radial ? staticDepth : axialDepth, widthMm: radial ? radialWidth : axialWidth, cornerRadiusMm: radius, gapMm: 0,
    squeezePct: compressionAt(size.crossSectionMm, radial ? 'radial' : 'axial'), sourceId: 'trelleborg-oring-2024',
    basis: `Trelleborg O-Rings catalog, table 23 and figure 18 (static ${radial ? 'radial' : 'axial'}), after ISO 3601-2`,
  };
}

/** A groove as it is to be cut: the published figures, with what the designer typed in their place. */
export interface Groove {
  size: SealSize;
  gland: Gland;
  /** How deep it is cut into this part. */
  depthMm: number;
  widthMm: number;
  gapMm: number;
  squeezePct: [number, number];
}

type GrooveSpec = Pick<SealGrooveFeature, 'seal' | 'placement' | 'depthMm' | 'widthMm' | 'gapMm' | 'squeeze'>;

export function grooveOf({ seal, placement, depthMm, widthMm, gapMm, squeeze }: GrooveSpec): Groove | null {
  const size = sealSize(seal), gland = glandFor(seal, placement.on);
  if (!size || !gland) return null;
  const gap = gapMm ?? gland.gapMm;
  return {
    size, gland, gapMm: gap, depthMm: depthMm ?? round(gland.depthMm - gap, 3), widthMm: widthMm ?? gland.widthMm,
    squeezePct: [squeeze?.minPercent ?? gland.squeezePct[0], squeeze?.maxPercent ?? gland.squeezePct[1]],
  };
}

/** A groove along the shaft or bore it is cut in, and how far blends on its edges may part it from that round face. */
export interface GrooveSpan { low: number; high: number; reachMm: number }

/** Where a groove lies along its shaft or bore, from a point of its floor and one of its flat walls. */
export function grooveSpan(seal: SealGrooveFeature, features: PartFeature[], floorAtMm: number, wallAtMm: number): GrooveSpan | null {
  const groove = grooveOf(seal);
  if (!groove) return null;
  const low = floorAtMm > wallAtMm ? wallAtMm : wallAtMm - groove.widthMm;
  const made = new Set([seal.id]);
  let reachMm = 0;
  for (const feature of features) {
    if (feature.kind !== 'fillet' && feature.kind !== 'chamfer') continue;
    if (!feature.edges.some(edge => edge.faces.some(face => made.has(face.featureId)))) continue;
    made.add(feature.id);
    reachMm += feature.kind === 'fillet' ? feature.radiusMm : feature.distanceMm;
  }
  return { low, high: low + groove.widthMm, reachMm };
}

/** The whole walls of a shaft or bore along its axis, in order: grooves in it part its faces, not its wall, and a
 * groove flush against a shoulder or a hole's floor is the end of the wall. Any other gap parts two walls. */
export function wholeWalls<T extends { low: number; high: number }>(pieces: T[], grooves: GrooveSpan[]): { low: number; high: number; pieces: T[] }[] {
  const walls: (GrooveSpan & { pieces: T[] })[] = [];
  const spans = [...pieces.map(piece => ({ low: piece.low, high: piece.high, reachMm: 0, pieces: [piece] })), ...grooves.map(groove => ({ ...groove, pieces: [] }))];
  for (const span of spans.sort((a, b) => a.low - b.low)) {
    const last = walls[walls.length - 1];
    if (last && span.low - span.reachMm <= last.high + last.reachMm + EPSILON) {
      if (span.high > last.high) Object.assign(last, { high: span.high, reachMm: span.reachMm });
      last.pieces.push(...span.pieces);
    } else walls.push(span);
  }
  return walls.filter(wall => wall.pieces.length);
}

/** The diameter of a round face groove's center line: what was typed, else the one that seats the ring
 * against the wall the pressure pushes it to. Null for cord with no diameter given. */
export function centerlineMm(path: Extract<SealPath, { shape: 'circle' }>, pressure: 'internal' | 'external', { size, widthMm, gland }: Groove): number | null {
  if (path.diameterMm !== undefined) return path.diameterMm;
  if (size.insideDiameterMm === null) return null;
  return pressure === 'internal' ? size.insideDiameterMm + 2 * size.crossSectionMm - widthMm : size.insideDiameterMm * (1 + stretchLimits[gland.sourceId].wallAim / 100) + widthMm;
}

/** How long the groove's center line is: the length of cord a gasket takes. */
export function pathLengthMm(path: SealPath, centerline: number | null): number {
  if (path.shape === 'circle') return Math.PI * (centerline ?? 0);
  return 2 * (path.lengthMm + path.widthMm) - (8 - 2 * Math.PI) * path.cornerRadiusMm;
}

/** Why this groove cannot be cut, in words, or null. */
export function grooveProblem(spec: GrooveSpec): string | null {
  const groove = grooveOf(spec), { placement, seal } = spec;
  if (!groove) return seal.series === 'as568' ? `There is no AS568-${seal.dash} in the table.` : 'That cross-section is not in the table.';
  if (!(groove.depthMm > 0)) return 'The groove would have no depth. Lower the gap or type a depth.';
  if (groove.squeezePct[0] >= groove.squeezePct[1]) return 'The least squeeze must be under the most.';
  if (placement.on === 'round') return seal.series === 'cord' ? 'A cord gasket sits on a flat face. Choose a ring size for a shaft or bore.' : null;
  const { path } = placement;
  if (path.shape === 'circle') {
    const center = centerlineMm(path, placement.pressure, groove);
    if (center === null) return 'Give the groove a diameter.';
    return center > groove.widthMm + 2 * MIN_WALL_MM ? null : 'The groove is wider than its ring: it has no inner wall. Choose a larger diameter.';
  }
  if (seal.series !== 'cord') return 'A rectangular path takes cord. Choose cord gasket, or a round groove for a ring.';
  if (!(path.cornerRadiusMm > groove.widthMm / 2 + MIN_WALL_MM)) return 'The corner radius must be over half the groove width, so the inner corner stays round.';
  if (2 * path.cornerRadiusMm > Math.min(path.lengthMm, path.widthMm)) return 'The corners are larger than the rectangle. Lower the corner radius.';
  return null;
}

/* Whether it seals */

/** The round face a radial groove is cut in: a shaft (outside) or a bore (inside). */
export interface SealSurface { diameterMm: number; internal: boolean }

export interface SealMeasure {
  id: 'squeeze' | 'fill' | 'stretch' | 'fit';
  name: string;
  percent: number;
  min: number | null;
  max: number;
  /** Percentage points inside the nearer limit; negative is that far outside. A floor of nothing is not a
   * limit to keep clear of, so a fit that starts at 0% counts its room to the most. */
  margin: number;
  ok: boolean;
  /** What to change when it is outside. */
  fix: string;
}

export interface SealJudgement {
  groove: Groove;
  state: 'pass' | 'fail';
  measures: SealMeasure[];
  cautions: string[];
  /** For cord: the length to cut. */
  cordLengthMm: number | null;
}

function measure(id: SealMeasure['id'], name: string, percent: number, min: number | null, max: number, fixes: { low?: string; high: string }): SealMeasure {
  const above = max - percent, below = min === null ? Infinity : percent - min;
  const margin = min === 0 && below >= -EPSILON ? above : Math.min(above, below);
  const ok = margin >= -EPSILON;
  return { id, name, percent: round(percent, 1), min, max, margin: round(margin, 1), ok, fix: ok ? '' : min !== null && percent < min ? fixes.low! : fixes.high };
}

/** How far a ring is stretched over a shaft groove's floor, or squeezed into a bore groove's, in percent. */
const roundFitPercent = (insideMm: number, sectionMm: number, bottomMm: number, internal: boolean): number =>
  internal ? ((insideMm + 2 * sectionMm) / bottomMm - 1) * 100 : (bottomMm / insideMm - 1) * 100;

/** The least and most of that a ring may have: over a shaft by its maker, in a bore by its inside diameter. */
const roundFitLimits = (insideMm: number, sourceId: Gland['sourceId'], internal: boolean): [number, number] =>
  internal ? [0, insideMm > 250 ? 3 : 5] : stretchLimits[sourceId].shaft;

/** Squeeze, how full the groove is, and how far the ring is pulled or pushed to sit in it, all at nominal
 * sizes. Null when the seal is unknown, or a radial groove's shaft or bore is not known. */
export function judgeGroove(spec: GrooveSpec, surface: SealSurface | null): SealJudgement | null {
  const groove = grooveOf(spec);
  const { placement } = spec;
  if (!groove || (placement.on === 'round' && !surface)) return null;
  const { size: { crossSectionMm: section, insideDiameterMm: inside }, depthMm, widthMm, gapMm, gland } = groove;
  const height = depthMm + gapMm;
  const measures: SealMeasure[] = [
    measure('squeeze', 'Squeeze', (section - height) / section * 100, ...groove.squeezePct, {
      low: 'Make the groove shallower, or use a thicker ring.',
      high: 'Make the groove deeper, or use a thinner ring.',
    }),
    measure('fill', 'Gland fill', Math.PI / 4 * section ** 2 / (widthMm * height) * 100, null, MAX_FILL_PERCENT, { high: 'Make the groove wider.' }),
  ];
  const cautions: string[] = [];
  if (inside !== null) {
    const outside = inside + 2 * section;
    const small = inside < SMALL_RING_MM;
    if (placement.on === 'round') {
      const bore = surface!.internal;
      const bottom = surface!.diameterMm + (bore ? 2 : -2) * depthMm;
      // A shaft groove pulls the ring over its floor; a bore groove pushes the ring into it.
      const percent = roundFitPercent(inside, section, bottom, bore);
      const [min, max] = roundFitLimits(inside, gland.sourceId, bore);
      const fit = measure('stretch', bore ? 'Ring squeezed into the bore groove' : 'Ring stretch on the shaft', percent, min, max, {
        low: bore ? 'The ring is too small to stay against the groove floor. Choose a larger ring.' : 'The ring is not stretched enough to stay tight on the groove floor. Choose a smaller ring.',
        high: bore ? 'Choose a smaller ring.' : 'Choose a larger ring.',
      });
      measures.push(fit);
      // The makers allow a small ring a wider range without naming a figure, so it still fails here, and is said.
      if (!fit.ok && small && percent > 0) cautions.push(`This ring is under ${SMALL_RING_MM} mm inside, where the usual ${min}–${max}% cannot always be held. The maker allows a wider range there without giving a figure.`);
    } else if (placement.path.shape === 'circle') {
      const center = centerlineMm(placement.path, placement.pressure, groove)!;
      const internal = placement.pressure === 'internal';
      const wall = internal ? center + widthMm : center - widthMm;
      measures.push(internal
        ? measure('fit', 'Ring pushed into the outer wall', (outside / wall - 1) * 100, 0, 2, { low: 'The ring stands off the outer wall. Use the standard groove diameter, or a larger ring.', high: 'Use the standard groove diameter, or a smaller ring.' })
        : measure('fit', 'Ring stretched off the inner wall', (wall / inside - 1) * 100, ...stretchLimits[gland.sourceId].wall, { low: 'The ring is not stretched enough to stay tight on the inner wall. Use the standard groove diameter, or a smaller ring.', high: 'Use the standard groove diameter, or a larger ring.' }));
    }
  }
  return {
    groove, measures, cautions, state: measures.every(item => item.ok) ? 'pass' : 'fail',
    cordLengthMm: inside === null && placement.on === 'face'
      ? round(pathLengthMm(placement.path, placement.path.shape === 'circle' ? centerlineMm(placement.path, placement.pressure, groove) : null), 1) : null,
  };
}

/** "Squeeze 24.5%, within 20–30% (4.5 points to spare)." */
export function measureText({ name, percent, min, max, margin, ok }: SealMeasure): string {
  const limit = min === null ? `the ${max}% limit` : `${min}–${max}%`;
  const points = `${Math.abs(margin)} ${Math.abs(margin) === 1 ? 'point' : 'points'}`;
  return `${name} ${percent}%, ${ok ? `within ${limit} (${points} to spare)` : `outside ${limit} by ${points}`}.`;
}

/** The ring of the same kind that suits a shaft or bore: one within the usual fit, nearest 2% of stretch
 * or interference for AS568. AS568 steps are coarse, so where none is within it, the nearest is given and the check
 * says so. A metric ring keeps its section and takes a new inside diameter,
 * at 2% interference in a bore and at least 3% stretch on a shaft, clear of the 2% floor; cord is left as it is. `typed` is
 * the depth and gap the designer gave the groove in place of the published ones. */
export function sealForSurface(seal: SealReference, surface: SealSurface, typed: Pick<GrooveSpec, 'depthMm' | 'gapMm'> = {}): SealReference {
  if (seal.series === 'cord') return seal;
  const groove = grooveOf({ seal, placement: { on: 'round', offsetMm: 0 }, ...typed });
  if (!groove) return seal;
  const bottom = surface.diameterMm + (surface.internal ? 2 : -2) * groove.depthMm;
  const section = groove.size.crossSectionMm;
  if (seal.series === 'metric') {
    const tenths = surface.internal ? Math.round((bottom * 1.02 - 2 * section) * 10) : Math.floor(bottom / 1.03 * 10);
    return tenths > 0 ? { ...seal, insideDiameterMm: round(tenths / 10, 2) } : seal;
  }
  const distance = ({ insideDiameterMm }: As568Size) => {
    const percent = roundFitPercent(insideDiameterMm, section, bottom, surface.internal);
    const [min, max] = roundFitLimits(insideDiameterMm, groove.gland.sourceId, surface.internal);
    return Math.abs(percent - 2) + (percent < min || percent > max ? 1000 : 0);
  };
  const best = as568Sizes.filter(size => size.crossSectionMm === section).reduce((a, b) => distance(b) < distance(a) ? b : a);
  return { series: 'as568', dash: best.dash };
}
