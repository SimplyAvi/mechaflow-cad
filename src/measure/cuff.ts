/* The forearm cuff: a shell and its liner, each blended (lofted) through sections of the measured
 * arm, with vents and strap slots cut through. Everything it makes is ordinary geometry, so the
 * user edits it like any other. It arrives as a proposal; once accepted, the cuff is remade from the
 * table only when asked, and a part edited by hand is replaced only if the user says so.
 *
 * Part coordinates: x from the wrist crease toward the elbow, y across the arm, z up, the part
 * resting on the floor. Nothing here works out how hard it presses on the skin. See docs/measuring.md. */

import { digest } from '../precision/exports';
import {
  canonicalJson, identity, newPart, referenceTo, resolvePart,
  type AssemblyDocument, type AssemblyInstance, type CadDocument, type ConstraintKind, type MeasuredReference, type PartDocument, type PartFeature,
  type PrintSetup, type Proposal, type ProposalParameter, type SketchDimension, type SketchEntity, type SketchFeature, type SketchPoint,
} from '../precision/documents';
import { removeInstance } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import type { GivenValues, Recipe } from '../precision/recipes';
import { arcFacing, armShape, AXIS_HEIGHT_MM, ovalAround, ovalPoint, type Arc, type ArmShape, type Oval } from './armShape';
import { drawnAs, madeAs } from './handEdits';

export const CUFF_RECIPE = 'forearm-cuff';
export type CuffRole = 'shell' | 'liner';
export type LinerKind = 'tpu' | 'foam' | 'none';

/** The numbers a cuff is made from, in millimetres. A null end follows the first or last reading. */
export interface CuffSettings {
  /** Between the measured skin and the shell: the room the liner fills. */
  gapMm: number;
  wallMm: number;
  fromMm: number | null;
  toMm: number | null;
  /** The width of the opening along the top, as a share of the arm's width, in percent. */
  openingPercent: number;
  /** Zero for none. */
  ventMm: number;
  ventSpacingMm: number;
  straps: number;
  strapWidthMm: number;
  liner: LinerKind;
}

export const CUFF_DEFAULTS: CuffSettings = {
  gapMm: 3, wallMm: 2.4, fromMm: null, toMm: null, openingPercent: 70, ventMm: 12, ventSpacingMm: 32, straps: 2, strapWidthMm: 25, liner: 'tpu',
};
export const linerChoiceNames: Readonly<Record<LinerKind, string>> = { tpu: 'Soft TPU', foam: 'Foam', none: 'None' };
const linerOfName = (name: string): LinerKind | undefined => (Object.keys(linerChoiceNames) as LinerKind[]).find(kind => linerChoiceNames[kind] === name);

export const CUFF_MATERIALS = {
  shell: { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' },
  tpu: { materialId: 'mat-tpu-generic', name: 'Generic TPU flexible filament' },
  foam: { materialId: 'mat-eva-foam-generic', name: 'Generic EVA foam sheet' },
} as const;

/** The least length that leaves room for a strap and a row of vents. */
export const CUFF_MIN_LENGTH_MM = 60;
/** Sections are no further apart than this, so the blend stays with the arm between readings. */
const STATION_MM = 50;
/** Interpolated sections this near an end would make the blend crease. */
const NEAR_END_MM = 5;
/** Wall left between a vent or slot and the ends of the cuff, the opening or each other. */
const END_WEB_MM = 8;
const SLOT_HEIGHT_MM = 4;
const EDGE_WEB_MM = 5;

const mm = (value: number) => `${Number(value.toFixed(1))} mm`;
const tidy = (value: number) => Number(value.toFixed(3));

/** The first thing wrong with the numbers themselves, in words, or nothing. */
export function settingsProblem(settings: CuffSettings): string | undefined {
  const { gapMm, wallMm, openingPercent, ventMm, ventSpacingMm, straps, strapWidthMm, liner } = settings;
  const within = (value: number, low: number, high: number) => Number.isFinite(value) && value >= low && value <= high;
  if (!within(gapMm, 0, 15)) return `The gap for the liner is ${mm(0)} to ${mm(15)}.`;
  if (!within(wallMm, 1.2, 8)) return `The shell wall is ${mm(1.2)} to ${mm(8)}.`;
  if (!within(openingPercent, 40, 90)) return 'The opening is 40 to 90 percent of the arm’s width. Nothing closes all the way round the arm.';
  if (ventMm !== 0 && !within(ventMm, 4, 20)) return `A vent is ${mm(4)} to ${mm(20)} across, or 0 for none.`;
  if (ventMm !== 0 && !within(ventSpacingMm, ventMm + END_WEB_MM, 200)) return `Vents are spaced ${mm(ventMm + END_WEB_MM)} to ${mm(200)} apart.`;
  if (!Number.isInteger(straps) || !within(straps, 0, 4)) return 'A cuff has 0 to 4 straps.';
  if (straps > 0 && !within(strapWidthMm, 10, 50)) return `A strap is ${mm(10)} to ${mm(50)} wide.`;
  if (liner !== 'none' && gapMm < 1) return `A liner needs a gap of at least ${mm(1)}. Make the gap larger, or choose no liner.`;
  return undefined;
}

const QUARTER = Math.PI / 2;
/** The least turn of an edge's own corner of the band, radians. */
const LEAST_TURN = Math.PI / 45;

/** The cuff's own oval for a section: the same width and depth as the arm's, with the four arcs
 * meeting at 45 degrees in every section. The arm's ovals move their joins between a flat section
 * and a deep one, and a blend through joins that move bulges and dips by several millimetres. */
export function cuffOval({ halfWidth: a, halfDepth: b }: Oval): Oval {
  const shift = (a - b) / (2 - Math.SQRT2);
  const arc = (centerU: number, centerV: number, radius: number, quarter: number): Arc =>
    ({ centerU, centerV, radius, from: (quarter - 0.5) * QUARTER, to: (quarter + 0.5) * QUARTER });
  return {
    halfWidth: a, halfDepth: b,
    arcs: [arc(shift, 0, a - shift, 0), arc(0, -shift, b + shift, 1), arc(-shift, 0, a - shift, 2), arc(0, shift, b + shift, 3)],
  };
}

/** The direction, measured up from the side, where the shell's opening begins. */
function openingDirection(oval: Oval, gapMm: number, share: number): number {
  const half = share * oval.halfWidth;
  let low = 0, high = QUARTER;
  for (let i = 0; i < 48; i++) {
    const middle = (low + high) / 2;
    if (ovalPoint(oval, middle, gapMm)[0] > half) low = middle;
    else high = middle;
  }
  const edge = (low + high) / 2;
  // An edge all but on a join is put on it, rather than leave a sliver of an arc.
  return Math.abs(edge - QUARTER / 2) < LEAST_TURN / 4 ? QUARTER / 2 : edge;
}

/** The directions the band is drawn in, from one side of the opening round underneath to the other.
 * Always five arcs, split at the same directions in every section, so the blend pairs like with like.
 * Each arc lies within one of the oval's: where the band starts past a join, its first arc is a short one. */
function bandStops(edge: number): number[] {
  const start = Math.PI - edge, end = 2 * Math.PI + edge;
  const [leftJoin, rightJoin] = [1.5 * QUARTER, 4.5 * QUARTER];
  return [
    start, start < leftJoin - 1e-9 ? leftJoin : Math.max(start, leftJoin) + LEAST_TURN, 2.5 * QUARTER, 3.5 * QUARTER,
    end > rightJoin + 1e-9 ? rightJoin : Math.min(end, rightJoin) - LEAST_TURN, end,
  ];
}

/** A section's cross-section: a band from `inner` to `outer` out from the skin's oval, open on top,
 * its two edges rounded. */
function bandSketch(id: string, name: string, planeId: string, oval: Oval, liftMm: number, inner: number, outer: number, edge: number): SketchFeature {
  const points: SketchPoint[] = [], entities: SketchEntity[] = [];
  const point = (key: string, [u, v]: readonly [number, number]) => { points.push({ id: `${id}/${key}`, uv: [u, v + liftMm] }); return `${id}/${key}`; };
  const stops = bandStops(edge);
  const arcs = stops.slice(1).map((to, i) => arcFacing(oval, (stops[i]! + to) / 2));
  const at = (i: number, out: number) => ovalPoint(oval, stops[i]!, out, arcs[Math.min(i, arcs.length - 1)]!);
  const centers = arcs.map((arc, i) => point(`center${i}`, [arc.centerU, arc.centerV]));
  const last = arcs.length;
  const outers = stops.map((_, i) => point(`outer${i}`, at(i, outer)));
  const inners = stops.map((_, i) => point(`inner${i}`, at(i, inner)));
  const arc = (key: string, start: string, end: string, center: string, clockwise: boolean) =>
    entities.push({ id: `${id}/${key}`, kind: 'arc', start, end, center, clockwise });
  const middle = (i: number): [number, number] => {
    const [a, b] = [at(i, inner), at(i, outer)];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  arcs.forEach((_, i) => arc(`out${i}`, outers[i]!, outers[i + 1]!, centers[i]!, false));
  arc('end', outers[last]!, inners[last]!, point('end-center', middle(last)), false);
  for (let i = last - 1; i >= 0; i--) arc(`in${i}`, inners[i + 1]!, inners[i]!, centers[i]!, true);
  arc('start', inners[0]!, outers[0]!, point('start-center', middle(0)), false);
  return { id, kind: 'sketch', name, planeId, points, entities, dimensions: [], constraints: [], metadata: {} };
}

function circleSketch(id: string, name: string, planeId: string, center: [number, number], diameterMm: number): SketchFeature {
  return {
    id, kind: 'sketch', name, planeId, points: [{ id: `${id}/center`, uv: center }],
    entities: [{ id: `${id}/circle`, kind: 'circle', center: `${id}/center`, radius: diameterMm / 2 }],
    dimensions: [{ id: `${id}/diameter`, kind: 'diameter', entityId: `${id}/circle`, valueMm: diameterMm }], constraints: [], metadata: {},
  };
}

function rectangleSketch(id: string, name: string, planeId: string, [u, v]: [number, number], width: number, height: number): SketchFeature {
  const corners: [number, number][] = [[u, v], [u + width, v], [u + width, v + height], [u, v + height]];
  const points = corners.map((uv, i) => ({ id: `${id}/p${i + 1}`, uv }));
  const entities: SketchEntity[] = points.map((item, i) => ({ id: `${id}/edge${i + 1}`, kind: 'line', start: item.id, end: points[(i + 1) % 4]!.id }));
  const constraints = entities.map((entity, i) => ({ id: `${id}/c${i + 1}`, kind: (i % 2 ? 'vertical' : 'horizontal') as ConstraintKind, refs: [entity.id] }));
  const dimensions: SketchDimension[] = [
    { id: `${id}/width`, kind: 'distance', start: points[0]!.id, end: points[1]!.id, valueMm: width },
    { id: `${id}/height`, kind: 'distance', start: points[1]!.id, end: points[2]!.id, valueMm: height },
  ];
  return { id, kind: 'sketch', name, planeId, points, entities, dimensions, constraints, metadata: {} };
}

/** One strap: where its pair of slots is along the arm, the slots' heights from the arm's middle
 * line, and about how long to cut the strap. */
export interface Strap { atMm: number; bottomMm: number; topMm: number; lengthMm: number }
/** A row of equal vents along the arm. */
export interface VentRow { firstMm: number; count: number; spacingMm: number; heightMm: number }

/** Where everything goes, worked out from the readings and the numbers. */
export interface CuffLayout {
  fromMm: number; toMm: number;
  stations: { atMm: number; oval: Oval; edge: number }[];
  /** How high the arm's middle line is in the parts, so they rest on the floor. */
  liftMm: number;
  straps: Strap[];
  side: VentRow | null;
  bottom: VentRow | null;
  notes: string[];
}

/** Where everything goes, or an Error saying what cannot be done. */
export function cuffLayout(reference: MeasuredReference, settings: CuffSettings): CuffLayout {
  const problem = settingsProblem(settings);
  if (problem) throw Error(problem);
  const shape = armShape(reference.readings);
  if (!shape || shape.readings.length < 2) throw Error('Two complete readings draw the arm a cuff goes round. Add them in the table.');
  const fromMm = settings.fromMm ?? shape.fromMm, toMm = settings.toMm ?? shape.toMm;
  if (fromMm < shape.fromMm - 1e-6 || toMm > shape.toMm + 1e-6) {
    throw Error(`The arm is measured from ${mm(shape.fromMm)} to ${mm(shape.toMm)}, and a cuff cannot reach past the readings.`);
  }
  if (toMm - fromMm < CUFF_MIN_LENGTH_MM) throw Error(`A cuff is at least ${mm(CUFF_MIN_LENGTH_MM)} long. It runs from ${mm(fromMm)} to ${mm(toMm)}.`);

  const notes: string[] = [];
  const { gapMm, wallMm, openingPercent, ventMm, straps: strapCount } = settings;
  const share = openingPercent / 100;
  const stations = stationsAlong(shape, fromMm, toMm).map(atMm => {
    const oval = cuffOval(shape.sectionAt(atMm)!);
    return { atMm, oval, edge: openingDirection(oval, gapMm, share) };
  });
  const liftMm = tidy(Math.max(...stations.map(item => item.oval.halfDepth)) + gapMm + wallMm);
  const length = toMm - fromMm;

  const slot = settings.strapWidthMm + 2;
  if (strapCount && strapCount * slot + (strapCount + 1) * END_WEB_MM > length) {
    throw Error(`${strapCount} straps ${mm(settings.strapWidthMm)} wide do not fit on a ${mm(length)} cuff. Use fewer or narrower straps.`);
  }
  const straps = Array.from({ length: strapCount }, (_, i): Strap => {
    const first = fromMm + END_WEB_MM + slot / 2, last = toMm - END_WEB_MM - slot / 2;
    const atMm = tidy(strapCount === 1 ? (fromMm + toMm) / 2 : first + (last - first) * i / (strapCount - 1));
    // Below the lowest the opening's edge comes anywhere along the slot.
    const edgeHeight = Math.min(...[-slot / 2, 0, slot / 2].map(off => {
      const oval = cuffOval(shape.sectionAt(Math.min(toMm, Math.max(fromMm, atMm + off)))!);
      return ovalPoint(oval, openingDirection(oval, gapMm, share), gapMm)[1];
    }));
    const topMm = tidy(edgeHeight - EDGE_WEB_MM);
    const around = ovalAround(cuffOval(shape.sectionAt(atMm)!));
    return { atMm, topMm, bottomMm: tidy(topMm - SLOT_HEIGHT_MM), lengthMm: Math.ceil((around / 2 + 120) / 10) * 10 };
  });

  let side: VentRow | null = null, bottom: VentRow | null = null;
  if (ventMm) {
    const radius = ventMm / 2;
    // A vent through underneath also passes where the opening is, so it must be narrower than it.
    const narrowest = Math.min(...stations.map(item => share * item.oval.halfWidth));
    if (radius + 2 > narrowest - wallMm / 2) throw Error(`Vents ${mm(ventMm)} across would cut the edges of the opening. Make them smaller or the opening wider.`);
    const margin = radius + END_WEB_MM, room = length - 2 * margin;
    if (room < 0) notes.push('The cuff is too short for vents, so it has none.');
    else {
      const count = Math.floor(room / settings.ventSpacingMm + 1e-9) + 1;
      const firstMm = tidy(fromMm + margin + (room - (count - 1) * settings.ventSpacingMm) / 2);
      const row = (heightMm: number): VentRow => ({ firstMm, count, spacingMm: settings.ventSpacingMm, heightMm: tidy(heightMm) });
      bottom = row(0);
      // On the side, below the strap slots.
      const height = Math.min(0, ...straps.map(strap => strap.bottomMm - EDGE_WEB_MM - radius));
      const shallowest = Math.min(...stations.map(item => item.oval.halfDepth));
      if (height - radius < -shallowest + 2) notes.push('The sides are too shallow for vents under the strap slots, so only the underside is vented.');
      else side = row(height);
    }
  }
  if (wallMm < 2) notes.push(`A wall under ${mm(2)} may crack when dropped or flex too much. Nothing here checks that.`);
  return { fromMm, toMm, stations, liftMm, straps, side, bottom, notes };
}

/** The ends, the readings between them, and enough more that no two are far apart. */
function stationsAlong(shape: ArmShape, fromMm: number, toMm: number): number[] {
  const marks = [fromMm, ...shape.readings.map(reading => reading.distanceMm).filter(at => at > fromMm + NEAR_END_MM && at < toMm - NEAR_END_MM), toMm];
  return marks.slice(1).flatMap((next, i) => {
    const start = marks[i]!, count = Math.ceil((next - start) / STATION_MM);
    return Array.from({ length: count }, (_, k) => tidy(start + (next - start) * k / count));
  }).concat(toMm);
}

/* The parts */

const roleNames: Readonly<Record<CuffRole, string>> = { shell: 'Forearm cuff shell', liner: 'Cuff liner' };

/** What a cuff part is made of, on `part`'s own planes. */
function cuffShape(part: PartDocument, role: CuffRole, settings: CuffSettings, layout: CuffLayout) {
  const plane = (direction: 'XY' | 'XZ' | 'YZ') => part.datumPlanes.find(item => item.plane === direction)!.id;
  const id = (name: string) => `cuff-${role}/${name}`;
  const { gapMm, wallMm, ventMm, strapWidthMm, liner } = settings;
  const [inner, outer] = role === 'shell' ? [gapMm, gapMm + wallMm] : [0, gapMm];
  const features: PartFeature[] = [];
  const sketches = layout.stations.map((station, i) => {
    const planeId = id(`plane${i + 1}`);
    features.push({ id: planeId, kind: 'plane', name: `Section ${i + 1} plane`, definition: { kind: 'offset', from: { kind: 'plane', planeId: plane('YZ') }, offsetMm: station.atMm }, metadata: {} });
    const sketch = bandSketch(id(`section${i + 1}`), `Section ${i + 1}`, planeId, station.oval, layout.liftMm, inner, outer, station.edge);
    features.push(sketch);
    return sketch.id;
  });
  const loft = id('loft');
  features.push({ id: loft, kind: 'loft', name: role === 'shell' ? 'Shell' : 'Liner', sketchIds: sketches, metadata: {} });
  const row = (key: string, name: string, planeId: string, vents: VentRow | null, center: (first: number) => [number, number]) => {
    if (!vents) return;
    const sketch = circleSketch(id(`${key}-sketch`), `${name} outline`, planeId, center(vents.firstMm), ventMm);
    const cut = id(key);
    features.push(sketch, { id: cut, kind: 'cut', name, sketchId: sketch.id, depthMm: null, metadata: {} });
    if (vents.count > 1) {
      features.push({ id: id(`${key}-row`), kind: 'pattern', name: `${name} row`, sources: [cut], layout: { kind: 'linear', along: 'x', spacingMm: vents.spacingMm, count: vents.count }, metadata: {} });
    }
  };
  // Through both walls from the arm's middle plane, and straight up through the underside.
  row('side-vent', 'Side vents', plane('XZ'), layout.side, first => [first, tidy(layout.liftMm + layout.side!.heightMm)]);
  row('bottom-vent', 'Underside vents', plane('XY'), layout.bottom, first => [first, 0]);
  if (role === 'shell') {
    layout.straps.forEach((strap, i) => {
      const sketch = rectangleSketch(id(`strap${i + 1}-sketch`), `Strap ${i + 1} outline`, plane('XZ'),
        [tidy(strap.atMm - (strapWidthMm + 2) / 2), tidy(layout.liftMm + strap.bottomMm)], strapWidthMm + 2, SLOT_HEIGHT_MM);
      features.push(sketch, { id: id(`strap${i + 1}`), kind: 'cut', name: `Strap ${i + 1} slots`, sketchId: sketch.id, depthMm: null, metadata: {} });
    });
  }
  const material = role === 'shell' ? CUFF_MATERIALS.shell : CUFF_MATERIALS[liner === 'foam' ? 'foam' : 'tpu'];
  // The shell lies down with its opening up, so its layers do not pull apart along the arm. The soft
  // liner carries nothing and stands on its end, with no support to cut away. Foam is cut by hand.
  const manufacturing: PrintSetup | undefined = role === 'liner' && liner === 'foam' ? undefined
    : { process: 'fdm', buildDirection: role === 'shell' ? [0, 0, 1] : [1, 0, 0], layerHeightMm: 0.2, infillPercent: 100 };
  return { features, loft, material: { ...material }, manufacturing, color: role === 'shell' ? '#356caa' : '#c08a5a' };
}

/** What the measurement made of a cuff part, kept on the part. */
export interface CuffRecord {
  measurementId: string; role: CuffRole; settings: CuffSettings;
  /** How high above its own floor the arm's middle line is. */
  liftMm: number;
  drawn: string; made: string;
}
const CUFF = 'forearmCuff';
export function cuffRecord(part: PartDocument): CuffRecord | null {
  const record = part.metadata[CUFF] as Partial<CuffRecord> | undefined;
  return record && typeof record.measurementId === 'string' && (record.role === 'shell' || record.role === 'liner') && typeof record.liftMm === 'number'
    && typeof record.drawn === 'string' && typeof record.made === 'string' && typeof record.settings === 'object' ? record as CuffRecord : null;
}
/** The shape and what it is made of: what the table and the numbers decide. */
const cuffDrawn = (part: PartDocument): string => digest(canonicalJson([drawnAs(part), part.material, part.manufacturing ?? null]));
export const isCuffEdited = (part: PartDocument): boolean => madeAs(part) !== cuffRecord(part)?.made;

/** Fill a blank part with one piece of the cuff. */
export function cuffPart(blank: PartDocument, measurementId: string, role: CuffRole, settings: CuffSettings, layout: CuffLayout): PartDocument {
  const { features, loft, material, manufacturing, color } = cuffShape(blank, role, settings, layout);
  const part: PartDocument = {
    ...blank, name: roleNames[role], features, body: { id: `cuff-${role}/body`, featureId: loft, color }, material,
    ...manufacturing && { manufacturing }, metadata: {},
  };
  part.metadata = { [CUFF]: { measurementId, role, settings, liftMm: layout.liftMm, drawn: cuffDrawn(part), made: madeAs(part) } satisfies CuffRecord };
  return part;
}

/** Where a cuff part goes: round the measured arm. */
const cuffAt = (layout: CuffLayout): Vec3 => [0, 0, tidy(AXIS_HEIGHT_MM - layout.liftMm)];

/* The proposal */

const linerTitle = (settings: CuffSettings) => `Cuff liner, ${mm(settings.gapMm)} ${settings.liner === 'foam' ? 'foam' : 'soft TPU'}`;
export const PRESSURE_NOT_CHECKED = 'Skin pressure: not checked. Nothing here works out how hard the cuff or its straps press, and no pressure is known to be safe.';

function shellRationale(reference: MeasuredReference, settings: CuffSettings, layout: CuffLayout): string[] {
  const marked = reference.points.filter(point => point.distanceMm !== null && point.distanceMm >= layout.fromMm && point.distanceMm <= layout.toMm);
  const vents = (layout.bottom?.count ?? 0) + 2 * (layout.side?.count ?? 0);
  return [
    `Covers ${mm(layout.fromMm)} to ${mm(layout.toMm)} above the wrist crease, inside the measured readings. Nothing is guessed past them.`,
    `The shell stands about ${mm(settings.gapMm)} off the measured skin and is ${mm(settings.wallMm)} thick. It is open along the top over ${settings.openingPercent}% of the arm’s width, with rounded edges, so a stiff hand can get in and out. The two end edges are square: round them off before wearing.`,
    ...layout.straps.length ? [`${layout.straps.length} ${layout.straps.length === 1 ? 'strap' : 'straps'}: cut hook-and-loop strap ${mm(settings.strapWidthMm)} wide, about ${layout.straps.map(strap => mm(strap.lengthMm)).join(' and ')} long. They should release before they dig in.`] : ['No strap slots, so nothing holds it on the arm.'],
    vents ? `${vents} vents of ${mm(settings.ventMm)}, clear of the ends, the opening and the strap slots.` : 'No vents.',
    ...marked.length ? [`Marked ${marked.length === 1 ? 'point' : 'points'} under the cuff: ${marked.map(point => `${point.name.trim() || point.kind} at ${mm(point.distanceMm!)}`).join(', ')}. The shape does not relieve ${marked.length === 1 ? 'it' : 'them'}, so have a clinician check ${marked.length === 1 ? 'it' : 'each'}.`] : [],
    ...layout.notes,
    'It prints lying down with the opening up, which is much stronger than standing on end. The curved underside then needs support, and the printing check says so.',
    'Numb areas, swelling, sores or stiff joints: take these to a clinician before going further.',
    PRESSURE_NOT_CHECKED,
    'Not a medical device. A clinician must check it before anyone wears it.',
  ];
}

const linerRationale = (settings: CuffSettings): string[] => [
  settings.liner === 'foam'
    ? `Fills the ${mm(settings.gapMm)} gap. Cut it by hand from foam sheet: this is the shape to fill, not a flat pattern.`
    : `Fills the ${mm(settings.gapMm)} gap, printed soft, standing on its end, so it can be taken out and washed.`,
];

/** A blank part whose identities follow the request, so editing a number replaces the same records. */
function blankPart(prefix: string, name: string): PartDocument {
  const part = newPart(name);
  part.id = `${prefix}-part`;
  part.definitionId = `${prefix}-definition`;
  part.datumPlanes = part.datumPlanes.map(plane => ({ ...plane, id: `${prefix}-${plane.plane}` }));
  return part;
}

/** The numbers of a proposal, and where each came from. */
function read(given: GivenValues, shape: ArmShape | null) {
  const list: ProposalParameter[] = [];
  const take = (name: string, label: string, fallback: number | string, unit: 'mm' | null): number | string => {
    const chosen = given[`cuff.${name}`];
    const value = chosen?.value ?? fallback;
    list.push({ name: `cuff.${name}`, label, value, unit, basis: chosen?.basis ?? 'defaulted' });
    return value;
  };
  const number = (name: string, label: string, fallback: number, unit: 'mm' | null): number => {
    // A count typed in the proposal's form arrives as text.
    const value = Number(take(name, label, fallback, unit));
    if (!Number.isFinite(value)) throw Error(`${label} must be a number.`);
    return value;
  };
  /** An end of the cuff, which follows the readings until the user sets it. */
  const end = (name: string, label: string, fallback: number): number | null => {
    const value = number(name, label, fallback, 'mm');
    return given[`cuff.${name}`] ? value : null;
  };
  const gapMm = number('gap', 'Gap for the liner', CUFF_DEFAULTS.gapMm, 'mm');
  const wallMm = number('wall', 'Shell wall', CUFF_DEFAULTS.wallMm, 'mm');
  const fromMm = end('from', 'Starts, from the wrist crease', shape?.fromMm ?? 0);
  const toMm = end('to', 'Ends, from the wrist crease', shape?.toMm ?? 0);
  const openingPercent = number('opening', 'Opening, % of arm width', CUFF_DEFAULTS.openingPercent, null);
  const ventMm = number('vent', 'Vent size (0 for none)', CUFF_DEFAULTS.ventMm, 'mm');
  const ventSpacingMm = number('ventSpacing', 'Vent spacing', CUFF_DEFAULTS.ventSpacingMm, 'mm');
  // As many of the usual two as a short cuff has room for.
  const room = shape ? (toMm ?? shape.toMm) - (fromMm ?? shape.fromMm) : 0;
  const fitting = Math.max(0, Math.min(CUFF_DEFAULTS.straps, Math.floor((room - END_WEB_MM) / (CUFF_DEFAULTS.strapWidthMm + 2 + END_WEB_MM))));
  const straps = number('straps', 'Straps', fitting, null);
  const strapWidthMm = number('strapWidth', 'Strap width', CUFF_DEFAULTS.strapWidthMm, 'mm');
  const liner = linerOfName(String(take('liner', 'Liner', linerChoiceNames[CUFF_DEFAULTS.liner], null)));
  if (!liner) throw Error(`Liner must be one of ${Object.values(linerChoiceNames).join(', ')}.`);
  const settings: CuffSettings = { gapMm, wallMm, fromMm, toMm, openingPercent, ventMm, ventSpacingMm, straps, strapWidthMm, liner };
  return { settings, list };
}

export const forearmCuff: Recipe = {
  id: CUFF_RECIPE,
  version: 1,
  label: 'Forearm cuff',
  summary: 'A padded, vented, strapped cuff round a measured forearm.',
  target: 'assembly',
  documentName: 'Forearm cuff',
  read: () => ({}),
  build(document, groupId, prompt, given) {
    const reference = document.measuredReference;
    if (document.kind !== 'assembly' || !reference) throw Error('A forearm cuff is proposed on an assembly with a measured arm.');
    const { settings, list } = read(given, armShape(reference.readings));
    const layout = cuffLayout(reference, settings);
    const piece = (role: CuffRole, title: string, requires: string[], rationale: string[], parameters: ProposalParameter[]): Proposal => {
      const prefix = `${groupId}:${role}`;
      const blank = blankPart(prefix, roleNames[role]);
      blank.versionId = identity();
      const part = cuffPart(blank, reference.id, role, settings, layout);
      // Anchored round the arm, so dragging in the view does not move it off.
      const instance: AssemblyInstance = { id: `${prefix}-instance`, name: part.name, reference: referenceTo(part), positionMm: cuffAt(layout), rotationRad: [0, 0, 0], grounded: true, metadata: {} };
      return {
        id: prefix, title, status: 'pending', requires, rationale,
        source: { recipeId: CUFF_RECIPE, recipeVersion: this.version, groupId, prompt, parameters },
        changes: [{ collection: 'parts', before: null, after: part }, { collection: 'instances', before: null, after: instance }],
      };
    };
    const shell = piece('shell', 'Forearm cuff shell', [], shellRationale(reference, settings, layout), list);
    return settings.liner === 'none' ? [shell] : [shell, piece('liner', linerTitle(settings), [shell.id], linerRationale(settings), [])];
  },
};

const proposalsIn = (assembly: AssemblyDocument): Proposal[] => (assembly.proposals as Proposal[]).filter(item => item.source.recipeId === CUFF_RECIPE);
export const pendingCuff = (document: CadDocument): boolean =>
  document.kind === 'assembly' && proposalsIn(document).some(item => item.status === 'pending');

/** The assembly with a cuff waiting for review, in place of one still undecided or rejected. What the
 * user had set on that one is kept. */
export function proposeCuff(assembly: AssemblyDocument): AssemblyDocument {
  const given: GivenValues = {};
  const undecided = proposalsIn(assembly).filter(item => item.status !== 'accepted');
  for (const { name, value, basis } of undecided.flatMap(item => item.source.parameters)) {
    if (basis !== 'defaulted') given[name] = { value, basis };
  }
  const added = forearmCuff.build(assembly, identity(), null, given);
  const kept = (assembly.proposals as Proposal[]).filter(item => !undecided.includes(item));
  return { ...assembly, proposals: [...kept, ...added] as AssemblyDocument['proposals'], revision: assembly.revision + 1, versionId: identity() };
}

/** Whether the waiting proposal was drawn from other readings or numbers than the table gives now. */
export function pendingCuffOutdated(assembly: AssemblyDocument): boolean {
  const waiting = proposalsIn(assembly).filter(item => item.status === 'pending');
  if (!waiting.length) return false;
  const drawn = (proposals: Proposal[]) => proposals.flatMap(item => item.changes).flatMap(change =>
    'collection' in change && change.collection === 'parts' && change.after ? [cuffRecord(change.after)?.drawn ?? ''] : []).sort();
  try {
    const now = drawn(proposalsIn(proposeCuff(assembly)).filter(item => item.status === 'pending'));
    const was = drawn(waiting);
    // A part of it accepted or rejected already is left out of the comparison.
    return !was.every(digest => now.includes(digest));
  } catch {
    return true;
  }
}

/* After it is accepted */

export interface PlacedCuff { instance: AssemblyInstance; part: PartDocument; role: CuffRole; edited: boolean }
/** The cuff parts of a measurement that are in an assembly. One is edited when the copy placed is, or
 * its own document among the project's, which the assembly may not have been updated to. */
export function placedCuff(assembly: AssemblyDocument, measurementId: string, documents: readonly CadDocument[]): PlacedCuff[] {
  return assembly.instances.flatMap(instance => {
    const part = resolvePart(assembly, instance.reference), record = cuffRecord(part);
    return record?.measurementId === measurementId
      ? [{ instance, part, role: record.role, edited: isCuffEdited(part) || documents.some(document => document.kind === 'part' && document.id === part.id && isCuffEdited(document)) }] : [];
  });
}

const SETTINGS = 'forearmCuffSettings';
/** The numbers the cuff in an assembly was last made from. */
export function cuffSettingsOf(assembly: AssemblyDocument, placed: readonly PlacedCuff[]): CuffSettings {
  const saved = assembly.metadata[SETTINGS] as Partial<CuffSettings> | undefined;
  const made = (placed.find(item => item.role === 'shell') ?? placed[0]);
  const settings = { ...CUFF_DEFAULTS, ...(made && cuffRecord(made.part)!.settings), ...saved };
  // The liner is whatever is there: it may have been rejected or removed.
  const liner = placed.find(item => item.role === 'liner');
  return { ...settings, liner: liner ? liner.part.material?.materialId === CUFF_MATERIALS.foam.materialId ? 'foam' : 'tpu' : 'none' };
}

/** How the cuff in an assembly stands against the table and the numbers. */
export interface CuffPlan {
  layout: CuffLayout;
  /** Pieces to add. */
  missing: CuffRole[];
  /** Pieces whose shape or material changes. */
  stale: PlacedCuff[];
  /** Pieces no longer wanted: a liner when there is none. */
  orphaned: PlacedCuff[];
  /** Of the stale and orphaned, those edited by hand, which are kept unless the user says. */
  edited: PlacedCuff[];
}
export function cuffPlan(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[], settings: CuffSettings): CuffPlan {
  const layout = cuffLayout(reference, settings);
  const placed = placedCuff(assembly, reference.id, documents);
  const wanted: CuffRole[] = settings.liner === 'none' ? ['shell'] : ['shell', 'liner'];
  const stale = placed.filter(item => wanted.includes(item.role)
    && cuffRecord(item.part)!.drawn !== cuffDrawn(cuffPart(newPart(), reference.id, item.role, settings, layout)));
  const orphaned = placed.filter(item => !wanted.includes(item.role));
  return {
    layout, stale, orphaned,
    missing: wanted.filter(role => !placed.some(item => item.role === role)),
    edited: [...stale, ...orphaned].filter(item => item.edited),
  };
}

/** Make the cuff match the table and the numbers, in one step. A part edited by hand is left as it is
 * unless `replaceEdited`. A part remade keeps its component, so its mates and any move stay. */
export function updateCuff(assembly: AssemblyDocument, reference: MeasuredReference, documents: readonly CadDocument[], settings: CuffSettings, replaceEdited = false): AssemblyDocument {
  const plan = cuffPlan(assembly, reference, documents, settings);
  const replaces = (item: PlacedCuff) => replaceEdited || !item.edited;
  let next = plan.orphaned.filter(replaces).reduce((current, item) => removeInstance(current, item.instance.id), assembly);
  const parts = [...next.parts];
  let instances = [...next.instances];
  for (const item of plan.stale.filter(replaces)) {
    const part = cuffPart(newPart(), reference.id, item.role, settings, plan.layout);
    const [x, y, z] = item.instance.positionMm;
    parts.push(part);
    instances = instances.map(instance => instance.id === item.instance.id
      ? { ...instance, reference: referenceTo(part), positionMm: [x, y, tidy(z + cuffRecord(item.part)!.liftMm - plan.layout.liftMm)] as Vec3 } : instance);
  }
  for (const role of plan.missing) {
    const part = cuffPart(newPart(), reference.id, role, settings, plan.layout);
    parts.push(part);
    instances.push({ id: identity(), name: part.name, reference: referenceTo(part), positionMm: cuffAt(plan.layout), rotationRad: [0, 0, 0], grounded: true, metadata: {} });
  }
  // Versions nothing places or plans any more are dropped.
  const used = new Set([...instances.map(instance => instance.reference.versionId), ...next.nodes.flatMap(node => node.part ? [node.part.versionId] : [])]);
  const replaced = new Set(plan.stale.filter(replaces).map(item => item.part.versionId));
  next = { ...next, instances, parts: parts.filter(part => used.has(part.versionId) || !replaced.has(part.versionId)) };
  return { ...next, metadata: { ...next.metadata, [SETTINGS]: settings }, revision: assembly.revision + 1, versionId: identity() };
}
