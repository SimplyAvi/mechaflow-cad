/* Geometry questions asked of a solid's triangle mesh before it is printed: does it fit,
 * where does it hang over nothing, and how thin does it get. Lengths are millimetres.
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
  let best = { across: Infinity, width: 0, depth: 0 };
  // A quarter turn comes right after none, so a part that fits square stays square.
  for (const degrees of [0, 90, ...Array.from({ length: 180 }, (_, i) => i)]) {
    const angle = degrees * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
    const width = span(point => point[0] * cos + point[1] * sin), depth = span(point => point[1] * cos - point[0] * sin);
    // How much of the bed it takes: above 1 it does not fit at this turn.
    const across = Math.max(width / bedX, depth / bedY);
    if (across < best.across - 1e-9) best = { across, width, depth };
    if (best.across <= 1 + 1e-6) break;
  }
  return { sizeMm: [best.width, best.depth, height], fits: best.across <= 1 + 1e-6 && height <= tall + 1e-6 };
}

export interface Overhangs {
  areaMm2: number;
  /** Mesh triangles that would need support. */
  triangles: number[];
  /** The space straight below them down to the bed. */
  columnMm3: number;
}

/** Surfaces facing down more steeply than the process holds without support. `maxFromVerticalDeg`
 * is how far a surface may lean from vertical. What rests on the bed is held by it. */
export function overhangs(mesh: Mesh, up: Vec3, maxFromVerticalDeg: number): Overhangs {
  const axis = new Vector3(...up).normalize(), faces = facesOf(mesh);
  let bed = Infinity;
  for (const point of corners(faces)) bed = Math.min(bed, point.dot(axis));
  // A surface leaning exactly the limit still prints.
  const limit = -(Math.sin(maxFromVerticalDeg * Math.PI / 180) + 1e-4);
  const result: Overhangs = { areaMm2: 0, triangles: [], columnMm3: 0 };
  const middle = new Vector3();
  for (const { index, triangle, normal, area } of faces) {
    const facing = normal.dot(axis);
    if (facing >= limit || [triangle.a, triangle.b, triangle.c].every(point => point.dot(axis) - bed < 0.05)) continue;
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
