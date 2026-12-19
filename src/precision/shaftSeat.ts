/* Where a keyway or a ring groove sits on a round face: which end it is measured from and which way
 * round the axis it looks. The kernel cuts from this and the view previews from it, so they agree. */
import { faceKey, unsplit } from '../kernel/references';
import type { KernelCylinder, KernelFace, KernelSolid, Span } from '../kernel/types';
import type { FaceReference, PartDocument, PartFeature } from './documents';
import type { Vec3 } from './model';

const add = (a: Vec3, b: Vec3, scale: number): Vec3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec3): Vec3 => { const length = Math.hypot(...a); return [a[0] / length || 0, a[1] / length || 0, a[2] / length || 0]; };

export interface ShaftFrame {
  /** The point on the axis at the end a position is measured from, and the direction into the face. */
  start: Vec3;
  along: Vec3;
  lengthMm: number;
  radiusMm: number;
  /** Out from the axis to the middle of a keyway, and across it. */
  out: Vec3;
  side: Vec3;
}

/** The pieces of one round surface, which a groove may have split, as one. */
export const joinCylinders = (pieces: KernelCylinder[]): KernelCylinder =>
  ({ ...pieces[0], fromMm: Math.min(...pieces.map(item => item.fromMm)), toMm: Math.max(...pieces.map(item => item.toMm)) });

/** The name a round surface goes by, whichever piece of it was picked. */
export const surfaceRef = (ref: FaceReference): FaceReference => ({ featureId: ref.featureId, face: unsplit(ref.face) });

/** A round surface whole, and the pieces it is in. */
export interface RoundSurface { key: string; ref: FaceReference; cylinder: KernelCylinder; pieces: KernelCylinder[]; face: KernelFace }

/** Whether a feature cuts a keyway or a groove, whose own round walls and floor are no shaft or bore. */
export const cutsSeat = (feature: PartFeature): boolean => feature.kind === 'keyway' || feature.kind === 'ring-groove' || feature.kind === 'seal-groove';

/** Every round shaft and bore of the solid, once each, in the order of its faces. The walls of a keyway or
 * a groove are not offered, nor is anything of a bearing or coupling seat but the journal, which can take a ring groove. */
export function roundSurfaces(solid: KernelSolid, part: Pick<PartDocument, 'features'>): RoundSurface[] {
  const cuts = new Set(part.features.flatMap(feature => cutsSeat(feature) ? [feature.id] : []));
  const seats = new Set(part.features.flatMap(feature => feature.kind === 'bearing-seat' || feature.kind === 'coupling-seat' ? [feature.id] : []));
  const found = new Map<string, KernelFace[]>();
  for (const face of solid.faces) {
    if (!face.cylinder || cuts.has(face.ref.featureId) || (seats.has(face.ref.featureId) && unsplit(face.ref.face) !== 'journal')) continue;
    const key = faceKey(surfaceRef(face.ref));
    found.set(key, [...found.get(key) ?? [], face]);
  }
  return [...found].map(([key, faces]) => {
    const pieces = faces.map(face => face.cylinder!);
    return { key, ref: surfaceRef(faces[0].ref), face: faces[0], cylinder: joinCylinders(pieces), pieces };
  });
}

/** The axis, ends and facing of a round face. As for a thread, a position is measured from the end toward
 * +Z (+X along a shaft that lies flat), and `angleDeg` 0 faces up, or +X on an upright shaft. */
export function shaftFrame(cylinder: KernelCylinder, fromFarEnd = false, angleDeg = 0): ShaftFrame {
  const { point, direction, fromMm, toMm, radiusMm } = cylinder;
  const sign = [2, 0, 1].map(i => direction[i]).find(value => Math.abs(value) > 1e-9)! > 0 ? 1 : -1;
  const axis: Vec3 = [direction[0] * sign || 0, direction[1] * sign || 0, direction[2] * sign || 0];
  const [low, high] = sign > 0 ? [fromMm, toMm] : [-toMm, -fromMm];
  const origin = add(point, axis, 0);
  const start = add(origin, axis, fromFarEnd ? low : high);
  const up: Vec3 = Math.abs(axis[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const first = unit(add(up, axis, -dot(up, axis))), second = cross(axis, first);
  const angle = angleDeg * Math.PI / 180;
  const out = unit(add(add([0, 0, 0], first, Math.cos(angle)), second, Math.sin(angle)));
  const along: Vec3 = fromFarEnd ? axis : [-axis[0] || 0, -axis[1] || 0, -axis[2] || 0];
  return { start, along, lengthMm: toMm - fromMm, radiusMm, out, side: cross(axis, out) };
}

/** Stretches in order, those that meet or overlap as one. */
export function joinSpans(spans: Span[]): Span[] {
  const joined: Span[] = [];
  for (const span of [...spans].sort((a, b) => a.fromMm - b.fromMm)) {
    const last = joined.at(-1);
    if (last && span.fromMm <= last.toMm + 1e-6) last.toMm = Math.max(last.toMm, span.toMm);
    else joined.push({ ...span });
  }
  return joined;
}

/** Where the pieces of a round surface are along its frame. */
export const materialAlong = ({ start, along }: ShaftFrame, pieces: KernelCylinder[]): Span[] => joinSpans(pieces.map(piece => {
  const [a, b] = [piece.fromMm, piece.toMm].map(mm => dot(add(add(piece.point, start, -1), piece.direction, mm), along));
  return { fromMm: Math.min(a, b), toMm: Math.max(a, b) };
}));

/** A point `alongMm` from the end, `sideMm` across and `outMm` from the axis. */
export const shaftPoint = ({ start, along, side, out }: ShaftFrame, alongMm: number, sideMm: number, outMm: number): Vec3 =>
  add(add(add(start, along, alongMm), side, sideMm), out, outMm);

/** The keyseat's outline as it shows on the surface, for the view before it is cut. */
export function keywayOutline(frame: ShaftFrame, fromMm: number, lengthMm: number, widthMm: number, rounded: boolean): Vec3[] {
  const half = widthMm / 2, on = (s: number, t: number) => shaftPoint(frame, s, t, Math.sqrt(Math.max(0, frame.radiusMm ** 2 - t ** 2)) + 0.02);
  const end = rounded ? Math.min(half, lengthMm / 2) : 0;
  const cap = (centre: number, turn: 1 | -1) => Array.from({ length: 17 }, (_, i) => {
    const angle = -Math.PI / 2 + Math.PI * i / 16;
    return on(centre + turn * end * Math.cos(angle), turn * half * Math.sin(angle));
  });
  const points = rounded ? [...cap(fromMm + lengthMm - end, 1), ...cap(fromMm + end, -1)]
    : [on(fromMm, -half), on(fromMm + lengthMm, -half), on(fromMm + lengthMm, half), on(fromMm, half)];
  return [...points, points[0]];
}

/** A circle round the shaft `alongMm` from the end, for a groove's two edges. */
export const shaftCircle = (frame: ShaftFrame, alongMm: number): Vec3[] => Array.from({ length: 65 }, (_, i) => {
  const angle = Math.PI * i / 32, radius = frame.radiusMm + 0.02;
  return shaftPoint(frame, alongMm, radius * Math.sin(angle), radius * Math.cos(angle));
});
