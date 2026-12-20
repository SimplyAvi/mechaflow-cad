export type UV = readonly [number, number];

/** One closed outline (a loop of lines and arcs over shared point identities, or
 * a circle) and any circles inside it, which are holes. In millimeters; the
 * renderer needs only this much of a sketch.
 */
export interface ProfileOutline {
  points: { id: string; uv: [number, number] }[];
  entities: (
    | { id: string; kind: 'line'; start: string; end: string }
    | { id: string; kind: 'arc'; start: string; end: string; center: string; clockwise: boolean }
    | { id: string; kind: 'circle'; center: string; radius: number }
  )[];
}
export const PROFILE_CHORD_TOLERANCE_MM = 0.002;
const cross = (a: UV, b: UV): number => a[0] * b[1] - a[1] * b[0];
const subtract = (a: UV, b: UV): UV => [a[0] - b[0], a[1] - b[1]];
const distance = (a: UV, b: UV): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export interface ClosedProfile {
  /** Samples of the outline, and of each hole through it. */
  points: UV[]; holes: UV[][];
  /** Area of the outline less its holes. */
  areaMm2: number;
  bounds: [UV, UV];
}

type Outline = Omit<ClosedProfile, 'holes'>;
interface Circle { center: UV; radius: number }

function circleProfile(c: UV, radius: number): Outline {
  if (!Number.isFinite(radius) || radius < 0.01) throw Error('Degenerate circle: the radius must be at least 0.01 mm.');
  const step = 2 * Math.acos(Math.max(-1, 1 - PROFILE_CHORD_TOLERANCE_MM / radius));
  const count = Math.max(32, Math.ceil(2 * Math.PI / Math.min(Math.PI / 16, step)));
  if (count > 4096) throw Error('Profile exceeds the bounded tessellation limit.');
  const points = Array.from({ length: count }, (_, i): UV => {
    const angle = 2 * Math.PI * i / count;
    return [c[0] + radius * Math.cos(angle), c[1] + radius * Math.sin(angle)];
  });
  return { points, areaMm2: Math.PI * radius * radius, bounds: [[c[0] - radius, c[1] - radius], [c[0] + radius, c[1] + radius]] };
}

const pointDistance = (p: UV, u: UV, v: UV): number => {
  const delta = subtract(v, u), relative = subtract(p, u);
  const t = Math.max(0, Math.min(1, (relative[0] * delta[0] + relative[1] * delta[1]) / (delta[0] ** 2 + delta[1] ** 2)));
  return distance(p, [u[0] + delta[0] * t, u[1] + delta[1] * t]);
};

const CLEARANCE_MM = PROFILE_CHORD_TOLERANCE_MM * 2;
const HOLE_PROBLEM = 'Circles inside the outline cut holes. Keep every hole inside the outline and clear of the other holes.';

/** Whether the whole circle sits inside the sampled outline, clear of its edge. */
function inside({ center, radius }: Circle, outline: UV[]): boolean {
  let within = false;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i], b = outline[(i + 1) % outline.length];
    if (pointDistance(center, a, b) <= radius + CLEARANCE_MM) return false;
    if ((a[1] > center[1]) !== (b[1] > center[1]) && center[0] < a[0] + (center[1] - a[1]) / (b[1] - a[1]) * (b[0] - a[0])) within = !within;
  }
  return within;
}

/** Ordered outline with its holes. Circular arcs remain exact canonical entities.
 * Samples are disposable; intersections closer than tessellation tolerance are unsupported.
 * Only circles make holes; no splines, solver or Boolean interpretation is performed.
 */
export function closedProfile(sketch: ProfileOutline): ClosedProfile {
  const lookup = new Map(sketch.points.map(p => [p.id, p.uv]));
  const point = (id: string): UV => {
    const p = lookup.get(id);
    if (!p || p.some(v => !Number.isFinite(v))) throw Error('Missing or invalid profile point.');
    return p;
  };
  const circles: Circle[] = sketch.entities.flatMap(e => e.kind === 'circle' ? [{ center: point(e.center), radius: e.radius }] : []);
  if (circles.some(circle => !Number.isFinite(circle.radius) || circle.radius < 0.01)) throw Error('Degenerate circle: the radius must be at least 0.01 mm.');
  const entities = sketch.entities.flatMap(e => e.kind === 'circle' ? [] : [e]);
  // Without edges the largest circle is the outline and the rest are its holes.
  const rim = entities.length ? undefined : circles.reduce<Circle | undefined>((best, next) => !best || next.radius > best.radius ? next : best, undefined);
  const holes = circles.filter(circle => circle !== rim);
  const outline = rim ? circleProfile(rim.center, rim.radius) : edgeProfile(entities, point);
  const contained = holes.every(hole => rim
    ? distance(hole.center, rim.center) + hole.radius < rim.radius - CLEARANCE_MM
    : inside(hole, outline.points));
  if (!contained || holes.some((a, i) => holes.slice(i + 1).some(b => distance(a.center, b.center) <= a.radius + b.radius + CLEARANCE_MM))) throw Error(HOLE_PROBLEM);
  return {
    points: outline.points,
    holes: holes.map(hole => circleProfile(hole.center, hole.radius).points),
    areaMm2: outline.areaMm2 - holes.reduce((sum, hole) => sum + Math.PI * hole.radius ** 2, 0),
    bounds: outline.bounds,
  };
}

type Edge = Exclude<ProfileOutline['entities'][number], { kind: 'circle' }>;

/** One ordered loop of lines and arcs. */
function edgeProfile(entities: Edge[], point: (id: string) => UV): Outline {
  if (entities.length < 2 || entities.some((e, i) => e.end !== entities[(i + 1) % entities.length].start)) throw Error('Open profile: use shared endpoint identities to close the ordered loop.');
  if (new Set(entities.map(e => e.start)).size !== entities.length) throw Error('Profile revisits an endpoint.');
  const samples: UV[] = [], owners: number[] = [], extrema: UV[] = [];
  let twiceArea = 0;
  entities.forEach((e, index) => {
    const a = point(e.start), b = point(e.end);
    if (distance(a, b) < 0.01) throw Error('Degenerate profile edge: endpoints must be at least 0.01 mm apart.');
    samples.push(a); owners.push(index); extrema.push(a, b);
    if (e.kind === 'line') { twiceArea += cross(a, b); return; }
    const c = point(e.center), radius = distance(a, c);
    if (radius < 0.01 || Math.abs(radius - distance(b, c)) > 1e-8 * Math.max(1, radius)) throw Error('Arc endpoints must have the same nonzero radius.');
    const start = Math.atan2(a[1] - c[1], a[0] - c[0]), end = Math.atan2(b[1] - c[1], b[0] - c[0]);
    let sweep = (end - start + Math.PI * 2) % (Math.PI * 2);
    if (e.clockwise) sweep -= Math.PI * 2;
    // Exact local extents, including quadrant extrema that tessellation may miss.
    for (let quadrant = 0; quadrant < 4; quadrant++) {
      const angle = quadrant * Math.PI / 2;
      const travel = ((e.clockwise ? start - angle : angle - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      if (travel <= Math.abs(sweep)) extrema.push([c[0] + radius * Math.cos(angle), c[1] + radius * Math.sin(angle)]);
    }
    // Integral x dy - y dx, including translated arc center.
    twiceArea += c[0] * (b[1] - a[1]) - c[1] * (b[0] - a[0]) + radius * radius * sweep;
    const step = 2 * Math.acos(Math.max(-1, 1 - PROFILE_CHORD_TOLERANCE_MM / radius));
    const count = Math.max(2, Math.ceil(Math.abs(sweep) / Math.min(Math.PI / 16, step)));
    if (samples.length + count > 4096) throw Error('Profile exceeds the bounded tessellation limit.');
    for (let i = 1; i < count; i++) {
      const angle = start + sweep * i / count;
      samples.push([c[0] + radius * Math.cos(angle), c[1] + radius * Math.sin(angle)]); owners.push(index);
    }
  });
  if (samples.length > 4096) throw Error('Profile exceeds the bounded tessellation limit.');
  const areaMm2 = Math.abs(twiceArea) / 2;
  if (!Number.isFinite(areaMm2) || areaMm2 < 0.0001) throw Error('Degenerate closed profile area.');
  // Reject crossings and nonadjacent near contacts conservatively, rather than guessing topology.
  for (let i = 0; i < samples.length; i++) for (let j = i + 1; j < samples.length; j++) {
    if (j === i + 1 || (i === 0 && j === samples.length - 1)) continue;
    const a = samples[i], b = samples[(i + 1) % samples.length], c = samples[j], d = samples[(j + 1) % samples.length];
    const tolerance = owners[i] === owners[j] ? 1e-9 : PROFILE_CHORD_TOLERANCE_MM * 2;
    // Edges whose boxes are further apart than that can neither cross nor touch.
    if (Math.min(a[0], b[0]) - Math.max(c[0], d[0]) > tolerance || Math.min(c[0], d[0]) - Math.max(a[0], b[0]) > tolerance
      || Math.min(a[1], b[1]) - Math.max(c[1], d[1]) > tolerance || Math.min(c[1], d[1]) - Math.max(a[1], b[1]) > tolerance) continue;
    const ab = subtract(b, a), cd = subtract(d, c);
    const c1 = cross(ab, subtract(c, a)), c2 = cross(ab, subtract(d, a));
    const c3 = cross(cd, subtract(a, c)), c4 = cross(cd, subtract(b, c));
    if (c1 * c2 < 0 && c3 * c4 < 0) throw Error('Self-crossing profile is unsupported.');
    if (Math.min(pointDistance(a, c, d), pointDistance(b, c, d), pointDistance(c, a, b), pointDistance(d, a, b)) <= tolerance) throw Error('Self-contact or profile clearance below tessellation tolerance is unsupported.');
  }
  const bounds: [UV, UV] = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (const p of extrema) {
    bounds[0] = [Math.min(bounds[0][0], p[0]), Math.min(bounds[0][1], p[1])];
    bounds[1] = [Math.max(bounds[1][0], p[0]), Math.max(bounds[1][1], p[1])];
  }
  return { points: samples, areaMm2, bounds };
}
