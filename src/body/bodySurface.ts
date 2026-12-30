/* Questions asked of the lifelike body's skin in a pose, for what is worn on it: how far a point is from the skin and on
 * which side, and the outline a flat cut through the body makes. Something worn is placed by these and checked by them,
 * so a strap lies on the skin it is drawn on and a hard part is shown to stand clear of it.
 *
 * The skin is closed everywhere, so a point is inside the body when a line from it to far away crosses the skin an odd
 * number of times. Distances are to the skin's triangles themselves, found through a grid of boxes so that a question
 * looks only at the triangles near it. Millimetres, in the body's frame (lifelike/joints.ts). */
import { BODY, type BodySkin } from './lifelike/body';
import { skinOf, type PosedBody, type Vec } from './lifelike/joints';

/** The side of a grid box, mm: a few triangles across, so a question about a place a hand's breadth wide reads a few
 * hundred triangles, not all of them. */
const CELL_MM = 40;

export interface BodySurface {
  skin: BodySkin;
  posed: PosedBody;
  /** The skin's points in the pose, three numbers a vertex. */
  positions: Float32Array;
  /** The grid: its lowest corner, how many boxes each way, and for each box where its triangles start in `cellTriangles`. */
  low: Vec;
  count: readonly [number, number, number];
  cellStart: Uint32Array;
  cellTriangles: Uint32Array;
  /** Each box that no triangle touches, outside the body or inside it, and 0 for a box the skin passes through. */
  cellSide: Uint8Array;
  /** A mark for each triangle, so that a question reads each once without keeping a set of those it has read. */
  marks: Uint32Array;
  question: { count: number };
}

/** A box no triangle touches is wholly outside the body or wholly inside it: the skin does not pass through it. */
const OUTSIDE = 1, INSIDE = 2;

const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** The body's skin in a pose, ready to be asked about. */
export function bodySurface(skin: BodySkin, posed: PosedBody): BodySurface {
  const positions = skinOf(skin, posed), { indices } = skin, triangles = indices.length / 3;
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3, value = positions[i]!;
    if (value < low[axis]!) low[axis] = value;
    if (value > high[axis]!) high[axis] = value;
  }
  const count = [0, 1, 2].map(axis => Math.max(1, Math.ceil((high[axis]! - low[axis]!) / CELL_MM))) as [number, number, number];
  const cellOf = (value: number, axis: number) => Math.max(0, Math.min(count[axis]! - 1, Math.floor((value - low[axis]!) / CELL_MM)));
  // Each triangle is listed in every box its own box of extents touches: counted first, then filled.
  const span = new Int32Array(triangles * 6);
  const cellStart = new Uint32Array(count[0] * count[1] * count[2] + 1);
  for (let t = 0; t < triangles; t++) {
    for (let axis = 0; axis < 3; axis++) {
      const [a, b, c] = [positions[indices[t * 3]! * 3 + axis]!, positions[indices[t * 3 + 1]! * 3 + axis]!, positions[indices[t * 3 + 2]! * 3 + axis]!];
      span[t * 6 + axis] = cellOf(Math.min(a, b, c), axis);
      span[t * 6 + 3 + axis] = cellOf(Math.max(a, b, c), axis);
    }
    for (let x = span[t * 6]!; x <= span[t * 6 + 3]!; x++) for (let y = span[t * 6 + 1]!; y <= span[t * 6 + 4]!; y++) for (let z = span[t * 6 + 2]!; z <= span[t * 6 + 5]!; z++) cellStart[(x * count[1] + y) * count[2] + z + 1]!++;
  }
  for (let i = 1; i < cellStart.length; i++) cellStart[i]! += cellStart[i - 1]!;
  const cellTriangles = new Uint32Array(cellStart[cellStart.length - 1]!), filled = new Uint32Array(cellStart.length - 1);
  for (let t = 0; t < triangles; t++) {
    for (let x = span[t * 6]!; x <= span[t * 6 + 3]!; x++) for (let y = span[t * 6 + 1]!; y <= span[t * 6 + 4]!; y++) for (let z = span[t * 6 + 2]!; z <= span[t * 6 + 5]!; z++) {
      const cell = (x * count[1] + y) * count[2] + z;
      cellTriangles[cellStart[cell]! + filled[cell]!++] = t;
    }
  }
  return {
    skin, posed, positions, low: low as unknown as Vec, count, cellStart, cellTriangles, cellSide: sidesOf(count, cellStart),
    marks: new Uint32Array(triangles), question: { count: 0 },
  };
}

/** Which side of the skin each empty box is on. A triangle is listed in every box its extents touch, so between two
 * neighbouring empty boxes no skin passes: they are on the same side. The empty boxes reached from the grid's edge
 * through empty boxes are outside, the rest inside. */
function sidesOf(count: readonly [number, number, number], cellStart: Uint32Array): Uint8Array {
  const [nx, ny, nz] = count, sides = new Uint8Array(nx * ny * nz), empty = (cell: number) => cellStart[cell] === cellStart[cell + 1];
  const queue: number[] = [];
  for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) {
    const cell = (x * ny + y) * nz + z;
    if ((x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) && empty(cell)) { sides[cell] = OUTSIDE; queue.push(cell); }
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head]!, z = cell % nz, y = Math.floor(cell / nz) % ny, x = Math.floor(cell / (ny * nz));
    for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
      const [a, b, c] = [x + dx, y + dy, z + dz];
      if (a < 0 || b < 0 || c < 0 || a >= nx || b >= ny || c >= nz) continue;
      const next = (a * ny + b) * nz + c;
      if (sides[next] || !empty(next)) continue;
      sides[next] = OUTSIDE;
      queue.push(next);
    }
  }
  for (let cell = 0; cell < sides.length; cell++) if (!sides[cell] && empty(cell)) sides[cell] = INSIDE;
  return sides;
}

/** The side of the skin a point's box is on, or 0 where the skin passes through its box and the box cannot say. */
function boxSide(surface: BodySurface, point: Vec): number {
  const { low, count } = surface, at = [0, 1, 2].map(axis => Math.floor((point[axis]! - low[axis]!) / CELL_MM));
  if (at.some((cell, axis) => cell! < 0 || cell! >= count[axis]!)) return OUTSIDE;
  return surface.cellSide[(at[0]! * count[1] + at[1]!) * count[2] + at[2]!]!;
}

const corner = (surface: BodySurface, triangle: number, which: number): Vec => {
  const i = surface.skin.indices[triangle * 3 + which]! * 3, p = surface.positions;
  return [p[i]!, p[i + 1]!, p[i + 2]!];
};

/** How far a point is from a triangle, squared. After Ericson, Real-Time Collision Detection (2005), section 5.1.5:
 * the nearest point is a corner, on an edge or on the face, told apart by the point's place against each edge. */
function distanceSquared(p: Vec, a: Vec, b: Vec, c: Vec): number {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dot(ap, ap);
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dot(bp, bp);
  const vc = d1 * d4 - d3 * d2;
  const away = (base: Vec, edge: Vec, share: number) => { const off: Vec = [p[0] - base[0] - edge[0] * share, p[1] - base[1] - edge[1] * share, p[2] - base[2] - edge[2] * share]; return dot(off, off); };
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return away(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dot(cp, cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return away(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return away(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6));
  const normal = cross(ab, ac), height = dot(normal, ap);
  return height * height / dot(normal, normal);
}

/** How far, mm, a point is moved sideways before a line is drawn through it, a different way each try. The body's two
 * halves meet on a plane of skin edges, and a line lying exactly in an edge crosses it once, twice or not at all by the
 * rounding; something worn is often placed exactly on that plane. Moved a thousandth of a millimetre the line misses
 * the edges, and the answer is that of the point itself unless the skin is that close. */
const NUDGES_MM: readonly (readonly [number, number])[] = [[0.00137, 0.00091], [-0.00211, 0.00173], [0.00319, -0.00257]];

/** Whether a point is inside the body: a line through it, fore and aft (along x), crosses the skin an odd number of
 * times ahead of the point, and as the skin is closed, an odd number behind it too. Where the two disagree the line
 * ran along an edge, and it is drawn again a little to one side. Only the row of boxes the line runs through is read. */
export function insideBody(surface: BodySurface, point: Vec): boolean {
  const side = boxSide(surface, point);
  if (side) return side === INSIDE;
  const { low, count, cellStart, cellTriangles } = surface;
  let ahead = 0;
  for (const [nudgeY, nudgeZ] of NUDGES_MM) {
    const y = point[1] + nudgeY, z = point[2] + nudgeZ;
    const [cy, cz] = [Math.floor((y - low[1]) / CELL_MM), Math.floor((z - low[2]) / CELL_MM)];
    if (cy < 0 || cz < 0 || cy >= count[1] || cz >= count[2]) return false;
    const seen = new Set<number>();
    let behind = 0;
    ahead = 0;
    for (let cx = 0; cx < count[0]; cx++) {
      const cell = (cx * count[1] + cy) * count[2] + cz;
      for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k++) {
        const t = cellTriangles[k]!;
        if (seen.has(t)) continue;
        seen.add(t);
        // The triangle seen along x: the line passes through it when it is on the same side of all three edges.
        const a = corner(surface, t, 0), b = corner(surface, t, 1), c = corner(surface, t, 2);
        const side = (from: Vec, to: Vec) => (to[1] - from[1]) * (z - from[2]) - (to[2] - from[2]) * (y - from[1]);
        const [ab, bc, ca] = [side(a, b), side(b, c), side(c, a)];
        if (!((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0))) continue;
        // Where the line meets the triangle's plane, from the same three numbers as shares of its corners.
        const x = (bc * a[0] + ca * b[0] + ab * c[0]) / (ab + bc + ca);
        if (x > point[0]) ahead++;
        else behind++;
      }
    }
    if (ahead % 2 === behind % 2) break;
  }
  return ahead % 2 === 1;
}

/**
 * How far a point is from the skin, mm: positive outside the body, negative inside it. Only skin within `withinMm` is
 * looked for, so a point further away than that reads `withinMm` outside, or `-withinMm` inside.
 */
export function skinDistance(surface: BodySurface, point: Vec, withinMm = 60): number {
  return skinNearest(surface, point, withinMm).distanceMm;
}

/**
 * How far a point is from the skin, as skinDistance reads it, the group that moves the nearest skin most (the body
 * group's index in BODY.groups) and the nearest triangle (its place in the skin's triangles), each -1 where no skin is
 * within `withinMm`. Something worn rests on some of the body and not the rest, so where it is inside the skin it is the
 * group there that says whether it may be; the triangle says which part of the skin it is, finer than its group.
 */
export function skinNearest(surface: BodySurface, point: Vec, withinMm = 60): { distanceMm: number; group: number; triangle: number } {
  const { low, count, cellStart, cellTriangles, marks, question } = surface;
  const from = [0, 1, 2].map(axis => Math.max(0, Math.floor((point[axis]! - withinMm - low[axis]!) / CELL_MM)));
  const to = [0, 1, 2].map(axis => Math.min(count[axis]! - 1, Math.floor((point[axis]! + withinMm - low[axis]!) / CELL_MM)));
  let nearest = withinMm * withinMm, group = -1, triangle = -1;
  const mark = ++question.count;
  for (let x = from[0]!; x <= to[0]!; x++) for (let y = from[1]!; y <= to[1]!; y++) for (let z = from[2]!; z <= to[2]!; z++) {
    const cell = (x * count[1] + y) * count[2] + z;
    for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k++) {
      const t = cellTriangles[k]!;
      if (marks[t] === mark) continue;
      marks[t] = mark;
      const away = distanceSquared(point, corner(surface, t, 0), corner(surface, t, 1), corner(surface, t, 2));
      if (away < nearest) { nearest = away; triangle = t; group = surface.skin.groups[surface.skin.indices[t * 3]! * 4]!; }
    }
  }
  return { distanceMm: (insideBody(surface, point) ? -1 : 1) * Math.sqrt(nearest), group, triangle };
}

/**
 * How far a point is from the nearest skin of each class, signed as skinNearest reads it, Infinity for a class with
 * no skin within `withinMm`. `bitsOf` gives the classes a triangle belongs to as bits; a triangle may belong to several
 * and the classes overlap, so each keeps its own running nearest rather than only the one nearest triangle's.
 */
export function skinNearestByClass(surface: BodySurface, point: Vec, withinMm: number, bitsOf: (triangle: number) => number, classBits: readonly number[]): number[] {
  const { low, count, cellStart, cellTriangles, marks, question } = surface;
  const from = [0, 1, 2].map(axis => Math.max(0, Math.floor((point[axis]! - withinMm - low[axis]!) / CELL_MM)));
  const to = [0, 1, 2].map(axis => Math.min(count[axis]! - 1, Math.floor((point[axis]! + withinMm - low[axis]!) / CELL_MM)));
  const nearest = classBits.map(() => withinMm * withinMm), found = classBits.map(() => false);
  const mark = ++question.count;
  for (let x = from[0]!; x <= to[0]!; x++) for (let y = from[1]!; y <= to[1]!; y++) for (let z = from[2]!; z <= to[2]!; z++) {
    const cell = (x * count[1] + y) * count[2] + z;
    for (let k = cellStart[cell]!; k < cellStart[cell + 1]!; k++) {
      const t = cellTriangles[k]!;
      if (marks[t] === mark) continue;
      marks[t] = mark;
      const bits = bitsOf(t);
      if (!bits) continue;
      const away = distanceSquared(point, corner(surface, t, 0), corner(surface, t, 1), corner(surface, t, 2));
      for (let c = 0; c < classBits.length; c++) if ((bits & classBits[c]!) && away < nearest[c]!) { nearest[c] = away; found[c] = true; }
    }
  }
  const sign = insideBody(surface, point) ? -1 : 1;
  return nearest.map((d, c) => found[c] ? sign * Math.sqrt(d) : Infinity);
}

/** The groups a cut is taken through, by name: `spine` matches every piece of the spine, `upperarm.L` one group. */
export type GroupFilter = readonly string[];
const groupsMatching = (names: GroupFilter): Set<number> => new Set(BODY.groups.flatMap((group, i) => names.some(name => group.name === name || group.name.startsWith(name)) ? [i] : []));

/**
 * Where a flat cut through the body meets the skin: the points at which the plane through `at`, square to `normal`,
 * crosses the edges of the skin's triangles. Only triangles all of whose corners move most with one of the named groups
 * are cut, so a cut through the chest leaves out an arm lying across it. The points are in no order: `hullAround` puts a
 * taut line round them.
 */
export function cutPoints(surface: BodySurface, at: Vec, normal: Vec, groups: GroupFilter): Vec[] {
  const { skin, positions } = surface, wanted = groupsMatching(groups), out: Vec[] = [];
  const height = (i: number) => (positions[i * 3]! - at[0]) * normal[0] + (positions[i * 3 + 1]! - at[1]) * normal[1] + (positions[i * 3 + 2]! - at[2]) * normal[2];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const ids = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!ids.every(i => wanted.has(skin.groups[i * 4]!))) continue;
    const heights = ids.map(height);
    for (let k = 0; k < 3; k++) {
      const [i, j] = [ids[k]!, ids[(k + 1) % 3]!], [hi, hj] = [heights[k]!, heights[(k + 1) % 3]!];
      if ((hi < 0) === (hj < 0)) continue;
      const share = hi / (hi - hj);
      out.push([0, 1, 2].map(axis => positions[i * 3 + axis]! + (positions[j * 3 + axis]! - positions[i * 3 + axis]!) * share) as unknown as Vec);
    }
  }
  return out;
}

/**
 * The taut line round points that lie in one plane: their convex hull, as a strap pulled snug lies, bridging the
 * hollows. `across` and `up` are two directions in the plane, square to each other; the line goes round from `across`
 * toward `up`, starting at the point furthest against `across`. Andrew's monotone chain.
 */
export function hullAround(points: readonly Vec[], across: Vec, up: Vec): Vec[] {
  const flat = points.map(point => ({ point, u: dot(point, across), v: dot(point, up) })).sort((a, b) => a.u - b.u || a.v - b.v);
  if (flat.length < 3) return flat.map(item => item.point);
  const turn = (o: typeof flat[number], a: typeof flat[number], b: typeof flat[number]) => (a.u - o.u) * (b.v - o.v) - (a.v - o.v) * (b.u - o.u);
  const half = (items: typeof flat) => {
    const chain: typeof flat = [];
    for (const item of items) {
      while (chain.length >= 2 && turn(chain[chain.length - 2]!, chain[chain.length - 1]!, item) <= 0) chain.pop();
      chain.push(item);
    }
    return chain.slice(0, -1);
  };
  return [...half(flat), ...half([...flat].reverse())].map(item => item.point);
}
