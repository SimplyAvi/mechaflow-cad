/* Geometry questions asked of a solid's triangle mesh before it is made: does it fit, where
 * does it hang over nothing, how thin and how thick does it get, do its side walls have draft,
 * and are its inside corners sharp. Lengths are millimetres and angles degrees.
 * The answers are as fine as the mesh and its sampling, not exact B-rep measurements. */

import { Box3, Ray, Triangle, Vector3 } from 'three';
import type { Vec3 } from './model';

export interface Mesh {
  positions: ArrayLike<number>;
  /** Three per triangle. Null when every three positions are a triangle. */
  indices: ArrayLike<number> | null;
}

/** A triangle and its outward normal. `index` is its place in the mesh. */
interface Face { index: number; triangle: Triangle; normal: Vector3; area: number }

/** Triangles with no area have no direction, so they are left out. */
function facesOf({ positions, indices }: Mesh): Face[] {
  const count = (indices ? indices.length : positions.length / 3) / 3;
  const corner = (i: number) => new Vector3().fromArray(positions as number[], 3 * (indices ? indices[i] : i));
  const faces: Face[] = [];
  for (let index = 0; index < count; index++) {
    const triangle = new Triangle(corner(3 * index), corner(3 * index + 1), corner(3 * index + 2));
    const area = triangle.getArea();
    if (area > 1e-9) faces.push({ index, triangle, area, normal: triangle.getNormal(new Vector3()) });
  }
  return faces;
}

const corners = (faces: Face[]) => faces.flatMap(({ triangle }) => [triangle.a, triangle.b, triangle.c]);

export function volumeAndArea(mesh: Mesh): { volumeMm3: number; areaMm2: number } {
  const faces = facesOf(mesh), cross = new Vector3();
  let volume = 0, areaMm2 = 0;
  for (const { triangle: { a, b, c }, area } of faces) {
    volume += a.dot(cross.crossVectors(b, c)) / 6;
    areaMm2 += area;
  }
  return { volumeMm3: Math.abs(volume), areaMm2 };
}

export interface BuildFit {
  /** Width and depth on the bed and height above it: as modeled if that fits, else turned to fit best. */
  sizeMm: Vec3;
  fits: boolean;
  /** How far it is turned on the bed, about `up`, from as modeled. */
  turnedDeg: number;
  /** The part's directions that run along the bed's X and Y, and up: a right-handed frame. */
  axes: [Vec3, Vec3, Vec3];
}

/** The part stood with `up` upwards and, only if it must be, turned on the bed by whole degrees until it fits. */
export function buildFit(mesh: Mesh, up: Vec3, volumeMm: Vec3): BuildFit {
  const axis = new Vector3(...up).normalize();
  // Unturned, the bed's X runs along the part's X, or along its Y when X points up.
  const u = new Vector3(Math.abs(axis.x) < 0.9 ? 1 : 0, Math.abs(axis.x) < 0.9 ? 0 : 1, 0).projectOnPlane(axis).normalize();
  const v = new Vector3().crossVectors(axis, u);
  const points = corners(facesOf(mesh)).map(point => [point.dot(u), point.dot(v), point.dot(axis)]);
  const span = (values: (point: number[]) => number) => {
    let low = Infinity, high = -Infinity;
    for (const point of points) {
      const value = values(point);
      if (value < low) low = value;
      if (value > high) high = value;
    }
    return high - low;
  };
  const height = span(point => point[2]);
  const [bedX, bedY, tall] = volumeMm;
  let best = { across: Infinity, width: 0, depth: 0, angle: 0 };
  // A quarter turn comes right after none, so a part that fits square stays square.
  for (const degrees of [0, 90, ...Array.from({ length: 180 }, (_, i) => i)]) {
    const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const width = span(point => point[0] * cos + point[1] * sin), depth = span(point => point[1] * cos - point[0] * sin);
    // How much of the bed it takes: above 1 it does not fit at this turn.
    const across = Math.max(width / bedX, depth / bedY);
    if (across < best.across - 1e-9) best = { across, width, depth, angle };
    if (best.across <= 1 + 1e-6) break;
  }
  const cos = Math.cos(best.angle), sin = Math.sin(best.angle);
  const alongX = u.clone().multiplyScalar(cos).addScaledVector(v, sin), alongY = v.clone().multiplyScalar(cos).addScaledVector(u, -sin);
  return {
    sizeMm: [best.width, best.depth, height], fits: best.across <= 1 + 1e-6 && height <= tall + 1e-6, turnedDeg: best.angle * 180 / Math.PI,
    axes: [alongX.toArray(), alongY.toArray(), axis.toArray()],
  };
}

/** How much of the surface lies flat on the bed with the part stood this way up. */
export function bedContactMm2(mesh: Mesh, up: Vec3): number {
  const axis = new Vector3(...up).normalize(), faces = facesOf(mesh);
  let bed = Infinity;
  for (const point of corners(faces)) bed = Math.min(bed, point.dot(axis));
  return faces.reduce((total, { triangle, normal, area }) =>
    normal.dot(axis) < -0.999 && [triangle.a, triangle.b, triangle.c].every(point => point.dot(axis) - bed < 0.05) ? total + area : total, 0);
}

export interface Overhangs {
  areaMm2: number;
  /** Mesh triangles that would need support. */
  triangles: number[];
  /** The space straight below them down to the bed. */
  columnMm3: number;
  /** The furthest any surface not resting on the bed leans from vertical toward facing down. */
  steepestDeg: number;
}

/** Surfaces facing down more steeply than the process holds without support. `maxFromVerticalDeg`
 * is how far a surface may lean from vertical. What rests on the bed is held by it. */
export function overhangs(mesh: Mesh, up: Vec3, maxFromVerticalDeg: number): Overhangs {
  const axis = new Vector3(...up).normalize(), faces = facesOf(mesh);
  let bed = Infinity;
  for (const point of corners(faces)) bed = Math.min(bed, point.dot(axis));
  // A surface leaning exactly the limit still prints.
  const limit = -(Math.sin(maxFromVerticalDeg * Math.PI / 180) + 1e-4);
  const result: Overhangs = { areaMm2: 0, triangles: [], columnMm3: 0, steepestDeg: 0 };
  const middle = new Vector3();
  for (const { index, triangle, normal, area } of faces) {
    const facing = normal.dot(axis);
    if ([triangle.a, triangle.b, triangle.c].every(point => point.dot(axis) - bed < 0.05)) continue;
    result.steepestDeg = Math.max(result.steepestDeg, Math.asin(Math.min(1, -facing)) * 180 / Math.PI);
    if (facing >= limit) continue;
    result.areaMm2 += area;
    result.triangles.push(index);
    result.columnMm3 += area * -facing * (triangle.getMidpoint(middle).dot(axis) - bed);
  }
  return result;
}

/* Wall thickness: from points all over the surface, a ray goes straight into the material
 * until it leaves it. */

interface Branch { box: Box3; faces?: Face[]; children?: [Branch, Branch] }

function branch(faces: Face[]): Branch {
  const box = new Box3();
  for (const { triangle } of faces) box.expandByPoint(triangle.a).expandByPoint(triangle.b).expandByPoint(triangle.c);
  if (faces.length <= 8) return { box, faces };
  const size = box.getSize(new Vector3());
  const axis = size.x > size.y && size.x > size.z ? 'x' : size.y > size.z ? 'y' : 'z';
  const sorted = faces.map(face => ({ face, at: face.triangle.a[axis] + face.triangle.b[axis] + face.triangle.c[axis] }))
    .sort((a, b) => a.at - b.at).map(item => item.face);
  const half = sorted.length >> 1;
  return { box, children: [branch(sorted.slice(0, half)), branch(sorted.slice(half))] };
}

/** The first surface the ray meets after its origin, leaving the one it starts on aside. */
function firstHit(node: Branch, ray: Ray, from: Face, best: { distance: number; face: Face | null }, point: Vector3): void {
  if (!ray.intersectsBox(node.box)) return;
  if (node.children) {
    for (const child of node.children) firstHit(child, ray, from, best, point);
    return;
  }
  for (const face of node.faces!) {
    if (face === from) continue;
    const { a, b, c } = face.triangle;
    if (!ray.intersectTriangle(a, b, c, false, point)) continue;
    const distance = point.distanceTo(ray.origin);
    if (distance < best.distance) Object.assign(best, { distance, face });
  }
}

/** The point of the surface closest to another point. */
function nearest(node: Branch, point: Vector3, best: { distance: number; at: Vector3 }, scratch: Vector3): void {
  if (node.box.distanceToPoint(point) >= best.distance) return;
  if (node.children) {
    for (const child of node.children) nearest(child, point, best, scratch);
    return;
  }
  for (const { triangle } of node.faces!) {
    const distance = triangle.closestPointToPoint(point, scratch).distanceTo(point);
    if (distance < best.distance) {
      best.distance = distance;
      best.at.copy(scratch);
    }
  }
}

const MAX_SAMPLES = 30000;

/** Centres of pieces no longer than `spacing` on any side, or null if there are too many. */
function samplePoints(faces: Face[], spacing: number): { at: Vector3; face: Face }[] | null {
  const samples: { at: Vector3; face: Face }[] = [];
  for (const face of faces) {
    const queue: [Vector3, Vector3, Vector3][] = [[face.triangle.a, face.triangle.b, face.triangle.c]];
    while (queue.length) {
      const [a, b, c] = queue.pop()!;
      const sides = [a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a)];
      const longest = sides.indexOf(Math.max(...sides));
      if (sides[longest] <= spacing * spacing) {
        samples.push({ at: new Vector3().add(a).add(b).add(c).divideScalar(3), face });
        if (samples.length > MAX_SAMPLES) return null;
        continue;
      }
      const [p, q, r] = longest === 0 ? [a, b, c] : longest === 1 ? [b, c, a] : [c, a, b];
      const middle = p.clone().add(q).multiplyScalar(0.5);
      queue.push([p, middle, r], [middle, q, r]);
    }
  }
  return samples;
}

/** The far side counts only when it faces nearly straight back, so that the inside of a
 * corner or a chamfer is not read as a thin wall. Wedges sharper than this angle still are. */
const OPPOSITE = Math.cos(37 * Math.PI / 180);

export interface ThinSpot { thicknessMm: number; triangle: number }

/** The thinnest place found, or null for a mesh with nothing to measure. */
export function thinnestWall(mesh: Mesh): ThinSpot | null {
  const faces = facesOf(mesh);
  if (!faces.length) return null;
  const tree = branch(faces);
  let spacing = Math.max(0.3, tree.box.getSize(new Vector3()).length() / 100);
  let samples = samplePoints(faces, spacing);
  // A mesh of more triangles than the limit is sampled once a triangle.
  while (!samples && spacing < 1e5) samples = samplePoints(faces, spacing *= 1.5);
  const ray = new Ray(), point = new Vector3(), STEP = 1e-4;
  let thinnest: ThinSpot | null = null;
  for (const { at, face } of samples ?? []) {
    ray.direction.copy(face.normal).negate();
    ray.origin.copy(at).addScaledVector(ray.direction, STEP);
    const best = { distance: Infinity, face: null as Face | null };
    firstHit(tree, ray, face, best, point);
    if (!best.face || best.face.normal.dot(ray.direction) < OPPOSITE) continue;
    const thicknessMm = best.distance + STEP;
    if (!thinnest || thicknessMm < thinnest.thicknessMm) thinnest = { thicknessMm, triangle: face.index };
  }
  return thinnest;
}

export interface ThickSpot { thicknessMm: number; triangle: number }

/** The diameter of the largest ball that fits inside, touching the surface: where a casting
 * or molding is heaviest, and cools last. */
export function thickestSection(mesh: Mesh): ThickSpot | null {
  const faces = facesOf(mesh);
  if (!faces.length) return null;
  const size = new Box3().setFromPoints(corners(faces)).getSize(new Vector3());
  let spacing = Math.max(0.3, size.length() / 100);
  let samples = samplePoints(faces, spacing);
  while (!samples && spacing < 1e5) samples = samplePoints(faces, spacing *= 1.5);
  const surface = [...corners(faces), ...(samples ?? []).map(sample => sample.at)];
  const tried = samples ?? [], step = Math.max(1, Math.ceil(tried.length / 1500));
  const tree = branch(faces), centre = new Vector3(), scratch = new Vector3();
  let best: ThickSpot | null = null;
  for (let i = 0; i < tried.length; i += step) {
    const { at, face } = tried[i];
    const { x: nx, y: ny, z: nz } = face.normal;
    // The largest ball inside that touches here: shrunk by every other point of the surface.
    let radius = Infinity;
    for (const point of surface) {
      const dx = point.x - at.x, dy = point.y - at.y, dz = point.z - at.z;
      const inward = -(dx * nx + dy * ny + dz * nz);
      if (inward <= 1e-6) continue;
      radius = Math.min(radius, (dx * dx + dy * dy + dz * dz) / (2 * inward));
      if (best && 2 * radius <= best.thicknessMm) break;
    }
    // The points are spaced apart, so the ball may still cross the surface between them.
    // Shrink it onto the nearest surface until it sits inside.
    for (let pass = 0; pass < 16 && Number.isFinite(radius) && !(best && 2 * radius <= best.thicknessMm); pass++) {
      const near = { distance: Infinity, at: new Vector3() };
      nearest(tree, centre.copy(at).addScaledVector(face.normal, -radius), near, scratch);
      if (near.distance >= radius - 1e-4) break;
      const from = near.at.sub(at), inward = -from.dot(face.normal);
      if (inward <= 1e-6) break;
      radius = Math.min(radius, from.lengthSq() / (2 * inward));
    }
    if (Number.isFinite(radius) && (!best || 2 * radius > best.thicknessMm)) best = { thicknessMm: 2 * radius, triangle: face.index };
  }
  return best;
}

export interface Draft {
  /** The least draft of any face, or null for a mesh with none to measure. */
  minDeg: number | null;
  /** Triangles of the faces under the limit. */
  triangles: number[];
  /** How many faces that is. */
  faces: number;
}

/** How far each face tilts away from the direction the mold pulls. A face that reaches the
 * limit anywhere passes, so a round one crossed by the parting line is not reported. */
export function draft(mesh: Mesh, pull: Vec3, limitDeg: number, ranges: { triangleStart: number; triangleCount: number }[]): Draft {
  const axis = new Vector3(...pull).normalize();
  const groups = new Map<number, { deg: number; triangles: number[] }>();
  for (const { index, normal } of facesOf(mesh)) {
    const found = ranges.findIndex(range => index >= range.triangleStart && index < range.triangleStart + range.triangleCount);
    // Without named faces each triangle stands for itself.
    const key = found >= 0 ? found : -1 - index;
    const group = groups.get(key) ?? { deg: 0, triangles: [] };
    group.deg = Math.max(group.deg, Math.asin(Math.min(1, Math.abs(normal.dot(axis)))) * 180 / Math.PI);
    group.triangles.push(index);
    groups.set(key, group);
  }
  const result: Draft = { minDeg: null, triangles: [], faces: 0 };
  for (const group of groups.values()) {
    result.minDeg = Math.min(result.minDeg ?? 90, group.deg);
    if (group.deg >= limitDeg - 0.01) continue;
    result.triangles.push(...group.triangles);
    result.faces++;
  }
  return result;
}

export interface SharpCorner {
  /** How far the corner runs along the tool direction. */
  depthMm: number;
  triangles: number[];
}

/** Inside corners running along the tool direction with no radius: a round cutter cannot
 * reach into them. A radius shows as many small turns, a sharp corner as one large one. */
export function sharpInsideCorners(mesh: Mesh, toward: Vec3): SharpCorner[] {
  const axis = new Vector3(...toward).normalize();
  const key = (point: Vector3) => `${Math.round(point.x * 1e3)},${Math.round(point.y * 1e3)},${Math.round(point.z * 1e3)}`;
  const edges = new Map<string, { ends: [Vector3, Vector3]; sides: { face: Face; across: Vector3 }[] }>();
  for (const face of facesOf(mesh)) {
    const points = [face.triangle.a, face.triangle.b, face.triangle.c];
    points.forEach((from, i) => {
      const to = points[(i + 1) % 3];
      const along = to.clone().sub(from);
      if (Math.abs(along.normalize().dot(axis)) < 0.999) return;
      const id = [key(from), key(to)].sort().join('|');
      const edge = edges.get(id) ?? { ends: [from, to], sides: [] };
      edge.sides.push({ face, across: points[(i + 2) % 3] });
      edges.set(id, edge);
    });
  }
  // Pieces of one corner lie on one line along the axis.
  const corners = new Map<string, { low: number; high: number; triangles: number[] }>();
  for (const { ends: [from, to], sides } of edges.values()) {
    if (sides.length !== 2) continue;
    const [first, second] = sides;
    const turn = first.face.normal.dot(second.face.normal);
    // Concave: the other face rises in front of this one.
    if (turn > Math.cos(30 * Math.PI / 180) || second.across.clone().sub(from).dot(first.face.normal) <= 1e-6) continue;
    const line = key(from.clone().projectOnPlane(axis));
    const corner = corners.get(line) ?? { low: Infinity, high: -Infinity, triangles: [] };
    corner.low = Math.min(corner.low, from.dot(axis), to.dot(axis));
    corner.high = Math.max(corner.high, from.dot(axis), to.dot(axis));
    corner.triangles.push(first.face.index, second.face.index);
    corners.set(line, corner);
  }
  return [...corners.values()].map(corner => ({ depthMm: corner.high - corner.low, triangles: corner.triangles }));
}
