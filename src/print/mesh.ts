/* The triangle mesh that leaves the app for a printer: joined up from the solid's faces,
 * checked for holes and tangles, and stood on the bed. Lengths are millimetres. */

import type { Mesh } from '../precision/printChecks';
import type { Vec3 } from '../precision/model';

/** Every point once, and three point numbers per triangle, counterclockwise seen from outside. */
export interface TriangleMesh {
  positions: Float64Array;
  triangles: Uint32Array;
}

/** Points closer than this are one point. The kernel repeats each point once per face that
 * meets there, and single precision leaves them a hair apart. */
const WELD_MM = 1e-4;

/** Join repeated points. A triangle two of whose corners join has no area and no edge of
 * its own, so dropping it leaves the surface as closed as it was. */
export function weld({ positions, indices }: Mesh): TriangleMesh {
  const points: number[] = [], cells = new Map<string, number[]>();
  const cellOf = (value: number) => Math.floor(value / WELD_MM);
  const place = (at: number): number => {
    const x = positions[3 * at], y = positions[3 * at + 1], z = positions[3 * at + 2];
    const [i, j, k] = [cellOf(x), cellOf(y), cellOf(z)];
    for (let a = i - 1; a <= i + 1; a++) {
      for (let b = j - 1; b <= j + 1; b++) {
        for (let c = k - 1; c <= k + 1; c++) {
          for (const found of cells.get(`${a},${b},${c}`) ?? []) {
            if (Math.hypot(points[3 * found] - x, points[3 * found + 1] - y, points[3 * found + 2] - z) <= WELD_MM) return found;
          }
        }
      }
    }
    const added = points.length / 3, key = `${i},${j},${k}`;
    points.push(x, y, z);
    const cell = cells.get(key);
    if (cell) cell.push(added);
    else cells.set(key, [added]);
    return added;
  };
  const count = indices ? indices.length : positions.length / 3;
  const triangles: number[] = [];
  for (let i = 0; i + 2 < count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(corner => place(indices ? indices[i + corner] : i + corner));
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c);
  }
  return { positions: Float64Array.from(points), triangles: Uint32Array.from(triangles) };
}

export interface MeshCheck {
  triangles: number;
  vertices: number;
  /** Edges with a triangle on one side only: holes in the surface. */
  openEdges: number;
  /** Edges where more than two triangles meet. */
  branchingEdges: number;
  /** Points where surfaces touch without sharing an edge. */
  pinchedVertices: number;
  /** Edges whose two triangles face opposite ways. */
  flippedEdges: number;
  /** Separate closed surfaces. */
  shells: number;
  /** Positive when the triangles face outwards. */
  volumeMm3: number;
  watertight: boolean;
  manifold: boolean;
  /** Every triangle faces out of the solid. */
  oriented: boolean;
}

/** Whether the surface bounds a solid a slicer can read. Surfaces that pass through each
 * other are not looked for. */
export function checkMesh({ positions, triangles }: TriangleMesh): MeshCheck {
  const count = triangles.length / 3, vertices = positions.length / 3;
  // Each edge's triangles, and how often it is walked from its lower point to its higher.
  const edges = new Map<number, { faces: number[]; forward: number }>();
  const keyOf = (a: number, b: number) => Math.min(a, b) * vertices + Math.max(a, b);
  let volume = 0;
  for (let face = 0; face < count; face++) {
    const [a, b, c] = [triangles[3 * face], triangles[3 * face + 1], triangles[3 * face + 2]];
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      const key = keyOf(from, to);
      const edge = edges.get(key) ?? { faces: [], forward: 0 };
      edge.faces.push(face);
      if (from < to) edge.forward++;
      edges.set(key, edge);
    }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a, b, c].flatMap(at => [positions[3 * at], positions[3 * at + 1], positions[3 * at + 2]]);
    volume += (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
  }

  const find = (parents: Int32Array, at: number): number => {
    while (parents[at] !== at) at = parents[at] = parents[parents[at]];
    return at;
  };
  const join = (parents: Int32Array, a: number, b: number) => { parents[find(parents, a)] = find(parents, b); };
  const shellOf = Int32Array.from({ length: count }, (_, i) => i);
  // One node per corner of each triangle: the corners at a point that are joined by edges are one fan.
  const fanOf = Int32Array.from({ length: 3 * count }, (_, i) => i);
  const corner = (face: number, vertex: number) =>
    3 * face + (triangles[3 * face] === vertex ? 0 : triangles[3 * face + 1] === vertex ? 1 : 2);

  let openEdges = 0, branchingEdges = 0, flippedEdges = 0;
  for (const [key, { faces, forward }] of edges) {
    if (faces.length === 1) openEdges++;
    else if (faces.length > 2) branchingEdges++;
    else if (forward !== 1) flippedEdges++;
    const ends = [Math.floor(key / vertices), key % vertices];
    for (const face of faces.slice(1)) {
      join(shellOf, face, faces[0]);
      for (const end of ends) join(fanOf, corner(face, end), corner(faces[0], end));
    }
  }
  const fans = Array.from({ length: vertices }, () => new Set<number>());
  for (let i = 0; i < 3 * count; i++) fans[triangles[i]].add(find(fanOf, i));
  const pinchedVertices = fans.filter(set => set.size > 1).length;
  const shells = new Set(Array.from({ length: count }, (_, face) => find(shellOf, face))).size;

  const watertight = count > 0 && openEdges === 0;
  return {
    triangles: count, vertices, openEdges, branchingEdges, pinchedVertices, flippedEdges, shells, volumeMm3: volume,
    watertight,
    manifold: count > 0 && branchingEdges === 0 && pinchedVertices === 0,
    oriented: count > 0 && flippedEdges === 0 && volume > 0,
  };
}

export const printable = (check: MeshCheck): boolean => check.watertight && check.manifold && check.oriented;

/** A turn and then a move, taking part coordinates to the bed's. */
export interface Placement {
  /** The part's directions that become the bed's X, Y and Z. */
  axes: [Vec3, Vec3, Vec3];
  moveMm: Vec3;
}

const turn = ([x, y, z]: Vec3, axes: Placement['axes']): Vec3 =>
  axes.map(([a, b, c]) => a * x + b * y + c * z) as unknown as Vec3;

const points = ({ positions }: TriangleMesh): Vec3[] =>
  Array.from({ length: positions.length / 3 }, (_, i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]);

export function bounds(vertices: Vec3[]): [Vec3, Vec3] {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (const point of vertices) {
    for (let i = 0; i < 3; i++) {
      if (point[i] < low[i]) low[i] = point[i];
      if (point[i] > high[i]) high[i] = point[i];
    }
  }
  return [low as unknown as Vec3, high as unknown as Vec3];
}

/** Turn the part into `axes` and rest it on the bed: in the middle of `bedMm` when a
 * printer is known, otherwise with its corner at the origin. */
export function placeOnBed(mesh: TriangleMesh, axes: Placement['axes'], bedMm: Vec3 | null): Placement {
  const [low, high] = bounds(points(mesh).map(point => turn(point, axes)));
  const along = (i: 0 | 1) => bedMm ? (bedMm[i] - (high[i] - low[i])) / 2 - low[i] : -low[i];
  return { axes, moveMm: [along(0) + 0, along(1) + 0, -low[2] + 0] };
}

export function placedPoints(mesh: TriangleMesh, { axes, moveMm }: Placement): Vec3[] {
  return points(mesh).map(point => turn(point, axes).map((value, i) => value + moveMm[i]) as unknown as Vec3);
}
