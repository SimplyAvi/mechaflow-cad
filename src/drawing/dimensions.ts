/* Which dimensions a drawing carries, worked out from the solid by datum rules, and what
 * is missing or said twice once the user has changed the set. Pure.
 *
 * Along each axis the solid has positions: flat faces, hole and arc centers, and the
 * corners of slanted faces. Each is dimensioned once from the datum, the lowest of them
 * (or the centerline of a round part). Sizes that are not positions (diameters, radii,
 * depths, blends) are callouts. So every position is reached exactly once: a dimension
 * that closes a loop over-dimensions the part, and a position no chain reaches is missing. */
import { bearingSeatSize, seatFit } from '../library/bearingSeats';
import { centerlineMm, grooveOf, grooveSpan, sealName, wholeWalls, type GrooveSpan } from '../library/seals';
import { followsStandard, seatMade, type SeatDims } from '../library/standards';
import { lengthFromMm } from '../lib/visualAuthoring';
import { faceKey, madeBy, sameCopy, unsplit } from '../kernel/references';
import type { DrawingAxis, DrawingSetup, FaceReference, HoleStandard, PartFeature, SealGrooveFeature } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import type { AuthoringUnit } from '../types';
import { axisOf, type DrawingGeometry, type DrawingSurface } from './geometry';

export type Axis = 0 | 1 | 2;
export const AXES: DrawingAxis[] = ['x', 'y', 'z'];
export type StationKind = 'datum' | 'centerline' | 'face' | 'hole center' | 'boss center' | 'arc center' | 'corner';
/** A position along one axis that the drawing has to locate. A center also records where
 * it is and the axis it runs along, so it is dimensioned where it shows as a circle. */
export interface Station { key: string; axis: Axis; value: number; what: StationKind; center?: Vec3; along?: number }
export interface LinearDimension {
  id: string; axis: Axis; from: Station; to: Station; valueMm: number;
  /** The figure alone, and as the sheet writes it, with any tolerance. */
  label: string; text: string;
  /** Added by the user rather than generated. */
  added: boolean;
  shown: boolean;
}
export type CalloutKind = 'diameter' | 'radius' | 'fillet' | 'chamfer' | 'bolt-circle';
export interface Callout {
  id: string; kind: CalloutKind; label: string; text: string; shown: boolean;
  /** The centers it applies to, in part coordinates, and the circle's radius, or 0 where the arrow points at the spot itself. */
  anchors: Vec3[]; radius: number;
  /** The axis of its circle, or -1 where it has none. */
  axis: number;
  /** The bolt circle's center, when the holes are placed on one. */
  center?: Vec3;
}
export interface DrawingFinding { kind: 'under' | 'over' | 'note'; text: string }
export interface DimensionPlan {
  stations: Station[][];
  dimensions: LinearDimension[];
  callouts: Callout[];
  findings: DrawingFinding[];
}

const TOLERANCE = 1e-5;
const same = (a: number, b: number) => Math.abs(a - b) < TOLERANCE;
const places: Record<AuthoringUnit, number> = { mm: 2, cm: 3, m: 5, in: 3 };
export const figure = (mm: number, units: AuthoringUnit): string => String(Number(lengthFromMm(mm, units).toFixed(places[units])));

const isBlend = (surface: DrawingSurface) => surface.ref.face.startsWith('blend:') || surface.ref.face.startsWith('corner');
type Cylinder = Extract<DrawingSurface, { kind: 'cylinder' }>;
/** One cylindrical hole, boss or arc, however many faces the kernel split it into. */
export interface Round { key: string; faces: FaceReference[]; featureId: string; axis: number; point: Vec3; radius: number; from: number; to: number; sweep: number; concave: boolean; mid: Vec3 }

export function rounds(surfaces: DrawingSurface[]): Round[] {
  const found: Round[] = [];
  for (const surface of surfaces) {
    if (surface.kind !== 'cylinder' || isBlend(surface)) continue;
    const item: Cylinder = surface;
    const axis = axisOf(item.axis);
    if (axis < 0) continue;
    const match = found.find(other => other.axis === axis && other.concave === item.concave && same(other.radius, item.radius)
      && item.point.every((value, i) => same(value, other.point[i])) && item.from <= other.to + TOLERANCE && item.to >= other.from - TOLERANCE);
    if (!match) {
      found.push({ key: faceKey(item.ref), faces: [item.ref], featureId: item.ref.featureId, axis, point: item.point, radius: item.radius, from: item.from, to: item.to, sweep: item.sweep, concave: item.concave, mid: item.mid });
      continue;
    }
    // Faces side by side share their length; faces end to end share their angle.
    if (same(match.from, item.from) && same(match.to, item.to)) match.sweep = Math.min(Math.PI * 2, match.sweep + item.sweep);
    match.from = Math.min(match.from, item.from);
    match.to = Math.max(match.to, item.to);
    const key = faceKey(item.ref);
    match.faces.push(item.ref);
    if (key < match.key) match.key = key;
  }
  return found;
}
export const isFull = (round: Round) => round.sweep > Math.PI * 1.9;
const center = (round: Round): Vec3 => round.point.map((value, i) => i === round.axis ? round.to : value) as unknown as Vec3;

/** A boss as wide as the whole part, so the part is dimensioned from its centerline. */
function axisOfRevolution(bosses: Round[], bounds: [Vec3, Vec3]): Round | null {
  return bosses.find(boss => [0, 1, 2].every(i => i === boss.axis
    || (same(bounds[0][i], boss.point[i] - boss.radius) && same(bounds[1][i], boss.point[i] + boss.radius)))) ?? null;
}

/** The radius of the circle the holes are equally spaced on around the centerline, or null. */
function boltCircle(holes: Round[], datum: Round): number | null {
  if (holes.length < 3 || holes.some(hole => hole.axis !== datum.axis)) return null;
  const [u, v] = [0, 1, 2].filter(i => i !== datum.axis);
  const polar = holes.map(hole => ({ r: Math.hypot(hole.point[u] - datum.point[u], hole.point[v] - datum.point[v]), a: Math.atan2(hole.point[v] - datum.point[v], hole.point[u] - datum.point[u]) }));
  const radius = polar[0].r;
  if (radius < TOLERANCE || polar.some(item => !same(item.r, radius))) return null;
  const angles = polar.map(item => item.a).sort((a, b) => a - b);
  const step = Math.PI * 2 / holes.length;
  return angles.every((angle, i) => Math.abs((angles[(i + 1) % angles.length] - angle + Math.PI * 4) % (Math.PI * 2) - step) < 1e-4) ? radius : null;
}

function groups<T>(items: T[], key: (item: T) => string): T[][] {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...map.get(key(item)) ?? [], item]);
  return [...map.values()];
}
const times = (count: number) => count > 1 ? `${count}× ` : '';

/** What a callout adds for the counterbore or countersink a hole starts with, or has at `both` ends, in words a drawing uses. */
const seatText = (seat: SeatDims | undefined, units: AuthoringUnit, both: boolean): string => !seat ? ''
  : `${seat.kind === 'counterbore' ? `, CBORE Ø${figure(seat.diameterMm, units)} × ${figure(seat.depthMm, units)} DEEP` : `, CSK Ø${figure(seat.diameterMm, units)} × ${seat.angleDeg}°`}${both ? ' BOTH ENDS' : ''}`;

/** The callout of `count` alike round holes, as the sheet writes it: through, or `blindMm` deep from the face. */
export const holeCalloutText = (count: number, diameterMm: number, units: AuthoringUnit, blindMm: number | null = null, thread?: NamedThread, seat?: SeatDims, both = false): string =>
  `${roundCalloutText(count, diameterMm, units, blindMm === null ? ' THRU' : ` × ${figure(blindMm, units)} DEEP`, thread, true)}${seatText(seat, units, both)}`;

/** The callout of `count` alike faces a bearing bears in: the size with its fit class, a bore's depth, and any thread. */
export const seatCalloutText = (count: number, diameterMm: number, fit: string, designation: string, units: AuthoringUnit, deepMm: number | null = null, thread?: NamedThread): string =>
  `${times(count)}Ø${figure(diameterMm, units)} ${fit}${deepMm === null ? '' : ` × ${figure(deepMm, units)} DEEP`}, ${designation} SEAT${thread ? `, ${thread.designation.replace('x', '×')}${thread.lengthMm === null ? '' : ` × ${figure(thread.lengthMm, units)}`} THREAD` : ''}`;

export interface NamedThread { designation: string; lengthMm: number | null }
/** The thread a hole carries by being tapped for a standard screw. */
export const threadMade = ({ diameterMm, standard }: { diameterMm: number; standard?: HoleStandard }): NamedThread | undefined =>
  standard?.component === 'screw' && standard.fit === 'tapped' && followsStandard(diameterMm, standard) ? { designation: standard.thread, lengthMm: null } : undefined;

function roundCalloutText(count: number, diameterMm: number, units: AuthoringUnit, depth: string, thread: NamedThread | undefined, concave: boolean): string {
  const drilled = `Ø${figure(diameterMm, units)}${depth}`;
  if (!thread) return `${times(count)}${drilled}`;
  const name = thread.designation.replace('x', '×');
  if (thread.lengthMm === null) return `${times(count)}${name}${depth}`;
  return `${times(count)}${name} × ${figure(thread.lengthMm, units)} THREAD${concave ? `, ${drilled}` : ''}`;
}

export interface PlanInput {
  geometry: DrawingGeometry;
  features: PartFeature[];
  units: AuthoringUnit;
  setup: Pick<DrawingSetup, 'hidden' | 'added' | 'tolerances'>;
}

const heightOf = (plane: Extract<DrawingSurface, { kind: 'plane' }>): number => plane.offset * Math.sign(plane.normal[axisOf(plane.normal)]);
/** Where a groove round a shaft or bore lies along it, from its floor and one of its flat walls. */
function spanOf(surfaces: DrawingSurface[], features: PartFeature[], seal: SealGrooveFeature, floor: Round): GrooveSpan | null {
  const wall = surfaces.find(surface => surface.kind === 'plane' && surface.ref.featureId === seal.id && axisOf(surface.normal) === floor.axis);
  return wall?.kind === 'plane' ? grooveSpan(seal, features, (floor.from + floor.to) / 2, heightOf(wall)) : null;
}

/** The rounds of a part, with each shaft or bore that has seal grooves round it as one again. */
function wholeRounds(surfaces: DrawingSurface[], features: PartFeature[]): Round[] {
  const found = rounds(surfaces);
  const seals = features.filter(feature => feature.kind === 'seal-groove').filter(seal => seal.placement.on === 'round');
  return [...new Set(seals.map(seal => unsplit(faceKey(seal.face))))].reduce((all, face) => {
    const isPiece = (round: Round) => round.faces.some(ref => unsplit(faceKey(ref)) === face);
    const grooves = seals.filter(seal => unsplit(faceKey(seal.face)) === face)
      .flatMap(seal => found.filter(round => round.featureId === seal.id).flatMap(floor => spanOf(surfaces, features, seal, floor) ?? []));
    const walls = wholeWalls(all.filter(isPiece).map(round => ({ low: round.from, high: round.to, round })), grooves);
    return [...all.filter(round => !isPiece(round)), ...walls.map(({ low, high, pieces }): Round => ({
      ...pieces[0].round, from: low, to: high, faces: pieces.flatMap(({ round }) => round.faces), key: pieces.map(({ round }) => round.key).sort()[0],
    }))];
  }, found);
}

export function planDimensions({ geometry, features, units, setup }: PlanInput): DimensionPlan {
  const { surfaces, bounds } = geometry;
  const length = (mm: number) => figure(mm, units);
  const findings: DrawingFinding[] = [];
  // A seal groove is called out as a groove, not as the holes and bosses its walls look like.
  const seals = features.filter(feature => feature.kind === 'seal-groove');
  const grooveWalls: Round[] = [];
  const all = wholeRounds(surfaces, features).filter(round => {
    const wall = seals.some(seal => seal.id === round.featureId);
    if (wall) grooveWalls.push(round);
    return !wall;
  });
  // A counterbore or countersink is part of the callout of the wall it opens into, not a hole of its own.
  const seats = new Map<Round, { dims: SeatDims; ends: Set<'from' | 'to'> }>(), sunk = new Set<string>();
  for (const feature of features) {
    const seat = feature.kind === 'hole' ? seatMade(feature.diameterMm, feature.standard) : undefined;
    if (!seat) continue;
    const walls = all.filter(round => isFull(round) && round.faces.some(ref => madeBy(ref, 'wall', feature.id)));
    for (const { ref, mid } of surfaces) {
      if (!madeBy(ref, 'seat', feature.id) && !madeBy(ref, 'seat-floor', feature.id)) continue;
      const past = (round: Round) => Math.max(round.from - mid[round.axis], mid[round.axis] - round.to);
      const [wall] = walls.filter(round => past(round) <= seat.depthMm + TOLERANCE
        && Math.hypot(...mid.map((value, i) => i === round.axis ? 0 : value - round.point[i])) <= seat.diameterMm / 2 + TOLERANCE).sort((a, b) => past(a) - past(b));
      if (!wall) continue;
      const { ends } = seats.get(wall) ?? { ends: new Set<'from' | 'to'>() };
      seats.set(wall, { dims: seat, ends: ends.add(mid[wall.axis] > (wall.from + wall.to) / 2 ? 'to' : 'from') });
      sunk.add(faceKey(ref));
    }
  }
  const inSeat = (round: Round) => round.faces.every(ref => sunk.has(faceKey(ref)));
  const holes = all.filter(round => round.concave && isFull(round) && !inSeat(round));
  const bosses = all.filter(round => !round.concave && isFull(round));
  const arcs = all.filter(round => !isFull(round) && !inSeat(round));
  const spine = axisOfRevolution(bosses, bounds);
  const callouts: Omit<Callout, 'shown' | 'label'>[] = [];
  const onCircle = new Set<Round>();

  // A thread is called out by its designation, in place of the diameter it was drilled or turned at.
  // A hole made to be tapped for a standard screw carries that thread without a thread feature.
  const threads = [...features.flatMap(feature => feature.kind === 'thread'
    ? [{ on: (ref: FaceReference) => unsplit(faceKey(ref)) === unsplit(faceKey(feature.face)), designation: feature.designation, lengthMm: feature.lengthMm }] : []), ...features.flatMap(feature => {
    const thread = feature.kind === 'hole' ? threadMade(feature) : undefined;
    return thread ? [{ on: (ref: FaceReference) => madeBy(ref, 'wall', feature.id), ...thread }] : [];
  })];
  const threadOf = (round: Round) => threads.find(thread => round.faces.some(thread.on));
  const threadName = (round: Round) => {
    const thread = threadOf(round);
    return thread ? `${thread.designation.replace('x', '×')}/${thread.lengthMm ?? 'full'}` : '';
  };

  // The face a bearing bears in is called out with its fit and the bearing it is for.
  const fitted = new Map<Round, { designation: string; fit: string }>();
  for (const feature of features) {
    if (feature.kind !== 'bearing-seat') continue;
    const size = bearingSeatSize(feature.standard.designation);
    if (!size) continue;
    const face = feature.seat === 'bore' ? 'bore' : 'journal';
    for (const round of all) {
      if (round.faces.some(ref => madeBy(ref, face, feature.id))) fitted.set(round, { designation: size.designation, fit: seatFit(size, feature.seat, feature.rotating).name });
    }
  }

  // Holes: alike ones share a callout. A floor the same cut made at either end makes a hole blind, and a
  // bearing's bore stops at its shoulder.
  const floorsOf = (round: Round) => surfaces.filter(surface => surface.kind === 'plane' && surface.ref.face.startsWith(fitted.has(round) ? 'shoulder' : 'floor') && round.faces.some(face => sameCopy(face, surface.ref))
    && axisOf(surface.normal) === round.axis && [round.from, round.to].some(end => same(end, heightOf(surface))));
  // The bore behind a bearing's shoulder is drilled from the face, so its depth is measured from the outer end
  // of the bearing's bore.
  const blindDepth = (round: Round): number | null => {
    if (!floorsOf(round).length) return null;
    const along = fitted.has(round) ? [round] : [round, ...[...fitted.keys()].filter(bore => bore.axis === round.axis && bore.faces.some(a => round.faces.some(b => sameCopy(a, b))))];
    return Math.max(...along.map(item => item.to)) - Math.min(...along.map(item => item.from)) + (seats.get(round)?.dims.depthMm ?? 0);
  };
  // Faces a callout's sizes already give, so not dimensioned again: first the floors of face grooves and counterbores.
  const floors = new Set<DrawingSurface>(surfaces.filter(surface => surface.kind === 'plane'
    && (sunk.has(faceKey(surface.ref)) || (surface.ref.face.startsWith('floor') && seals.some(seal => seal.id === surface.ref.featureId)))));
  for (const group of groups(holes, round => {
    floorsOf(round).forEach(floor => floors.add(floor));
    const bearing = fitted.get(round);
    return `${round.axis}/${round.radius.toFixed(5)}/${blindDepth(round)?.toFixed(5) ?? 'thru'}/${threadName(round)}/${seatText(seats.get(round)?.dims, units, seats.get(round)?.ends.size === 2)}/${bearing ? `${bearing.fit} ${bearing.designation}` : ''}`;
  })) {
    const [first] = [...group].sort((a, b) => a.key.localeCompare(b.key));
    const seat = seats.get(first);
    const bearing = fitted.get(first), deepMm = blindDepth(first);
    const text = bearing ? seatCalloutText(group.length, first.radius * 2, bearing.fit, bearing.designation, units, deepMm, threadOf(first))
      : holeCalloutText(group.length, first.radius * 2, units, deepMm, threadOf(first), seat?.dims, seat?.ends.size === 2);
    const circle = spine && boltCircle(group, spine);
    if (spine && circle) {
      group.forEach(round => onCircle.add(round));
      const middle = spine.point.map((value, i) => i === spine.axis ? first.to : value) as unknown as Vec3;
      callouts.push({ id: `pcd:${first.key}`, kind: 'bolt-circle', text: `${text}, EQ SP ON Ø${length(circle * 2)}`, anchors: group.map(center), radius: first.radius, axis: first.axis, center: middle });
    } else {
      callouts.push({ id: `dia:${first.key}`, kind: 'diameter', text, anchors: group.map(center), radius: first.radius, axis: first.axis });
    }
  }
  for (const group of groups(bosses, round => `${round.axis}/${round.radius.toFixed(5)}/${threadName(round)}/${fitted.get(round)?.designation ?? ''}/${fitted.get(round)?.fit ?? ''}`)) {
    const [first] = [...group].sort((a, b) => a.key.localeCompare(b.key));
    const bearing = fitted.get(first);
    const text = bearing ? seatCalloutText(group.length, first.radius * 2, bearing.fit, bearing.designation, units, null, threadOf(first)) : roundCalloutText(group.length, first.radius * 2, units, '', threadOf(first), false);
    callouts.push({ id: `dia:${first.key}`, kind: 'diameter', text, anchors: group.map(center), radius: first.radius, axis: first.axis });
  }
  for (const group of groups(arcs, round => `${round.axis}/${round.radius.toFixed(5)}/${round.concave}`)) {
    const [first] = [...group].sort((a, b) => a.key.localeCompare(b.key));
    callouts.push({ id: `rad:${first.key}`, kind: 'radius', text: `${times(group.length)}R${length(first.radius)}`, anchors: group.map(round => round.mid), radius: first.radius, axis: first.axis });
  }
  for (const seal of seals) {
    const walls = grooveWalls.filter(round => round.featureId === seal.id).sort((a, b) => b.radius - a.radius);
    const groove = grooveOf(seal);
    if (!walls.length || !groove) continue;
    const full = walls.filter(isFull), [first] = full.length ? full : walls;
    const { placement } = seal, path = placement.on === 'face' ? placement.path : null;
    // Both walls of a band about its center line, given as a diameter or a radius.
    const across = (sign: 'Ø' | 'R', middle: number, width: number) => `${sign}${length(middle + width)} / ${sign}${length(middle - width)}`;
    const size = placement.on === 'round' ? `Ø${length(first.radius * 2)} × ${length(groove.widthMm)} WIDE`
      : placement.path.shape === 'circle' ? `${across('Ø', centerlineMm(placement.path, placement.pressure, groove)!, groove.widthMm)} × ${length(groove.depthMm)} DEEP`
        : `${length(groove.widthMm)} WIDE × ${length(groove.depthMm)} DEEP, CORNERS ${across('R', placement.path.cornerRadiusMm, groove.widthMm / 2)}`;
    const text = `SEAL GROOVE ${size}, ${sealName(seal.seal)}`;
    // With no wall full round, the arrow points at a spot on a wall, not at a circle about a center.
    callouts.push({ id: `seal:${seal.id}`, kind: 'diameter', text, anchors: [full.length ? center(first) : first.mid], radius: full.length ? first.radius : 0, axis: first.axis });
    if (placement.on === 'round') {
      // One wall places the groove, as its width is called out; none does where it is flush with another face.
      const span = spanOf(surfaces, features, seal, first);
      const flush = surfaces.some(surface => surface.kind === 'plane' && !isBlend(surface) && axisOf(surface.normal) === first.axis && span && [span.low, span.high].some(end => same(end, heightOf(surface)))
        && !seals.some(item => item.id === surface.ref.featureId) && (!floors.has(surface) || sameCopy(surface.ref, seal.face)));
      for (const surface of surfaces) {
        if (surface.kind === 'plane' && surface.ref.featureId === seal.id && span && (flush || !same(heightOf(surface), span.low))) floors.add(surface);
      }
    }
    // A rectangle is placed by its outer walls and corners, as its width and both radii are called out, and a
    // round groove's center is located as a hole's is.
    if (path?.shape === 'rectangle') {
      const sides = surfaces.flatMap(surface => surface.kind === 'plane' && surface.ref.featureId === seal.id && !floors.has(surface) && axisOf(surface.normal) >= 0 ? [surface] : []);
      for (const side of sides) {
        const level = sides.filter(item => axisOf(item.normal) === axisOf(side.normal)).map(heightOf);
        if (![Math.min(...level), Math.max(...level)].some(outer => same(outer, heightOf(side)))) floors.add(side);
      }
      arcs.push(...walls.filter(round => round.concave));
    } else holes.push(...walls.filter(round => round.concave).slice(0, 1));
  }
  for (const feature of features) {
    if (feature.kind !== 'fillet' && feature.kind !== 'chamfer') continue;
    const made = surfaces.filter(surface => surface.ref.featureId === feature.id && surface.ref.face.startsWith('blend:'));
    if (!made.length) continue;
    const count = times(feature.edges.length);
    const text = feature.kind === 'fillet' ? `${count}R${length(feature.radiusMm)}` : `${count}CHAMFER ${length(feature.distanceMm)} × 45°`;
    const [first] = made;
    // The view along the blended edge shows the blend's profile.
    const level = first.kind === 'plane' ? [0, 1, 2].filter(i => Math.abs(first.normal[i]) < 1e-6) : [];
    const axis = first.kind === 'cylinder' ? axisOf(first.axis) : level.length === 1 ? level[0] : -1;
    callouts.push({ id: `blend:${feature.id}`, kind: feature.kind, text, anchors: made.map(surface => surface.mid), radius: 0, axis });
  }

  // Positions along each axis.
  const stations = ([0, 1, 2] as Axis[]).map(axis => {
    const found: Omit<Station, 'axis'>[] = [];
    const add = (value: number, key: string, what: StationKind, round?: Round) => {
      const at = found.find(item => same(item.value, value));
      const place = round ? { center: center(round), along: round.axis } : {};
      if (!at) { found.push({ value, key, what, ...place }); return; }
      // A face names a position best: it survives holes being added at the same place.
      const rank = (item: StationKind) => item === 'face' ? 0 : item === 'corner' ? 2 : 1;
      if (rank(what) < rank(at.what) || (rank(what) === rank(at.what) && key < at.key)) Object.assign(at, { key, what });
      // Any center at this position says where to show it.
      if (round && at.along === undefined) Object.assign(at, place);
    };
    const faces: number[] = [];
    for (const surface of surfaces) {
      if (surface.kind !== 'plane' || isBlend(surface) || floors.has(surface) || axisOf(surface.normal) !== axis) continue;
      const value = heightOf(surface);
      faces.push(value);
      add(value, faceKey(surface.ref), 'face');
    }
    for (const round of [...holes, ...bosses]) {
      if (round.axis === axis || onCircle.has(round) || round === spine) continue;
      add(round.point[axis], round.key, round.concave ? 'hole center' : 'boss center', round);
    }
    for (const round of arcs) {
      // An arc that runs tangent into a face is placed by that face and its radius.
      if (round.axis === axis || faces.some(value => same(Math.abs(value - round.point[axis]), round.radius))) continue;
      add(round.point[axis], round.key, 'arc center', round);
    }
    for (const surface of surfaces) {
      if (surface.kind !== 'plane' || isBlend(surface) || axisOf(surface.normal) >= 0) continue;
      for (const vertex of surface.vertices) add(vertex[axis], `${faceKey(surface.ref)}@${length(vertex[axis] - bounds[0][axis])}`, 'corner');
    }
    found.sort((a, b) => a.value - b.value);
    const datum = spine && spine.axis !== axis
      ? { value: spine.point[axis], what: 'centerline' as const }
      : found.length ? { value: found[0].value, what: 'datum' as const } : null;
    if (!datum) return [];
    return [
      { key: 'datum', axis, value: datum.value, what: datum.what },
      ...found.filter(item => !same(item.value, datum.value)).map(item => ({ ...item, key: `${AXES[axis]}:${item.key}`, axis })),
    ];
  });

  const hidden = new Set(setup.hidden);
  const linear = (from: Station, to: Station, added: boolean): LinearDimension => {
    const id = `lin:${AXES[from.axis]}:${from.key}>${to.key}`;
    const valueMm = Math.abs(to.value - from.value);
    return { id, axis: from.axis, from, to, valueMm, label: length(valueMm), text: length(valueMm), added, shown: added || !hidden.has(id) };
  };
  const dimensions = stations.flatMap(list => list.slice(1).map(to => linear(list[0], to, false)));
  let stale = 0;
  for (const extra of setup.added) {
    const list = stations[AXES.indexOf(extra.axis)];
    const from = list.find(item => item.key === extra.start), to = list.find(item => item.key === extra.end);
    if (from && to && from !== to) dimensions.push(linear(from, to, true));
    else stale++;
  }

  const tolerance = new Map(setup.tolerances.map(item => [item.dimension, item.text]));
  const toleranced = <T extends { id: string; text: string }>(item: T): T => {
    const written = tolerance.get(item.id);
    return written ? { ...item, text: `${item.text} ${written}` } : item;
  };
  const shownCallouts = callouts.map(item => toleranced({ ...item, label: item.text, shown: !hidden.has(item.id) }));
  const linears = dimensions.map(toleranced);

  // One spanning tree per axis locates everything once.
  for (const list of stations) {
    if (!list.length) continue;
    const axis = list[0].axis, name = AXES[axis].toUpperCase();
    const parent = new Map(list.map(item => [item.key, item.key]));
    const root = (key: string): string => parent.get(key) === key ? key : root(parent.get(key)!);
    for (const item of linears.filter(entry => entry.axis === axis && entry.shown).sort((a, b) => Number(a.added) - Number(b.added))) {
      const a = root(item.from.key), b = root(item.to.key);
      if (a === b) findings.push({ kind: 'over', text: `Along ${name}, ${item.text} repeats what other dimensions already give.` });
      else parent.set(a, b);
    }
    for (const station of list.slice(1)) {
      if (root(station.key) !== root('datum')) findings.push({ kind: 'under', text: `Along ${name}, the ${station.what} at ${length(station.value - list[0].value)} ${units} has no dimension.` });
    }
  }
  for (const item of shownCallouts) {
    if (!item.shown) findings.push({ kind: 'under', text: `The size ${item.text} is left off.` });
  }
  const unnamed = surfaces.filter(surface => !isBlend(surface) && !sunk.has(faceKey(surface.ref))
    && (surface.kind === 'other' || (surface.kind === 'cylinder' && axisOf(surface.axis) < 0)));
  if (unnamed.length) findings.push({ kind: 'under', text: 'A curved surface here has no dimensioning rule. Send the model with the drawing.' });
  if (stale) findings.push({ kind: 'note', text: `${stale === 1 ? 'A dimension you added refers' : `${stale} dimensions you added refer`} to a position the part no longer has.` });

  return { stations, dimensions: linears, callouts: shownCallouts, findings };
}

/** A position as a reader names it: its distance from the datum, and what is there. */
export const stationLabel = (plan: DimensionPlan, station: Station, units: AuthoringUnit): string => {
  const [datum] = plan.stations[station.axis];
  return station === datum ? `${datum.what === 'centerline' ? 'Centerline' : 'Datum'} (0)` : `${figure(Math.abs(station.value - datum.value), units)} ${units}, ${station.what}`;
};
