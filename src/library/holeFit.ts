/* Whether what two parts were joined by suits one standard pin, bolt, screw or bearing. A mate only lines
 * two axes up; this reads the holes, shafts and bearing faces on that axis and compares their sizes, and the
 * bearing a seat was made for with the bearing joined to it. It is a note with the matching size on offer,
 * never a refusal: the designer may mean exactly what they drew. */
import { Euler, Vector3 } from 'three';
import { editDocument } from '../precision/documentFile';
import { identity, isFittingHole, isInsertHole, isPinHole, isRivetHole, isScrewHole, isSpringHole, resolvePart, type AssemblyChange, type AssemblyDocument, type CadDocument, type HoleStandard, type Mate, type PartDocument, type Proposal, type ScrewHoleStandard } from '../precision/documents';
import { unsplit } from '../kernel/references';
import type { KernelCylinder } from '../kernel/types';
import { frameMatrix, mateFrames, poseMatrix } from '../precision/mates';
import { solidFeature, type Rebuilt } from '../precision/partSolid';
import { matingRounds, type RoundTarget } from '../precision/snap';
import type { Units } from '../units/units';
import { seatWhole, shoulderLow } from './bearingSeatCheck';
import { basicDesignation, bearingSeatSize } from './bearingSeats';
import { holeGroup, holeKey, holesOf, rivetMisfit, threadsOn, withHoleDiameter, type HoleRef } from './fasteners';
import { holeFor, holeSize, holeSizes } from './holeSizes';
import { jointsOf, repinned, withReference } from './joints';
import { pinJointsOf } from './pinJoints';
import { pinFitLabels } from './pinStandards';
import { fitsOfType, followsStandard, holeDiameterMm, isThreadedFit, referenceFor, seatProblem, sizeKey, threadInfo, threadKey, threadsOfType } from './standards';
import { itemFor, sharedView, type LibraryView } from './view';

export const HOLE_RECIPE = 'hole-size';

/** A round face on the axis a mate joins. */
interface Round {
  instanceId: string;
  partName: string;
  diameterMm: number;
  /** Material outside the axis: a hole or bore. Otherwise a shaft, boss or pin. */
  hole: boolean;
  /** The bearing this face belongs to, when it is one. */
  bearing?: string;
  /** A coupling's bore, which clamps the shaft in it. */
  clamps?: boolean;
  /** The thread it carries, as a designation: its own, or that of the insert it is made for. */
  threaded?: string;
  /** The screw or pin the hole is made for. */
  standard?: HoleStandard;
  /** How the hole is changed, when it is one of the designer's own that can be. */
  ref?: HoleRef;
  /** The bearing seat this face is where the bearing bears: its bore, or its journal. */
  seat?: Seat & { apartMm: number; takes: (designation: string) => boolean };
  /** How far along the axis the bearing joined here stands from this face. */
  apartMm: number;
}

interface Seat {
  featureId: string;
  designation: string;
  hole: boolean;
  diameterMm: number;
  /** The face it bears in, more than one where something split it. */
  pieces: KernelCylinder[];
}

/** A change of one hole that would make the join suit. */
export interface HoleOffer { label: string; instanceId: string; ref: HoleRef; diameterMm: number; standard?: HoleStandard }
/** A change of the bearing one seat is made for, to the bearing joined to it. */
export interface SeatOffer { label: string; instanceId: string; seat: { featureId: string; designation: string } }
export type FitOffer = HoleOffer | SeatOffer;
/** An offer after "Review: " reads on as a sentence does. */
export const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);
export interface FitNote { mateId: string; instanceIds: [string, string]; text: string; offers: FitOffer[] }

/* How near two sizes must be to count as one. */
const SAME_MM = 0.05;
/** A bearing seat: the housing bore against the bearing's outside, and the shaft against its bore. */
const SEAT = { under: 0.05, over: 0.15 }, SHAFT = { under: 0.1, over: 0.02 };
const ON_AXIS_MM = 0.2, ALONG_MM = 1e-3;

const mm = (value: number) => `${Number(value.toFixed(2))}`;
const size = (round: Round) => `Ø${mm(round.diameterMm)} mm`;

/** Whether a line through `point` along `direction` is the line the mate turns about. */
function onAxis(point: Vector3, direction: Vector3, origin: Vector3, axis: Vector3): boolean {
  const offset = point.clone().sub(origin);
  return Math.abs(direction.dot(axis)) > 0.999 && offset.addScaledVector(axis, -offset.dot(axis)).length() <= ON_AXIS_MM;
}

// Kept for the built solid, which an edit elsewhere in the design leaves as it was; a plain solid is kept for its part.
const found = new WeakMap<object, RoundTarget[]>();
function roundsOf(part: PartDocument, rebuilt: Rebuilt | undefined): RoundTarget[] {
  const key = rebuilt?.(part)?.solid ?? part;
  let rounds = found.get(key);
  if (!rounds) {
    const feature = solidFeature(part, rebuilt ?? (() => null));
    rounds = feature ? matingRounds(feature) : [];
    // A part still being built has no faces yet, and none are remembered for it.
    if (feature) found.set(key, rounds);
  }
  return rounds;
}

/** The hole of the designer's own part that is this face, so it can be resized. */
function refOf(part: PartDocument, rebuilt: Rebuilt | undefined, face: RoundTarget): { ref: HoleRef; standard?: HoleStandard } | undefined {
  const center = new Vector3(...face.center), axis = new Vector3(...face.axis).normalize();
  const hole = holesOf(part, rebuilt).find(found => onAxis(new Vector3(...found.from), new Vector3(...found.axis).normalize(), center, axis)
    && Math.abs(found.diameterMm - face.radiusMm * 2) <= SAME_MM);
  return hole && { ref: hole.ref, ...hole.standard && { standard: hole.standard } };
}

/** The thread drawn on this face, whether a thread feature or a tapped hole for a screw put it there. */
function threadOf(part: PartDocument, rebuilt: Rebuilt | undefined, face: RoundTarget): string | undefined {
  const center = new Vector3(...face.center), axis = new Vector3(...face.axis).normalize();
  const mark = rebuilt?.(part)?.solid.threads.find(thread => Math.abs(thread.radiusMm - face.radiusMm) <= SAME_MM
    && onAxis(new Vector3(...thread.start), new Vector3(...thread.direction).normalize(), center, axis)
    && Math.abs(new Vector3(...thread.start).addScaledVector(new Vector3(...thread.direction), thread.lengthMm / 2).sub(center).dot(axis)) < (thread.lengthMm + face.lengthMm) / 2 - 1e-3);
  const feature = mark && part.features.find(item => item.id === mark.featureId);
  return feature?.kind === 'thread' ? feature.designation : feature?.kind === 'hole' && isScrewHole(feature.standard) ? feature.standard.thread : undefined;
}

/** The bearing seats of a part, where the kernel cut them. */
function seatsOf(part: PartDocument, rebuilt: Rebuilt | undefined): Seat[] {
  if (!part.features.some(feature => feature.kind === 'bearing-seat')) return [];
  const solid = rebuilt?.(part)?.solid;
  if (!solid) return [];
  return part.features.flatMap((feature): Seat[] => {
    if (feature.kind !== 'bearing-seat') return [];
    const name = feature.seat === 'bore' ? 'bore' : 'journal';
    const pieces = solid.faces.flatMap(face => face.ref.featureId === feature.id && unsplit(face.ref.face) === name ? face.cylinder ?? [] : []);
    return pieces.length ? [{
      featureId: feature.id, designation: feature.standard.designation, hole: feature.seat === 'bore', diameterMm: pieces[0].radiusMm * 2, pieces,
    }] : [];
  });
}

/** How far along its axis a stretch of a given length about `middle` is from a seat: zero where they touch, less where they overlap. */
const gapTo = (seat: Seat, middle: Vector3, lengthMm: number): number => Math.min(...seat.pieces.map(({ point, direction, fromMm, toMm }) => {
  const along = middle.clone().sub(new Vector3(...point)).dot(new Vector3(...direction));
  return Math.max(fromMm - along, along - toMm) - lengthMm / 2;
}));
const apartFrom = (seat: Seat, at: Vector3): number => Math.max(0, gapTo(seat, at, 0));

/** The part with one seat made for another bearing. */
const withBearing = (part: PartDocument, featureId: string, designation: string): PartDocument => ({
  ...part, versionId: `${part.versionId}:${featureId}:${designation}`,
  features: part.features.map(feature => feature.kind === 'bearing-seat' && feature.id === featureId ? { ...feature, standard: { component: 'bearing' as const, designation } } : feature),
});

/** The parts to build to know which seats can be offered to the bearings joined to them. */
export function seatTrials(assembly: AssemblyDocument, view: LibraryView = sharedView): PartDocument[] {
  const trials = assembly.mates.flatMap(mate => mate.kind === 'unspecified' ? [] : [0, 1].flatMap(end => {
    const [part, other] = [mate.ends[end], mate.ends[1 - end]].map(({ instanceId }) => resolvePart(assembly, assembly.instances.find(item => item.id === instanceId)!.reference));
    if (!part.features.some(feature => feature.kind === 'bearing-seat')) return [];
    const item = itemFor(other, view), wanted = item?.category === 'bearing' ? basicDesignation(item.designation) : '';
    return bearingSeatSize(wanted) ? part.features.flatMap(feature => feature.kind === 'bearing-seat' && feature.standard.designation !== wanted ? [withBearing(part, feature.id, wanted)] : []) : [];
  }));
  return [...new Map(trials.map(part => [part.versionId, part])).values()];
}

/** Whether a part built with one seat made for another bearing builds, and leaves that seat and every other whole. */
function takesBearing(part: PartDocument, rebuilt: Rebuilt | undefined, featureId: string, designation: string): boolean {
  const trial = withBearing(part, featureId, designation), built = rebuilt?.(trial), size = bearingSeatSize(designation);
  if (!built || built.failure || !size) return false;
  return trial.features.every(feature => {
    if (feature.kind !== 'bearing-seat') return true;
    const seat = built.solid.seats?.find(item => item.featureId === feature.id);
    return seat !== undefined && seatWhole(seat) && (feature.id !== featureId || !shoulderLow(seat, size));
  });
}

/** The round faces at one end of a mate, or none for hardware placed in its holes, which its own checks cover: an
 * insert in particular is meant to be wider than the hole it is pressed into. */
function endRounds(assembly: AssemblyDocument, mate: Mate, end: number, view: LibraryView, rebuilt: Rebuilt | undefined): Round[] {
  const { instanceId } = mate.ends[end];
  const instance = assembly.instances.find(item => item.id === instanceId)!;
  const part = resolvePart(assembly, instance.reference), item = itemFor(part, view);
  if (item && ['screw', 'washer', 'nut', 'pin', 'insert', 'rivet', 'spring'].includes(item.category)) return [];
  const matrix = frameMatrix(mateFrames(assembly, mate)[end]);
  const origin = new Vector3().setFromMatrixColumn(matrix, 3), axis = new Vector3().setFromMatrixColumn(matrix, 2).normalize();
  // A counterbore or countersink is part of its hole: the bore is what takes the screw.
  const seats = item ? [] : holesOf(part, rebuilt).filter(hole => hole.seat && onAxis(new Vector3(...hole.from), new Vector3(...hole.axis).normalize(), origin, axis));
  const inSeat = (face: RoundTarget) => face.hole && seats.some(hole => face.radiusMm * 2 > hole.diameterMm + SAME_MM && face.radiusMm * 2 <= hole.seat!.diameterMm + SAME_MM);
  // The middle of the bearing joined here, where it stands now: a sliding mate can have moved it.
  const other = assembly.instances.find(found => found.id === mate.ends[1 - end].instanceId)!, joined = resolvePart(assembly, other.reference);
  const [ring] = itemFor(joined, view)?.category === 'bearing' ? roundsOf(joined, rebuilt) : [];
  const at = ring && new Vector3(...ring.center).applyMatrix4(poseMatrix(other)).applyMatrix4(poseMatrix(instance).invert());
  const [seat] = item || !at ? [] : seatsOf(part, rebuilt).filter(({ pieces: [{ point, direction }] }) => onAxis(new Vector3(...point), new Vector3(...direction).normalize(), origin, axis))
    .sort((a, b) => apartFrom(a, at) - apartFrom(b, at));
  return roundsOf(part, rebuilt).filter(face => onAxis(new Vector3(...face.center), new Vector3(...face.axis).normalize(), origin, axis) && !inSeat(face)).map((face): Round => {
    const base = { instanceId, partName: instance.name, diameterMm: Math.round(face.radiusMm * 2000) / 1000, hole: face.hole,
      apartMm: at ? Math.max(0, Math.abs(at.clone().sub(new Vector3(...face.center)).dot(axis)) - face.lengthMm / 2) : 0 };
    if (item) return { ...base, ...item.category === 'bearing' && { bearing: item.designation }, ...item.category === 'coupling' && face.hole && { clamps: true } };
    if (seat && at && seat.hole === face.hole && Math.abs(seat.diameterMm - face.radiusMm * 2) <= SAME_MM && gapTo(seat, new Vector3(...face.center), face.lengthMm) < -ALONG_MM) return { ...base, seat: { ...seat, apartMm: apartFrom(seat, at), takes: wanted => takesBearing(part, rebuilt, seat.featureId, wanted) } };
    const own = face.hole ? refOf(part, rebuilt, face) : undefined;
    const standard = own?.standard && followsStandard(base.diameterMm, own.standard) ? own.standard : undefined;
    const threaded = threadOf(part, rebuilt, face) ?? (isScrewHole(standard) && isThreadedFit(standard.fit) || isInsertHole(standard) ? standard.thread : undefined);
    // A thread the designer added as its own feature would not follow a new diameter, so that hole is not offered.
    const fixed = own !== undefined && threadsOn(part, holeGroup(part, own.ref)).length > 0;
    return { ...base, ...own && !fixed && { ref: own.ref }, ...standard && { standard }, ...threaded && { threaded } };
  });
}

/* What a hole can do for a screw */

type Role = 'clearance' | 'tapped';
interface Reading { thread: string; role: Role }

/** The screw a hole says it is for. */
const namedThread = (round: Round): string | undefined => round.threaded ?? (isScrewHole(round.standard) ? round.standard.thread : undefined);
/** The screws a hole can serve: what it says it is for, else the screw `other` names where it suits that one,
 * else every size its diameter is a standard hole of. */
function readings(round: Round, other?: Round): Reading[] {
  if (round.threaded) return [{ thread: round.threaded, role: 'tapped' }];
  if (isScrewHole(round.standard)) return [{ thread: round.standard.thread, role: 'clearance' }];
  // A hole made for a pin, a rivet or a spring takes no screw.
  if (round.standard) return [];
  const asked = other && namedThread(other), role = asked && holeFor(threadKey(asked), round.diameterMm);
  if (asked && role) return [{ thread: asked, role }];
  return threadsOfType('socket-head').flatMap(({ designation }): Reading[] => {
    const key = threadKey(designation);
    // M3 to M8 accept the range the screw check accepts, not only the three listed drills.
    const ranged = holeSizes[key] && holeFor(key, round.diameterMm);
    if (ranged) return [{ thread: designation, role: ranged }];
    return (['close', 'normal', 'loose', 'tapped'] as const).flatMap(fit => {
      const drill = holeDiameterMm({ type: 'socket-head', thread: designation, fit });
      return drill !== undefined && Math.abs(drill - round.diameterMm) <= SAME_MM ? [{ thread: designation, role: fit === 'tapped' ? 'tapped' as const : 'clearance' as const }] : [];
    });
  });
}

const article = (word: string) => /^[aeioM8]/.test(word) ? 'an' : 'a';
/** "M5 clearance hole", "M4 threaded hole", or the diameter. */
function holeName(round: Round): string {
  if (isInsertHole(round.standard)) return `${threadKey(round.standard.thread)} insert hole`;
  if (round.threaded) return `${threadKey(round.threaded)} threaded hole`;
  if (isScrewHole(round.standard)) return `${threadKey(round.standard.thread)} clearance hole`;
  if (round.standard) return `${size(round)} ${round.standard.component} hole`;
  const [first] = readings(round);
  return first?.role === 'clearance' ? `${threadKey(first.thread)} clearance hole` : `${size(round)} hole`;
}

/** Whether one pin or rivet, or one screw with what it threads into, suits both holes. */
function holesSuit(a: Round, b: Round): boolean {
  // A spring only sits in its pocket: another hole on the line is no part of it, unless it is a pocket too.
  if (isSpringHole(a.standard) || isSpringHole(b.standard)) return !(isSpringHole(a.standard) && isSpringHole(b.standard)) || a.standard.holeMm === b.standard.holeMm;
  for (const [made, other] of [[a, b], [b, a]]) {
    if (!isRivetHole(made.standard)) continue;
    // A plain opening over twice as wide only lets something through.
    const passes = !other.standard && !other.threaded && other.diameterMm > 2 * made.diameterMm;
    return passes || !other.threaded && !rivetMisfit(made.standard, other);
  }
  // A pin goes through holes of its own size.
  if ([a, b].some(round => isPinHole(round.standard))) return ![a, b].some(namedThread) && Math.abs(a.diameterMm - b.diameterMm) <= SAME_MM;
  // An opening that is no screw's hole and over twice the other lets something through, such as a motor's
  // boss or a cable, on the same line as the joint: it is not the other half of it.
  const [small, large] = a.diameterMm < b.diameterMm ? [a, b] : [b, a];
  if (large.diameterMm > 2 * small.diameterMm && !readings(large, small).length) return true;
  const named = [a, b].some(namedThread);
  // Two plain holes of one size take a pin, or a bolt with a nut.
  if (!named && Math.abs(a.diameterMm - b.diameterMm) <= SAME_MM) return true;
  return readings(a, b).some(first => readings(b, a).some(second => sizeKey(first.thread) === sizeKey(second.thread) && !(first.role === 'tapped' && second.role === 'tapped')));
}

/** Whether a shaft suits the hole or bore it was joined into. */
function shaftSuits(hole: Round, shaft: Round, mate: Mate): boolean {
  const gap = hole.diameterMm - shaft.diameterMm;
  if (shaft.bearing) return gap >= -SEAT.under && gap <= SEAT.over;
  if (hole.bearing) return gap >= -SHAFT.over && gap <= SHAFT.under;
  // A clamping hub closes on a shaft of its own bore and on no other.
  if (hole.clamps) return Math.abs(gap) <= SAME_MM;
  if (hole.threaded) return Math.abs(shaft.diameterMm - (threadInfo(hole.threaded)?.diameterMm ?? hole.diameterMm)) <= 0.1;
  if (gap < -SAME_MM) return false;
  // Held still on a face, a much wider hole is only room for the shaft to pass through.
  const bears = mate.kind === 'cylindrical' || mate.kind === 'revolute' || mate.kind === 'slider';
  return !bears || gap <= Math.max(0.5, shaft.diameterMm * 0.1);
}

/** `round` resized to suit `other`, as an offer, or nothing when it is not a hole that can be changed. */
function offer(round: Round, other: Round): HoleOffer[] {
  if (!round.ref || !round.hole) return [];
  // A hole made for an insert, a rivet or a spring stays made for it: what it is joined to is changed instead.
  if (isFittingHole(round.standard)) return [];
  // A counterbore or countersink is never dropped by an offer, so the hole stays made for its own kind of screw.
  const sunk = isScrewHole(round.standard) && round.standard.seat ? round.standard : undefined;
  const made = (diameterMm: number, what: string, standard?: HoleStandard): HoleOffer[] => (sunk && !isScrewHole(standard)) || (!standard && Math.abs(diameterMm - round.diameterMm) <= SAME_MM) ? [] : [{
    label: `Make the ${round.partName} hole ${what}`, instanceId: round.instanceId, ref: round.ref!, diameterMm, ...standard && { standard },
  }];
  if (!other.hole) return made(other.diameterMm, `Ø${mm(other.diameterMm)} mm`);
  if (isPinHole(other.standard)) {
    // A dowel is held in one part and slides into the other; a clevis pin passes both.
    const { check: _, ...pin } = other.standard, fit = pin.fit === 'press' ? 'slip' as const : pin.fit;
    return made(pin.diameterMm, `a pin hole for the same pin (Ø${mm(pin.diameterMm)} mm, ${lowerFirst(pinFitLabels[fit])})`, { ...pin, lengthMm: null, fit });
  }
  const [wanted] = readings(other, round);
  if (!wanted) return made(other.diameterMm, `Ø${mm(other.diameterMm)} mm`);
  // A screw passes one part and threads into the other, or passes both into a nut.
  const role: Role = wanted.role === 'tapped' ? 'clearance' : round.threaded || readings(round).some(reading => reading.role === 'tapped') ? 'tapped' : 'clearance';
  const like = sunk ?? (isScrewHole(other.standard) ? other.standard : undefined), type = like?.type ?? 'socket-head';
  const fit = role === 'tapped' ? type === 'self-tapping' ? 'pilot' as const : 'tapped' as const : 'normal' as const;
  const key = threadKey(wanted.thread);
  // A set or a tapping screw has no clearance fit to name, so the hole it passes is a plain diameter.
  if (!fitsOfType(type).includes(fit)) {
    const holeMm = holeSize(key)?.holeMm;
    return holeMm === undefined ? [] : made(holeMm, `Ø${mm(holeMm)} mm, for the ${key} screw to pass through`);
  }
  const diameterMm = holeDiameterMm({ type, thread: wanted.thread, fit });
  if (diameterMm === undefined) return [];
  const what = `${article(key)} ${key} ${role === 'tapped' ? 'threaded' : 'clearance'} hole (Ø${mm(diameterMm)} mm)`;
  const standard: ScrewHoleStandard = { ...referenceFor(type, wanted.thread, like), lengthMm: null, fit, ...sunk && { seat: sunk.seat } };
  return seatProblem(standard) ? [] : made(diameterMm, what, standard);
}

const boundary = (designation: string) => {
  const size = bearingSeatSize(designation);
  return size ? ` (${size.boreMm} × ${size.outerMm} × ${size.widthMm} mm)` : '';
};

/** A seat against the bearing joined to it: made for that bearing, or not. */
function judgeSeat(seated: Round & { seat: NonNullable<Round['seat']> }, bearing: Round & { bearing: string }): { text: string; offers: FitOffer[] } | null {
  const { seat } = seated, wanted = basicDesignation(bearing.bearing);
  if (seat.designation === wanted) return null;
  return {
    text: `${seated.partName} has a ${seat.designation} seat${boundary(seat.designation)} and is joined to a ${bearing.bearing} bearing${boundary(wanted)}.`,
    offers: seat.takes(wanted) ? [{ label: `Make the ${seated.partName} seat for the ${wanted} bearing`, instanceId: seated.instanceId, seat: { featureId: seat.featureId, designation: wanted } }] : [],
  };
}

function judge(first: Round, second: Round, mate: Mate): { text: string; offers: FitOffer[] } | null {
  for (const [seated, bearing] of [[first, second], [second, first]]) {
    if (seated.seat && bearing.bearing) return judgeSeat({ ...seated, seat: seated.seat }, { ...bearing, bearing: bearing.bearing });
  }
  if (first.hole && second.hole) {
    if (holesSuit(first, second)) return null;
    const names = `${holeName(first)} in ${first.partName} and ${holeName(second)} in ${second.partName}`;
    const shared = readings(first, second).some(a => readings(second, first).some(b => a.thread === b.thread));
    const single = [first, second].flatMap(round => isRivetHole(round.standard) || isSpringHole(round.standard) ? [round.standard.component] : [])[0];
    const why = single ? `no one ${single} suits both` : shared ? 'a screw cannot draw two threads together, so one needs to be a clearance hole'
      : readings(first).length || readings(second).length ? "these don't take the same bolt" : 'no one pin or bolt suits both';
    // Change the hole that says least about itself first.
    const weight = (round: Round) => round.standard || round.threaded ? 2 : readings(round).length ? 1 : 0;
    const [keep, change] = weight(second) > weight(first) ? [second, first] : [first, second];
    return { text: `${names}: ${why}.`, offers: [...offer(change, keep), ...offer(keep, change)] };
  }
  const [hole, shaft] = first.hole ? [first, second] : [second, first];
  if (shaftSuits(hole, shaft, mate)) return null;
  const gap = hole.diameterMm - shaft.diameterMm;
  if (shaft.bearing) {
    return { text: `${size(hole)} bore in ${hole.partName} for the ${shaft.bearing} bearing with a ${size(shaft)} outside: ${gap < 0 ? 'it will not go in' : 'it will not be held'}.`, offers: offer(hole, shaft) };
  }
  if (hole.bearing) return { text: `${size(shaft)} shaft of ${shaft.partName} ${gap < 0 ? 'does not go into' : 'is loose in'} the ${size(hole)} bore of the ${hole.bearing} bearing.`, offers: [] };
  if (hole.clamps) {
    return { text: `${size(shaft)} shaft of ${shaft.partName} and the ${size(hole)} bore of ${hole.partName}: ${gap < 0 ? 'it will not go in' : 'the hub cannot clamp it'}. Choose the coupling’s bore to match, or turn the shaft end to the bore.`, offers: [] };
  }
  if (hole.threaded) return { text: `${size(shaft)} shaft of ${shaft.partName} does not thread into the ${holeName(hole)} in ${hole.partName}.`, offers: [] };
  return { text: `${size(shaft)} shaft of ${shaft.partName} ${gap < 0 ? 'does not go into' : 'is loose in'} the ${size(hole)} hole in ${hole.partName}.`, offers: offer(hole, shaft) };
}

/** What one mate joins that does not suit, or nothing. */
export function holeFitNote(assembly: AssemblyDocument, mate: Mate, view: LibraryView = sharedView, rebuilt?: Rebuilt): FitNote | null {
  if (mate.kind === 'unspecified') return null;
  const [a, b] = [0, 1].map(end => endRounds(assembly, mate, end, view, rebuilt));
  // Where a bearing meets a seat, only the face it bears in counts: not the bore behind its shoulder, or the
  // shaft beside its journal. One that stands on a plain face that suits it is not at the seat.
  const facing = (rounds: Round[], others: Round[]) => {
    const seated = rounds.filter(round => round.seat);
    const plain = seated.length > 0 && rounds.some(round => round.apartMm < seated[0].seat!.apartMm - ALONG_MM
      && others.some(other => other.hole !== round.hole && (round.hole ? shaftSuits(round, other, mate) : shaftSuits(other, round, mate))));
    return plain ? [] : seated.length ? seated : rounds;
  };
  const pairs = facing(a, b).flatMap(first => facing(b, a).flatMap(second => {
    // Two shafts join nothing, and a bearing's bore takes only a shaft, its outside only a hole.
    const fits = (x: Round, y: Round) => !(x.bearing && x.hole && y.hole) && !(x.bearing && !x.hole && !y.hole);
    return (first.hole || second.hole) && fits(first, second) && fits(second, first) ? [{ first, second, apart: Math.abs(first.diameterMm - second.diameterMm) }] : [];
  }));
  // A part may have several faces on the axis, such as a boss around a shaft: if any two of them suit, it is made to fit.
  const judged = pairs.sort((x, y) => x.apart - y.apart).map(pair => judge(pair.first, pair.second, mate));
  const worst = judged[0];
  if (!worst || judged.includes(null)) return null;
  return { mateId: mate.id, instanceIds: [mate.ends[0].instanceId, mate.ends[1].instanceId], ...worst };
}

/** The notes of every mate. One whose holes a placed screw or pin already goes through is left to its check. */
export function holeFitNotes(assembly: AssemblyDocument, view: LibraryView = sharedView, rebuilt?: Rebuilt): FitNote[] {
  const notes = assembly.mates.flatMap(mate => holeFitNote(assembly, mate, view, rebuilt) ?? []);
  if (!notes.length) return notes;
  const placed = [
    ...jointsOf(assembly, view, rebuilt).map(({ screw, holes }) => ({ fastener: screw, holes })),
    ...pinJointsOf(assembly, view, rebuilt).map(({ pin, holes }) => ({ fastener: pin, holes: holes.filter(hole => hole.aligned) })),
  ];
  return notes.filter(note => {
    const mate = assembly.mates.find(item => item.id === note.mateId)!, base = assembly.instances.find(item => item.id === note.instanceIds[0])!;
    const matrix = poseMatrix(base).multiply(frameMatrix(mateFrames(assembly, mate)[0]));
    const origin = new Vector3().setFromMatrixPosition(matrix), axis = new Vector3().setFromMatrixColumn(matrix, 2).normalize();
    return !placed.some(({ fastener, holes }) => note.instanceIds.every(id => holes.some(hole => hole.instanceId === id))
      && onAxis(new Vector3(...fastener.positionMm), new Vector3(0, 0, 1).applyEuler(new Euler(...fastener.rotationRad, 'XYZ')), origin, axis));
  });
}

/** What is said of a join just made, with a word when the two sizes do not suit each other. */
export type WithFitNote = (made: { assembly: AssemblyDocument; mateId: string }, said: string) => string;

export function joinSaid({ assembly, mateId }: { assembly: AssemblyDocument; mateId: string }, said: string, view: LibraryView, rebuilt: Rebuilt, units: Units): string {
  const fit = holeFitNotes(assembly, view, rebuilt).find(note => note.mateId === mateId);
  return fit ? `${said} Note: ${units.prose(fit.text)}${fit.offers.length ? ' Checks offers the matching size.' : ''}` : said;
}

/** A review that resizes the one hole, or remakes the one seat, an offer names. Nothing changes until it is accepted. */
export function proposeFit<T extends CadDocument>(document: T, chosen: FitOffer): T {
  if (document.kind !== 'assembly') throw Error('Joined holes are resized in an assembly.');
  const assembly = document as AssemblyDocument;
  if (assembly.proposals.some(item => item.status === 'pending' && item.source.recipeId === HOLE_RECIPE)) {
    throw Error('A hole change is already waiting in the review queue. Accept or reject it first.');
  }
  const instance = assembly.instances.find(item => item.id === chosen.instanceId);
  if (!instance) throw Error('That part is no longer in the assembly.');
  const before = resolvePart(assembly, instance.reference);
  if ('seat' in chosen) {
    const { featureId, designation } = chosen.seat;
    if (!before.features.some(feature => feature.kind === 'bearing-seat' && feature.id === featureId)) throw Error('That seat is no longer in the part.');
    return review(assembly, before, { ...withBearing(before, featureId, designation), revision: before.revision + 1, versionId: identity() }, chosen.label, 'so the bearing joined to it fits') as T;
  }
  const holes = holeGroup(before, chosen.ref);
  if (!holesOf(before).some(hole => holes.some(ref => holeKey(ref) === holeKey(hole.ref))) && !before.features.some(feature => chosen.ref.kind === 'hole' && feature.id === chosen.ref.featureId)) {
    throw Error('That hole is no longer in the part.');
  }
  const { ref } = chosen;
  const feature = ref.kind === 'hole' ? before.features.find(item => item.id === ref.featureId) : undefined;
  // A load stated for the hole stays with it while it is made for the same kind of part.
  const held = feature?.kind === 'hole' ? feature.standard : undefined;
  const check = held && held.component === chosen.standard?.component ? held.check : undefined;
  let after = chosen.standard ? withReference(before, chosen.ref, { ...chosen.standard, ...check && { check } } as HoleStandard) : before;
  after = { ...withHoleDiameter(after, chosen.ref, chosen.diameterMm), revision: before.revision + 1, versionId: identity() };
  return review(assembly, before, after, chosen.label, 'so what it is joined to suits it') as T;
}

/** The assembly with one part's change waiting to be accepted. */
function review(assembly: AssemblyDocument, before: PartDocument, after: PartDocument, title: string, why: string): AssemblyDocument {
  const groupId = identity();
  const changes: AssemblyChange[] = [{ collection: 'parts', before, after }, ...repinned(assembly, before, after)];
  const proposal: Proposal<AssemblyChange> = {
    id: `${groupId}:hole`, title, status: 'pending', requires: [], changes,
    rationale: [`${title}, ${why}. Every placed copy of ${before.name} and its drawing follow. Undo takes it back.`],
    source: { recipeId: HOLE_RECIPE, recipeVersion: 1, groupId, prompt: null, parameters: [] },
  };
  return editDocument(assembly, draft => { draft.proposals = [...draft.proposals, proposal]; }) as AssemblyDocument;
}
