/* The geometry of a revolve that needs no kernel: which way it turns, whether the profile
 * may be turned at all, and the surface it sweeps, for the preview and for placing parts. */
import { ShapeUtils, Vector2, Vector3 } from 'three';
import type { SketchEntity, SketchFeature } from './documents';
import type { Vec3 } from './model';
import { closedProfile, type UV } from './profile';
import { framePoint, type SketchFrame } from './sketchFrame';
import { isConstruction, pointUv, profileOf } from './sketchGeometry';

const ON_AXIS_MM = 1e-6;

/** A sketch line to turn about, as a point and a unit direction in the part. The direction is
 * chosen so that the profile leaves the sketch plane the way the plane faces, as an extrusion does. */
export interface RevolveAxis { point: Vec3; direction: Vec3 }

export const AXIS_CROSSED = 'The profile crosses the axis. Keep it on one side of the line it turns about.';
export const AXIS_MISSING = 'The line this revolve turns about is missing.';

/** Throws when the line is missing or the profile is on both sides of it. */
export function revolveAxis(sketch: SketchFeature, axisId: string, frame: SketchFrame): RevolveAxis {
  const line = sketch.entities.find(entity => entity.id === axisId);
  if (line?.kind !== 'line') throw Error(AXIS_MISSING);
  const a = pointUv(sketch, line.start), b = pointUv(sketch, line.end);
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (length < 0.01) throw Error('The axis is too short to turn about.');
  const along: UV = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  const offsets = closedProfile(profileOf(sketch)).points.map(([u, v]) => along[0] * (v - a[1]) - along[1] * (u - a[0]));
  const low = Math.min(...offsets), high = Math.max(...offsets);
  if (low < -ON_AXIS_MM && high > ON_AXIS_MM) throw Error(AXIS_CROSSED);
  const start = framePoint(frame, a), end = framePoint(frame, b);
  const direction = new Vector3(...end).sub(new Vector3(...start)).normalize();
  // A point of the profile off the axis first moves along direction × radius.
  const sample = closedProfile(profileOf(sketch)).points[offsets.findIndex(offset => Math.abs(offset) === Math.max(-low, high))];
  const radius = new Vector3(...framePoint(frame, sample)).sub(new Vector3(...start));
  if (direction.clone().cross(radius).dot(new Vector3(...frame.n)) < 0) direction.negate();
  return { point: start, direction: direction.toArray() };
}

/** The lines of a sketch a revolve can turn about: centerlines first, then sides of the
 * profile through the sketch origin, then the other sides. */
export function axisChoices(sketch: SketchFeature, frame: SketchFrame): string[] {
  const rank = (entity: SketchEntity) => {
    if (entity.kind !== 'line') return 0;
    if (isConstruction(entity)) return 2;
    const [a, b] = [pointUv(sketch, entity.start), pointUv(sketch, entity.end)];
    return Math.abs(a[0] * b[1] - a[1] * b[0]) < ON_AXIS_MM ? 1 : 0;
  };
  return sketch.entities.filter(entity => entity.kind === 'line')
    .sort((a, b) => rank(b) - rank(a))
    .filter(entity => { try { revolveAxis(sketch, entity.id, frame); return true; } catch { return false; } })
    .map(entity => entity.id);
}

export const turned = (point: Vec3, { point: on, direction }: RevolveAxis, angleRad: number): Vec3 => {
  const origin = new Vector3(...on);
  return new Vector3(...point).sub(origin).applyAxisAngle(new Vector3(...direction), angleRad).add(origin).toArray();
};

/** A display-only shell of the swept profile: triangles, and the outlines to draw as edges. */
export interface Sweep { positions: number[]; indices: number[]; edges: number[] }

const STEP_DEG = 6;

export function revolveSweep(sketch: SketchFeature, frame: SketchFrame, axis: RevolveAxis, angleDeg: number): Sweep {
  const { points, holes } = closedProfile(profileOf(sketch));
  const loops = [points, ...holes].map(loop => loop.map(uv => framePoint(frame, uv)));
  const steps = Math.max(1, Math.ceil(angleDeg / STEP_DEG));
  const full = angleDeg >= 360;
  const positions: number[] = [], indices: number[] = [], edges: number[] = [];
  const add = (point: Vec3) => positions.push(...point) / 3 - 1;
  const at = (point: Vec3, step: number) => turned(point, axis, angleDeg * Math.PI / 180 * step / steps);
  for (const loop of loops) {
    const rings = Array.from({ length: steps + 1 }, (_, step) => loop.map(point => add(at(point, step))));
    for (let step = 0; step < steps; step++) for (let i = 0; i < loop.length; i++) {
      const j = (i + 1) % loop.length;
      indices.push(rings[step][i], rings[step][j], rings[step + 1][j], rings[step][i], rings[step + 1][j], rings[step + 1][i]);
    }
    if (!full) for (const step of [0, steps]) for (let i = 0; i < loop.length; i++) edges.push(...at(loop[i], step), ...at(loop[(i + 1) % loop.length], step));
  }
  if (!full) {
    const flat = [points, ...holes].map(loop => loop.map(([u, v]) => new Vector2(u, v)));
    const all = loops.flat();
    const faces = ShapeUtils.triangulateShape([...flat[0]], flat.slice(1).map(loop => [...loop]));
    for (const step of [0, steps]) {
      const base = all.map(point => add(at(point, step)));
      for (const face of faces) indices.push(...face.map(i => base[i]));
    }
  }
  return { positions, indices, edges };
}

/** The point the angle handle rides: the middle of the profile's reach from the axis, turned. */
export function sweepGuide(sketch: SketchFeature, frame: SketchFrame, axis: RevolveAxis): { center: Vec3; start: Vec3 } {
  const samples = closedProfile(profileOf(sketch)).points.map(uv => new Vector3(...framePoint(frame, uv)));
  const origin = new Vector3(...axis.point), direction = new Vector3(...axis.direction);
  const along = (point: Vector3) => point.clone().sub(origin).dot(direction);
  const radial = (point: Vector3) => point.clone().sub(origin).addScaledVector(direction, -along(point));
  // The profile's farthest reach, so the handle sits on the rim of what is swept.
  const far = samples.reduce((best, next) => radial(next).lengthSq() > radial(best).lengthSq() ? next : best, samples[0]);
  const middle = samples.reduce((sum, point) => sum + along(point), 0) / samples.length;
  const center = origin.clone().addScaledVector(direction, middle);
  return { center: center.toArray(), start: center.clone().add(radial(far)).toArray() };
}
